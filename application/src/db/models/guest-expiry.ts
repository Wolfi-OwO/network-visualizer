import { config } from '../../config/index.js';

/** When guest data written or used now is deleted. */
export function guestExpiry(): Date {
  return new Date(Date.now() + config.guestRetentionDays * 24 * 60 * 60 * 1000);
}

// Only guests' documents get a date; an account's data has none and the TTL index never touches it.
export const expiresAtField = {
  type: Date,
  default: function (this: { ownerId?: string }) {
    return this.ownerId?.startsWith('guest:') ? guestExpiry() : undefined;
  },
};
