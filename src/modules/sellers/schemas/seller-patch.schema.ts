import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, SchemaTypes, Types } from 'mongoose';
import {
  PatchRetest,
  PatchRetestSchema,
} from '../../../common/schemas/domain.schemas';
import { baseSchemaOptions } from '../../../common/schemas/schema-options';
import {
  Network,
  PatchStatus,
  SellerMode,
} from '../../../common/constants/app.constants';

@Schema(baseSchemaOptions)
export class SellerPatch {
  declare _id: Types.ObjectId;
  declare id: string;

  @Prop({ enum: Network, required: true })
  network!: Network;

  @Prop({ type: SchemaTypes.ObjectId, ref: 'Seller', required: true })
  sellerId!: Types.ObjectId;

  @Prop({ enum: SellerMode, default: SellerMode.MANAGED })
  patchMode!: SellerMode;

  @Prop({ required: true, maxlength: 8_000 })
  previousInstruction!: string;

  @Prop({ required: true, maxlength: 8_000 })
  newInstruction!: string;

  @Prop({ default: '' })
  note!: string;

  @Prop({ enum: PatchStatus, default: PatchStatus.TESTING })
  status!: PatchStatus;

  @Prop({ type: [PatchRetestSchema], default: [] })
  retests!: PatchRetest[];

  @Prop({ type: [SchemaTypes.ObjectId], default: [] })
  sessionIds!: Types.ObjectId[];

  @Prop({ default: 0 })
  expectedCount!: number;

  @Prop({ default: 0 })
  testedCount!: number;

  @Prop({ default: 0 })
  reproducedCount!: number;

  @Prop({ type: Date, default: null })
  completedAt?: Date | null;
}

export const SellerPatchSchema = SchemaFactory.createForClass(SellerPatch);
SellerPatchSchema.index({ network: 1, sellerId: 1, createdAt: -1 });

export type SellerPatchDocument = HydratedDocument<SellerPatch>;
