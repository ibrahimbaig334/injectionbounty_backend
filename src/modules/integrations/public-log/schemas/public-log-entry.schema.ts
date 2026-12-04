import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, Types } from 'mongoose';
import { baseSchemaOptions } from '../../../../common/schemas/schema-options';
import {
  ActorType,
  HederaLogStatus,
  Network,
  PublicLogType,
} from '../../../../common/constants/app.constants';

@Schema(baseSchemaOptions)
export class PublicLogEntry {
  declare _id: Types.ObjectId;
  declare id: string;

  @Prop({ enum: Network, required: true })
  network!: Network;

  @Prop({ required: true })
  sequence!: number;

  @Prop({ enum: PublicLogType, required: true })
  type!: PublicLogType;

  @Prop({ enum: ActorType, required: true })
  actorType!: ActorType;

  @Prop({ default: '' })
  actorId!: string;

  @Prop({ default: '' })
  actorName!: string;

  @Prop({ required: true })
  summary!: string;

  @Prop({ default: '' })
  referenceType!: string;

  @Prop({ default: '' })
  referenceId!: string;

  @Prop({ type: Object, default: {} })
  payload!: Record<string, unknown>;

  @Prop({ required: true })
  hash!: string;

  @Prop({ required: true })
  previousHash!: string;

  @Prop({ enum: HederaLogStatus, default: HederaLogStatus.UNCONFIGURED })
  hederaStatus!: HederaLogStatus;

  @Prop({ type: String, default: null })
  hederaTransactionId?: string | null;

  @Prop({ type: String, default: null })
  hederaExplorerUrl?: string | null;

  @Prop({ type: String, default: null })
  consensusTimestamp?: string | null;
}

export const PublicLogEntrySchema =
  SchemaFactory.createForClass(PublicLogEntry);
PublicLogEntrySchema.index({ network: 1, sequence: 1 }, { unique: true });
PublicLogEntrySchema.index({ network: 1, createdAt: -1 });
PublicLogEntrySchema.index({ network: 1, type: 1, createdAt: -1 });

export type PublicLogEntryDocument = HydratedDocument<PublicLogEntry>;
