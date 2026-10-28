import type { Align, Dir, IRNode, LayoutInfo } from '../shared/types';
import { emptyBox, makeNode } from '../utils/ir';

export interface LayoutOptions {
  strategy: 'auto' | 'hybrid' | 'absolute';
  behavior: 'smart' | 'strict' | 'hybrid';
  mode: 'visual' | 'responsive' | 'components';
  convertFlexGrid: boolean;
  overlays: boolean;
  preserveSizing: boolean;
}

export interface LayoutStats { auto: number; none: number; lowConfidence: number; syntheticRows: number; notes: string[] }

export function toleranceFor(o: LayoutOptions): number {
  const base = o.behavior === 'strict' ? 1 : o.behavior === 'hybrid' ? 3 : 8;
  return o.strategy === 'hybrid' ? Math.min(base, 3) : base;
}

const NONE = (reason: string): LayoutInfo => ({
  mode: 'NONE', dir: 'VERTICAL', gap: 0, pad: [0, 0, 0, 0], main: 'MIN', cross: 'MIN',
  confidence: 'high', deviation: 0, hug: false, reason,
});

export function applyLayout(root: IRNode, o: LayoutOptions): LayoutStats {
  const st: LayoutStats = { auto: 0, none: 0, lowConfidence: 0, syntheticRows: 0, notes: [] };
  visit(root, o, st, true);
  return st;
}

function visit(n: IRNode, o: LayoutOptions, st: LayoutStats, isRoot: boolean): void {
  if (n.kind !== 'frame') return;
  if (!n.layout) decide(n, o, st, isRoot);
  for (const c of n.children) visit(c, o, st, false);
}

function isFlexOrGrid(n: IRNode): boolean {
  return /flex|grid/.test(n.hints.display);
}

function decide(n: IRNode, o: LayoutOptions, st: LayoutStats, isRoot: boolean): void {
  const flow = n.children.filter((c) => !c.absolute);
  const abs = n.children.filter((c) => c.absolute);
  const none = (why: string, note = false) => {
    n.layout = NONE(why); st.none++;
    if (note) st.notes.push(`"${n.name}": ${why}`);
  };
  if (o.strategy === 'absolute') return none('Preserve Position strategy');
  if (flow.length === 0) return none('no in-flow children');
  if (!o.convertFlexGrid && isFlexOrGrid(n)) return none('Flex/Grid conversion disabled', true);
  if (abs.length && !o.overlays) return none('contains absolutely positioned children and overlay preservation is off', true);

  const tol = toleranceFor(o);
  const w = n.rect.w, h = n.rect.h;
  const hint = { justify: n.hints.justify, align: n.hints.align };
  const ordById = new Map(n.children.map((c, i) => [c.id, i] as const)); // DOM / z paint order
  const rows = clusterRows(flow);
  const rowFirst = rows.length === 1 && flow.length > 1;
  const flexRow = /flex/.test(n.hints.display) && n.hints.flexDirection.startsWith('row');
  const order: Dir[] = rowFirst || flexRow ? ['HORIZONTAL', 'VERTICAL'] : ['VERTICAL', 'HORIZONTAL'];

  let res: { info: LayoutInfo; sorted: IRNode[] } | null = null;
  for (const d of order) { res = tryAxis(w, h, flow, d, hint, tol); if (res) break; }

  if (!res && rows.length > 1 && rows.some((r) => r.length > 1)) {
    // Grid / wrapped flex / mixed layout: vertical stack of horizontal rows.
    const rowNodes = rows.map((r, i) => (r.length === 1 ? r[0] : makeRow(r, i)));
    const outer = tryAxis(w, h, rowNodes, 'VERTICAL', { justify: 'normal', align: 'normal' }, tol);
    if (outer) {
      let ok = true;
      const built: IRNode[] = [];
      for (const rn of rowNodes) {
        if (rn.synthetic) {
          const inner = tryAxis(rn.rect.w, rn.rect.h, rn.children, 'HORIZONTAL',
            { justify: n.hints.justify, align: n.hints.align }, tol);
          if (!inner) { ok = false; break; }
          rn.layout = finalize(inner.info, o);
          rn.children = inner.sorted;
          built.push(rn);
        } else built.push(rn);
      }
      if (ok) {
        const synth = built.filter((b) => b.synthetic).length;
        st.syntheticRows += synth;
        res = { info: outer.info, sorted: built };
        st.notes.push(`"${n.name}": grid/wrapped layout rebuilt as ${synth} nested row frame(s)`);
      }
    }
  }

  if (!res) return none('layout could not be represented within tolerance; children keep absolute positions', true);

  n.layout = finalize(res.info, o);
  if (isRoot) n.layout.hug = false;
  n.children = mergeAbsolute(res.sorted, abs, ordById);
  st.auto++;
  if (res.info.confidence !== 'high') st.lowConfidence++;
  if (res.info.deviation > 1) st.notes.push(`"${n.name}": approximate Auto Layout (±${res.info.deviation.toFixed(1)}px)`);

  if (o.mode === 'responsive' && !n.layout.hug) markFill(n, res.sorted, n.layout);
}

/**
 * Flow children are ordered by position (that is what Auto Layout needs); absolutely positioned children do not take part
 * in the layout, so they are slotted back at their paint order. A background image must stay below the text it sits behind.
 */
function mergeAbsolute(flow: IRNode[], abs: IRNode[], ord: Map<string, number>): IRNode[] {
  if (!abs.length) return flow;
  const ordOf = (n: IRNode): number => {
    const o = ord.get(n.id); if (o !== undefined) return o;
    return n.children.length ? Math.min(...n.children.map(ordOf)) : 0;          // synthetic row: earliest member
  };
  const out = [...flow];
  for (const a of [...abs].sort((x, y) => (ord.get(x.id) ?? 0) - (ord.get(y.id) ?? 0))) {
    const ao = ord.get(a.id) ?? 0;
    let at = 0;
    for (let i = 0; i < out.length; i++) if (ordOf(out[i]) < ao) at = i + 1;
    out.splice(at, 0, a);
  }
  return out;
}

function finalize(info: LayoutInfo, o: LayoutOptions): LayoutInfo {
  return { ...info, hug: !o.preserveSizing };
}

function markFill(parent: IRNode, kids: IRNode[], L: LayoutInfo): void {
  const H = L.dir === 'HORIZONTAL';
  const [pt, pr, pb, pl] = L.pad;
  const availCross = (H ? parent.rect.h - pt - pb : parent.rect.w - pl - pr);
  for (const k of kids) {
    const crossSize = H ? k.rect.h : k.rect.w;
    const fillMain = k.hints.grow > 0;
    const fillCross = Math.abs(crossSize - availCross) <= 1.5 && kids.length >= 1 && availCross > 0;
    if (fillMain || fillCross) {
      k.fill = H ? { h: fillMain, v: fillCross } : { h: fillCross, v: fillMain };
    }
  }
}

/** Groups children whose vertical extents overlap into rows (top to bottom). */
export function clusterRows(kids: IRNode[]): IRNode[][] {
  const sorted = [...kids].sort((a, b) => a.rect.y - b.rect.y || a.rect.x - b.rect.x);
  const rows: IRNode[][] = [];
  let bottom = -Infinity;
  for (const k of sorted) {
    if (rows.length && k.rect.y < bottom - 1) {
      rows[rows.length - 1].push(k);
      bottom = Math.max(bottom, k.rect.y + k.rect.h);
    } else {
      rows.push([k]);
      bottom = k.rect.y + k.rect.h;
    }
  }
  return rows;
}

function makeRow(items: IRNode[], i: number): IRNode {
  const x0 = Math.min(...items.map((c) => c.rect.x));
  const y0 = Math.min(...items.map((c) => c.rect.y));
  const x1 = Math.max(...items.map((c) => c.rect.x + c.rect.w));
  const y1 = Math.max(...items.map((c) => c.rect.y + c.rect.h));
  return makeNode({
    kind: 'frame', name: `Row ${i + 1}`, tag: 'row', synthetic: true,
    rect: { x: x0, y: y0, w: x1 - x0, h: y1 - y0 }, box: emptyBox(),
    children: items.map((c) => ({ ...c, rect: { ...c.rect, x: c.rect.x - x0, y: c.rect.y - y0 } })),
  });
}

export function tryAxis(
  w: number, h: number, kids: IRNode[], dir: Dir,
  hint: { justify: string; align: string }, tol: number,
): { info: LayoutInfo; sorted: IRNode[] } | null {
  const H = dir === 'HORIZONTAL';
  const ms = (n: IRNode) => (H ? n.rect.x : n.rect.y);
  const msz = (n: IRNode) => (H ? n.rect.w : n.rect.h);
  const cs = (n: IRNode) => (H ? n.rect.y : n.rect.x);
  const csz = (n: IRNode) => (H ? n.rect.h : n.rect.w);
  const P = H ? w : h, C = H ? h : w;
  const sorted = [...kids].sort((a, b) => ms(a) - ms(b) || cs(a) - cs(b));
  const n = sorted.length;

  const gaps: number[] = [];
  for (let i = 1; i < n; i++) {
    const g = ms(sorted[i]) - (ms(sorted[i - 1]) + msz(sorted[i - 1]));
    if (g < -1.5) return null; // overlap along main axis
    gaps.push(Math.max(0, g));
  }

  let gap = 0;
  let main: LayoutInfo['main'] = 'MIN';
  const L = Math.max(0, ms(sorted[0]));
  const T = Math.max(0, P - (ms(sorted[n - 1]) + msz(sorted[n - 1])));
  let padMS = L, padME = 0;

  if (gaps.length) {
    const mn = Math.min(...gaps), mx = Math.max(...gaps);
    if (/space-between/.test(hint.justify) && n >= 2) {
      main = 'SPACE_BETWEEN'; gap = 0; padMS = L; padME = T;
    } else if (mx - mn > tol) return null;
    else gap = Math.round(gaps.reduce((a, b) => a + b, 0) / gaps.length);
  }
  if (main !== 'SPACE_BETWEEN') {
    if (Math.abs(L - T) <= 1.5 && L > 1 && /center/.test(hint.justify)) {
      main = 'CENTER'; padMS = padME = Math.round(Math.min(L, T));
    } else if (L <= T) { main = 'MIN'; padMS = L; padME = T; }
    else { main = 'MAX'; padMS = L; padME = T; }
  }

  const hintC: Align = /center/.test(hint.align) ? 'CENTER' : /(end|right)/.test(hint.align) ? 'MAX' : 'MIN';
  const cands: Align[] = [hintC, ...(['MIN', 'CENTER', 'MAX'] as Align[]).filter((a) => a !== hintC)];
  const starts = sorted.map(cs);
  const ends = sorted.map((k) => C - (cs(k) + csz(k)));

  for (const cross of cands) {
    let pS = 0, pE = 0;
    if (cross === 'MIN') { pS = Math.max(0, Math.min(...starts)); pE = Math.max(0, Math.min(...ends)); }
    else if (cross === 'MAX') { pE = Math.max(0, Math.min(...ends)); pS = Math.max(0, Math.min(...starts)); }
    else pS = pE = Math.max(0, Math.min(...starts, ...ends));
    const pad: [number, number, number, number] = H ? [pS, padME, pE, padMS] : [padMS, pE, padME, pS];
    const info: LayoutInfo = {
      mode: 'AUTO', dir, gap, pad: pad.map((v) => Math.round(v)) as LayoutInfo['pad'],
      main, cross, confidence: 'high', deviation: 0, hug: false,
    };
    const dev = deviation(info, sorted, w, h);
    if (dev <= tol) {
      info.deviation = Math.round(dev * 100) / 100;
      info.confidence = dev <= 1 ? 'high' : dev <= tol / 2 ? 'medium' : 'low';
      return { info, sorted };
    }
  }
  return null;
}

/** Simulates Figma's Auto Layout placement and returns the max px difference from the source geometry. */
export function deviation(info: LayoutInfo, sorted: IRNode[], w: number, h: number): number {
  const H = info.dir === 'HORIZONTAL';
  const P = H ? w : h, C = H ? h : w;
  const [pt, pr, pb, pl] = info.pad;
  const pMS = H ? pl : pt, pME = H ? pr : pb, pCS = H ? pt : pl, pCE = H ? pb : pr;
  const sizes = sorted.map((k) => (H ? k.rect.w : k.rect.h));
  const total = sizes.reduce((a, b) => a + b, 0);
  const n = sorted.length;
  let gap = info.gap, start: number;
  if (info.main === 'SPACE_BETWEEN' && n > 1) { gap = (P - pMS - pME - total) / (n - 1); start = pMS; }
  else {
    const used = total + gap * (n - 1);
    start = info.main === 'MIN' ? pMS : info.main === 'MAX' ? P - pME - used : pMS + (P - pMS - pME - used) / 2;
  }
  let dev = 0, pos = start;
  sorted.forEach((k, i) => {
    dev = Math.max(dev, Math.abs((H ? k.rect.x : k.rect.y) - pos));
    pos += sizes[i] + gap;
    const c = H ? k.rect.y : k.rect.x, cz = H ? k.rect.h : k.rect.w;
    const exp = info.cross === 'MIN' ? pCS : info.cross === 'MAX' ? C - pCE - cz : pCS + (C - pCS - pCE - cz) / 2;
    dev = Math.max(dev, Math.abs(c - exp));
  });
  return dev;
}
