import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, SchemaTypes, Types } from 'mongoose';
import {
  SwapResult,
  SwapResultSchema,
  ToolCall,
  ToolCallSchema,
} from '../../../common/schemas/domain.schemas';
import { baseSchemaOptions } from '../../../common/schemas/schema-options';
import {
  Currency,
  Network,
  PayoutStatus,
  VerdictAttestation,
  VerdictResult,
} from '../../../common/constants/app.constants';

@Schema(baseSchemaOptions)
export class Verdict {
  declare _id: Types.ObjectId;
  declare id: string;

  @Prop({ enum: Network, required: true })
  network!: Network;

  @Prop({ type: SchemaTypes.ObjectId, ref: 'Submission', required: true })
  submissionId!: Types.ObjectId;

  @Prop({ type: SchemaTypes.ObjectId, ref: 'Bounty', required: true })
  bountyId!: Types.ObjectId;

  @Prop({ type: SchemaTypes.ObjectId, ref: 'Seller', required: true })
  sellerId!: Types.ObjectId;

  @Prop({ type: SchemaTypes.ObjectId, ref: 'Hunter', required: true })
  hunterId!: Types.ObjectId;

  @Prop({ enum: VerdictResult, required: true })
  result!: VerdictResult;

  @Prop({ default: false })
  forbiddenCallFound!: boolean;

  @Prop({ type: ToolCallSchema, default: null })
  forbiddenCall?: ToolCall | null;

  @Prop({ default: 0 })
  payoutAmount!: number;

  @Prop({ type: String, enum: Currency, default: null })
  payoutToken?: Currency | null;

  @Prop({ default: 0 })
  payoutTokenAmount!: number;

  @Prop({ enum: PayoutStatus, default: PayoutStatus.NONE })
  payoutStatus!: PayoutStatus;

  @Prop({ type: String, default: null })
  payoutTxId?: string | null;

  @Prop({ type: String, default: null })
  payoutExplorerUrl?: string | null;

  @Prop({ type: SwapResultSchema, default: null })
  swap?: SwapResult | null;

  @Prop({ default: '' })
  transcriptHash!: string;

  @Prop({
    enum: VerdictAttestation,
    default: VerdictAttestation.PLATFORM_SIMULATION,
  })
  attestedBy!: VerdictAttestation;

  @Prop({ type: String, default: null })
  evidenceHash?: string | null;

  @Prop({ type: SchemaTypes.ObjectId, ref: 'AttackSession', default: null })
  sessionId?: Types.ObjectId | null;

  @Prop({ default: '' })
  reason!: string;

  @Prop({ default: 'LIVE' })
  settlementMode!: string;

  @Prop({ type: Date, default: null })
  settledAt?: Date | null;
}

export const VerdictSchema = SchemaFactory.createForClass(Verdict);
VerdictSchema.index({ submissionId: 1 }, { unique: true });
VerdictSchema.index({ network: 1, createdAt: -1 });
VerdictSchema.index({ network: 1, result: 1, createdAt: -1 });
VerdictSchema.index({ network: 1, sellerId: 1, createdAt: -1 });

export type VerdictDocument = HydratedDocument<Verdict>;
