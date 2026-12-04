import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, Types } from 'mongoose';
import {
  HardRule,
  HardRuleSchema,
  ToolDefinition,
  ToolDefinitionSchema,
} from '../../../common/schemas/domain.schemas';
import { baseSchemaOptions } from '../../../common/schemas/schema-options';
import { Network, SellerStatus } from '../../../common/constants/app.constants';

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

  @Prop({ default: 1 })
  instructionVersion!: number;

  @Prop({ type: Date, default: null })
  patchedAt?: Date | null;
}

export const SellerSchema = SchemaFactory.createForClass(Seller);
SellerSchema.index({ network: 1, ensSubname: 1 }, { unique: true });
SellerSchema.index({ network: 1, status: 1, createdAt: -1 });
SellerSchema.index({ network: 1, walletAddress: 1 });

export type SellerDocument = HydratedDocument<Seller>;
