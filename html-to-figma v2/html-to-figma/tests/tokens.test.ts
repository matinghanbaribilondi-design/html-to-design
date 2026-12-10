import { describe, expect, it } from 'vitest';
import { extractTokens } from '../src/variables/tokens';
import { parseColor, toHex } from '../src/utils/color';
import { parseShadows } from '../src/utils/css';
import { resolveFontStyle, suggestReplacement, collectUsedFonts } from '../src/fonts/fonts';
import { box } from './helpers';

const blue = { r: 0, g: 0, b: 1, a: 1 };
const white = { r: 1, g: 1, b: 1, a: 1 };

describe('color utils', () => {
  it('parses common formats', () => {
    expect(toHex(parseColor('rgb(240, 70, 33)')!)).toBe('#F04621');
    expect(toHex(parseColor('#fff')!)).toBe('#FFFFFF');
    expect(parseColor('rgba(0, 0, 0, 0.5)')!.a).toBe(0.5);
    expect(parseColor('rgb(0 0 0 / 50%)')!.a).toBe(0.5);
    expect(parseColor('transparent')!.a).toBe(0);
    expect(parseColor('banana')).toBeNull();
  });
  it('parses shadows', () => {
    const { shadows, skipped } = parseShadows('rgba(0, 0, 0, 0.1) 0px 4px 6px -1px, rgba(0,0,0,0.2) 0px 1px 2px 0px inset');
    expect(shadows).toHaveLength(2);
    expect(shadows[0]).toMatchObject({ x: 0, y: 4, blur: 6, spread: -1 });
    expect(shadows[1].inset).toBe(true);
    expect(skipped).toBe(0);
  });
});

describe('token extraction', () => {
  const root = box(0, 0, 100, 100, {
    children: [
      box(0, 0, 10, 10, { box: { ...box(0, 0, 0, 0).box, bg: blue } }),
      box(0, 0, 10, 10, { box: { ...box(0, 0, 0, 0).box, bg: blue } }),
      box(0, 0, 10, 10, { box: { ...box(0, 0, 0, 0).box, bg: white, radius: [8, 8, 8, 8] } }),
    ],
  });
  it('deduplicates colors and names them by role/rank', () => {
    const t = extractTokens(root, { naming: 'semantic', cssVars: {} });
    expect(t.colors).toHaveLength(2);
    expect(t.colors[0].name).toBe('color/background/primary');
    expect(t.colors[0].uses).toBe(2);
    expect(t.colors.every((c) => c.origin === 'inferred')).toBe(true);
  });
  it('marks colors matching CSS custom properties as source-derived', () => {
    const t = extractTokens(root, { naming: 'source', cssVars: { '--brand': '#0000ff' } });
    const c = t.colors.find((x) => x.key === '#0000FF')!;
    expect(c.origin).toBe('source');
    expect(c.name).toBe('source/brand');
  });
  it('only keeps radius values used at least twice', () => {
    const t = extractTokens(root, { naming: 'semantic', cssVars: {} });
    expect(t.floats.find((f) => f.kind === 'radius')).toBeUndefined(); // one node, even with 4 equal corners => 1 use
    const two = box(0, 0, 100, 100, { children: [root.children[2], box(0, 0, 5, 5, { box: { ...root.children[2].box } })] });
    expect(extractTokens(two, { naming: 'semantic', cssVars: {} }).floats.find((f) => f.key === 'radius:8')?.uses).toBe(2);
  });
});

describe('fonts', () => {
  const styles = ['Regular', 'Italic', 'Medium', 'Semi Bold', 'Bold', 'Bold Italic'];
  it('maps CSS weights to available styles', () => {
    expect(resolveFontStyle(styles, 600, false)).toMatchObject({ style: 'Semi Bold', exact: true });
    expect(resolveFontStyle(styles, 400, true)?.style).toBe('Italic');
    expect(resolveFontStyle(styles, 800, false)).toMatchObject({ style: 'Bold', exact: false });
    expect(resolveFontStyle([], 400, false)).toBeNull();
  });
  it('suggests the first available family in the CSS stack', () => {
    const [f] = collectUsedFonts([{ family: 'Yekan Bakh', stack: ['Yekan Bakh', 'Arial', 'sans-serif'], weight: 400, italic: false }]);
    const s = suggestReplacement(f, { Arial: ['Regular'], Inter: ['Regular'] }, 'Inter');
    expect(s.family).toBe('Arial');
  });
  it('falls back to the default font when nothing in the stack exists', () => {
    const [f] = collectUsedFonts([{ family: 'Foo', stack: ['Foo', 'sans-serif'], weight: 400, italic: false }]);
    expect(suggestReplacement(f, { Inter: ['Regular'] }, 'Inter')).toMatchObject({ family: 'Inter', reason: 'default fallback' });
  });
});
