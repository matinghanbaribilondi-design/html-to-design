import { presentOverlay } from '../converter/overlays';
import { SelectionPicker } from './selection';
import { isHostSource } from './bridge';
import type { ComponentDef, FrameSpec, ImportConfig, ImportPayload, ImportReport, IRNode, MainToUI, RGBA, SizeSpec, TokenSet, UIToMain, VariableMode } from '../shared/types';
import { LIMITS } from '../shared/types';
import { Session, Detection, PageDef, OverlayDef } from '../parser/session';
import { loadAssets } from '../parser/assets';
import { prerender } from '../parser/prerender';
import { fetchHtml, inlineLinkedStyles, readLocalFiles, validateUrl, needsJavaScript } from '../parser/source';
import { analyze, layoutOptions } from '../converter/analyze';
import { applyLayout } from '../layout/infer';
import { pairThemes, resolvePairs } from '../converter/themes';
import { addStates, buildDefs, collectGroups, finalizeDefs, Group, sameStructure } from '../converter/componentdefs';
import { collectUsedFonts, findFamily, suggestReplacement, UsedFont } from '../fonts/fonts';
import { setTransport, NetResult } from '../utils/net';
import { walk } from '../utils/ir';
import { toHex } from '../utils/color';

type Stage = 'source' | 'options' | 'review' | 'done';
const $ = <T extends HTMLElement = HTMLElement>(s: string) => document.querySelector(s) as T;
const $$ = <T extends HTMLElement = HTMLElement>(s: string) => Array.from(document.querySelectorAll(s)) as T[];
const val = (id: string) => ($(`#${id}`) as HTMLInputElement).value;
const chk = (id: string) => ($(`#${id}`) as HTMLInputElement).checked;
const send = (m: UIToMain) => parent.postMessage({ pluginMessage: m }, '*');
const tick = () => new Promise<void>((r) => setTimeout(r, 0));
const el = <K extends keyof HTMLElementTagNameMap>(tag: K, cls = '', text = '') => { const e = document.createElement(tag); if (cls) e.className = cls; if (text) e.textContent = text; return e; };

const TYPE_NOTES = {
  design: 'Plain frames, text and images. Nothing is turned into components.',
  components: 'Repeated structures become components with properties: text layers, look variants (primary / secondary …) and interaction states (hover / active / focus / disabled) when the CSS defines them.',
};
const VAR_NOTES: Record<VariableMode, string> = {
  html: "Creates new variables from the page's colors, spacing, radius and font sizes.",
  figma: 'Binds layers to variables that already exist in this file when a value matches. Nothing new is created.',
  both: 'Uses matching variables from this file first and creates new ones only for values that have no match.',
};
const PRESETS: SizeSpec[] = [{ w: 1440, label: 'Desktop' }, { w: 1280, label: 'Desktop' }, { w: 1024, label: 'Tablet' }, { w: 768, label: 'Tablet' }, { w: 390, label: 'Mobile' }, { w: 375, label: 'Mobile' }];
interface SizeChip extends SizeSpec { key: string; on: boolean; custom: boolean }
interface FrameCtx { pageId: string; overlayId?: string; width: number; height?: number; theme?: string }
interface Prepared {
  payload: ImportPayload; defs: ComponentDef[]; groups: Group[]; excluded: Set<string>;
  fontRows: [string, ReturnType<typeof fontPicker>][]; stats: { assets: number; assetFails: number };
}

const state = {
  stage: 'source' as Stage,
  source: 'file' as ImportConfig['source'],
  importType: 'design' as ImportConfig['importType'],
  varMode: 'html' as VariableMode,
  fonts: {} as Record<string, string[]>,
  existing: { colorCount: 0, floatCount: 0 },
  sizes: PRESETS.map((p) => ({ ...p, key: `${p.w}x`, on: p.w === 1440, custom: false })) as SizeChip[],
  session: null as Session | null, detection: null as Detection | null,
  pagesOn: new Set<string>(), overlaysOn: new Set<string>(), themesOn: new Set<string>(),
  prepared: null as Prepared | null, notes: [] as string[],
  busy: false, cancelled: false, requestId: '',
  pending: null as { resolve: (r: ImportReport) => void; reject: (e: Error) => void } | null,
};

// ---------- network through the plugin main thread ----------
const netPending = new Map<string, (r: NetResult) => void>();
setTransport((url, as) => new Promise<NetResult>((resolve) => {
  const id = `net-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
  const t = setTimeout(() => { netPending.delete(id); resolve({ ok: false, status: 0, finalUrl: url, error: 'plugin network request timed out' }); }, 25000);
  netPending.set(id, (r) => { clearTimeout(t); resolve(r); });
  send({ type: 'FETCH_REQUEST', id, url, as });
}));

// ---------- helpers ----------
let lastActivity = '';
const setStatus = (m: string) => {
  $('#footerStatus').textContent = m;
  if (m === lastActivity) return; lastActivity = m;
  const log = $('#activityLog'); const row = el('li');
  row.append(el('time', '', new Date().toLocaleTimeString([], {hour12:false})), document.createTextNode(m));log.prepend(row);
  while (log.children.length > 60) log.lastElementChild?.remove();
  $('#activityCount').textContent = `${log.children.length} events`;
};
function notify(m: string) { const t = $('#toast'); t.textContent = m; t.classList.add('visible'); setStatus('Action required'); }
const clearNotice = () => $('#toast').classList.remove('visible');
function setProgress(f: number | null) { $('#progress').classList.toggle('visible', f !== null); if (f !== null) $('#progressBar').style.width = `${Math.round(Math.min(1, Math.max(0, f)) * 100)}%`; }
class Cancelled extends Error { constructor() { super('Cancelled'); } }
const checkCancel = () => { if (state.cancelled) throw new Cancelled(); };
const selectedSizes = () => state.sizes.filter((s) => s.on).sort((a, b) => b.w - a.w);

// ---------- searchable font picker ----------
let pickerSequence = 0;
function fontPicker(initial: string, onChange?: (v: string) => void): { el: HTMLElement; get: () => string; set: (v: string) => void } {
  const wrap = el('div', 'picker');
  const input = el('input', 'field') as HTMLInputElement;
  input.placeholder = 'Search fonts…'; input.setAttribute('aria-label', 'Search Figma fonts'); input.autocomplete = 'off';
  const list = el('ul', 'picker-list'); list.setAttribute('role', 'listbox');
  list.id=`font-options-${++pickerSequence}`;list.setAttribute('popover','manual');
  input.setAttribute('role','combobox');input.setAttribute('aria-autocomplete','list');input.setAttribute('aria-controls',list.id);input.setAttribute('aria-expanded','false');
  const place=()=>{const r=input.getBoundingClientRect(),below=innerHeight-r.bottom-10,above=r.top-10;const useAbove=below<180&&above>below;const height=Math.max(60,Math.min(220,useAbove?above:below));list.style.cssText=`position:fixed;inset:auto;margin:0;left:${Math.max(8,Math.min(r.left,innerWidth-r.width-8))}px;width:${Math.min(r.width,innerWidth-16)}px;max-height:${height}px;${useAbove?`bottom:${innerHeight-r.top+5}px`:`top:${r.bottom+5}px`}`;};
  const open=()=>{wrap.classList.add('open');place();if(!list.matches(':popover-open'))list.showPopover?.();input.setAttribute('aria-expanded','true');};
  const close=()=>{if(list.matches(':popover-open'))list.hidePopover?.();wrap.classList.remove('open');input.setAttribute('aria-expanded','false');input.removeAttribute('aria-activedescendant');};
  window.addEventListener('resize',()=>{if(wrap.classList.contains('open'))place();});
  window.addEventListener('scroll',event=>{if(wrap.classList.contains('open')&&event.target!==list){const r=input.getBoundingClientRect();if(r.bottom<=0||r.top>=innerHeight)close();else place();}},true);
  wrap.append(input, list);
  let value = initial; let hl = 0; let shown: string[] = [];
  input.value = value;
  const render = (q: string) => {
    list.textContent = '';
    const all = Object.keys(state.fonts); const ql = q.trim().toLowerCase();
    shown = (ql ? all.filter((f) => f.toLowerCase().includes(ql)).sort((a, b) => Number(!a.toLowerCase().startsWith(ql)) - Number(!b.toLowerCase().startsWith(ql)) || a.localeCompare(b)) : [...all].sort((a, b) => a.localeCompare(b))).slice(0, 80);
    if (!shown.length) { list.appendChild(el('li', 'none', all.length ? 'No matching font' : 'Fonts are still loading…')); return; }
    hl = 0;
    shown.forEach((f, i) => { const li = el('li', i === 0 ? 'hl' : '', f); li.setAttribute('role', 'option');li.id=`${list.id}-${i}`;li.setAttribute('aria-selected',String(i===0)); li.addEventListener('mousedown', (e) => { e.preventDefault(); pick(f); }); list.appendChild(li); });
  };
  const pick = (f: string) => { value = f; input.value = f; close(); onChange?.(f); };
  input.addEventListener('focus', () => { input.select(); render(''); open(); });
  input.addEventListener('input', () => { render(input.value); open(); });
  input.addEventListener('blur', () => { close(); const m = findFamily(state.fonts, input.value); if (m) { value = m; onChange?.(m); } input.value = value; });
  input.addEventListener('keydown', (e) => {
    const items = Array.from(list.querySelectorAll('li:not(.none)'));
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); hl = Math.min(items.length - 1, Math.max(0, hl + (e.key === 'ArrowDown' ? 1 : -1))); items.forEach((li, i) => {li.classList.toggle('hl', i === hl);li.setAttribute('aria-selected',String(i===hl));});if(items[hl])input.setAttribute('aria-activedescendant',items[hl].id); items[hl]?.scrollIntoView({ block: 'nearest' }); }
    else if (e.key === 'Enter') { e.preventDefault(); if (shown[hl]) pick(shown[hl]); input.blur(); }
    else if (e.key === 'Escape') { input.value = value; input.blur(); }
  });
  return { el: wrap, get: () => value, set: (v) => { value = v; input.value = v; } };
}
const fallbackPicker = fontPicker('Inter');
$('#fallbackPicker').appendChild(fallbackPicker.el);

function addMapRow(source = '', target = '') {
  const row = el('div', 'map-row');
  const input = el('input', 'field') as HTMLInputElement; input.placeholder = 'CSS font, e.g. Yekan Bakh'; input.value = source; input.setAttribute('aria-label', 'Detected font name');
  const arrow = el('span', 'arrow', '→'); arrow.style.paddingBottom = '0';
  const pk = fontPicker(target || 'Inter');
  const rm = el('button', 'remove-row', '×') as HTMLButtonElement; rm.type = 'button'; rm.title = 'Remove mapping'; rm.addEventListener('click', () => row.remove());
  (row as HTMLElement & { _pk?: typeof pk })._pk = pk;
  row.append(input, arrow, pk.el, rm); $('#mapRows').appendChild(row);
}
$('#addMap').addEventListener('click', () => addMapRow());
function manualMap(): Record<string, string> {
  const m: Record<string, string> = {};
  $$('#mapRows .map-row').forEach((r) => { const name = (r.querySelector('input') as HTMLInputElement).value.trim(); const to = (r as HTMLElement & { _pk?: { get(): string } })._pk?.get() || ''; if (name && to) m[name] = to; });
  return m;
}

// ---------- tabs / theme ----------
$$('.tab').forEach((b) => b.addEventListener('click', () => { $$('.tab').forEach((t) => t.classList.toggle('active', t === b)); $$('.panel').forEach((p) => p.classList.toggle('hidden', p.id !== `panel-${b.dataset.tab}`)); }));
$('#themeToggle').addEventListener('click', () => { const light = document.body.classList.toggle('light'); $('#themeToggle').textContent = light ? '☾' : '☼'; $('#themeToggle').title = light ? 'Switch to dark mode' : 'Switch to light mode'; });
$('#semanticLayers').addEventListener('change', () => { ($('#naming') as HTMLSelectElement).value = chk('semanticLayers') ? 'semantic' : 'original'; });
$('#naming').addEventListener('change', () => { ($('#semanticLayers') as HTMLInputElement).checked = val('naming') === 'semantic'; });

// ---------- stage machine ----------
function setStage(s: Stage) {
  state.stage = s; $('.app').classList.toggle('completed', s === 'done');
  (['source', 'options', 'review', 'done'] as Stage[]).forEach((k) => $(`#stage-${k}`).classList.toggle('hidden', k !== s));
  const order = ['source', 'options', 'review', 'done'];
  $$('#stepper li').forEach((li) => { const i = order.indexOf(li.dataset.s!); li.classList.toggle('on', li.dataset.s === s); li.classList.toggle('done', i < order.indexOf(s)); });
  updateButtons();
}
function framesCount(): number {
  const themes = Math.max(1, state.themesOn.size);
  return (state.pagesOn.size + state.overlaysOn.size) * selectedSizes().length * themes;
}
function updateButtons() {
  selectionPicker.refresh();
  const label = $('#importLabel'); const back = $('#backButton'); const nw = $('#newButton'); const sum = $('#summary');
  const btn = $('#importButton') as HTMLButtonElement;
  back.style.display = 'none'; nw.style.display = 'none'; sum.style.display = 'none';
  switch (state.stage) {
    case 'source': label.textContent = 'Load source'; break;
    case 'options': {
      const n = framesCount(); label.textContent = n ? 'Analyze' : 'Select a page and a size';
      sum.style.display = 'block'; sum.textContent = `${n} frames · ${state.pagesOn.size} pages + ${state.overlaysOn.size} dialog states · ${selectedSizes().length} viewport${selectedSizes().length===1?'':'s'}${state.themesOn.size>1?` · ${state.themesOn.size} themes`:''}`;
      back.style.display = 'block'; back.textContent = 'Change source'; btn.disabled = !n || state.busy; break;
    }
    case 'review': label.textContent = 'Generate in Figma'; back.style.display = 'block'; back.textContent = 'Back to options'; break;
    case 'done': label.textContent = 'Generate again'; back.style.display = 'block'; back.textContent = 'Edit options'; nw.style.display = 'block'; break;
  }
  if (state.stage !== 'options') btn.disabled = state.busy;
}
function setBusy(b: boolean, label?: string) {
  state.busy = b; $('.app').classList.toggle('busy', b);
  for(const id of ['choosePages','chooseDialogs','pagesAll','pagesNone','dialogsAll','dialogsNone'])(document.getElementById(id) as HTMLButtonElement).disabled=b;
  ($('#backButton') as HTMLButtonElement).disabled = b; ($('#newButton') as HTMLButtonElement).disabled = b;
  $('#cancelButton').style.display = b ? 'block' : 'none';
  if (b) { $('#importLabel').textContent = label || 'Working…'; ($('#importButton') as HTMLButtonElement).disabled = true; }
  else { setProgress(null); updateButtons(); }
}

// ---------- source ----------
function sourceKey(): string {
  if (state.source === 'url') return `u:${val('urlInput').trim()}`;
  if (state.source === 'html') { const h = val('htmlInput'); return `h:${h.length}:${h.slice(0, 80)}:${h.slice(-80)}`; }
  return 'f:' + Array.from(($('#fileInput') as HTMLInputElement).files || []).map((f) => `${f.name}:${f.size}`).join('|');
}
$$('.source-button').forEach((b) => b.addEventListener('click', () => {
  state.source = b.dataset.source as ImportConfig['source'];
  $$('.source-button').forEach((i) => i.classList.toggle('active', i === b));
  (['url', 'html', 'file'] as const).forEach((s) => $(`#source-${s}`).classList.toggle('hidden', s !== state.source));
  clearNotice();
}));
function showSelectedFiles(): void {
  const files = Array.from(($('#fileInput') as HTMLInputElement).files || []);
  const list = $('#fileList'); list.textContent = '';
  files.forEach((f) => {
    const row = el('li', 'file-item');
    const info = el('span', '', f.name); info.appendChild(el('small', '', `${(f.size / 1024).toFixed(0)} KB · Ready to import`));
    const remove = el('button', 'remove-row', '×'); remove.type = 'button'; remove.setAttribute('aria-label', `Remove ${f.name}`);
    remove.addEventListener('click', () => { if (state.busy) return; const transfer = new DataTransfer(); files.filter((x) => x !== f).forEach((x) => transfer.items.add(x)); ($('#fileInput') as HTMLInputElement).files = transfer.files; showSelectedFiles(); });
    row.append(el('span', 'file-symbol', '</>'), info, remove); list.appendChild(row);
  });
  $('#dropzone').classList.toggle('has-files', files.length > 0);
}
$('#fileInput').addEventListener('change', showSelectedFiles);
$('#browseFiles').addEventListener('click', () => { if (!state.busy) $('#fileInput').click(); });
let dragDepth = 0;
for (const event of ['dragenter', 'dragover', 'dragleave', 'drop']) document.addEventListener(event, (raw) => {
  const e = raw as DragEvent;
  if (!e.dataTransfer || !Array.from(e.dataTransfer.types).includes('Files')) return;
  e.preventDefault();
  if (state.busy) { e.dataTransfer.dropEffect = 'none'; return; }
  if (event === 'dragenter') { dragDepth++; $('#dropzone').classList.add('dragging'); }
  if (event === 'dragover') e.dataTransfer.dropEffect = 'copy';
  if (event === 'dragleave' && --dragDepth <= 0) $('#dropzone').classList.remove('dragging');
  if (event === 'drop') {
    dragDepth = 0; $('#dropzone').classList.remove('dragging');
    const files = Array.from(e.dataTransfer.files);
    const htmls = files.filter((f) => /\.html?$/i.test(f.name));
    if (htmls.length !== 1) { showError('Drop one HTML file together with its CSS, fonts and images.'); return; }
    if (htmls[0].size > LIMITS.maxHtmlBytes) { showError('The HTML file is larger than 80 MB.'); return; }
    const transfer = new DataTransfer(); files.forEach((f) => transfer.items.add(f));
    ($('#fileInput') as HTMLInputElement).files = transfer.files;
    if (state.stage !== 'source') { state.session?.close(); state.session = null; state.prepared = null; setStage('source'); }
    ($('.tab[data-tab="import"]') as HTMLButtonElement).click();
    ($('.source-button[data-source="file"]') as HTMLButtonElement).click();
    clearError(); showSelectedFiles();
  }
});

// ---------- options widgets ----------
$$('#typeSelect button').forEach((b) => b.addEventListener('click', () => { state.importType = b.dataset.type as ImportConfig['importType']; $$('#typeSelect button').forEach((i) => i.classList.toggle('active', i === b)); $('#typeNote').textContent = TYPE_NOTES[state.importType]; }));
$('#typeNote').textContent = TYPE_NOTES.design;
function refreshVarNote() {
  $('#varNote').textContent = VAR_NOTES[state.varMode] + (state.varMode === 'html' ? '' : ` This file has ${state.existing.colorCount} color and ${state.existing.floatCount} number variable(s).`);
}
$$('#varSelect button').forEach((b) => b.addEventListener('click', () => { state.varMode = b.dataset.v as VariableMode; $$('#varSelect button').forEach((i) => i.classList.toggle('active', i === b)); refreshVarNote(); }));
refreshVarNote();

function renderSizes() {
  const box = $('#sizeChips'); box.textContent = '';
  for (const s of state.sizes) {
    const c = el('button', `chip${s.on ? ' on' : ''}`) as HTMLButtonElement; c.type = 'button';
    c.append(document.createTextNode(`${s.w}${s.h ? '×' + s.h : ''}`)); if (s.label) c.append(el('small', '', s.label));
    c.setAttribute('aria-pressed', String(s.on));
    c.addEventListener('click', () => { s.on = !s.on; renderSizes(); updateButtons(); });
    if (s.custom) { const x = el('button', 'x', '×') as HTMLButtonElement; x.type = 'button'; x.title = 'Remove size'; x.addEventListener('click', (e) => { e.stopPropagation(); state.sizes = state.sizes.filter((z) => z !== s); renderSizes(); updateButtons(); }); c.appendChild(x); }
    box.appendChild(c);
  }
}
$('#addSize').addEventListener('click', () => {
  const w = Number(val('customW')), h = val('customH') ? Number(val('customH')) : undefined;
  if (!Number.isFinite(w) || w < 200 || w > 4000) { notify('Custom width must be between 200 and 4000 px.'); return; }
  if (h !== undefined && (!Number.isFinite(h) || h < 100 || h > 20000)) { notify('Custom height must be between 100 and 20000 px (or leave it empty).'); return; }
  const key = `${w}x${h || ''}`; const ex = state.sizes.find((s) => s.key === key);
  if (ex) ex.on = true; else state.sizes.push({ w, h, key, on: true, custom: true, label: 'Custom' });
  ($('#customW') as HTMLInputElement).value = ''; ($('#customH') as HTMLInputElement).value = ''; clearNotice(); renderSizes(); updateButtons();
});
renderSizes();

function checkList(box: HTMLElement, items: { id: string; text: string }[], on: Set<string>, defaultOn: (id: string) => boolean = () => true) {
  box.textContent = ''; on.clear(); items.forEach((i) => { if (defaultOn(i.id)) on.add(i.id); });
  for (const i of items) {
    const lab = el('label', 'checkbox-row'); const cb = el('input') as HTMLInputElement; cb.type = 'checkbox'; cb.checked = on.has(i.id); cb.dataset.id = i.id;
    cb.addEventListener('change', () => { if (cb.checked) on.add(i.id); else on.delete(i.id); updateButtons(); });
    lab.append(cb, document.createTextNode(i.text)); box.appendChild(lab);
  }
}
const selectionPicker = new SelectionPicker({
  items: kind => kind==='pages' ? (state.detection?.pages||[]).map(p=>({id:p.id,title:p.title,detail:[p.group,p.isDefault?'Default view':p.route].filter(Boolean).join(' · '),kind})) : (state.detection?.overlays||[]).map(o=>({id:o.id,title:o.title,detail:state.detection?.pages.find(p=>p.id===o.ownerPageId)?.title||'Page',kind})),
  selected: kind => kind==='pages'?state.pagesOn:state.overlaysOn,
  changed: ()=>updateButtons(),
  preview: item => {
    const session=state.session;if(!session)return null;
    const overlay=item.kind==='dialogs'?state.detection?.overlays.find(o=>o.id===item.id):null;
    const width=selectedSizes()[0]?.w||1440,height=selectedSizes()[0]?.h||900;
    try {
      session.applyTheme(null);session.setContext({pageId:overlay?.ownerPageId||item.id,overlayId:overlay?.id,width,height});
      return {html:'<!DOCTYPE html>'+session.doc.documentElement.outerHTML,width,height};
    } finally {session.showPage('base');session.applyTheme(null);}
  },
});

// ---------- config ----------
function readConfig(): ImportConfig {
  const themes = state.detection && state.detection.themes.length > 1 ? state.detection.themes.map((t) => t.name).filter((n) => state.themesOn.has(n)) : [];
  return {
    source: state.source, importType: state.importType, sizing: val('sizing') as ImportConfig['sizing'],
    overlayPresentation: (document.querySelector<HTMLInputElement>('input[name=dialogOutput]:checked')?.value||'viewport') as 'viewport'|'panel',
    sizes: selectedSizes().map(({ w, h, label }) => ({ w, h, label })), pages: [...state.pagesOn], overlays: [...state.overlaysOn],
    prototype: val('prototype') as ImportConfig['prototype'], styleMode: val('styleMode') as ImportConfig['styleMode'],
    layoutStrategy: val('layoutMode') as ImportConfig['layoutStrategy'], autoLayoutBehavior: val('autoLayout') as ImportConfig['autoLayoutBehavior'],
    convertFlexGrid: chk('convertFlex'), preserveSizing: chk('preserveSpacing'), absoluteOverlays: chk('absoluteOverlays'),
    naming: val('naming') as ImportConfig['naming'], includeAssets: chk('includeAssets'), extractTokens: chk('extractStyles'),
    variableMode: state.varMode, themes,
    createColorVariables: chk('createColorVars'), createSpacingVariables: chk('createSpacingVars'),
    collectionName: val('collectionName').trim() || 'Imported Website', variableNaming: val('variableNaming') as ImportConfig['variableNaming'],
    askFont: chk('askFont'), fallbackFont: fallbackPicker.get() || 'Inter', proxyTemplate: val('proxy').trim(), revealHidden: chk('revealHidden'), runScripts: chk('runScripts'), captureMotion: chk('captureMotion'),
  };
}

// ---------- tokens preview / report ----------
function tokenEl(swatch: string | null, name: string, value: string, sub: string): HTMLElement {
  const t = el('div', 'token'); const h = el('div', 'token-header');
  if (swatch) { const s = el('span', 'swatch'); s.style.background = swatch; h.appendChild(s); }
  h.appendChild(el('span', 'token-name', name)); t.append(h, el('div', 'token-value', value), el('div', 'token-sub', sub)); return t;
}
function renderTokens(t: TokenSet) {
  const src = $('#tokensSource'), inf = $('#tokensInferred'); src.textContent = ''; inf.textContent = '';
  const gS = el('div', 'token-grid'), gI = el('div', 'token-grid');
  t.colors.forEach((c) => { const hex = toHex(c.value); const alts = c.alts ? Object.entries(c.alts).map(([k, v]) => `${k} ${toHex(v)}`).join(' · ') : ''; (c.origin === 'source' ? gS : gI).appendChild(tokenEl(hex.slice(0, 7), c.name, hex, `${c.uses} use${c.uses === 1 ? '' : 's'}${c.sourceName ? ` · --${c.sourceName}` : ''}${alts ? ` · ${alts}` : ''}`)); });
  t.floats.forEach((f) => gI.appendChild(tokenEl(null, f.name, `${f.value}px`, `${f.uses} uses`)));
  t.textStyles.forEach((s) => gI.appendChild(tokenEl(null, s.name, s.family, `${s.uses} uses`)));
  src.appendChild(gS.childElementCount ? gS : el('div', 'empty', 'No colors match a CSS custom property.'));
  inf.appendChild(gI.childElementCount ? gI : el('div', 'empty', 'No repeated tokens found.'));
}
function kv(rows: [string, string | number][]): HTMLElement { const dl = el('dl', 'kv'); rows.forEach(([k, v]) => dl.append(el('dt', '', k), el('dd', '', String(v)))); return dl; }
function notesList(notes: string[], title: string): HTMLElement | null {
  const u = [...new Set(notes)]; if (!u.length) return null;
  const d = el('details', 'more'); d.appendChild(el('summary', '', `${u.length} ${title}`));
  const ul = el('ul'); ul.style.cssText = 'margin:6px 0 0;padding-left:16px;color:var(--muted);font-size:11px;max-height:160px;overflow:auto'; u.slice(0, 80).forEach((n) => ul.appendChild(el('li', '', n))); d.appendChild(ul); return d;
}
function renderDone(r: ImportReport) {
  const box = $('#doneNote'); box.textContent = '';
  box.appendChild(el('h3', '', r.cancelled ? 'Import cancelled' : 'Done — created in Figma'));
  if (!r.cancelled) {
    const rows: [string, string | number][] = [['Frames on canvas', r.rootIds.length], ['Layers (frame/text/image/vector)', `${r.counts.frames}/${r.counts.texts}/${r.counts.images}/${r.counts.svgs}`], ['Auto Layout frames', r.counts.autoLayouts], ['Components / instances', `${r.counts.components} / ${r.counts.instances}`], ['Variables created / reused / bound', `${r.variables.created} / ${r.variables.reused} / ${r.variables.bound}`]];
    if (r.variables.modes.length > 1) rows.push(['Variable modes', r.variables.modes.join(', ')]);
    if (r.variables.failed) rows.push(['Variable failures', r.variables.failed]);
    if (r.styles.created || r.styles.applied || r.styles.reused) rows.push(['Styles created / applied / reused', `${r.styles.created} / ${r.styles.applied} / ${r.styles.reused}`]);
    if (r.prototype.page) rows.push([`Prototype "${r.prototype.page}"`, `${r.prototype.links} of ${r.prototype.found} links wired`]);
    rows.push(['Time', `${(r.durationMs / 1000).toFixed(1)} s`]);
    box.appendChild(kv(rows));
  }
  const notes = [...r.fonts.filter((f) => f.source !== f.target || /approx|fell|failed|mapped/.test(f.reason)).map((f) => `Font "${f.source}" → "${f.target}" (${f.count}×): ${f.reason}`), ...r.warnings];
  const nl = notesList(notes, 'notes & limitations'); if (nl) box.appendChild(nl);
  box.appendChild(el('p', 'note', 'You can generate again, edit the options, or start a new source without closing the plugin.'));
}
function showError(msg: string) { const box = $('#report'); box.textContent = ''; box.className = 'report visible error'; box.append(el('h3', '', 'Something went wrong'), el('div', '', msg)); }
const clearError = () => $('#report').classList.remove('visible');

// ---------- stage 1 -> 2: load source ----------
async function acquire(cfg: ImportConfig): Promise<{ html: string; notes: string[] }> {
  if (cfg.source === 'url') {
    const url = val('urlInput').trim();
    if (!url) throw new Error('Enter a website URL first.');
    if (!validateUrl(url)) throw new Error('Please enter a valid URL beginning with https:// or http://.');
    setStatus('Fetching page…');
    const r = await fetchHtml(url, cfg.proxyTemplate);
    setStatus('Loading stylesheets…');
    const inl = await inlineLinkedStyles(r.html, r.finalUrl);
    const withBase = inl.html.replace(/<head([^>]*)>/i, `<head$1><base href="${r.finalUrl.replace(/"/g, '&quot;')}">`);
    return { html: withBase, notes: inl.failed ? [`${inl.failed} stylesheet(s) could not be downloaded; they still affect layout but theme/state detection may miss them.`] : [] };
  }
  if (cfg.source === 'html') {
    const html = val('htmlInput');
    if (!html.trim()) throw new Error('Paste HTML markup first.');
    if (html.length > LIMITS.maxHtmlBytes) throw new Error('The pasted HTML is larger than 80 MB.');
    return { html, notes: ['Pasted HTML: external CSS, fonts and images are only included if linked by absolute URL.'] };
  }
  const files = Array.from(($('#fileInput') as HTMLInputElement).files || []);
  if (!files.length) throw new Error('Select an HTML file first.');
  if (files.filter((f) => /\.html?$/i.test(f.name)).length !== 1) throw new Error('Choose exactly one HTML file with its companion assets.');
  return readLocalFiles(files);
}

async function loadSource() {
  clearNotice(); clearError(); state.cancelled = false; setBusy(true, 'Loading…');
  try {
    setProgress(0.1);
    const cfg0 = readConfig();
    const src = await acquire(cfg0); checkCancel(); state.notes = src.notes;
    if (needsJavaScript(src.html) && !cfg0.runScripts) {
      ($('#runScripts') as HTMLInputElement).checked = true;
      notify('This file builds its content with JavaScript. Enable rendering below, then load it again.');
      throw new Error('JavaScript application detected: the static HTML is empty. JavaScript rendering has been selected; press Load source again to capture the full page.');
    }
    if (cfg0.runScripts) {
      setStatus('Running the page in an isolated sandbox…'); setProgress(0.3);
      const pr = await prerender(src.html, selectedSizes()[0]?.w || 1440, cfg0.source === 'url', 25000, chk('capturePages'), (count, title) => setStatus(`Capturing app screen ${count}: ${title}`));
      checkCancel();
      if (needsJavaScript(pr.html)) throw new Error('The page scripts did not populate the application. Check that the file is self-contained; local script network calls are blocked. ' + pr.note);
      src.html = pr.html; state.notes.push(pr.note);
    }
    setStatus('Rendering page…'); setProgress(0.5);
    state.session?.close();
    state.session = await Session.open(src.html, selectedSizes()[0]?.w || 1440);
    checkCancel();
    state.session.setViewport(selectedSizes()[0]?.w || 1440);
    setStatus('Detecting pages, modals and color modes…'); setProgress(0.8);
    const d = state.detection = state.session.detect();
    state.session.enableStates();
    checkList($('#pageList'), d.pages.map((p: PageDef) => ({ id: p.id, text: p.title + (p.isDefault ? ' (default view)' : '') })), state.pagesOn);
    $('#pageCount').textContent = `${d.pages.length} detected`;
    checkList($('#overlayList'), d.overlays.map((o: OverlayDef) => ({ id: o.id, text: o.title })), state.overlaysOn);
    $('#overlayBox').classList.toggle('hidden', !d.overlays.length); $('#overlayCount').textContent = `${d.overlays.length} detected`;
    checkList($('#themeList'), d.themes.map((t) => ({ id: t.name, text: t.name + (t.primary ? ' (default look)' : ` — via ${t.method}`) })), state.themesOn, (id) => /^(dark|light)$/i.test(id) || d.themes.some((t) => t.primary && t.name === id));
    $('#themeBox').classList.toggle('hidden', d.themes.length < 2); $('#themeCount').textContent = `${d.themes.length} detected`;
    const bits = [`${d.pages.length} page(s)`]; if (d.overlays.length) bits.push(`${d.overlays.length} modal(s)`); if (d.themes.length > 1) bits.push(`${d.themes.length} color modes`);
    $('#sourceSummary').textContent = `Found: ${bits.join(' · ')}`;
    $('#jsHint').classList.toggle('hidden', !(d.jsHint.length && !cfg0.runScripts));
    if (d.jsHint.length) $('#jsHintText').textContent = `Parts of this page are built by JavaScript (${d.jsHint.map((x) => '#' + x).join(', ')} are empty without it), so they would import empty.`;
    if (!cfg0.runScripts && state.session.removedScripts && d.pages.length < 2) notify('This page relies on JavaScript; only its static HTML can be imported.');
    setStatus('Choose what to import'); setStage('options');
  } catch (e) { if (!(e instanceof Cancelled)) { showError(e instanceof Error ? e.message : String(e)); setStatus('Could not load the source'); } state.session?.close(); state.session = null; }
  finally { setBusy(false); }
}

// ---------- stage 2 -> 3: analyze ----------
async function analyzeAll() {
  clearNotice(); clearError(); state.cancelled = false; setBusy(true, 'Analyzing…');
  const session = state.session!; const det = state.detection!;
  try {
    const cfg = readConfig();
    const pages = det.pages.filter((p) => cfg.pages.includes(p.id));
    const overlays = det.overlays.filter((o) => cfg.overlays.includes(o.id));
    type Job = { pageId: string; title: string; label: string; overlay?: OverlayDef };
    const jobs: Job[] = [...pages.map((p) => ({ pageId: p.id, title: p.title, label: p.title })), ...overlays.map((o) => ({ pageId: o.ownerPageId, title: det.pages.find((p) => p.id === o.ownerPageId)?.title || 'Page', label: `${det.pages.find((p) => p.id === o.ownerPageId)?.title || 'Page'} · ${o.title}`, overlay: o }))];
    const multiTheme = det.themes.length > 1;
    const primary = multiTheme ? det.themes[0].name : '';
    const wantTheme = (n: string) => cfg.themes.includes(n);
    const themeOrder = multiTheme ? det.themes.filter((t) => wantTheme(t.name) || (t.primary && cfg.themes.some((n) => n !== primary))) : [{ name: '', primary: true, method: '' }];
    const modes = multiTheme && wantTheme(primary) && cfg.themes.length > 1;   // variable modes need the default look as the base
    const total = Math.max(1, jobs.length * cfg.sizes.length * themeOrder.length);

    const frames: FrameSpec[] = []; const ctxs: FrameCtx[] = []; const els: Map<string, Element>[] = [];
    const baseRoots = new Map<string, IRNode>(); const pairsBy = new Map<string, Map<string, Map<string, { c: RGBA; n: number }>>>();
    let cssVars: Record<string, string> = {}; const warnings = [...state.notes]; const refs = new Set<string>(); let pairFail = false, i = 0;

    for (const th of themeOrder) {

      for (const size of cfg.sizes) {
        for (const job of jobs) {
          checkCancel(); setStatus(`Measuring ${job.label} @ ${size.w}${th.name ? ' · ' + th.name : ''}…`); setProgress(0.02 + 0.45 * (i / total)); await tick();
          session.applyTheme(null); session.showPage(job.pageId); session.applyTheme(th.primary ? null : th.name); if (job.overlay) session.showOverlay(job.overlay.id);
          const ex = session.extract({ width: size.w, height: size.h, naming: cfg.naming, maxNodes: LIMITS.maxNodes, revealHidden: cfg.revealHidden });
          i++;
          if(job.overlay)presentOverlay(ex,session.overlayPanel(job.overlay.id),cfg.overlayPresentation||'viewport',size.w,size.h||900);
          if (ex.nodeCount === 0) { warnings.push(`"${job.label}" @ ${size.w} has no visible content and was skipped.`); continue; }
          if (!Object.keys(cssVars).length) cssVars = ex.cssVars;
          const key = `${job.pageId}|${job.overlay?.id || ''}|${size.w}|${size.h || ''}`;
          if (th.primary) baseRoots.set(key, ex.root);
          else if (modes) {
            const base = baseRoots.get(key); let m = pairsBy.get(th.name); if (!m) { m = new Map(); pairsBy.set(th.name, m); }
            if (!base || !pairThemes(base, ex.root, m)) pairFail = true;
          }
          if (!(multiTheme ? wantTheme(th.name) : true)) continue;     // extracted only to pair colors
          ex.assetRefs.forEach((r) => refs.add(r)); warnings.push(...ex.warnings.map((w) => `${job.label} @ ${size.w}${th.name ? ' · ' + th.name : ''}: ${w}`));
          const suffix = [cfg.sizes.length > 1 ? String(size.w) : '', multiTheme ? th.name : ''].filter(Boolean).join(' · ');
          const name = suffix ? `${job.label} · ${suffix}` : job.label; ex.root.name = name;
          frames.push({ group: det.pages.find((p) => p.id === job.pageId)?.group, order: det.pages.find((p) => p.id === job.pageId)?.order, sourceRoute: det.pages.find((p) => p.id === job.pageId)?.route, name, theme: multiTheme ? th.name : undefined, page: job.title, pageId: job.pageId, overlayId: job.overlay?.id, ownerPageId: job.pageId, width: size.w, ir: ex.root });
          ctxs.push({ pageId: job.pageId, overlayId: job.overlay?.id, width: size.w, height: size.h, theme: th.primary ? undefined : th.name }); els.push(ex.elOf);
          if (cfg.captureMotion && cfg.prototype !== 'off') {
            const motion = session.captureMotion({ width: size.w, height: size.h, naming: cfg.naming, maxNodes: LIMITS.maxNodes, revealHidden: false });
            if (motion) {
              const group = `${key}|${th.name}`;
              motion.frames.forEach((sample, index) => {
                sample.assetRefs.forEach((r) => refs.add(r));
                frames.push({ ...frames[frames.length - 1], name: `${name} · Motion ${index + 1}`, pageId: `${job.pageId}:motion:${index}`, ir: sample.root, motion: { group, index, duration: motion.duration / 2, loop: motion.loop } });
                ctxs.push({ pageId: job.pageId, overlayId: job.overlay?.id, width: size.w, height: size.h, theme: th.primary ? undefined : th.name }); els.push(sample.elOf);
              });
              warnings.push(`${name}: CSS animation sampled at three points; unsupported effects and JavaScript timelines may differ.`);
            }
          }
        }
      }
    }
    session.applyTheme(null); session.showPage('base');
    if (!frames.length) throw new Error('Nothing to import: the selection has no visible content. If the page is built with JavaScript, save the rendered HTML and import that.');
    if (pairFail) warnings.push('Some color modes had a different structure from the default look, so a few colors could not be paired.');

    let assets: ImportPayload['assets'] = {}; let assetFails = 0;
    if (cfg.includeAssets && refs.size) {
      setStatus(`Downloading ${refs.size} asset(s)…`);
      assets = await loadAssets([...refs], (d, t) => setProgress(0.5 + 0.1 * (d / t)), () => state.cancelled); checkCancel();
      assetFails = Object.values(assets).filter((a) => a.kind === 'error').length;
    }

    setStatus('Analyzing layout, components and tokens…'); setProgress(0.62); await tick();
    const roots = frames.map((f) => f.ir);
    // inner tab groups -> one component per tab set with a variant per tab (only when components are requested)
    const tabDefs: ComponentDef[] = []; const tabMasters = new Map<string, IRNode>();
    if (cfg.importType === 'components' && det.tabSets.length) {
      setStatus('Building tab components…'); setProgress(0.6); await tick();
      const bySize = new Map<string, ComponentDef>();
      for (let fi = 0; fi < frames.length; fi++) {
        for (const ts of det.tabSets) {
          const cont = session.tabContainer(ts.id); if (!cont) continue;
          let node: IRNode | null = null; walk(frames[fi].ir, (n) => { if (!node && els[fi].get(n.id) === cont) node = n; });
          if (!node) continue;
          const nd = node as IRNode; const c = ctxs[fi];
          const key = `${ts.id}|${c.width}|${c.theme || ''}`;
          let def = bySize.get(key);
          if (!def) {
            session.applyTheme(c.theme || null); session.setContext(c);
            const variants: ComponentDef['variants'] = [];
            for (let ti = 0; ti < ts.labels.length; ti++) {
              session.showTab(ts.id, ti);
              const ir = session.extractElementState(cont, null, cfg.naming);
              session.showTab(ts.id, null);
              if (!ir) continue; applyLayout(ir, layoutOptions(cfg));
              variants.push({ name: `Tab=${ts.labels[ti]}`, props: { Tab: ts.labels[ti] }, ir });
            }
            if (variants.length < 2) continue;
            def = { key: `ts-${key}`, name: `${ts.title} ${ts.id.slice(2)}`, texts: [], variantProps: ['Tab'], variants, uses: 1 };
            bySize.set(key, def); tabDefs.push(def); tabMasters.set(def.key, variants[0].ir);
          } else def.uses = (def.uses || 0) + 1;
          nd.component = { key: def.key, role: 'instance', variant: ts.labels[ts.defaultIndex] };
        }
      }
      session.applyTheme(null); session.showPage('base');
    }
    const alts: Record<string, Map<string, RGBA>> = {}; pairsBy.forEach((m, t) => { alts[t] = resolvePairs(m); });
    const a = analyze(roots, cfg, cssVars, modes ? alts : undefined, frames.map((f) => f.theme));
    renderTokens(a.tokens); warnings.push(...a.notes);

    // components: properties, looks, interaction states
    let defs: ComponentDef[] = []; let groups: Group[] = []; let stateCount = 0;
    if (cfg.importType === 'components' && a.components && a.components.masters) {
      groups = collectGroups(roots); defs = buildDefs(groups);
      const themeNames = [...new Set(frames.map((f) => f.theme ?? ''))];
      defs.forEach((d) => { const m = /^t(\d+)-/.exec(d.key); if (m && themeNames[Number(m[1])]) { const suffix = ` · ${themeNames[Number(m[1])]}`; d.name += suffix; d.variants.forEach((v) => { if (!d.variantProps.length) v.name = d.name; }); } });
      setStatus('Capturing component states (hover, active, focus, disabled)…'); setProgress(0.72); await tick();
      let tried = 0;
      for (const g of groups) {
        const def = defs.find((d) => d.key === g.key); if (!def || tried >= 25) continue;   // merged groups share their family's component
        checkCancel(); tried++;
        const m = g.members[0]; const elx = els[m.frame].get(m.node.id); if (!elx) continue;
        const c = ctxs[m.frame];
        session.applyTheme(c.theme || null); session.setContext(c);
        stateCount += await addStates(def, m.node, (st) => { const ir = session.extractElementState(elx, st, cfg.naming); if (ir) applyLayout(ir, layoutOptions(cfg)); return ir; });
        if (tried % 4 === 0) await tick();
      }
      session.applyTheme(null); session.showPage('base');
    }

    defs = [...tabDefs, ...defs];
    {
      const masters = new Map<string, IRNode>(tabMasters); groups.forEach((g) => masters.set(g.key, g.members[0].node));
      finalizeDefs(defs, masters);
    }

    // fonts
    const texts: { family: string; stack: string[]; weight: number; italic: boolean }[] = [];
    roots.forEach((r) => walk(r, (n: IRNode) => { if (n.kind === 'text' && n.text) texts.push(n.text.style); }));
    defs.forEach((d) => d.variants.forEach((v) => walk(v.ir, (n: IRNode) => { if (n.kind === 'text' && n.text) texts.push(n.text.style); })));
    const used = collectUsedFonts(texts); const manual = manualMap();
    const fontMap: Record<string, string> = {}; const missing: { font: UsedFont; suggestion: string }[] = [];
    for (const f of used) {
      const have = findFamily(state.fonts, f.family);
      if (manual[f.family]) fontMap[f.family] = manual[f.family]; else if (have) fontMap[f.family] = have;
      else { const s = suggestReplacement(f, state.fonts, cfg.fallbackFont); fontMap[f.family] = s.family; missing.push({ font: f, suggestion: s.family }); }
    }
    if (missing.length && !cfg.askFont) warnings.push(`${missing.length} font(s) were not available in Figma and were replaced automatically: ${missing.map((m) => `${m.font.family} → ${fontMap[m.font.family]}`).join(', ')}.`);
    const fontRows = cfg.askFont ? missing.map(({ font, suggestion }) => [font.family, fontPicker(suggestion)] as [string, ReturnType<typeof fontPicker>]) : [];
    const fontInfo = missing.filter(() => cfg.askFont).map((m) => m.font);

    const payload: ImportPayload = { frames, assets, config: cfg, fontMap, tokens: a.tokens, themes: modes ? { primary, all: det.themes.map((t) => t.name) } : null, components: defs, warnings };
    state.prepared = { payload, defs, groups, excluded: new Set(), fontRows, stats: { assets: refs.size, assetFails } };
    renderReview(state.prepared, a, fontInfo, stateCount);
    setStatus('Review, then generate'); setStage('review');
  } catch (e) { if (e instanceof Cancelled) setStatus('Cancelled'); else { showError(e instanceof Error ? e.message : String(e)); setStatus('Analysis failed'); } }
  finally { try { session.applyTheme(null); session.showPage('base'); } catch { /* ignore */ } setBusy(false); }
}

function renderReview(p: Prepared, a: ReturnType<typeof analyze>, missing: UsedFont[], stateCount: number) {
  const box = $('#reviewBody'); box.textContent = ''; const pl = p.payload; const cfg = pl.config;
  if(missing.length) box.appendChild(el('p','fidelity-note',`${missing.length} font family substitution(s). Editable text with replacement fonts is not pixel-identical; install or map the original families for a closer match.`));
  box.appendChild(el('div', 'rv-title', 'What will be created'));
  const rows: [string, string | number][] = [['Frames', pl.frames.length], ['Sizes', cfg.sizes.map((s) => s.w + (s.h ? '×' + s.h : '')).join(', ')]];
  if (pl.frames.some((f) => f.theme)) rows.push(['Color modes (full frames)', [...new Set(pl.frames.map((f) => f.theme))].join(', ')]);
  rows.push(['Auto Layout frames', a.layout.auto], ['Absolute-positioned groups', a.layout.none]);
  rows.push(['Variables', cfg.variableMode === 'figma' ? 'only from this file' : `${a.tokens.colors.length} color · ${a.tokens.floats.length} number${pl.themes ? ' · modes: ' + cfg.themes.join(', ') : ''}`]);
  rows.push(['Figma styles', cfg.styleMode === 'off' ? 'off' : `${cfg.styleMode} (${a.tokens.textStyles.length} text, ${a.tokens.effects.length} effect)`]);
  rows.push(['Prototype', cfg.prototype === 'off' ? 'off' : cfg.prototype === 'flat' ? 'separate page, design only' : 'separate page, with components']);
  rows.push(['Assets', `${p.stats.assets - p.stats.assetFails} of ${p.stats.assets} downloaded`]);
  box.appendChild(kv(rows));

  if (cfg.importType === 'components') {
    box.appendChild(el('div', 'rv-title', 'Components')).appendChild(el('span', '', p.defs.length ? `${p.defs.length} found · ${stateCount} state variant(s)` : 'none found'));
    const list = el('div', 'check-list');
    p.defs.forEach((d) => {
      const lab = el('label', 'checkbox-row'); const cb = el('input') as HTMLInputElement; cb.type = 'checkbox'; cb.checked = true;
      cb.addEventListener('change', () => { if (cb.checked) p.excluded.delete(d.key); else p.excluded.add(d.key); });
      const states = d.variantProps.includes('State') ? ' · states' : ''; const tabs = d.variantProps.includes('Tab') ? ` · ${d.variants.length} tabs` : ''; const looks = d.variantProps.includes('Variant') ? ` · ${d.variants.filter((v) => v.props.State === undefined || v.props.State === 'Default').length} looks` : '';
      lab.append(cb, document.createTextNode(`[${d.category || 'Component'}] ${d.name} — ${d.uses ?? 0} uses${looks}${tabs}${states}${d.texts.length ? ` · ${d.texts.length} text props` : ''}`)); list.appendChild(lab);
    });
    box.appendChild(list);
    if (!p.defs.length) box.appendChild(el('p', 'note', 'No repeated identical structures were found, so nothing becomes a component.'));
  }

  if (p.fontRows.length) {
    box.appendChild(el('div', 'rv-title', 'Fonts not available in Figma'));
    box.appendChild(el('p', 'note', 'Search any Figma font as a replacement. Replacing fonts can change text widths and line breaks.'));
    p.fontRows.forEach(([family, pk], i) => { const w = el('div'); w.style.marginBottom = '10px'; w.append(el('div', 'label', family), el('div', 'font-status missing', `${missing[i]?.nodes ?? 0} text layer(s)`), pk.el); box.appendChild(w); });
  }
  const nl = notesList(pl.warnings, 'notes & limitations'); if (nl) box.appendChild(nl);
}

// ---------- stage 3 -> 4: generate ----------
async function generate() {
  const p = state.prepared; if (!p) return;
  clearNotice(); clearError(); state.cancelled = false; setBusy(true, 'Generating…');
  try {
    const fontMap = { ...p.payload.fontMap }; p.fontRows.forEach(([f, pk]) => { fontMap[f] = pk.get(); });
    const payload: ImportPayload = { ...p.payload, fontMap, components: p.defs.filter((d) => !p.excluded.has(d.key)) };
    setStatus('Building layers in Figma…'); setProgress(0.05);
    state.requestId = `imp-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    const done = new Promise<ImportReport>((resolve, reject) => { state.pending = { resolve, reject }; });
    send({ type: 'START_IMPORT', requestId: state.requestId, payload });
    const report = await done;
    renderDone(report); setStatus(report.cancelled ? 'Cancelled' : `Done — ${report.rootIds.length} frame(s) created`); setStage('done');
  } catch (e) { if (!(e instanceof Cancelled)) { showError(e instanceof Error ? e.message : String(e)); setStatus('Import failed'); } }
  finally { state.pending = null; setBusy(false); }
}

// ---------- buttons ----------
$('#importButton').addEventListener('click', () => {
  if (state.busy) return;
  if (state.stage === 'source') void loadSource();
  else if (state.stage === 'options') void analyzeAll();
  else void generate();
});
$('#jsRetry').addEventListener('click', () => { if (state.busy) return; ($('#runScripts') as HTMLInputElement).checked = true; state.session?.close(); state.session = null; void loadSource(); });
$('#backButton').addEventListener('click', () => {
  if (state.busy) return; clearNotice(); clearError();
  if (state.stage === 'options') { state.session?.close(); state.session = null; setStage('source'); }
  else setStage('options');
});
$('#newButton').addEventListener('click', () => { if (state.busy) return; state.session?.close(); state.session = null; state.prepared = null; clearError(); setStage('source'); });
$('#cancelButton').addEventListener('click', () => { state.cancelled = true; setStatus('Cancelling…'); if (state.requestId) send({ type: 'CANCEL_IMPORT', requestId: state.requestId }); });

// ---------- messages from plugin ----------
window.onmessage = (e: MessageEvent) => {
  // Figma Desktop relays plugin messages with a null source. Child preview windows
  // have a real WindowProxy and must still be rejected.
  if (!isHostSource(e.source, parent)) return;
  const m = e.data && (e.data.pluginMessage as MainToUI | undefined);
  if (!m || typeof m.type !== 'string') return;
  switch (m.type) {
    case 'AVAILABLE_FONTS': state.fonts = m.fonts; $('#fontCount').textContent = `${Object.keys(m.fonts).length} Figma families`; fallbackPicker.set(findFamily(m.fonts, 'Inter') || Object.keys(m.fonts)[0] || 'Inter'); break;
    case 'VARIABLES_INFO':
      state.existing = { colorCount: m.colorCount, floatCount: m.floatCount };
      $('#existingVars').textContent = `This file has ${m.colorCount} color and ${m.floatCount} number variable(s) in ${m.collections.length} collection(s)${m.collections.length ? `: ${m.collections.slice(0, 4).join(', ')}${m.collections.length > 4 ? '…' : ''}` : ''}.`;
      refreshVarNote(); break;
    case 'FETCH_RESPONSE': { const cb = netPending.get(m.id); if (cb) { netPending.delete(m.id); cb(m); } break; }
    case 'IMPORT_PROGRESS': if (m.requestId === state.requestId) { setProgress(0.05 + 0.95 * (m.total ? m.done / m.total : 0)); setStatus(`${m.stage}… ${m.done}/${m.total}`); } break;
    case 'IMPORT_COMPLETE': if (m.requestId === state.requestId) state.pending?.resolve(m.report); break;
    case 'IMPORT_ERROR': if (m.requestId === state.requestId) state.pending?.reject(new Error(m.message)); break;
  }
};

send({ type: 'GET_AVAILABLE_FONTS' });
send({ type: 'GET_VARIABLES' });
setStage('source');
