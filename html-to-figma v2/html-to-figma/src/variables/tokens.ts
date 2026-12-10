import type { ColorToken, EffectToken, FloatToken, IRNode, RGBA, TextStyleToken, TokenSet } from '../shared/types';
import { parseColor, toHex } from '../utils/color';
import { walk } from '../utils/ir';
import { weightName } from '../fonts/fonts';

type Role = ColorToken['role'];
const ROLES: Role[] = ['background', 'text', 'border'];
const RANK = ['primary', 'secondary', 'tertiary'];
const CSS_PROP: Record<Role, string> = { background: 'background-color', text: 'color', border: 'border-color' };

export interface TokenOptions { naming: 'semantic' | 'css' | 'source'; cssVars: Record<string, string>; minUses?: number; alts?: Record<string, Map<string, RGBA>> }

export function extractTokens(roots: IRNode | IRNode[], opts: TokenOptions): TokenSet {
  const rootList = Array.isArray(roots) ? roots : [roots];
  const colors = new Map<string, { value: RGBA; roles: Record<Role, number> }>();
  const spacing = new Map<number, number>(), radius = new Map<number, number>(), sizes = new Map<number, number>();
  const styles = new Map<string, TextStyleToken>();
  const effects = new Map<string, EffectToken>();

  const addColor = (c: RGBA | null, role: Role) => {
    if (!c || c.a < 0.01) return;
    const key = toHex(c);
    let e = colors.get(key);
    if (!e) { e = { value: c, roles: { background: 0, text: 0, border: 0 } }; colors.set(key, e); }
    e.roles[role]++;
  };
  const inc = (m: Map<number, number>, v: number) => { if (v > 0 && Number.isFinite(v)) m.set(v, (m.get(v) || 0) + 1); };

  const visitNode = (n: IRNode) => {
    if (n.kind === 'text' && n.text) {
      const s = n.text.style;
      addColor(s.color, 'text');
      inc(sizes, Math.round(s.size));
      const key = [s.family, Math.round(s.size), s.weight, s.italic, s.lineHeight && Math.round(s.lineHeight), s.letterSpacing, s.decoration].join('|');
      const ex = styles.get(key);
      if (ex) ex.uses++;
      else styles.set(key, {
        key, family: s.family, size: s.size, weight: s.weight, italic: s.italic, lineHeight: s.lineHeight,
        letterSpacing: s.letterSpacing, decoration: s.decoration, uses: 1,
        name: `Imported/${Math.round(s.size)}px ${weightName(s.weight)}${s.italic ? ' Italic' : ''}`,
      });
    }
    if (n.box.shadows.length) {
      const key = JSON.stringify(n.box.shadows.map((x) => [x.x, x.y, x.blur, x.spread, !!x.inset, toHex(x.color)]));
      const e = effects.get(key); if (e) e.uses++; else effects.set(key, { key, shadows: n.box.shadows, uses: 1, name: '' });
    }
    addColor(n.box.bg, 'background');
    if (n.box.border.some((b) => b > 0)) addColor(n.box.borderColor, 'border');
    new Set(n.box.radius.filter((r) => r > 0 && r <= 200).map(Math.round)).forEach((r) => inc(radius, r)); // once per node per distinct value
    if (n.layout && n.layout.mode === 'AUTO') {
      n.layout.pad.forEach((p) => inc(spacing, Math.round(p)));
      inc(spacing, Math.round(n.layout.gap));
    }
  };
  rootList.forEach((r) => walk(r, visitNode));

  // CSS custom properties that resolve to a color -> "source-derived" names
  const sourceNames = new Map<string, string>();
  for (const [name, val] of Object.entries(opts.cssVars)) {
    const c = parseColor(val);
    if (c && c.a > 0.01 && !sourceNames.has(toHex(c))) sourceNames.set(toHex(c), name.replace(/^--/, ''));
  }

  const buckets: Record<Role, { key: string; value: RGBA; total: number }[]> = { background: [], text: [], border: [] };
  for (const [key, e] of colors) {
    const role = ROLES.reduce((best, r) => (e.roles[r] > e.roles[best] ? r : best), 'background' as Role);
    buckets[role].push({ key, value: e.value, total: e.roles.background + e.roles.text + e.roles.border });
  }
  const colorTokens: ColorToken[] = [];
  for (const role of ROLES) {
    buckets[role].sort((a, b) => b.total - a.total);
    buckets[role].forEach((b, i) => {
      const rank = role === 'border' ? (i === 0 ? 'default' : i === 1 ? 'strong' : `n${i + 1}`) : (RANK[i] || `n${i + 1}`);
      const src = sourceNames.get(b.key);
      let name = `color/${role}/${rank}`;
      if (opts.naming === 'css') name = `${CSS_PROP[role]}/${i + 1}`;
      else if (opts.naming === 'source' && src) name = `source/${src}`;
      colorTokens.push({ key: b.key, value: b.value, role, name, uses: b.total, origin: src ? 'source' : 'inferred', sourceName: src, alts: opts.alts ? Object.fromEntries(Object.entries(opts.alts).flatMap(([t, m]) => (m.get(b.key) ? [[t, m.get(b.key)!]] : []))) : undefined });
    });
  }

  const floats: FloatToken[] = [];
  const addFloats = (m: Map<number, number>, kind: FloatToken['kind'], minUses: number, cap: number, prefix: string) => {
    [...m.entries()].filter(([, u]) => u >= minUses).sort((a, b) => b[1] - a[1]).slice(0, cap).sort((a, b) => a[0] - b[0])
      .forEach(([value, uses]) => floats.push({ key: `${kind}:${value}`, kind, value, uses, name: `${prefix}/${value}` }));
  };
  const css = opts.naming === 'css';
  const mu = opts.minUses ?? 2; const cap = mu === 1 ? 60 : 14;
  addFloats(spacing, 'spacing', mu, cap, css ? 'padding' : 'spacing');
  addFloats(radius, 'radius', mu, cap, css ? 'border-radius' : 'radius');
  addFloats(sizes, 'fontSize', 1, 12, css ? 'font-size' : 'typography/size');

  const textStyles = [...styles.values()].filter((s) => s.uses >= 2).sort((a, b) => b.uses - a.uses).slice(0, 20);
  const effectTokens = [...effects.values()].filter((e) => e.uses >= 2).sort((a, b) => b.uses - a.uses).slice(0, 10);
  effectTokens.forEach((e, i) => { e.name = `effect/shadow-${i + 1}`; });
  return { colors: colorTokens, floats, textStyles, effects: effectTokens };
}
