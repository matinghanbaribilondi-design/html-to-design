import type { ExtractOptions, ExtractResult } from './extract';
import { extractElementFromDoc, extractFromDoc } from './extract';
import type { IRNode } from '../shared/types';
import { sanitizeHtml } from './source';
import { parseColor } from '../utils/color';

export interface PageDef { id: string; title: string; isDefault: boolean; group?: string; route?: string; order?: number }
export interface ThemeInfo { name: string; primary: boolean; method: string }
export interface OverlayDef { id: string; title: string; ownerPageId: string }
export interface TabSetDef { id: string; title: string; labels: string[]; defaultIndex: number }
export interface Detection { jsHint: string[]; pages: PageDef[]; overlays: OverlayDef[]; themes: ThemeInfo[]; tabSets: TabSetDef[]; notes: string[] }

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const SKIP = new Set(['script', 'style', 'link', 'meta', 'noscript', 'head', 'template', 'title', 'base']);
const GENERIC_CLASS = /^(hidden|hide|show|shown|active|is-active|current|selected|open|visible|d-none|d-block|fade|in)$/i;

const toTitle = (s: string) => s.replace(/^(panel|page|view|tab|screen|section)[-_]?/i, '').replace(/[-_]+/g, ' ').replace(/([a-z])([A-Z])/g, '$1 $2').replace(/\b\w/g, (c) => c.toUpperCase()).trim();

function lum(c: { r: number; g: number; b: number }): number { return 0.2126 * c.r + 0.7152 * c.g + 0.0722 * c.b; }

/**
 * One hidden, script-less iframe per source. The page is loaded once; pages, themes and viewport sizes are switched by
 * mutating the live DOM and re-measuring, which is far cheaper than reloading for every combination.
 */
export class Session {
  private pages = new Map<string, { el: Element; vis: Element; display: string }>();
  private styleBackup: { el: HTMLElement; display: string; prio: string; hidden: string | null }[] = [];
  private themeBackup: (() => void)[] = [];
  private detection: Detection | null = null;
  private overlays = new Map<string, { el: Element; owner: string }>();
  private overlayUndo: (() => void)[] = [];
  private pageTokens = new Map<string, string>(); // token -> page id
  private overlayTokens = new Map<string, string>(); // token -> overlay id
  private pageTitles = new Map<string, string>(); // lowercase title -> page id
  removedScripts = 0;
  scriptText = '';
  private tabSets = new Map<string, { container: Element; members: { el: Element; label: string; display: string }[]; visible: number; title: string }>();
  private tabUndo: (() => void)[] = [];
  private tabTokens = new Map<string, string>(); // member id token -> tab label
  private prep: (() => void)[] = [];
  private vh = 900;

  private constructor(private iframe: HTMLIFrameElement, public doc: Document, public win: Window) {}

  static async open(html: string, width: number): Promise<Session> {
    const clean = sanitizeHtml(html);
    const iframe = document.createElement('iframe');
    iframe.setAttribute('sandbox', 'allow-same-origin'); // scripts never execute
    iframe.setAttribute('scrolling', 'no');
    iframe.style.cssText = `position:fixed;left:-100000px;top:0;width:${width}px;height:900px;border:0;visibility:hidden`;
    iframe.srcdoc = clean.html;
    const loaded = new Promise<void>((res) => { iframe.onload = () => res(); });
    document.body.appendChild(iframe);
    await Promise.race([loaded, sleep(40000)]); // saved pages with inlined images can be tens of MB
    const doc = iframe.contentDocument, win = iframe.contentWindow;
    if (!doc || !doc.body || !win) { iframe.remove(); throw new Error('The page could not be rendered for measurement.'); }
    try { await Promise.race([doc.fonts ? doc.fonts.ready : Promise.resolve(), sleep(4000)]); } catch { /* ignore */ }
    const pending = Array.from(doc.images).filter((i) => !i.complete).map((i) => new Promise<void>((r) => { i.onload = i.onerror = () => r(); }));
    if (pending.length) await Promise.race([Promise.all(pending), sleep(6000)]);
    // Preserve infinite-animation identity before the global freeze changes computed styles.
    const infinite = Array.from(doc.querySelectorAll('*')).filter((e) => /infinite/.test(win.getComputedStyle(e).animationIterationCount));
    const resting = doc.createElement('style'); resting.id = 'h2f-resting';
    infinite.forEach((e, i) => e.setAttribute('data-h2f-infinite', String(i)));
    resting.textContent = '[data-h2f-infinite]{animation-delay:0s!important}';
    doc.head.appendChild(resting);
    for (const animation of doc.getAnimations()) {
      if(animation.playState==='running' && animation.effect?.getComputedTiming().iterations!==Infinity) { try { animation.finish(); } catch { /* not finishable */ } }
    }
    const kill = doc.createElement('style'); kill.id = 'h2f-freeze';
    // Finish every finite animation (end state) and freeze transitions: reveal / fade-in animations then show their final look.
    kill.textContent = '*,*::before,*::after{transition:none!important;scroll-behavior:auto!important;animation-play-state:paused!important}html,body{scrollbar-width:none!important}::-webkit-scrollbar{display:none!important}';
    doc.head.appendChild(kill);
    doc.head.appendChild(resting);
    const s = new Session(iframe, doc, win);
    s.removedScripts = clean.removedScripts; s.scriptText = clean.scriptText;
    return s;
  }

  close(): void { this.iframe.remove(); }

  // ---------- viewport ----------
  setViewport(width: number, height?: number): void {
    this.vh = height || 900;           // fixed: vh units must not grow with the page
    this.iframe.style.width = `${width}px`;
    this.iframe.style.height = `${this.vh}px`;
  }

  /**
   * Makes the static layout match what a visitor sees at the top of the page and what a designer wants on the canvas:
   * pinned scroll regions are collapsed, inner scroll containers are expanded, and fade-in start states are revealed.
   */
  private prepare(reveal: boolean): void {
    this.prep.forEach((u) => u()); this.prep = [];
    const body = this.doc.body, html = this.doc.documentElement;
    const set = (el: HTMLElement, prop: string, v: string) => {
      const old = el.style.getPropertyValue(prop), pr = el.style.getPropertyPriority(prop);
      el.style.setProperty(prop, v, 'important');
      this.prep.push(() => { if (old) el.style.setProperty(prop, old, pr); else el.style.removeProperty(prop); });
    };
    const gc = (e: Element) => this.win.getComputedStyle(e);
    // Preserve the browser's scrollports, max-height, clipping and sticky layout.
    // Expanding a child can overflow a fixed grid track and cover following content.
    const all = Array.from(body.querySelectorAll('*')) as HTMLElement[];
    // Infinite animations are paused by the freeze sheet, keeping their identity for motion capture.
    // 5) elements waiting for a scroll/JS reveal: opacity 0 + offset transform. Stacked alternates (slides) are left alone.
    if (reveal) {
      for (const e of all) {
        const cs = gc(e);
        if (parseFloat(cs.opacity) >= 0.05 || cs.display === 'none' || cs.visibility === 'hidden') continue;
        if ((cs.position === 'absolute' || cs.position === 'fixed') && e.parentElement) {
          const r = e.getBoundingClientRect();
          const clash = Array.from(e.parentElement.children).some((sib) => {
            if (sib === e) return false; const sc = gc(sib); if (parseFloat(sc.opacity) < 0.5 || sc.display === 'none') return false;
            const q = sib.getBoundingClientRect(); const ix = Math.max(0, Math.min(r.right, q.right) - Math.max(r.left, q.left)); const iy = Math.max(0, Math.min(r.bottom, q.bottom) - Math.max(r.top, q.top));
            return r.width * r.height > 0 && (ix * iy) / (r.width * r.height) > 0.6;
          });
          if (clash) continue;
        }
        set(e, 'opacity', '1'); if (cs.transform !== 'none') set(e, 'transform', 'none');
      }
    }
  }

  // ---------- pages ----------
  detect(): Detection {
    if (this.detection) return this.detection;
    const notes: string[] = [];
    const pages: PageDef[] = [];
    const used = new Set<Element>();
    const visibleOf = (e: Element) => this.win.getComputedStyle(e).display !== 'none' && !e.hasAttribute('hidden');
    const substantial = (e: Element) => e.querySelectorAll('*').length >= 3 || (e.textContent || '').trim().length >= 20;
    let n = 0;
    let baseTitle = '';
    const visMembers = new Set<Element>(); let firstVis: Element | null = null;

    for (const parent of Array.from(this.doc.querySelectorAll('body, body *'))) {
      if (SKIP.has(parent.tagName.toLowerCase()) || parent.getClientRects().length === 0) continue;
      const kids = Array.from(parent.children).filter((k) => !SKIP.has(k.tagName.toLowerCase()) && !used.has(k));
      if (kids.length < 2) continue;
      const buckets = new Map<string, Element[]>();
      for (const k of kids) {
        const keys = Array.from(k.classList).filter((c) => !GENERIC_CLASS.test(c)).map((c) => `${k.tagName}.${c}`);
        if (k.getAttribute('role') === 'tabpanel') keys.push('tabpanel');
        for (const key of keys) { const b = buckets.get(key); if (b) b.push(k); else buckets.set(key, [k]); }
      }
      let best: Element[] | null = null;
      for (const members of buckets.values()) {
        if (members.length < 2) continue;
        const vis = members.filter(visibleOf);
        const hid = members.filter((m) => !visibleOf(m));
        if (vis.length !== 1 || !hid.length || !hid.every(substantial) || !substantial(vis[0])) continue;
        if (!best || members.length > best.length) best = members;
      }
      if (!best) continue;
      const vis = best.find(visibleOf)!;
      const display = this.win.getComputedStyle(vis).display;
      best.forEach((m) => used.add(m));
      // A small panel inside a long page is an inner tab set (a component with variants), not a separate page.
      const docH = Math.max(this.doc.documentElement.scrollHeight, 1);
      if (vis.getBoundingClientRect().height / docH < 0.5 && docH > this.vh * 1.2) { this.registerTabSet(best, vis, display); continue; }
      visMembers.add(vis); if (!firstVis) firstVis = vis;
      if (!baseTitle) baseTitle = this.labelFor(vis, ++n);
      for (const m of best) {
        if (m === vis) continue;
        const id = `p${this.pages.size + 1}`;
        this.pages.set(id, { el: m, vis, display });
        pages.push({ id, title: this.labelFor(m, ++n), isDefault: false });
      }
    }
    const base: PageDef = { id: 'base', title: baseTitle || (this.doc.title || '').trim() || 'Page', isDefault: true };
    const allPages = [base, ...pages];
    const runtime = this.doc.querySelector('[data-h2f-screen="0"]');
    allPages.forEach((p, order) => {
      const el = p.id === 'base' ? runtime : this.pages.get(p.id)?.el;
      const route = el?.getAttribute('id') || '';
      p.route = route; p.order = order;
      p.group = el?.getAttribute('data-h2f-space') === 'public' ? 'Public website' : el?.getAttribute('data-h2f-space') === 'admin' ? 'Administration' : el?.getAttribute('data-h2f-space') === 'customer' ? 'Customer workspace' : /^a-/.test(route) ? 'Administration' : /^c-/.test(route) ? 'Customer workspace' : /^p-/.test(route) || el?.hasAttribute('data-h2f-screen') ? 'Public website' : 'Pages';
    });
    const overlays = this.detectOverlays(visMembers);
    const tabSets: TabSetDef[] = [...this.tabSets.entries()].map(([id, t]) => ({ id, title: t.title, labels: t.members.map((m) => m.label), defaultIndex: t.visible }));
    this.detection = { jsHint: this.jsHint(), pages: allPages, overlays, themes: this.detectThemes(), tabSets, notes };
    if (tabSets.length) notes.push(`Found ${tabSets.length} inner tab group(s); with "Design + components" they become components with one variant per tab.`);
    this.buildLinkTokens(allPages, firstVis);
    if (overlays.length) notes.push(`Found ${overlays.length} modal / popup element(s) that are hidden until opened.`);
    if (pages.length) notes.push(`Found ${pages.length + 1} pages (panels that are hidden until a tab/nav item is clicked).`);
    return this.detection;
  }

  private registerTabSet(members: Element[], vis: Element, display: string): void {
    const attrs = ['href', 'data-tab', 'data-target', 'data-bs-target', 'aria-controls', 'data-h2f-click', 'data-view', 'data-panel', 'data-page'];
    const sel = attrs.map((a) => `[${a}]`).join(',');
    const triggers = new Map<Element, Element>();
    const triggerEls: Element[] = [];
    for (const m of members) {
      const id = m.getAttribute('id'); if (!id) continue;
      for (const t of Array.from(this.doc.querySelectorAll(sel))) {
        if (members.some((x) => x.contains(t))) continue;
        if (attrs.some((a) => { const v = t.getAttribute(a); return !!v && (v === id || v === `#${id}` || new RegExp(`['"#]${id}['"]`).test(v)); })) { triggers.set(m, t); triggerEls.push(t); break; }
      }
    }
    // container: lowest common ancestor of the panels and their triggers
    let container: Element | null = members[0].parentElement;
    const chain = (e: Element) => { const c: Element[] = []; for (let x: Element | null = e; x; x = x.parentElement) c.push(x); return c; };
    for (const e of [...members, ...triggerEls]) { const ch = chain(e); while (container && !ch.includes(container)) container = container.parentElement; }
    if (!container) container = members[0].parentElement!;
    const labels = members.map((m, i) => {
      const t = triggers.get(m); const txt = t && (t.textContent || '').replace(/\s+/g, ' ').trim();
      return txt && txt.length <= 40 ? txt : this.labelFor(m, i + 1);
    });
    const seen = new Set<string>(); labels.forEach((l, i) => { let x = l, k = 2; while (seen.has(x)) x = `${l} ${k++}`; seen.add(x); labels[i] = x; });
    const id = `ts${this.tabSets.size + 1}`;
    const cls = Array.from(container.classList)[0]; const own = container.getAttribute('id');
    this.tabSets.set(id, { container, members: members.map((el, i) => ({ el, label: labels[i], display: el === vis ? display : display })), visible: members.indexOf(vis), title: toTitle(own || cls || '') || 'Tabs' });
    members.forEach((m, i) => { const mid = m.getAttribute('id'); if (mid) this.tabTokens.set(mid.toLowerCase(), labels[i]); });
  }

  /** Shows tab `index` of an inner tab set (restored by showTab(setId, null)). */
  showTab(setId: string, index: number | null): void {
    this.tabUndo.forEach((u) => u()); this.tabUndo = [];
    const t = this.tabSets.get(setId); if (!t || index === null) return;
    t.members.forEach((m, i) => {
      const h = m.el as HTMLElement; const old = h.style.getPropertyValue('display'), pr = h.style.getPropertyPriority('display');
      h.style.setProperty('display', i === index ? (t.members[t.visible].display === 'none' ? 'block' : t.members[t.visible].display) : 'none', 'important');
      this.tabUndo.push(() => { if (old) h.style.setProperty('display', old, pr); else h.style.removeProperty('display'); });
    });
  }

  /** The element of an inner tab set that gets componentised. */
  tabContainer(setId: string): Element | null { return this.tabSets.get(setId)?.container ?? null; }

  private ownerOf(el: Element, visMembers: Set<Element>): string {
    for (let p: Element | null = el.parentElement; p; p = p.parentElement) {
      for (const [id, v] of this.pages) if (v.el === p) return id;
      if (visMembers.has(p)) return 'base';
    }
    return 'base';
  }

  private detectOverlays(visMembers: Set<Element>): OverlayDef[] {
    const NAME = /(modal|popup|pop-up|dialog|overlay|drawer|lightbox|offcanvas|popover)/i;
    const INNER = /(content|card|body|header|footer|actions|title|close|backdrop|inner|wrapper|container|panel-)/i;
    const own = (e: Element) => { const cs = this.win.getComputedStyle(e); return cs.display === 'none' || cs.visibility === 'hidden' || cs.visibility === 'collapse' || cs.opacity === '0' || e.hasAttribute('hidden') || (e.tagName === 'DIALOG' && !e.hasAttribute('open')) || this.parkedOffscreen(e); };
    const cands: Element[] = [];
    for (const e of Array.from(this.doc.querySelectorAll('dialog,[role=dialog],[role=alertdialog],[aria-modal],[class],[id]'))) {
      if (SKIP.has(e.tagName.toLowerCase())) continue;
      const names = [e.getAttribute('id') || '', ...Array.from(e.classList)];
      const semantic = (e.tagName === 'ASIDE' && this.win.getComputedStyle(e).position === 'fixed') || e.tagName === 'DIALOG' || ['dialog', 'alertdialog'].includes(e.getAttribute('role') || '') || e.hasAttribute('aria-modal');
      const byName = names.some((t) => NAME.test(t) && !INNER.test(t.replace(NAME, '')));
      if (!(semantic || byName || e.hasAttribute('data-h2f-popup-id')) || !own(e)) continue;
      if ((e.querySelectorAll('*').length < 3) && (e.textContent || '').trim().length < 10) continue;
      cands.push(e);
    }
    const top = cands.filter((c) => !cands.some((o) => o !== c && o.contains(c)));
    const defs: OverlayDef[] = []; let n = 0;
    for (const el of top) {
      const id = `o${this.overlays.size + 1}`; const owner = this.ownerOf(el, visMembers);
      this.overlays.set(id, { el, owner });
      const h = el.querySelector('h1,h2,h3,h4,[class*=title]'); const ht = h && (h.textContent || '').replace(/\s+/g, ' ').trim();
      const title = el.getAttribute('aria-label') || (ht && ht.length <= 40 ? ht : '') || toTitle(el.getAttribute('id') || '') || `Modal ${++n}`;
      defs.push({ id, title, ownerPageId: owner });
    }
    return defs;
  }

  /** A fixed panel parked outside the viewport (closed drawer / off-canvas menu). */
  private parkedOffscreen(e: Element): boolean {
    const cs = this.win.getComputedStyle(e);
    if (cs.position !== 'fixed' && cs.position !== 'absolute') return false;
    const r = e.getBoundingClientRect();
    return r.width > 0 && (r.left >= this.win.innerWidth - 1 || r.right <= 1 || r.top >= this.win.innerHeight - 1 || r.bottom <= 1);
  }

  /** Makes a hidden modal / popup visible (restored by showOverlay(null) or the next showPage). */
  showOverlay(id: string | null): void {
    this.overlayUndo.forEach((u) => u()); this.overlayUndo = [];
    const o = id ? this.overlays.get(id) : null; if (!o) return;
    const el = o.el as HTMLElement;
    const attrs = ['class', 'style', 'hidden', 'open', 'aria-hidden'].map((a) => [a, el.getAttribute(a)] as const);
    this.overlayUndo.push(() => attrs.forEach(([a, v]) => { if (v === null) el.removeAttribute(a); else el.setAttribute(a, v); }));
    const visible = () => { const cs = this.win.getComputedStyle(el); return cs.display !== 'none' && cs.visibility !== 'hidden' && cs.opacity !== '0' && !this.parkedOffscreen(el); };
    el.removeAttribute('hidden'); el.removeAttribute('aria-hidden');
    if (el.tagName === 'DIALOG') el.setAttribute('open', '');
    if (visible()) return;
    for (const c of ['visible', 'open', 'show', 'shown', 'active', 'is-open', 'is-active', 'is-visible', 'opened', 'in']) {
      el.classList.add(c); if (visible()) return; el.classList.remove(c);
    }
    const pos = this.win.getComputedStyle(el).position;
    el.style.setProperty('display', pos === 'fixed' || pos === 'absolute' ? 'flex' : 'block', 'important');
    el.style.setProperty('visibility', 'visible', 'important'); el.style.setProperty('opacity', '1', 'important');
    if (this.parkedOffscreen(el)) { el.style.setProperty('transform', 'none', 'important'); el.style.setProperty('translate', 'none', 'important'); }
  }

  /** Visible content panel inside a captured backdrop, retaining source ancestry and styles. */
  overlayPanel(id: string): Element | null {
    const root=this.overlays.get(id)?.el;if(!root)return null;
    const selector='dialog,[role="dialog"],[role="alertdialog"],[role="menu"],[popover]';
    return root.matches(selector)?root:root.querySelector(selector)||root;
  }

  private buildLinkTokens(pages: PageDef[], firstVis: Element | null): void {
    const add = (m: Map<string, string>, el: Element | null, id: string) => {
      if (!el) return;
      const raw = el.getAttribute('id') || '';
      for (const alias of JSON.parse(el.getAttribute('data-h2f-aliases') || '[]') as string[]) m.set(alias.toLowerCase(),id);
      if (raw) for (const t of [raw, raw.split(/[-_]/).pop() || '', raw.replace(/^(panel|page|view|tab|screen|section|modal|popup|dialog)[-_]?/i, '')]) if (t) m.set(t.toLowerCase(), id);
    };
    for (const p of pages) {
      this.pageTitles.set(p.title.toLowerCase(), p.id);
      add(this.pageTokens, p.id === 'base' ? firstVis : this.pages.get(p.id)?.el ?? null, p.id);
    }
    for (const [id, o] of this.overlays) { add(this.overlayTokens, o.el, id); const key=o.el.getAttribute('data-h2f-popup-id'); if(key)this.overlayTokens.set(key,id); }
  }

  /** Infers a prototype interaction (go to page / open modal / close) from nav attributes, handler text and labels. */
  makeLinkResolver(): (el: Element) => { kind: 'page' | 'overlay' | 'close' | 'variant'; target?: string } | undefined {
    const ATTRS = ['data-h2f-open', 'href', 'data-nav', 'data-tab', 'data-page', 'data-target', 'data-bs-target', 'data-modal', 'data-open', 'data-view', 'data-panel', 'data-section', 'data-screen', 'aria-controls', 'data-h2f-click'];
    const overlayEls = Array.from(this.overlays.values()).map((o) => o.el);
    return (el) => {
      const tag = el.tagName.toLowerCase();
      for (const a of ATTRS) {
        const v = el.getAttribute(a); if (!v) continue;
        const cands = a === 'data-h2f-click' ? Array.from(v.matchAll(/['"#]([\w-]{2,})['"]?/g)).map((m) => m[1]) : [v.replace(/^#/, '')];
        for (const c of cands) {
          const k = c.toLowerCase();
          const tb = this.tabTokens.get(k); if (tb) return { kind: 'variant', target: tb };
          const o = this.overlayTokens.get(k); if (o) return { kind: 'overlay', target: o };
          const p = this.pageTokens.get(k); if (p) return { kind: 'page', target: p };
        }
      }
      const interactive = tag === 'a' || tag === 'button' || el.getAttribute('role') === 'tab' || el.getAttribute('role') === 'button' || el.getAttribute('role') === 'menuitem' || tag === 'li';
      if (!interactive) return undefined;
      const text = (el.textContent || '').replace(/\s+/g, ' ').trim();
      if (overlayEls.some((o) => o.contains(el)) && (el.hasAttribute('data-dismiss') || el.hasAttribute('data-bs-dismiss') || /close|cancel|dismiss/i.test(`${el.className} ${el.getAttribute('aria-label') || ''}`) || /^(×|✕|✖|x|close|cancel|بستن|لغو|انصراف)$/i.test(text))) return { kind: 'close' };
      if (text && text.length <= 40 && !overlayEls.some((o) => o.contains(el))) { const p = this.pageTitles.get(text.toLowerCase()); if (p) return { kind: 'page', target: p }; }
      return undefined;
    };
  }

  /** Empty containers that the page's scripts fill in (e.g. a product grid): content that only exists when JavaScript runs. */
  private jsHint(): string[] {
    if (!this.scriptText) return [];
    const out: string[] = [];
    for (const e of Array.from(this.doc.querySelectorAll('[id]'))) {
      const id = e.getAttribute('id') || ''; if (id.length < 2 || e.children.length || (e.textContent || '').trim()) continue;
      if (['SCRIPT', 'STYLE', 'SVG', 'IMG', 'I', 'INPUT', 'CANVAS', 'VIDEO', 'IFRAME', 'PICTURE'].includes(e.tagName.toUpperCase())) continue;   // empty by nature
      if (this.scriptText.includes(`'${id}'`) || this.scriptText.includes(`"${id}"`) || this.scriptText.includes(`#${id}`)) out.push(id);
      if (out.length >= 6) break;
    }
    return out;
  }

  private labelFor(el: Element, n: number): string {
    const attr = el.getAttribute('aria-label') || el.getAttribute('data-title') || el.getAttribute('data-name') || el.getAttribute('title');
    if (attr && attr.trim()) return attr.trim().slice(0, 40);
    const id = el.getAttribute('id') || '';
    if (id) {
      const tokens = [id, id.split(/[-_]/).pop() || '', id.replace(/^(panel|page|view|tab|screen|section)[-_]?/i, '')].filter(Boolean);
      const sel = '[href^="#"],[aria-controls],[data-tab],[data-page],[data-target],[data-view],[data-panel],[data-section],[data-screen]';
      for (const l of Array.from(this.doc.querySelectorAll(sel))) {
        if (el.contains(l)) continue;
        const vals = [l.getAttribute('href')?.replace(/^#/, ''), l.getAttribute('aria-controls'), l.getAttribute('data-tab'), l.getAttribute('data-page'),
          l.getAttribute('data-target')?.replace(/^#/, ''), l.getAttribute('data-view'), l.getAttribute('data-panel'), l.getAttribute('data-section'), l.getAttribute('data-screen')];
        if (vals.some((v) => v && tokens.includes(v))) {
          const t = (l.textContent || '').replace(/\s+/g, ' ').trim();
          if (t && t.length <= 40) return t;
        }
      }
    }
    const h = el.querySelector('h1,h2,h3');
    const ht = h && (h.textContent || '').replace(/\s+/g, ' ').trim();
    if (ht && ht.length <= 40) return ht;
    return toTitle(id || Array.from(el.classList).find((c) => !GENERIC_CLASS.test(c)) || '') || `Page ${n}`;
  }

  /** Shows one detected page (or the default state for 'base'). */
  showPage(id: string): void {
    this.showOverlay(null);
    for (const b of this.styleBackup) { if (b.hidden === null) b.el.removeAttribute('hidden'); else b.el.setAttribute('hidden', b.hidden); if (b.display) b.el.style.setProperty('display', b.display, b.prio); else b.el.style.removeProperty('display'); }
    this.styleBackup = [];
    const p = this.pages.get(id);
    const screen = id === 'base' ? this.doc.querySelector('[data-h2f-screen="0"]') : p?.el;
    if (screen?.hasAttribute('data-h2f-body-attrs')) {
      for (const [el, attr] of [[this.doc.body, 'data-h2f-body-attrs'], [this.doc.documentElement, 'data-h2f-html-attrs']] as const) {
        const attrs = JSON.parse(screen.getAttribute(attr) || '[]') as [string, string][];
        Array.from(el.attributes).forEach((a) => el.removeAttribute(a.name));
        attrs.forEach(([name, value]) => { if (!/^on/i.test(name)) el.setAttribute(name, value); });
      }
    }
    if (!p) return;
    const set = (el: Element, v: string) => {
      const h = el as HTMLElement;
      this.styleBackup.push({ el: h, display: h.style.getPropertyValue('display'), prio: h.style.getPropertyPriority('display'), hidden: h.getAttribute('hidden') });
      h.style.setProperty('display', v, 'important');
    };
    set(p.vis, 'none'); set(p.el, p.display === 'none' ? 'block' : p.display);
    p.el.removeAttribute('hidden');
  }

  // ---------- themes ----------
  private cssText(): string {
    let css = Array.from(this.doc.querySelectorAll('style')).map((s) => s.textContent || '').join('\n');
    for (const sh of Array.from(this.doc.styleSheets)) {
      try { css += Array.from(sh.cssRules).map((r) => r.cssText).join('\n'); } catch { /* cross-origin */ }
    }
    return css;
  }

  private themeDefs = new Map<string, { kind: 'class' | 'attr' | 'media'; classes: string[]; attrs: [string, string][]; word: string }>();

  /** Finds every color theme the page can render: light/dark, plus any [data-theme=x] / .theme-x variants. */
  private detectThemes(): ThemeInfo[] {
    const css = this.cssText();
    const bgOf = (e: Element) => parseColor(this.win.getComputedStyle(e).backgroundColor);
    let bg = bgOf(this.doc.body); if (!bg || bg.a < 0.05) bg = bgOf(this.doc.documentElement);
    let isDark: boolean;
    if (bg && bg.a >= 0.05) isDark = lum(bg) < 0.5;
    else { const t = parseColor(this.win.getComputedStyle(this.doc.body).color); isDark = !!t && lum(t) > 0.6; }
    const primary = isDark ? 'Dark' : 'Light';
    const KNOWN = /^(dark|light|sepia|night|day|midnight|contrast|high-contrast|amoled|dim|solarized)$/i;
    const label = (raw: string) => raw.replace(/^(theme|mode)[-_]/i, '').replace(/[-_](theme|mode)$/i, '');
    const title = (x: string) => x.replace(/[-_]+/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
    const defs = this.themeDefs; defs.clear();
    const add = (name: string, kind: 'class' | 'attr' | 'media', cls?: string, attr?: [string, string], word = '') => {
      const d = defs.get(name) || { kind, classes: [], attrs: [], word };
      if (cls && !d.classes.includes(cls)) d.classes.push(cls);
      if (attr) d.attrs.push(attr);
      if (!defs.has(name)) defs.set(name, d);
    };
    let m: RegExpExecArray | null;
    const rootCls = /(?:html|body|:root)\.([\w-]+)/gi;
    while ((m = rootCls.exec(css))) { const l = label(m[1]); if (KNOWN.test(l) || /(theme|mode)/i.test(m[1])) add(title(l), 'class', m[1]); }
    const bare = /(?:^|[\s,}])\.((?:theme[-_])?(?:dark|light)(?:[-_](?:mode|theme))?)(?![\w-])/gim;
    while ((m = bare.exec(css))) add(title(label(m[1])), 'class', m[1]);
    const attrRe = /\[(data-[a-z-]*(?:theme|mode|color-scheme)|data-bs-theme)\s*=\s*["']?([\w-]+)["']?\]/gi;
    while ((m = attrRe.exec(css))) if (!/^(auto|system|default)$/i.test(m[2])) add(title(m[2]), 'attr', undefined, [m[1], m[2]]);
    for (const w of ['dark', 'light']) if (new RegExp(`prefers-color-scheme\\s*:\\s*${w}`, 'i').test(css)) add(title(w), 'media', undefined, undefined, w);
    defs.delete(primary);                     // the default rendering already is the primary theme
    if (!defs.size) return [];
    const out: ThemeInfo[] = [{ name: primary, primary: true, method: 'default rendering' }];
    for (const [name, d] of defs) out.push({ name, primary: false, method: d.kind === 'class' ? `class .${d.classes[0]}` : d.kind === 'attr' ? `[${d.attrs[0][0]}="${d.attrs[0][1]}"]` : '@media (prefers-color-scheme)' });
    return out;
  }

  /** Switches the live document to a detected theme (null or the primary name restores the default look). */
  applyTheme(name: string | null): void {
    this.themeBackup.forEach((u) => u()); this.themeBackup = [];
    const d = name ? this.themeDefs.get(name) : null; if (!d) return;
    const targets = [this.doc.documentElement, this.doc.body];
    if (d.kind === 'media') {
      const other = d.word === 'dark' ? 'light' : 'dark';
      for (const st of Array.from(this.doc.querySelectorAll('style'))) {
        const orig = st.textContent || '';
        if (!/prefers-color-scheme/i.test(orig)) continue;
        st.textContent = orig
          .replace(new RegExp(`\\(\\s*prefers-color-scheme\\s*:\\s*${d.word}\\s*\\)`, 'gi'), '(min-width:0px)')
          .replace(new RegExp(`\\(\\s*prefers-color-scheme\\s*:\\s*${other}\\s*\\)`, 'gi'), '(max-width:-1px)');
        this.themeBackup.push(() => { st.textContent = orig; });
      }
      return;
    }
    const allClasses = new Set<string>(); this.themeDefs.forEach((x) => x.classes.forEach((c) => allClasses.add(c)));
    for (const el of targets) {
      const before = el.getAttribute('class'); const attrBefore = new Map(d.attrs.map(([a]) => [a, el.getAttribute(a)] as const));
      allClasses.forEach((c) => el.classList.remove(c)); d.classes.forEach((c) => el.classList.add(c));
      d.attrs.forEach(([a, v]) => el.setAttribute(a, v));
      this.themeBackup.push(() => {
        if (before === null) el.removeAttribute('class'); else el.setAttribute('class', before);
        attrBefore.forEach((v, a) => { if (v === null) el.removeAttribute(a); else el.setAttribute(a, v); });
      });
    }
  }

  // ---------- interaction states (hover / focus / active / disabled) ----------
  private stateRules = 0;
  private statesReady = false;

  /** Copies every :hover/:focus/:active/:disabled rule into an attribute-based twin so a state can be forced from the DOM. */
  enableStates(): number {
    if (this.statesReady) return this.stateRules;
    this.statesReady = true;
    const RE = /:(hover|active|focus-visible|focus|disabled)(?![\w-])/;
    const rewrite = (sel: string) => sel.split(',').map((p) => p.trim()).filter((p) => RE.test(p)).map((p) => p
      .replace(/:hover/g, '[data-h2f-s~="hover"]').replace(/:focus-visible/g, '[data-h2f-s~="focus"]').replace(/:focus(?![\w-])/g, '[data-h2f-s~="focus"]')
      .replace(/:active/g, '[data-h2f-s~="active"]').replace(/:disabled/g, '[data-h2f-s~="disabled"]'));
    let css = '';
    const walkRules = (rules: CSSRuleList) => {
      for (const r of Array.from(rules)) {
        if (r.type === 1) {
          const sr = r as CSSStyleRule; const sels = rewrite(sr.selectorText || '');
          if (sels.length) { css += `${sels.join(',')}{${sr.style.cssText}}\n`; this.stateRules++; }
        } else if (r.type === 4) {
          const before = css.length; css += `@media ${(r as CSSMediaRule).conditionText}{`; walkRules((r as CSSMediaRule).cssRules); css += '}\n';
          if (css.length - before < 12 + (r as CSSMediaRule).conditionText.length) css = css.slice(0, before);
        }
      }
    };
    for (const sh of Array.from(this.doc.styleSheets)) { try { walkRules(sh.cssRules); } catch { /* cross-origin */ } }
    if (css) { const st = this.doc.createElement('style'); st.id = 'h2f-states'; st.textContent = css; this.doc.head.appendChild(st); }
    return this.stateRules;
  }

  /** Extracts `el` while forcing an interaction state (null = default look). */
  extractElementState(el: Element, state: 'hover' | 'active' | 'focus' | 'disabled' | null, naming: 'semantic' | 'original' | 'descriptive'): IRNode | null {
    const had = el.getAttribute('data-h2f-s'); const dis = el.hasAttribute('disabled');
    try {
      if (state) { el.setAttribute('data-h2f-s', state); if (state === 'disabled' && /^(button|input|select|textarea)$/i.test(el.tagName)) el.setAttribute('disabled', ''); }
      return extractElementFromDoc(this.doc, this.win, el, { naming, maxNodes: 600, resolveLink: this.makeLinkResolver() });
    } finally {
      if (had === null) el.removeAttribute('data-h2f-s'); else el.setAttribute('data-h2f-s', had);
      if (!dis) el.removeAttribute('disabled');
    }
  }

  /** Re-creates the page / modal / viewport that a frame was extracted in. */
  setContext(c: { pageId: string; overlayId?: string; width: number; height?: number }): void {
    this.showPage(c.pageId);
    if (c.overlayId) this.showOverlay(c.overlayId);
    this.setViewport(c.width, c.height);
    this.prepare(false);
  }

  /** Samples one CSS animation cycle as editable prototype keyframes. JS timelines are not reconstructed. */
  captureMotion(opts: ExtractOptions): { frames: ExtractResult[]; duration: number; loop: boolean } | null {
    const sheet = (this.doc.getElementById('h2f-freeze') as HTMLStyleElement | null)?.sheet;
    if (!sheet) return null;
    sheet.disabled = true;
    const resting = (this.doc.getElementById('h2f-resting') as HTMLStyleElement | null)?.sheet;
    if (resting) resting.disabled = true;
    const animations: Animation[] = [];
    try {
      void this.doc.body.offsetHeight;
      animations.push(...this.doc.getAnimations().filter((a) => {
        const target = (a.effect as KeyframeEffect | null)?.target;
        return target && target.nodeType === 1 && this.win.getComputedStyle(target).display !== 'none';
      }));
      if (!animations.length) return null;
      const timings = animations.map((a) => a.effect!.getComputedTiming());
      const durationMs = Math.max(...timings.map((t) => Number(t.duration) || 0));
      if (!Number.isFinite(durationMs) || durationMs <= 0) return null;
      const loop = timings.some((t) => t.iterations === Infinity);
      const frames: ExtractResult[] = [];
      for (const fraction of [0, 0.5, 0.9999]) {
        animations.forEach((a, i) => { a.pause(); a.currentTime = Number(timings[i].delay) + fraction * (Number(timings[i].duration) || durationMs); });
        frames.push(extractFromDoc(this.doc, this.win, { ...opts, resolveLink: this.makeLinkResolver() }, this.removedScripts));
      }
      return { frames, duration: Math.min(10, Math.max(0.1, durationMs / 1000)), loop };
    } finally {
      animations.forEach((a) => a.cancel());
      sheet.disabled = false;
      if (resting) resting.disabled = false;
    }
  }

  // ---------- extraction ----------
  extract(opts: ExtractOptions): ExtractResult {
    this.setViewport(opts.width, opts.height);
    this.prepare(opts.revealHidden === true);
    return extractFromDoc(this.doc, this.win, { ...opts, resolveLink: opts.resolveLink ?? this.makeLinkResolver() }, this.removedScripts);
  }
}
