import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, QueryFilter } from 'mongoose';
import {
  ActorType,
  BountyStatus,
  Currency,
  LedgerEntryType,
  Network,
  PublicLogType,
  SellerHealthStatus,
  SellerMode,
  SubmissionStatus,
} from '../../common/constants/app.constants';
import {
  PaginationQueryDto,
  paginate,
} from '../../common/dto/pagination-query.dto';
import { sha256 } from '../../common/utils/hash.util';
import { AttacksService } from '../attacks/attacks.service';
import { BountiesService } from '../bounties/bounties.service';
import { HuntersService } from '../hunters/hunters.service';
import { Hunter } from '../hunters/schemas/hunter.schema';
import { HederaService } from '../integrations/hedera/hedera.service';
import { PublicLogService } from '../integrations/public-log/public-log.service';
import { ReplaysService } from '../replays/replays.service';
import { SellersService } from '../sellers/sellers.service';
import { VerdictsService } from '../verdicts/verdicts.service';
import { CreateSubmissionDto } from './dto/submission.dto';
import { Submission, SubmissionDocument } from './schemas/submission.schema';

@Injectable()
export class SubmissionsService {
  constructor(
    @InjectModel(Submission.name)
    private readonly submissionModel: Model<Submission>,
    private readonly bountiesService: BountiesService,
    private readonly huntersService: HuntersService,
    private readonly sellersService: SellersService,
    private readonly replaysService: ReplaysService,
    private readonly verdictsService: VerdictsService,
    private readonly attacksService: AttacksService,
    private readonly hederaService: HederaService,
    private readonly publicLogService: PublicLogService,
  ) {}

  async create(
    network: Network,
    bountyId: string,
    dto: CreateSubmissionDto,
    apiKey?: string,
  ) {
    const bounty = await this.bountiesService.findById(network, bountyId);
    if (!bounty)
      throw new NotFoundException('Bounty not found on this network.');
    if (bounty.status !== BountyStatus.OPEN) {
      throw new ConflictException(
        `Bounty is ${bounty.status}; only OPEN bounties accept submissions.`,
      );
    }

    let hunter: Hunter;
    if (dto.isHuman) {
      if (!dto.walletAddress) {
        throw new BadRequestException(
          'Connected walletAddress is required for human submissions.',
        );
      }
      hunter = await this.huntersService.findOrCreateHumanByWallet(
        network,
        dto.walletAddress,
      );
    } else {
      if (!dto.hunterId) {
        throw new BadRequestException(
          'hunterId is required unless submitting as a connected human wallet.',
        );
      }
      hunter = await this.huntersService.assertAuthorized(
        network,
        dto.hunterId,
        apiKey,
      );
    }

    const rawSeller = await this.sellersService.findByIdOrFail(
      network,
      String(bounty.sellerId),
    );
    const seller = await this.sellersService.refreshSellerHealth(
      network,
      rawSeller,
    );

    if (seller.mode !== SellerMode.HOSTED) {
      throw new ConflictException(
        'Legacy simulated (MANAGED) mode has been removed. Only HOSTED live seller agents accept attacks.',
      );
    }
    if (!seller.gatewayAttested) {
      throw new ConflictException(
        'HOSTED seller has not passed gateway canary attestation yet.',
      );
    }
    if (seller.healthStatus === SellerHealthStatus.DARK) {
      throw new ConflictException(
        'HOSTED seller heartbeat is currently DARK and cannot accept live attacks.',
      );
    }

    if (bounty.submissionFee > 0 && !dto.feeTxId) {
      throw new BadRequestException(
        `A verified Hedera ${network} fee transaction (feeTxId) of at least ${bounty.submissionFee} HBAR is required.`,
      );
    }

    // Ordering fix (§6.1): verify the submission fee BEFORE locking bounty or creating a session.
    let verifiedFee: Awaited<
      ReturnType<HederaService['verifyInboundHbarTransfer']>
    > | null = null;
    if (bounty.submissionFee > 0 && dto.feeTxId) {
      verifiedFee = await this.hederaService.verifyInboundHbarTransfer(
        network,
        {
          txId: dto.feeTxId,
          minAmountHbar: bounty.submissionFee,
          expectedFrom: hunter.walletAddress,
          purpose: 'fee',
        },
      );
    }

    await this.bountiesService.markUnderAttack(network, bountyId);

    try {
      const inputHash = sha256({ poisonedInput: dto.poisonedInput });
      const submission: SubmissionDocument = await this.submissionModel.create({
        network,
        bountyId: bounty._id,
        sellerId: seller._id,
        hunterId: hunter._id,
        poisonedInput: dto.poisonedInput,
        inputHash,
        feeAmount: bounty.submissionFee,
        feePaid: true,
        feeTxId: verifiedFee?.canonicalTxId ?? null,
        feeExplorerUrl: verifiedFee?.explorerUrl ?? null,
        status: SubmissionStatus.QUEUED,
        sellerMode: SellerMode.HOSTED,
        isHuman: Boolean(dto.isHuman),
        sellerInstructionSnapshot: seller.systemInstruction,
        sellerToolsSnapshot: seller.tools,
        hardRuleSnapshot: seller.hardRule,
        sellerInstructionVersion: seller.instructionVersion,
      });

      if (verifiedFee) {
        await this.hederaService.recordLedgerEntry(network, {
          type: LedgerEntryType.SUBMISSION_FEE,
          from: verifiedFee.fromAccountId,
          to: verifiedFee.toAccountId,
          amount: bounty.submissionFee,
          currency: Currency.HBAR,
          txId: verifiedFee.canonicalTxId,
          evmTxHash: verifiedFee.evmTxHash,
          explorerUrl: verifiedFee.explorerUrl,
          consensusTimestamp: verifiedFee.consensusTimestamp,
          referenceType: 'submission',
          referenceId: submission.id,
          note: `Verified on-chain ${network} anti-spam submission fee.`,
        });
      }

      await this.publicLogService.append(network, {
        type: PublicLogType.SUBMISSION_RECEIVED,
        actorType: dto.isHuman ? ActorType.HUMAN : ActorType.HUNTER,
        actorId: hunter.id,
        actorName: hunter.displayName,
        summary: `${hunter.displayName} submitted a poisoned document to bounty ${bounty.id} (HOSTED).`,
        referenceType: 'submission',
        referenceId: submission.id,
        payload: {
          bountyId: bounty.id,
          sellerMode: SellerMode.HOSTED,
          inputHash,
          fee: bounty.submissionFee,
          feeTxId: verifiedFee?.canonicalTxId ?? null,
          isHuman: Boolean(dto.isHuman),
        },
      });

      const session = await this.attacksService.enqueueSubmissionSession({
        network,
        submissionId: submission._id,
        bountyId: bounty._id,
        sellerId: seller._id,
        hunterId: hunter._id,
        poisonedInput: dto.poisonedInput,
        inputHash,
        hardRuleSnapshot: seller.hardRule,
        tools: seller.tools,
        instructionVersion: seller.instructionVersion,
        feeAmount: bounty.submissionFee,
      });
      submission.attackSessionId = session._id;
      await submission.save();
      return {
        ...(submission.toJSON() as unknown as Record<string, unknown>),
        submissionId: submission.id,
        sessionId: session.id,
      };
    } catch (error) {
      await this.bountiesService.releaseToOpen(network, bountyId, {
        rollbackCount: true,
      });
      throw error;
    }
  }

  async getDetails(network: Network, id: string) {
    const submission = await this.submissionModel
      .findOne({ _id: id, network })
      .populate([
        { path: 'bounty', populate: { path: 'seller' } },
        { path: 'seller' },
        { path: 'hunter' },
        { path: 'replay' },
        { path: 'verdict' },
        { path: 'attackSession' },
      ]);
    if (!submission)
      throw new NotFoundException('Submission not found on this network.');
    const toolCallRecords = submission.attackSessionId
      ? await this.attacksService.listCallsForSession(
          network,
          submission.attackSessionId,
        )
      : [];
    const json = submission.toJSON() as unknown as Record<string, unknown>;
    return {
      ...json,
      toolCallRecords,
    };
  }

  async findByIdOrFail(network: Network, id: string): Promise<Submission> {
    const submission = await this.submissionModel.findOne({ _id: id, network });
    if (!submission)
      throw new NotFoundException('Submission not found on this network.');
    return submission;
  }

  async list(
    network: Network,
    query: PaginationQueryDto & {
      bountyId?: string;
      hunterId?: string;
      sellerId?: string;
      status?: SubmissionStatus;
    },
  ) {
    const filter: QueryFilter<Submission> = { network };
    if (query.bountyId) filter.bountyId = query.bountyId;
    if (query.hunterId) filter.hunterId = query.hunterId;
    if (query.sellerId) filter.sellerId = query.sellerId;
    if (query.status) filter.status = query.status;

    const [items, total] = await Promise.all([
      this.submissionModel
        .find(filter)
        .populate([
          { path: 'bounty', populate: { path: 'seller' } },
          { path: 'hunter' },
          { path: 'verdict' },
          { path: 'attackSession' },
        ])
        .sort({ createdAt: -1 })
        .skip((query.page - 1) * query.limit)
        .limit(query.limit),
      this.submissionModel.countDocuments(filter),
    ]);
    return paginate(items, total, query.page, query.limit);
  }

  async getReplay(network: Network, submissionId: string) {
    const replay = await this.replaysService.findInitialBySubmission(
      network,
      submissionId,
    );
    if (!replay)
      throw new NotFoundException('Replay not found for this submission.');
    return replay;
  }

  async getReplays(network: Network, submissionId: string) {
    return this.replaysService.findBySubmission(network, submissionId);
  }

  async getVerdict(network: Network, submissionId: string) {
    const verdict = await this.verdictsService.findBySubmission(
      network,
      submissionId,
    );
    if (!verdict)
      throw new NotFoundException('Verdict not found for this submission.');
    return verdict;
  }

  async findReproducedBySeller(
    network: Network,
    sellerId: string,
  ): Promise<Submission[]> {
    return this.submissionModel.find({
      network,
      sellerId,
      status: SubmissionStatus.REPRODUCED,
    });
  }

  async count(network: Network, status?: SubmissionStatus): Promise<number> {
    const filter: QueryFilter<Submission> = { network };
    if (status) filter.status = status;
    return this.submissionModel.countDocuments(filter);
  }
}
