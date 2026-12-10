import { describe, it, expect } from 'vitest';
import { isHostSource } from '../src/ui/bridge';
describe('Figma nested host transport', () => {
  it('accepts host ancestors and native bridge messages, rejects child previews', () => {
    const top = {} as Window; Object.assign(top,{parent:top});
    const middle = {parent:top} as Window;
    const parent = {parent:middle} as Window;
    expect(isHostSource(top,parent)).toBe(true);
    expect(isHostSource(middle,parent)).toBe(true);
    expect(isHostSource(null,parent)).toBe(true);
    expect(isHostSource({parent} as Window,parent)).toBe(false);
  });
});
