export interface ScopeItem { id: string; title: string; detail: string; kind: 'pages' | 'dialogs' }
interface ScopeOptions {
  items: (kind: ScopeItem['kind']) => ScopeItem[];
  selected: (kind: ScopeItem['kind']) => Set<string>;
  changed: () => void;
  preview: (item: ScopeItem) => { html: string; width: number; height: number } | null;
}
const get = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const normalize = (s: string) => s.toLocaleLowerCase().replace(/ي/g,'ی').replace(/ك/g,'ک').replace(/[\u200c\u200f\u200e]/g,' ').trim();
/** Draft selection is committed only by Apply. Native dialog provides focus isolation and Escape. */
export class SelectionPicker {
  private dialog = get<HTMLDialogElement>('selectionDialog');
  private kind: ScopeItem['kind'] = 'pages';
  private draft = { pages: new Set<string>(), dialogs: new Set<string>() };
  private opener: HTMLElement | null = null;
  private previewWidth = 1440;
  private previewHeight = 900;
  constructor(private options: ScopeOptions) {
    get('choosePages').onclick=()=>this.open('pages');
    get('chooseDialogs').onclick=()=>this.open('dialogs');
    get('selectionPagesTab').onclick=()=>this.switchKind('pages');
    get('selectionDialogsTab').onclick=()=>this.switchKind('dialogs');
    get('selectionSearch').oninput=()=>this.filter();
    get('selectionResetSearch').onclick=()=>{get<HTMLInputElement>('selectionSearch').value='';this.filter();get('selectionSearch').focus();};
    get('selectionAllVisible').onclick=()=>this.setResults(true);
    get('selectionClearVisible').onclick=()=>this.setResults(false);
    get('selectionClose').onclick=get('selectionCancel').onclick=()=>this.dialog.close();
    get('selectionApply').onclick=()=>{
      for(const kind of ['pages','dialogs'] as const){const target=this.options.selected(kind);target.clear();this.draft[kind].forEach(id=>target.add(id));}
      this.dialog.close();this.options.changed();
    };
    this.dialog.addEventListener('keydown',event=>{if(event.key==='Escape'){event.preventDefault();this.dialog.close();}});
    this.dialog.addEventListener('close',()=>{this.hidePreview();this.refresh();this.opener?.focus({preventScroll:true});});
    get('selectionPreviewClose').onclick=()=>this.hidePreview();
    for(const kind of ['pages','dialogs'] as const){
      get(kind==='pages'?'pagesAll':'dialogsAll').onclick=()=>this.selectAll(kind,true);
      get(kind==='pages'?'pagesNone':'dialogsNone').onclick=()=>this.selectAll(kind,false);
    }
    window.addEventListener('resize',()=>this.scalePreview());
  }
  refresh() {
    if(this.dialog.open)return;
    for(const kind of ['pages','dialogs'] as const){
      this.draft[kind]=new Set(this.options.selected(kind));
      const items=this.options.items(kind), selected=items.filter(i=>this.draft[kind].has(i.id));
      const summary=get(kind==='pages'?'pagesSelectionSummary':'dialogsSelectionSummary');summary.replaceChildren();
      const strong=document.createElement('strong');strong.textContent=`${selected.length} of ${items.length} selected`;summary.append(strong);
      if(selected.length){summary.append(document.createTextNode(' · '));const names=document.createElement('bdi');names.dir='auto';names.textContent=selected.slice(0,2).map(i=>i.title).join('، ');summary.append(names);if(selected.length>2)summary.append(document.createTextNode(` +${selected.length-2} more`));}
      else summary.append(document.createTextNode(kind==='pages'?' · Choose pages to include':' · No extra open states'));
      get(kind==='pages'?'pageCount':'overlayCount').textContent=String(items.length);
      get(kind==='pages'?'pickerPageCount':'pickerDialogCount').textContent=String(items.length);
      get<HTMLButtonElement>(kind==='pages'?'selectionPagesTab':'selectionDialogsTab').disabled=!items.length;
      this.renderRows(kind);
    }
  }
  private selectAll(kind: ScopeItem['kind'], checked: boolean){
    const target=this.options.selected(kind);target.clear();if(checked)this.options.items(kind).forEach(i=>target.add(i.id));
    this.refresh();this.options.changed();
  }
  open(kind: ScopeItem['kind']){
    this.opener=document.activeElement instanceof HTMLElement?document.activeElement:null;
    this.refresh();this.kind=kind;get<HTMLInputElement>('selectionSearch').value='';this.switchKind(kind);
    this.dialog.showModal();get('selectionSearch').focus();
  }
  private switchKind(kind: ScopeItem['kind']){
    this.kind=kind;get('selectionTitle').textContent=kind==='pages'?'Choose pages':'Choose dialog states';
    get('selectionDescription').textContent=kind==='pages'?'Original pages, with their hidden UI preserved.':'Opened dialogs are extra states. Your base pages stay closed.';
    get('pageList').hidden=kind!=='pages';get('overlayList').hidden=kind!=='dialogs';
    get('selectionPagesTab').setAttribute('aria-pressed',String(kind==='pages'));get('selectionDialogsTab').setAttribute('aria-pressed',String(kind==='dialogs'));
    this.hidePreview();this.filter();this.dialog.querySelector('.selection-scroll')!.scrollTop=0;
  }
  private renderRows(kind: ScopeItem['kind']){
    const list=get(kind==='pages'?'pageList':'overlayList');list.replaceChildren();
    for(const item of this.options.items(kind)){
      const row=document.createElement('div');row.className='choice-row';row.dataset.id=item.id;row.dataset.search=normalize(item.title+' '+item.detail);
      const label=document.createElement('label'), cb=document.createElement('input');cb.type='checkbox';cb.dataset.id=item.id;cb.checked=this.draft[kind].has(item.id);
      cb.onchange=()=>{if(cb.checked)this.draft[kind].add(item.id);else this.draft[kind].delete(item.id);this.updateDraft();};
      const copy=document.createElement('span');copy.className='choice-copy';
      const title=document.createElement('bdi');title.className='choice-title';title.dir='auto';title.textContent=item.title;
      const meta=document.createElement('span');meta.className='choice-meta';const tag=document.createElement('span');tag.className='kind-tag'+(kind==='dialogs'?' dialog-kind':'');tag.textContent=kind==='pages'?'Page':'Open dialog';
      const detail=document.createElement('bdi');detail.dir='auto';detail.textContent=item.detail;meta.append(tag,detail);copy.append(title,meta);label.append(cb,copy);
      const preview=document.createElement('button');preview.type='button';preview.className='choice-preview';preview.innerHTML='<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6"><path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12Z"/><circle cx="12" cy="12" r="3"/></svg>';preview.title='Preview source';preview.setAttribute('aria-label',`Preview ${item.title}`);preview.onclick=()=>this.showPreview(item);
      row.append(label,preview);list.append(row);
    }
  }
  private filter(){
    const query=normalize(get<HTMLInputElement>('selectionSearch').value);let shown=0;
    const list=get(this.kind==='pages'?'pageList':'overlayList');
    for(const row of Array.from(list.children) as HTMLElement[]){row.hidden=!!query&&!row.dataset.search!.includes(query);if(!row.hidden)shown++;}
    get('selectionEmpty').hidden=shown!==0;get('selectionMatchCount').textContent=`${shown} ${this.kind==='pages'?'pages':'dialogs'}`;
    get<HTMLButtonElement>('selectionAllVisible').disabled=!shown;get<HTMLButtonElement>('selectionClearVisible').disabled=!shown;
    this.updateDraft();
  }
  private setResults(checked: boolean){
    const list=get(this.kind==='pages'?'pageList':'overlayList');
    for(const row of Array.from(list.children) as HTMLElement[]){if(row.hidden)continue;const cb=row.querySelector('input')!;cb.checked=checked;if(checked)this.draft[this.kind].add(cb.dataset.id!);else this.draft[this.kind].delete(cb.dataset.id!);}
    this.updateDraft();
  }
  private updateDraft(){
    get('selectionDraftCount').textContent=`${this.draft.pages.size} pages · ${this.draft.dialogs.size} dialogs`;
    get('selectionPagesTab').setAttribute('aria-label',`Pages, ${this.draft.pages.size} selected`);get('selectionDialogsTab').setAttribute('aria-label',`Dialogs, ${this.draft.dialogs.size} selected`);
  }
  private showPreview(item: ScopeItem){
    const preview=this.options.preview(item);if(!preview)return;
    this.previewWidth=preview.width;this.previewHeight=preview.height;get('selectionPreviewTitle').textContent=item.title;get('selectionPreview').hidden=false;
    const frame=get<HTMLIFrameElement>('selectionPreviewFrame');frame.style.width=`${preview.width}px`;frame.style.height=`${preview.height}px`;frame.srcdoc=preview.html;this.scalePreview();
  }
  private scalePreview(){const canvas=get('selectionPreviewCanvas'),frame=get('selectionPreviewFrame');const scale=Math.max(0,Math.min(canvas.clientWidth/this.previewWidth,canvas.clientHeight/this.previewHeight));frame.style.transform=`scale(${scale})`;frame.style.left=`${(canvas.clientWidth-this.previewWidth*scale)/2}px`;}
  private hidePreview(){get('selectionPreview').hidden=true;get<HTMLIFrameElement>('selectionPreviewFrame').srcdoc='';}
}
