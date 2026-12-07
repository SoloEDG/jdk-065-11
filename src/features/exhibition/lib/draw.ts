import type { Appearance, Cut, Tile } from '../../../shared/document';
import { pointKey } from '../../../shared/geometry';
import type { DrawOverlay } from '../../tolerance/model/types';
import { overlayPos } from '../../tolerance/lib/pick';

export const SIZE = 800;
export const PROJECT_SCALE = 345;
export const project = (p: { x: number; y: number }) => ({ x: 400 + p.x * PROJECT_SCALE, y: 400 + p.y * PROJECT_SCALE });

function drawOverlay(ctx: CanvasRenderingContext2D, overlay: DrawOverlay, dark: boolean) {
  const { result, mode, selectedSeam, focusRingId } = overlay;
  const px = (key: string) => project(overlayPos(result, key));

  // 交互模式辅助：点缝模式显示所有可点接缝中点，锁点模式显示全部节点。
  if (mode === 'seam') {
    ctx.fillStyle = dark ? 'rgba(228,231,218,.55)' : 'rgba(39,109,120,.45)';
    for (const s of result.seams) {
      if (s.refCount !== 2) continue;
      const a = px(s.a);
      const b = px(s.b);
      ctx.beginPath();
      ctx.arc((a.x + b.x) / 2, (a.y + b.y) / 2, 2.2, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  if (mode === 'anchor') {
    ctx.fillStyle = dark ? 'rgba(232,212,138,.8)' : 'rgba(39,109,120,.7)';
    for (const n of result.nodes) {
      const p = px(n.key);
      ctx.beginPath();
      ctx.arc(p.x, p.y, n.locked ? 3.2 : 2.4, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  // 冲突/紧张环的放射缝与环心标记。
  for (const ring of result.rings) {
    if (ring.state === 'ok' && ring.id !== focusRingId) continue;
    const focused = ring.id === focusRingId;
    const color = ring.state === 'conflict' ? '#d2453b' : '#d98a2b';
    const alpha = ring.state === 'conflict' ? 0.92 : 0.8;
    ctx.save();
    ctx.lineCap = 'round';
    if (focused) {
      ctx.strokeStyle = color;
      ctx.globalAlpha = 0.22;
      ctx.lineWidth = 11;
      for (const key of ring.seamKeys) {
        const s = result.seams.find(x => x.key === key);
        if (!s) continue;
        const a = px(s.a);
        const b = px(s.b);
        ctx.beginPath();
        ctx.moveTo(a.x, a.y);
        ctx.lineTo(b.x, b.y);
        ctx.stroke();
      }
    }
    ctx.globalAlpha = alpha;
    ctx.strokeStyle = color;
    ctx.lineWidth = ring.state === 'conflict' ? 3.2 : 2.4;
    for (const key of ring.seamKeys) {
      const s = result.seams.find(x => x.key === key);
      if (!s) continue;
      const a = px(s.a);
      const b = px(s.b);
      ctx.beginPath();
      ctx.moveTo(a.x, a.y);
      ctx.lineTo(b.x, b.y);
      ctx.stroke();
    }
    const c = project(ring.node);
    ctx.globalAlpha = 1;
    ctx.beginPath();
    ctx.arc(c.x, c.y, focused ? 11 : 8.5, 0, Math.PI * 2);
    ctx.fillStyle = color;
    ctx.fill();
    ctx.lineWidth = 2;
    ctx.strokeStyle = '#ffffff';
    ctx.stroke();
    ctx.fillStyle = '#fff';
    ctx.font = '700 9px "IBM Plex Mono", monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(ring.id.replace('环', ''), c.x, c.y + 0.5);
    ctx.restore();
  }

  // 缝状态：冲突红、垫条赭色虚线、选中青色高亮。
  for (const s of result.seams) {
    const a = px(s.a);
    const b = px(s.b);
    if (s.state === 'conflict') {
      ctx.save();
      ctx.strokeStyle = '#d2453b';
      ctx.lineWidth = 3.4;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(a.x, a.y);
      ctx.lineTo(b.x, b.y);
      ctx.stroke();
      ctx.restore();
    } else if (s.state === 'pad') {
      ctx.save();
      ctx.strokeStyle = '#c2762b';
      ctx.lineWidth = 3;
      ctx.setLineDash([7, 4]);
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(a.x, a.y);
      ctx.lineTo(b.x, b.y);
      ctx.stroke();
      ctx.setLineDash([]);
      const mx = (a.x + b.x) / 2;
      const my = (a.y + b.y) / 2;
      ctx.fillStyle = '#c2762b';
      ctx.beginPath();
      ctx.arc(mx, my, 3.4, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
    if (s.key === selectedSeam) {
      ctx.save();
      ctx.strokeStyle = '#197888';
      ctx.lineWidth = 6;
      ctx.globalAlpha = 0.4;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(a.x, a.y);
      ctx.lineTo(b.x, b.y);
      ctx.stroke();
      ctx.globalAlpha = 1;
      ctx.lineWidth = 2;
      ctx.strokeStyle = '#0f5560';
      ctx.beginPath();
      ctx.arc(a.x, a.y, 5, 0, Math.PI * 2);
      ctx.arc(b.x, b.y, 5, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }
  }

  // 已实测边：蓝色加粗 + 中点对勾徽标。
  for (const me of result.measuredEdges) {
    const a = px(me.a);
    const b = px(me.b);
    ctx.save();
    ctx.strokeStyle = '#2f6fb0';
    ctx.lineWidth = 3.4;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(a.x, a.y);
    ctx.lineTo(b.x, b.y);
    ctx.stroke();
    const mx = (a.x + b.x) / 2;
    const my = (a.y + b.y) / 2;
    ctx.beginPath();
    ctx.arc(mx, my, 8, 0, Math.PI * 2);
    ctx.fillStyle = '#2f6fb0';
    ctx.fill();
    ctx.strokeStyle = '#fff';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(mx - 3.4, my);
    ctx.lineTo(mx - 1, my + 2.6);
    ctx.lineTo(mx + 3.6, my - 2.8);
    ctx.stroke();
    ctx.restore();
  }

  // 锁定安装点：青色方形基准标记。
  for (const n of result.nodes) {
    if (!n.locked) continue;
    const p = px(n.key);
    ctx.save();
    ctx.translate(p.x, p.y);
    ctx.fillStyle = dark ? '#172632' : '#f8fafb';
    ctx.strokeStyle = '#276d78';
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    ctx.rect(-5.5, -5.5, 11, 11);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#276d78';
    ctx.beginPath();
    ctx.arc(0, 0, 2, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }
}

export function draw(
  ctx: CanvasRenderingContext2D,
  tiles: Tile[],
  appearance: Appearance,
  selected: string | null,
  cut: Cut | null,
  overlay?: DrawOverlay | null,
) {
  const dark = appearance.palette === 'night';
  ctx.fillStyle = dark ? '#172632' : '#f4f6f6';
  ctx.fillRect(0, 0, SIZE, SIZE);
  for (const tile of tiles) {
    const points = tile.points.map(project);
    ctx.beginPath();
    points.forEach((p, i) => (i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)));
    ctx.closePath();
    ctx.fillStyle = tile.kind === 'slender' ? (dark ? '#d7a075' : '#e7aa75') : (dark ? '#549aa1' : '#5c9da3');
    ctx.fill();
    if (appearance.outlines) {
      ctx.lineWidth = 0.85;
      ctx.strokeStyle = dark ? '#20323c' : '#f4f6f6';
      ctx.stroke();
    }
    if (tile.id === selected) {
      ctx.lineWidth = 3;
      ctx.strokeStyle = dark ? '#fff1a5' : '#203c51';
      ctx.stroke();
    }
    if (appearance.marks) {
      for (let i = 0; i < 3; i++) {
        let a = tile.points[i];
        let b = tile.points[(i + 1) % 3];
        if (pointKey(a) > pointKey(b)) [a, b] = [b, a];
        const left = project(a);
        const right = project(b);
        const x = (left.x + right.x) / 2;
        const y = (left.y + right.y) / 2;
        const dx = right.x - left.x;
        const dy = right.y - left.y;
        const size = Math.hypot(dx, dy);
        if (size < 16) continue;
        ctx.strokeStyle = dark ? '#e4e7da98' : '#264d5688';
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(x - (4 * dx) / size - (2 * dy) / size, y - (4 * dy) / size + (2 * dx) / size);
        ctx.lineTo(x + (3 * dx) / size, y + (3 * dy) / size);
        ctx.lineTo(x - (4 * dx) / size + (2 * dy) / size, y - (4 * dy) / size - (2 * dx) / size);
        ctx.stroke();
      }
    }
  }
  if (overlay) drawOverlay(ctx, overlay, dark);
  if (cut) {
    ctx.fillStyle = dark ? '#101f2d99' : '#ffffff85';
    ctx.beginPath();
    ctx.rect(0, 0, SIZE, SIZE);
    ctx.rect(cut.x, cut.y, cut.width, cut.height);
    ctx.fill('evenodd');
    ctx.strokeStyle = dark ? '#e8d48a' : '#233e59';
    ctx.lineWidth = 2;
    ctx.setLineDash([6, 4]);
    ctx.strokeRect(cut.x, cut.y, cut.width, cut.height);
    ctx.setLineDash([]);
  }
}
