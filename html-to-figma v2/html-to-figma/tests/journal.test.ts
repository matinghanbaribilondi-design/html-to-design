import { describe, it, expect } from 'vitest';
import { beginImport, trackCreated, finishImport } from '../src/main/journal';
describe('import resource rollback', () => {
  it('removes only tracked resources, in reverse creation order', () => {
    const removed: number[] = [];
    beginImport(); trackCreated({ remove: () => removed.push(1) }); trackCreated({ remove: () => removed.push(2) });
    finishImport(true); finishImport(true);
    expect(removed).toEqual([2, 1]);
  });
  it('keeps committed resources and tolerates already removed children', () => {
    let removed = false;
    beginImport(); trackCreated({ remove: () => { removed = true; } }); finishImport(false); finishImport(true);
    expect(removed).toBe(false);
    beginImport(); trackCreated({ remove: () => { removed = true; } }); trackCreated({ remove: () => { throw Error('removed'); } }); finishImport(true);
    expect(removed).toBe(true);
  });
});
