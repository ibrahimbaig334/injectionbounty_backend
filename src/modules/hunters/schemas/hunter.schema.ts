import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, Types } from 'mongoose';
import { baseSchemaOptions } from '../../../common/schemas/schema-options';
import { Currency, Network } from '../../../common/constants/app.constants';

@Schema(baseSchemaOptions)
export class Hunter {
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

  @Prop({ enum: Currency, default: Currency.HBAR })
  preferredPayoutToken!: Currency;

  @Prop({ default: false })
  isHuman!: boolean;
}

export const HunterSchema = SchemaFactory.createForClass(Hunter);
HunterSchema.index({ network: 1, ensSubname: 1 }, { unique: true });
HunterSchema.index({ network: 1, walletAddress: 1 });
HunterSchema.index({ network: 1, createdAt: -1 });

export type HunterDocument = HydratedDocument<Hunter>;
