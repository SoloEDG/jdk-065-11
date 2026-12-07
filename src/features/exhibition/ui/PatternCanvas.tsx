import { useEffect, useRef } from 'react';
import type { Appearance, Cut, Point, Tile } from '../../../shared/document';
import { draw, SIZE, PROJECT_SCALE } from '../lib/draw';
import { cssPxToUnitPx, pickNode, pickSeam } from '../../tolerance/lib/pick';
import type { DrawOverlay } from '../../tolerance/model/types';

export function PatternCanvas({
  tiles,
  appearance,
  selected,
  choose,
  cut,
  overlay,
  onPickSeam,
  onPickNode,
}: {
  tiles: Tile[];
  appearance: Appearance;
  selected: string | null;
  choose: (p: Point) => void;
  cut: Cut | null;
  overlay?: DrawOverlay | null;
  onPickSeam?: (key: string) => void;
  onPickNode?: (key: string) => void;
}) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const ctx = ref.current?.getContext('2d');
    if (ctx) draw(ctx, tiles, appearance, selected, cut, overlay ?? null);
  }, [tiles, appearance, selected, cut, overlay]);

  return (
    <canvas
      ref={ref}
      width={SIZE}
      height={SIZE}
      aria-label="准晶图案画布"
      style={{ cursor: overlay && overlay.mode !== 'tile' ? 'pointer' : 'crosshair' }}
      onPointerDown={e => {
        const box = e.currentTarget.getBoundingClientRect();
        const p: Point = {
          x: ((e.clientX - box.left) / box.width * SIZE - 400) / PROJECT_SCALE,
          y: ((e.clientY - box.top) / box.height * SIZE - 400) / PROJECT_SCALE,
        };
        if (!overlay || overlay.mode === 'tile') {
          choose(p);
          return;
        }
        const unitPx = cssPxToUnitPx(box.width, SIZE, PROJECT_SCALE);
        if (overlay.mode === 'anchor') {
          const key = pickNode(overlay.result, p, 11 / unitPx);
          if (key && onPickNode) onPickNode(key);
          else choose(p);
        } else if (overlay.mode === 'seam') {
          const key = pickSeam(overlay.result, p, 9 / unitPx);
          if (key && onPickSeam) onPickSeam(key);
          else choose(p);
        }
      }}
    />
  );
}
