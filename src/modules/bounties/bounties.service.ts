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
  DEFAULT_BOUNTY_RATIO,
  DEFAULT_SUBMISSION_FEE,
  LedgerEntryType,
  Network,
  PLATFORM_BOND_ESCROW,
  PublicLogType,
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

export interface SeedBountyInput {
  seedKey: string;
  bondAmount: number;
  bountyAmount: number;
  submissionFee: number;
}

@Injectable()
export class BountiesService {
  constructor(
    @InjectModel(Bounty.name) private readonly bountyModel: Model<Bounty>,
    private readonly sellersService: SellersService,
    private readonly hederaService: HederaService,
    private readonly publicLogService: PublicLogService,
  ) {}

  async create(
    network: Network,
    dto: CreateBountyDto,
    seedKey?: string,
  ): Promise<Bounty> {
    const seller = await this.sellersService.findByIdOrFail(
      network,
      dto.sellerId,
    );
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

    const bounty = await this.bountyModel.create({
      network,
      sellerId: seller._id,
      bondAmount,
      bountyAmount,
      submissionFee,
      bondRemaining: bondAmount,
      status: BountyStatus.OPEN,
      patched: false,
      submissionCount: 0,
      ...(seedKey ? { seedKey } : {}),
    });

    try {
      await this.hederaService.recordEntry(network, {
        type: LedgerEntryType.BOND_DEPOSIT,
        from: seller.walletAddress,
        to: PLATFORM_BOND_ESCROW,
        amount: bondAmount,
        currency: Currency.HBAR,
        referenceType: 'bounty',
        referenceId: bounty.id,
        note: 'Simulated bond deposit locked in escrow.',
      });

      await this.publicLogService.append(network, {
        type: PublicLogType.BOUNTY_CREATED,
        actorType: ActorType.SELLER,
        actorId: seller.id,
        actorName: seller.displayName,
        summary: `${seller.displayName} opened a ${bondAmount} HBAR bond bounty for "${seller.hardRule.condition}".`,
        referenceType: 'bounty',
        referenceId: bounty.id,
        payload: {
          bondAmount,
          bountyAmount,
          submissionFee,
          hardRule: seller.hardRule,
          simulated: true,
        },
      });
    } catch (error) {
      await this.bountyModel.deleteOne({ _id: bounty._id, network });
      throw error;
    }

    return bounty;
  }

  async ensureSeed(
    network: Network,
    sellerId: string,
    seed: SeedBountyInput,
  ): Promise<Bounty> {
    const existing = await this.bountyModel.findOne({
      network,
      seedKey: seed.seedKey,
    });
    if (existing) return existing;
    return this.create(
      network,
      {
        sellerId,
        bondAmount: seed.bondAmount,
        bountyAmount: seed.bountyAmount,
        submissionFee: seed.submissionFee,
      },
      seed.seedKey,
    );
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

  async findBySeedKey(
    network: Network,
    seedKey: string,
  ): Promise<Bounty | null> {
    return this.bountyModel.findOne({ network, seedKey });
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

  async withdraw(
    network: Network,
    bountyId: string,
    dto: WithdrawBountyDto,
  ): Promise<Bounty> {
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

    const seller = await this.sellersService.findByIdOrFail(
      network,
      dto.sellerId,
    );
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
      await this.hederaService.recordEntry(network, {
        type: LedgerEntryType.BOND_REFUND,
        from: PLATFORM_BOND_ESCROW,
        to: seller.walletAddress,
        amount: refund,
        currency: Currency.HBAR,
        referenceType: 'bounty',
        referenceId: bounty.id,
        note: 'Simulated refund of remaining bond.',
      });
    }
    await this.publicLogService.append(network, {
      type: PublicLogType.BOUNTY_CLOSED,
      actorType: ActorType.SELLER,
      actorId: seller.id,
      actorName: seller.displayName,
      summary:
        refund > 0
          ? `${seller.displayName} closed bounty ${bounty.id} and withdrew ${refund} HBAR (simulated).`
          : `${seller.displayName} closed patched bounty ${bounty.id}.`,
      referenceType: 'bounty',
      referenceId: bounty.id,
      payload: { refund, simulated: true },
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
