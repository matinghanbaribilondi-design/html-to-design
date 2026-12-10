import { trackCreated } from './journal';
import type { EffectToken, ImportConfig, ImportReport, RGBA, Shadow, TokenSet } from '../shared/types';
import { toHex } from '../utils/color';

const msg = (e: unknown) => (e instanceof Error ? e.message : String(e));
const near = (a: number, b: number, t = 1.01 / 255) => Math.abs(a - b) <= t;

/**
 * Figma styles (text / paint / effect).
 *  off    - do nothing
 *  figma  - apply styles that already exist in this file when a value matches
 *  create - create new styles from the page
 *  both   - reuse existing, create only the missing ones
 */
export class Styles {
  useExisting = false;
  create = false;
  private text: TextStyle[] = [];
  private paint: PaintStyle[] = [];
  private effect: EffectStyle[] = [];
  private createdPaint = new Map<string, PaintStyle>();
  private createdEffect = new Map<string, EffectStyle>();
  private memoPaint = new Map<string, PaintStyle | null>();
  private memoEffect = new Map<string, EffectStyle | null>();

  static async prepare(tokens: TokenSet, cfg: ImportConfig, report: ImportReport): Promise<Styles> {
    const s = new Styles();
    s.useExisting = cfg.styleMode === 'figma' || cfg.styleMode === 'both';
    s.create = cfg.styleMode === 'create' || cfg.styleMode === 'both';
    if (cfg.styleMode === 'off') return s;
    if (s.useExisting) {
      try {
        s.text = await figma.getLocalTextStylesAsync();
        s.paint = await figma.getLocalPaintStylesAsync();
        s.effect = await figma.getLocalEffectStylesAsync();
        report.warnings.push(`Styles in this file: ${s.text.length} text, ${s.paint.length} color, ${s.effect.length} effect.`);
      } catch (e) { report.warnings.push(`Could not read the styles in this file: ${msg(e)}`); s.useExisting = false; }
    }
    if (s.create) {
      for (const c of tokens.colors) {
        if (s.useExisting && s.existingPaint(c.value)) { report.styles.reused++; continue; }
        try {
          const st = trackCreated(figma.createPaintStyle());
          st.name = c.name; st.paints = [{ type: 'SOLID', color: { r: c.value.r, g: c.value.g, b: c.value.b }, opacity: c.value.a }];
          s.createdPaint.set(toHex(c.value), st); report.styles.created++;
        } catch (e) { report.warnings.push(`Color style "${c.name}" failed: ${msg(e)}`); }
      }
      for (const e of tokens.effects) {
        if (s.useExisting && s.existingEffect(e.shadows)) { report.styles.reused++; continue; }
        try {
          const st = trackCreated(figma.createEffectStyle()); st.name = e.name; st.effects = s.toEffects(e.shadows);
          s.createdEffect.set(e.key, st); report.styles.created++;
        } catch (er) { report.warnings.push(`Effect style "${e.name}" failed: ${msg(er)}`); }
      }
    }
    return s;
  }

  toEffects(sh: Shadow[]): Effect[] {
    return sh.map((x) => ({ type: x.inset ? 'INNER_SHADOW' as const : 'DROP_SHADOW' as const, color: { r: x.color.r, g: x.color.g, b: x.color.b, a: x.color.a }, offset: { x: x.x, y: x.y }, radius: Math.max(0, x.blur), spread: x.spread, visible: true, blendMode: 'NORMAL' as const }));
  }

  private existingPaint(c: RGBA): PaintStyle | null {
    const k = toHex(c);
    if (this.memoPaint.has(k)) return this.memoPaint.get(k)!;
    const hit = this.paint.find((s) => {
      const p = s.paints[0];
      return s.paints.length === 1 && p.type === 'SOLID' && near(p.color.r, c.r) && near(p.color.g, c.g) && near(p.color.b, c.b) && Math.abs((p.opacity ?? 1) - c.a) < 0.02;
    }) ?? null;
    this.memoPaint.set(k, hit); return hit;
  }
  paintFor(c: RGBA): PaintStyle | null {
    if (!this.useExisting && !this.create) return null;
    return (this.useExisting && this.existingPaint(c)) || this.createdPaint.get(toHex(c)) || null;
  }

  private eKey(sh: Shadow[]) { return JSON.stringify(sh.map((x) => [x.x, x.y, x.blur, x.spread, !!x.inset, toHex(x.color)])); }
  private existingEffect(sh: Shadow[]): EffectStyle | null {
    const k = this.eKey(sh);
    if (this.memoEffect.has(k)) return this.memoEffect.get(k)!;
    const hit = this.effect.find((s) => s.effects.length === sh.length && s.effects.every((e, i) => {
      const x = sh[i];
      return (e.type === (x.inset ? 'INNER_SHADOW' : 'DROP_SHADOW')) && near(e.color.r, x.color.r, 0.01) && near(e.color.g, x.color.g, 0.01) && near(e.color.b, x.color.b, 0.01) && Math.abs(e.color.a - x.color.a) < 0.02
        && e.offset.x === x.x && e.offset.y === x.y && Math.abs(e.radius - x.blur) < 0.5 && Math.abs((e.spread ?? 0) - x.spread) < 0.5;
    })) ?? null;
    this.memoEffect.set(k, hit); return hit;
  }
  effectFor(sh: Shadow[]): EffectStyle | null {
    if (!this.useExisting && !this.create) return null;
    return (this.useExisting && this.existingEffect(sh)) || this.createdEffect.get(this.eKey(sh)) || null;
  }

  existingTextFor(fn: FontName, size: number, lineHeight: number | null, letterSpacing: number): TextStyle | null {
    if (!this.useExisting) return null;
    return this.text.find((s) => {
      if (s.fontName.family !== fn.family || s.fontName.style !== fn.style || Math.abs(s.fontSize - size) > 0.1) return false;
      const lh = s.lineHeight;
      if (lineHeight === null ? lh.unit !== 'AUTO' : !(lh.unit === 'PIXELS' && Math.abs(lh.value - lineHeight) <= 0.6)) return false;
      const ls = s.letterSpacing;
      return Math.abs((ls.unit === 'PIXELS' ? ls.value : 0) - letterSpacing) <= 0.15;
    }) ?? null;
  }
}

export type { EffectToken };
