import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, SchemaTypes, Types } from 'mongoose';
import { baseSchemaOptions } from '../../../../common/schemas/schema-options';
import {
  EnsOwnerType,
  IntegrationMode,
  Network,
} from '../../../../common/constants/app.constants';

@Schema({ _id: false })
export class EnsHistoryEntry {
  @Prop({ required: true })
  event!: string;

  @Prop({ type: Object, default: {} })
  records!: Record<string, string>;

  @Prop({ type: Date, default: Date.now })
  at!: Date;
}
export const EnsHistoryEntrySchema =
  SchemaFactory.createForClass(EnsHistoryEntry);

@Schema(baseSchemaOptions)
export class EnsRecord {
  declare _id: Types.ObjectId;
  declare id: string;

  @Prop({ enum: Network, required: true })
  network!: Network;

  @Prop({ required: true })
  name!: string;

  @Prop({ required: true })
  label!: string;

  @Prop({ enum: EnsOwnerType, required: true })
  ownerType!: EnsOwnerType;

  @Prop({ type: SchemaTypes.ObjectId, required: true })
  ownerId!: Types.ObjectId;

  @Prop({ required: true })
  address!: string;

  @Prop({ type: Object, default: {} })
  records!: Record<string, string>;

  @Prop({ type: [EnsHistoryEntrySchema], default: [] })
  history!: EnsHistoryEntry[];

  @Prop({ enum: IntegrationMode, default: IntegrationMode.UNCONFIGURED })
  mode!: IntegrationMode;
}

export const EnsRecordSchema = SchemaFactory.createForClass(EnsRecord);
EnsRecordSchema.index({ network: 1, name: 1 }, { unique: true });
EnsRecordSchema.index({ network: 1, ownerType: 1, ownerId: 1 });

export type EnsRecordDocument = HydratedDocument<EnsRecord>;
