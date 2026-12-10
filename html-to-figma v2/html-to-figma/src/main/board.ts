import type { FrameSpec } from '../shared/types';

export interface BoardItem { spec: FrameSpec; width: number; height: number }
export interface BoardCell { index: number; x: number; y: number; name: string }
export interface BoardSection { name: string; x: number; y: number; width: number; height: number; cells: BoardCell[] }
const clean = (s: string) => s.replace(/[\u0000-\u001f]/g, ' ').replace(/\s+/g, ' ').trim();
/** Two page sections per shelf; viewport rows, theme columns. Identity uses IDs, never titles. */
export function planBoard(items: BoardItem[]): BoardSection[] {
  const themes = [...new Set(items.map(i => i.spec.theme || 'Default'))];
  themes.sort((a,b) => (a === 'Light' ? -1 : b === 'Light' ? 1 : a === 'Dark' ? -1 : b === 'Dark' ? 1 : 0));
  const groups = new Map<string, { index: number; item: BoardItem }[]>();
  items.forEach((item,index) => {
    const key = `${item.spec.group || 'Pages'}|${item.spec.pageId}`;
    const list=groups.get(key)||[]; list.push({index,item}); groups.set(key,list);
  });
  const rank: Record<string,number> = {'Public website':0,'Customer workspace':1,'Administration':2};
  const pages=[...groups.values()].sort((a,b) => (rank[a[0].item.spec.group || 'Pages'] ?? 3)-(rank[b[0].item.spec.group || 'Pages'] ?? 3) || (a[0].item.spec.order ?? a[0].index)-(b[0].item.spec.order ?? b[0].index));
  const sections: BoardSection[]=[];
  pages.forEach((entries, order) => {
    const spec=entries[0].item.spec, number=String(order+1).padStart(2,'0');
    const widths=[...new Set(entries.map(e=>e.item.spec.width))].sort((a,b)=>b-a);
    const columnWidths=themes.map(t=>Math.max(0,...entries.filter(e=>(e.item.spec.theme||'Default')===t).map(e=>e.item.width)));
    const cells: BoardCell[]=[];let y=80;
    for (const width of widths) {
      // Base screen first, followed by its overlays/motion captures, in source order.
      const states=[...new Set(entries.filter(e=>e.item.spec.width===width).map(e=>e.item.spec.overlayId || (e.item.spec.motion ? `motion-${e.item.spec.motion.index}` : 'base')))];
      for (const state of states) {
        let x=64, rowH=0;
        themes.forEach((theme,col)=>{
          const matches=entries.filter(e=>e.item.spec.width===width && (e.item.spec.theme||'Default')===theme && (e.item.spec.overlayId || (e.item.spec.motion ? `motion-${e.item.spec.motion.index}` : 'base'))===state);
          for(const e of matches){
            const label = e.item.spec.overlayId || e.item.spec.motion ? clean(e.item.spec.name) : clean(spec.page);
            cells.push({index:e.index,x,y,name:`${number} / ${label} / ${width}px / ${theme}`});rowH=Math.max(rowH,e.item.height);
          }
          x+=columnWidths[col]+120;
        });
        y+=rowH+120;
      }
    }
    sections.push({name:`${number} / ${clean(spec.group || 'Pages')} / ${clean(spec.page)}`,x:0,y:0,width:columnWidths.reduce((a,b)=>a+b,0)+Math.max(0,themes.length-1)*120+128,height:y-120+64,cells});
  });
  let y=0;
  for(let i=0;i<sections.length;){
    const group=pages[i][0].item.spec.group;const shelf:BoardSection[]=[];
    for(let n=0;n<2 && i<sections.length && pages[i][0].item.spec.group===group;n++,i++)shelf.push(sections[i]);
    let x=0;for(const section of shelf){section.x=x;section.y=y;x+=section.width+240;}
    y+=Math.max(...shelf.map(s=>s.height))+240;
  }
  return sections;
}
