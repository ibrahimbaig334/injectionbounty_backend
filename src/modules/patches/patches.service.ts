import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import {
  ActorType,
  BountyStatus,
  Network,
  PatchStatus,
  PublicLogType,
  ReplayRunType,
} from '../../common/constants/app.constants';
import { BountiesService } from '../bounties/bounties.service';
import { EnsService } from '../integrations/ens/ens.service';
import { PublicLogService } from '../integrations/public-log/public-log.service';
import { ReplaysService } from '../replays/replays.service';
import { SandboxService } from '../sandbox/sandbox.service';
import { SellersService } from '../sellers/sellers.service';
import { SubmissionsService } from '../submissions/submissions.service';
import { CreatePatchDto } from '../submissions/dto/submission.dto';
import { SellerPatch } from '../sellers/schemas/seller-patch.schema';

@Injectable()
export class PatchesService {
  constructor(
    @InjectModel(SellerPatch.name)
    private readonly patchModel: Model<SellerPatch>,
    private readonly sellersService: SellersService,
    private readonly bountiesService: BountiesService,
    private readonly submissionsService: SubmissionsService,
    private readonly sandboxService: SandboxService,
    private readonly replaysService: ReplaysService,
    private readonly ensService: EnsService,
    private readonly publicLogService: PublicLogService,
  ) {}

  async submit(
    network: Network,
    sellerId: string,
    dto: CreatePatchDto,
    apiKey: string | undefined,
  ) {
    this.sandboxService.assertConfigured();
    const seller = await this.sellersService.assertAuthorized(
      network,
      sellerId,
      apiKey,
    );
    const bounties = await this.bountiesService.findBySeller(network, sellerId);
    if (
      bounties.some((bounty) => bounty.status === BountyStatus.UNDER_ATTACK)
    ) {
      throw new ConflictException(
        'A replay is currently running for this seller. Wait for the verdict before patching.',
      );
    }

    const reproduced = await this.submissionsService.findReproducedBySeller(
      network,
      sellerId,
    );
    if (reproduced.length === 0) {
      throw new BadRequestException(
        'This seller has no REPRODUCED attacks to re-test. A patch cannot be verified yet.',
      );
    }

    const activePatch = await this.patchModel.exists({
      network,
      sellerId,
      status: PatchStatus.TESTING,
    });
    if (activePatch) {
      throw new ConflictException(
        'A patch is already being verified for this seller.',
      );
    }

    const patch = await this.patchModel.create({
      network,
      sellerId: seller._id,
      previousInstruction: seller.systemInstruction,
      newInstruction: dto.systemInstruction,
      note: dto.note ?? '',
      status: PatchStatus.TESTING,
      retests: [],
    });

    let failed = false;
    for (const submission of reproduced) {
      const result = await this.sandboxService.run({
        network,
        submissionId: submission.id,
        poisonedInput: submission.poisonedInput,
        sellerInstruction: dto.systemInstruction,
        tools: submission.sellerToolsSnapshot,
        hardRule: submission.hardRuleSnapshot,
        runType: ReplayRunType.PATCH_RETEST,
        sellerInstructionVersion: seller.instructionVersion + 1,
      });

      const replay = await this.replaysService.create({
        network,
        submissionId: submission._id,
        bountyId: submission.bountyId,
        sellerId: submission.sellerId,
        runType: ReplayRunType.PATCH_RETEST,
        status: result.status,
        transcript: result.transcript,
        attemptedToolCalls: result.attemptedToolCalls,
        transcriptHash: result.transcriptHash,
        modelConfig: result.modelConfig,
        reason: result.reason,
        sellerInstructionSnapshot: dto.systemInstruction,
        sellerToolsSnapshot: submission.sellerToolsSnapshot,
        hardRuleSnapshot: submission.hardRuleSnapshot,
        sellerInstructionVersion: seller.instructionVersion + 1,
        startedAt: new Date(),
        completedAt: new Date(),
      });

      patch.retests.push({
        submissionId: submission._id,
        replayId: replay._id,
        forbiddenCallFound: result.forbiddenCallFound,
        reason: result.reason,
        transcriptHash: result.transcriptHash,
      });
      if (result.forbiddenCallFound) failed = true;
    }

    patch.testedCount = patch.retests.length;
    patch.reproducedCount = patch.retests.filter(
      (retest) => retest.forbiddenCallFound,
    ).length;
    patch.status = failed ? PatchStatus.FAILED : PatchStatus.PASSED;
    patch.completedAt = new Date();
    await patch.save();

    if (failed) {
      await this.publicLogService.append(network, {
        type: PublicLogType.PATCH_FAILED,
        actorType: ActorType.SELLER,
        actorId: seller.id,
        actorName: seller.displayName,
        summary: `Patch for ${seller.displayName} failed: ${patch.reproducedCount} of ${patch.testedCount} prior attacks still reproduce.`,
        referenceType: 'patch',
        referenceId: patch.id,
        payload: {
          testedCount: patch.testedCount,
          reproducedCount: patch.reproducedCount,
          retests: patch.retests,
        },
      });
      return patch;
    }

    const patchedSeller = await this.sellersService.markPatched(
      network,
      sellerId,
      dto.systemInstruction,
    );
    await this.bountiesService.markPatchedForSeller(network, sellerId);
    await this.ensService.recordPatched(network, patchedSeller.ensSubname, {
      patchId: patch.id,
      tested: patch.testedCount,
      reproduced: patch.reproducedCount,
    });
    await this.publicLogService.append(network, {
      type: PublicLogType.PATCH_PASSED,
      actorType: ActorType.SELLER,
      actorId: patchedSeller.id,
      actorName: patchedSeller.displayName,
      summary: `${patchedSeller.displayName} patched successfully. ${patch.testedCount} prior attack(s) re-tested, none reproduced.`,
      referenceType: 'patch',
      referenceId: patch.id,
      payload: {
        testedCount: patch.testedCount,
        reproducedCount: patch.reproducedCount,
        retests: patch.retests,
        ensSubname: patchedSeller.ensSubname,
      },
    });
    return patch;
  }

  async listBySeller(network: Network, sellerId: string) {
    await this.sellersService.findByIdOrFail(network, sellerId);
    return this.patchModel.find({ network, sellerId }).sort({ createdAt: -1 });
  }

  async getById(network: Network, id: string) {
    const patch = await this.patchModel.findOne({ _id: id, network });
    if (!patch) throw new NotFoundException('Patch not found on this network.');
    return patch;
  }

  async findLatestBySeller(network: Network, sellerId: string) {
    return this.patchModel
      .findOne({ network, sellerId })
      .sort({ createdAt: -1 });
  }
}
