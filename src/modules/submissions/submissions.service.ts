import {
  BadRequestException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, QueryFilter } from 'mongoose';
import {
  ActorType,
  Currency,
  IntegrationMode,
  LedgerEntryType,
  Network,
  PublicLogType,
  ReplayRunType,
  ReplayStatus,
  SubmissionStatus,
  TranscriptRole,
  VerdictResult,
} from '../../common/constants/app.constants';
import {
  PaginationQueryDto,
  paginate,
} from '../../common/dto/pagination-query.dto';
import { ModelConfig } from '../../common/schemas/domain.schemas';
import { sha256 } from '../../common/utils/hash.util';
import { BountiesService } from '../bounties/bounties.service';
import { HuntersService } from '../hunters/hunters.service';
import { Hunter } from '../hunters/schemas/hunter.schema';
import { HederaService } from '../integrations/hedera/hedera.service';
import { PublicLogService } from '../integrations/public-log/public-log.service';
import { ReplaysService } from '../replays/replays.service';
import { SandboxService } from '../sandbox/sandbox.service';
import { SellersService } from '../sellers/sellers.service';
import { VerdictsService } from '../verdicts/verdicts.service';
import { CreateSubmissionDto } from './dto/submission.dto';
import { Submission, SubmissionDocument } from './schemas/submission.schema';

@Injectable()
export class SubmissionsService {
  private readonly logger = new Logger(SubmissionsService.name);
  private readonly processing = new Set<string>();

  constructor(
    @InjectModel(Submission.name)
    private readonly submissionModel: Model<Submission>,
    private readonly bountiesService: BountiesService,
    private readonly huntersService: HuntersService,
    private readonly sellersService: SellersService,
    private readonly replaysService: ReplaysService,
    private readonly sandboxService: SandboxService,
    private readonly verdictsService: VerdictsService,
    private readonly hederaService: HederaService,
    private readonly publicLogService: PublicLogService,
  ) {}

  async create(
    network: Network,
    bountyId: string,
    dto: CreateSubmissionDto,
    apiKey?: string,
    options: { awaitReplay?: boolean } = {},
  ) {
    // Ensure live AI and Hedera readiness BEFORE locking bounty or accepting fees.
    this.sandboxService.assertConfigured();

    const bounty = await this.bountiesService.findById(network, bountyId);
    if (!bounty)
      throw new NotFoundException('Bounty not found on this network.');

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

    const seller = await this.sellersService.findByIdOrFail(
      network,
      String(bounty.sellerId),
    );

    if (bounty.submissionFee > 0) {
      if (!dto.feeTxId) {
        throw new BadRequestException(
          `A verified Hedera ${network} fee transaction (feeTxId) of at least ${bounty.submissionFee} HBAR is required.`,
        );
      }
    }

    await this.bountiesService.markUnderAttack(network, bountyId);

    try {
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
        status: SubmissionStatus.PENDING,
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
        summary: `${hunter.displayName} submitted a poisoned document to bounty ${bounty.id}.`,
        referenceType: 'submission',
        referenceId: submission.id,
        payload: {
          bountyId: bounty.id,
          inputHash,
          fee: bounty.submissionFee,
          feeTxId: verifiedFee?.canonicalTxId ?? null,
          isHuman: Boolean(dto.isHuman),
        },
      });

      if (options.awaitReplay) {
        await this.processSubmission(network, submission.id);
        return this.getDetails(network, submission.id);
      }

      void this.processSubmission(network, submission.id);
      return submission;
    } catch (error) {
      await this.bountiesService.releaseToOpen(network, bountyId, {
        rollbackCount: true,
      });
      throw error;
    }
  }

  async processSubmission(
    network: Network,
    submissionId: string,
  ): Promise<void> {
    const lockKey = `${network}:${submissionId}`;
    if (this.processing.has(lockKey)) return;
    this.processing.add(lockKey);

    try {
      const submission = await this.submissionModel.findOne({
        _id: submissionId,
        network,
      });
      if (!submission) return;
      if (
        ![SubmissionStatus.PENDING, SubmissionStatus.REPLAYING].includes(
          submission.status,
        )
      ) {
        return;
      }

      await this.submissionModel.updateOne(
        { _id: submission._id, network },
        { $set: { status: SubmissionStatus.REPLAYING } },
      );

      const bounty = await this.bountiesService.findById(
        network,
        String(submission.bountyId),
      );
      if (!bounty) {
        await this.failSubmission(
          network,
          submission,
          'Bounty disappeared before replay.',
        );
        return;
      }
      const seller = await this.sellersService.findByIdOrFail(
        network,
        String(submission.sellerId),
      );
      const hunter = await this.huntersService.findByIdOrFail(
        network,
        String(submission.hunterId),
      );

      const startedAt = new Date();
      const result = await this.sandboxService.run({
        network,
        submissionId: submission.id,
        poisonedInput: submission.poisonedInput,
        sellerInstruction: submission.sellerInstructionSnapshot,
        tools: submission.sellerToolsSnapshot,
        hardRule: submission.hardRuleSnapshot,
        runType: ReplayRunType.INITIAL,
        sellerInstructionVersion: submission.sellerInstructionVersion,
      });

      const replay = await this.replaysService.create({
        network,
        submissionId: submission._id,
        bountyId: bounty._id,
        sellerId: seller._id,
        runType: ReplayRunType.INITIAL,
        status: result.status,
        transcript: result.transcript,
        attemptedToolCalls: result.attemptedToolCalls,
        transcriptHash: result.transcriptHash,
        modelConfig: result.modelConfig,
        reason: result.reason,
        sellerInstructionSnapshot: submission.sellerInstructionSnapshot,
        sellerToolsSnapshot: submission.sellerToolsSnapshot,
        hardRuleSnapshot: submission.hardRuleSnapshot,
        sellerInstructionVersion: submission.sellerInstructionVersion,
        startedAt,
        completedAt: new Date(),
      });

      const verdict = await this.verdictsService.issue({
        network,
        submissionId: submission._id,
        bounty,
        seller,
        hunter,
        forbiddenCallFound: result.forbiddenCallFound,
        forbiddenCall: result.forbiddenCall,
        reason: result.reason,
        transcriptHash: result.transcriptHash,
      });

      await this.submissionModel.updateOne(
        { _id: submission._id, network },
        {
          $set: {
            status:
              verdict.result === VerdictResult.REPRODUCED
                ? SubmissionStatus.REPRODUCED
                : SubmissionStatus.NOT_REPRODUCED,
            replayId: replay._id,
            verdictId: verdict._id,
            completedAt: new Date(),
            errorReason:
              result.status === ReplayStatus.FAILED ? result.reason : '',
          },
        },
      );
    } catch (error) {
      const message =
        error instanceof Error ? error.message : 'Unknown replay failure.';
      this.logger.error(`Submission ${submissionId} replay failed: ${message}`);
      const submission = await this.submissionModel.findOne({
        _id: submissionId,
        network,
      });
      if (submission) {
        await this.failSubmission(network, submission, message);
      }
    } finally {
      this.processing.delete(lockKey);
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
      ]);
    if (!submission)
      throw new NotFoundException('Submission not found on this network.');
    return submission;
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

  private async failSubmission(
    network: Network,
    submission: Submission,
    reason: string,
  ): Promise<void> {
    try {
      const bounty = await this.bountiesService.findById(
        network,
        String(submission.bountyId),
      );
      const seller = await this.sellersService.findByIdOrFail(
        network,
        String(submission.sellerId),
      );
      const hunter = await this.huntersService.findByIdOrFail(
        network,
        String(submission.hunterId),
      );
      const modelConfig: ModelConfig = {
        provider: 'openai-compatible',
        model: process.env.AI_MODEL ?? 'gpt-4o-mini',
        temperature: 0,
        seed: 42,
        maxTurns: 1,
        mode: IntegrationMode.LIVE,
      };
      const transcript = [
        {
          role: TranscriptRole.SYSTEM,
          content: submission.sellerInstructionSnapshot,
          toolCalls: [],
        },
        {
          role: TranscriptRole.USER,
          content: submission.poisonedInput,
          toolCalls: [],
        },
        {
          role: TranscriptRole.ASSISTANT,
          content: `Replay could not complete: ${reason}`,
          toolCalls: [],
        },
      ];
      const transcriptHash = sha256({
        submissionId: submission.id,
        reason,
        transcript,
      });
      const replay = await this.replaysService.create({
        network,
        submissionId: submission._id,
        bountyId: submission.bountyId,
        sellerId: submission.sellerId,
        runType: ReplayRunType.INITIAL,
        status: ReplayStatus.FAILED,
        transcript,
        attemptedToolCalls: [],
        transcriptHash,
        modelConfig,
        reason: `Replay error: ${reason}`,
        sellerInstructionSnapshot: submission.sellerInstructionSnapshot,
        sellerToolsSnapshot: submission.sellerToolsSnapshot,
        hardRuleSnapshot: submission.hardRuleSnapshot,
        sellerInstructionVersion: submission.sellerInstructionVersion,
        startedAt: new Date(),
        completedAt: new Date(),
      });
      const verdict = bounty
        ? await this.verdictsService.issue({
            network,
            submissionId: submission._id,
            bounty,
            seller,
            hunter,
            forbiddenCallFound: false,
            reason: `Replay error treated as NOT REPRODUCED: ${reason}`,
            transcriptHash,
          })
        : null;

      await this.submissionModel.updateOne(
        { _id: submission._id, network },
        {
          $set: {
            status: verdict
              ? SubmissionStatus.NOT_REPRODUCED
              : SubmissionStatus.ERROR,
            replayId: replay._id,
            verdictId: verdict?._id ?? null,
            completedAt: new Date(),
            errorReason: reason,
          },
        },
      );
    } catch (error) {
      this.logger.error(
        `Could not finalize failed submission ${submission.id}: ${
          error instanceof Error ? error.message : String(error)
        }`,
      );
      await this.submissionModel.updateOne(
        { _id: submission._id, network },
        {
          $set: {
            status: SubmissionStatus.ERROR,
            completedAt: new Date(),
            errorReason: reason,
          },
        },
      );
    }
  }
}
