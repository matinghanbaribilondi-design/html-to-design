import { trackCreated } from './journal';
import type { FrameSpec, ImportConfig, ImportReport, IRNode } from '../shared/types';

type Built = { spec: FrameSpec; frame: FrameNode };
const errMsg = (e: unknown) => (e instanceof Error ? e.message : String(e));

export interface Walkable { children?: readonly Walkable[] }
export interface LinkHit<N> { node: N; link: NonNullable<IRNode['link']> }

/**
 * Pairs the source tree with a built Figma tree by child index and returns every node that carries a link.
 * Source structure is used (not Figma node ids) because converting frames into components changes node ids.
 */
export function collectLinks<N extends Walkable>(ir: IRNode, node: N, out: LinkHit<N>[] = []): LinkHit<N>[] {
  if (ir.link) out.push({ node, link: ir.link });
  const kids = node.children;
  if (kids && kids.length === ir.children.length) for (let i = 0; i < kids.length; i++) collectLinks(ir.children[i], kids[i] as N, out);
  return out;
}

/**
 * Creates a "Prototype" page with copies of the imported frames, wired with click interactions found in the source
 * (tabs / nav items -> pages, buttons -> modals, close buttons -> Back).
 *  flat       - copies are detached from components: a pure design prototype
 *  components - copies keep their component instances
 */
export async function buildPrototype(built: Built[], mode: ImportConfig['prototype'], report: ImportReport): Promise<PageNode | null> {
  const page = trackCreated(figma.createPage());
  page.name = mode === 'flat' ? 'Prototype' : 'Prototype (components)';
  const pageFrames = new Map<string, FrameNode>(); const overlayFrames = new Map<string, FrameNode>();
  const pending: { node: SceneNode; link: NonNullable<IRNode['link']>; width: number }[] = [];

  const widths = [...new Set(built.map((b) => b.spec.width))].sort((a, b) => b - a);
  const rowY = new Map<number, number>(); const cursor = new Map<number, number>(); let y = 0;
  for (const w of widths) { rowY.set(w, y); cursor.set(w, 0); y += Math.max(...built.filter((b) => b.spec.width === w).map((b) => b.frame.height)) + 200; }

  // Only the first theme of each page takes part in the prototype (themes are alternative looks, not screens).
  const seen = new Set<string>();
  const motionGroups = new Map<string, { spec: FrameSpec; frame: FrameNode }[]>();
  for (const b of built) {
    const key = `${b.spec.pageId}|${b.spec.overlayId || ''}|${b.spec.width}`;
    if (seen.has(key)) continue; seen.add(key);
    const cl = trackCreated(b.frame.clone());
    page.appendChild(cl);
    if (mode === 'flat') {
      let guard = 0, inst: SceneNode | null;
      while (guard++ < 5000 && (inst = cl.findOne((n) => n.type === 'INSTANCE'))) { try { (inst as InstanceNode).detachInstance(); } catch (e) { report.warnings.push(`Could not detach an instance for the prototype: ${errMsg(e)}`); break; } }
    }
    if (b.spec.motion) { const group = motionGroups.get(b.spec.motion.group) || []; group.push({ spec: b.spec, frame: cl }); motionGroups.set(b.spec.motion.group, group); }
    const w = b.spec.width;
    cl.x = cursor.get(w)!; cl.y = rowY.get(w)!; cursor.set(w, cl.x + Math.round(cl.width) + 160);
    cl.name = b.spec.overlayId ? b.spec.name : b.spec.name;
    if (b.spec.overlayId) overlayFrames.set(`${b.spec.overlayId}|${w}`, cl); else pageFrames.set(`${b.spec.pageId}|${w}`, cl);
    for (const h of collectLinks(b.spec.ir, cl as unknown as Walkable & SceneNode)) if (h.link.kind !== 'variant') pending.push({ node: h.node, link: h.link, width: w });
  }

  for (const group of motionGroups.values()) {
    group.sort((a, b) => a.spec.motion!.index - b.spec.motion!.index);
    for (let i = 0; i < group.length; i++) {
      const current = group[i]; const next = group[i + 1] || (current.spec.motion!.loop ? group[0] : null);
      if (!next) continue;
      await current.frame.setReactionsAsync([{ trigger: { type: 'AFTER_TIMEOUT', timeout: 0.01 }, actions: [{ type: 'NODE', destinationId: next.frame.id, navigation: 'NAVIGATE', transition: { type: 'SMART_ANIMATE', easing: { type: 'LINEAR' }, duration: i === group.length - 1 ? 0.01 : current.spec.motion!.duration }, resetVideoPosition: false }] }]);
    }
  }
  let wired = 0, failed = 0, firstErr = '';
  for (const p of pending) {
    try {
      let action: Action | null = null;
      if (p.link.kind === 'close') action = { type: 'CLOSE' };
      else {
        const dest = p.link.kind === 'page' ? pageFrames.get(`${p.link.target}|${p.width}`) : overlayFrames.get(`${p.link.target}|${p.width}`);
        if (dest) action = { type: 'NODE', destinationId: dest.id, navigation: p.link.kind === 'overlay' ? 'OVERLAY' : 'NAVIGATE', transition: p.link.kind === 'overlay' ? { type: 'DISSOLVE', easing: { type: 'EASE_OUT' }, duration: 0.2 } : { type: 'SMART_ANIMATE', easing: { type: 'EASE_IN_AND_OUT' }, duration: 0.3 }, resetVideoPosition: false };
      }
      if (!action) continue;
      await (p.node as FrameNode).setReactionsAsync([{ actions: [action], trigger: { type: 'ON_CLICK' } }]);
      wired++;
    } catch (e) { failed++; if (!firstErr) firstErr = errMsg(e); }
  }
  if (failed) report.warnings.push(`${failed} interaction(s) could not be added (${firstErr}).`);
  const first = [...pageFrames.values()][0];
  try { page.flowStartingPoints = [...(first ? [{ nodeId: first.id, name: 'Start' }] : []), ...[...motionGroups.values()].map((g) => ({ nodeId: g[0].frame.id, name: `${g[0].frame.name} · Play motion` }))]; } catch { /* optional */ }
  report.prototype = { frames: seen.size, links: wired, found: pending.length, page: page.name };
  if (!wired && !motionGroups.size) report.warnings.push(`Prototype page created with ${pending.length} candidate link(s) but none could be connected. Links are inferred only from in-page navigation (tabs, #anchors, data-tab, modal buttons); ordinary links to other URLs are not followed.`);
  return page;
}
