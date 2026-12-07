import { useEffect, useMemo, useState } from 'react';
import type { Tile } from '../../../shared/document';
import { pointKey } from '../../../shared/geometry';
import { solveAssembly } from '../lib/solve';
import { DEFAULT_CONFIG } from '../model/defaults';
import type {
  AssemblyResult,
  LockMap,
  Measurement,
  MeasurementMap,
  PadMap,
  PickMode,
  ToleranceConfig,
} from '../model/types';

export const CENTER_KEY = pointKey({ x: 0, y: 0 });

type EngineSnapshot = {
  config: ToleranceConfig;
  pads: PadMap;
  locks: LockMap;
  measurements: MeasurementMap;
};

export function useTolerance(tiles: Tile[]) {
  const [config, setConfig] = useState<ToleranceConfig>(DEFAULT_CONFIG);
  const [pads, setPads] = useState<PadMap>({});
  // 默认锁住图案中心安装基准点；若当前可见砖片不含中心，求解器会自动忽略。
  const [locks, setLocks] = useState<LockMap>({ [CENTER_KEY]: true });
  const [measurements, setMeasurements] = useState<MeasurementMap>({});
  const [mode, setMode] = useState<PickMode>('tile');
  const [selectedSeam, setSelectedSeam] = useState<string | null>(null);
  const [focusRingId, setFocusRingId] = useState<string | null>(null);

  // 输入即时响应，求解快照轻微防抖，避免连续输入时重复全局求解。
  const [engine, setEngine] = useState<EngineSnapshot>({ config, pads, locks, measurements });
  useEffect(() => {
    const timer = window.setTimeout(() => {
      setEngine({ config, pads, locks, measurements });
    }, 110);
    return () => window.clearTimeout(timer);
  }, [config, pads, locks, measurements]);

  const result: AssemblyResult = useMemo(
    () => solveAssembly({ tiles, cfg: engine.config, pads: engine.pads, locks: engine.locks, measurements: engine.measurements }),
    [tiles, engine],
  );

  /** 画布与 PNG 导出共用的实际装配砖片：可行时使用同一组解算位置，无解时回退原作品。 */
  const displayTiles: Tile[] = useMemo(() => {
    if (result.status !== 'feasible' || !result.layout) return tiles;
    return tiles.map(t => {
      const pts = result.layout![t.id];
      return pts ? { ...t, points: pts } : t;
    });
  }, [tiles, result]);

  const overlay = useMemo(
    () => ({ result, mode, selectedSeam, focusRingId }),
    [result, mode, selectedSeam, focusRingId],
  );

  const updateBatch = (kind: keyof ToleranceConfig['batches'], dim: 'lenPct' | 'angDeg' | 'toolPct', value: number) => {
    if (!Number.isFinite(value)) return;
    setConfig(c => ({ ...c, batches: { ...c.batches, [kind]: { ...c.batches[kind], [dim]: value } } }));
  };
  const patchConfig = (patch: Partial<ToleranceConfig>) => setConfig(c => ({ ...c, ...patch }));

  const assignPad = (seamKey: string, capacityMm?: number) => {
    setPads(p => {
      if (p[seamKey]) return p;
      if (Object.keys(p).length >= config.maxPads) return p;
      return { ...p, [seamKey]: { capacityMm: capacityMm ?? config.padMm } };
    });
  };
  const setPadCapacity = (seamKey: string, capacityMm: number) => {
    if (!Number.isFinite(capacityMm) || capacityMm <= 0) return;
    setPads(p => (p[seamKey] ? { ...p, [seamKey]: { capacityMm } } : p));
  };
  const removePad = (seamKey: string) => {
    setPads(p => {
      const next = { ...p };
      delete next[seamKey];
      return next;
    });
    setSelectedSeam(s => (s === seamKey ? null : s));
  };

  const toggleLock = (key: string) => {
    setLocks(l => {
      const next = { ...l };
      if (next[key]) delete next[key];
      else next[key] = true;
      return next;
    });
  };
  const lockCenter = () => setLocks(l => ({ ...l, [CENTER_KEY]: true }));
  const clearLocks = () => setLocks({});

  const recordMeasurement = (tileId: string, m: Measurement) => {
    setMeasurements(prev => ({ ...prev, [tileId]: m }));
  };
  const clearMeasurement = (tileId: string) => {
    setMeasurements(prev => {
      const next = { ...prev };
      delete next[tileId];
      return next;
    });
  };

  return {
    config, updateBatch, patchConfig,
    pads, assignPad, setPadCapacity, removePad,
    locks, toggleLock, lockCenter, clearLocks,
    measurements, recordMeasurement, clearMeasurement,
    mode, setMode,
    selectedSeam, setSelectedSeam,
    focusRingId, setFocusRingId,
    result, displayTiles, overlay,
  };
}

export type ToleranceController = ReturnType<typeof useTolerance>;
