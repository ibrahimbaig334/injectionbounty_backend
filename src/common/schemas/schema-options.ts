import { SchemaOptions, Types } from 'mongoose';

function transformDocument(
  _doc: unknown,
  ret: Record<string, unknown>,
): Record<string, unknown> {
  if (ret._id !== undefined && ret._id !== null) {
    ret.id = (ret._id as Types.ObjectId).toString();
    delete ret._id;
  }
  delete ret.__v;
  return ret;
}

export const baseSchemaOptions: SchemaOptions = {
  timestamps: true,
  versionKey: false,
  toJSON: { virtuals: true, transform: transformDocument },
  toObject: { virtuals: true, transform: transformDocument },
};
