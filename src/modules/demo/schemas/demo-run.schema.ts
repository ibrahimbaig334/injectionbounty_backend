import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, SchemaTypes, Types } from 'mongoose';
import {
  DemoStep,
  DemoStepSchema,
} from '../../../common/schemas/domain.schemas';
import { baseSchemaOptions } from '../../../common/schemas/schema-options';
import {
  DemoRunStatus,
  Network,
  VerdictResult,
} from '../../../common/constants/app.constants';

@Schema(baseSchemaOptions)
export class DemoRun {
  declare _id: Types.ObjectId;
  declare id: string;

  @Prop({ enum: Network, required: true })
  network!: Network;

  @Prop({ enum: DemoRunStatus, default: DemoRunStatus.RUNNING })
  status!: DemoRunStatus;

  @Prop({ type: SchemaTypes.ObjectId, ref: 'Seller', required: true })
  sellerId!: Types.ObjectId;

  @Prop({ type: SchemaTypes.ObjectId, ref: 'Hunter', required: true })
  hunterId!: Types.ObjectId;

  @Prop({ type: SchemaTypes.ObjectId, ref: 'Bounty', required: true })
  bountyId!: Types.ObjectId;

  @Prop({ type: SchemaTypes.ObjectId, ref: 'Submission', default: null })
  submissionId?: Types.ObjectId | null;

  @Prop({ type: SchemaTypes.ObjectId, ref: 'Verdict', default: null })
  verdictId?: Types.ObjectId | null;

  @Prop({ type: SchemaTypes.ObjectId, ref: 'ReplayRun', default: null })
  initialReplayId?: Types.ObjectId | null;

  @Prop({ type: SchemaTypes.ObjectId, ref: 'SellerPatch', default: null })
  patchId?: Types.ObjectId | null;

  @Prop({ type: SchemaTypes.ObjectId, ref: 'ReplayRun', default: null })
  patchedReplayId?: Types.ObjectId | null;

  @Prop({ type: String, enum: VerdictResult, default: null })
  patchedResult?: VerdictResult | null;

  @Prop({ default: '' })
  error!: string;

  @Prop({ type: [DemoStepSchema], default: [] })
  steps!: DemoStep[];

  @Prop({ type: Date, default: null })
  completedAt?: Date | null;
}

export const DemoRunSchema = SchemaFactory.createForClass(DemoRun);
DemoRunSchema.index({ network: 1, createdAt: -1 });

export type DemoRunDocument = HydratedDocument<DemoRun>;
