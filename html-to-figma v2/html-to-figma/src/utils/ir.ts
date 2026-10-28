import type { BoxStyle, IRNode, LayoutHints, Rect } from '../shared/types';

export const emptyBox = (): BoxStyle => ({
  bg: null, bgImage: null, opacity: 1, border: [0, 0, 0, 0], borderColor: null,
  radius: [0, 0, 0, 0], shadows: [], clip: false,
});

export const emptyHints = (): LayoutHints => ({
  display: 'block', flexDirection: 'row', justify: 'normal', align: 'normal', wrap: false, grow: 0, position: 'static',
});

let counter = 0;
export function makeNode(p: Partial<IRNode> & { rect: Rect }): IRNode {
  return {
    id: p.id ?? `x${++counter}`,
    kind: 'frame', name: 'Frame', tag: 'div',
    box: emptyBox(), hints: emptyHints(), children: [],
    ...p,
  } as IRNode;
}

export function walk(n: IRNode, fn: (n: IRNode, parent: IRNode | null) => void, parent: IRNode | null = null): void {
  fn(n, parent);
  for (const c of n.children) walk(c, fn, n);
}
