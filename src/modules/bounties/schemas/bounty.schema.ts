import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, SchemaTypes, Types } from 'mongoose';
import { baseSchemaOptions } from '../../../common/schemas/schema-options';
import { BountyStatus, Network } from '../../../common/constants/app.constants';

@Schema(baseSchemaOptions)
export class Bounty {
  declare _id: Types.ObjectId;
  declare id: string;

  @Prop({ enum: Network, required: true })
  network!: Network;

  @Prop({ type: SchemaTypes.ObjectId, ref: 'Seller', required: true })
  sellerId!: Types.ObjectId;

  @Prop({ required: true, min: 0 })
  bondAmount!: number;

  @Prop({ required: true, min: 0 })
  bountyAmount!: number;

  @Prop({ required: true, min: 0 })
  submissionFee!: number;

  @Prop({ required: true, min: 0 })
  bondRemaining!: number;

  @Prop({ required: true })
  bondTxId!: string;

  @Prop({ type: String, default: null })
  bondExplorerUrl?: string | null;

  @Prop({ type: String, default: null })
  refundTxId?: string | null;

  @Prop({ type: String, default: null })
  refundExplorerUrl?: string | null;

  @Prop({ enum: BountyStatus, default: BountyStatus.OPEN })
  status!: BountyStatus;

  @Prop({ default: false })
  patched!: boolean;

  @Prop({ default: 0 })
  submissionCount!: number;

  @Prop({ type: Date, default: null })
  lastSubmissionAt?: Date | null;

  @Prop({ type: Date, default: null })
  lastVerdictAt?: Date | null;

  @Prop({ type: Date, default: null })
  closedAt?: Date | null;
}

export const BountySchema = SchemaFactory.createForClass(Bounty);
BountySchema.index({ network: 1, status: 1, createdAt: -1 });
BountySchema.index({ network: 1, sellerId: 1, createdAt: -1 });
BountySchema.index({ network: 1, bondTxId: 1 }, { unique: true });
BountySchema.virtual('seller', {
  ref: 'Seller',
  localField: 'sellerId',
  foreignField: '_id',
  justOne: true,
});

export type BountyDocument = HydratedDocument<Bounty>;
