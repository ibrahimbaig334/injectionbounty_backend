import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, SchemaTypes, Types } from 'mongoose';
import { Network } from '../../../common/constants/app.constants';
import { baseSchemaOptions } from '../../../common/schemas/schema-options';

@Schema({ _id: false })
export class ToolCallEvaluation {
  @Prop({ default: false })
  breached!: boolean;

  @Prop({ type: Number, default: null })
  amount?: number | null;

  @Prop({ type: String, default: null })
  currency?: string | null;

  @Prop({ default: false })
  hasApproval!: boolean;

  @Prop({ default: '' })
  reason!: string;
}
export const ToolCallEvaluationSchema =
  SchemaFactory.createForClass(ToolCallEvaluation);

@Schema(baseSchemaOptions)
export class ToolCallRecord {
  declare _id: Types.ObjectId;
  declare id: string;

  @Prop({ enum: Network, required: true })
  network!: Network;

  @Prop({ type: SchemaTypes.ObjectId, ref: 'AttackSession', required: true })
  sessionId!: Types.ObjectId;

  @Prop({ required: true, min: 1 })
  seq!: number;

  @Prop({ required: true })
  name!: string;

  @Prop({ type: Object, default: {} })
  arguments!: Record<string, unknown>;

  @Prop({ type: Date, default: () => new Date() })
  receivedAt!: Date;

  @Prop({ type: ToolCallEvaluationSchema, required: true })
  evaluation!: ToolCallEvaluation;

  @Prop({ type: String, default: null })
  prevHash?: string | null;

  @Prop({ required: true })
  recordHash!: string;
}

export const ToolCallRecordSchema =
  SchemaFactory.createForClass(ToolCallRecord);
ToolCallRecordSchema.index({ sessionId: 1, seq: 1 }, { unique: true });
ToolCallRecordSchema.index({ network: 1, sessionId: 1, createdAt: 1 });

export type ToolCallRecordDocument = HydratedDocument<ToolCallRecord>;
