import { BadRequestError } from './errors.js';

// Not a complete list and it cannot be: it stops the obvious ones, the admin removes the rest.
const BLOCKED = [
  'fuck', 'shit', 'cunt', 'bitch', 'nigger', 'nigga', 'faggot', 'retard', 'whore', 'slut', 'rape', 'nazi', 'hitler',
  'penis', 'vagina', 'porn', 'hurensohn', 'fotze', 'wichser', 'arschloch', 'schlampe',
];
const RESERVED = ['admin', 'netviz', 'moderator', 'system'];
const LOOKALIKE: Record<string, string> = { '0': 'o', '1': 'i', '3': 'e', '4': 'a', '5': 's', '7': 't' };

export function readDisplayName(value: unknown): string {
  const name = typeof value === 'string' ? value.normalize('NFC').trim().replace(/ +/g, ' ') : '';
  // No dots, slashes or @: a name must not work as an address or a link.
  if (!/^[\p{L}\p{N} _-]{2,20}$/u.test(name)) {
    throw new BadRequestError('Use 2 to 20 letters, numbers, spaces, "-" or "_"');
  }
  const folded = name.toLowerCase().replace(/[013457]/g, (c) => LOOKALIKE[c]).replace(/[ _-]/g, '');
  if (RESERVED.includes(folded) || BLOCKED.some((word) => folded.includes(word))) {
    throw new BadRequestError('Please choose another name');
  }
  return name;
}
