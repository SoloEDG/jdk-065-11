import type { Kind } from '../../../shared/document';
import type { ToleranceConfig } from './types';

export const DEFAULT_CONFIG: ToleranceConfig = {
  batches: {
    slender: { lenPct: 1.0, angDeg: 0.8, toolPct: 0.4 },
    broad: { lenPct: 1.0, angDeg: 0.8, toolPct: 0.4 },
  },
  fitMm: 0.3,
  padMm: 2.0,
  maxPads: 6,
  unitMm: 100,
  iterations: 64,
};

export const BATCH_LABEL: Record<Kind, string> = {
  slender: '锐角批 · 36/72/72',
  broad: '钝角批 · 108/36/36',
};

/** 稳定的字符串哈希 -> [0,1)，保证同一砖号每次推演得到同一组区间内偏差。 */
export function hash01(text: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  h ^= h >>> 15;
  h = Math.imul(h, 0x2c1b3c6d);
  h ^= h >>> 12;
  h = Math.imul(h, 0x297a2d39);
  h ^= h >>> 15;
  return (h >>> 0) / 4294967296;
}

/** 把 hash 映射到对称区间 [-half, +half]。 */
export function stableOffset(text: string, half: number): number {
  return (hash01(text) * 2 - 1) * half;
}

export function mmToUnits(mm: number, unitMm: number): number {
  return mm / unitMm;
}

export function unitsToMm(u: number, unitMm: number): number {
  return u * unitMm;
}

export function formatMm(mm: number, digits = 2): string {
  const v = Math.abs(mm) < 0.005 ? 0 : mm;
  return `${v >= 0 ? '+' : ''}${v.toFixed(digits)}`;
}

export function shortTileId(id: string): string {
  return id.length > 14 ? `…${id.slice(-12)}` : id;
}
