import { it, expect } from 'vitest';
import { Builder } from '../src/main/builder';
import { box } from './helpers';
it('restores measured coordinates when native Auto Layout differs from the simulated layout',()=>{
 const report={counts:{autoLayouts:1},warnings:[]} as any;
 const builder=new Builder({components:[],config:{sizing:'fixed'}} as any,{},{} as any,{} as any,report,()=>false,()=>{});
 const child={x:200,y:100,width:140,height:90,resize(w:number,h:number){this.width=w;this.height=h}};
 const frame={layoutMode:'HORIZONTAL',children:[child],resize(w:number,h:number){}};
 const ir=box(0,0,300,100,{children:[box(10,20,100,40)]});
 (builder as any).verifyFrameGeometry(ir,frame);
 expect(frame.layoutMode).toBe('NONE');expect([child.x,child.y,child.width,child.height]).toEqual([10,20,100,40]);expect(report.counts.autoLayouts).toBe(0);
});
