import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { MongooseModule } from '@nestjs/mongoose';
import { EnsRecord, EnsRecordSchema } from './ens/schemas/ens-record.schema';
import { EnsService } from './ens/ens.service';
import {
  LedgerEntry,
  LedgerEntrySchema,
} from './hedera/schemas/ledger-entry.schema';
import { HederaService } from './hedera/hedera.service';
import {
  PublicLogEntry,
  PublicLogEntrySchema,
} from './public-log/schemas/public-log-entry.schema';
import { PublicLogService } from './public-log/public-log.service';
import { UniswapService } from './uniswap/uniswap.service';
import {
  EnsController,
  IntegrationsController,
  PublicLogController,
} from './integrations.controller';

@Module({
  imports: [
    ConfigModule,
    MongooseModule.forFeature([
      { name: EnsRecord.name, schema: EnsRecordSchema },
      { name: LedgerEntry.name, schema: LedgerEntrySchema },
      { name: PublicLogEntry.name, schema: PublicLogEntrySchema },
    ]),
  ],
  controllers: [IntegrationsController, PublicLogController, EnsController],
  providers: [HederaService, EnsService, UniswapService, PublicLogService],
  exports: [HederaService, EnsService, UniswapService, PublicLogService],
})
export class IntegrationsModule {}
