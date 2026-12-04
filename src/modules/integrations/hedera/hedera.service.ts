import {
  BadRequestException,
  ConflictException,
  Injectable,
  Logger,
  OnModuleInit,
  ServiceUnavailableException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectModel } from '@nestjs/mongoose';
import {
  AccountId,
  Client,
  Hbar,
  PrivateKey,
  PublicKey,
  TopicMessageSubmitTransaction,
  TransferTransaction,
} from '@hashgraph/sdk';
import { verifyMessage } from 'ethers';
import { Model } from 'mongoose';
import {
  Currency,
  HEDERA_CHAIN_CONFIG,
  HederaLogStatus,
  IntegrationMode,
  LedgerEntryType,
  LedgerStatus,
  Network,
  TINYBARS_PER_HBAR,
} from '../../../common/constants/app.constants';
import {
  PaginationQueryDto,
  paginate,
} from '../../../common/dto/pagination-query.dto';
import { roundAmount } from '../../../common/utils/amount.util';
import { NetworkHederaConfig } from '../../../config/configuration';
import { LedgerEntry } from './schemas/ledger-entry.schema';

interface MirrorTransfer {
  account: string;
  amount: number;
}

interface MirrorTransaction {
  transaction_id: string;
  consensus_timestamp: string;
  result: string;
  transfers?: MirrorTransfer[];
}

interface MirrorAccountResponse {
  account?: string;
  evm_address?: string;
  key?: { key?: string };
}

interface MirrorContractResult {
  hash?: string;
  timestamp?: string;
  result?: string;
  from?: string;
  to?: string;
}

export interface VerifiedInboundTransfer {
  canonicalTxId: string;
  evmTxHash: string | null;
  fromAccountId: string;
  toAccountId: string;
  amountHbar: number;
  consensusTimestamp: string;
  explorerUrl: string;
}

export interface OutboundTransferResult {
  txId: string;
  consensusTimestamp: string;
  explorerUrl: string;
}

export interface TopicSubmission {
  status: HederaLogStatus;
  transactionId: string | null;
  consensusTimestamp: string | null;
  explorerUrl: string | null;
}

@Injectable()
export class HederaService implements OnModuleInit {
  private readonly logger = new Logger(HederaService.name);
  private readonly clients = new Map<Network, Client>();
  private readonly escrowEvmAddresses = new Map<Network, string>();

  constructor(
    private readonly configService: ConfigService,
    @InjectModel(LedgerEntry.name)
    private readonly ledgerModel: Model<LedgerEntry>,
  ) {}

  async onModuleInit(): Promise<void> {
    for (const key of ['testnet', 'mainnet'] as const) {
      const config = this.configService.get<NetworkHederaConfig>(
        `hedera.${key}`,
      );
      if (!config) continue;

      if (config.operatorId && config.operatorKey) {
        try {
          const client =
            config.network === Network.MAINNET
              ? Client.forMainnet()
              : Client.forTestnet();
          const privateKey = this.parsePrivateKey(config.operatorKey);
          client.setOperator(config.operatorId, privateKey);
          this.clients.set(config.network, client);
          this.logger.log(
            `Hedera ${key} live client initialized for operator ${config.operatorId}.`,
          );
        } catch (error) {
          this.logger.error(
            `Failed to initialize Hedera ${key} client: ${
              error instanceof Error ? error.message : String(error)
            }`,
          );
        }
      }

      if (config.escrowAccountId) {
        await this.resolveAndCacheEscrowEvmAddress(config);
      }
    }
  }

  getStatus(network: Network): Record<string, unknown> {
    const config = this.configFor(network);
    const chain = HEDERA_CHAIN_CONFIG[network];
    const clientReady = Boolean(this.clients.get(network));
    const escrowReady = Boolean(config.escrowAccountId);
    const liveReady = clientReady && escrowReady;

    return {
      network,
      mode: liveReady
        ? IntegrationMode.LIVE
        : IntegrationMode.UNCONFIGURED,
      hederaNetwork: network === Network.MAINNET ? 'mainnet' : 'testnet',
      chainId: chain.chainId,
      chainHex: chain.chainHex,
      rpcUrl: config.rpcUrl || chain.rpcUrl,
      mirrorNodeUrl: config.mirrorNodeUrl || chain.mirrorNodeUrl,
      explorerUrl: chain.explorerUrl,
      escrowAccountId: config.escrowAccountId || null,
      escrowEvmAddress: this.getEscrowEvmAddress(network),
      topicId: config.topicId || null,
      operatorConfigured: clientReady,
      settlementMode: liveReady
        ? IntegrationMode.LIVE
        : IntegrationMode.UNCONFIGURED,
      note: liveReady
        ? `Live ${chain.name} settlement and Mirror Node verification active.`
        : `Set HEDERA_${network}_OPERATOR_ID and HEDERA_${network}_OPERATOR_KEY to enable live ${chain.name} settlement.`,
    };
  }

  getEscrowEvmAddress(network: Network): string | null {
    const cached = this.escrowEvmAddresses.get(network);
    if (cached) return cached;
    const config = this.configFor(network);
    if (!config.escrowAccountId) return null;
    try {
      return `0x${AccountId.fromString(config.escrowAccountId).toSolidityAddress()}`;
    } catch {
      return null;
    }
  }

  isLiveReady(network: Network): boolean {
    const config = this.configFor(network);
    return Boolean(this.clients.get(network) && config.escrowAccountId);
  }

  assertLiveReady(network: Network): NetworkHederaConfig {
    const config = this.configFor(network);
    if (!this.clients.get(network) || !config.escrowAccountId) {
      throw new ServiceUnavailableException(
        `Hedera ${network} operator/escrow is not configured. Set HEDERA_${network}_OPERATOR_ID and HEDERA_${network}_OPERATOR_KEY.`,
      );
    }
    return config;
  }

  async verifyWalletSignature(
    network: Network,
    walletAddress: string,
    message?: string,
    signature?: string,
  ): Promise<boolean> {
    if (!message || !signature) return false;
    if (/^0x[a-fA-F0-9]{40}$/.test(walletAddress)) {
      try {
        const recovered = verifyMessage(message, signature);
        return recovered.toLowerCase() === walletAddress.toLowerCase();
      } catch {
        return false;
      }
    }

    if (/^0\.0\.\d+$/.test(walletAddress)) {
      try {
        const account = await this.fetchMirrorAccount(network, walletAddress);
        const rawKey = account?.key?.key;
        if (!rawKey) return false;
        const pubKey = PublicKey.fromString(rawKey);
        const sigBytes = Buffer.from(
          signature.replace(/^0x/, ''),
          signature.startsWith('0x') || /^[0-9a-fA-F]+$/.test(signature)
            ? 'hex'
            : 'base64',
        );
        return pubKey.verify(Buffer.from(message, 'utf8'), sigBytes);
      } catch {
        return false;
      }
    }

    return false;
  }

  async verifyInboundHbarTransfer(
    network: Network,
    input: {
      txId: string;
      minAmountHbar: number;
      expectedFrom?: string;
      purpose: 'bond' | 'fee';
    },
  ): Promise<VerifiedInboundTransfer> {
    const config = this.assertLiveReady(network);
    const trimmedTxId = input.txId.trim();
    if (!trimmedTxId) {
      throw new BadRequestException(
        `A valid Hedera ${network} transaction ID or EVM transaction hash is required.`,
      );
    }

    const alreadyUsed = await this.ledgerModel.exists({
      network,
      $or: [{ txId: trimmedTxId }, { evmTxHash: trimmedTxId }],
    });
    if (alreadyUsed) {
      throw new ConflictException(
        'This transaction has already been redeemed on this network.',
      );
    }

    let evmTxHash: string | null = null;
    let tx: MirrorTransaction | null = null;

    if (/^0x[a-fA-F0-9]{64}$/.test(trimmedTxId)) {
      evmTxHash = trimmedTxId.toLowerCase();
      const contractResult = await this.fetchContractResultWithRetry(
        config.mirrorNodeUrl,
        evmTxHash,
      );
      if (!contractResult?.timestamp) {
        throw new BadRequestException(
          `Transaction ${evmTxHash} was not found on ${network} Mirror Node yet. Wait for finality and retry.`,
        );
      }
      tx = await this.fetchTransactionByTimestamp(
        config.mirrorNodeUrl,
        contractResult.timestamp,
      );
    } else {
      const normalizedId = this.normalizeHederaTxId(trimmedTxId);
      tx = await this.fetchTransactionByIdWithRetry(
        config.mirrorNodeUrl,
        normalizedId,
      );
    }

    if (!tx) {
      throw new BadRequestException(
        `Transaction ${trimmedTxId} could not be found on ${network} Mirror Node.`,
      );
    }
    if (tx.result !== 'SUCCESS') {
      throw new BadRequestException(
        `Hedera transaction ${tx.transaction_id} did not succeed (result: ${tx.result}).`,
      );
    }

    const duplicateCanonical = await this.ledgerModel.exists({
      network,
      txId: tx.transaction_id,
    });
    if (duplicateCanonical) {
      throw new ConflictException(
        'This Hedera transaction has already been redeemed.',
      );
    }

    const transfers = tx.transfers ?? [];
    const receivedTinybars = transfers
      .filter(
        (entry) =>
          entry.account === config.escrowAccountId && entry.amount > 0,
      )
      .reduce((sum, entry) => sum + entry.amount, 0);

    const requiredTinybars = Math.round(input.minAmountHbar * TINYBARS_PER_HBAR);
    if (receivedTinybars < requiredTinybars) {
      const receivedHbar = roundAmount(receivedTinybars / TINYBARS_PER_HBAR);
      throw new BadRequestException(
        `Escrow ${config.escrowAccountId} received ${receivedHbar} HBAR in ${tx.transaction_id}, which is below the required ${input.minAmountHbar} HBAR ${input.purpose}.`,
      );
    }

    let resolvedExpectedAccount: string | null = null;
    if (input.expectedFrom) {
      resolvedExpectedAccount = await this.resolveHederaAccountId(
        network,
        input.expectedFrom,
      );
      const senderDebit = resolvedExpectedAccount
        ? transfers.find(
            (entry) =>
              entry.account === resolvedExpectedAccount && entry.amount < 0,
          )
        : null;
      if (!senderDebit) {
        throw new BadRequestException(
          `Transaction ${tx.transaction_id} was not funded by ${input.expectedFrom}.`,
        );
      }
    }

    const primarySender =
      resolvedExpectedAccount ??
      transfers
        .filter((entry) => entry.amount < 0)
        .sort((a, b) => a.amount - b.amount)[0]?.account ??
      input.expectedFrom ??
      'unknown';

    return {
      canonicalTxId: tx.transaction_id,
      evmTxHash,
      fromAccountId: primarySender,
      toAccountId: config.escrowAccountId,
      amountHbar: roundAmount(receivedTinybars / TINYBARS_PER_HBAR),
      consensusTimestamp: tx.consensus_timestamp,
      explorerUrl: `${config.explorerUrl}/transaction/${evmTxHash ?? tx.transaction_id}`,
    };
  }

  async sendHbarTransfer(
    network: Network,
    input: { toAddress: string; amountHbar: number; memo: string },
  ): Promise<OutboundTransferResult> {
    const config = this.assertLiveReady(network);
    const client = this.clients.get(network)!;
    const recipientAccount = await this.resolveRecipientAccountId(
      network,
      input.toAddress,
    );

    const tinybars = Math.round(input.amountHbar * TINYBARS_PER_HBAR);
    if (tinybars <= 0) {
      throw new BadRequestException('Transfer amount must be positive.');
    }

    const tx = await new TransferTransaction()
      .addHbarTransfer(config.escrowAccountId, Hbar.fromTinybars(-tinybars))
      .addHbarTransfer(recipientAccount, Hbar.fromTinybars(tinybars))
      .setTransactionMemo(input.memo.slice(0, 100))
      .execute(client);

    const receipt = await tx.getReceipt(client);
    if (receipt.status.toString() !== 'SUCCESS') {
      throw new ServiceUnavailableException(
        `Hedera transfer failed with status ${receipt.status.toString()}.`,
      );
    }

    const txId = tx.transactionId.toString();
    return {
      txId,
      consensusTimestamp: new Date().toISOString(),
      explorerUrl: `${config.explorerUrl}/transaction/${txId}`,
    };
  }

  async recordLedgerEntry(
    network: Network,
    input: {
      type: LedgerEntryType;
      from: string;
      to: string;
      amount: number;
      currency?: Currency;
      txId: string;
      evmTxHash?: string | null;
      explorerUrl?: string | null;
      consensusTimestamp?: string | null;
      referenceType?: string;
      referenceId?: string;
      note?: string;
    },
  ): Promise<LedgerEntry> {
    return this.ledgerModel.create({
      network,
      type: input.type,
      from: input.from,
      to: input.to,
      amount: roundAmount(input.amount),
      currency: input.currency ?? Currency.HBAR,
      status: LedgerStatus.SETTLED,
      mode: IntegrationMode.LIVE,
      verifiedOnChain: true,
      referenceType: input.referenceType ?? '',
      referenceId: input.referenceId ?? '',
      txId: input.txId,
      evmTxHash: input.evmTxHash ?? null,
      explorerUrl: input.explorerUrl ?? null,
      consensusTimestamp: input.consensusTimestamp ?? null,
      note: input.note ?? '',
    });
  }

  async submitTopicMessage(
    network: Network,
    message: string,
  ): Promise<TopicSubmission> {
    const config = this.configFor(network);
    const client = this.clients.get(network);
    if (!client || !config.topicId) {
      return {
        status: HederaLogStatus.UNCONFIGURED,
        transactionId: null,
        consensusTimestamp: null,
        explorerUrl: null,
      };
    }

    try {
      const transaction = new TopicMessageSubmitTransaction({
        topicId: config.topicId,
        message,
      });
      const response = await transaction.execute(client);
      const receipt = await response.getReceipt(client);
      const txId = response.transactionId.toString();
      return {
        status: HederaLogStatus.CONFIRMED,
        transactionId: txId,
        consensusTimestamp: receipt.topicSequenceNumber
          ? `seq:${receipt.topicSequenceNumber.toString()}`
          : new Date().toISOString(),
        explorerUrl: `${config.explorerUrl}/transaction/${txId}`,
      };
    } catch (error) {
      this.logger.error(
        `Hedera HCS submission failed on ${network}: ${
          error instanceof Error ? error.message : String(error)
        }`,
      );
      return {
        status: HederaLogStatus.FAILED,
        transactionId: null,
        consensusTimestamp: null,
        explorerUrl: null,
      };
    }
  }

  async list(
    network: Network,
    type: LedgerEntryType | undefined,
    query: PaginationQueryDto,
  ): Promise<ReturnType<typeof paginate>> {
    const filter: Record<string, unknown> = { network };
    if (type) filter.type = type;
    const [items, total] = await Promise.all([
      this.ledgerModel
        .find(filter)
        .sort({ createdAt: -1 })
        .skip((query.page - 1) * query.limit)
        .limit(query.limit),
      this.ledgerModel.countDocuments(filter),
    ]);
    return paginate(items, total, query.page, query.limit);
  }

  private configFor(network: Network): NetworkHederaConfig {
    return this.configService.get<NetworkHederaConfig>(
      network === Network.MAINNET ? 'hedera.mainnet' : 'hedera.testnet',
    ) as NetworkHederaConfig;
  }

  private parsePrivateKey(raw: string): PrivateKey {
    const cleaned = raw.trim();
    if (cleaned.startsWith('0x') || /^[0-9a-fA-F]{64}$/.test(cleaned)) {
      return PrivateKey.fromStringECDSA(cleaned.replace(/^0x/, ''));
    }
    return PrivateKey.fromStringDer(cleaned);
  }

  private normalizeHederaTxId(raw: string): string {
    if (raw.includes('@')) {
      const [account, timestamp] = raw.split('@');
      return `${account}-${timestamp.replace('.', '-')}`;
    }
    return raw;
  }

  private async resolveAndCacheEscrowEvmAddress(
    config: NetworkHederaConfig,
  ): Promise<void> {
    try {
      const account = await this.fetchMirrorAccount(
        config.network,
        config.escrowAccountId,
      );
      if (account?.evm_address) {
        this.escrowEvmAddresses.set(config.network, account.evm_address);
      }
    } catch {
      // Fallback uses AccountId.toSolidityAddress().
    }
  }

  private async resolveHederaAccountId(
    network: Network,
    address: string,
  ): Promise<string | null> {
    if (/^0\.0\.\d+$/.test(address)) return address;
    const account = await this.fetchMirrorAccount(network, address);
    return account?.account ?? null;
  }

  private async resolveRecipientAccountId(
    network: Network,
    address: string,
  ): Promise<AccountId> {
    if (/^0\.0\.\d+$/.test(address)) {
      return AccountId.fromString(address);
    }
    const resolved = await this.resolveHederaAccountId(network, address);
    if (resolved) {
      return AccountId.fromString(resolved);
    }
    if (/^0x[a-fA-F0-9]{40}$/.test(address)) {
      return AccountId.fromEvmAddress(0, 0, address);
    }
    throw new BadRequestException(`Invalid Hedera recipient address: ${address}`);
  }

  private async fetchMirrorAccount(
    network: Network,
    accountOrEvm: string,
  ): Promise<MirrorAccountResponse | null> {
    const config = this.configFor(network);
    const res = await fetch(
      `${config.mirrorNodeUrl}/api/v1/accounts/${encodeURIComponent(accountOrEvm)}`,
      { signal: AbortSignal.timeout(8_000) },
    );
    if (!res.ok) return null;
    return (await res.json()) as MirrorAccountResponse;
  }

  private async fetchTransactionByIdWithRetry(
    mirrorUrl: string,
    txId: string,
  ): Promise<MirrorTransaction | null> {
    for (let attempt = 0; attempt < 5; attempt += 1) {
      const res = await fetch(
        `${mirrorUrl}/api/v1/transactions/${encodeURIComponent(txId)}`,
        { signal: AbortSignal.timeout(8_000) },
      );
      if (res.ok) {
        const data = (await res.json()) as {
          transactions?: MirrorTransaction[];
        };
        if (data.transactions?.[0]) return data.transactions[0];
      }
      await new Promise((r) => setTimeout(r, 1_200));
    }
    return null;
  }

  private async fetchContractResultWithRetry(
    mirrorUrl: string,
    txHash: string,
  ): Promise<MirrorContractResult | null> {
    for (let attempt = 0; attempt < 6; attempt += 1) {
      const res = await fetch(
        `${mirrorUrl}/api/v1/contracts/results/${encodeURIComponent(txHash)}`,
        { signal: AbortSignal.timeout(8_000) },
      );
      if (res.ok) {
        const data = (await res.json()) as MirrorContractResult;
        if (data.timestamp) return data;
      }
      await new Promise((r) => setTimeout(r, 1_500));
    }
    return null;
  }

  private async fetchTransactionByTimestamp(
    mirrorUrl: string,
    timestamp: string,
  ): Promise<MirrorTransaction | null> {
    const res = await fetch(
      `${mirrorUrl}/api/v1/transactions?timestamp=${encodeURIComponent(timestamp)}`,
      { signal: AbortSignal.timeout(8_000) },
    );
    if (!res.ok) return null;
    const data = (await res.json()) as { transactions?: MirrorTransaction[] };
    return data.transactions?.[0] ?? null;
  }
}
