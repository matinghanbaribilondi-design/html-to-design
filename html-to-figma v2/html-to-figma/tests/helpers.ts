import { makeNode } from '../src/utils/ir';
import type { IRNode, Rect } from '../src/shared/types';

export const box = (x: number, y: number, w: number, h: number, extra: Partial<IRNode> = {}): IRNode =>
  makeNode({ rect: { x, y, w, h } as Rect, ...extra });
