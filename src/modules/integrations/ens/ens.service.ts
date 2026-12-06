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
  ZeroAddress,
  keccak256,
  namehash,
  toUtf8Bytes,
} from 'ethers';
import { HydratedDocument, Model, Types } from 'mongoose';
import {
  ENS_RECORD_KEYS,
  ETHEREUM_CHAIN_CONFIG,
  EnsOwnerType,
  IntegrationMode,
  Network,
} from '../../../common/constants/app.constants';
import {
  ensDnsName,
  ensParentLabel,
  isSubnameOf,
} from '../../../common/utils/ens.util';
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

const ENS_V2_REGISTRY_ABI = [
  'function findOwner(string label) view returns (address)',
  'function getResolver(string label) view returns (address)',
  'function findTokenId(string label) view returns (uint256)',
  'function ownerOf(uint256 tokenId) view returns (address)',
];

const PERMISSIONED_RESOLVER_ABI = [
  'function setText(bytes name, string key, string value)',
  'function setAddress(bytes name, uint256 coinType, bytes addressBytes)',
  'function multicall(bytes[] calls) returns (bytes[])',
  'function hasRoles(uint256 resource, uint256 roleBitmap, address account) view returns (bool)',
  'function hasRootRoles(uint256 roleBitmap, address account) view returns (bool)',
  'function ROOT_RESOURCE() view returns (uint256)',
  'function getRecordId(bytes32 node) view returns (uint256)',
];

/** ENSv2 Enhanced Access Control roles (see /ensv2/permissioned-resolver). */
const ROLE_SET_ADDRESS = 1n << 0n;
const ROLE_SET_TEXT = 1n << 4n;
const ETH_COIN_TYPE = 60n;

interface RegisterEnsInput {
  network: Network;
  label: string;
  customEnsName?: string;
  ownerType: EnsOwnerType;
  ownerId: Types.ObjectId;
  address: string;
  records: Record<string, string>;
}

interface EnsV2Status {
  live: boolean;
  owner: string | null;
  resolver: string | null;
  canWriteText: boolean;
  canWriteAddress: boolean;
  note: string;
}

@Injectable()
export class EnsService implements OnModuleInit {
  private readonly logger = new Logger(EnsService.name);
  private readonly providers = new Map<Network, JsonRpcProvider>();
  private readonly signers = new Map<Network, Wallet>();
  /**
   * Names whose lazy on-chain backfill already ran in this process. Without
   * this, a profile view could keep paying gas for a name whose write fails.
   */
  private readonly syncAttempted = new Set<string>();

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

  async getStatus(network: Network): Promise<Record<string, unknown>> {
    const config = this.configFor(network);
    const chain = ETHEREUM_CHAIN_CONFIG[network];
    const signer = this.signers.get(network);
    const provider = this.providers.get(network);
    const base = {
      network,
      ethereumNetwork: chain.name,
      chainId: chain.chainId,
      explorerUrl: chain.explorerUrl,
      rpcConfigured: Boolean(provider),
      writerConfigured: Boolean(signer && config.parentName),
      parentName: config.parentName || null,
    };

    if (!signer || !config.parentName) {
      return {
        ...base,
        ensVersion: 'none',
        mode: IntegrationMode.UNCONFIGURED,
        registryAddress: null,
        resolverAddress: null,
        parentOwner: null,
        canWriteText: false,
        canWriteAddress: false,
        note: `Set ENS_${network}_RPC_URL, ENS_${network}_PRIVATE_KEY and ENS_${network}_PARENT to enable on-chain ENS records.`,
      };
    }

    if (config.ensV2Registry) {
      const status = await this.inspectEnsV2(network, config, signer);
      return {
        ...base,
        ensVersion: 'v2',
        mode: status.live
          ? IntegrationMode.LIVE
          : IntegrationMode.UNCONFIGURED,
        registryAddress: config.ensV2Registry,
        resolverAddress: status.resolver,
        parentOwner: status.owner,
        canWriteText: status.canWriteText,
        canWriteAddress: status.canWriteAddress,
        note: status.note,
      };
    }

    const legacy = await this.inspectEnsV1(network, config, signer);
    return {
      ...base,
      ensVersion: 'v1',
      mode: legacy.live
        ? IntegrationMode.LIVE
        : IntegrationMode.UNCONFIGURED,
      registryAddress: config.registryAddress,
      resolverAddress: config.resolverAddress || null,
      parentOwner: legacy.owner,
      canWriteText: false,
      canWriteAddress: false,
      note: legacy.note,
    };
  }

  private async inspectEnsV2(
    network: Network,
    config: NetworkEnsConfig,
    signer: Wallet,
  ): Promise<EnsV2Status> {
    const provider = this.providers.get(network);
    const parentLabel = ensParentLabel(config.parentName);
    if (!provider || !parentLabel) {
      return {
        live: false,
        owner: null,
        resolver: null,
        canWriteText: false,
        canWriteAddress: false,
        note: 'ENSv2 writes require an RPC URL and a parent name in the form <label>.eth.',
      };
    }

    try {
      const registry = new Contract(
        config.ensV2Registry,
        ENS_V2_REGISTRY_ABI,
        provider,
      );
      const owner = (await registry.findOwner(parentLabel)) as string;
      const resolverAddress = (await registry.getResolver(parentLabel)) as string;
      const resolverHasCode =
        resolverAddress !== ZeroAddress &&
        (await provider.getCode(resolverAddress)) !== '0x';

      let canWriteText = false;
      let canWriteAddress = false;
      if (resolverHasCode) {
        const resolver = new Contract(
          resolverAddress,
          PERMISSIONED_RESOLVER_ABI,
          provider,
        );
        canWriteText = Boolean(
          await resolver.hasRootRoles(ROLE_SET_TEXT, signer.address),
        );
        canWriteAddress = Boolean(
          await resolver.hasRootRoles(ROLE_SET_ADDRESS, signer.address),
        );
      }

      const owned =
        owner !== ZeroAddress &&
        owner.toLowerCase() === signer.address.toLowerCase();
      const live = owned && resolverHasCode && canWriteText;

      let note: string;
      if (live) {
        note = `Live ENSv2 records for ${config.parentName} through Permissioned Resolver ${resolverAddress}. Subnames resolve via wildcard resolution; they are records, not separate ERC-1155 tokens.`;
      } else if (!owned) {
        note = `${signer.address} does not own ${config.parentName} in the ENSv2 ETHRegistry (${config.ensV2Registry}); owner is ${owner}.`;
      } else if (!resolverHasCode) {
        note = `${config.parentName} has no ENSv2 resolver set in ${config.ensV2Registry}.`;
      } else {
        note = `${signer.address} lacks ROLE_SET_TEXT on resolver ${resolverAddress}, so text records cannot be written.`;
      }

      return {
        live,
        owner,
        resolver: resolverHasCode ? resolverAddress : null,
        canWriteText,
        canWriteAddress,
        note,
      };
    } catch (error) {
      return {
        live: false,
        owner: null,
        resolver: null,
        canWriteText: false,
        canWriteAddress: false,
        note: `ENSv2 status check failed: ${
          error instanceof Error ? error.message : String(error)
        }`,
      };
    }
  }

  private async inspectEnsV1(
    network: Network,
    config: NetworkEnsConfig,
    signer: Wallet,
  ): Promise<{
    live: boolean;
    owner: string | null;
    note: string;
  }> {
    const provider = this.providers.get(network);
    if (!provider || !config.resolverAddress) {
      return {
        live: false,
        owner: null,
        note: 'Set an RPC URL and a PublicResolver address for legacy ENSv1 writes.',
      };
    }

    try {
      const registry = new Contract(
        config.registryAddress,
        ENS_REGISTRY_ABI,
        provider,
      );
      const owner = (await registry.owner(
        namehash(config.parentName),
      )) as string;
      const resolverHasCode =
        (await provider.getCode(config.resolverAddress)) !== '0x';
      const owned = owner.toLowerCase() === signer.address.toLowerCase();
      const live = owned && resolverHasCode;
      return {
        live,
        owner,
        note: live
          ? `Legacy ENSv1 PublicResolver writes are enabled for ${config.parentName}.`
          : `Legacy ENSv1 writer cannot write ${config.parentName}: owner is ${owner}, resolver ${config.resolverAddress}${resolverHasCode ? '' : ' has no code'}.`,
      };
    } catch (error) {
      return {
        live: false,
        owner: null,
        note: `ENSv1 status check failed: ${
          error instanceof Error ? error.message : String(error)
        }`,
      };
    }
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
    return this.ensureLive(network, record);
  }

  async getByOwner(
    network: Network,
    ownerType: EnsOwnerType,
    ownerId: string,
  ): Promise<EnsRecord | null> {
    const record = await this.ensModel.findOne({
      network,
      ownerType,
      ownerId,
    });
    return record ? this.ensureLive(network, record) : null;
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

  /**
   * Backfill identities created before the ENSv2 writer existed. Called from
   * read paths so a profile view repairs its own record; it is idempotent and
   * only runs once per name per process.
   */
  private async ensureLive(
    network: Network,
    record: HydratedDocument<EnsRecord>,
  ): Promise<HydratedDocument<EnsRecord>> {
    const config = this.configFor(network);
    if (record.mode === IntegrationMode.LIVE) return record;
    if (!config.ensV2Registry) return record;
    if (!isSubnameOf(record.name, config.parentName)) return record;

    const key = `${network}:${record.name}`;
    if (this.syncAttempted.has(key)) return record;
    this.syncAttempted.add(key);

    try {
      if (await this.hasEnsV2Record(network, record.name)) {
        record.mode = IntegrationMode.LIVE;
        record.history.push({
          event: 'onchain-detected',
          records: {},
          at: new Date(),
        });
        await record.save();
        return record;
      }

      const txHash = await this.writeEnsV2Records(
        network,
        record.name,
        record.address,
        record.records,
      );
      if (!txHash) return record;

      record.mode = IntegrationMode.LIVE;
      record.history.push({
        event: 'onchain-sync',
        records: {
          _txHash: txHash,
          _explorerUrl: `${config.explorerUrl}/tx/${txHash}`,
        },
        at: new Date(),
      });
      await record.save();
      this.logger.log(`Backfilled ENSv2 records for ${record.name}.`);
    } catch (error) {
      this.logger.warn(
        `ENSv2 backfill failed for ${record.name}: ${
          error instanceof Error ? error.message : String(error)
        }`,
      );
    }
    return record;
  }

  private async hasEnsV2Record(
    network: Network,
    fullName: string,
  ): Promise<boolean> {
    const config = this.configFor(network);
    const signer = this.signers.get(network);
    if (!signer || !config.ensV2Registry) return false;
    const resolver = await this.parentResolver(network, config, signer);
    if (!resolver) return false;
    try {
      const recordId = (await resolver.getRecordId(
        namehash(fullName),
      )) as bigint;
      return recordId > 0n;
    } catch {
      return false;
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
    if (!signer || !config.parentName) return null;

    // ENSv2 is the default deployment on Sepolia and Mainnet. It stores
    // subnames as resolver records under the parent (wildcard resolution), so
    // no subnode token or registry write is needed.
    if (config.ensV2Registry) {
      return this.writeEnsV2Records(network, fullName, address, records);
    }

    if (!config.resolverAddress) return null;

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

  private async writeEnsV2Records(
    network: Network,
    fullName: string,
    address: string,
    records: Record<string, string>,
  ): Promise<string | null> {
    const config = this.configFor(network);
    const signer = this.signers.get(network);
    if (!signer || !config.ensV2Registry || !config.parentName) return null;

    const resolver = await this.parentResolver(network, config, signer);
    if (!resolver) return null;

    const dnsName = ensDnsName(fullName);
    const calls: string[] = [];

    if (
      /^0x[a-fA-F0-9]{40}$/.test(address) &&
      (await resolver.hasRootRoles(ROLE_SET_ADDRESS, signer.address))
    ) {
      calls.push(
        resolver.interface.encodeFunctionData('setAddress', [
          dnsName,
          ETH_COIN_TYPE,
          address,
        ]),
      );
    }

    const hasRootText = Boolean(
      await resolver.hasRootRoles(ROLE_SET_TEXT, signer.address),
    );
    for (const [key, value] of Object.entries(records)) {
      const canWriteKey =
        hasRootText ||
        Boolean(
          await resolver.hasRoles(
            keccak256(toUtf8Bytes(key)),
            ROLE_SET_TEXT,
            signer.address,
          ),
        );
      if (!canWriteKey) continue;
      calls.push(
        resolver.interface.encodeFunctionData('setText', [
          dnsName,
          key,
          value,
        ]),
      );
    }

    if (calls.length === 0) {
      this.logger.warn(
        `ENSv2 write skipped for ${fullName}: signer has no address/text roles on the parent resolver.`,
      );
      return null;
    }

    try {
      const tx = await resolver.multicall(calls);
      const receipt = await tx.wait();
      return (receipt?.hash as string) ?? (tx.hash as string);
    } catch (error) {
      this.logger.warn(
        `ENSv2 record write failed for ${fullName}: ${
          error instanceof Error ? error.message : String(error)
        }`,
      );
      return null;
    }
  }

  private async parentResolver(
    network: Network,
    config: NetworkEnsConfig,
    signer: Wallet,
  ): Promise<Contract | null> {
    const provider = this.providers.get(network);
    const parentLabel = ensParentLabel(config.parentName);
    if (!provider || !config.ensV2Registry || !parentLabel) return null;

    try {
      const registry = new Contract(
        config.ensV2Registry,
        ENS_V2_REGISTRY_ABI,
        provider,
      );
      const owner = (await registry.findOwner(parentLabel)) as string;
      if (owner.toLowerCase() !== signer.address.toLowerCase()) {
        this.logger.warn(
          `ENSv2 write skipped: ${signer.address} does not own ${config.parentName} (owner: ${owner}).`,
        );
        return null;
      }

      const resolverAddress = (await registry.getResolver(
        parentLabel,
      )) as string;
      if (
        resolverAddress === ZeroAddress ||
        (await provider.getCode(resolverAddress)) === '0x'
      ) {
        this.logger.warn(
          `ENSv2 write skipped: ${config.parentName} has no resolver with code.`,
        );
        return null;
      }

      return new Contract(
        resolverAddress,
        PERMISSIONED_RESOLVER_ABI,
        signer,
      );
    } catch (error) {
      this.logger.warn(
        `ENSv2 parent resolver lookup failed for ${config.parentName}: ${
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
    if (!signer || !config.parentName) return null;

    if (config.ensV2Registry) {
      return this.writeEnsV2Records(network, fullName, '', updates);
    }

    if (!config.resolverAddress) return null;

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
