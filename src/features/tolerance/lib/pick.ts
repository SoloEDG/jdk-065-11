import type { Point } from '../../../shared/document';
import type { AssemblyResult } from '../model/types';

/** 叠层标记使用的节点坐标：可行时用同一组解算位置，无解时回到理想基准。 */
export function overlayPos(result: AssemblyResult, key: string): Point {
  if (result.status === 'feasible') return result.positions[key] ?? result.idealPositions[key] ?? { x: 0, y: 0 };
  return result.idealPositions[key] ?? { x: 0, y: 0 };
}

export function distToSegment(p: Point, a: Point, b: Point): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const len2 = dx * dx + dy * dy;
  if (len2 < 1e-18) return Math.hypot(p.x - a.x, p.y - a.y);
  let t = ((p.x - a.x) * dx + (p.y - a.y) * dy) / len2;
  t = Math.max(0, Math.min(1, t));
  return Math.hypot(p.x - (a.x + t * dx), p.y - (a.y + t * dy));
}

export function pickNode(result: AssemblyResult, p: Point, thresholdUnits: number): string | null {
  let best: string | null = null;
  let bestD = thresholdUnits;
  for (const n of result.nodes) {
    const q = overlayPos(result, n.key);
    const d = Math.hypot(p.x - q.x, p.y - q.y);
    if (d < bestD) {
      bestD = d;
      best = n.key;
    }
  }
  return best;
}

export function pickSeam(result: AssemblyResult, p: Point, thresholdUnits: number): string | null {
  let best: string | null = null;
  let bestD = thresholdUnits;
  for (const s of result.seams) {
    const a = overlayPos(result, s.a);
    const b = overlayPos(result, s.b);
    const d = distToSegment(p, a, b);
    if (d < bestD) {
      bestD = d;
      best = s.key;
    }
  }
  return best;
}

/** 画布 CSS 像素 -> 图案单位的换算（与 draw.project 的 345 缩放一致）。 */
export function cssPxToUnitPx(rectWidthCss: number, canvasSize: number, projectScale: number): number {
  return (projectScale * rectWidthCss) / canvasSize;
}
