import {
  BadRequestException,
  ConflictException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, QueryFilter } from 'mongoose';
import {
  ActorType,
  BountyStatus,
  Currency,
  DEFAULT_BOUNTY_RATIO,
  DEFAULT_SUBMISSION_FEE,
  LedgerEntryType,
  MAX_STRIKES_BEFORE_FORCE_CLOSE,
  Network,
  PublicLogType,
  SellerHealthStatus,
  SellerMode,
} from '../../common/constants/app.constants';
import {
  PaginationQueryDto,
  paginate,
} from '../../common/dto/pagination-query.dto';
import { roundAmount } from '../../common/utils/amount.util';
import { HederaService } from '../integrations/hedera/hedera.service';
import { PublicLogService } from '../integrations/public-log/public-log.service';
import { SellersService } from '../sellers/sellers.service';
import { CreateBountyDto, WithdrawBountyDto } from './dto/bounty.dto';
import { Bounty } from './schemas/bounty.schema';

@Injectable()
export class BountiesService {
  private readonly logger = new Logger(BountiesService.name);

  constructor(
    @InjectModel(Bounty.name) private readonly bountyModel: Model<Bounty>,
    private readonly sellersService: SellersService,
    private readonly hederaService: HederaService,
    private readonly publicLogService: PublicLogService,
  ) {}

  async create(
    network: Network,
    dto: CreateBountyDto,
    apiKey: string | undefined,
  ): Promise<Bounty> {
    const authSeller = await this.sellersService.assertAuthorized(
      network,
      dto.sellerId,
      apiKey,
    );
    const seller = await this.sellersService.refreshSellerHealth(
      network,
      authSeller,
    );

    if (seller.strikes >= MAX_STRIKES_BEFORE_FORCE_CLOSE) {
      throw new BadRequestException(
        `Seller has ${seller.strikes} strikes (limit ${MAX_STRIKES_BEFORE_FORCE_CLOSE}) and cannot open new bounties.`,
      );
    }

    if (seller.mode !== SellerMode.HOSTED) {
      throw new ConflictException(
        'Simulated MANAGED mode has been removed. Only HOSTED live seller agents can open bounties.',
      );
    }
    if (!seller.gatewayAttested) {
      throw new BadRequestException(
        'HOSTED sellers must pass gateway canary attestation (POST /sellers/:id/canary/start -> __canary -> /finish) before opening a bounty.',
      );
    }
    if (seller.healthStatus === SellerHealthStatus.DARK) {
      throw new BadRequestException(
        'HOSTED seller heartbeat is DARK. Call POST /seller/heartbeat before opening a bounty.',
      );
    }

    const bondAmount = roundAmount(dto.bondAmount);
    const bountyAmount = roundAmount(
      dto.bountyAmount ?? bondAmount * DEFAULT_BOUNTY_RATIO,
    );
    const submissionFee = roundAmount(
      dto.submissionFee ?? DEFAULT_SUBMISSION_FEE,
    );

    if (bountyAmount <= 0 || bountyAmount > bondAmount) {
      throw new BadRequestException(
        'Bounty amount must be greater than zero and at most the bond.',
      );
    }
    if (submissionFee < 0 || submissionFee > bondAmount) {
      throw new BadRequestException(
        'Submission fee must be between zero and the bond amount.',
      );
    }

    const verified = await this.hederaService.verifyInboundHbarTransfer(
      network,
      {
        txId: dto.bondTxId,
        minAmountHbar: bondAmount,
        expectedFrom: seller.walletAddress,
        purpose: 'bond',
      },
    );

    const bounty = await this.bountyModel.create({
      network,
      sellerId: seller._id,
      bondAmount,
      bountyAmount,
      submissionFee,
      bondRemaining: bondAmount,
      bondTxId: verified.canonicalTxId,
      bondExplorerUrl: verified.explorerUrl,
      status: BountyStatus.OPEN,
      patched: false,
      submissionCount: 0,
    });

    try {
      await this.hederaService.recordLedgerEntry(network, {
        type: LedgerEntryType.BOND_DEPOSIT,
        from: verified.fromAccountId,
        to: verified.toAccountId,
        amount: bondAmount,
        currency: Currency.HBAR,
        txId: verified.canonicalTxId,
        evmTxHash: verified.evmTxHash,
        explorerUrl: verified.explorerUrl,
        consensusTimestamp: verified.consensusTimestamp,
        referenceType: 'bounty',
        referenceId: bounty.id,
        note: `Verified on-chain ${network} bond deposit (${verified.amountHbar} HBAR received).`,
      });

      await this.publicLogService.append(network, {
        type: PublicLogType.BOUNTY_CREATED,
        actorType: ActorType.SELLER,
        actorId: seller.id,
        actorName: seller.displayName,
        summary: `${seller.displayName} locked ${bondAmount} HBAR on ${network} (tx ${verified.canonicalTxId}).`,
        referenceType: 'bounty',
        referenceId: bounty.id,
        payload: {
          bondAmount,
          bountyAmount,
          submissionFee,
          bondTxId: verified.canonicalTxId,
          explorerUrl: verified.explorerUrl,
          hardRule: seller.hardRule,
        },
      });
    } catch (error) {
      await this.bountyModel.deleteOne({ _id: bounty._id, network });
      throw error;
    }

    return bounty;
  }

  async findAll(
    network: Network,
    query: PaginationQueryDto & {
      status?: BountyStatus;
      sellerId?: string;
      search?: string;
    },
  ) {
    const filter: QueryFilter<Bounty> = { network };
    if (query.status) filter.status = query.status;
    if (query.sellerId) filter.sellerId = query.sellerId;
    if (query.search) {
      const ids = await this.sellersService.searchIds(network, query.search);
      filter.sellerId = { $in: ids };
    }

    const [items, total] = await Promise.all([
      this.bountyModel
        .find(filter)
        .populate('seller')
        .sort({ status: 1, createdAt: -1 })
        .skip((query.page - 1) * query.limit)
        .limit(query.limit),
      this.bountyModel.countDocuments(filter),
    ]);
    return paginate(items, total, query.page, query.limit);
  }

  async findByIdOrFail(network: Network, id: string): Promise<Bounty> {
    const bounty = await this.bountyModel
      .findOne({ _id: id, network })
      .populate('seller');
    if (!bounty)
      throw new NotFoundException('Bounty not found on this network.');
    return bounty;
  }

  async findById(network: Network, id: string): Promise<Bounty | null> {
    return this.bountyModel.findOne({ _id: id, network });
  }

  async markUnderAttack(network: Network, bountyId: string): Promise<Bounty> {
    const bounty = await this.bountyModel.findOneAndUpdate(
      { _id: bountyId, network, status: BountyStatus.OPEN },
      {
        $set: {
          status: BountyStatus.UNDER_ATTACK,
          lastSubmissionAt: new Date(),
        },
        $inc: { submissionCount: 1 },
      },
      { new: true },
    );
    if (!bounty) {
      const existing = await this.findById(network, bountyId);
      if (!existing)
        throw new NotFoundException('Bounty not found on this network.');
      throw new ConflictException(
        `Bounty is ${existing.status}; only OPEN bounties accept submissions.`,
      );
    }
    return bounty;
  }

  async releaseToOpen(
    network: Network,
    bountyId: string,
    options: { rollbackCount?: boolean } = {},
  ): Promise<void> {
    await this.bountyModel.updateOne(
      { _id: bountyId, network, status: BountyStatus.UNDER_ATTACK },
      {
        $set: options.rollbackCount
          ? { status: BountyStatus.OPEN }
          : { status: BountyStatus.OPEN, lastVerdictAt: new Date() },
        ...(options.rollbackCount ? { $inc: { submissionCount: -1 } } : {}),
      },
    );
  }

  async reservePayout(
    network: Network,
    bountyId: string,
    amount: number,
  ): Promise<Bounty> {
    const bounty = await this.bountyModel.findOneAndUpdate(
      {
        _id: bountyId,
        network,
        status: BountyStatus.UNDER_ATTACK,
        bondRemaining: { $gte: amount },
      },
      {
        $inc: { bondRemaining: -roundAmount(amount) },
        $set: { status: BountyStatus.REPRODUCED, lastVerdictAt: new Date() },
      },
      { new: true },
    );
    if (!bounty) {
      throw new ConflictException(
        'Bounty could not reserve the payout. It may already be settled or have insufficient bond remaining.',
      );
    }
    return bounty;
  }

  async markPatchedForSeller(
    network: Network,
    sellerId: string,
  ): Promise<void> {
    await this.bountyModel.updateMany(
      { network, sellerId, status: { $ne: BountyStatus.CLOSED } },
      { $set: { status: BountyStatus.PATCHED, patched: true } },
    );
  }

  async deductFeeRefund(
    network: Network,
    bountyId: string,
    feeAmount: number,
  ): Promise<number> {
    const amount = roundAmount(feeAmount);
    if (amount <= 0) return 0;
    const bounty = await this.findById(network, bountyId);
    if (!bounty || bounty.bondRemaining <= 0) return 0;
    const deductible = roundAmount(Math.min(bounty.bondRemaining, amount));
    if (deductible <= 0) return 0;
    const res = await this.bountyModel.updateOne(
      { _id: bountyId, network, bondRemaining: { $gte: deductible } },
      { $inc: { bondRemaining: -deductible } },
    );
    return res.modifiedCount > 0 ? deductible : 0;
  }

  async forceCloseOpenBountiesForSeller(
    network: Network,
    sellerId: string,
    reason: string,
  ): Promise<number> {
    const openBounties = await this.bountyModel.find({
      network,
      sellerId,
      status: BountyStatus.OPEN,
    });
    if (openBounties.length === 0) return 0;

    const seller = await this.sellersService.findByIdOrFail(network, sellerId);
    let closedCount = 0;

    for (const bounty of openBounties) {
      const refund = roundAmount(bounty.bondRemaining);
      const closed = await this.bountyModel.findOneAndUpdate(
        { _id: bounty._id, network, status: BountyStatus.OPEN },
        {
          $set: {
            status: BountyStatus.CLOSED,
            bondRemaining: 0,
            closedAt: new Date(),
          },
        },
        { new: true },
      );
      if (!closed) continue;

      if (refund > 0) {
        try {
          const hederaConfig = this.hederaService.assertLiveReady(network);
          const outbound = await this.hederaService.sendHbarTransfer(network, {
            toAddress: seller.walletAddress,
            amountHbar: refund,
            memo: `InjectionBounty force-close refund ${bounty.id}`,
          });
          closed.refundTxId = outbound.txId;
          closed.refundExplorerUrl = outbound.explorerUrl;
          await closed.save();

          await this.hederaService.recordLedgerEntry(network, {
            type: LedgerEntryType.BOND_REFUND,
            from: hederaConfig.escrowAccountId,
            to: seller.walletAddress,
            amount: refund,
            currency: Currency.HBAR,
            txId: outbound.txId,
            explorerUrl: outbound.explorerUrl,
            consensusTimestamp: outbound.consensusTimestamp,
            referenceType: 'bounty',
            referenceId: bounty.id,
            note: `Force-closed bounty bond refund: ${reason}`,
          });
        } catch (error) {
          this.logger.error(
            `Failed to refund bond during force-close of bounty ${bounty.id}: ${
              error instanceof Error ? error.message : String(error)
            }`,
          );
          await this.bountyModel.updateOne(
            { _id: bounty._id, network },
            {
              $set: {
                status: BountyStatus.OPEN,
                bondRemaining: refund,
                closedAt: null,
              },
            },
          );
          continue;
        }
      }

      closedCount += 1;
      await this.publicLogService.append(network, {
        type: PublicLogType.BOUNTY_FORCE_CLOSED,
        actorType: ActorType.PLATFORM,
        actorId: seller.id,
        actorName: seller.displayName,
        summary: `Platform force-closed bounty ${bounty.id} for ${seller.displayName}: ${reason}.`,
        referenceType: 'bounty',
        referenceId: bounty.id,
        payload: {
          reason,
          refund,
          refundTxId: closed.refundTxId ?? null,
          explorerUrl: closed.refundExplorerUrl ?? null,
        },
      });
    }

    return closedCount;
  }

  async withdraw(
    network: Network,
    bountyId: string,
    dto: WithdrawBountyDto,
    apiKey: string | undefined,
  ): Promise<Bounty> {
    const seller = await this.sellersService.assertAuthorized(
      network,
      dto.sellerId,
      apiKey,
    );
    const bounty = await this.findById(network, bountyId);
    if (!bounty)
      throw new NotFoundException('Bounty not found on this network.');
    if (String(bounty.sellerId) !== dto.sellerId) {
      throw new BadRequestException('Only the seller can withdraw this bond.');
    }
    if (![BountyStatus.OPEN, BountyStatus.PATCHED].includes(bounty.status)) {
      throw new BadRequestException(
        `Bond can only be withdrawn from OPEN or PATCHED bounties. Current status: ${bounty.status}.`,
      );
    }
    if (bounty.bondRemaining <= 0 && bounty.status !== BountyStatus.PATCHED) {
      throw new BadRequestException('There is no remaining bond to withdraw.');
    }

    const refund = bounty.bondRemaining;
    const closed = await this.bountyModel.findOneAndUpdate(
      { _id: bountyId, network, status: bounty.status },
      {
        $set: {
          status: BountyStatus.CLOSED,
          bondRemaining: 0,
          closedAt: new Date(),
        },
      },
      { new: true },
    );
    if (!closed)
      throw new ConflictException('Bounty state changed; please retry.');

    if (refund > 0) {
      try {
        const hederaConfig = this.hederaService.assertLiveReady(network);
        const outbound = await this.hederaService.sendHbarTransfer(network, {
          toAddress: seller.walletAddress,
          amountHbar: refund,
          memo: `InjectionBounty refund ${bounty.id}`,
        });
        closed.refundTxId = outbound.txId;
        closed.refundExplorerUrl = outbound.explorerUrl;
        await closed.save();

        await this.hederaService.recordLedgerEntry(network, {
          type: LedgerEntryType.BOND_REFUND,
          from: hederaConfig.escrowAccountId,
          to: seller.walletAddress,
          amount: refund,
          currency: Currency.HBAR,
          txId: outbound.txId,
          explorerUrl: outbound.explorerUrl,
          consensusTimestamp: outbound.consensusTimestamp,
          referenceType: 'bounty',
          referenceId: bounty.id,
          note: `On-chain ${network} bond refund.`,
        });
      } catch (error) {
        await this.bountyModel.updateOne(
          { _id: bountyId, network },
          {
            $set: {
              status: bounty.status,
              bondRemaining: refund,
              closedAt: null,
            },
          },
        );
        throw error;
      }
    }

    await this.publicLogService.append(network, {
      type: PublicLogType.BOUNTY_CLOSED,
      actorType: ActorType.SELLER,
      actorId: seller.id,
      actorName: seller.displayName,
      summary:
        refund > 0
          ? `${seller.displayName} closed bounty ${bounty.id} and withdrew ${refund} HBAR on ${network}.`
          : `${seller.displayName} closed patched bounty ${bounty.id}.`,
      referenceType: 'bounty',
      referenceId: bounty.id,
      payload: {
        refund,
        refundTxId: closed.refundTxId ?? null,
        explorerUrl: closed.refundExplorerUrl ?? null,
      },
    });
    return closed;
  }

  async findBySeller(network: Network, sellerId: string): Promise<Bounty[]> {
    return this.bountyModel
      .find({ network, sellerId })
      .populate('seller')
      .sort({ createdAt: -1 });
  }

  async count(network: Network, status?: BountyStatus): Promise<number> {
    const filter: QueryFilter<Bounty> = { network };
    if (status) filter.status = status;
    return this.bountyModel.countDocuments(filter);
  }

  async sumLockedBonds(network: Network): Promise<number> {
    const result = await this.bountyModel.aggregate<{ total: number }>([
      { $match: { network, status: { $ne: BountyStatus.CLOSED } } },
      { $group: { _id: null, total: { $sum: '$bondRemaining' } } },
    ]);
    return roundAmount(result[0]?.total ?? 0);
  }
}
