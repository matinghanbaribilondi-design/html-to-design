"""Tab groups become components with a variant per tab; no per-tab page frames."""
import sys
from playwright.sync_api import sync_playwright
path = sys.argv[1] if len(sys.argv) > 1 else '/mnt/user-data/uploads/ayoub_phases.html'
html = open(path, encoding='utf-8').read()
with sync_playwright() as p:
    b = p.chromium.launch(); pg = b.new_page(viewport={'width': 460, 'height': 900})
    errs = []; pg.on('pageerror', lambda e: errs.append(str(e)))
    pg.add_init_script("window.__sent=[];window.addEventListener('message',e=>{const m=e.data&&e.data.pluginMessage;if(m&&m.type==='START_IMPORT')window.__sent.push(m)});")
    pg.goto('file:///home/claude/html-to-figma/dist/ui.html')
    pg.evaluate("window.postMessage({pluginMessage:{type:'AVAILABLE_FONTS',fonts:{Inter:['Regular','Bold'],Arial:['Regular']}}},'*')")
    pg.click('[data-source=html]'); pg.fill('#htmlInput', html)
    pg.click('#importButton'); pg.wait_for_selector('#stage-options:not(.hidden)', timeout=60000)
    print('found:', pg.inner_text('#sourceSummary'), '| pages:', pg.locator('#pageList label').count(), '| modes:', pg.locator('#themeList label').count())
    pg.click('#typeSelect [data-type=components]'); pg.select_option('#prototype', 'components')
    pg.click('#importButton'); pg.wait_for_selector('#stage-review:not(.hidden)', timeout=120000)
    print(pg.inner_text('#reviewBody')[:1500])
    pg.click('#importButton'); pg.wait_for_function("window.__sent.length>=1", timeout=20000)
    pl = pg.evaluate("window.__sent[0].payload")
    print('frames', [f['name'] for f in pl['frames']])
    for d in pl['components']: print(' -', d['name'], '|', d.get('category'), '|', d['variantProps'], len(d['variants']), '|', (d.get('description') or '')[:110])
    assert not errs, errs
    b.close()
