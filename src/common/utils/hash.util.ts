import { createHash } from 'node:crypto';

function sortValue(
  value: unknown,
  seen: WeakSet<object> = new WeakSet(),
): unknown {
  if (Array.isArray(value)) {
    return value.map((item) => sortValue(item, seen));
  }
  if (value && typeof value === 'object') {
    if (seen.has(value)) return '[Circular]';
    seen.add(value);
    const result = Object.keys(value as Record<string, unknown>)
      .sort()
      .reduce<Record<string, unknown>>((sorted, key) => {
        sorted[key] = sortValue((value as Record<string, unknown>)[key], seen);
        return sorted;
      }, {});
    seen.delete(value);
    return result;
  }
  return value;
}

function toPlain(value: unknown): unknown {
  try {
    // Mongoose subdocuments keep parent references; toJSON drops them before hashing.
    return JSON.parse(JSON.stringify(value)) as unknown;
  } catch {
    return value;
  }
}

export function stableStringify(value: unknown): string {
  return JSON.stringify(sortValue(toPlain(value)));
}

export function sha256(value: unknown): string {
  return createHash('sha256').update(stableStringify(value)).digest('hex');
}

export function shortHash(value: string, length = 10): string {
  return value.slice(0, length);
}
