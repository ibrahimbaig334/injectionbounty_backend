import { randomBytes } from 'node:crypto';

export function slugify(value: string): string {
  return value
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48);
}

export function generateApiKey(prefix: 'ib_seller' | 'ib_hunter'): string {
  return `${prefix}_${randomBytes(24).toString('hex')}`;
}
