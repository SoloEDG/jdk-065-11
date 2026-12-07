import type { Tile } from '../../../shared/document';
import { pointKey } from '../../../shared/geometry';

export type NodeCornerRef = { tileId: string; corner: number };
export type GraphNode = {
  key: string;
  ideal: { x: number; y: number };
  corners: NodeCornerRef[];
  seamKeys: Set<string>;
  boundary: boolean;
};

export type EdgeRef = {
  tileId: string;
  kind: Tile['kind'];
  /** Tile.points 的边序号（i -> i+1） */
  edge: number;
  /** 该边所对的角序号 */
  opp: number;
  aKey: string;
  bKey: string;
  len0: number;
  angle0: number;
};

export type GraphSeam = {
  key: string;
  a: string;
  b: string;
  len0: number;
  refs: EdgeRef[];
};

export type TileShape = {
  tile: Tile;
  nodeKeys: [string, string, string];
  nomLen: [number, number, number];
  nomAng: [number, number, number];
};

export type RingSpec = {
  id: string;
  key: string;
  size: number;
  node: { x: number; y: number };
  seamKeys: string[];
  tileIds: string[];
  nominalGapDeg: number;
};

export type AssemblyGraph = {
  nodes: Map<string, GraphNode>;
  nodeList: GraphNode[];
  seams: GraphSeam[];
  seamByKey: Map<string, GraphSeam>;
  tileShapes: Map<string, TileShape>;
  rings: RingSpec[];
};

function angleAt(p: { x: number; y: number }, q: { x: number; y: number }, r: { x: number; y: number }): number {
  const v1 = { x: q.x - p.x, y: q.y - p.y };
  const v2 = { x: r.x - p.x, y: r.y - p.y };
  const d = Math.hypot(v1.x, v1.y) * Math.hypot(v2.x, v2.y);
  if (d < 1e-12) return 0;
  const cos = Math.max(-1, Math.min(1, (v1.x * v2.x + v1.y * v2.y) / d));
  return (Math.acos(cos) * 180) / Math.PI;
}

export function buildGraph(tiles: Tile[]): AssemblyGraph {
  const nodes = new Map<string, GraphNode>();
  const seams = new Map<string, GraphSeam>();
  const tileShapes = new Map<string, TileShape>();

  const nodeOf = (key: string, p: { x: number; y: number }): GraphNode => {
    let n = nodes.get(key);
    if (!n) {
      n = { key, ideal: { x: p.x, y: p.y }, corners: [], seamKeys: new Set(), boundary: false };
      nodes.set(key, n);
    }
    return n;
  };

  for (const tile of tiles) {
    const keys = tile.points.map(p => pointKey(p)) as [string, string, string];
    const nomLen = [0, 1, 2].map(i => {
      const a = tile.points[i];
      const b = tile.points[(i + 1) % 3];
      return Math.hypot(a.x - b.x, a.y - b.y);
    }) as [number, number, number];
    const nomAng = [0, 1, 2].map(i => {
      const p = tile.points[i];
      return angleAt(p, tile.points[(i + 1) % 3], tile.points[(i + 2) % 3]);
    }) as [number, number, number];
    tileShapes.set(tile.id, { tile, nodeKeys: keys, nomLen, nomAng });

    for (let c = 0; c < 3; c++) {
      const n = nodeOf(keys[c], tile.points[c]);
      n.corners.push({ tileId: tile.id, corner: c });
    }

    for (let i = 0; i < 3; i++) {
      const aKey = keys[i];
      const bKey = keys[(i + 1) % 3];
      const key = [aKey, bKey].sort().join('|');
      const opp = (i + 2) % 3;
      const ref: EdgeRef = {
        tileId: tile.id,
        kind: tile.kind,
        edge: i,
        opp,
        aKey,
        bKey,
        len0: nomLen[i],
        angle0: nomAng[opp],
      };
      let seam = seams.get(key);
      if (!seam) {
        seam = { key, a: aKey, b: bKey, len0: nomLen[i], refs: [] };
        seams.set(key, seam);
      }
      seam.refs.push(ref);
      nodes.get(aKey)!.seamKeys.add(key);
      nodes.get(bKey)!.seamKeys.add(key);
    }
  }

  // 只有一条砖边引用的缝是图案外边界，其端点为边界节点。
  const seamList = [...seams.values()];
  for (const seam of seamList) {
    if (seam.refs.length === 1) {
      nodes.get(seam.a)!.boundary = true;
      nodes.get(seam.b)!.boundary = true;
    }
  }

  // 完整扇环：节点周围各砖名义角之和为 360°。
  const rings: RingSpec[] = [];
  for (const node of nodes.values()) {
    if (node.corners.length < 3) continue;
    const sum = node.corners.reduce((s, cr) => {
      const ts = tileShapes.get(cr.tileId)!;
      return s + ts.nomAng[cr.corner];
    }, 0);
    if (Math.abs(sum - 360) > 1e-4) continue;
    const seamKeys = [...node.seamKeys];
    const tileIds = [...new Set(node.corners.map(c => c.tileId))];
    rings.push({
      id: `R${rings.length}`,
      key: node.key,
      size: node.corners.length,
      node: { ...node.ideal },
      seamKeys,
      tileIds,
      nominalGapDeg: sum - 360,
    });
  }
  // 大环（围绕十重中心等）优先展示。
  rings.sort((a, b) => b.size - a.size || a.key.localeCompare(b.key));
  rings.forEach((r, i) => { r.id = `环${i + 1}`; });

  return { nodes, nodeList: [...nodes.values()], seams: seamList, seamByKey: seams, tileShapes, rings };
}
