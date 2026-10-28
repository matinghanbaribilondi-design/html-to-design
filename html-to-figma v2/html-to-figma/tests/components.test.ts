import { describe, expect, it } from 'vitest';
import { applyLayout, LayoutOptions } from '../src/layout/infer';
import { detectComponents } from '../src/layout/components';
import { buildDefs, collectGroups, lookOf, textNames } from '../src/converter/componentdefs';
import { collectLinks } from '../src/main/prototype';
import { box } from './helpers';
import type { IRNode } from '../src/shared/types';

const opts: LayoutOptions = { strategy: 'auto', behavior: 'smart', mode: 'visual', convertFlexGrid: true, overlays: true, preserveSizing: true };
const style = (c: number) => ({ family: 'Inter', stack: ['Inter'], size: 14, weight: 400, italic: false, lineHeight: null, letterSpacing: 0, align: 'LEFT' as const, decoration: 'NONE' as const, color: { r: c, g: c, b: c, a: 1 } });
const btn = (x: number, label: string, bg: number, cls: string[]): IRNode => box(x, 10, 80, 30, {
  tag: 'a', cls, name: 'Link', box: { ...box(0, 0, 0, 0).box, bg: { r: bg, g: 0, b: 0, a: 1 }, radius: [6, 6, 6, 6] },
  children: [box(12, 6, 56, 18, { kind: 'text', tag: 'a', text: { content: label, multiline: false, style: style(1) } })],
});

describe('component definitions', () => {
  it('turns differently colored buttons into variants of one Button component with text properties', () => {
    const root = box(0, 0, 1000, 800, { children: [btn(0, 'Save', 1, ['btn', 'primary']), btn(100, 'Cancel', 0.2, ['btn', 'ghost']), btn(200, 'Delete', 0.5, ['btn', 'danger'])] });
    applyLayout(root, opts);
    detectComponents([root], 2);
    const defs = buildDefs(collectGroups([root]));
    expect(defs).toHaveLength(1);
    expect(defs[0].name).toBe('Button');
    expect(defs[0].variantProps).toEqual(['Variant']);
    expect(defs[0].variants.map((v) => v.props.Variant)).toEqual(['Default', 'Ghost', 'Danger']);
    expect(defs[0].texts).toEqual(['Label']);
    expect(root.children[1].component?.variant).toBe('Ghost');
  });
  it('lookOf differs when colors differ', () => {
    expect(lookOf(btn(0, 'a', 1, []))).not.toBe(lookOf(btn(0, 'a', 0.5, [])));
    expect(textNames(btn(0, 'a', 1, []))).toEqual(['Label']);
  });
});

describe('prototype links', () => {
  it('pairs links by structure, not by node ids', () => {
    const a = box(0, 0, 10, 10, { link: { kind: 'page', target: 'p1' } });
    const ir = box(0, 0, 100, 100, { children: [box(0, 0, 50, 50, { children: [a] }), box(0, 0, 10, 10, { link: { kind: 'close' } })] });
    const fake = { children: [{ children: [{ children: [] as unknown[] }] }, { children: [] as unknown[] }] };
    const hits = collectLinks(ir, fake as never);
    expect(hits.map((h) => h.link.kind)).toEqual(['page', 'close']);
    expect(hits[0].node).toBe((fake.children[0] as { children: unknown[] }).children[0]);
  });
});
