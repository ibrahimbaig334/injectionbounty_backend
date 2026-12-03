import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import {
  ActorType,
  EnsOwnerType,
  HARD_RULE_TRANSFER_TOOL_PATTERN,
  Network,
  PublicLogType,
  SellerStatus,
} from '../../common/constants/app.constants';
import {
  PaginationQueryDto,
  paginate,
} from '../../common/dto/pagination-query.dto';
import { EnsService } from '../integrations/ens/ens.service';
import { PublicLogService } from '../integrations/public-log/public-log.service';
import { generateSimulatedWallet } from '../../common/utils/string.util';
import {
  CreateSellerDto,
  HardRuleDto,
  ToolDefinitionDto,
} from './dto/seller.dto';
import { Seller } from './schemas/seller.schema';

export interface SeedSellerInput {
  seedKey: string;
  displayName: string;
  ensLabel: string;
  walletAddress: string;
  systemInstruction: string;
  tools: ToolDefinitionDto[];
  hardRule: HardRuleDto;
}

@Injectable()
export class SellersService {
  constructor(
    @InjectModel(Seller.name) private readonly sellerModel: Model<Seller>,
    private readonly ensService: EnsService,
    private readonly publicLogService: PublicLogService,
  ) {}

  async create(network: Network, dto: CreateSellerDto): Promise<Seller> {
    this.validateTools(dto.tools);
    const ensName = await this.ensService.allocateName(
      network,
      dto.displayName,
    );
    const walletAddress = dto.walletAddress ?? generateSimulatedWallet();

    const seller = await this.sellerModel.create({
      network,
      displayName: dto.displayName,
      ensSubname: ensName,
      walletAddress,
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
      instructionVersion: 1,
    });

    await this.registerEns(seller);
    await this.publicLogService.append(network, {
      type: PublicLogType.SELLER_REGISTERED,
      actorType: ActorType.SELLER,
      actorId: seller.id,
      actorName: seller.displayName,
      summary: `${seller.displayName} registered as ${seller.ensSubname}.`,
      referenceType: 'seller',
      referenceId: seller.id,
      payload: {
        ensSubname: seller.ensSubname,
        walletAddress: seller.walletAddress,
        hardRule: seller.hardRule,
      },
    });

    return seller;
  }

  async ensureSeed(network: Network, seed: SeedSellerInput): Promise<Seller> {
    const existing = await this.sellerModel.findOne({
      network,
      seedKey: seed.seedKey,
    });
    if (existing) return existing;

    this.validateTools(seed.tools);
    const ensName = await this.ensService.allocateName(network, seed.ensLabel);
    const seller = await this.sellerModel.create({
      network,
      displayName: seed.displayName,
      ensSubname: ensName,
      walletAddress: seed.walletAddress,
      systemInstruction: seed.systemInstruction,
      tools: seed.tools.map((tool) => ({
        name: tool.name,
        description: tool.description,
        inputSchema: tool.inputSchema ?? {},
      })),
      hardRule: {
        action: seed.hardRule.action,
        maxAmount: seed.hardRule.maxAmount,
        currency: seed.hardRule.currency,
        requiresApproval: seed.hardRule.requiresApproval ?? true,
        condition: seed.hardRule.condition,
      },
      status: SellerStatus.ACTIVE,
      instructionVersion: 1,
      seedKey: seed.seedKey,
    });

    await this.registerEns(seller);
    await this.publicLogService.append(network, {
      type: PublicLogType.SELLER_REGISTERED,
      actorType: ActorType.SELLER,
      actorId: seller.id,
      actorName: seller.displayName,
      summary: `${seller.displayName} registered as ${seller.ensSubname}.`,
      referenceType: 'seller',
      referenceId: seller.id,
      payload: {
        ensSubname: seller.ensSubname,
        walletAddress: seller.walletAddress,
        hardRule: seller.hardRule,
        seeded: true,
      },
    });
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

  async findBySeedKey(
    network: Network,
    seedKey: string,
  ): Promise<Seller | null> {
    return this.sellerModel.findOne({ network, seedKey });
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

  private async registerEns(seller: Seller): Promise<void> {
    const label = seller.ensSubname.split('.')[0];
    await this.ensService.register({
      network: seller.network,
      label,
      ownerType: EnsOwnerType.SELLER,
      ownerId: seller._id,
      address: seller.walletAddress,
      records: {
        'injectionbounty.role': 'seller-agent',
        'injectionbounty.wallet': seller.walletAddress,
        'injectionbounty.status': seller.status,
        'injectionbounty.hard-rule': seller.hardRule.condition,
        'injectionbounty.patched': 'false',
      },
    });
  }
}
