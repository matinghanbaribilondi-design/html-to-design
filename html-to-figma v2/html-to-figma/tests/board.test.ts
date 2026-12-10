import { describe, it, expect } from 'vitest';
import { planBoard } from '../src/main/board';
import type { FrameSpec } from '../src/shared/types';
const item=(pageId:string,theme:string,order:number,group='Public website',width=1440,height=900) => ({width,height,spec:{pageId,page:'Same title',theme,order,group,width} as FrameSpec});
describe('canvas atlas',()=>{
 it('pairs modes, retains page identity and packs sections without overlap',()=>{
   const board=planBoard([item('two','Dark',1),item('one','Dark',0),item('two','Light',1),item('one','Light',0),item('admin','Dark',2,'Administration')]);
   expect(board).toHaveLength(3);expect(board[0].cells.map(c=>c.index)).toEqual([3,1]);
   expect(board[0].cells[0].y).toBe(board[0].cells[1].y);expect(board[1].x).toBeGreaterThan(board[0].width);
   expect(board[2].y).toBeGreaterThan(board[0].height);
   for(let i=0;i<board.length;i++)for(let j=i+1;j<board.length;j++){const a=board[i],b=board[j];expect(a.x+a.width<=b.x || b.x+b.width<=a.x || a.y+a.height<=b.y || b.y+b.height<=a.y).toBe(true)}
 });
 it('uses real built heights and separates viewports into rows',()=>{
  const board=planBoard([item('one','Dark',0,'Pages',1440,4400),item('one','Light',0,'Pages',1440,4500),item('one','Dark',0,'Pages',390,7000)]);
  expect(board[0].cells[2].y).toBeGreaterThan(4500);expect(board[0].height).toBeGreaterThan(11500);
 });
});
