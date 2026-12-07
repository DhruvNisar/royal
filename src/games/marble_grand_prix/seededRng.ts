/**
 * Deterministic seeded PRNG and local commitment utilities for Royal Marble Grand Prix.
 * Uses browser crypto.getRandomValues for seed creation and Mulberry32 for
 * bit-for-bit reproducible obstacle timing and starting-gate ordering.
 */

export function generateCryptoRaceSeed(): string {
  const bytes = new Uint32Array(4);
  crypto.getRandomValues(bytes);
  return Array.from(bytes)
    .map((n) => n.toString(16).padStart(8, '0'))
    .join('');
}

export function generateRaceId(): string {
  const bytes = new Uint32Array(2);
  crypto.getRandomValues(bytes);
  return `mgp_${Date.now().toString(36)}_${bytes[0].toString(36)}${bytes[1].toString(36).slice(0, 3)}`;
}

/** Deterministic 32-bit FNV-1a string hash for seeding PRNGs. */
export function hashStringToUint32(str: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

/**
 * Synchronous deterministic 64-character hex commitment digest (local, non-server).
 * Committed before betting locks so the raw seed can remain hidden until settlement.
 */
export function computeSeedCommitment(seed: string, trackId: string): string {
  const input = `royal_ace_mgp_v1:${trackId}:${seed}`;
  const parts: string[] = [];
  for (let round = 0; round < 8; round++) {
    let h = hashStringToUint32(`${round}:${input}:${round * 2654435761}`);
    h ^= h >>> 16;
    h = Math.imul(h, 0x7feb352d);
    h ^= h >>> 15;
    h = Math.imul(h, 0x846ca68b);
    h ^= h >>> 16;
    parts.push((h >>> 0).toString(16).padStart(8, '0'));
  }
  return parts.join('');
}

export interface SeededRng {
  next(): number; // [0, 1)
  range(min: number, max: number): number;
  int(minInclusive: number, maxExclusive: number): number;
  shuffle<T>(items: readonly T[]): T[];
}

/** Mulberry32 deterministic PRNG */
export function createSeededRng(seedString: string): SeededRng {
  let state = hashStringToUint32(seedString);

  const next = (): number => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };

  return {
    next,
    range(min: number, max: number): number {
      return min + next() * (max - min);
    },
    int(minInclusive: number, maxExclusive: number): number {
      return minInclusive + Math.floor(next() * (maxExclusive - minInclusive));
    },
    shuffle<T>(items: readonly T[]): T[] {
      const arr = [...items];
      for (let i = arr.length - 1; i > 0; i--) {
        const j = Math.floor(next() * (i + 1));
        const tmp = arr[i];
        arr[i] = arr[j];
        arr[j] = tmp;
      }
      return arr;
    },
  };
}
