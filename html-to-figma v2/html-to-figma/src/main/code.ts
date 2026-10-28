import type { ImportPayload, ImportReport, MainToUI } from '../shared/types';
import { parseUIMessage, safeText } from '../utils/validate';
import { Builder } from './builder';
import { Styles } from './styles';
import { describeError } from '../utils/net';
import { buildPrototype } from './prototype';
import { existingCounts, prepareVariables } from './variables';

figma.showUI(__html__, { width: 460, height: 780, themeColors: true });

const post = (m: MainToUI) => figma.ui.postMessage(m);
let active: { id: string; cancelled: boolean } | null = null;

async function availableFonts(): Promise<Record<string, string[]>> {
  const out: Record<string, string[]> = {};
  for (const f of await figma.listAvailableFontsAsync()) (out[f.fontName.family] ||= []).push(f.fontName.style);
  return out;
}

function countNodes(n: { children: unknown[] }): number {
  return 1 + (n.children as { children: unknown[] }[]).reduce((a, c) => a + countNodes(c), 0);
}

async function runImport(requestId: string, payload: ImportPayload): Promise<void> {
  const started = Date.now();
  const job = { id: requestId, cancelled: false };
  active = job;
  const report: ImportReport = {
    counts: { frames: 0, texts: 0, images: 0, svgs: 0, autoLayouts: 0, components: 0, instances: 0 },
    variables: { created: 0, bound: 0, reused: 0, failed: 0, modes: [] }, textStyles: 0,
    styles: { created: 0, applied: 0, reused: 0 }, prototype: { frames: 0, links: 0, found: 0, page: '' }, fonts: [],
    warnings: [...payload.warnings], cancelled: false, rootIds: [], durationMs: 0,
  };
  const total = payload.frames.reduce((a, f) => a + countNodes(f.ir), 0);
  const built: FrameNode[] = [];
  const builtSpecs: { spec: ImportPayload['frames'][number]; frame: FrameNode }[] = [];
  const extraPages: PageNode[] = [];
  try {
    post({ type: 'IMPORT_PROGRESS', requestId, stage: 'Preparing fonts and variables', done: 0, total });
    const avail = await availableFonts();
    const vars = await prepareVariables(payload.tokens, payload.config, payload.themes, report);
    let doneBase = 0;
    const styles = await Styles.prepare(payload.tokens, payload.config, report);
    const builder = new Builder(payload, avail, vars, styles, report, () => job.cancelled,
      (done) => post({ type: 'IMPORT_PROGRESS', requestId, stage: 'Building layers', done: doneBase + done, total }));
    await builder.prepare();

    // Canvas layout: one row per page, one column per size.
    const c = figma.viewport.center;
    const pageOrder: string[] = [];
    const rowKey = (f: ImportPayload['frames'][number]) => `${f.theme || ''}|${f.page}`;
    payload.frames.forEach((f) => { if (!pageOrder.includes(rowKey(f))) pageOrder.push(rowKey(f)); });
    const rowY = new Map<string, number>(); const rowH = new Map<string, number>();
    const cursorX = new Map<string, number>();
    let y = Math.round(c.y - 300);
    const startX = Math.round(c.x - 400);

    for (const page of pageOrder) {
      const frames = payload.frames.filter((f) => rowKey(f) === page);
      rowY.set(page, y);
      let x = startX, maxH = 0;
      for (const spec of frames) {
        if (job.cancelled) break;
        const root = await builder.buildRoot(spec.ir, spec.name, `${spec.pageId}|${spec.overlayId || ''}|${spec.width}`, spec.theme);
        const tm = spec.theme ? vars.modeIds.byTheme[spec.theme] : undefined;
        if (tm && vars.collection) { try { root.setExplicitVariableModeForCollection(vars.collection, tm); } catch (e) { report.warnings.push(`Could not set the "${spec.theme}" mode on a frame: ${e instanceof Error ? e.message : String(e)}`); } }
        root.x = x; root.y = y;
        figma.currentPage.appendChild(root);
        built.push(root); builtSpecs.push({ spec, frame: root });
        x += Math.round(root.width) + 120; maxH = Math.max(maxH, root.height);
        doneBase = builder.done; // progress is cumulative across frames
      }
      cursorX.set(page, x); rowH.set(page, maxH);
      y += Math.round(maxH) + 160;
      if (job.cancelled) break;
    }

    if (job.cancelled) {
      built.forEach((r) => r.remove()); report.cancelled = true;
      if (builder.compPage) builder.compPage.remove();
    } else {
      if (payload.config.prototype !== 'off' && builtSpecs.length > 1) {
        try { const pg = await buildPrototype(builtSpecs, payload.config.prototype, report); if (pg) extraPages.push(pg); }
        catch (e) { report.warnings.push(`Prototype page failed: ${e instanceof Error ? e.message : String(e)}`); }
      }
      builder.finalizeComponents();
      if (builder.compPage) report.warnings.push(`Components were placed on the "Components" page (${report.counts.components}); each place on the canvas now holds an instance.`);
      built.forEach((r) => report.rootIds.push(r.id));
      if (built.length) { figma.currentPage.selection = built; figma.viewport.scrollAndZoomIntoView(built); }
    }
    report.durationMs = Date.now() - started;
    post({ type: 'IMPORT_COMPLETE', requestId, report });
  } catch (e) {
    built.forEach((r) => { try { r.remove(); } catch { /* ignore */ } });
    post({ type: 'IMPORT_ERROR', requestId, message: safeText(e instanceof Error ? e.message : e, 500) });
  } finally {
    active = null;
  }
}

figma.ui.onmessage = async (raw: unknown) => {
  const msg = parseUIMessage(raw);
  if (!msg) return;
  switch (msg.type) {
    case 'GET_AVAILABLE_FONTS':
      post({ type: 'AVAILABLE_FONTS', fonts: await availableFonts() });
      break;
    case 'GET_VARIABLES':
      post({ type: 'VARIABLES_INFO', ...(await existingCounts()) });
      break;
    case 'FETCH_REQUEST': {
      try {
        const res = await fetch(msg.url, { headers: { Accept: msg.as === 'text' ? 'text/html,application/xhtml+xml,text/css,*/*;q=0.8' : '*/*', 'Accept-Language': 'en-US,en;q=0.9,fa;q=0.8' } });
        if (!res.ok) { post({ type: 'FETCH_RESPONSE', id: msg.id, ok: false, status: res.status, finalUrl: msg.url, error: `HTTP ${res.status}` }); break; }
        if (msg.as === 'text') post({ type: 'FETCH_RESPONSE', id: msg.id, ok: true, status: res.status, finalUrl: res.url || msg.url, text: await res.text() });
        else {
          const bytes = new Uint8Array(await res.arrayBuffer());
          if (bytes.length > 15_000_000) post({ type: 'FETCH_RESPONSE', id: msg.id, ok: false, status: 0, finalUrl: msg.url, error: 'File larger than 15 MB' });
          else post({ type: 'FETCH_RESPONSE', id: msg.id, ok: true, status: res.status, finalUrl: res.url || msg.url, bytes });
        }
      } catch (e) { post({ type: 'FETCH_RESPONSE', id: msg.id, ok: false, status: 0, finalUrl: msg.url, error: describeError(e) }); }
      break;
    }
    case 'CANCEL_IMPORT':
      if (active && active.id === msg.requestId) active.cancelled = true;
      break;
    case 'START_IMPORT':
      if (active) { post({ type: 'IMPORT_ERROR', requestId: msg.requestId, message: 'Another import is already running.' }); break; }
      await runImport(msg.requestId, msg.payload);
      break;
  }
};
