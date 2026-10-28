"""Large saved page through the real UI (file input): analyze + payload stats."""
import sys, time
from playwright.sync_api import sync_playwright
path = sys.argv[1]
with sync_playwright() as p:
    b = p.chromium.launch(); pg = b.new_page(viewport={'width': 460, 'height': 900})
    errs = []; pg.on('pageerror', lambda e: errs.append(str(e)))
    pg.add_init_script("window.__sent=[];window.addEventListener('message',e=>{const m=e.data&&e.data.pluginMessage;if(m&&m.type==='START_IMPORT')window.__sent.push(m)});")
    pg.goto('file:///home/claude/html-to-figma/dist/ui.html')
    pg.evaluate("window.postMessage({pluginMessage:{type:'AVAILABLE_FONTS',fonts:{Inter:['Regular','Bold'],Arial:['Regular']}}},'*')")
    pg.click('[data-source=file]'); pg.set_input_files('#fileInput', path)
    t=time.time(); pg.click('#importButton'); pg.wait_for_selector('#stage-options:not(.hidden)', timeout=180000)
    print('load s', round(time.time()-t,1), '|', pg.inner_text('#sourceSummary'), '| modes:', pg.locator('#themeList label').all_inner_texts()[:4])
    t=time.time(); pg.click('#importButton'); pg.wait_for_selector('#stage-review:not(.hidden)', timeout=300000)
    print('analyze s', round(time.time()-t,1)); print(pg.inner_text('#reviewBody')[:700])
    pg.click('#importButton'); pg.wait_for_function("window.__sent.length>=1", timeout=60000)
    st = pg.evaluate("""()=>{const pl=window.__sent[0].payload;const a=Object.values(pl.assets);let kinds={};a.forEach(x=>kinds[x.kind]=(kinds[x.kind]||0)+1);
      let n=0,clamp=0,runs=0,svg=0,mask=0,img=0;const w=x=>{n++;if(x.text&&x.text.clamp)clamp++;if(x.text&&x.text.runs)runs++;if(x.kind==='svg')svg++;if(x.kind==='image')img++;if(x.box&&x.box.mask)mask++;x.children.forEach(w)};pl.frames.forEach(f=>w(f.ir));
      let magic={};a.filter(x=>x.kind==='raster').forEach(x=>{const m=x.bytes[0]===0x89?'png':x.bytes[0]===0xFF?'jpeg':x.bytes[0]===0x47?'gif':'OTHER';magic[m]=(magic[m]||0)+1});
      return {nodes:n,assets:kinds,magic,clamp,runs,svgNodes:svg,imgNodes:img,mask}}""")
    print(st); print('errors', errs); b.close()
