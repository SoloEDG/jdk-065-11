import { useEffect, useState } from 'react';
import type { Tile } from '../../../shared/document';
import { seamReport } from '../model/report';
import { shortTileId, formatMm } from '../../tolerance/model/defaults';
import type { ToleranceController } from '../../tolerance/model/useTolerance';
import type { BatchAllocation, RingDiagnostic } from '../../tolerance/model/types';
import '../../tolerance/tolerance.css';

function NumField({
  label, value, unit, step = 0.1, min = 0, max = 20, onChange, ariaLabel,
}: {
  label: string; value: number; unit: string; step?: number; min?: number; max?: number;
  onChange: (v: number) => void; ariaLabel?: string;
}) {
  const [text, setText] = useState(String(value));
  useEffect(() => setText(String(value)), [value]);
  return (
    <label className="tol-num">
      <span>{label}</span>
      <span className="tol-num-input">
        <input
          type="number"
          aria-label={ariaLabel ?? label}
          inputMode="decimal"
          step={step}
          min={min}
          max={max}
          value={text}
          onChange={e => {
            setText(e.target.value);
            const v = Number(e.target.value);
            if (Number.isFinite(v)) onChange(Math.max(min, Math.min(max, v)));
          }}
          onBlur={() => setText(String(value))}
        />
        <em>{unit}</em>
      </span>
    </label>
  );
}

function BatchRangeCard({ a, update }: { a: BatchAllocation; update: ToleranceController['updateBatch'] }) {
  return (
    <div className={`tol-batch tol-batch-${a.kind}`}>
      <div className="tol-batch-head">
        <i className={`tol-kind-dot ${a.kind}`} />
        <strong>{a.label}</strong>
        <small>{a.tileCount} 砖{a.measuredCount ? ` · ${a.measuredCount} 已测` : ''}</small>
      </div>
      <div className="tol-num-grid">
        <NumField label="长度公差" value={a.input.lenPct} unit="±%" step={0.1} max={5}
          onChange={v => update(a.kind, 'lenPct', v)} ariaLabel={`${a.label}长度公差百分比`} />
        <NumField label="角度公差" value={a.input.angDeg} unit="±°" step={0.1} max={5}
          onChange={v => update(a.kind, 'angDeg', v)} ariaLabel={`${a.label}角度公差度`} />
        <NumField label="刀具偏差" value={a.input.toolPct} unit="±%" step={0.05} max={3}
          onChange={v => update(a.kind, 'toolPct', v)} ariaLabel={`${a.label}共同刀具偏差百分比`} />
      </div>
      <div className="tol-alloc-line">
        <span>全局解算占用</span>
        <code>
          刀具 τ {formatMm(a.tauPct, 2)}% · 长度 [{a.lamMinPct.toFixed(2)}, {a.lamMaxPct.toFixed(2)}]% · 角 [{a.angMinDeg.toFixed(2)}, {a.angMaxDeg.toFixed(2)}]°
        </code>
      </div>
    </div>
  );
}

function MeasurementForm({
  tile, measurement, onSave, onClear,
}: {
  tile: Tile;
  measurement?: { edge: number; mm: number };
  onSave: (edge: number, mm: number) => void;
  onClear: () => void;
}) {
  const nominal = [0, 1, 2].map(i => {
    const a = tile.points[i];
    const b = tile.points[(i + 1) % 3];
    return Math.hypot(a.x - b.x, a.y - b.y) * 100;
  });
  const [edge, setEdge] = useState(measurement?.edge ?? 0);
  const [mmText, setMmText] = useState(measurement ? String(measurement.mm) : '');
  useEffect(() => {
    setEdge(measurement?.edge ?? 0);
    setMmText(measurement ? String(measurement.mm) : '');
  }, [tile.id, measurement]);
  const mm = Number(mmText);
  return (
    <div className="tol-measure" id="tol-measure-form">
      <div className="tol-sub">实测一条实边 · {shortTileId(tile.id)}</div>
      <div className="tol-edge-chips" role="radiogroup" aria-label="选择实测边">
        {nominal.map((n, i) => (
          <button
            key={i}
            type="button"
            role="radio"
            aria-checked={edge === i}
            className={edge === i ? 'chosen' : ''}
            onClick={() => { setEdge(i); if (!mmText) setMmText(n.toFixed(2)); }}
          >
            边{i + 1}<small>{n.toFixed(1)}mm</small>
          </button>
        ))}
      </div>
      <div className="tol-measure-row">
        <label className="tol-num">
          <span>实测量值</span>
          <span className="tol-num-input">
            <input
              type="number"
              aria-label="实测边长度毫米"
              inputMode="decimal"
              step={0.01}
              min={1}
              max={2000}
              value={mmText}
              placeholder={nominal[edge].toFixed(2)}
              onChange={e => setMmText(e.target.value)}
            />
            <em>mm</em>
          </span>
        </label>
        <button
          className="primary tol-save-measure"
          disabled={!Number.isFinite(mm) || mm <= 0}
          onClick={() => onSave(edge, mm)}
        >
          记录并更新整片
        </button>
      </div>
      {measurement && (
        <button type="button" className="link-button tol-clear-measure" onClick={onClear}>
          清除 {shortTileId(tile.id)} 的实测记录
        </button>
      )}
      <p className="tol-note">记录后该边成为全局硬约束，整环位置与其余砖的偏差分配会一起重新求解。</p>
    </div>
  );
}

function RingItem({
  ring, focused, onFocus, onPad, onMeasure, padLimit,
}: {
  ring: RingDiagnostic;
  focused: boolean;
  onFocus: () => void;
  onPad: () => void;
  onMeasure: () => void;
  padLimit: boolean;
}) {
  return (
    <li className={`tol-ring-item ${ring.state} ${focused ? 'focused' : ''}`}>
      <button type="button" className="tol-ring-head" onClick={onFocus} aria-pressed={focused}>
        <span className={`tol-badge ${ring.state}`}>{ring.id.replace('环', '')}</span>
        <span className="tol-ring-title">{ring.label}</span>
        <em className="tol-ring-gap">
          {Math.abs(ring.gapDeg) >= 0.01 ? `${ring.gapDeg >= 0 ? '+' : ''}${ring.gapDeg.toFixed(2)}°` : '约束冲突'}
        </em>
      </button>
      {ring.reason && <p className="tol-ring-reason">{ring.reason}</p>}
      <div className="tol-ring-meta">
        <span>角度预算 ±{ring.budgetDeg.toFixed(1)}°</span>
        <span>{ring.seamKeys.length} 缝 / {ring.tileIds.length} 砖</span>
      </div>
      <div className="tol-ring-actions">
        <button type="button" onClick={onFocus}>{focused ? '取消定位' : '画布定位'}</button>
        <button type="button" disabled={padLimit} onClick={onPad}>加垫条</button>
        <button type="button" onClick={onMeasure}>实测关键砖</button>
      </div>
    </li>
  );
}

export function SeamPanel({
  tiles, marks, setMarks, t, selectedTile, onSelectTile,
}: {
  tiles: Tile[];
  marks: boolean;
  setMarks: (v: boolean) => void;
  t: ToleranceController;
  selectedTile: Tile | null;
  onSelectTile: (id: string) => void;
}) {
  const report = seamReport(tiles);
  const r = t.result;
  const selectedSeam = r.seams.find(s => s.key === t.selectedSeam) ?? null;
  const paddedSeams = r.seams.filter(s => s.padded);
  const padFull = r.padCount >= t.config.maxPads;

  const pickTile = (id: string) => {
    onSelectTile(id);
    requestAnimationFrame(() => {
      document.getElementById('tol-measure-form')?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    });
  };

  const autoPadRing = (ring: RingDiagnostic) => {
    if (padFull) return;
    const candidates = ring.seamKeys
      .map(k => r.seams.find(s => s.key === k))
      .filter((s): s is NonNullable<typeof s> => !!s && !s.padded && s.refCount === 2)
      .sort((a, b) => b.needMm / Math.max(b.capacityMm, 1e-6) - a.needMm / Math.max(a.capacityMm, 1e-6));
    const target = candidates[0] ?? r.seams.find(s => ring.seamKeys.includes(s.key) && !s.padded && s.refCount === 2);
    if (target) {
      t.assignPad(target.key, t.config.padMm);
      t.setSelectedSeam(target.key);
      t.setMode('seam');
    }
  };

  const modeHint = t.mode === 'tile'
    ? '当前为选砖模式：点击画布中的砖片可查看/记录实测边。'
    : t.mode === 'seam'
      ? '点选一条接缝：可给它分配可压缩垫条，垫条容量按毫米补偿错配。'
      : '点选画布上的顶点：锁定为不可移动的安装基准，再次点击解锁。';

  return (
    <section className="panel tolerance-panel" aria-label="边缘匹配与公差装配">
      <header>
        <h2>边缘匹配 · 公差装配</h2>
        <span>整环全局求解 · 画布与导出同组结果</span>
      </header>
      <div className="panel-body tol-body">
        <dl className="readings">
          <div><dt>理想已接缝</dt><dd>{report.joinedLength.toFixed(1)}</dd></div>
          <div><dt>生长前沿</dt><dd>{report.boundaryLength.toFixed(1)}</dd></div>
        </dl>

        <div className={`tol-verdict ${r.status}`} role="status" aria-live="polite">
          <span className="tol-verdict-dot" />
          <div>
            <strong>{r.status === 'feasible' ? `可共同装入 · ${r.totalTiles} 砖` : `无解 · ${r.conflictRings.length} 个冲突环`}</strong>
            <p>{r.summary}</p>
          </div>
        </div>
        {r.problems.length > 0 && (
          <ul className="tol-problems">
            {r.problems.map((p, i) => <li key={i}>{p}</li>)}
          </ul>
        )}

        <div className="tol-modes" role="group" aria-label="画布点选模式">
          <button type="button" className={t.mode === 'tile' ? 'chosen' : ''} aria-pressed={t.mode === 'tile'} onClick={() => t.setMode('tile')}>选砖实测</button>
          <button type="button" className={t.mode === 'seam' ? 'chosen' : ''} aria-pressed={t.mode === 'seam'} onClick={() => t.setMode('seam')}>点缝垫条</button>
          <button type="button" className={t.mode === 'anchor' ? 'chosen' : ''} aria-pressed={t.mode === 'anchor'} onClick={() => t.setMode('anchor')}>锁安装点</button>
        </div>
        <p className="tol-hint">{modeHint}</p>

        <details open>
          <summary>各批公差范围</summary>
          <div className="tol-batches">
            {r.allocations.map(a => <BatchRangeCard key={a.kind} a={a} update={t.updateBatch} />)}
          </div>
          <div className="tol-global-fields">
            <NumField label="刚性缝间隙" value={t.config.fitMm} unit="mm" step={0.1} max={5}
              onChange={v => t.patchConfig({ fitMm: v })} ariaLabel="刚性接缝允许间隙毫米" />
            <NumField label="垫条压缩量" value={t.config.padMm} unit="mm" step={0.1} min={0.2} max={10}
              onChange={v => t.patchConfig({ padMm: v })} ariaLabel="新垫条默认压缩容量毫米" />
          </div>
          <p className="tol-note">长度、角度是每块砖的独立制造偏差；共同刀具偏差是整批共享的系统偏置，求解中只作为一个全局变量参与所有环闭合——不会把各边最坏误差拼接起来。</p>
        </details>

        <details open>
          <summary>能共同装入的范围</summary>
          <div className="tol-alloc-cards">
            {r.allocations.map(a => (
              <div key={a.kind} className="tol-alloc-card">
                <div className="tol-alloc-title">
                  <i className={`tol-kind-dot ${a.kind}`} />
                  {a.label}
                  <span className={a.lamAbsMaxPct > a.input.lenPct * 0.9 ? 'warn' : 'ok'}>
                    长度用足 {a.lamAbsMaxPct.toFixed(2)}/{a.input.lenPct.toFixed(2)}%
                  </span>
                </div>
                <div className="tol-util-bar" title="长度偏差占用">
                  <i style={{ width: `${Math.min(100, (a.lamAbsMaxPct / Math.max(a.input.lenPct, 1e-6)) * 100)}%` }} />
                </div>
                <div className="tol-alloc-title">
                  <span className="tol-muted">角度最大扰动</span>
                  <span className={a.angAbsMaxDeg > a.input.angDeg * 0.9 ? 'warn' : 'ok'}>
                    {a.angAbsMaxDeg.toFixed(2)}° / ±{a.input.angDeg.toFixed(2)}°
                  </span>
                </div>
                <div className="tol-util-bar ang" title="角度偏差占用">
                  <i style={{ width: `${Math.min(100, (a.angAbsMaxDeg / Math.max(a.input.angDeg, 1e-6)) * 100)}%` }} />
                </div>
                <div className="tol-alloc-title">
                  <span className="tol-muted">共享刀具解算 τ</span>
                  <span className="ok">{formatMm(a.tauPct, 2)}% / ±{a.input.toolPct.toFixed(2)}%</span>
                </div>
              </div>
            ))}
          </div>
          <div className="tol-sub">闭合环角预算（全局同时闭合）</div>
          <ul className="tol-budget-list">
            {r.rings.slice(0, 8).map(ring => (
              <li key={ring.id} className={`tol-budget-row ${ring.state}`}>
                <span className={`tol-badge ${ring.state}`}>{ring.id.replace('环', '')}</span>
                <span className="tol-budget-name">{ring.size} 砖环</span>
                <span className="tol-budget-track">
                  <i style={{
                    width: `${Math.min(100, Math.max(2, ring.ratio * 100))}%`,
                    background: ring.state === 'conflict' ? '#d2453b' : ring.state === 'tight' ? '#d98a2b' : '#548997',
                  }} />
                </span>
                <em>{Math.abs(ring.gapDeg) < 0.005 ? '闭合' : `${ring.gapDeg >= 0 ? '+' : ''}${ring.gapDeg.toFixed(2)}°`}</em>
              </li>
            ))}
          </ul>
          <p className="tol-note">条长表示该环实际角缺口占可调角预算的比例；所有环同时满足才会给出可行装配位置。</p>
        </details>

        <section className="tol-section" aria-label="冲突环">
          <div className="tol-sub tol-section-head">
            必须拆开的冲突环
            <span className={`tol-count ${r.conflictRings.length ? 'bad' : 'good'}`}>{r.conflictRings.length}</span>
          </div>
          {r.conflictRings.length === 0 ? (
            <p className="tol-okline">当前没有无法共同闭合的环；可继续实测关键砖以确认实批偏差。</p>
          ) : (
            <ul className="tol-ring-list">
              {r.conflictRings.slice(0, 6).map(ring => (
                <RingItem
                  key={ring.id}
                  ring={ring}
                  focused={t.focusRingId === ring.id}
                  padLimit={padFull}
                  onFocus={() => t.setFocusRingId(t.focusRingId === ring.id ? null : ring.id)}
                  onPad={() => autoPadRing(ring)}
                  onMeasure={() => pickTile(ring.tileIds[0])}
                />
              ))}
            </ul>
          )}
        </section>

        <details open={!!selectedSeam}>
          <summary>可压缩垫条缝（{r.padCount}/{t.config.maxPads}）</summary>
          {paddedSeams.length === 0 && !selectedSeam && (
            <p className="tol-note">尚未分配垫条。切到「点缝垫条」模式点击画布接缝，或在冲突环上点「加垫条」。</p>
          )}
          <ul className="tol-pad-list">
            {paddedSeams.map(s => (
              <li key={s.key} className={t.selectedSeam === s.key ? 'active' : ''}>
                <button type="button" className="tol-pad-select" onClick={() => t.setSelectedSeam(s.key)}>
                  <span className="tol-pad-dash" />
                  <span>缝 {s.lengthMm.toFixed(1)}mm · {s.tileIds.length} 砖</span>
                  <em>需补 {s.needMm.toFixed(2)}mm</em>
                </button>
                <span className="tol-pad-cap">
                  <input
                    type="number"
                    aria-label="垫条容量毫米"
                    min={0.2}
                    step={0.1}
                    value={s.capacityMm}
                    onChange={e => { const v = Number(e.target.value); if (v > 0) t.setPadCapacity(s.key, v); }}
                  />
                  mm
                </span>
                <button type="button" className="tol-icon-btn" aria-label="移除垫条" onClick={() => t.removePad(s.key)}>×</button>
              </li>
            ))}
          </ul>
          {selectedSeam && !selectedSeam.padded && (
            <div className="tol-seam-assign">
              <p>
                选中缝：名义 {selectedSeam.lengthMm.toFixed(2)}mm，
                两侧 {selectedSeam.tileIds.map(shortTileId).join(' / ')}。
                {selectedSeam.refCount === 1 ? ' 这是外边界缝，无需配对垫条。' : ` 全局解算错配 ${selectedSeam.needMm.toFixed(2)}mm。`}
              </p>
              <button
                type="button"
                className="primary full"
                disabled={padFull || selectedSeam.refCount === 1}
                onClick={() => t.assignPad(selectedSeam.key)}
              >
                {padFull ? `垫条名额已满（最多 ${t.config.maxPads} 条）` : `分配 ${t.config.padMm}mm 可压缩垫条`}
              </button>
            </div>
          )}
        </details>

        <details>
          <summary>锁定安装点（{r.lockCount}）</summary>
          <div className="tol-lock-actions">
            <button type="button" onClick={t.lockCenter}>锁定中心基准</button>
            <button type="button" onClick={t.clearLocks}>全部解锁</button>
          </div>
          <ul className="tol-lock-list">
            {r.nodes.filter(n => n.locked).map(n => (
              <li key={n.key}>
                <span>基准点 ({n.ideal.x.toFixed(2)}, {n.ideal.y.toFixed(2)})</span>
                <button type="button" onClick={() => t.toggleLock(n.key)}>解锁</button>
              </li>
            ))}
            {r.lockCount === 0 && <li className="tol-muted">未锁定任何安装点；求解仅做刚体定位。</li>}
          </ul>
          <p className="tol-note">锁点固定在理想安装坐标，两个以上锁点之间的链长会作为全局约束参与求解。</p>
        </details>

        <section className="tol-section" aria-label="待实测砖">
          <div className="tol-sub tol-section-head">
            仍需实测的砖
            <span className="tol-count good">{r.queue.length}</span>
          </div>
          <ul className="tol-queue">
            {r.queue.map(q => (
              <li key={q.tileId}>
                <button
                  type="button"
                  className={selectedTile?.id === q.tileId ? 'active' : ''}
                  onClick={() => pickTile(q.tileId)}
                >
                  <span className={`tol-chip ${q.kind}`}>{q.kind === 'slender' ? '锐' : '钝'}</span>
                  <span className="tol-qid">{shortTileId(q.tileId)}</span>
                  <span className="tol-qreason">{q.reasons[0] ?? '大环累积误差 · 小边敏感'}</span>
                </button>
              </li>
            ))}
            {r.queue.length === 0 && <li className="tol-muted">关键砖均已实测或当前可见砖片太少。</li>}
          </ul>
        </section>

        {selectedTile && (
          <MeasurementForm
            key={selectedTile.id}
            tile={selectedTile}
            measurement={t.measurements[selectedTile.id]}
            onSave={(edge, mm) => t.recordMeasurement(selectedTile.id, { edge, mm })}
            onClear={() => t.clearMeasurement(selectedTile.id)}
          />
        )}

        <label className="check tol-marks-check">
          <input type="checkbox" checked={marks} onChange={e => setMarks(e.target.checked)} />
          显示接边方向标记
        </label>
        <p>每条缝的画布位置与 PNG 导出都取自本次全局求解的同一组可行结果；无解时画布与导出保留理想原作品，调整后可继续编辑。</p>
      </div>
    </section>
  );
}
