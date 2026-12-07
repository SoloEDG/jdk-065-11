import type { Point, Tile } from '../../../shared/document';
import { buildGraph, type AssemblyGraph, type TileShape } from './graph';
import type {
  AssemblyResult,
  BatchAllocation,
  LockMap,
  MeasurementMap,
  PadMap,
  RingDiagnostic,
  SeamDiagnostic,
  ToleranceConfig,
  MeasureQueueItem,
} from '../model/types';

const DEG = Math.PI / 180;
const RING_CONFLICT_DEG = 0.25;
const RING_TIGHT_RATIO = 0.35;
const FIT_TOL_UNITS = 0.0025;

/** 砖形状态：lam 为总尺度的独立相对误差（分数），d 为三个角的扰动（度，和为 0）。 */
export type ShapeState = { lam: number; d: [number, number, number] };

/** 归一化变量 x=[尺度/Lh, d0/Ah, d1/Ah]，每个分量约在 [-1,1]。 */
type NState = { x: [number, number, number] };

type SolveInput = {
  tiles: Tile[];
  cfg: ToleranceConfig;
  pads: PadMap;
  locks: LockMap;
  measurements: MeasurementMap;
};

function solve3(A: number[][], b: number[]): [number, number, number] | null {
  const m = A.map((row, i) => [...row, b[i]]);
  for (let col = 0; col < 3; col++) {
    let piv = col;
    for (let r = col + 1; r < 3; r++) if (Math.abs(m[r][col]) > Math.abs(m[piv][col])) piv = r;
    if (Math.abs(m[piv][col]) < 1e-14) return null;
    [m[col], m[piv]] = [m[piv], m[col]];
    for (let r = 0; r < 3; r++) {
      if (r === col) continue;
      const f = m[r][col] / m[col][col];
      for (let c = col; c < 4; c++) m[r][c] -= f * m[col][c];
    }
  }
  return [m[0][3] / m[0][0], m[1][3] / m[1][1], m[2][3] / m[2][2]];
}

export function edgeLength(ts: TileShape, st: ShapeState, tau: number, edge: number): number {
  const o = (edge + 2) % 3;
  const alpha = ts.nomAng[o] * DEG;
  const dp = st.d[o] * DEG;
  return (
    ts.nomLen[edge] *
    (1 + tau) *
    (1 + st.lam) *
    Math.sin(alpha + dp) / Math.sin(alpha)
  );
}

function toShape(n: NState, lenHalfFrac: number, angHalfDeg: number): ShapeState {
  const xl = Math.max(-1, Math.min(1, n.x[0]));
  let x0 = Math.max(-1, Math.min(1, n.x[1]));
  let x1 = Math.max(-1, Math.min(1, n.x[2]));
  // 角三元组约束 |x0|,|x1|,|x0+x1| <= 1（d2 = -Ah(x0+x1)）。
  const m = Math.max(Math.abs(x0), Math.abs(x1), Math.abs(x0 + x1));
  if (m > 1) {
    const k = 1 / m;
    x0 *= k;
    x1 *= k;
  }
  const d0 = x0 * angHalfDeg;
  const d1 = x1 * angHalfDeg;
  return { lam: xl * lenHalfFrac, d: [d0, d1, -d0 - d1] };
}

function fromShape(st: ShapeState, lenHalfFrac: number, angHalfDeg: number): NState {
  return { x: [st.lam / lenHalfFrac, st.d[0] / angHalfDeg, st.d[1] / angHalfDeg] };
}

/**
 * 单砖形状拟合：在归一化变量上做阻尼高斯-牛顿，使三条边的模型长度逼近
 * 当前节点距离；实测边作为强等式约束。变量被投影回公差盒。
 */
function fitTile(
  ts: TileShape,
  st0: ShapeState,
  tau: number,
  target: [number, number, number],
  meas: { edge: number; mm: number; unitMm: number } | null,
  angHalf: number,
  lenHalfPct: number,
  gnIters: number,
): ShapeState {
  const Lh = lenHalfPct / 100;
  const Ah = angHalf;
  let n = fromShape(st0, Lh, Ah);
  const M = meas ? meas.mm / meas.unitMm : 0;

  for (let it = 0; it < gnIters; it++) {
    const st = toShape(n, Lh, Ah);
    const rows: { j: [number, number, number]; r: number; w: number }[] = [];
    const addEdge = (edge: number, targetLen: number, weight: number) => {
      const L = edgeLength(ts, st, tau, edge);
      const o = (edge + 2) % 3;
      const K = ts.nomLen[edge] * (1 + tau) * (1 + st.lam);
      const alpha = ts.nomAng[o] * DEG;
      const jLam = (L / (1 + st.lam)) * Lh; // 对归一化尺度变量
      const jDO = ((K * Math.cos(alpha + st.d[o] * DEG) * DEG) / Math.sin(alpha)) * Ah; // 对归一化角变量
      const j: [number, number, number] = [jLam, 0, 0];
      if (o === 0) j[1] = jDO;
      else if (o === 1) j[2] = jDO;
      else { j[1] = -jDO; j[2] = -jDO; }
      rows.push({ j, r: L - targetLen, w: weight });
    };
    for (let i = 0; i < 3; i++) addEdge(i, target[i], 1);
    if (meas) addEdge(meas.edge, M, 12);

    const H = [[0, 0, 0], [0, 0, 0], [0, 0, 0]];
    const rhs = [0, 0, 0];
    for (const row of rows) {
      for (let a = 0; a < 3; a++) {
        rhs[a] += row.w * row.j[a] * row.r;
        for (let b = 0; b < 3; b++) H[a][b] += row.w * row.j[a] * row.j[b];
      }
    }
    for (let i = 0; i < 3; i++) H[i][i] += 1e-8 * (H[i][i] + 1);
    const step = solve3(H, rhs);
    if (!step) break;
    n = { x: [n.x[0] - step[0], n.x[1] - step[1], n.x[2] - step[2]] };
    const clamped = toShape(n, Lh, Ah);
    n = fromShape(clamped, Lh, Ah);
  }
  return toShape(n, Lh, Ah);
}

/** 标量更新整批共享刀具偏差（其余砖形已拟合），带盒约束。 */
function fitTau(
  graph: AssemblyGraph,
  kind: Tile['kind'],
  tau: number,
  shapes: Map<string, ShapeState>,
  pos: Map<string, Point>,
  cfg: ToleranceConfig,
  iters: number,
): number {
  let t = tau;
  const half = cfg.batches[kind].toolPct / 100;
  for (let it = 0; it < iters; it++) {
    let H = 1e-9;
    let rhs = 0;
    for (const ts of graph.tileShapes.values()) {
      if (ts.tile.kind !== kind) continue;
      const st = shapes.get(ts.tile.id)!;
      for (let i = 0; i < 3; i++) {
        const L = edgeLength(ts, st, t, i);
        const pa = pos.get(ts.nodeKeys[i])!;
        const pb = pos.get(ts.nodeKeys[(i + 1) % 3])!;
        const target = Math.hypot(pa.x - pb.x, pa.y - pb.y);
        const j = L / (1 + t);
        const r = L - target;
        H += j * j;
        rhs += j * r;
      }
    }
    const step = rhs / H;
    t = Math.max(-half, Math.min(half, t - step));
    if (Math.abs(step) < 1e-10) break;
  }
  return t;
}

/** 弹簧式节点松弛：按砖边目标长度移动节点满足距离约束，锁定点固定在基准。 */
function relaxPositions(
  graph: AssemblyGraph,
  pos: Map<string, Point>,
  shapes: Map<string, ShapeState>,
  tau: Record<Tile['kind'], number>,
  locked: Set<string>,
  sweeps: number,
  beta: number,
): number {
  const byNode = new Map<string, { o: string; rest: number }[]>();
  const push = (n: string, o: string, rest: number) => {
    let arr = byNode.get(n);
    if (!arr) { arr = []; byNode.set(n, arr); }
    arr.push({ o, rest });
  };
  for (const ts of graph.tileShapes.values()) {
    const st = shapes.get(ts.tile.id)!;
    for (let i = 0; i < 3; i++) {
      const u = ts.nodeKeys[i];
      const v = ts.nodeKeys[(i + 1) % 3];
      const rest = edgeLength(ts, st, tau[ts.tile.kind], i);
      push(u, v, rest);
      push(v, u, rest);
    }
  }
  let lastMove = 0;
  for (let s = 0; s < sweeps; s++) {
    lastMove = 0;
    for (const node of graph.nodeList) {
      const p = pos.get(node.key)!;
      if (locked.has(node.key)) {
        p.x = node.ideal.x;
        p.y = node.ideal.y;
        continue;
      }
      let fx = 0;
      let fy = 0;
      let w = 0;
      for (const c of byNode.get(node.key) ?? []) {
        const q = pos.get(c.o)!;
        const dx = q.x - p.x;
        const dy = q.y - p.y;
        const dist = Math.hypot(dx, dy);
        if (dist < 1e-12) continue;
        const r = dist - c.rest;
        fx += (dx / dist) * r;
        fy += (dy / dist) * r;
        w++;
      }
      if (w > 0) {
        const mx = (beta * fx) / w;
        const my = (beta * fy) / w;
        p.x += mx;
        p.y += my;
        lastMove = Math.max(lastMove, Math.hypot(mx, my));
      }
    }
  }
  return lastMove;
}

export function solveAssembly(input: SolveInput): AssemblyResult {
  const { tiles, cfg, pads, locks, measurements } = input;
  const graph = buildGraph(tiles);
  const empty = graph.nodeList.length === 0;
  const unitMm = cfg.unitMm;
  const locked = new Set(Object.keys(locks).filter(k => graph.nodes.has(k)));

  const tau: Record<Tile['kind'], number> = { slender: 0, broad: 0 };
  const shapes = new Map<string, ShapeState>();
  for (const ts of graph.tileShapes.values()) {
    shapes.set(ts.tile.id, { lam: 0, d: [0, 0, 0] });
  }
  const pos = new Map<string, Point>();
  for (const n of graph.nodeList) pos.set(n.key, { ...n.ideal });

  const measOf = (tileId: string) => {
    const m = measurements[tileId];
    if (!m) return null;
    return { edge: Math.max(0, Math.min(2, Math.round(m.edge))), mm: m.mm, unitMm };
  };

  // 交替求解：砖形精确拟合当前节点距离（公差盒投影）-> 节点弹簧松弛贴合砖边。
  const rounds = Math.max(10, cfg.iterations);
  let lastMove = Infinity;
  for (let round = 0; round < rounds; round++) {
    for (const ts of graph.tileShapes.values()) {
      const st = shapes.get(ts.tile.id)!;
      const pk = ts.nodeKeys.map(k => pos.get(k)!);
      const target: [number, number, number] = [
        Math.hypot(pk[0].x - pk[1].x, pk[0].y - pk[1].y),
        Math.hypot(pk[1].x - pk[2].x, pk[1].y - pk[2].y),
        Math.hypot(pk[2].x - pk[0].x, pk[2].y - pk[0].y),
      ];
      const b = cfg.batches[ts.tile.kind];
      shapes.set(
        ts.tile.id,
        fitTile(ts, st, tau[ts.tile.kind], target, measOf(ts.tile.id), b.angDeg, b.lenPct, 4),
      );
    }
    tau.slender = fitTau(graph, 'slender', tau.slender, shapes, pos, cfg, 2);
    tau.broad = fitTau(graph, 'broad', tau.broad, shapes, pos, cfg, 2);
    lastMove = relaxPositions(graph, pos, shapes, tau, locked, round < rounds * 0.5 ? 12 : 26, 0.9);
    if (lastMove < 1e-9 && round > 6) break;
  }
  relaxPositions(graph, pos, shapes, tau, locked, 200, 0.85);

  // 砖边模型长度与最终节点距离的拟合残差。
  let fitMax = 0;
  for (const ts of graph.tileShapes.values()) {
    const st = shapes.get(ts.tile.id)!;
    const pk = ts.nodeKeys.map(k => pos.get(k)!);
    for (let i = 0; i < 3; i++) {
      const D = Math.hypot(
        pk[i].x - pk[(i + 1) % 3].x,
        pk[i].y - pk[(i + 1) % 3].y,
      );
      fitMax = Math.max(fitMax, Math.abs(edgeLength(ts, st, tau[ts.tile.kind], i) - D));
    }
  }

  // ---------- 缝诊断 ----------
  const seamDiagnostics: SeamDiagnostic[] = graph.seams.map(seam => {
    const pad = pads[seam.key];
    const capacityMm = pad ? pad.capacityMm : cfg.fitMm;
    const capacityUnits = capacityMm / unitMm;
    const lengths = seam.refs.map(r =>
      edgeLength(graph.tileShapes.get(r.tileId)!, shapes.get(r.tileId)!, tau[r.kind], r.edge),
    );
    const needUnits = lengths.length === 2 ? Math.abs(lengths[0] - lengths[1]) : 0;
    const compensationMm = lengths.length === 2 ? (lengths[0] - lengths[1]) * unitMm : 0;
    let state: SeamDiagnostic['state'];
    if (seam.refs.length === 1) state = 'boundary';
    else if (pad) state = needUnits > capacityUnits + 1e-5 ? 'conflict' : 'pad';
    else state = needUnits > capacityUnits + 1e-5 ? 'conflict' : 'rigid';
    return {
      key: seam.key, a: seam.a, b: seam.b,
      len0: seam.len0, lengthMm: seam.len0 * unitMm,
      refCount: seam.refs.length,
      tileIds: seam.refs.map(r => r.tileId),
      padded: !!pad,
      capacityUnits, capacityMm,
      needUnits, needMm: needUnits * unitMm,
      compensationMm,
      state,
    };
  });
  const seamByKeyDiag = new Map(seamDiagnostics.map(s => [s.key, s]));

  // ---------- 环闭合诊断（全局角度闭合，而非逐边最坏值） ----------
  const ringDiagnostics: RingDiagnostic[] = graph.rings.map((ring, idx) => {
    const center = pos.get(ring.key)!;
    let gap = 0;
    let budget = 0;
    for (const cr of graph.nodes.get(ring.key)!.corners) {
      const ts = graph.tileShapes.get(cr.tileId)!;
      const c = cr.corner;
      const p1 = pos.get(ts.nodeKeys[(c + 1) % 3])!;
      const p2 = pos.get(ts.nodeKeys[(c + 2) % 3])!;
      const v1 = { x: p1.x - center.x, y: p1.y - center.y };
      const v2 = { x: p2.x - center.x, y: p2.y - center.y };
      const d = Math.hypot(v1.x, v1.y) * Math.hypot(v2.x, v2.y);
      const ang = d > 1e-12
        ? Math.acos(Math.max(-1, Math.min(1, (v1.x * v2.x + v1.y * v2.y) / d))) / DEG
        : ts.nomAng[c];
      gap += ang;
      budget += cfg.batches[ts.tile.kind].angDeg;
    }
    gap -= 360;
    const seamConflict = ring.seamKeys.some(k => seamByKeyDiag.get(k)?.state === 'conflict');
    const ratio = budget > 0 ? Math.abs(gap) / budget : 0;
    let state: RingDiagnostic['state'] = 'ok';
    if (Math.abs(gap) > RING_CONFLICT_DEG || seamConflict) state = 'conflict';
    else if (
      ratio > RING_TIGHT_RATIO ||
      ring.seamKeys.some(k => {
        const s = seamByKeyDiag.get(k);
        return s?.padded && s.capacityUnits > 0 && s.needUnits / s.capacityUnits > 0.8;
      })
    ) state = 'tight';
    return {
      id: ring.id, key: ring.key, node: { ...ring.node }, size: ring.size,
      gapDeg: gap, budgetDeg: budget, ratio, state,
      seamKeys: ring.seamKeys, tileIds: ring.tileIds,
      label: `闭合环 ${idx + 1} · ${ring.size} 砖`,
    };
  });

  // ---------- 实测边超出批次公差包络 ----------
  const measurementProblems: string[] = [];
  const measuredConflictTiles = new Set<string>();
  for (const [tileId, m] of Object.entries(measurements)) {
    const ts = graph.tileShapes.get(tileId);
    if (!ts) continue;
    const edge = Math.max(0, Math.min(2, Math.round(m.edge)));
    const L0 = ts.nomLen[edge];
    const o = (edge + 2) % 3;
    const b = cfg.batches[ts.tile.kind];
    const angleGain = Math.abs(1 / Math.tan(ts.nomAng[o] * DEG)) * b.angDeg * DEG;
    const envelope = b.toolPct / 100 + b.lenPct / 100 + angleGain;
    const rel = m.mm / unitMm / L0 - 1;
    if (Math.abs(rel) > envelope + 1e-4) {
      measurementProblems.push(
        `砖 ${tileId} 第 ${edge + 1} 条实测边 ${m.mm.toFixed(2)}mm 偏离名义 ${(rel * 100).toFixed(2)}%，超出该批公差包络 ±${(envelope * 100).toFixed(2)}%`,
      );
      measuredConflictTiles.add(tileId);
    }
  }
  if (measuredConflictTiles.size) {
    for (const r of ringDiagnostics) {
      const bad = r.tileIds.filter(id => measuredConflictTiles.has(id));
      if (bad.length && r.state !== 'conflict') {
        r.state = 'conflict';
        r.reason = `环内含超差实测砖 ${bad.slice(0, 2).join('、')}，实测边无法被本环公差与垫条预算吸收`;
      } else if (bad.length && !r.reason) {
        r.reason = `环内含超差实测砖 ${bad.slice(0, 2).join('、')}`;
      }
    }
  }

  const conflictRings = ringDiagnostics
    .filter(r => r.state === 'conflict')
    .sort((a, b) => Math.abs(b.gapDeg) - Math.abs(a.gapDeg));
  const tightRings = ringDiagnostics
    .filter(r => r.state === 'tight')
    .sort((a, b) => b.ratio - a.ratio);
  const seamConflicts = seamDiagnostics.filter(s => s.state === 'conflict');
  const maxSeamExcessMm = seamConflicts.reduce((mx, s) => Math.max(mx, (s.needUnits - s.capacityUnits) * unitMm), 0);
  const maxRingGapDeg = ringDiagnostics.reduce((mx, r) => Math.max(mx, Math.abs(r.gapDeg)), 0);

  const hardConflict =
    conflictRings.length > 0 ||
    seamConflicts.length > 0 ||
    measurementProblems.length > 0 ||
    fitMax > FIT_TOL_UNITS;

  const status: AssemblyResult['status'] = hardConflict ? 'conflict' : 'feasible';

  let layout: AssemblyResult['layout'] = null;
  if (status === 'feasible') {
    layout = {};
    for (const ts of graph.tileShapes.values()) {
      layout[ts.tile.id] = ts.nodeKeys.map(k => ({ ...pos.get(k)! })) as [Point, Point, Point];
    }
  }

  // ---------- 各批共同装入解算范围 ----------
  const allocations: BatchAllocation[] = (['slender', 'broad'] as Tile['kind'][]).map(kind => {
    const b = cfg.batches[kind];
    const list = [...graph.tileShapes.values()].filter(ts => ts.tile.kind === kind);
    const lams = list.map(ts => shapes.get(ts.tile.id)!.lam * 100);
    const angs = list.flatMap(ts => shapes.get(ts.tile.id)!.d);
    const measuredCount = list.filter(ts => measurements[ts.tile.id]).length;
    return {
      kind,
      label: kind === 'slender' ? '锐角黄金砖批' : '钝角黄金砖批',
      input: b,
      tauPct: tau[kind] * 100,
      lamMinPct: lams.length ? Math.min(...lams) : 0,
      lamMaxPct: lams.length ? Math.max(...lams) : 0,
      lamAbsMaxPct: lams.length ? Math.max(...lams.map(Math.abs)) : 0,
      angMinDeg: angs.length ? Math.min(...angs) : 0,
      angMaxDeg: angs.length ? Math.max(...angs) : 0,
      angAbsMaxDeg: angs.length ? Math.max(...angs.map(Math.abs)) : 0,
      tileCount: list.length,
      measuredCount,
    };
  });

  // ---------- 仍需实测的砖：冲突/紧环优先，其次大环与小边敏感砖 ----------
  const ringByTile = new Map<string, RingDiagnostic[]>();
  for (const r of ringDiagnostics) {
    for (const id of r.tileIds) {
      const arr = ringByTile.get(id) ?? [];
      arr.push(r);
      ringByTile.set(id, arr);
    }
  }
  const queue: MeasureQueueItem[] = [...graph.tileShapes.values()]
    .map(ts => {
      const rs = ringByTile.get(ts.tile.id) ?? [];
      const reasons: string[] = [];
      let score = 0;
      for (const r of rs) {
        if (r.state === 'conflict') {
          score += 100;
          reasons.push(
            Math.abs(r.gapDeg) >= 0.01
              ? `${r.label} 闭合缺口 ${Math.abs(r.gapDeg).toFixed(2)}°`
              : (r.reason?.includes('超差实测') ? '含超差实测边，整环无法闭合' : `${r.label} 全局约束冲突`),
          );
        } else if (r.state === 'tight') {
          score += 40 + r.ratio * 30;
          reasons.push(`${r.label} 裕度 ${Math.round((1 - r.ratio) * 100)}%`);
        } else {
          score += r.size * 0.4;
        }
      }
      const minEdgeMm = Math.min(...ts.nomLen) * unitMm;
      score += Math.max(0, 8 - minEdgeMm) * 2;
      if (ts.nodeKeys.some(k => locked.has(k))) score += 6;
      if (measurements[ts.tile.id]) score = -1000;
      return {
        tileId: ts.tile.id,
        kind: ts.tile.kind,
        depth: ts.tile.depth,
        score,
        reasons: reasons.slice(0, 2),
        ringIds: rs.map(r => r.id),
        measured: !!measurements[ts.tile.id],
      };
    })
    .filter(q => !q.measured && q.score > 0)
    .sort((a, b) => b.score - a.score || a.tileId.localeCompare(b.tileId))
    .slice(0, 10);

  const problems: string[] = [...measurementProblems];
  for (const r of conflictRings.slice(0, 4)) {
    const gapText = Math.abs(r.gapDeg) < 0.01
      ? (r.reason ?? '环内约束无法同时满足')
      : `闭合缺口 ${r.gapDeg >= 0 ? '+' : ''}${r.gapDeg.toFixed(2)}°`;
    problems.push(`${r.label} 必须拆开：${gapText}（${r.size} 砖，预算 ±${r.budgetDeg.toFixed(1)}°）`);
  }
  for (const s of seamConflicts.slice(0, 4)) {
    problems.push(`接缝 ${s.key.slice(0, 18)}… 错配 ${s.needMm.toFixed(2)}mm 超过补偿容量 ${s.capacityMm.toFixed(2)}mm`);
  }

  const joinedSeams = seamDiagnostics.filter(s => s.refCount === 2).length;
  const measuredEdges = Object.entries(measurements)
    .map(([tileId, m]) => {
      const ts = graph.tileShapes.get(tileId);
      if (!ts) return null;
      const edge = Math.max(0, Math.min(2, Math.round(m.edge)));
      return {
        tileId, edge,
        a: ts.nodeKeys[edge],
        b: ts.nodeKeys[(edge + 1) % 3],
        mm: m.mm,
      };
    })
    .filter((x): x is NonNullable<typeof x> => !!x);
  const padCount = Object.keys(pads).filter(k => graph.seamByKey.has(k)).length;
  const summary = empty
    ? '当前画布还没有砖片，先接入或补全图案后进行公差共同装入校核。'
    : status === 'feasible'
      ? `全局求解通过：${tiles.length} 块砖在当前公差区间、${padCount} 条垫条与 ${locked.size} 个锁定点下可共同装入 ${joinedSeams} 条接缝、${ringDiagnostics.length} 个闭合环；画布缝位与 PNG 导出使用同一组解算位置。`
      : `无解：${conflictRings.length} 个冲突环、${seamConflicts.length} 条超容缝无法同时闭合；已保留理想原作品供继续编辑（调整区间、垫条、锁点或实测后重新求解）。`;

  return {
    status,
    layout,
    positions: Object.fromEntries([...pos].map(([k, p]) => [k, { ...p }])),
    idealPositions: Object.fromEntries(graph.nodeList.map(n => [n.key, { ...n.ideal }])),
    nodes: graph.nodeList.map(n => ({
      key: n.key, ideal: { ...n.ideal }, locked: locked.has(n.key),
      boundary: n.boundary, incident: n.corners.length,
    })),
    seams: seamDiagnostics,
    rings: ringDiagnostics,
    conflictRings,
    tightRings,
    allocations,
    queue,
    measuredEdges,
    padCount,
    lockCount: locked.size,
    measuredCount: Object.keys(measurements).filter(id => graph.tileShapes.has(id)).length,
    totalTiles: tiles.length,
    totalSeams: graph.seams.length,
    joinedSeams,
    maxSeamExcessMm,
    maxRingGapDeg,
    feasibleTileCount: status === 'feasible' ? tiles.length : 0,
    summary,
    problems,
    converged: lastMove < 1e-6,
  };
}
