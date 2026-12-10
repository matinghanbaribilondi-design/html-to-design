import type { IRNode, RGBA } from '../shared/types';
import { toHex } from '../utils/color';
import { walk } from '../utils/ir';

/**
 * Pairs two renders of the same page (primary theme vs alternate theme) node-by-node and records, for every
 * primary color, the alternate color it turns into. Returns false when the two trees do not line up.
 */
export function pairThemes(primary: IRNode, alt: IRNode, out: Map<string, Map<string, { c: RGBA; n: number }>>): boolean {
  const a: IRNode[] = [], b: IRNode[] = [];
  walk(primary, (n) => a.push(n)); walk(alt, (n) => b.push(n));
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) if (a[i].kind !== b[i].kind || a[i].tag !== b[i].tag) return false;
  const add = (x: RGBA | null | undefined, y: RGBA | null | undefined) => {
    if (!x || !y || x.a < 0.01) return;
    const k = toHex(x); const kk = toHex(y);
    let m = out.get(k); if (!m) { m = new Map(); out.set(k, m); }
    const e = m.get(kk); if (e) e.n++; else m.set(kk, { c: y, n: 1 });
  };
  for (let i = 0; i < a.length; i++) {
    add(a[i].box.bg, b[i].box.bg);
    add(a[i].box.borderColor, b[i].box.borderColor);
    if (a[i].text && b[i].text) add(a[i].text!.style.color, b[i].text!.style.color);
  }
  return true;
}

/** Most frequent alternate color for each primary color, excluding identity mappings. */
export function resolvePairs(m: Map<string, Map<string, { c: RGBA; n: number }>>): Map<string, RGBA> {
  const res = new Map<string, RGBA>();
  for (const [k, alts] of m) {
    let best: { c: RGBA; n: number } | null = null; let bestKey = '';
    for (const [kk, v] of alts) if (!best || v.n > best.n) { best = v; bestKey = kk; }
    if (alts.size === 1 && best && bestKey !== k) res.set(k, best.c);
  }
  return res;
}
