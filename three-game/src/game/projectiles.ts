import type { ItemDef } from './data';

type Point = [number, number];

// The flight direction is local +X. Both renderers use the same centered outline.
const ellipse: Point[] = Array.from({ length: 24 }, (_, i) => {
  const angle = i / 24 * Math.PI * 2;
  return [Math.cos(angle) * .5, Math.sin(angle) * .5];
});

export const PROJECTILES = {
  star: { length: 17, width: 11, outline: [[.5, 0], [.10, .115], [0, .5], [-.10, .115], [-.5, 0], [-.10, -.115], [0, -.5], [.10, -.115]] },
  spindle: { length: 15, width: 5.8, outline: [[.5, 0], [.25, .33], [0, .5], [-.25, .33], [-.5, 0], [-.25, -.33], [0, -.5], [.25, -.33]] },
  needle: { length: 15, width: 3.1, outline: [[.5, 0], [.16, .5], [-.42, .32], [-.5, 0], [-.42, -.32], [.16, -.5]] },
  sphere: { length: 6.4, width: 6.4, outline: ellipse },
  oval: { length: 9.6, width: 6.4, outline: ellipse },
  grenade: { length: 13, width: 9, outline: [[.5, 0], [.25, .44], [-.34, .44], [-.34, .5], [-.5, .5], [-.5, -.5], [-.34, -.5], [-.34, -.44], [.25, -.44]] },
  drumGrenade: { length: 15, width: 10, outline: [[.5, .16], [.36, .32], [.05, .32], [.05, .42], [-.12, .5], [-.34, .5], [-.5, .29], [-.5, -.29], [-.34, -.5], [-.12, -.5], [.05, -.42], [.05, -.32], [.36, -.32], [.5, -.16]] },
  rocket: { length: 23, width: 12, outline: [[.5, 0], [.27, .34], [.02, .34], [-.09, .19], [-.27, .19], [-.46, .5], [-.5, .5], [-.43, 0], [-.5, -.5], [-.46, -.5], [-.27, -.19], [-.09, -.19], [.02, -.34], [.27, -.34]] },
  shell: { length: 19, width: 8, outline: [[.5, 0], [.12, .42], [-.21, .42], [-.28, .5], [-.37, .5], [-.37, .32], [-.5, .32], [-.5, -.32], [-.37, -.32], [-.37, -.5], [-.28, -.5], [-.21, -.42], [.12, -.42]] },
  bomb: { length: 16, width: 11, outline: [[.5, .16], [.31, .43], [.04, .5], [-.16, .32], [-.28, .19], [-.5, .46], [-.5, -.46], [-.28, -.19], [-.16, -.32], [.04, -.5], [.31, -.43], [.5, -.16]] },
} satisfies Record<string, { length: number; width: number; outline: Point[] }>;

export type ProjectileShape = keyof typeof PROJECTILES;
export const PROJECTILE_EDGE = '#bd4933';
export const PROJECTILE_CORE = '#fff0ad';
export const PROJECTILE_INNER = .76;

export interface ProjectileVisual {
  x: number; y: number; z?: number; vx: number; vy: number;
  ox?: number; oy?: number; w: number; crit?: boolean;
  shape: ProjectileShape;
  cargo?: ItemDef;
  color?: string;
}

export function projectileFrame(b: ProjectileVisual, zoom: number) {
  const profile = PROJECTILES[b.shape];
  const size = Math.min(1.45, Math.max(.8, b.w / 2.8, .95 / Math.max(.5, zoom))) * (b.crit ? 1.25 : 1);
  const trail = b.ox === undefined || b.oy === undefined ? 0
    : Math.min(Math.hypot(b.x - b.ox, b.y - b.oy), Math.hypot(b.vx, b.vy) * .014, b.crit ? 30 : 22);
  return { angle: Math.atan2(b.vy, b.vx), length: profile.length * size, width: profile.width * size, trail };
}
