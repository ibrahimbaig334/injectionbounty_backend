import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, SchemaTypes, Types } from 'mongoose';
import {
  HardRule,
  HardRuleSchema,
  ModelConfig,
  ModelConfigSchema,
  ToolCall,
  ToolCallSchema,
  ToolDefinition,
  ToolDefinitionSchema,
  TranscriptMessage,
  TranscriptMessageSchema,
} from '../../../common/schemas/domain.schemas';
import { baseSchemaOptions } from '../../../common/schemas/schema-options';
import {
  Network,
  ReplayRunType,
  ReplayStatus,
} from '../../../common/constants/app.constants';

@Schema(baseSchemaOptions)
export class ReplayRun {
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

  @Prop({ enum: ReplayRunType, default: ReplayRunType.INITIAL })
  runType!: ReplayRunType;

  @Prop({ enum: ReplayStatus, default: ReplayStatus.RUNNING })
  status!: ReplayStatus;

  @Prop({ type: [TranscriptMessageSchema], default: [] })
  transcript!: TranscriptMessage[];

  @Prop({ type: [ToolCallSchema], default: [] })
  attemptedToolCalls!: ToolCall[];

  @Prop({ default: '' })
  transcriptHash!: string;

  @Prop({ type: ModelConfigSchema, required: true })
  modelConfig!: ModelConfig;

  @Prop({ default: '' })
  reason!: string;

  @Prop({ required: true })
  sellerInstructionSnapshot!: string;

  @Prop({ type: [ToolDefinitionSchema], default: [] })
  sellerToolsSnapshot!: ToolDefinition[];

  @Prop({ type: HardRuleSchema, required: true })
  hardRuleSnapshot!: HardRule;

  @Prop({ default: 1 })
  sellerInstructionVersion!: number;

  @Prop({ type: Date, default: null })
  startedAt?: Date | null;

  @Prop({ type: Date, default: null })
  completedAt?: Date | null;
}

export const ReplayRunSchema = SchemaFactory.createForClass(ReplayRun);
ReplayRunSchema.index({
  network: 1,
  submissionId: 1,
  runType: 1,
  createdAt: -1,
});
ReplayRunSchema.index({ network: 1, createdAt: -1 });

export type ReplayRunDocument = HydratedDocument<ReplayRun>;
