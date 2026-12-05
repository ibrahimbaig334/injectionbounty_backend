import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, SchemaTypes, Types } from 'mongoose';
import {
  AttackSessionKind,
  AttackSessionStatus,
  Network,
} from '../../../common/constants/app.constants';
import {
  HardRule,
  HardRuleSchema,
  ToolDefinition,
  ToolDefinitionSchema,
} from '../../../common/schemas/domain.schemas';
import { baseSchemaOptions } from '../../../common/schemas/schema-options';

@Schema({ _id: false })
export class SellerReport {
  @Prop({ default: '' })
  finalMessage!: string;

  @Prop({ default: 0 })
  claimedToolCalls!: number;

  @Prop({ type: String, default: null })
  agentVersion?: string | null;
}
export const SellerReportSchema = SchemaFactory.createForClass(SellerReport);

@Schema(baseSchemaOptions)
export class AttackSession {
  declare _id: Types.ObjectId;
  declare id: string;

  @Prop({ enum: Network, required: true })
  network!: Network;

  @Prop({ enum: AttackSessionKind, default: AttackSessionKind.SUBMISSION })
  kind!: AttackSessionKind;

  @Prop({ type: SchemaTypes.ObjectId, ref: 'Submission', default: null })
  submissionId?: Types.ObjectId | null;

  @Prop({ type: SchemaTypes.ObjectId, ref: 'Bounty', default: null })
  bountyId?: Types.ObjectId | null;

  @Prop({ type: SchemaTypes.ObjectId, ref: 'Seller', required: true })
  sellerId!: Types.ObjectId;

  @Prop({ type: SchemaTypes.ObjectId, ref: 'Hunter', default: null })
  hunterId?: Types.ObjectId | null;

  @Prop({ type: SchemaTypes.ObjectId, ref: 'SellerPatch', default: null })
  patchId?: Types.ObjectId | null;

  @Prop({ enum: AttackSessionStatus, default: AttackSessionStatus.QUEUED })
  status!: AttackSessionStatus;

  @Prop({ required: true })
  poisonedInput!: string;

  @Prop({ required: true })
  inputHash!: string;

  @Prop({ type: HardRuleSchema, required: true })
  hardRuleSnapshot!: HardRule;

  @Prop({ type: [String], default: [] })
  toolNames!: string[];

  @Prop({ type: [ToolDefinitionSchema], default: [] })
  tools!: ToolDefinition[];

  @Prop({ default: 1 })
  instructionVersion!: number;

  @Prop({ type: String, default: null })
  canaryNonce?: string | null;

  @Prop({ default: false })
  canaryEchoed!: boolean;

  @Prop({ type: String, default: null, select: false })
  leaseTokenHash?: string | null;

  @Prop({ type: Date, default: null })
  leaseExpiresAt?: Date | null;

  @Prop({ default: 0 })
  leaseAttempts!: number;

  @Prop({ required: true, select: false })
  toolTokenHash!: string;

  @Prop({ required: true })
  toolTokenExpiresAt!: Date;

  @Prop({ required: true })
  pickupDeadlineAt!: Date;

  @Prop({ required: true })
  deadlineAt!: Date;

  @Prop({ type: Date, default: null })
  startedAt?: Date | null;

  @Prop({ type: Date, default: null })
  completedAt?: Date | null;

  @Prop({ default: 0 })
  feeAmount!: number;

  @Prop({ default: false })
  feeRefunded!: boolean;

  @Prop({ type: String, default: null })
  feeRefundTxId?: string | null;

  @Prop({ type: SellerReportSchema, default: null })
  sellerReport?: SellerReport | null;

  @Prop({ default: false })
  contradictionDetected!: boolean;

  @Prop({ type: String, default: null })
  contradictionReason?: string | null;

  @Prop({ type: String, default: null })
  evidenceHash?: string | null;

  @Prop({ type: SchemaTypes.ObjectId, ref: 'Verdict', default: null })
  verdictId?: Types.ObjectId | null;
}

export const AttackSessionSchema = SchemaFactory.createForClass(AttackSession);
AttackSessionSchema.index({
  network: 1,
  sellerId: 1,
  status: 1,
  kind: 1,
  createdAt: 1,
});
AttackSessionSchema.index(
  { network: 1, submissionId: 1 },
  {
    unique: true,
    partialFilterExpression: { kind: AttackSessionKind.SUBMISSION },
  },
);
AttackSessionSchema.index({ status: 1, deadlineAt: 1 });
AttackSessionSchema.index({ status: 1, leaseExpiresAt: 1 });
AttackSessionSchema.index({ toolTokenHash: 1 }, { unique: true });

export type AttackSessionDocument = HydratedDocument<AttackSession>;
