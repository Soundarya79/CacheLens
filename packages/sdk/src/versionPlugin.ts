import type { Schema } from 'mongoose';

export function versionPlugin(schema: Schema): void {
  schema.add({
    _cv: {
      type: Number,
      required: true,
      default: 1,
      min: 1
    }
  });
}