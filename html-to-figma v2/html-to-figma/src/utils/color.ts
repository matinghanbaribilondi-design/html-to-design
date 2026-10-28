import type { RGBA } from '../shared/types';

const clamp = (n: number) => Math.min(1, Math.max(0, n));

/** Parses #hex, rgb()/rgba() (comma or space syntax) and "transparent". Returns null otherwise. */
export function parseColor(input: string): RGBA | null {
  const s = (input || '').trim().toLowerCase();
  if (!s) return null;
  if (s === 'transparent') return { r: 0, g: 0, b: 0, a: 0 };
  let m = s.match(/^#([0-9a-f]{3,8})$/);
  if (m) {
    let h = m[1];
    if (h.length === 3 || h.length === 4) h = h.split('').map((c) => c + c).join('');
    if (h.length === 6) h += 'ff';
    if (h.length !== 8) return null;
    const v = (i: number) => parseInt(h.slice(i, i + 2), 16) / 255;
    return { r: v(0), g: v(2), b: v(4), a: v(6) };
  }
  m = s.match(/^rgba?\(([^)]+)\)$/);
  if (m) {
    const parts = m[1].split(/[\s,/]+/).filter(Boolean);
    if (parts.length < 3) return null;
    const ch = (p: string) => (p.endsWith('%') ? parseFloat(p) / 100 : parseFloat(p) / 255);
    const a = parts[3] === undefined ? 1 : parts[3].endsWith('%') ? parseFloat(parts[3]) / 100 : parseFloat(parts[3]);
    const c = [ch(parts[0]), ch(parts[1]), ch(parts[2]), a];
    if (c.some((x) => Number.isNaN(x))) return null;
    return { r: clamp(c[0]), g: clamp(c[1]), b: clamp(c[2]), a: clamp(c[3]) };
  }
  return null;
}

const hex2 = (n: number) => Math.round(clamp(n) * 255).toString(16).padStart(2, '0');

/** Stable key / display string. Includes alpha only when < 1. */
export function toHex(c: RGBA): string {
  const base = `#${hex2(c.r)}${hex2(c.g)}${hex2(c.b)}`.toUpperCase();
  return c.a < 0.999 ? base + hex2(c.a).toUpperCase() : base;
}
