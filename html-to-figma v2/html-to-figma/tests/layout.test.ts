import { describe, expect, it } from 'vitest';
import { applyLayout, tryAxis, LayoutOptions } from '../src/layout/infer';
import { detectComponents } from '../src/layout/components';
import { box } from './helpers';

const opts: LayoutOptions = { strategy: 'auto', behavior: 'smart', mode: 'visual', convertFlexGrid: true, overlays: true, preserveSizing: true };

describe('layout inference', () => {
  it('detects a horizontal row with uniform gap and padding', () => {
    const root = box(0, 0, 400, 60, { children: [box(16, 10, 100, 40), box(132, 10, 100, 40), box(248, 10, 100, 40)] });
    root.hints.display = 'flex';
    applyLayout(root, opts);
    expect(root.layout?.mode).toBe('AUTO');
    expect(root.layout?.dir).toBe('HORIZONTAL');
    expect(root.layout?.gap).toBe(16);
    expect(root.layout?.pad[3]).toBe(16);
  });

  it('detects a vertical stack', () => {
    const root = box(0, 0, 300, 300, { children: [box(20, 20, 260, 50), box(20, 90, 260, 50), box(20, 160, 260, 50)] });
    applyLayout(root, opts);
    expect(root.layout?.dir).toBe('VERTICAL');
    expect(root.layout?.gap).toBe(20);
    expect(root.layout?.pad[0]).toBe(20);
  });

  it('detects center alignment on the cross axis', () => {
    const root = box(0, 0, 300, 200, { children: [box(100, 20, 100, 40), box(75, 80, 150, 40)] });
    applyLayout(root, opts);
    expect(root.layout?.mode).toBe('AUTO');
    expect(root.layout?.cross).toBe('CENTER');
  });

  it('uses SPACE_BETWEEN when CSS says so', () => {
    const root = box(0, 0, 400, 50, { children: [box(10, 5, 80, 40), box(160, 5, 80, 40), box(310, 5, 80, 40)] });
    root.hints.display = 'flex';
    root.hints.justify = 'space-between';
    applyLayout(root, opts);
    expect(root.layout?.main).toBe('SPACE_BETWEEN');
  });

  it('falls back to absolute positions for overlapping, non-uniform content', () => {
    const root = box(0, 0, 300, 300, { children: [box(0, 0, 200, 200), box(100, 100, 200, 200)] });
    applyLayout(root, { ...opts, behavior: 'strict' });
    expect(root.layout?.mode).toBe('NONE');
  });

  it('rebuilds a 2x2 grid as nested rows', () => {
    const root = box(0, 0, 220, 220, { children: [box(10, 10, 100, 100), box(120, 10, 100, 100), box(10, 120, 100, 100), box(120, 120, 100, 100)] });
    root.hints.display = 'grid';
    const st = applyLayout(root, opts);
    expect(st.syntheticRows).toBe(2);
    expect(root.children).toHaveLength(2);
    expect(root.children[0].layout?.dir).toBe('HORIZONTAL');
  });

  it('keeps absolute children out of flow', () => {
    const badge = box(250, 5, 30, 30, { absolute: true });
    const root = box(0, 0, 300, 100, { children: [box(10, 10, 100, 80), box(120, 10, 100, 80), badge] });
    applyLayout(root, opts);
    expect(root.layout?.mode).toBe('AUTO');
    expect(root.children[root.children.length - 1]).toBe(badge);
  });

  it('honours the Preserve Position strategy', () => {
    const root = box(0, 0, 300, 100, { children: [box(10, 10, 100, 80)] });
    applyLayout(root, { ...opts, strategy: 'absolute' });
    expect(root.layout?.mode).toBe('NONE');
  });

  it('simulation rejects non-uniform gaps beyond tolerance', () => {
    const kids = [box(0, 0, 50, 50), box(60, 0, 50, 50), box(200, 0, 50, 50)];
    expect(tryAxis(260, 50, kids, 'HORIZONTAL', { justify: 'normal', align: 'normal' }, 2)).toBeNull();
  });
});

describe('component detection', () => {
  const card = (x: number, label: string) => {
    const t = box(10, 10, 80, 20, { kind: 'text', text: { content: label, multiline: false, style: { family: 'Inter', stack: ['Inter'], size: 14, weight: 400, italic: false, lineHeight: null, letterSpacing: 0, align: 'LEFT', decoration: 'NONE', color: { r: 0, g: 0, b: 0, a: 1 } } } });
    const t2 = box(10, 40, 80, 20, { kind: 'text', text: t.text });
    return box(x, 0, 100, 80, { box: { ...box(0, 0, 0, 0).box, radius: [8, 8, 8, 8] }, children: [t, t2] });
  };
  it('groups three identical cards', () => {
    const root = box(0, 0, 400, 80, { children: [card(0, 'a'), card(110, 'b'), card(220, 'c')] });
    applyLayout(root, opts);
    const st = detectComponents([root], 3);
    expect(st.masters).toBe(1);
    expect(st.instances).toBe(2);
  });
  it('does nothing for two cards when min is 3', () => {
    const root = box(0, 0, 400, 80, { children: [card(0, 'a'), card(110, 'b')] });
    applyLayout(root, opts);
    expect(detectComponents([root], 3).masters).toBe(0);
  });
});

describe('component detection across the document', () => {
  const mk = (x: number) => box(x, 0, 100, 60, { box: { ...box(0, 0, 0, 0).box, radius: [8, 8, 8, 8] }, children: [box(5, 5, 90, 20), box(5, 30, 90, 20)] });
  it('groups identical frames in different parents', () => {
    const a = box(0, 0, 400, 100, { children: [mk(0), mk(120)] });
    const b = box(0, 0, 400, 100, { children: [mk(0)] });
    applyLayout(a, opts); applyLayout(b, opts);
    const st = detectComponents([a, b], 2);
    expect(st.masters).toBe(1);
    expect(st.instances).toBe(2);
    expect(a.children[0].component?.role).toBe('master');
    expect(b.children[0].component?.role).toBe('instance');
  });
});
