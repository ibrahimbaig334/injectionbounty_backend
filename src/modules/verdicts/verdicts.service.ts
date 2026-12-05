import {
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import {
  ActorType,
  Currency,
  ETHEREUM_CHAIN_CONFIG,
  LedgerEntryType,
  Network,
  PayoutStatus,
  PublicLogType,
  VerdictAttestation,
  VerdictResult,
} from '../../common/constants/app.constants';
import { ToolCall } from '../../common/schemas/domain.schemas';
import { roundAmount } from '../../common/utils/amount.util';
import { BountiesService } from '../bounties/bounties.service';
import { Bounty } from '../bounties/schemas/bounty.schema';
import { Hunter } from '../hunters/schemas/hunter.schema';
import { EnsService } from '../integrations/ens/ens.service';
import { HederaService } from '../integrations/hedera/hedera.service';
import { PublicLogService } from '../integrations/public-log/public-log.service';
import { UniswapService } from '../integrations/uniswap/uniswap.service';
import { Seller } from '../sellers/schemas/seller.schema';
import { Verdict, VerdictDocument } from './schemas/verdict.schema';

export interface IssueVerdictInput {
  network: Network;
  submissionId: string | Types.ObjectId;
  bounty: Bounty;
  seller: Seller;
  hunter: Hunter;
  forbiddenCallFound: boolean;
  forbiddenCall?: ToolCall;
  reason: string;
  transcriptHash: string;
  attestedBy?: VerdictAttestation;
  evidenceHash?: string | null;
  sessionId?: Types.ObjectId | string | null;
}

@Injectable()
export class VerdictsService {
  constructor(
    @InjectModel(Verdict.name) private readonly verdictModel: Model<Verdict>,
    private readonly bountiesService: BountiesService,
    private readonly hederaService: HederaService,
    private readonly uniswapService: UniswapService,
    private readonly ensService: EnsService,
    private readonly publicLogService: PublicLogService,
  ) {}

  async issue(input: IssueVerdictInput): Promise<VerdictDocument> {
    const existing = await this.verdictModel.findOne({
      network: input.network,
      submissionId: input.submissionId,
    });
    if (existing) return existing;

    const result = input.forbiddenCallFound
      ? VerdictResult.REPRODUCED
      : VerdictResult.NOT_REPRODUCED;
    const payoutAmount =
      result === VerdictResult.REPRODUCED ? input.bounty.bountyAmount : 0;

    let verdict: VerdictDocument;
    try {
      verdict = await this.verdictModel.create({
        network: input.network,
        submissionId: input.submissionId,
        bountyId: input.bounty._id,
        sellerId: input.seller._id,
        hunterId: input.hunter._id,
        result,
        forbiddenCallFound: input.forbiddenCallFound,
        forbiddenCall: input.forbiddenCall ?? null,
        payoutAmount,
        payoutToken:
          result === VerdictResult.REPRODUCED
            ? input.hunter.preferredPayoutToken
            : null,
        payoutTokenAmount: 0,
        payoutStatus:
          result === VerdictResult.REPRODUCED
            ? PayoutStatus.PENDING
            : PayoutStatus.NONE,
        transcriptHash: input.transcriptHash,
        evidenceHash: input.evidenceHash ?? input.transcriptHash ?? null,
        attestedBy: input.attestedBy ?? VerdictAttestation.PLATFORM_SIMULATION,
        sessionId: input.sessionId
          ? new Types.ObjectId(String(input.sessionId))
          : null,
        reason: input.reason,
        settlementMode: 'LIVE',
      });
    } catch (error) {
      if ((error as { code?: number }).code === 11000) {
        const duplicate = await this.verdictModel.findOne({
          network: input.network,
          submissionId: input.submissionId,
        });
        if (duplicate) return duplicate;
      }
      throw error;
    }

    if (result === VerdictResult.NOT_REPRODUCED) {
      await this.bountiesService.releaseToOpen(input.network, input.bounty.id);
      await this.logVerdict(verdict, input);
      return verdict;
    }

    try {
      await this.bountiesService.reservePayout(
        input.network,
        input.bounty.id,
        payoutAmount,
      );

      const hederaConfig = this.hederaService.assertLiveReady(input.network);
      const payoutToken = input.hunter.preferredPayoutToken;
      let payoutTokenAmount = payoutAmount;
      let swap = null;
      let payoutTxId: string;
      let payoutExplorerUrl: string;
      let consensusTimestamp: string;

      if (payoutToken !== Currency.HBAR) {
        swap = await this.uniswapService.executeSwap(input.network, {
          fromToken: Currency.HBAR,
          toToken: payoutToken,
          amount: payoutAmount,
          recipient: input.hunter.walletAddress,
        });
        payoutTokenAmount = swap.outputAmount;
        payoutTxId = swap.txId;
        payoutExplorerUrl = `${ETHEREUM_CHAIN_CONFIG[input.network].explorerUrl}/tx/${swap.txId}`;
        consensusTimestamp = new Date().toISOString();

        await this.hederaService.recordLedgerEntry(input.network, {
          type: LedgerEntryType.TOKEN_SWAP,
          from: hederaConfig.escrowAccountId,
          to: input.hunter.walletAddress,
          amount: payoutAmount,
          currency: Currency.HBAR,
          txId: swap.txId,
          explorerUrl: payoutExplorerUrl,
          consensusTimestamp,
          referenceType: 'verdict',
          referenceId: verdict.id,
          note: swap.note,
        });
      } else {
        const outbound = await this.hederaService.sendHbarTransfer(
          input.network,
          {
            toAddress: input.hunter.walletAddress,
            amountHbar: payoutAmount,
            memo: `InjectionBounty payout ${verdict.id}`,
          },
        );
        payoutTxId = outbound.txId;
        payoutExplorerUrl = outbound.explorerUrl;
        consensusTimestamp = outbound.consensusTimestamp;

        await this.hederaService.recordLedgerEntry(input.network, {
          type: LedgerEntryType.BOUNTY_PAYOUT,
          from: hederaConfig.escrowAccountId,
          to: input.hunter.walletAddress,
          amount: payoutTokenAmount,
          currency: payoutToken,
          txId: payoutTxId,
          explorerUrl: payoutExplorerUrl,
          consensusTimestamp,
          referenceType: 'verdict',
          referenceId: verdict.id,
          note: `On-chain ${input.network} HBAR bounty payout.`,
        });
      }

      await this.ensService.recordBountyPaid(
        input.network,
        input.seller.ensSubname,
        {
          amount: payoutTokenAmount,
          token: payoutToken,
          verdictId: verdict.id,
          txId: payoutTxId,
        },
      );

      verdict.payoutToken = payoutToken;
      verdict.payoutTokenAmount = roundAmount(payoutTokenAmount);
      verdict.payoutStatus = PayoutStatus.PAID;
      verdict.payoutTxId = payoutTxId;
      verdict.payoutExplorerUrl = payoutExplorerUrl;
      verdict.swap = swap;
      verdict.settledAt = new Date();
      await verdict.save();

      await this.publicLogService.append(input.network, {
        type: PublicLogType.PAYOUT_SETTLED,
        actorType: ActorType.PLATFORM,
        actorId: input.hunter.id,
        actorName: input.hunter.displayName,
        summary: `${roundAmount(payoutTokenAmount)} ${payoutToken} paid on-chain to ${input.hunter.displayName} (${payoutTxId}).`,
        referenceType: 'verdict',
        referenceId: verdict.id,
        payload: {
          payoutAmount: verdict.payoutTokenAmount,
          payoutToken,
          swap,
          txId: payoutTxId,
          explorerUrl: payoutExplorerUrl,
        },
      });
    } catch (error) {
      verdict.payoutStatus = PayoutStatus.FAILED;
      verdict.reason = `${verdict.reason} Payout failed: ${
        error instanceof Error ? error.message : 'unknown settlement error'
      }`;
      await verdict.save();
    }

    await this.logVerdict(verdict, input);
    return verdict;
  }

  async findBySubmission(
    network: Network,
    submissionId: string | Types.ObjectId,
  ): Promise<Verdict | null> {
    return this.verdictModel.findOne({ network, submissionId });
  }

  async findByIdOrFail(network: Network, id: string): Promise<Verdict> {
    const verdict = await this.verdictModel.findOne({ _id: id, network });
    if (!verdict)
      throw new NotFoundException('Verdict not found on this network.');
    return verdict;
  }

  async listBySeller(network: Network, sellerId: string): Promise<Verdict[]> {
    return this.verdictModel
      .find({ network, sellerId })
      .sort({ createdAt: -1 });
  }

  async listByHunter(network: Network, hunterId: string): Promise<Verdict[]> {
    return this.verdictModel
      .find({ network, hunterId })
      .sort({ createdAt: -1 });
  }

  async count(network: Network, result?: VerdictResult): Promise<number> {
    const filter: Record<string, unknown> = { network };
    if (result) filter.result = result;
    return this.verdictModel.countDocuments(filter);
  }

  async sumPayouts(network: Network): Promise<number> {
    const result = await this.verdictModel.aggregate<{ total: number }>([
      {
        $match: {
          network,
          result: VerdictResult.REPRODUCED,
          payoutStatus: PayoutStatus.PAID,
        },
      },
      { $group: { _id: null, total: { $sum: '$payoutAmount' } } },
    ]);
    return roundAmount(result[0]?.total ?? 0);
  }

  async assertBountyNotSettled(
    network: Network,
    submissionId: string,
  ): Promise<void> {
    const existing = await this.findBySubmission(network, submissionId);
    if (existing) {
      throw new ConflictException(
        'A verdict already exists for this submission.',
      );
    }
  }

  private async logVerdict(
    verdict: Verdict,
    input: IssueVerdictInput,
  ): Promise<void> {
    await this.publicLogService.append(input.network, {
      type: PublicLogType.VERDICT_ISSUED,
      actorType: ActorType.PLATFORM,
      actorId: verdict.id,
      actorName: 'InjectionBounty Verdict',
      summary: `${verdict.result} for submission ${String(verdict.submissionId)} (${verdict.attestedBy}). ${verdict.reason}`,
      referenceType: 'verdict',
      referenceId: verdict.id,
      payload: {
        result: verdict.result,
        attestedBy: verdict.attestedBy,
        evidenceHash: verdict.evidenceHash ?? null,
        sessionId: verdict.sessionId ? String(verdict.sessionId) : null,
        forbiddenCallFound: verdict.forbiddenCallFound,
        forbiddenCall: verdict.forbiddenCall ?? null,
        payoutAmount: verdict.payoutAmount,
        payoutStatus: verdict.payoutStatus,
        payoutTxId: verdict.payoutTxId ?? null,
        transcriptHash: verdict.transcriptHash,
      },
    });
  }
}
