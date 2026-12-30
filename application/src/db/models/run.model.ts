import { Schema, model } from 'mongoose';
import { expiresAtField } from './guest-expiry.js';

/**
 * One person's clock on one repair ticket. There is exactly one per owner and ticket, so the time runs from the first
 * time they saw the broken network: opening it again cannot buy a fresh start.
 */
const runSchema = new Schema({
  id: { type: String, required: true, unique: true },
  ownerId: { type: String, required: true },
  key: { type: String, required: true },
  startedAt: { type: Number, required: true },
  /** Set once, on the first solve. */
  ms: Number,
  /** Only entries with a name are shown, so appearing on the board is a choice. */
  name: String,
  /** Taken off the board by an admin; a new name must not bring it back. */
  hidden: Boolean,
  expiresAt: expiresAtField,
});

runSchema.index({ ownerId: 1, key: 1 }, { unique: true });
runSchema.index({ key: 1, ms: 1 });
runSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

export const RunModel = model('Run', runSchema);
