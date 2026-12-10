const WEIGHTS: [number, string[]][] = [
  [100, ['thin', 'hairline']],
  [200, ['extralight', 'ultralight']],
  [300, ['light']],
  [400, ['regular', 'normal', 'book', 'roman', '']],
  [500, ['medium']],
  [600, ['semibold', 'demibold']],
  [700, ['bold']],
  [800, ['extrabold', 'ultrabold']],
  [900, ['black', 'heavy']],
];

const norm = (s: string) => s.toLowerCase().replace(/[\s_-]/g, '');
export const isItalicStyle = (s: string) => /italic|oblique/i.test(s);

export function styleWeight(style: string): number | null {
  const base = norm(style.replace(/italic|oblique/gi, ''));
  for (const [w, names] of WEIGHTS) if (names.includes(base)) return w;
  return null;
}

export function weightName(weight: number): string {
  const w = Math.min(900, Math.max(100, Math.round(weight / 100) * 100));
  const n = WEIGHTS.find(([x]) => x === w)![1][0] || 'regular';
  return n.charAt(0).toUpperCase() + n.slice(1);
}

/** Picks the available style closest to a CSS weight. Returns null when the family has no styles. */
export function resolveFontStyle(styles: string[], weight: number, italic: boolean): { style: string; exact: boolean } | null {
  if (!styles.length) return null;
  const cands = styles.map((s) => ({ s, w: styleWeight(s), i: isItalicStyle(s) })).filter((x) => x.w !== null) as { s: string; w: number; i: boolean }[];
  if (!cands.length) return { style: styles[0], exact: false };
  const pool = cands.filter((c) => c.i === italic);
  const use = pool.length ? pool : cands;
  use.sort((a, b) => Math.abs(a.w - weight) - Math.abs(b.w - weight));
  const best = use[0];
  return { style: best.s, exact: best.w === Math.round(weight / 100) * 100 && best.i === italic };
}

export function findFamily(available: Record<string, string[]>, name: string): string | null {
  if (available[name]) return name;
  const lower = name.toLowerCase();
  for (const k of Object.keys(available)) if (k.toLowerCase() === lower) return k;
  return null;
}

export interface UsedFont {
  family: string; stack: string[]; nodes: number; variants: { weight: number; italic: boolean }[];
}

const GENERIC = new Set(['serif', 'sans-serif', 'monospace', 'cursive', 'fantasy', 'system-ui', 'ui-sans-serif', 'ui-serif', 'ui-monospace', '-apple-system', 'blinkmacsystemfont']);

export function collectUsedFonts(texts: { family: string; stack: string[]; weight: number; italic: boolean }[]): UsedFont[] {
  const map = new Map<string, UsedFont>();
  for (const t of texts) {
    let u = map.get(t.family);
    if (!u) { u = { family: t.family, stack: t.stack, nodes: 0, variants: [] }; map.set(t.family, u); }
    u.nodes++;
    if (!u.variants.some((v) => v.weight === t.weight && v.italic === t.italic)) u.variants.push({ weight: t.weight, italic: t.italic });
  }
  return [...map.values()].sort((a, b) => b.nodes - a.nodes);
}

/** Suggests a Figma family: first CSS-stack family that exists in Figma, else a generic match, else fallback. */
export function suggestReplacement(f: UsedFont, available: Record<string, string[]>, fallback: string): { family: string; reason: string } {
  for (const s of f.stack) {
    if (GENERIC.has(s.toLowerCase())) continue;
    const hit = findFamily(available, s);
    if (hit) return { family: hit, reason: hit === f.family ? 'available' : 'next family in CSS font stack' };
  }
  if (/estedad|vazir|yekan|iran|shabnam|samim|sahel/i.test(f.family)) {
    for (const candidate of ['Vazirmatn', 'Noto Sans Arabic', 'Noto Naskh Arabic', 'Tahoma', 'Arial']) {
      const hit = findFamily(available, candidate); if (hit) return { family: hit, reason: 'Arabic/Persian fallback family' };
    }
  }
  const stackText = f.stack.join(',').toLowerCase();
  const generic = /monospace|ui-monospace/.test(stackText) ? ['Roboto Mono', 'Courier New', 'Menlo']
    : /(^|,)\s*serif/.test(stackText) ? ['Georgia', 'Times New Roman', 'Noto Serif'] : [];
  for (const g of generic) { const hit = findFamily(available, g); if (hit) return { family: hit, reason: 'generic family match' }; }
  const fb = findFamily(available, fallback) || findFamily(available, 'Inter') || Object.keys(available)[0] || 'Inter';
  return { family: fb, reason: 'default fallback' };
}
