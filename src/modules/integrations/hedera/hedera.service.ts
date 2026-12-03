import { Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { randomUUID } from 'node:crypto';
import {
  Client,
  PrivateKey,
  TopicMessageSubmitTransaction,
} from '@hashgraph/sdk';
import {
  Currency,
  HederaLogStatus,
  IntegrationMode,
  LedgerEntryType,
  LedgerStatus,
  Network,
} from '../../../common/constants/app.constants';
import { PaginationQueryDto } from '../../../common/dto/pagination-query.dto';
import { roundAmount } from '../../../common/utils/amount.util';
import { paginate } from '../../../common/dto/pagination-query.dto';
import { LedgerEntry } from './schemas/ledger-entry.schema';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import { NetworkHederaConfig } from '../../../config/configuration';

interface RecordLedgerInput {
  type: LedgerEntryType;
  from: string;
  to: string;
  amount: number;
  currency?: Currency;
  referenceType?: string;
  referenceId?: string;
  note?: string;
}

interface TopicSubmission {
  status: HederaLogStatus;
  transactionId: string | null;
  consensusTimestamp: string | null;
}

@Injectable()
export class HederaService implements OnModuleInit {
  private readonly logger = new Logger(HederaService.name);
  private readonly clients = new Map<Network, Client>();

  constructor(
    private readonly configService: ConfigService,
    @InjectModel(LedgerEntry.name)
    private readonly ledgerModel: Model<LedgerEntry>,
  ) {}

  onModuleInit(): void {
    for (const key of ['testnet', 'mainnet'] as const) {
      const config = this.configService.get<NetworkHederaConfig>(
        `hedera.${key}`,
      );
      if (!config || config.mode !== 'LIVE') continue;
      if (!config.operatorId || !config.operatorKey || !config.topicId) {
        this.logger.warn(
          `Hedera ${key} is set to live but operator/topic credentials are incomplete. Falling back to simulated log entries.`,
        );
        continue;
      }
      try {
        const client =
          config.network === Network.MAINNET
            ? Client.forMainnet()
            : Client.forTestnet();
        client.setOperator(
          config.operatorId,
          PrivateKey.fromString(config.operatorKey),
        );
        this.clients.set(config.network, client);
        this.logger.log(
          `Hedera ${key} HCS client ready for topic ${config.topicId}.`,
        );
      } catch (error) {
        this.logger.error(
          `Failed to initialize Hedera ${key} client: ${
            error instanceof Error ? error.message : String(error)
          }`,
        );
      }
    }
  }

  getStatus(network: Network): Record<string, unknown> {
    const config = this.configFor(network);
    const live = Boolean(this.clients.get(network)) && config.mode === 'LIVE';
    return {
      network,
      mode: live ? IntegrationMode.LIVE : IntegrationMode.SIMULATED,
      hederaNetwork: network === Network.MAINNET ? 'mainnet' : 'testnet',
      topicId: config.topicId || null,
      operatorConfigured: Boolean(config.operatorId && config.operatorKey),
      settlementMode: IntegrationMode.SIMULATED,
      simulatedFunds: true,
      note: 'Bonds, fees and payouts are simulated. Live mode mirrors the public log to Hedera Consensus Service.',
    };
  }

  async recordEntry(
    network: Network,
    input: RecordLedgerInput,
  ): Promise<LedgerEntry> {
    return this.ledgerModel.create({
      network,
      type: input.type,
      from: input.from,
      to: input.to,
      amount: roundAmount(input.amount),
      currency: input.currency ?? Currency.HBAR,
      status: LedgerStatus.SETTLED,
      mode: IntegrationMode.SIMULATED,
      simulated: true,
      referenceType: input.referenceType ?? '',
      referenceId: input.referenceId ?? '',
      txId: `sim-hedera-${network.toLowerCase()}-${randomUUID()}`,
      note: input.note ?? 'Simulated settlement. No real funds moved.',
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
        status: HederaLogStatus.SIMULATED,
        transactionId: `sim-hcs-${network.toLowerCase()}-${randomUUID()}`,
        consensusTimestamp: new Date().toISOString(),
      };
    }

    try {
      const transaction = new TopicMessageSubmitTransaction({
        topicId: config.topicId,
        message,
      });
      const response = await transaction.execute(client);
      await response.getReceipt(client);
      return {
        status: HederaLogStatus.CONFIRMED,
        transactionId: response.transactionId.toString(),
        consensusTimestamp: new Date().toISOString(),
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
}
