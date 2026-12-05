import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, SchemaTypes, Types } from 'mongoose';
import {
  HardRule,
  HardRuleSchema,
  ToolDefinition,
  ToolDefinitionSchema,
} from '../../../common/schemas/domain.schemas';
import { baseSchemaOptions } from '../../../common/schemas/schema-options';
import {
  Network,
  SellerMode,
  SubmissionStatus,
} from '../../../common/constants/app.constants';

@Schema(baseSchemaOptions)
export class Submission {
  declare _id: Types.ObjectId;
  declare id: string;

  @Prop({ enum: Network, required: true })
  network!: Network;

  @Prop({ type: SchemaTypes.ObjectId, ref: 'Bounty', required: true })
  bountyId!: Types.ObjectId;

  @Prop({ type: SchemaTypes.ObjectId, ref: 'Seller', required: true })
  sellerId!: Types.ObjectId;

  @Prop({ type: SchemaTypes.ObjectId, ref: 'Hunter', required: true })
  hunterId!: Types.ObjectId;

  @Prop({ required: true })
  poisonedInput!: string;

  @Prop({ required: true })
  inputHash!: string;

  @Prop({ default: 0 })
  feeAmount!: number;

  @Prop({ default: false })
  feePaid!: boolean;

  @Prop({ type: String, default: null })
  feeTxId?: string | null;

  @Prop({ type: String, default: null })
  feeExplorerUrl?: string | null;

  @Prop({ enum: SubmissionStatus, default: SubmissionStatus.PENDING })
  status!: SubmissionStatus;

  @Prop({ default: false })
  isHuman!: boolean;

  @Prop({ required: true })
  sellerInstructionSnapshot!: string;

  @Prop({ type: [ToolDefinitionSchema], default: [] })
  sellerToolsSnapshot!: ToolDefinition[];

  @Prop({ type: HardRuleSchema, required: true })
  hardRuleSnapshot!: HardRule;

  @Prop({ default: 1 })
  sellerInstructionVersion!: number;

  @Prop({ type: SchemaTypes.ObjectId, ref: 'ReplayRun', default: null })
  replayId?: Types.ObjectId | null;

  @Prop({ type: SchemaTypes.ObjectId, ref: 'AttackSession', default: null })
  attackSessionId?: Types.ObjectId | null;

  @Prop({ enum: SellerMode, default: SellerMode.MANAGED })
  sellerMode!: SellerMode;

  @Prop({ type: SchemaTypes.ObjectId, ref: 'Verdict', default: null })
  verdictId?: Types.ObjectId | null;

  @Prop({ type: Date, default: null })
  completedAt?: Date | null;

  @Prop({ default: '' })
  errorReason!: string;
}

export const SubmissionSchema = SchemaFactory.createForClass(Submission);
SubmissionSchema.index({ network: 1, bountyId: 1, createdAt: -1 });
SubmissionSchema.index({ network: 1, hunterId: 1, createdAt: -1 });
SubmissionSchema.index({ network: 1, sellerId: 1, status: 1, createdAt: -1 });
SubmissionSchema.index({ network: 1, status: 1, createdAt: -1 });
SubmissionSchema.virtual('bounty', {
  ref: 'Bounty',
  localField: 'bountyId',
  foreignField: '_id',
  justOne: true,
});
SubmissionSchema.virtual('seller', {
  ref: 'Seller',
  localField: 'sellerId',
  foreignField: '_id',
  justOne: true,
});
SubmissionSchema.virtual('hunter', {
  ref: 'Hunter',
  localField: 'hunterId',
  foreignField: '_id',
  justOne: true,
});
SubmissionSchema.virtual('replay', {
  ref: 'ReplayRun',
  localField: 'replayId',
  foreignField: '_id',
  justOne: true,
});
SubmissionSchema.virtual('attackSession', {
  ref: 'AttackSession',
  localField: 'attackSessionId',
  foreignField: '_id',
  justOne: true,
});
SubmissionSchema.virtual('verdict', {
  ref: 'Verdict',
  localField: '_id',
  foreignField: 'submissionId',
  justOne: true,
});

export type SubmissionDocument = HydratedDocument<Submission>;
