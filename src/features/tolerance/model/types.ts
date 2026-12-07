import type { Kind, Point } from '../../../shared/document';

/** 单批砖的制造公差区间（均以名义几何为中心的对称范围）。 */
export type BatchTolerance = {
  /** 单块砖各边长度的独立制造公差，±百分比 */
  lenPct: number;
  /** 单块砖各角的角度制造公差，±度 */
  angDeg: number;
  /** 共同刀具/切缝系统偏差，整批共享的尺度偏置，±百分比 */
  toolPct: number;
};

export type ToleranceConfig = {
  batches: Record<Kind, BatchTolerance>;
  /** 刚性接缝允许的安装间隙（毫米） */
  fitMm: number;
  /** 新分配可压缩垫条的默认压缩补偿量（毫米） */
  padMm: number;
  /** 最多允许分配垫条的缝数（“少量缝”） */
  maxPads: number;
  /** 一个图案单位对应的毫米数（外圆半径 = 1 单位） */
  unitMm: number;
  /** 全局求解迭代预算 */
  iterations: number;
};

/** 一条缝上的可压缩垫条配置；capacityMm 为该垫条可吸收的长度错配总量。 */
export type PadSpec = { capacityMm: number };
export type PadMap = Record<string, PadSpec>;

/** 锁定的安装点（图节点 key -> true），坐标固定在理想安装基准上。 */
export type LockMap = Record<string, true>;

/** 一块砖的一条实测边：edge 为 Tile.points 的边序号 0..2，mm 为实测量值。 */
export type Measurement = { edge: number; mm: number };
export type MeasurementMap = Record<string, Measurement>;

export type PickMode = 'tile' | 'seam' | 'anchor';

export type SeamState = 'boundary' | 'rigid' | 'pad' | 'conflict';

export type SeamDiagnostic = {
  key: string;
  a: string;
  b: string;
  len0: number;
  lengthMm: number;
  refCount: number;
  tileIds: string[];
  padded: boolean;
  capacityUnits: number;
  capacityMm: number;
  /** 全局解算后两条砖边目标长度的错配（图案单位） */
  needUnits: number;
  needMm: number;
  /** 带符号补偿量（毫米，正方向 a->b 对应第一条引用） */
  compensationMm: number;
  state: SeamState;
};

export type RingState = 'ok' | 'tight' | 'conflict';

export type RingDiagnostic = {
  id: string;
  key: string;
  node: Point;
  size: number;
  /** 全局装配位置下该环的角度闭合缺口（度，正=张开） */
  gapDeg: number;
  /** 该环各角公差可提供的合计调整预算（度） */
  budgetDeg: number;
  ratio: number;
  state: RingState;
  seamKeys: string[];
  tileIds: string[];
  label: string;
  /** 冲突/紧环的人读原因（含超差实测砖等全局约束来源） */
  reason?: string;
};

export type BatchAllocation = {
  kind: Kind;
  label: string;
  input: BatchTolerance;
  /** 全局解算实际采用的共同刀具偏差（百分比，带符号） */
  tauPct: number;
  /** 该批所有砖独立长度偏差的解算分布（百分比） */
  lamMinPct: number;
  lamMaxPct: number;
  lamAbsMaxPct: number;
  /** 所有角扰动的解算分布（度） */
  angMinDeg: number;
  angMaxDeg: number;
  angAbsMaxDeg: number;
  tileCount: number;
  measuredCount: number;
};

export type MeasureQueueItem = {
  tileId: string;
  kind: Kind;
  depth: number;
  score: number;
  reasons: string[];
  ringIds: string[];
  measured: boolean;
};

export type AssemblyStatus = 'feasible' | 'conflict';

export type AssemblyResult = {
  status: AssemblyStatus;
  /** 可行时：tileId -> 按 Tile.points 顺序排列的实际装配顶点；无解时为 null（保留原作品） */
  layout: Record<string, [Point, Point, Point]> | null;
  /** 全部图节点的解算位置（冲突时为最佳努力值，叠加深色标记时改用 ideal） */
  positions: Record<string, Point>;
  idealPositions: Record<string, Point>;
  nodes: { key: string; ideal: Point; locked: boolean; boundary: boolean; incident: number }[];
  seams: SeamDiagnostic[];
  rings: RingDiagnostic[];
  conflictRings: RingDiagnostic[];
  tightRings: RingDiagnostic[];
  allocations: BatchAllocation[];
  queue: MeasureQueueItem[];
  /** 已记录实测的砖边（供画布蓝色标记与导出同源） */
  measuredEdges: { tileId: string; edge: number; a: string; b: string; mm: number }[];
  padCount: number;
  lockCount: number;
  measuredCount: number;
  totalTiles: number;
  totalSeams: number;
  joinedSeams: number;
  maxSeamExcessMm: number;
  maxRingGapDeg: number;
  feasibleTileCount: number;
  summary: string;
  problems: string[];
  /** 求解器是否收敛到稳定残差 */
  converged: boolean;
};

export type DrawOverlay = {
  result: AssemblyResult;
  mode: PickMode;
  selectedSeam: string | null;
  focusRingId: string | null;
};
