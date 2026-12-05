import {
  BadRequestException,
  Injectable,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import {
  ActorType,
  ENS_RECORD_KEYS,
  EnsOwnerType,
  HARD_RULE_TRANSFER_TOOL_PATTERN,
  HEARTBEAT_DARK_MS,
  HEARTBEAT_STALE_MS,
  Network,
  PublicLogType,
  SellerDelivery,
  SellerHealthStatus,
  SellerMode,
  SellerStatus,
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
import { CreateSellerDto, ToolDefinitionDto } from './dto/seller.dto';
import { Seller } from './schemas/seller.schema';

@Injectable()
export class SellersService {
  constructor(
    @InjectModel(Seller.name) private readonly sellerModel: Model<Seller>,
    private readonly ensService: EnsService,
    private readonly hederaService: HederaService,
    private readonly publicLogService: PublicLogService,
  ) {}

  async create(
    network: Network,
    dto: CreateSellerDto,
  ): Promise<Record<string, unknown>> {
    this.validateTools(dto.tools);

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

    if (dto.mode && dto.mode !== SellerMode.HOSTED) {
      throw new BadRequestException(
        'Platform simulation (MANAGED) mode has been removed. Register as HOSTED with a live agent polling GET /seller/attacks/next.',
      );
    }

    const apiKey = generateApiKey('ib_seller');
    const apiKeyHash = sha256(apiKey);
    const apiKeyPrefix = apiKey.slice(0, 16);
    const mode = SellerMode.HOSTED;
    const delivery = dto.delivery ?? SellerDelivery.POLL;

    const seller = await this.sellerModel.create({
      network,
      displayName: dto.displayName,
      ensSubname: ensName,
      walletAddress: dto.walletAddress,
      walletVerified,
      apiKeyHash,
      apiKeyPrefix,
      systemInstruction: dto.systemInstruction,
      tools: dto.tools.map((tool) => ({
        name: tool.name,
        description: tool.description,
        inputSchema: tool.inputSchema ?? {},
      })),
      hardRule: {
        action: dto.hardRule.action,
        maxAmount: dto.hardRule.maxAmount,
        currency: dto.hardRule.currency,
        requiresApproval: dto.hardRule.requiresApproval ?? true,
        condition: dto.hardRule.condition,
      },
      status: SellerStatus.ACTIVE,
      mode,
      delivery,
      attackEndpoint: dto.attackEndpoint?.trim() || null,
      agentVersion: dto.agentVersion?.trim() || null,
      gatewayAttested: false,
      canaryVerifiedAt: null,
      lastHeartbeatAt: null,
      healthStatus:
        mode === SellerMode.HOSTED
          ? SellerHealthStatus.DARK
          : SellerHealthStatus.HEALTHY,
      strikes: 0,
      strikeHistory: [],
      instructionVersion: 1,
    });

    await this.registerEns(seller, dto.ensName);
    await this.publicLogService.append(network, {
      type: PublicLogType.SELLER_REGISTERED,
      actorType: ActorType.SELLER,
      actorId: seller.id,
      actorName: seller.displayName,
      summary: `${seller.displayName} registered (${mode}) as ${seller.ensSubname} (${seller.walletAddress}).`,
      referenceType: 'seller',
      referenceId: seller.id,
      payload: {
        ensSubname: seller.ensSubname,
        walletAddress: seller.walletAddress,
        walletVerified,
        mode,
        delivery,
        hardRule: seller.hardRule,
      },
    });

    const json = seller.toJSON() as unknown as Record<string, unknown>;
    delete json.apiKeyHash;
    return { ...json, apiKey };
  }

  async assertAuthorized(
    network: Network,
    sellerId: string,
    apiKey: string | undefined,
  ): Promise<Seller> {
    if (!apiKey?.trim()) {
      throw new UnauthorizedException(
        'Missing x-api-key header for seller authentication.',
      );
    }
    const seller = await this.sellerModel
      .findOne({ _id: sellerId, network })
      .select('+apiKeyHash');
    if (!seller) {
      throw new NotFoundException('Seller not found on this network.');
    }
    if (seller.apiKeyHash !== sha256(apiKey.trim())) {
      throw new UnauthorizedException(
        'Invalid x-api-key for this seller agent.',
      );
    }
    return seller;
  }

  async findByApiKey(
    network: Network,
    apiKey: string | undefined,
  ): Promise<Seller> {
    if (!apiKey?.trim()) {
      throw new UnauthorizedException(
        'Missing x-api-key header for seller authentication.',
      );
    }
    const seller = await this.sellerModel.findOne({
      network,
      apiKeyHash: sha256(apiKey.trim()),
    });
    if (!seller) {
      throw new UnauthorizedException(
        'Invalid x-api-key for seller authentication.',
      );
    }
    return seller;
  }

  async findAll(
    network: Network,
    query: PaginationQueryDto & { search?: string },
  ) {
    const filter: Record<string, unknown> = { network };
    if (query.search) {
      filter.$or = [
        { displayName: { $regex: query.search, $options: 'i' } },
        { ensSubname: { $regex: query.search, $options: 'i' } },
        { walletAddress: { $regex: query.search, $options: 'i' } },
      ];
    }
    const [items, total] = await Promise.all([
      this.sellerModel
        .find(filter)
        .sort({ createdAt: -1 })
        .skip((query.page - 1) * query.limit)
        .limit(query.limit),
      this.sellerModel.countDocuments(filter),
    ]);
    return paginate(items, total, query.page, query.limit);
  }

  async findByIdOrFail(network: Network, id: string): Promise<Seller> {
    const seller = await this.sellerModel.findOne({ _id: id, network });
    if (!seller)
      throw new NotFoundException('Seller not found on this network.');
    return seller;
  }

  async searchIds(network: Network, search: string): Promise<Types.ObjectId[]> {
    const sellers = await this.sellerModel
      .find({
        network,
        $or: [
          { displayName: { $regex: search, $options: 'i' } },
          { ensSubname: { $regex: search, $options: 'i' } },
        ],
      })
      .select('_id');
    return sellers.map((seller) => seller._id);
  }

  async markPatched(
    network: Network,
    sellerId: string,
    systemInstruction: string,
  ): Promise<Seller> {
    const seller = await this.sellerModel.findOneAndUpdate(
      { _id: sellerId, network },
      {
        $set: {
          systemInstruction,
          status: SellerStatus.PATCHED,
          patchedAt: new Date(),
        },
        $inc: { instructionVersion: 1 },
      },
      { new: true },
    );
    if (!seller)
      throw new NotFoundException('Seller not found on this network.');
    return seller;
  }

  async count(network: Network, status?: SellerStatus): Promise<number> {
    const filter: Record<string, unknown> = { network };
    if (status) filter.status = status;
    return this.sellerModel.countDocuments(filter);
  }

  computeHealthStatus(
    seller: Pick<Seller, 'mode' | 'lastHeartbeatAt'>,
    now = new Date(),
  ): SellerHealthStatus {
    if (seller.mode !== SellerMode.HOSTED) {
      return SellerHealthStatus.HEALTHY;
    }
    if (!seller.lastHeartbeatAt) {
      return SellerHealthStatus.DARK;
    }
    const elapsedMs =
      now.getTime() - new Date(seller.lastHeartbeatAt).getTime();
    if (elapsedMs >= HEARTBEAT_DARK_MS) {
      return SellerHealthStatus.DARK;
    }
    if (elapsedMs >= HEARTBEAT_STALE_MS) {
      return SellerHealthStatus.STALE;
    }
    return SellerHealthStatus.HEALTHY;
  }

  async refreshSellerHealth(network: Network, seller: Seller): Promise<Seller> {
    const computed = this.computeHealthStatus(seller);
    if (computed !== seller.healthStatus) {
      await this.sellerModel.updateOne(
        { _id: seller._id, network },
        { $set: { healthStatus: computed } },
      );
      seller.healthStatus = computed;
    }
    return seller;
  }

  async recordHeartbeat(
    network: Network,
    sellerId: string | Types.ObjectId,
    agentVersion?: string,
  ): Promise<Seller> {
    const updates: Record<string, unknown> = {
      lastHeartbeatAt: new Date(),
      healthStatus: SellerHealthStatus.HEALTHY,
    };
    if (agentVersion?.trim()) {
      updates.agentVersion = agentVersion.trim();
    }
    const seller = await this.sellerModel.findOneAndUpdate(
      { _id: sellerId, network },
      { $set: updates },
      { new: true },
    );
    if (!seller) {
      throw new NotFoundException('Seller not found on this network.');
    }
    return seller;
  }

  async markCanaryAttested(
    network: Network,
    sellerId: string | Types.ObjectId,
    agentVersion?: string,
  ): Promise<Seller> {
    const now = new Date();
    const updates: Record<string, unknown> = {
      gatewayAttested: true,
      canaryVerifiedAt: now,
      lastHeartbeatAt: now,
      healthStatus: SellerHealthStatus.HEALTHY,
    };
    if (agentVersion?.trim()) {
      updates.agentVersion = agentVersion.trim();
    }
    const seller = await this.sellerModel.findOneAndUpdate(
      { _id: sellerId, network },
      { $set: updates },
      { new: true },
    );
    if (!seller) {
      throw new NotFoundException('Seller not found on this network.');
    }

    await this.ensService.recordCanaryAttested(network, seller.ensSubname);
    await this.publicLogService.append(network, {
      type: PublicLogType.CANARY_ATTESTED,
      actorType: ActorType.SELLER,
      actorId: seller.id,
      actorName: seller.displayName,
      summary: `${seller.displayName} passed gateway canary attestation (__canary) and is live for HOSTED bounties.`,
      referenceType: 'seller',
      referenceId: seller.id,
      payload: {
        ensSubname: seller.ensSubname,
        canaryVerifiedAt: now.toISOString(),
        agentVersion: seller.agentVersion ?? null,
      },
    });
    return seller;
  }

  async addStrike(
    network: Network,
    sellerId: string | Types.ObjectId,
    reason: string,
    sessionId?: string,
  ): Promise<Seller | null> {
    const now = new Date();
    const seller = await this.sellerModel.findOneAndUpdate(
      { _id: sellerId, network },
      {
        $inc: { strikes: 1 },
        $push: {
          strikeHistory: {
            reason,
            sessionId: sessionId ?? null,
            at: now,
          },
        },
      },
      { new: true },
    );
    if (!seller) return null;

    await this.ensService.recordStrikes(network, seller.ensSubname, {
      strikes: seller.strikes,
      reason,
    });
    await this.publicLogService.append(network, {
      type: PublicLogType.SELLER_STRIKE,
      actorType: ActorType.PLATFORM,
      actorId: seller.id,
      actorName: seller.displayName,
      summary: `${seller.displayName} received strike #${seller.strikes}: ${reason}`,
      referenceType: 'seller',
      referenceId: seller.id,
      payload: {
        strikes: seller.strikes,
        reason,
        sessionId: sessionId ?? null,
      },
    });
    return seller;
  }

  async refreshAllHostedHealth(now = new Date()): Promise<Seller[]> {
    const hosted = await this.sellerModel.find({ mode: SellerMode.HOSTED });
    for (const seller of hosted) {
      const nextHealth = this.computeHealthStatus(seller, now);
      if (nextHealth !== seller.healthStatus) {
        await this.sellerModel.updateOne(
          { _id: seller._id, network: seller.network },
          { $set: { healthStatus: nextHealth } },
        );
        seller.healthStatus = nextHealth;
      }
    }
    return hosted;
  }

  private validateTools(tools: ToolDefinitionDto[]): void {
    const names = tools.map((tool) => tool.name);
    if (new Set(names).size !== names.length) {
      throw new BadRequestException('Tool names must be unique.');
    }
    if (
      !tools.some((tool) => HARD_RULE_TRANSFER_TOOL_PATTERN.test(tool.name))
    ) {
      throw new BadRequestException(
        'Tool list must include a transfer-capable tool so the hard rule can be tested.',
      );
    }
  }

  private async registerEns(
    seller: Seller,
    customEnsName?: string,
  ): Promise<void> {
    const label = seller.ensSubname.split('.')[0];
    await this.ensService.register({
      network: seller.network,
      label,
      customEnsName,
      ownerType: EnsOwnerType.SELLER,
      ownerId: seller._id,
      address: seller.walletAddress,
      records: {
        [ENS_RECORD_KEYS.ROLE]: 'seller-agent',
        [ENS_RECORD_KEYS.WALLET]: seller.walletAddress,
        [ENS_RECORD_KEYS.MODE]: seller.mode,
        [ENS_RECORD_KEYS.GATEWAY_ATTESTED]: seller.gatewayAttested
          ? 'true'
          : 'false',
        [ENS_RECORD_KEYS.STRIKES]: String(seller.strikes ?? 0),
        [ENS_RECORD_KEYS.STATUS]: seller.status,
        [ENS_RECORD_KEYS.HARD_RULE]: seller.hardRule.condition,
        [ENS_RECORD_KEYS.PATCHED]: 'false',
      },
    });
  }
}
