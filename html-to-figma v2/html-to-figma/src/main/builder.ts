import { trackCreated } from './journal';
import type { AssetPayload, BoxStyle, ComponentDef, ImportPayload, ImportReport, IRNode, RGBA, TextStyleToken } from '../shared/types';
import { toHex } from '../utils/color';
import { findFamily, resolveFontStyle } from '../fonts/fonts';
import type { VarBinding } from './variables';
import type { Styles } from './styles';
import { collectLinks } from './prototype';

type Parent = FrameNode | ComponentNode;
const errMsg = (e: unknown) => (e instanceof Error ? e.message : String(e));
const yieldUI = () => new Promise<void>((r) => setTimeout(r, 0));

export class Builder {
  private fontCache = new Map<string, FontName>();
  private loaded = new Set<string>();
  private images = new Map<string, Image | null>();
  private defs = new Map<string, ComponentDef>();
  private built = new Map<string, CompBuilt>();
  private styleIds = new Map<string, TextStyle>();
  private fontNotes = new Map<string, { source: string; target: string; count: number; reason: string }>();
  done = 0;
  /** Source nodes that carry a prototype interaction: Figma node id -> link + the frame it lives in. */
  links: { nodeId: string; link: NonNullable<IRNode['link']>; frameKey: string }[] = [];
  private frameKey = '';
  compPage: PageNode | null = null;
  private compCursor = { x: 0, y: 0, rowH: 0 };

  constructor(
    private p: ImportPayload,
    private avail: Record<string, string[]>,
    private vars: VarBinding,
    private styles: Styles,
    private report: ImportReport,
    private isCancelled: () => boolean,
    private progress: (done: number) => void,
  ) { p.components.forEach((d) => this.defs.set(d.key, d)); }

  // ---------- public ----------
  async prepare(): Promise<void> { await this.createTextStyles(); }

  private theme: string | undefined;

  async buildRoot(ir: IRNode, name: string, frameKey: string, theme?: string): Promise<FrameNode> {
    this.frameKey = frameKey; this.theme = theme;
    const root = (await this.makeFrame(ir, true)) as FrameNode;
    root.name = name;
    await this.buildChildren(ir, root);
    this.tick();
    this.report.fonts = [...this.fontNotes.values()];
    return root;
  }

  private async buildChildren(ir: IRNode, frame: Parent): Promise<void> {
    for (const c of ir.children) {
      if (this.isCancelled()) return;
      await this.buildChild(c, frame);
    }
    this.verifyFrameGeometry(ir, frame);
  }

  private async buildChild(ir: IRNode, parent: Parent): Promise<void> {
    const parentAuto = parent.layoutMode !== 'NONE';
    let node: SceneNode | null = null;
    if (ir.component && this.defs.has(ir.component.key)) {
      try { node = await this.makeInstance(ir); parent.appendChild(node); }
      catch (e) {
        this.report.warnings.push(`Component "${ir.name}" could not be instantiated (${errMsg(e)}); it was built as a normal frame.`);
        node = null;
      }
    }
    try {
      if (!node) {
        node = await this.make(ir);
        parent.appendChild(node);
        if (ir.kind === 'frame') await this.buildChildren(ir, node as FrameNode);
      }
    } catch (e) {
      // One bad node must never abort the whole import: leave an empty placeholder frame and report it.
      this.report.warnings.push(`Layer "${ir.name || ir.tag}" could not be built (${errMsg(e)}); an empty frame was placed instead.`);
      const f = trackCreated(figma.createFrame()); f.name = `${ir.name || ir.tag} (failed)`; f.fills = []; f.resize(Math.max(1, ir.rect.w), Math.max(1, ir.rect.h));
      parent.appendChild(f); node = f;
    }
    this.place(node, ir, parent, parentAuto);
    this.tick();
    await this.maybeYield(); // lets the plugin service CANCEL messages and repaint progress
  }

  private geometryFallbacks = 0;
  /** Validate actual native Auto Layout, not only the pre-build simulation. */
  private verifyFrameGeometry(ir: IRNode, frame: Parent): void {
    if (this.isCancelled() || frame.layoutMode === 'NONE' || frame.children.length !== ir.children.length) return;
    const tolerance = this.p.config.sizing === 'fixed' ? 2 : 8;
    const drift = frame.children.some((node, i) => {
      const r = ir.children[i].rect;
      return Math.max(Math.abs(node.x-r.x),Math.abs(node.y-r.y),Math.abs(node.width-r.w),Math.abs(node.height-r.h)) > tolerance;
    });
    if (!drift) return;
    // Preserve the browser geometry when Figma resolves constraints differently.
    frame.layoutMode = 'NONE'; frame.resize(Math.max(1,ir.rect.w),Math.max(1,ir.rect.h));
    frame.children.forEach((node,i) => { const r=ir.children[i].rect; if ('resize' in node) node.resize(Math.max(1,r.w),Math.max(1,r.h)); node.x=r.x;node.y=r.y; });
    this.report.counts.autoLayouts--; this.geometryFallbacks++;
    if (this.geometryFallbacks <= 10) this.report.warnings.push(`"${ir.name}" kept measured positions because native Auto Layout drifted by more than ${tolerance}px.`);
  }

  private compNames = new Map<string, number>();
  private uniqueComponentName(base: string): string {
    const n = (this.compNames.get(base) || 0) + 1; this.compNames.set(base, n);
    return n === 1 ? base : `${base} ${n}`;
  }

  private tick(): void {
    this.done++;
    if (this.done % 20 === 0) this.progress(this.done);
  }

  // Throttled cooperative yield so the UI can repaint and deliver CANCEL messages.
  async maybeYield(): Promise<void> { if (this.done % 40 === 0) await yieldUI(); }

  private place(node: SceneNode, ir: IRNode, parent: Parent, parentAuto: boolean): void {
    try {
      if (!parentAuto) {
        node.x = ir.rect.x; node.y = ir.rect.y;
        // a hugging single-line text keeps its anchored edge when a substitute font changes its width (RTL / centered text)
        if (this.p.config.sizing !== 'fixed' && ir.kind === 'text' && ir.text && !ir.text.multiline) {
          if (ir.text.style.align === 'RIGHT') node.x = ir.rect.x + ir.rect.w - node.width;
          else if (ir.text.style.align === 'CENTER') node.x = ir.rect.x + (ir.rect.w - node.width) / 2;
        }
        return;
      }
      if (ir.absolute) {
        (node as FrameNode).layoutPositioning = 'ABSOLUTE';
        node.x = ir.rect.x; node.y = ir.rect.y; return;
      }
      if (ir.fill) {
        const n = node as FrameNode;
        if (ir.fill.h) n.layoutSizingHorizontal = 'FILL';
        if (ir.fill.v) n.layoutSizingVertical = 'FILL';
      }
    } catch (e) {
      this.report.warnings.push(`Positioning "${ir.name || ir.tag}" failed: ${errMsg(e)}`);
    }
  }

  // ---------- node factories ----------
  private async make(ir: IRNode): Promise<SceneNode> {
    switch (ir.kind) {
      case 'text': return this.makeText(ir);
      case 'image': return this.makeImage(ir);
      case 'svg': return this.makeSvg(ir);
      default: return this.makeFrame(ir, false);
    }
  }

  private async makeFrame(ir: IRNode, isRoot: boolean): Promise<FrameNode> {
    const f = trackCreated(figma.createFrame());
    f.name = ir.name || 'Frame';
    f.fills = [];
    f.clipsContent = ir.box.clip;
    const L = ir.layout;
    const auto = !!L && L.mode === 'AUTO';
    if (auto && L) {
      f.layoutMode = L.dir;
      f.primaryAxisSizingMode = 'FIXED'; f.counterAxisSizingMode = 'FIXED';
      f.itemSpacing = L.gap; this.bindFloat(f, 'itemSpacing', 'spacing', L.gap);
      f.paddingTop = L.pad[0]; f.paddingRight = L.pad[1]; f.paddingBottom = L.pad[2]; f.paddingLeft = L.pad[3];
      (['paddingTop', 'paddingRight', 'paddingBottom', 'paddingLeft'] as const).forEach((k, i) => this.bindFloat(f, k, 'spacing', L.pad[i]));
      f.primaryAxisAlignItems = L.main;
      f.counterAxisAlignItems = L.cross;
      this.report.counts.autoLayouts++;
    }
    f.resize(Math.max(1, ir.rect.w), Math.max(1, ir.rect.h));
    if (auto) { f.primaryAxisSizingMode = 'FIXED'; f.counterAxisSizingMode = 'FIXED'; }
    if (auto && L && L.hug && !isRoot) { f.primaryAxisSizingMode = 'AUTO'; f.counterAxisSizingMode = 'AUTO'; }
    await this.applyBox(f, ir);
    this.report.counts.frames++;
    return f;
  }

  private solid(c: RGBA, role?: 'background' | 'text' | 'border'): SolidPaint {
    let p: SolidPaint = { type: 'SOLID', color: { r: c.r, g: c.g, b: c.b }, opacity: c.a };
    const v = c.a >= 0.999 ? this.vars.colorFor(c, role, this.theme) : null;
    if (v && c.a >= 0.999) {
      try { p = figma.variables.setBoundVariableForPaint(p, 'color', v); this.report.variables.bound++; }
      catch { this.report.variables.failed++; }
    }
    return p;
  }

  /** CSS linear-gradient -> Figma linear gradient paint (handles in the node's unit square). */
  private gradientPaint(l: Extract<NonNullable<BoxStyle['layers']>[number], { kind: 'linear' | 'radial' }>, w: number, h: number): GradientPaint {
    if (l.kind==='radial') {const [cx,cy]=l.center,[rx,ry]=l.radius;return {type:'GRADIENT_RADIAL',gradientTransform:[[1/(2*rx),0,.5-cx/(2*rx)],[0,1/(2*ry),.5-cy/(2*ry)]],gradientStops:l.stops.map(s=>({position:s.pos,color:s.color}))};}
    const rad = (l.angle * Math.PI) / 180;
    const dx = Math.sin(rad), dy = -Math.cos(rad);
    const L = Math.abs(w * Math.sin(rad)) + Math.abs(h * Math.cos(rad));
    const sx = 0.5 - (dx * L) / 2 / Math.max(1, w), sy = 0.5 - (dy * L) / 2 / Math.max(1, h);
    const ex = 0.5 + (dx * L) / 2 / Math.max(1, w), ey = 0.5 + (dy * L) / 2 / Math.max(1, h);
    const ux = ex - sx, uy = ey - sy; const len2 = ux * ux + uy * uy || 1;
    const vx = -uy, vy = ux;
    return {
      type: 'GRADIENT_LINEAR',
      gradientTransform: [[ux / len2, uy / len2, -(sx * ux + sy * uy) / len2], [vx / len2, vy / len2, 0.5 - (sx * vx + sy * vy) / len2]],
      gradientStops: l.stops.map((s) => ({ position: s.pos, color: { r: s.color.r, g: s.color.g, b: s.color.b, a: s.color.a } })),
    };
  }

  /** Draws an svg (CSS background or mask icon) inside a frame, scaled to fit and centred; `tint` recolors it (mask-image). */
  private async svgIcon(src: string, frame: FrameNode, tint: RGBA | null, contain: boolean): Promise<void> {
    const a = this.p.assets[src]; if (!a || a.kind !== 'svg') return;
    try {
      const n = trackCreated(figma.createNodeFromSvg(a.svg));
      const sc = contain ? Math.min(frame.width / Math.max(1, n.width), frame.height / Math.max(1, n.height)) : Math.max(frame.width / Math.max(1, n.width), frame.height / Math.max(1, n.height));
      n.resize(Math.max(1, n.width * sc), Math.max(1, n.height * sc));
      if (tint) {
        const paint: SolidPaint = { type: 'SOLID', color: { r: tint.r, g: tint.g, b: tint.b }, opacity: tint.a };
        for (const v of n.findAll((x) => 'fills' in x)) {
          const fv = v as GeometryMixin;
          if (Array.isArray(fv.fills) && fv.fills.length) fv.fills = [paint];
          if (Array.isArray(fv.strokes) && fv.strokes.length) fv.strokes = [paint];
        }
      }
      frame.appendChild(n);
      if (frame.layoutMode !== 'NONE') n.layoutPositioning = 'ABSOLUTE';
      n.x = (frame.width - n.width) / 2; n.y = (frame.height - n.height) / 2;
      n.name = tint ? 'Icon (mask)' : 'Background icon';
      this.report.counts.svgs++;
    } catch (e) { this.report.warnings.push(`Icon from CSS could not be created (${errMsg(e)}).`); }
  }

  /** Applies a color style unless the paint is already bound to a variable (variables take precedence). */
  private async paintStyle(node: FrameNode | RectangleNode | TextNode, kind: 'fill' | 'stroke', c: RGBA): Promise<void> {
    if (c.a >= 0.999 && this.vars.colorFor(c, undefined, this.theme)) return;
    const st = this.styles.paintFor(c);
    if (!st) return;
    try {
      if (kind === 'fill') await node.setFillStyleIdAsync(st.id); else await (node as FrameNode).setStrokeStyleIdAsync(st.id);
      this.report.styles.applied++;
    } catch { /* keep the direct paint */ }
  }

  private bindFloat(node: SceneNode, field: string, kind: 'spacing' | 'radius' | 'fontSize', value: number): void {
    if (Math.round(value) <= 0) return;
    const v = this.vars.floatFor(kind, value);
    if (!v) return;
    try { (node as unknown as { setBoundVariable(f: string, v: Variable): void }).setBoundVariable(field, v); this.report.variables.bound++; }
    catch { this.report.variables.failed++; }
  }

  private async applyBox(f: FrameNode | RectangleNode, ir: IRNode): Promise<void> {
    const b = ir.box;
    const fills: Paint[] = [];
    const maskSvg = !!b.mask && this.p.assets[b.mask.src]?.kind === 'svg';
    const bgSvg = !!b.bgImage && this.p.assets[b.bgImage.src]?.kind === 'svg';
    if (b.bg && !maskSvg) fills.push(this.solid(b.bg, 'background'));
    if (b.layers && b.layers.length) {
      // CSS lists the top layer first; Figma lists the bottom first
      for (const layer of [...b.layers].reverse()) {
        if (layer.kind === 'image') {
          if (this.p.assets[layer.src]?.kind === 'svg') continue;       // drawn as an icon below
          const img = await this.getImage(layer.src);
          if (img) fills.push({ type: 'IMAGE', imageHash: img.hash, scaleMode: layer.scale === 'FIT' ? 'FIT' : layer.scale === 'TILE' ? 'TILE' : 'FILL' });
        } else {
          fills.push(this.gradientPaint(layer, f.width, f.height));
        }
      }
    } else if (b.bgImage && !bgSvg) {
      const img = await this.getImage(b.bgImage.src);
      if (img) fills.push({ type: 'IMAGE', imageHash: img.hash, scaleMode: b.bgImage.scale === 'FIT' ? 'FIT' : b.bgImage.scale === 'TILE' ? 'TILE' : 'FILL' });
    }
    if (fills.length || ir.kind === 'frame') f.fills = fills;
    if (b.bg && !maskSvg && fills.length === 1) await this.paintStyle(f, 'fill', b.bg);
    if (f.type === 'FRAME') {
      if (maskSvg) await this.svgIcon(b.mask!.src, f, b.bg, true);
      else if (bgSvg) await this.svgIcon(b.bgImage!.src, f, null, b.bgImage!.scale === 'FIT');
    }
    if (b.borderColor && b.border.some((x) => x > 0)) {
      f.strokes = [this.solid(b.borderColor, 'border')];
      f.strokeAlign = 'INSIDE';
      const [t, r, bt, l] = b.border;
      if (t === r && r === bt && bt === l) f.strokeWeight = t;
      else { f.strokeTopWeight = t; f.strokeRightWeight = r; f.strokeBottomWeight = bt; f.strokeLeftWeight = l; }
      await this.paintStyle(f, 'stroke', b.borderColor);
    }
    const [tl, tr, br, bl] = b.radius;
    if (tl === tr && tr === br && br === bl) { f.cornerRadius = tl; }
    else { f.topLeftRadius = tl; f.topRightRadius = tr; f.bottomRightRadius = br; f.bottomLeftRadius = bl; }
    (['topLeftRadius', 'topRightRadius', 'bottomRightRadius', 'bottomLeftRadius'] as const).forEach((k, i) => this.bindFloat(f, k, 'radius', b.radius[i]));
    if (b.opacity < 1) f.opacity = b.opacity;
    if (b.shadows.length || b.blur || b.backdropBlur) {
      f.effects = this.styles.toEffects(b.shadows);
      if(b.blur)f.effects=[...f.effects,{type:'LAYER_BLUR',blurType:'NORMAL',radius:b.blur,visible:true}];
      if(b.backdropBlur)f.effects=[...f.effects,{type:'BACKGROUND_BLUR',blurType:'NORMAL',radius:b.backdropBlur,visible:true}];
      const es = !b.blur && !b.backdropBlur ? this.styles.effectFor(b.shadows) : null;
      if (es) { try { await f.setEffectStyleIdAsync(es.id); this.report.styles.applied++; } catch { /* keep direct effect */ } }
    }
  }

  // ---------- images / svg ----------
  private async getImage(src: string): Promise<Image | null> {
    if (this.images.has(src)) return this.images.get(src)!;
    const a: AssetPayload | undefined = this.p.assets[src];
    let img: Image | null = null;
    if (a && a.kind === 'raster') {
      try { img = figma.createImage(new Uint8Array(a.bytes)); }
      catch (e) { this.report.warnings.push(`Image could not be decoded by Figma (${errMsg(e)}): ${src.slice(0, 80)}`); }
    } else if (a && a.kind === 'error') this.report.warnings.push(`Image not imported (${a.message}): ${src.slice(0, 80)}`);
    else if (!a) this.report.warnings.push(`Image not downloaded (asset import disabled or missing): ${src.slice(0, 80)}`);
    else if (a.kind === 'svg') this.report.warnings.push(`SVG used as a CSS background is not supported: ${src.slice(0, 80)}`);
    this.images.set(src, img);
    return img;
  }

  private async makeImage(ir: IRNode): Promise<SceneNode> {
    const a = ir.src ? this.p.assets[ir.src] : undefined;
    if (a && a.kind === 'svg') {
      try {
        const n = trackCreated(figma.createNodeFromSvg(a.svg));
        n.name = ir.name || 'Image'; n.resize(Math.max(1, ir.rect.w), Math.max(1, ir.rect.h));
        this.report.counts.svgs++; return n;
      } catch (e) { this.report.warnings.push(`SVG image failed: ${errMsg(e)}`); }
    }
    const r = trackCreated(figma.createRectangle());
    r.name = ir.name || 'Image';
    r.resize(Math.max(1, ir.rect.w), Math.max(1, ir.rect.h));
    const img = ir.src ? await this.getImage(ir.src) : null;
    if (img) r.fills = [{ type: 'IMAGE', imageHash: img.hash, scaleMode: ir.fit === 'FIT' ? 'FIT' : 'FILL' }];
    else r.fills = [{ type: 'SOLID', color: { r: 0.85, g: 0.85, b: 0.85 } }];
    const copy = { ...ir, box: { ...ir.box, bg: null, bgImage: null } };
    await this.applyBox(r, copy);
    this.report.counts.images++;
    return r;
  }

  private async makeSvg(ir: IRNode): Promise<SceneNode> {
    try {
      const n = trackCreated(figma.createNodeFromSvg(ir.svg || ''));
      n.name = ir.name || 'Icon';
      if (Math.abs(n.width - ir.rect.w) > 1 || Math.abs(n.height - ir.rect.h) > 1) n.resize(Math.max(1, ir.rect.w), Math.max(1, ir.rect.h));
      if (ir.box.opacity < 1) n.opacity = ir.box.opacity;
      this.report.counts.svgs++;
      return n;
    } catch (e) {
      this.report.warnings.push(`Inline SVG could not be converted (${errMsg(e)}); a placeholder was created.`);
      const r = trackCreated(figma.createRectangle());
      r.name = `${ir.name || 'Icon'} (placeholder)`; r.resize(Math.max(1, ir.rect.w), Math.max(1, ir.rect.h));
      r.fills = [{ type: 'SOLID', color: { r: 0.85, g: 0.85, b: 0.85 } }];
      return r;
    }
  }

  // ---------- text & fonts ----------
  private async resolveFont(family: string, weight: number, italic: boolean): Promise<FontName> {
    const key = `${family}|${weight}|${italic}`;
    const cached = this.fontCache.get(key);
    if (cached) return cached;
    const target = this.p.fontMap[family] ?? family;
    let fam = findFamily(this.avail, target);
    let reason = this.p.fontMap[family] && this.p.fontMap[family] !== family ? 'mapped by you' : 'available';
    if (!fam) { fam = findFamily(this.avail, 'Inter') || Object.keys(this.avail)[0] || 'Inter'; reason = 'not available in Figma - fell back'; }
    const res = resolveFontStyle(this.avail[fam] || ['Regular'], weight, italic);
    let fn: FontName = { family: fam, style: res ? res.style : 'Regular' };
    if (res && !res.exact) reason += `; weight ${weight} approximated as "${res.style}"`;
    try { await this.load(fn); }
    catch {
      fn = { family: 'Inter', style: 'Regular' };
      reason = 'failed to load - fell back to Inter Regular';
      await this.load(fn);
    }
    const nk = `${family}>${fn.family}|${reason}`;
    const note = this.fontNotes.get(nk) || { source: family, target: `${fn.family}`, count: 0, reason };
    note.count++; this.fontNotes.set(nk, note);
    this.fontCache.set(key, fn);
    return fn;
  }

  private async load(fn: FontName): Promise<void> {
    const k = `${fn.family}|${fn.style}`;
    if (this.loaded.has(k)) return;
    await figma.loadFontAsync(fn);
    this.loaded.add(k);
  }

  private async createTextStyles(): Promise<void> {
    if (!this.styles.create) return;
    for (const t of this.p.tokens.textStyles) {
      try {
        const fn = await this.resolveFont(t.family, t.weight, t.italic);
        if (this.styles.existingTextFor(fn, t.size, t.lineHeight, t.letterSpacing)) { this.report.styles.reused++; continue; }
        const s = trackCreated(figma.createTextStyle());
        s.name = t.name; s.fontName = fn; s.fontSize = t.size;
        s.lineHeight = t.lineHeight ? { unit: 'PIXELS', value: t.lineHeight } : { unit: 'AUTO' };
        s.letterSpacing = { unit: 'PIXELS', value: t.letterSpacing };
        s.textDecoration = t.decoration;
        this.styleIds.set(t.key, s); this.report.textStyles++; this.report.styles.created++;
      } catch (e) { this.report.warnings.push(`Text style "${t.name}" failed: ${errMsg(e)}`); }
    }
  }

  private styleKey(t: NonNullable<IRNode['text']>): string {
    const s = t.style;
    return [s.family, Math.round(s.size), s.weight, s.italic, s.lineHeight && Math.round(s.lineHeight), s.letterSpacing, s.decoration].join('|');
  }

  private textFits = 0;
  /** Keep source single lines from wrapping when the replacement font is wider. */
  private fitTextToSource(n: TextNode, ir: IRNode): boolean {
    const t=ir.text!;
    const explicitLines=t.content.split('\n').length;
    if(this.p.config.sizing!=='fixed' || t.runs?.length || t.clamp || (t.multiline && t.lineCount!==explicitLines)) return false;
    n.textAutoResize='WIDTH_AND_HEIGHT';
    let fitted=false;
    for(let attempt=0;attempt<3 && n.width>ir.rect.w+.1;attempt++){
      const ratio=Math.min(1,Math.max(.1,(ir.rect.w-.15)/n.width));
      n.fontSize=Number(n.fontSize)*ratio;fitted=true;
    }
    n.textAutoResize='NONE';n.resize(Math.max(1,ir.rect.w),Math.max(1,ir.rect.h));
    if(fitted && ++this.textFits<=3)this.report.warnings.push(`Text "${t.content.slice(0,45)}" fitted to its source line width after font substitution; font size kept unbound to preserve the fit.`);
    return fitted;
  }

  private async makeText(ir: IRNode): Promise<SceneNode> {
    const t = ir.text!;
    const s = t.style;
    const n = trackCreated(figma.createText());
    const fn = await this.resolveFont(s.family, s.weight, s.italic);
    n.fontName = fn;
    n.characters = t.content;
    n.fontSize = s.size;
    n.lineHeight = s.lineHeight ? { unit: 'PIXELS', value: s.lineHeight } : { unit: 'AUTO' };
    n.letterSpacing = { unit: 'PIXELS', value: s.letterSpacing };
    n.textAlignHorizontal = s.align;
    n.textDecoration = s.decoration;
    n.fills = [this.solid(s.color, 'text')];
    if (t.runs?.length) this.bindFloat(n, 'fontSize', 'fontSize', s.size);
    // Fixed imports preserve the browser's line box. A substitute font must not
    // grow Auto Layout parents and push every following section out of position.
    if (this.p.config.sizing === 'fixed') {
      n.textAutoResize = 'NONE'; n.resize(Math.max(1, ir.rect.w), Math.max(1, ir.rect.h));
    } else if (t.multiline) { n.resize(Math.max(1, ir.rect.w), Math.max(1, ir.rect.h)); n.textAutoResize = 'HEIGHT'; }
    else n.textAutoResize = 'WIDTH_AND_HEIGHT';
    if (t.clamp) { try { n.textTruncation = 'ENDING'; n.maxLines = t.clamp; } catch { /* older files */ } }
    if (ir.box.opacity < 1) n.opacity = ir.box.opacity;
    if (t.runs && t.runs.length) {
      // inline styles (bold / colored / smaller spans) as ranges
      for (const r of t.runs) {
        try {
          const rs = r.style; const rf = await this.resolveFont(rs.family, rs.weight, rs.italic);
          n.setRangeFontName(r.s, r.e, rf); n.setRangeFontSize(r.s, r.e, rs.size);
          n.setRangeFills(r.s, r.e, [{ type: 'SOLID', color: { r: rs.color.r, g: rs.color.g, b: rs.color.b }, opacity: rs.color.a }]);
          n.setRangeTextDecoration(r.s, r.e, rs.decoration); n.setRangeLetterSpacing(r.s, r.e, { unit: 'PIXELS', value: rs.letterSpacing });
        } catch (e) { this.report.warnings.push(`Text style range failed: ${errMsg(e)}`); break; }
      }
      this.report.counts.texts++;
      return n;
    }
    await this.paintStyle(n, 'fill', s.color);
    const st = this.styleIds.get(this.styleKey(t)) ?? this.styles.existingTextFor(fn, s.size, s.lineHeight, s.letterSpacing);
    if (st) { try { await n.setTextStyleIdAsync(st.id); this.report.styles.applied++; } catch { /* keep direct formatting */ } }
    if (!this.fitTextToSource(n, ir)) this.bindFloat(n, 'fontSize', 'fontSize', s.size);
    this.report.counts.texts++;
    return n;
  }

  // ---------- component instances ----------
  // ---------- components: properties + variants ----------
  private ensureCompPage(): PageNode {
    if (!this.compPage) { this.compPage = trackCreated(figma.createPage()); this.compPage.name = 'Components'; }
    return this.compPage;
  }

  private sections = new Map<string, { sec: SectionNode | null; x: number; y: number; rowH: number; maxX: number }>();

  /** Puts a component on the Components page inside a section named after its category, with a caption above it. */
  private async parkOnCompPage(node: ComponentNode | ComponentSetNode, def: ComponentDef): Promise<void> {
    const page = this.ensureCompPage();
    const cat = def.category || 'Components';
    let sec = this.sections.get(cat);
    if (!sec) {
      let s: SectionNode | null = null;
      try { s = trackCreated(figma.createSection()); s.name = cat; page.appendChild(s); } catch { s = null; }
      sec = { sec: s, x: 80, y: 120, rowH: 0, maxX: 0 }; this.sections.set(cat, sec);
    }
    const parent: ChildrenMixin & BaseNode = sec.sec || page;
    const cellW = Math.max(Math.round(node.width), 380);
    if (sec.x + cellW > 2600) { sec.x = 80; sec.y += sec.rowH + 80; sec.rowH = 0; }
    try {
      await this.load({ family: 'Inter', style: 'Regular' }); await this.load({ family: 'Inter', style: 'Bold' });
      const cap = trackCreated(figma.createText());
      cap.fontName = { family: 'Inter', style: 'Bold' }; cap.characters = def.name; cap.fontSize = 14;
      const desc = trackCreated(figma.createText());
      desc.fontName = { family: 'Inter', style: 'Regular' }; desc.fontSize = 11; desc.characters = def.description || def.name;
      desc.resize(cellW, 40); desc.textAutoResize = 'HEIGHT'; desc.opacity = 0.7;
      parent.appendChild(cap); parent.appendChild(desc);
      cap.x = sec.x; cap.y = sec.y; desc.x = sec.x; desc.y = sec.y + 22;
      parent.appendChild(node);
      node.x = sec.x; node.y = sec.y + 22 + Math.round(desc.height) + 16;
    } catch (e) {
      parent.appendChild(node); node.x = sec.x; node.y = sec.y;
      this.report.warnings.push(`Component caption failed: ${errMsg(e)}`);
    }
    try { node.description = def.description || ''; } catch { /* optional */ }
    sec.x += cellW + 80; sec.maxX = Math.max(sec.maxX, sec.x); sec.rowH = Math.max(sec.rowH, node.y - sec.y + Math.round(node.height));
  }

  /** Sizes each section around its content and stacks the sections on the Components page. Call after all frames are built. */
  finalizeComponents(): void {
    if (this.geometryFallbacks) this.report.warnings.push(`${this.geometryFallbacks} container(s) restored to measured browser geometry after native layout verification.`);
    let y = 0;
    for (const sec of this.sections.values()) {
      if (!sec.sec) continue;
      try {
        const w = Math.max(600, sec.maxX), h = sec.y + sec.rowH + 100;
        sec.sec.resizeWithoutConstraints(w, h); sec.sec.x = 0; sec.sec.y = y; y += h + 160;
      } catch (e) { this.report.warnings.push(`Section layout failed: ${errMsg(e)}`); }
    }
  }

  /** Builds the component (or component set with Variant / State properties) for a definition, once. */
  private async ensureComponent(key: string): Promise<CompBuilt> {
    const have = this.built.get(key); if (have) return have;
    const def = this.defs.get(key)!;
    const comps: ComponentNode[] = []; const byName = new Map<string, ComponentNode>();
    let y = 0;
    for (const v of def.variants) {
      const f = (await this.makeFrame(v.ir, false)) as FrameNode;
      await this.buildChildren(v.ir, f);
      const c = trackCreated(figma.createComponentFromNode(f));
      c.name = def.variants.length > 1 ? v.name : this.uniqueComponentName(def.name);
      c.x = 0; c.y = y; y += Math.round(c.height) + 40;
      comps.push(c); byName.set(v.name, c);
    }
    let container: ComponentNode | ComponentSetNode;
    if (comps.length > 1) {
      container = figma.combineAsVariants(comps, this.ensureCompPage());
      container.name = this.uniqueComponentName(def.name);
      await this.parkOnCompPage(container, def);
    } else { container = comps[0]; await this.parkOnCompPage(container, def); }
    this.report.counts.components++;

    // TEXT properties: each text layer of every variant is bound to a property so instances can change the copy.
    const textKeys: string[] = [];
    const textsOf = (c: ComponentNode) => c.findAll((n) => n.type === 'TEXT') as TextNode[];
    const first = textsOf(comps[0]);
    if (first.length === def.texts.length && def.texts.length > 0 && comps.every((c) => textsOf(c).length === first.length)) {
      for (let i = 0; i < first.length; i++) {
        try {
          const k = container.addComponentProperty(def.texts[i], 'TEXT', first[i].characters);
          textKeys.push(k);
          for (const c of comps) { const t = textsOf(c); if (t.length === first.length) t[i].componentPropertyReferences = { characters: k }; }
        } catch (e) { this.report.warnings.push(`Component property "${def.texts[i]}" failed: ${errMsg(e)}`); textKeys.push(''); }
      }
    }
    // tab sets: clicking a tab inside a variant switches the component to the matching variant (works for every instance)
    if (def.variantProps.includes('Tab')) {
      for (let i = 0; i < def.variants.length; i++) {
        let hits = 0;
        for (const h of collectLinks(def.variants[i].ir, comps[i] as unknown as Parameters<typeof collectLinks>[1])) {
          if (h.link.kind !== 'variant') continue;
          const dest = [...byName.entries()].find(([, c]) => c.name === `Tab=${h.link.target}`)?.[1];
          if (!dest) continue;
          try { await (h.node as unknown as FrameNode).setReactionsAsync([{ trigger: { type: 'ON_CLICK' }, actions: [{ type: 'NODE', destinationId: dest.id, navigation: 'CHANGE_TO', transition: { type: 'SMART_ANIMATE', easing: { type: 'EASE_IN_AND_OUT' }, duration: 0.2 }, resetVideoPosition: false }] }]); hits++; }
          catch (e) { this.report.warnings.push(`Tab interaction failed: ${errMsg(e)}`); break; }
        }
        this.report.prototype.links += hits;
      }
    }
    const cb: CompBuilt = { def, byName, textKeys };
    this.built.set(key, cb);
    return cb;
  }

  private variantName(def: ComponentDef, appearance: string, state: string): string | null {
    if (def.variants.length === 1) return def.variants[0].name;
    const hit = def.variants.find((v) => (!def.variantProps.includes('Variant') || v.props.Variant === appearance) && (!def.variantProps.includes('Tab') || v.props.Tab === appearance) && (!def.variantProps.includes('State') || v.props.State === state));
    return hit ? hit.name : null;
  }

  private async makeInstance(ir: IRNode): Promise<SceneNode> {
    const cb = await this.ensureComponent(ir.component!.key);
    const def = cb.def;
    const appearance = ir.component!.variant || 'Default';
    const vname = this.variantName(def, appearance, 'Default') ?? def.variants[0].name;
    const comp = cb.byName.get(vname)!;
    const inst = trackCreated(comp.createInstance());
    inst.name = ir.name || def.name;

    // property values: variant selection + text copy
    const props: { [k: string]: string } = {};
    if (def.variantProps.includes('Variant')) props.Variant = appearance;
    if (def.variantProps.includes('Tab')) props.Tab = appearance;
    if (def.variantProps.includes('State')) props.State = 'Default';
    const srcTexts: IRNode[] = []; const srcImgs: IRNode[] = [];
    const all: IRNode[] = [];
    const collect = (n: IRNode) => { n.children.forEach((c) => { all.push(c); if (c.kind === 'text') srcTexts.push(c); else if (c.kind === 'image') srcImgs.push(c); collect(c); }); };
    collect(ir);
    cb.textKeys.forEach((k, i) => { if (k && srcTexts[i]) props[k] = srcTexts[i].text!.content; });
    try { inst.setProperties(props); } catch (e) { this.report.warnings.push(`Instance properties of "${def.name}" failed: ${errMsg(e)}`); }

    if (Math.abs(inst.width - ir.rect.w) > 1 || Math.abs(inst.height - ir.rect.h) > 1) {
      try { inst.resize(Math.max(1, ir.rect.w), Math.max(1, ir.rect.h)); } catch { /* keep component size */ }
    }
    // images are not component properties: override the fill; also record prototype links of descendants
    const dst = inst.findAll();
    if (dst.length === all.length) {
      for (let i = 0; i < all.length; i++) {
        const s = all[i], d = dst[i];
        try {
          if (s.kind === 'image' && d.type === 'RECTANGLE' && s.src) {
            const img = await this.getImage(s.src);
            if (img) d.fills = [{ type: 'IMAGE', imageHash: img.hash, scaleMode: s.fit === 'FIT' ? 'FIT' : 'FILL' }];
          }
        } catch (e) { this.report.warnings.push(`Instance override failed: ${errMsg(e)}`); }
      }
    }

    // interaction states -> prototype: hover/press change the instance to the matching variant
    if (def.variantProps.includes('State')) {
      const reactions: Reaction[] = [];
      const to = (state: string, trigger: Trigger) => {
        const n = this.variantName(def, appearance, state); const c = n && cb.byName.get(n);
        if (c && n !== vname) reactions.push({ trigger, actions: [{ type: 'NODE', destinationId: c.id, navigation: 'CHANGE_TO', transition: { type: 'SMART_ANIMATE', easing: { type: 'EASE_IN_AND_OUT' }, duration: 0.2 }, resetVideoPosition: false }] });
      };
      to('Hover', { type: 'ON_HOVER' }); to('Active', { type: 'ON_PRESS' });
      if (reactions.length) { try { await inst.setReactionsAsync(reactions); } catch (e) { this.report.warnings.push(`State interactions failed: ${errMsg(e)}`); } }
    }
    this.report.counts.instances++;
    return inst;
  }
}

interface CompBuilt { def: ComponentDef; byName: Map<string, ComponentNode>; textKeys: string[] }

export type { TextStyleToken };
