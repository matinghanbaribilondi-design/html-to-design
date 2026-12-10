import { it, expect } from 'vitest';
import { resolvePairs } from '../src/converter/themes';
it('does not collapse two semantic roles with conflicting alternate colors',()=>{
 const white={r:1,g:1,b:1,a:1},gray={r:.5,g:.5,b:.5,a:1};
 const mappings=new Map([['#000000',new Map([['#ffffff',{c:white,n:12}],['#808080',{c:gray,n:2}]])]]);
 expect(resolvePairs(mappings).has('#000000')).toBe(false);
});
