import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import {
  ActorType,
  HederaLogStatus,
  Network,
  PUBLIC_LOG_CHAIN_GENESIS,
  PublicLogType,
} from '../../../common/constants/app.constants';
import {
  PaginationQueryDto,
  paginate,
} from '../../../common/dto/pagination-query.dto';
import { sha256 } from '../../../common/utils/hash.util';
import { HederaService } from '../hedera/hedera.service';
import { PublicLogEntry } from './schemas/public-log-entry.schema';

interface AppendLogInput {
  type: PublicLogType;
  actorType: ActorType;
  actorId?: string;
  actorName?: string;
  summary: string;
  referenceType?: string;
  referenceId?: string;
  payload?: Record<string, unknown>;
}

@Injectable()
export class PublicLogService {
  constructor(
    @InjectModel(PublicLogEntry.name)
    private readonly logModel: Model<PublicLogEntry>,
    private readonly hederaService: HederaService,
  ) {}

  async append(
    network: Network,
    input: AppendLogInput,
  ): Promise<PublicLogEntry> {
    const previous = await this.logModel
      .findOne({ network })
      .sort({ sequence: -1 })
      .select('sequence hash');
    const sequence = (previous?.sequence ?? 0) + 1;
    const previousHash = previous?.hash ?? PUBLIC_LOG_CHAIN_GENESIS;
    const hash = sha256({
      network,
      sequence,
      type: input.type,
      actorType: input.actorType,
      actorId: input.actorId ?? '',
      actorName: input.actorName ?? '',
      summary: input.summary,
      referenceType: input.referenceType ?? '',
      referenceId: input.referenceId ?? '',
      payload: input.payload ?? {},
      previousHash,
    });

    const hedera = await this.hederaService.submitTopicMessage(
      network,
      JSON.stringify({
        network,
        sequence,
        hash,
        type: input.type,
        summary: input.summary,
        referenceId: input.referenceId ?? '',
      }),
    );

    try {
      return await this.logModel.create({
        network,
        sequence,
        type: input.type,
        actorType: input.actorType,
        actorId: input.actorId ?? '',
        actorName: input.actorName ?? '',
        summary: input.summary,
        referenceType: input.referenceType ?? '',
        referenceId: input.referenceId ?? '',
        payload: input.payload ?? {},
        hash,
        previousHash,
        hederaStatus: hedera.status ?? HederaLogStatus.UNCONFIGURED,
        hederaTransactionId: hedera.transactionId,
        hederaExplorerUrl: hedera.explorerUrl,
        consensusTimestamp: hedera.consensusTimestamp,
      });
    } catch (error) {
      const code = (error as { code?: number }).code;
      if (code === 11000) {
        const retryPrevious = await this.logModel
          .findOne({ network })
          .sort({ sequence: -1 })
          .select('sequence hash');
        const retrySequence = (retryPrevious?.sequence ?? 0) + 1;
        const retryPreviousHash =
          retryPrevious?.hash ?? PUBLIC_LOG_CHAIN_GENESIS;
        const retryHash = sha256({
          network,
          sequence: retrySequence,
          type: input.type,
          actorType: input.actorType,
          actorId: input.actorId ?? '',
          actorName: input.actorName ?? '',
          summary: input.summary,
          referenceType: input.referenceType ?? '',
          referenceId: input.referenceId ?? '',
          payload: input.payload ?? {},
          previousHash: retryPreviousHash,
        });
        return this.logModel.create({
          network,
          sequence: retrySequence,
          type: input.type,
          actorType: input.actorType,
          actorId: input.actorId ?? '',
          actorName: input.actorName ?? '',
          summary: input.summary,
          referenceType: input.referenceType ?? '',
          referenceId: input.referenceId ?? '',
          payload: input.payload ?? {},
          hash: retryHash,
          previousHash: retryPreviousHash,
          hederaStatus: hedera.status ?? HederaLogStatus.UNCONFIGURED,
          hederaTransactionId: hedera.transactionId,
          hederaExplorerUrl: hedera.explorerUrl,
          consensusTimestamp: hedera.consensusTimestamp,
        });
      }
      throw error;
    }
  }

  async list(
    network: Network,
    type: PublicLogType | undefined,
    query: PaginationQueryDto,
  ) {
    const filter: Record<string, unknown> = { network };
    if (type) filter.type = type;
    const [items, total] = await Promise.all([
      this.logModel
        .find(filter)
        .sort({ sequence: -1 })
        .skip((query.page - 1) * query.limit)
        .limit(query.limit),
      this.logModel.countDocuments(filter),
    ]);
    return paginate(items, total, query.page, query.limit);
  }
}
