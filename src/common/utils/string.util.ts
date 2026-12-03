import { randomInt } from 'node:crypto';

export function slugify(value: string): string {
  return value
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48);
}

export function generateSimulatedWallet(): string {
  return `0.0.${9_000_000 + randomInt(0, 999_999)}`;
}
