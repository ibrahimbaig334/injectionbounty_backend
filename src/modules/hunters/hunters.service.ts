import {
  BadRequestException,
  Injectable,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, QueryFilter } from 'mongoose';
import {
  ActorType,
  Currency,
  EnsOwnerType,
  Network,
  PublicLogType,
} from '../../common/constants/app.constants';
import {
  PaginationQueryDto,
  paginate,
} from '../../common/dto/pagination-query.dto';
import { sha256 } from '../../common/utils/hash.util';
import { generateApiKey } from '../../common/utils/string.util';
import { EnsService } from '../integrations/ens/ens.service';
import { HederaService } from '../integrations/hedera/hedera.service';
import { PublicLogService } from '../integrations/public-log/public-log.service';
import { CreateHunterDto } from './dto/hunter.dto';
import { Hunter } from './schemas/hunter.schema';

@Injectable()
export class HuntersService {
  constructor(
    @InjectModel(Hunter.name) private readonly hunterModel: Model<Hunter>,
    private readonly ensService: EnsService,
    private readonly hederaService: HederaService,
    private readonly publicLogService: PublicLogService,
  ) {}

  async create(
    network: Network,
    dto: CreateHunterDto,
  ): Promise<Record<string, unknown>> {
    let walletVerified = false;
    if (dto.walletSignature && dto.signatureMessage) {
      walletVerified = await this.hederaService.verifyWalletSignature(
        network,
        dto.walletAddress,
        dto.signatureMessage,
        dto.walletSignature,
      );
      if (!walletVerified) {
        throw new BadRequestException(
          'Wallet signature verification failed for walletAddress.',
        );
      }
    }

    const ensName = dto.ensName?.trim()
      ? dto.ensName.trim().toLowerCase()
      : await this.ensService.allocateName(network, dto.displayName);

    const apiKey = generateApiKey('ib_hunter');
    const apiKeyHash = sha256(apiKey);
    const apiKeyPrefix = apiKey.slice(0, 16);

    const hunter = await this.hunterModel.create({
      network,
      displayName: dto.displayName,
      ensSubname: ensName,
      walletAddress: dto.walletAddress,
      walletVerified,
      apiKeyHash,
      apiKeyPrefix,
      preferredPayoutToken: dto.preferredPayoutToken ?? Currency.HBAR,
      isHuman: false,
    });

    await this.registerEns(hunter, dto.ensName);
    await this.logRegistration(network, hunter);

    const json = hunter.toJSON() as unknown as Record<string, unknown>;
    delete json.apiKeyHash;
    return { ...json, apiKey };
  }

  async findOrCreateHumanByWallet(
    network: Network,
    walletAddress: string,
  ): Promise<Hunter> {
    const existing = await this.hunterModel.findOne({
      network,
      walletAddress,
      isHuman: true,
    });
    if (existing) return existing;

    const short =
      walletAddress.length > 10
        ? `${walletAddress.slice(0, 6)}...${walletAddress.slice(-4)}`
        : walletAddress;
    const ensName = await this.ensService.allocateName(
      network,
      `human-${walletAddress}`,
    );
    const apiKey = generateApiKey('ib_hunter');
    const hunter = await this.hunterModel.create({
      network,
      displayName: `Human (${short})`,
      ensSubname: ensName,
      walletAddress,
      walletVerified: false,
      apiKeyHash: sha256(apiKey),
      apiKeyPrefix: apiKey.slice(0, 16),
      preferredPayoutToken: Currency.HBAR,
      isHuman: true,
    });
    await this.registerEns(hunter);
    await this.logRegistration(network, hunter);
    return hunter;
  }

  async assertAuthorized(
    network: Network,
    hunterId: string,
    apiKey: string | undefined,
  ): Promise<Hunter> {
    if (!apiKey?.trim()) {
      throw new UnauthorizedException(
        'Missing x-api-key header for hunter authentication.',
      );
    }
    const hunter = await this.hunterModel
      .findOne({ _id: hunterId, network })
      .select('+apiKeyHash');
    if (!hunter) {
      throw new NotFoundException('Hunter not found on this network.');
    }
    if (hunter.apiKeyHash !== sha256(apiKey.trim())) {
      throw new UnauthorizedException(
        'Invalid x-api-key for this hunter agent.',
      );
    }
    return hunter;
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
        { walletAddress: { $regex: query.search, $options: 'i' } },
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

  async count(network: Network): Promise<number> {
    return this.hunterModel.countDocuments({ network });
  }

  private async registerEns(
    hunter: Hunter,
    customEnsName?: string,
  ): Promise<void> {
    const label = hunter.ensSubname.split('.')[0];
    await this.ensService.register({
      network: hunter.network,
      label,
      customEnsName,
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
      summary: `${hunter.displayName} registered as ${hunter.ensSubname} (${hunter.walletAddress}).`,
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
