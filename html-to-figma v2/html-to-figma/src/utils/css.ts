import type { Shadow } from '../shared/types';
import { parseColor } from './color';

export function splitTopLevel(s: string, sep = ','): string[] {
  const out: string[] = [];
  let depth = 0, cur = '';
  for (const ch of s) {
    if (ch === '(') depth++;
    if (ch === ')') depth--;
    if (ch === sep && depth === 0) { out.push(cur.trim()); cur = ''; } else cur += ch;
  }
  if (cur.trim()) out.push(cur.trim());
  return out;
}

export function parsePx(v: string, fallback = 0): number {
  const n = parseFloat(v);
  return Number.isFinite(n) ? n : fallback;
}

/** Parses computed box-shadow. Both outer and inset shadows are retained. */
export function parseShadows(v: string): { shadows: Shadow[]; skipped: number } {
  const shadows: Shadow[] = [];
  let skipped = 0;
  if (!v || v === 'none') return { shadows, skipped };
  for (const part of splitTopLevel(v)) {
    const inset = /\binset\b/.test(part);
    const colorMatch = part.match(/rgba?\([^)]*\)|#[0-9a-fA-F]{3,8}/);
    const color = colorMatch ? parseColor(colorMatch[0]) : null;
    const nums = (colorMatch ? part.replace(colorMatch[0], '') : part).match(/-?\d*\.?\d+/g) || [];
    if (!color || nums.length < 2) { skipped++; continue; }
    const [x, y, blur = 0, spread = 0] = nums.map(Number);
    shadows.push({ x, y, blur, spread, color, ...(inset ? { inset: true } : {}) });
  }
  return { shadows, skipped };
}

export function parseFamilies(v: string): string[] {
  return splitTopLevel(v).map((f) => f.replace(/^["']|["']$/g, '').trim()).filter(Boolean);
}
