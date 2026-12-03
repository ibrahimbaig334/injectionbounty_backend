import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, QueryFilter } from 'mongoose';
import {
  ActorType,
  Currency,
  EnsOwnerType,
  HUMAN_HUNTER_SEED,
  INITIAL_HUNTER_BALANCE,
  Network,
  PublicLogType,
} from '../../common/constants/app.constants';
import {
  PaginationQueryDto,
  paginate,
} from '../../common/dto/pagination-query.dto';
import { roundAmount } from '../../common/utils/amount.util';
import { generateSimulatedWallet } from '../../common/utils/string.util';
import { EnsService } from '../integrations/ens/ens.service';
import { PublicLogService } from '../integrations/public-log/public-log.service';
import { CreateHunterDto } from './dto/hunter.dto';
import { Hunter } from './schemas/hunter.schema';

export interface SeedHunterInput {
  seedKey: string;
  displayName: string;
  ensLabel: string;
  walletAddress: string;
  preferredPayoutToken: Currency;
  balances: { HBAR: number; USDC: number; WHBAR: number };
  isHuman?: boolean;
}

@Injectable()
export class HuntersService {
  constructor(
    @InjectModel(Hunter.name) private readonly hunterModel: Model<Hunter>,
    private readonly ensService: EnsService,
    private readonly publicLogService: PublicLogService,
  ) {}

  async create(network: Network, dto: CreateHunterDto): Promise<Hunter> {
    const ensName = await this.ensService.allocateName(
      network,
      dto.displayName,
    );
    const hunter = await this.hunterModel.create({
      network,
      displayName: dto.displayName,
      ensSubname: ensName,
      walletAddress: dto.walletAddress ?? generateSimulatedWallet(),
      preferredPayoutToken: dto.preferredPayoutToken ?? Currency.HBAR,
      balances: { HBAR: INITIAL_HUNTER_BALANCE, USDC: 0, WHBAR: 0 },
      isHuman: false,
    });
    await this.registerEns(hunter);
    await this.logRegistration(network, hunter);
    return hunter;
  }

  async ensureSeed(network: Network, seed: SeedHunterInput): Promise<Hunter> {
    const existing = await this.hunterModel.findOne({
      network,
      seedKey: seed.seedKey,
    });
    if (existing) return existing;

    const ensName = await this.ensService.allocateName(network, seed.ensLabel);
    const hunter = await this.hunterModel.create({
      network,
      displayName: seed.displayName,
      ensSubname: ensName,
      walletAddress: seed.walletAddress,
      preferredPayoutToken: seed.preferredPayoutToken,
      balances: seed.balances,
      isHuman: seed.isHuman ?? false,
      seedKey: seed.seedKey,
    });
    await this.registerEns(hunter);
    await this.logRegistration(network, hunter);
    return hunter;
  }

  async ensureHuman(network: Network): Promise<Hunter> {
    return this.ensureSeed(network, HUMAN_HUNTER_SEED);
  }

  async findAll(
    network: Network,
    query: PaginationQueryDto & { search?: string },
  ) {
    const filter: QueryFilter<Hunter> = { network };
    if (query.search) {
      filter.$or = [
        { displayName: { $regex: query.search, $options: 'i' } },
        { ensSubname: { $regex: query.search, $options: 'i' } },
      ];
    }
    const [items, total] = await Promise.all([
      this.hunterModel
        .find(filter)
        .sort({ createdAt: -1 })
        .skip((query.page - 1) * query.limit)
        .limit(query.limit),
      this.hunterModel.countDocuments(filter),
    ]);
    return paginate(items, total, query.page, query.limit);
  }

  async findByIdOrFail(network: Network, id: string): Promise<Hunter> {
    const hunter = await this.hunterModel.findOne({ _id: id, network });
    if (!hunter)
      throw new NotFoundException('Hunter not found on this network.');
    return hunter;
  }

  async findBySeedKey(
    network: Network,
    seedKey: string,
  ): Promise<Hunter | null> {
    return this.hunterModel.findOne({ network, seedKey });
  }

  async deductFee(
    network: Network,
    hunterId: string,
    amount: number,
  ): Promise<Hunter> {
    if (amount <= 0) return this.findByIdOrFail(network, hunterId);
    const hunter = await this.hunterModel.findOneAndUpdate(
      {
        _id: hunterId,
        network,
        'balances.HBAR': { $gte: amount },
      },
      { $inc: { 'balances.HBAR': -roundAmount(amount) } },
      { new: true },
    );
    if (!hunter) {
      throw new BadRequestException(
        'Hunter has insufficient simulated HBAR to pay the submission fee.',
      );
    }
    return hunter;
  }

  async credit(
    network: Network,
    hunterId: string,
    token: Currency,
    amount: number,
  ): Promise<void> {
    if (amount <= 0) return;
    await this.hunterModel.updateOne(
      { _id: hunterId, network },
      { $inc: { [`balances.${token}`]: roundAmount(amount) } },
    );
  }

  async refundFee(
    network: Network,
    hunterId: string,
    amount: number,
  ): Promise<void> {
    await this.credit(network, hunterId, Currency.HBAR, amount);
  }

  async count(network: Network): Promise<number> {
    return this.hunterModel.countDocuments({ network });
  }

  private async registerEns(hunter: Hunter): Promise<void> {
    const label = hunter.ensSubname.split('.')[0];
    await this.ensService.register({
      network: hunter.network,
      label,
      ownerType: EnsOwnerType.HUNTER,
      ownerId: hunter._id,
      address: hunter.walletAddress,
      records: {
        'injectionbounty.role': hunter.isHuman
          ? 'human-hunter'
          : 'hunter-agent',
        'injectionbounty.wallet': hunter.walletAddress,
        'injectionbounty.preferred-payout-token': hunter.preferredPayoutToken,
      },
    });
  }

  private async logRegistration(
    network: Network,
    hunter: Hunter,
  ): Promise<void> {
    await this.publicLogService.append(network, {
      type: PublicLogType.HUNTER_REGISTERED,
      actorType: hunter.isHuman ? ActorType.HUMAN : ActorType.HUNTER,
      actorId: hunter.id,
      actorName: hunter.displayName,
      summary: `${hunter.displayName} registered as ${hunter.ensSubname}.`,
      referenceType: 'hunter',
      referenceId: hunter.id,
      payload: {
        ensSubname: hunter.ensSubname,
        walletAddress: hunter.walletAddress,
        preferredPayoutToken: hunter.preferredPayoutToken,
      },
    });
  }
}
