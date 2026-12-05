import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import {
  BountyStatus,
  Network,
  PatchStatus,
  SellerHealthStatus,
  SellerMode,
} from '../../common/constants/app.constants';
import { AttacksService } from '../attacks/attacks.service';
import { BountiesService } from '../bounties/bounties.service';
import { SellerPatch } from '../sellers/schemas/seller-patch.schema';
import { SellersService } from '../sellers/sellers.service';
import { CreatePatchDto } from '../submissions/dto/submission.dto';
import { SubmissionsService } from '../submissions/submissions.service';

@Injectable()
export class PatchesService {
  constructor(
    @InjectModel(SellerPatch.name)
    private readonly patchModel: Model<SellerPatch>,
    private readonly sellersService: SellersService,
    private readonly bountiesService: BountiesService,
    private readonly submissionsService: SubmissionsService,
    private readonly attacksService: AttacksService,
  ) {}

  async submit(
    network: Network,
    sellerId: string,
    dto: CreatePatchDto,
    apiKey: string | undefined,
  ) {
    const authSeller = await this.sellersService.assertAuthorized(
      network,
      sellerId,
      apiKey,
    );
    const seller = await this.sellersService.refreshSellerHealth(
      network,
      authSeller,
    );
    if (seller.mode !== SellerMode.HOSTED) {
      throw new ConflictException(
        'Legacy simulated (MANAGED) mode has been removed. Only HOSTED live seller agents can submit patches.',
      );
    }

    const bounties = await this.bountiesService.findBySeller(network, sellerId);
    if (
      bounties.some((bounty) => bounty.status === BountyStatus.UNDER_ATTACK)
    ) {
      throw new ConflictException(
        'An attack is currently active for this seller. Wait for the verdict before patching.',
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

    if (!seller.gatewayAttested) {
      throw new BadRequestException(
        'HOSTED seller must be gateway-attested before verifying a live patch.',
      );
    }
    if (seller.healthStatus === SellerHealthStatus.DARK) {
      throw new ConflictException(
        'HOSTED seller heartbeat is DARK. Bring the seller agent online before submitting a live patch.',
      );
    }

    const patch = await this.patchModel.create({
      network,
      sellerId: seller._id,
      previousInstruction: seller.systemInstruction,
      newInstruction: dto.systemInstruction,
      note: dto.note ?? '',
      patchMode: SellerMode.HOSTED,
      expectedCount: reproduced.length,
      sessionIds: [],
      status: PatchStatus.TESTING,
      retests: [],
    });

    const sessionIds = await this.attacksService.enqueuePatchRetestSessions({
      network,
      seller,
      patch,
      submissions: reproduced,
    });
    patch.sessionIds = sessionIds;
    await patch.save();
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
