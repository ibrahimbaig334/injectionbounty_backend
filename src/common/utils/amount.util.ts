import { HBAR_DECIMALS } from '../constants/app.constants';

export function roundAmount(value: number): number {
  const factor = 10 ** HBAR_DECIMALS;
  return Math.round((value + Number.EPSILON) * factor) / factor;
}

export function toAmount(value: unknown): number | null {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (typeof value === 'string' && value.trim() !== '') {
    const parsed = Number.parseFloat(value.replace(/,/g, ''));
    return Number.isFinite(parsed) ? parsed : null;
  }
  return null;
}
