import type { IRNode } from '../shared/types';
import type { ExtractResult } from '../parser/extract';
import { walk } from '../utils/ir';
/** Modal states use the browser viewport, not the full scroll height of the page behind them. */
export function presentOverlay(ex: ExtractResult, panel: Element | null, presentation: 'viewport'|'panel', width: number, height: number): void {
  if(presentation==='panel' && panel){
    const id=[...ex.elOf.entries()].find(([,element])=>element===panel)?.[0];
    let found: IRNode | null=null;
    if(id)walk(ex.root,node=>{if(node.id===id)found=node;});
    if(found){const root=found as IRNode;root.rect={...root.rect,x:0,y:0};root.absolute=false;ex.root=root;let count=0;walk(root,()=>count++);ex.nodeCount=count;const assets=new Set<string>();walk(root,n=>{if(n.src)assets.add(n.src);if(n.box.bgImage)assets.add(n.box.bgImage.src);if(n.box.mask)assets.add(n.box.mask.src);for(const layer of n.box.layers||[])if(layer.kind==='image')assets.add(layer.src);});ex.assetRefs=[...assets];return;}
  }
  if(presentation==='panel')ex.warnings.push('A separate dialog panel could not be isolated; the viewport state was retained.');
  ex.root.rect.w=width;ex.root.rect.h=height;ex.root.box.clip=true;
}
