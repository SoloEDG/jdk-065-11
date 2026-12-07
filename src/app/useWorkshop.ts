import { useMemo, useState } from 'react';
import type { Appearance, Cut, Kind, Point } from '../shared/document';
import { clamp, contains } from '../shared/geometry';
import { candidates, counts, initial } from '../features/growth';
import { refine, coarsen } from '../features/replacement';
import { exportPng, usePlayback } from '../features/exhibition';
import { useTolerance } from '../features/tolerance/model/useTolerance';

export function useWorkshop() {
  const [state, setState] = useState(() => initial()), [kind, setKind] = useState<Kind>('slender');
  const [appearance, setAppearance] = useState<Appearance>({ marks: false, outlines: true, palette: 'mineral' });
  const [cut, setCrop] = useState<Cut>({ x: 0, y: 0, width: 800, height: 800 }), [showCut, setShowCut] = useState(false), [scale, setScale] = useState(2), [pending, setPending] = useState(false);
  const playback = usePlayback(state.placed.length);
  // 画布当前可见的砖片（回放前缀），公差校核、画布缝位与导出共用这一组。
  const viewTiles = useMemo(
    () => state.placed.slice(0, playback.step),
    [state.placed, playback.step],
  );
  const tol = useTolerance(viewTiles);

  function add() {
    const next = candidates(state.stock, state.placed, kind)[0];
    if (!next) { setState(s => ({ ...s, message: '当前前沿没有这个砖型的匹配位置，请换另一种砖。' })); return; }
    setState(s => ({ ...s, placed: [...s.placed, next], selected: next.id, message: '共边方向匹配，已接入一块新砖。' }));
  }
  function fill() {
    setState(s => {
      let placed = [...s.placed];
      while (true) {
        const next = candidates(s.stock, placed, 'slender')[0] ?? candidates(s.stock, placed, 'broad')[0];
        if (!next) break;
        placed.push(next);
      }
      return { ...s, placed, message: '已沿合法共边补全当前层级图案；边缘面板正在做整环公差共同装入校核。' };
    });
  }
  function choose(p: Point) {
    // 用同一组可行装配位置做命中判定；无解时 displayTiles 即理想原作品。
    const tile = tol.displayTiles.filter(t => contains(t, p)).at(-1);
    if (tile) setState(s => ({ ...s, selected: tile.id }));
  }
  function selectTile(id: string) {
    setState(s => (s.placed.some(t => t.id === id) ? { ...s, selected: id } : s));
  }
  function setCut(next: Cut) {
    const x = Math.round(clamp(next.x, 0, 760)), y = Math.round(clamp(next.y, 0, 760));
    setCrop({ x, y, width: Math.round(clamp(next.width, 40, 800 - x)), height: Math.round(clamp(next.height, 40, 800 - y)) }); setShowCut(true);
  }
  async function download() {
    setPending(true);
    try {
      // 导出的实际装配位置与画布缝位来自同一个 tol.result（可行时为解算布局，无解时为原作品）。
      await exportPng(tol.displayTiles, appearance, cut, scale);
      setState(s => ({
        ...s,
        message: tol.result.status === 'feasible'
          ? '已按全局可行装配位置导出 PNG（与画布同一组结果）。'
          : '当前无解，导出保留理想原作品；请按边缘面板的冲突环提示调整后重试。',
      }));
    }
    catch (e) { setState(s => ({ ...s, message: e instanceof Error ? e.message : '导出失败' })); }
    finally { setPending(false); }
  }
  return {
    state, kind, setKind, appearance, setAppearance, cut, setCut, showCut, setShowCut, scale, setScale, pending, playback,
    viewTiles, tol,
    add, fill, choose, selectTile, download,
    available: counts(state.stock, state.placed), selected: state.placed.find(t => t.id === state.selected) ?? null,
    reset: () => setState(initial(state.generation)), generation: (n: number) => setState(initial(n)),
    refine: () => setState(s => refine(s)), coarsen: () => setState(s => coarsen(s)),
  };
}
