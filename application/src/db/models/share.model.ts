import { Schema, model } from 'mongoose';

/** A network somebody published under a short link. A snapshot: later edits to the original do not change it. */
const shareSchema = new Schema(
  {
    id: { type: String, required: true, unique: true },
    ownerId: { type: String, required: true, index: true },
    name: { type: String, required: true },
    difficulty: { type: String, enum: ['standard', 'realistic'], default: 'standard' },
    nodes: { type: [Schema.Types.Mixed], default: [] },
    edges: { type: [Schema.Types.Mixed], default: [] },
    createdAt: { type: Number, required: true },
    // Every link expires, an account's too: nobody remembers a public copy they made last year.
    expiresAt: { type: Date, required: true },
  },
  { minimize: false },
);

shareSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

export const ShareModel = model('Share', shareSchema);
