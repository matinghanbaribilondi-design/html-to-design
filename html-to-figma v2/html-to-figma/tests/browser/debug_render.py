"""Renders the intermediate representation the way Figma's Auto Layout would place it, next to a screenshot of the original page.
Usage: python3 tests/browser/debug_render.py file.html width out_prefix [page_index]"""
import json, subprocess, sys
from playwright.sync_api import sync_playwright
subprocess.check_call(['npx', 'esbuild', 'tests/browser/entry.ts', '--bundle', '--format=iife', '--outfile=/tmp/h2f-entry.js', '--log-level=error'])
path, width, prefix = sys.argv[1], int(sys.argv[2]), sys.argv[3]
html = open(path, encoding='utf-8').read()
cfg = dict(source='html', importType='design', sizing='fixed', sizes=[], pages=[], overlays=[], prototype='off', styleMode='off', revealHidden=True, layoutStrategy='auto', autoLayoutBehavior='smart',
           convertFlexGrid=True, preserveSizing=True, absoluteOverlays=True, naming='semantic', includeAssets=True, extractTokens=False, variableMode='html', themes=[],
           createColorVariables=False, createSpacingVariables=False, collectionName='X', variableNaming='semantic', askFont=False, fallbackFont='Inter', proxyTemplate='')
JS = '''async ([html, w, cfg]) => {
  const s = await h2f.Session.open(html, w); s.detect(); s.setViewport(w); s.showPage('base');
  const ex = s.extract({width: w, naming: 'semantic', maxNodes: 4000});
  h2f.analyze([ex.root], cfg, {});
  const rgba = c => c ? `rgba(${Math.round(c.r*255)},${Math.round(c.g*255)},${Math.round(c.b*255)},${c.a})` : 'transparent';
  const host = document.createElement('div'); host.style.cssText = `position:relative;width:${w}px;height:${ex.root.rect.h}px;overflow:hidden;background:#888`; document.body.innerHTML=''; document.body.appendChild(host);
  let maxDev = 0, worst = null;
  const place = (n, parentEl, x, y) => {
    const d = document.createElement('div'); d.style.cssText = `position:absolute;left:${x}px;top:${y}px;width:${n.rect.w}px;height:${n.rect.h}px;box-sizing:border-box;`;
    const b = n.box;
    if (n.kind === 'frame') {
      d.style.background = rgba(b.bg); if (b.border.some(v=>v>0) && b.borderColor) d.style.border = `${b.border[0]}px solid ${rgba(b.borderColor)}`;
      d.style.borderRadius = b.radius.map(r=>r+'px').join(' '); if (b.clip) d.style.overflow = 'hidden'; if (b.opacity < 1) d.style.opacity = b.opacity;
    } else if (n.kind === 'text') {
      const t = n.text.style; d.textContent = n.text.content; d.style.cssText += `font:${t.italic?'italic ':''}${t.weight} ${t.size}px/${t.lineHeight||Math.round(t.size*1.25)}px ${t.stack.join(',')};color:${rgba(t.color)};text-align:${t.align.toLowerCase()};white-space:${n.text.multiline?'normal':'nowrap'};overflow:visible;direction:rtl`;
    } else if (n.kind === 'image') { d.style.background = '#bbb'; d.style.borderRadius = b.radius.map(r=>r+'px').join(' '); }
    else if (n.kind === 'svg') { d.innerHTML = n.svg || ''; const sv = d.firstElementChild; if (sv) { sv.setAttribute('width', n.rect.w); sv.setAttribute('height', n.rect.h); sv.style.display='block'; } }
    parentEl.appendChild(d);
    const L = n.layout; const kids = n.children;
    if (n.kind !== 'frame') return;
    if (L && L.mode === 'AUTO') {
      const H = L.dir === 'HORIZONTAL'; const [pt, pr, pb, pl] = L.pad; const P = H ? n.rect.w : n.rect.h, C = H ? n.rect.h : n.rect.w;
      const pMS = H ? pl : pt, pME = H ? pr : pb, pCS = H ? pt : pl, pCE = H ? pb : pr;
      const flow = kids.filter(k => !k.absolute); const sizes = flow.map(k => H ? k.rect.w : k.rect.h); const total = sizes.reduce((a,c)=>a+c,0);
      let gap = L.gap, start; const cnt = flow.length;
      if (L.main === 'SPACE_BETWEEN' && cnt > 1) { gap = (P - pMS - pME - total) / (cnt - 1); start = pMS; }
      else { const used = total + gap * (cnt - 1); start = L.main === 'MIN' ? pMS : L.main === 'MAX' ? P - pME - used : pMS + (P - pMS - pME - used) / 2; }
      let pos = start; const at = new Map();
      flow.forEach((k, i) => {
        const cz = H ? k.rect.h : k.rect.w; const ce = L.cross === 'MIN' ? pCS : L.cross === 'MAX' ? C - pCE - cz : pCS + (C - pCS - pCE - cz) / 2;
        const cx = H ? pos : ce, cy = H ? ce : pos;
        const dev = Math.hypot(cx - k.rect.x, cy - k.rect.y); if (dev > maxDev) { maxDev = dev; worst = k.name || k.tag; }
        at.set(k, [cx, cy]); pos += sizes[i] + gap;
      });
      kids.forEach(k => { const q = at.get(k) || [k.rect.x, k.rect.y]; place(k, d, q[0], q[1]); });   // children order = paint order
    } else kids.forEach(k => place(k, d, k.rect.x, k.rect.y));
  };
  place(ex.root, host, 0, 0);
  s.close();
  const pts = document.elementsFromPoint(120, 52).slice(0,6).map(e => (e.textContent||'').slice(0,20)+'|'+e.style.width+'x'+e.style.height+'|'+e.style.left+','+e.style.top);
  return {h: ex.root.rect.h, maxDev, worst, pts, warnings: ex.warnings.slice(0,2)};
}'''
with sync_playwright() as p:
    b = p.chromium.launch()
    pg = b.new_page(viewport={'width': width, 'height': 900}); pg.goto('file://' + path if not path.startswith('file') else path); pg.wait_for_timeout(1500)
    pg.screenshot(path=prefix + '_orig.png', full_page=True)
    pg2 = b.new_page(viewport={'width': width, 'height': 900}); pg2.goto('about:blank'); pg2.add_script_tag(path='/tmp/h2f-entry.js')
    r = pg2.evaluate(JS, [html, width, cfg]); print(json.dumps(r, ensure_ascii=False)[:1200])
    pg2.screenshot(path=prefix + '_ir.png', full_page=True); b.close()
