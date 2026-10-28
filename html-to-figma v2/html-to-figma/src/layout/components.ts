import type { IRNode } from '../shared/types';

function hash(s: string): string {
  let h = 5381;
  for (let i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) | 0;
  return (h >>> 0).toString(36);
}
const r2 = (n: number) => Math.round(n / 8) * 8; // coarse buckets: cards with slightly different text wrap still match

/** Bottom-up structural hash. Text content / image source are ignored (they become overrides). */
export function signatures(root: IRNode, memo: Map<IRNode, { sig: string; size: number }> = new Map()): Map<IRNode, { sig: string; size: number }> {
  const visit = (n: IRNode): { sig: string; size: number } => {
    const hit = memo.get(n); if (hit) return hit;
    const b = n.box;
    let sig: string; let size = 1;
    if (n.kind === 'text') {
      const s = n.text!.style;
      sig = 'T' + hash(JSON.stringify([s.family, s.size, s.weight, s.italic, s.align, s.lineHeight])); // color is an instance override
    } else if (n.kind === 'image') {
      sig = 'I' + hash(JSON.stringify([r2(n.rect.w), r2(n.rect.h), b.radius, b.border, n.fit]));
    } else if (n.kind === 'svg') {
      sig = 'S' + hash(n.svg || '');
    } else {
      const L = n.layout;
      const ls = L ? `${L.mode}${L.dir}${Math.round(L.gap / 4)}${Math.round(L.pad[0] / 4)},${Math.round(L.pad[3] / 4)}${L.main}${L.cross}` : '-';
      const kids = n.children.map(visit);
      size += kids.reduce((a, k) => a + k.size, 0);
      // Colors / opacity / background images are instance overrides, so they are not part of the structure.
      // Buttons / chips / tags are sized by their text, so their size is not part of the structure.
      const leafish = n.children.length > 0 && n.children.every((k) => k.kind === 'text' || k.kind === 'svg' || (k.kind === 'image' && k.rect.w <= 48));
      sig = 'F' + hash(JSON.stringify([b.radius, b.clip, leafish ? 0 : r2(n.rect.w), leafish ? 0 : r2(n.rect.h), ls, n.absolute ? 1 : 0]) + kids.map((k) => k.sig).join(','));
    }
    const out = { sig, size }; memo.set(n, out); return out;
  };
  visit(root);
  return memo;
}

export interface ComponentStats { masters: number; instances: number }

/**
 * Finds structurally identical frames anywhere in the document set (siblings, other rows, other pages,
 * other sections) and marks the first as master and the rest as instances. Outermost matches win, so a
 * repeated card does not also produce components for its inner parts.
 */
export function detectComponents(roots: IRNode[], min: number, keyPrefix = ''): ComponentStats {
  const st: ComponentStats = { masters: 0, instances: 0 };
  const memo = new Map<IRNode, { sig: string; size: number }>();
  roots.forEach((r) => signatures(r, memo));

  // Page-sized containers are layout, not reusable parts; shared small/medium parts (buttons, cards, sidebars) are.
  const MAX_SHARE = 0.3;
  const eligible = (n: IRNode, area: number) => {
    if (n.component || n.kind !== 'frame' || n.absolute || n.synthetic) return false;
    if (n.rect.w * n.rect.h > area * MAX_SHARE) return false;
    const m = memo.get(n)!;
    const visual = n.box.bg !== null || n.box.borderColor !== null || n.box.radius.some((r) => r > 0) || n.box.shadows.length > 0 || !!(n.box.layers && n.box.layers.length);
    // reusable parts are visible things (buttons, cards, chips) or reasonably rich blocks; bare layout wrappers are not
    return (visual && n.children.length >= 1 && m.size >= 2) || m.size >= 5;
  };
  const areaOf = (r: IRNode) => Math.max(1, r.rect.w * r.rect.h);

  // pass 1: count occurrences of every eligible signature
  const counts = new Map<string, number>();
  const sizeOfSig = new Map<string, number>();
  const count = (n: IRNode, area: number) => { if (eligible(n, area)) { const m = memo.get(n)!; counts.set(m.sig, (counts.get(m.sig) || 0) + 1); sizeOfSig.set(m.sig, m.size); } n.children.forEach((c) => count(c, area)); };
  roots.forEach((r) => count(r, areaOf(r)));
  // keep only the most valuable signatures: uses x richness. This stops every repeated wrapper from becoming a component.
  const MAX_COMPONENTS = 40;
  const ranked = [...counts.entries()].filter(([, c]) => c >= min)
    .map(([sig, c]) => ({ sig, score: c * Math.min(10, sizeOfSig.get(sig) || 1) })).sort((a, b) => b.score - a.score);
  const keep = new Set(ranked.slice(0, MAX_COMPONENTS).map((r) => r.sig));
  for (const sig of [...counts.keys()]) if (!keep.has(sig)) counts.set(sig, 0);

  // pass 2: top-down assignment; first occurrence = master; nested components are allowed (a card can contain a button component)
  const keys = new Map<string, string>();
  const assigned: IRNode[] = [];
  let seq = 0;
  const assign = (n: IRNode, area: number, isRoot: boolean) => {
    if (n.component) return;                    // already a tab-set component: its body is built from its own variants
    if (!isRoot && eligible(n, area)) {
      const s = memo.get(n)!.sig;
      if ((counts.get(s) || 0) >= min) {
        let key = keys.get(s);
        if (!key) { key = `${keyPrefix}c${++seq}`; keys.set(s, key); n.component = { key, role: 'master' }; }
        else n.component = { key, role: 'instance' };
        assigned.push(n);
      }
    }
    n.children.forEach((c) => assign(c, area, false));
  };
  roots.forEach((r) => assign(r, areaOf(r), true));

  // pass 3: a signature that lost members to an outer component may now occur fewer than `min` times
  const per = new Map<string, IRNode[]>();
  assigned.forEach((n) => { const g = per.get(n.component!.key); if (g) g.push(n); else per.set(n.component!.key, [n]); });
  for (const g of per.values()) {
    if (g.length >= min) { st.masters++; st.instances += g.length - 1; }
    else g.forEach((n) => { delete n.component; });
  }
  return st;
}
