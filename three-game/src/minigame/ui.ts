/**
 * Canvas 自绘 UI（菜单 / 战区选择 / 帮助 / 暂停 / 结算）。
 * 小游戏环境没有 DOM，无法复用 React 版的大厅组件；
 * 这里用最简单的 2D 矩形 + 文字实现最小可玩闭环所需的屏幕流转。
 */
import { LOADOUTS, fmtMoney, fmtTime, findLoadout } from '../game/data';
import type { RaidResult } from '../game/game';
import { RAID_MAPS, getRaidMap, type RaidMapId } from '../game/map';
import type { SaveData } from '../game/storage';

export type MenuScreen = 'menu' | 'maps' | 'help' | 'playing' | 'paused' | 'result';

export interface Hit { id: string; x: number; y: number; w: number; h: number }

export interface UiState {
  screen: MenuScreen;
  save: SaveData;
  kit: string;
  mapId: RaidMapId;
  result: RaidResult | null;
  rank: number;
  stats: { time: number; value: number; kills: number; items: number };
}

const PANEL = 'rgba(13,15,18,0.78)';
const EDGE = 'rgba(255,255,255,0.14)';
const ACCENT = '#ffd43b';
const TEXT = '#f2efe6';
const DIM = 'rgba(242,239,230,0.6)';
const FONT = '"PingFang SC", "Microsoft YaHei", "Noto Sans CJK SC", sans-serif';

function rr(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  const q = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + q, y);
  ctx.arcTo(x + w, y, x + w, y + h, q);
  ctx.arcTo(x + w, y + h, x, y + h, q);
  ctx.arcTo(x, y + h, x, y, q);
  ctx.arcTo(x, y, x + w, y, q);
  ctx.closePath();
}

function panel(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number) {
  ctx.fillStyle = PANEL;
  rr(ctx, x, y, w, h, 14);
  ctx.fill();
  ctx.strokeStyle = EDGE;
  ctx.lineWidth = 1;
  ctx.stroke();
}

function btn(
  ctx: CanvasRenderingContext2D,
  hits: Hit[],
  id: string,
  x: number,
  y: number,
  w: number,
  h: number,
  label: string,
  opts?: { sub?: string; accent?: boolean; disabled?: boolean },
) {
  ctx.fillStyle = opts?.accent ? 'rgba(255,212,59,0.92)' : 'rgba(255,255,255,0.08)';
  rr(ctx, x, y, w, h, 12);
  ctx.fill();
  ctx.strokeStyle = opts?.accent ? 'rgba(255,212,59,1)' : EDGE;
  ctx.stroke();
  ctx.fillStyle = opts?.accent ? '#1c1a10' : (opts?.disabled ? DIM : TEXT);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  if (opts?.sub) {
    ctx.font = `700 ${Math.round(h * 0.34)}px ${FONT}`;
    ctx.fillText(label, x + w / 2, y + h * 0.34);
    ctx.fillStyle = opts.accent ? 'rgba(28,26,16,0.7)' : DIM;
    ctx.font = `400 ${Math.round(h * 0.24)}px ${FONT}`;
    ctx.fillText(opts.sub, x + w / 2, y + h * 0.7);
  } else {
    ctx.font = `700 ${Math.round(h * 0.4)}px ${FONT}`;
    ctx.fillText(label, x + w / 2, y + h / 2 + 1);
  }
  if (!opts?.disabled) hits.push({ id, x, y, w, h });
}

function text(ctx: CanvasRenderingContext2D, s: string, x: number, y: number, size: number, color = TEXT, align: CanvasTextAlign = 'left', weight = 400) {
  ctx.fillStyle = color;
  ctx.textAlign = align;
  ctx.textBaseline = 'alphabetic';
  ctx.font = `${weight} ${Math.round(size)}px ${FONT}`;
  ctx.fillText(s, x, y);
}

export function drawUi(ctx: CanvasRenderingContext2D, W: number, H: number, s: UiState): Hit[] {
  const hits: Hit[] = [];
  if (s.screen === 'playing') return hits;

  if (s.screen === 'menu') {
    // 标题
    text(ctx, '鸭鸭鸭行动 3D', 48, 96, 44, ACCENT, 'left', 800);
    text(ctx, '搜刮 · 战斗 · 撤离', 50, 124, 16, DIM);

    // 配装选择（轻量版，军械库深度系统留待下一版）
    const kit = findLoadout(s.kit) ?? LOADOUTS[0];
    const cw = 118, ch = 50, gap = 10;
    LOADOUTS.forEach((l, i) => {
      const x = 48 + i * (cw + gap);
      const y = 148;
      const affordable = l.cost <= s.save.stash;
      const selected = l.id === kit.id;
      ctx.fillStyle = selected ? 'rgba(255,212,59,0.22)' : 'rgba(255,255,255,0.06)';
      rr(ctx, x, y, cw, ch, 10);
      ctx.fill();
      ctx.strokeStyle = selected ? ACCENT : EDGE;
      ctx.stroke();
      text(ctx, l.name, x + 10, y + 20, 16, affordable ? TEXT : DIM, 'left', 700);
      text(ctx, l.cost ? `¥${fmtMoney(l.cost)}` : '免费', x + 10, y + 42, 12, affordable ? DIM : '#ff9b8a');
      if (affordable) hits.push({ id: `kit:${l.id}`, x, y, w: cw, h: ch });
    });

    // 主按钮列
    const bw = 260, bh = 54, bgap = 13;
    let by = 226;
    btn(ctx, hits, 'deploy', 48, by, bw, bh, '开始行动', { accent: true, sub: `${kit.name} · ${getRaidMap(s.mapId).name}` });
    by += bh + bgap;
    btn(ctx, hits, 'training', 48, by, bw, bh, '教学训练', { sub: '不消耗资金' });
    by += bh + bgap;
    btn(ctx, hits, 'maps', 48, by, bw, bh, '选择战区', { sub: `当前：${getRaidMap(s.mapId).name}` });
    by += bh + bgap;
    btn(ctx, hits, 'help', 48, by, bw, bh, '操作说明');
    by += bh + bgap;
    btn(ctx, hits, 'mute', 48, by, bw, bh, s.save.muted ? '声音：关' : '声音：开', { sub: `余额 ¥${fmtMoney(s.save.stash)}` });
    return hits;
  }

  if (s.screen === 'maps') {
    panel(ctx, 36, 30, 476, H - 60);
    text(ctx, '选择战区', 60, 70, 26, ACCENT, 'left', 800);
    btn(ctx, hits, 'back', 368, 46, 116, 40, '返回');
    const rh = 62, gap = 9;
    RAID_MAPS.filter((m) => m.id !== 'vehicleRange').forEach((m, i) => {
      const y = 90 + i * (rh + gap);
      const unlocked = s.save.extracts >= m.requiredExtracts;
      const selected = m.id === s.mapId;
      ctx.fillStyle = selected ? 'rgba(255,212,59,0.2)' : 'rgba(255,255,255,0.06)';
      rr(ctx, 56, y, 436, rh, 10);
      ctx.fill();
      ctx.strokeStyle = selected ? ACCENT : EDGE;
      ctx.stroke();
      text(ctx, (selected ? '▸ ' : '') + m.name, 74, y + 27, 19, unlocked ? TEXT : DIM, 'left', 700);
      text(ctx, m.difficulty, 74, y + 50, 13, DIM);
      text(ctx, unlocked ? `撤离 ${m.requiredExtracts} 次` : `需正式撤离 ${m.requiredExtracts} 次`, 478, y + 38, 13, unlocked ? '#8dffbb' : '#ff9b8a', 'right');
      if (unlocked) hits.push({ id: `map:${m.id}`, x: 56, y, w: 436, h: rh });
    });
    return hits;
  }

  if (s.screen === 'help') {
    panel(ctx, W / 2 - 260, H / 2 - 200, 520, 400);
    text(ctx, '操作说明', W / 2, H / 2 - 158, 24, ACCENT, 'center', 800);
    const lines = [
      '左侧半屏拖动 —— 移动',
      '右侧半屏拖动 —— 瞄准（拉满开火）',
      '翻滚 / 换弹 / 治疗 / 投掷 按钮在右下',
      '靠近物资点出现「搜索」按钮',
      '找到撤离点后按住不动，读条完成即撤离',
      '倒计时结束未撤离 = 失踪（MIA）',
    ];
    lines.forEach((l, i) => text(ctx, l, W / 2, H / 2 - 108 + i * 34, 17, TEXT, 'center'));
    text(ctx, '— 轻触任意位置关闭 —', W / 2, H / 2 + 160, 14, DIM, 'center');
    hits.push({ id: 'closehelp', x: 0, y: 0, w: W, h: H });
    return hits;
  }

  if (s.screen === 'paused') {
    const pw = 420, ph = 300;
    const px = W / 2 - pw / 2, py = H / 2 - ph / 2;
    panel(ctx, px, py, pw, ph);
    text(ctx, '已暂停', W / 2, py + 52, 28, ACCENT, 'center', 800);
    text(ctx, `存活 ${fmtTime(s.stats.time)} · 击杀 ${s.stats.kills} · 物资 ¥${fmtMoney(s.stats.value)} · ${s.stats.items} 件`, W / 2, py + 86, 15, DIM, 'center');
    btn(ctx, hits, 'resume', px + 40, py + 110, pw - 80, 48, '继续');
    btn(ctx, hits, 'restart', px + 40, py + 168, pw - 80, 48, '重开本局');
    btn(ctx, hits, 'quit', px + 40, py + 226, pw - 80, 48, '退出到菜单');
    return hits;
  }

  // result
  const r = s.result;
  if (r) {
    const pw = 480, ph = 380;
    const px = W / 2 - pw / 2, py = H / 2 - ph / 2;
    panel(ctx, px, py, pw, ph);
    const titles = { extract: '撤离成功', dead: '阵亡', mia: '失踪（超时）' } as const;
    const colors = { extract: '#6dff9e', dead: '#ff7a6b', mia: '#ffcf33' } as const;
    const outcome = (r.outcome ?? 'dead') as keyof typeof titles;
    text(ctx, r.training ? `教学训练 · ${titles[outcome] ?? ''}` : (titles[outcome] ?? ''), W / 2, py + 56, 30, colors[outcome] ?? TEXT, 'center', 800);
    if (r.training) {
      text(ctx, r.outcome === 'extract' ? '训练完成' : '再试一次，熟悉操作', W / 2, py + 88, 15, DIM, 'center');
    } else {
      const rows: [string, string][] = [
        ['存活时间', fmtTime(r.time)],
        ['击杀', `${r.kills}`],
        ['带出物资', r.outcome === 'extract' ? `¥${fmtMoney(r.value)}` : '—'],
        ['本局得分', `${r.score}`],
        ['账户余额', `¥${fmtMoney(s.save.stash)}`],
      ];
      rows.forEach(([k, v], i) => {
        const y = py + 116 + i * 32;
        text(ctx, k, px + 60, y, 16, DIM);
        text(ctx, v, px + pw - 60, y, 17, TEXT, 'right', 700);
      });
      if (s.rank === 0) text(ctx, '★ 新纪录 #1', W / 2, py + ph - 120, 17, ACCENT, 'center', 800);
    }
    btn(ctx, hits, 'retry', px + 40, py + ph - 92, pw / 2 - 56, 50, '再来一局', { accent: true });
    btn(ctx, hits, 'menu', px + pw / 2 + 16, py + ph - 92, pw / 2 - 56, 50, '返回菜单');
  }
  return hits;
}

export function hitUi(hits: Hit[], x: number, y: number): string | null {
  for (let i = hits.length - 1; i >= 0; i--) {
    const h = hits[i];
    if (x >= h.x && x <= h.x + h.w && y >= h.y && y <= h.y + h.h) return h.id;
  }
  return null;
}
