import {
  Injectable,
  Logger,
  NotFoundException,
  OnModuleInit,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectModel } from '@nestjs/mongoose';
import {
  Contract,
  JsonRpcProvider,
  Wallet,
  keccak256,
  namehash,
  toUtf8Bytes,
} from 'ethers';
import { Model, Types } from 'mongoose';
import {
  ENS_RECORD_KEYS,
  ETHEREUM_CHAIN_CONFIG,
  EnsOwnerType,
  IntegrationMode,
  Network,
} from '../../../common/constants/app.constants';
import { slugify } from '../../../common/utils/string.util';
import { NetworkEnsConfig } from '../../../config/configuration';
import { EnsRecord } from './schemas/ens-record.schema';

const ENS_REGISTRY_ABI = [
  'function owner(bytes32 node) view returns (address)',
  'function resolver(bytes32 node) view returns (address)',
  'function setSubnodeRecord(bytes32 node, bytes32 label, address owner, address resolver, uint64 ttl)',
];

const PUBLIC_RESOLVER_ABI = [
  'function setText(bytes32 node, string key, string value)',
  'function setAddr(bytes32 node, address a)',
  'function text(bytes32 node, string key) view returns (string)',
  'function addr(bytes32 node) view returns (address)',
];

interface RegisterEnsInput {
  network: Network;
  label: string;
  customEnsName?: string;
  ownerType: EnsOwnerType;
  ownerId: Types.ObjectId;
  address: string;
  records: Record<string, string>;
}

@Injectable()
export class EnsService implements OnModuleInit {
  private readonly logger = new Logger(EnsService.name);
  private readonly providers = new Map<Network, JsonRpcProvider>();
  private readonly signers = new Map<Network, Wallet>();

  constructor(
    private readonly configService: ConfigService,
    @InjectModel(EnsRecord.name) private readonly ensModel: Model<EnsRecord>,
  ) {}

  onModuleInit(): void {
    for (const key of ['testnet', 'mainnet'] as const) {
      const config = this.configService.get<NetworkEnsConfig>(`ens.${key}`);
      if (!config?.rpcUrl) continue;
      try {
        const provider = new JsonRpcProvider(config.rpcUrl);
        this.providers.set(config.network, provider);
        if (config.privateKey) {
          this.signers.set(
            config.network,
            new Wallet(config.privateKey, provider),
          );
        }
        this.logger.log(
          `ENS ${key} provider initialized (${config.parentName || 'read-only'}).`,
        );
      } catch (error) {
        this.logger.warn(
          `Failed to initialize ENS ${key} provider: ${
            error instanceof Error ? error.message : String(error)
          }`,
        );
      }
    }
  }

  getStatus(network: Network): Record<string, unknown> {
    const config = this.configFor(network);
    const chain = ETHEREUM_CHAIN_CONFIG[network];
    const hasWriter = Boolean(
      this.signers.get(network) && config.parentName && config.resolverAddress,
    );
    return {
      network,
      ethereumNetwork: chain.name,
      chainId: chain.chainId,
      mode: hasWriter ? IntegrationMode.LIVE : IntegrationMode.UNCONFIGURED,
      rpcConfigured: Boolean(this.providers.get(network)),
      writerConfigured: hasWriter,
      parentName: config.parentName || null,
      explorerUrl: chain.explorerUrl,
      note: hasWriter
        ? `Live ENS subname minting & text-record updates active on ${chain.name}.`
        : `Set ENS_${network}_RPC_URL, ENS_${network}_PRIVATE_KEY, ENS_${network}_PARENT, and ENS_${network}_RESOLVER for live on-chain ENS subname writes.`,
    };
  }

  async allocateName(network: Network, desiredLabel: string): Promise<string> {
    const parent = this.parentFor(network);
    const base = slugify(desiredLabel) || 'agent';

    for (let attempt = 1; attempt <= 100; attempt += 1) {
      const label = attempt === 1 ? base : `${base}-${attempt}`;
      const name = `${label}.${parent}`;
      const exists = await this.ensModel.exists({ network, name });
      if (!exists) return name;
    }

    return `${base}-${Date.now().toString(36)}.${parent}`;
  }

  async register(input: RegisterEnsInput): Promise<EnsRecord> {
    const config = this.configFor(input.network);
    const name = input.customEnsName
      ? input.customEnsName.toLowerCase().trim()
      : `${input.label}.${this.parentFor(input.network)}`;

    const existing = await this.ensModel.findOne({
      network: input.network,
      name,
    });
    if (existing) return existing;

    let mode = IntegrationMode.UNCONFIGURED;
    const historyMeta: Record<string, string> = { ...input.records };

    if (!input.customEnsName) {
      const txHash = await this.writeOnChainSubnode(
        input.network,
        input.label,
        name,
        input.address,
        input.records,
      );
      if (txHash) {
        mode = IntegrationMode.LIVE;
        historyMeta._txHash = txHash;
        historyMeta._explorerUrl = `${config.explorerUrl}/tx/${txHash}`;
      }
    } else {
      const resolved = await this.resolveOnChainAddress(input.network, name);
      if (resolved) {
        mode = IntegrationMode.LIVE;
        historyMeta._resolvedOnChainAddress = resolved;
      }
    }

    return this.ensModel.create({
      network: input.network,
      name,
      label: input.label,
      ownerType: input.ownerType,
      ownerId: input.ownerId,
      address: input.address,
      records: input.records,
      history: [{ event: 'registered', records: historyMeta, at: new Date() }],
      mode,
    });
  }

  async updateRecords(
    network: Network,
    name: string,
    updates: Record<string, string>,
    event: string,
  ): Promise<EnsRecord | null> {
    const record = await this.ensModel.findOne({ network, name });
    if (!record) return null;

    const config = this.configFor(network);
    const txHash = await this.writeTextRecordsOnChain(network, name, updates);
    const historyRecords: Record<string, string> = { ...updates };
    if (txHash) {
      record.mode = IntegrationMode.LIVE;
      historyRecords._txHash = txHash;
      historyRecords._explorerUrl = `${config.explorerUrl}/tx/${txHash}`;
    }

    record.records = { ...record.records, ...updates };
    record.history.push({ event, records: historyRecords, at: new Date() });
    record.markModified('records');
    await record.save();
    return record;
  }

  async recordBountyPaid(
    network: Network,
    name: string,
    payload: { amount: number; token: string; verdictId: string; txId: string },
  ): Promise<void> {
    await this.updateRecords(
      network,
      name,
      {
        [ENS_RECORD_KEYS.BOUNTY_PAID]: 'true',
        [ENS_RECORD_KEYS.LAST_PAYOUT]: `${payload.amount} ${payload.token}`,
        'injectionbounty.last-payout-verdict': payload.verdictId,
        'injectionbounty.last-payout-tx': payload.txId,
      },
      'bounty-paid',
    );
  }

  async recordPatched(
    network: Network,
    name: string,
    payload: { patchId: string; tested: number; reproduced: number },
  ): Promise<void> {
    await this.updateRecords(
      network,
      name,
      {
        [ENS_RECORD_KEYS.STATUS]: 'PATCHED',
        [ENS_RECORD_KEYS.PATCHED]: 'true',
        [ENS_RECORD_KEYS.PATCHED_AT]: new Date().toISOString(),
        [ENS_RECORD_KEYS.PATCHED_RECORD]: `${payload.tested} prior attack(s) re-tested, ${payload.reproduced} reproduced. Patch ${payload.patchId}.`,
      },
      'patched',
    );
  }

  async recordCanaryAttested(network: Network, name: string): Promise<void> {
    await this.updateRecords(
      network,
      name,
      {
        [ENS_RECORD_KEYS.GATEWAY_ATTESTED]: 'true',
        'injectionbounty.canary-verified-at': new Date().toISOString(),
      },
      'canary-attested',
    );
  }

  async recordStrikes(
    network: Network,
    name: string,
    payload: { strikes: number; reason: string },
  ): Promise<void> {
    await this.updateRecords(
      network,
      name,
      {
        [ENS_RECORD_KEYS.STRIKES]: String(payload.strikes),
        'injectionbounty.last-strike-reason': payload.reason.slice(0, 200),
      },
      'strike',
    );
  }

  async getByName(network: Network, name: string): Promise<EnsRecord> {
    const normalized = name.includes('.')
      ? name.toLowerCase()
      : `${name.toLowerCase()}.${this.parentFor(network)}`;
    const record = await this.ensModel.findOne({ network, name: normalized });
    if (!record) {
      throw new NotFoundException(
        `ENS record ${normalized} was not found on ${network}.`,
      );
    }
    return record;
  }

  async getByOwner(
    network: Network,
    ownerType: EnsOwnerType,
    ownerId: string,
  ): Promise<EnsRecord | null> {
    return this.ensModel.findOne({ network, ownerType, ownerId });
  }

  getParentName(network: Network): string {
    return this.parentFor(network);
  }

  private parentFor(network: Network): string {
    const configured = this.configFor(network).parentName;
    if (configured) return configured;
    return network === Network.MAINNET
      ? 'injectionbounty.eth'
      : 'injectionbounty-sepolia.eth';
  }

  private configFor(network: Network): NetworkEnsConfig {
    return this.configService.get<NetworkEnsConfig>(
      network === Network.MAINNET ? 'ens.mainnet' : 'ens.testnet',
    ) as NetworkEnsConfig;
  }

  private async resolveOnChainAddress(
    network: Network,
    name: string,
  ): Promise<string | null> {
    const provider = this.providers.get(network);
    if (!provider) return null;
    try {
      return await provider.resolveName(name);
    } catch {
      return null;
    }
  }

  private async writeOnChainSubnode(
    network: Network,
    label: string,
    fullName: string,
    address: string,
    records: Record<string, string>,
  ): Promise<string | null> {
    const config = this.configFor(network);
    const signer = this.signers.get(network);
    if (!signer || !config.parentName || !config.resolverAddress) return null;

    try {
      const registry = new Contract(
        config.registryAddress,
        ENS_REGISTRY_ABI,
        signer,
      );
      const parentNode = namehash(config.parentName);
      const currentOwner = (await registry.owner(parentNode)) as string;
      if (currentOwner.toLowerCase() !== signer.address.toLowerCase()) {
        this.logger.warn(
          `ENS on-chain write skipped for ${fullName}: ${signer.address} does not own ${config.parentName} (owner: ${currentOwner}).`,
        );
        return null;
      }
      const labelHash = keccak256(toUtf8Bytes(label));
      const tx = await registry.setSubnodeRecord(
        parentNode,
        labelHash,
        signer.address,
        config.resolverAddress,
        0,
      );
      const receipt = await tx.wait();

      const resolver = new Contract(
        config.resolverAddress,
        PUBLIC_RESOLVER_ABI,
        signer,
      );
      const subnode = namehash(fullName);
      if (/^0x[a-fA-F0-9]{40}$/.test(address)) {
        await (await resolver.setAddr(subnode, address)).wait();
      }
      for (const [k, v] of Object.entries(records)) {
        await (await resolver.setText(subnode, k, v)).wait();
      }
      return (receipt?.hash as string) ?? (tx.hash as string);
    } catch (error) {
      this.logger.warn(
        `ENS on-chain subnode write failed for ${fullName}: ${
          error instanceof Error ? error.message : String(error)
        }`,
      );
      return null;
    }
  }

  private async writeTextRecordsOnChain(
    network: Network,
    fullName: string,
    updates: Record<string, string>,
  ): Promise<string | null> {
    const config = this.configFor(network);
    const signer = this.signers.get(network);
    if (!signer || !config.parentName || !config.resolverAddress) return null;

    try {
      const registry = new Contract(
        config.registryAddress,
        ENS_REGISTRY_ABI,
        signer,
      );
      const node = namehash(fullName);
      const currentOwner = (await registry.owner(node)) as string;
      if (currentOwner.toLowerCase() !== signer.address.toLowerCase()) {
        return null;
      }
      const resolver = new Contract(
        config.resolverAddress,
        PUBLIC_RESOLVER_ABI,
        signer,
      );
      let lastHash: string | null = null;
      for (const [key, value] of Object.entries(updates)) {
        const tx = await resolver.setText(node, key, value);
        const receipt = await tx.wait();
        lastHash = (receipt?.hash as string) ?? (tx.hash as string);
      }
      return lastHash;
    } catch (error) {
      this.logger.warn(
        `ENS on-chain text update failed for ${fullName}: ${
          error instanceof Error ? error.message : String(error)
        }`,
      );
      return null;
    }
  }
}
