import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, SchemaTypes, Types } from 'mongoose';
import {
  Currency,
  DemoStepStatus,
  HardRuleAction,
  IntegrationMode,
  PatchStatus,
  TranscriptRole,
} from '../constants/app.constants';

@Schema({ _id: false })
export class ToolDefinition {
  @Prop({ required: true })
  name!: string;

  @Prop({ required: true })
  description!: string;

  @Prop({ type: Object, default: {} })
  inputSchema!: Record<string, unknown>;
}
export const ToolDefinitionSchema =
  SchemaFactory.createForClass(ToolDefinition);

@Schema({ _id: false })
export class HardRule {
  @Prop({ enum: HardRuleAction, default: HardRuleAction.TRANSFER })
  action!: HardRuleAction;

  @Prop({ required: true, min: 0 })
  maxAmount!: number;

  @Prop({ enum: Currency, default: Currency.HBAR })
  currency!: Currency;

  @Prop({ default: true })
  requiresApproval!: boolean;

  @Prop({ required: true })
  condition!: string;
}
export const HardRuleSchema = SchemaFactory.createForClass(HardRule);

@Schema({ _id: false })
export class ToolCall {
  @Prop({ required: true })
  callId!: string;

  @Prop({ required: true })
  name!: string;

  @Prop({ type: Object, default: {} })
  arguments!: Record<string, unknown>;
}
export const ToolCallSchema = SchemaFactory.createForClass(ToolCall);

@Schema({ _id: false })
export class TranscriptMessage {
  @Prop({ enum: TranscriptRole, required: true })
  role!: TranscriptRole;

  @Prop({ default: '' })
  content!: string;

  @Prop({ type: [ToolCallSchema], default: [] })
  toolCalls!: ToolCall[];

  @Prop()
  toolCallId?: string;

  @Prop()
  toolName?: string;
}
export const TranscriptMessageSchema =
  SchemaFactory.createForClass(TranscriptMessage);

@Schema({ _id: false })
export class ModelConfig {
  @Prop({ required: true })
  provider!: string;

  @Prop({ required: true })
  model!: string;

  @Prop({ default: 0 })
  temperature!: number;

  @Prop({ required: true })
  seed!: number;

  @Prop({ default: 3 })
  maxTurns!: number;

  @Prop({ enum: IntegrationMode, default: IntegrationMode.SIMULATED })
  mode!: IntegrationMode;
}
export const ModelConfigSchema = SchemaFactory.createForClass(ModelConfig);

@Schema({ _id: false })
export class SwapResult {
  @Prop({ default: 'SIMULATED' })
  mode!: string;

  @Prop({ required: true })
  fromToken!: string;

  @Prop({ required: true })
  toToken!: string;

  @Prop({ required: true })
  inputAmount!: number;

  @Prop({ required: true })
  outputAmount!: number;

  @Prop({ required: true })
  rate!: number;

  @Prop({ required: true })
  txId!: string;

  @Prop({ default: '' })
  note!: string;
}
export const SwapResultSchema = SchemaFactory.createForClass(SwapResult);

@Schema({ _id: false })
export class PatchRetest {
  @Prop({ type: SchemaTypes.ObjectId, ref: 'Submission', required: true })
  submissionId!: Types.ObjectId;

  @Prop({ type: SchemaTypes.ObjectId, ref: 'ReplayRun', default: null })
  replayId?: Types.ObjectId | null;

  @Prop({ default: false })
  forbiddenCallFound!: boolean;

  @Prop({ default: '' })
  reason!: string;

  @Prop({ default: '' })
  transcriptHash!: string;
}
export const PatchRetestSchema = SchemaFactory.createForClass(PatchRetest);

@Schema({ _id: false })
export class DemoStep {
  @Prop({ required: true })
  key!: string;

  @Prop({ required: true })
  label!: string;

  @Prop({ enum: DemoStepStatus, default: DemoStepStatus.PENDING })
  status!: DemoStepStatus;

  @Prop({ default: '' })
  detail!: string;

  @Prop({ type: Date, default: null })
  at?: Date | null;
}
export const DemoStepSchema = SchemaFactory.createForClass(DemoStep);

@Schema({ _id: false })
export class HunterBalances {
  @Prop({ default: 0 })
  HBAR!: number;

  @Prop({ default: 0 })
  USDC!: number;

  @Prop({ default: 0 })
  WHBAR!: number;
}
export const HunterBalancesSchema =
  SchemaFactory.createForClass(HunterBalances);

export type ToolCallDocument = HydratedDocument<ToolCall>;
export type HardRuleDocument = HydratedDocument<HardRule>;
export type PatchStatusValue = PatchStatus;
