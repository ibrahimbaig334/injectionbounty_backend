import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, Types } from 'mongoose';
import { baseSchemaOptions } from '../../../../common/schemas/schema-options';
import {
  Currency,
  IntegrationMode,
  LedgerEntryType,
  LedgerStatus,
  Network,
} from '../../../../common/constants/app.constants';

@Schema(baseSchemaOptions)
export class LedgerEntry {
  declare _id: Types.ObjectId;
  declare id: string;

  @Prop({ enum: Network, required: true })
  network!: Network;

  @Prop({ enum: LedgerEntryType, required: true })
  type!: LedgerEntryType;

  @Prop({ required: true })
  from!: string;

  @Prop({ required: true })
  to!: string;

  @Prop({ required: true })
  amount!: number;

  @Prop({ enum: Currency, default: Currency.HBAR })
  currency!: Currency;

  @Prop({ enum: LedgerStatus, default: LedgerStatus.SETTLED })
  status!: LedgerStatus;

  @Prop({ enum: IntegrationMode, default: IntegrationMode.LIVE })
  mode!: IntegrationMode;

  @Prop({ default: true })
  verifiedOnChain!: boolean;

  @Prop({ default: '' })
  referenceType!: string;

  @Prop({ default: '' })
  referenceId!: string;

  @Prop({ required: true })
  txId!: string;

  @Prop({ type: String, default: null })
  evmTxHash?: string | null;

  @Prop({ type: String, default: null })
  explorerUrl?: string | null;

  @Prop({ type: String, default: null })
  consensusTimestamp?: string | null;

  @Prop({ default: '' })
  note!: string;
}

export const LedgerEntrySchema = SchemaFactory.createForClass(LedgerEntry);
LedgerEntrySchema.index({ network: 1, createdAt: -1 });
LedgerEntrySchema.index({ network: 1, type: 1, createdAt: -1 });
LedgerEntrySchema.index({ network: 1, txId: 1 });
LedgerEntrySchema.index(
  { network: 1, txId: 1, type: 1 },
  { unique: true },
);

export type LedgerEntryDocument = HydratedDocument<LedgerEntry>;
