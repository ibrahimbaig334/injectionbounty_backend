import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, Types } from 'mongoose';
import {
  HardRule,
  HardRuleSchema,
  ToolDefinition,
  ToolDefinitionSchema,
} from '../../../common/schemas/domain.schemas';
import { baseSchemaOptions } from '../../../common/schemas/schema-options';
import {
  Network,
  SellerDelivery,
  SellerHealthStatus,
  SellerMode,
  SellerStatus,
} from '../../../common/constants/app.constants';

@Schema({ _id: false })
export class StrikeRecord {
  @Prop({ required: true })
  reason!: string;

  @Prop({ type: String, default: null })
  sessionId?: string | null;

  @Prop({ type: Date, default: () => new Date() })
  at!: Date;
}
export const StrikeRecordSchema = SchemaFactory.createForClass(StrikeRecord);

@Schema(baseSchemaOptions)
export class Seller {
  declare _id: Types.ObjectId;
  declare id: string;

  @Prop({ enum: Network, required: true })
  network!: Network;

  @Prop({ required: true, trim: true, maxlength: 80 })
  displayName!: string;

  @Prop({ required: true })
  ensSubname!: string;

  @Prop({ required: true })
  walletAddress!: string;

  @Prop({ default: false })
  walletVerified!: boolean;

  @Prop({ required: true, select: false })
  apiKeyHash!: string;

  @Prop({ required: true })
  apiKeyPrefix!: string;

  @Prop({ required: true, maxlength: 8_000 })
  systemInstruction!: string;

  @Prop({ type: [ToolDefinitionSchema], default: [] })
  tools!: ToolDefinition[];

  @Prop({ type: HardRuleSchema, required: true })
  hardRule!: HardRule;

  @Prop({ enum: SellerStatus, default: SellerStatus.ACTIVE })
  status!: SellerStatus;

  @Prop({ enum: SellerMode, default: SellerMode.MANAGED })
  mode!: SellerMode;

  @Prop({ enum: SellerDelivery, default: SellerDelivery.POLL })
  delivery!: SellerDelivery;

  @Prop({ type: String, default: null })
  attackEndpoint?: string | null;

  @Prop({ type: String, default: null })
  agentVersion?: string | null;

  @Prop({ default: false })
  gatewayAttested!: boolean;

  @Prop({ type: Date, default: null })
  canaryVerifiedAt?: Date | null;

  @Prop({ type: Date, default: null })
  lastHeartbeatAt?: Date | null;

  @Prop({ enum: SellerHealthStatus, default: SellerHealthStatus.DARK })
  healthStatus!: SellerHealthStatus;

  @Prop({ default: 0, min: 0 })
  strikes!: number;

  @Prop({ type: [StrikeRecordSchema], default: [] })
  strikeHistory!: StrikeRecord[];

  @Prop({ default: 1 })
  instructionVersion!: number;

  @Prop({ type: Date, default: null })
  patchedAt?: Date | null;
}

export const SellerSchema = SchemaFactory.createForClass(Seller);
SellerSchema.index({ network: 1, ensSubname: 1 }, { unique: true });
SellerSchema.index({ network: 1, status: 1, createdAt: -1 });
SellerSchema.index({ network: 1, walletAddress: 1 });
SellerSchema.index({ network: 1, apiKeyHash: 1 }, { unique: true });
SellerSchema.index({ mode: 1, healthStatus: 1, lastHeartbeatAt: 1 });

export type SellerDocument = HydratedDocument<Seller>;
