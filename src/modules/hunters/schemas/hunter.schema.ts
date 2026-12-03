import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, Types } from 'mongoose';
import {
  HunterBalances,
  HunterBalancesSchema,
} from '../../../common/schemas/domain.schemas';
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

  @Prop({ enum: Currency, default: Currency.HBAR })
  preferredPayoutToken!: Currency;

  @Prop({
    type: HunterBalancesSchema,
    default: () => ({ HBAR: 0, USDC: 0, WHBAR: 0 }),
  })
  balances!: HunterBalances;

  @Prop({ default: false })
  isHuman!: boolean;

  @Prop({ type: String })
  seedKey?: string | null;
}

export const HunterSchema = SchemaFactory.createForClass(Hunter);
HunterSchema.index({ network: 1, ensSubname: 1 }, { unique: true });
HunterSchema.index(
  { network: 1, seedKey: 1 },
  { unique: true, partialFilterExpression: { seedKey: { $type: 'string' } } },
);
HunterSchema.index({ network: 1, createdAt: -1 });

export type HunterDocument = HydratedDocument<Hunter>;
