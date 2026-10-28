"""Smoke test of the plugin UI: source -> options -> analyze (review) -> generate payload -> generate again."""
from playwright.sync_api import sync_playwright
html = open('tests/browser/dashboard.html', encoding='utf-8').read()
with sync_playwright() as p:
    b = p.chromium.launch(); pg = b.new_page(viewport={'width': 460, 'height': 900})
    errs = []; pg.on('pageerror', lambda e: errs.append(str(e)))
    pg.add_init_script("window.__sent=[];window.addEventListener('message',e=>{const m=e.data&&e.data.pluginMessage;if(m&&m.type==='START_IMPORT')window.__sent.push(m)});")
    pg.goto('file:///home/claude/html-to-figma/dist/ui.html')
    pg.evaluate("window.postMessage({pluginMessage:{type:'AVAILABLE_FONTS',fonts:{Inter:['Regular','Bold'],Arial:['Regular']}}},'*')")
    pg.click('[data-source=html]'); pg.fill('#htmlInput', html)
    pg.click('#importButton'); pg.wait_for_selector('#stage-options:not(.hidden)', timeout=20000)
    print('summary:', pg.inner_text('#sourceSummary'))
    print('themes:', pg.locator('#themeList label').all_inner_texts())
    pg.fill('#customW', '600'); pg.click('#addSize'); pg.click('.chip:has-text("1440")') if False else None
    pg.click('#typeSelect [data-type=components]'); pg.select_option('#prototype', 'components')
    print('options button:', pg.inner_text('#importLabel'), '|', pg.inner_text('#summary'))
    pg.click('#importButton'); pg.wait_for_selector('#stage-review:not(.hidden)', timeout=60000)
    print('REVIEW:\n' + pg.inner_text('#reviewBody')[:900])
    pg.click('#importButton')
    pg.wait_for_function("window.__sent.length>=1", timeout=15000)
    pl = pg.evaluate("window.__sent[0].payload")
    print('frames', len(pl['frames']), sorted({f['theme'] for f in pl['frames']}), 'themes', pl['themes'], 'defs', [(d['name'], d['variantProps'], len(d['variants'])) for d in pl['components']])
    # pretend Figma answered, then generate again
    pg.evaluate("window.postMessage({pluginMessage:{type:'IMPORT_COMPLETE',requestId:window.__sent[0].requestId,report:{counts:{frames:1,texts:1,images:0,svgs:0,autoLayouts:1,components:1,instances:1},variables:{created:1,bound:1,reused:0,failed:0,modes:['Light','Dark']},textStyles:0,styles:{created:0,applied:0,reused:0},prototype:{frames:4,links:5,found:6,page:'Prototype'},fonts:[],warnings:[],cancelled:false,rootIds:['1'],durationMs:100}}},'*')")
    pg.wait_for_selector('#stage-done:not(.hidden)'); print('done label:', pg.inner_text('#importLabel'))
    pg.click('#importButton'); pg.wait_for_function("window.__sent.length>=2", timeout=5000)
    assert len(pl['frames']) == 16, len(pl['frames'])        # (3 pages + 1 modal) x 2 sizes x 2 modes
    assert pl['themes'] and any(d['variantProps'] for d in pl['components']) and not errs, errs
    assert any('State' in d['variantProps'] for d in pl['components']), 'no state variants'
    print('UI OK')
    b.close()
