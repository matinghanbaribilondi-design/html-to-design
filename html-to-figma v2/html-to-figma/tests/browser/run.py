"""Integration test: real Session (pages, themes, viewports) + layout/components in headless Chromium."""
import json, subprocess, sys
from playwright.sync_api import sync_playwright

subprocess.check_call(['npx', 'esbuild', 'tests/browser/entry.ts', '--bundle', '--format=iife', '--outfile=/tmp/h2f-entry.js', '--log-level=error'])
cfg = dict(source='html', importType='components', sizing='fixed', sizes=[], pages=[], overlays=[], prototype='off', styleMode='off', revealHidden=True, layoutStrategy='auto', autoLayoutBehavior='smart',
           convertFlexGrid=True, preserveSizing=True, absoluteOverlays=True, naming='semantic', includeAssets=True, extractTokens=True,
           variableMode='html', themes=[], createColorVariables=True, createSpacingVariables=True,
           collectionName='X', variableNaming='semantic', askFont=True, fallbackFont='Inter', proxyTemplate='')

JS = '''async ([html, cfg, widths]) => {
  const s = await h2f.Session.open(html, widths[0]);
  const det = s.detect();
  const pairs = new Map(); const roots = []; const info = [];
  for (const w of widths) for (const p of det.pages) {
    s.showPage(p.id);
    const o = {width: w, naming: 'semantic', maxNodes: 4000};
    const ex = s.extract(o);
    if (det.themes.length > 1) { s.applyTheme(det.themes[1].name); const alt = s.extract(o); s.applyTheme(null); h2f.pairThemes(ex.root, alt.root, pairs); }
    roots.push(ex.root);
    let texts = 0; h2f.walk(ex.root, n => { if (n.kind === 'text') texts++; });
    info.push({page: p.title, width: w, h: ex.root.rect.h, nodes: ex.nodeCount, texts});
  }
  const a = h2f.analyze(roots, cfg, {}, det.themes.length > 1 ? {[det.themes[1].name]: h2f.resolvePairs(pairs)} : undefined);
  s.close();
  return {pages: det.pages, theme: det.themes.length > 1 ? {primary: det.themes[0].name, alt: det.themes[1].name} : null, themes: det.themes.map(t => t.name), info, comps: a.components, auto: a.layout.auto, none: a.layout.none,
          colors: a.tokens.colors.slice(0, 8).map(c => [c.name, c.alts ? 'alt' : '-']), altCount: a.tokens.colors.filter(c => c.alts).length};
}'''
def run(path, widths):
    html = open(path, encoding='utf-8').read()
    with sync_playwright() as p:
        b = p.chromium.launch(); pg = b.new_page(); pg.goto('about:blank'); pg.add_script_tag(path='/tmp/h2f-entry.js')
        out = pg.evaluate(JS, [html, cfg, widths]); b.close(); return out

ui = run('/mnt/project/html-to-figma-ui_v2.html', [440, 1200])
print(json.dumps(ui, indent=1, ensure_ascii=False))
titles = [p['title'] for p in ui['pages']]
assert len(ui['pages']) == 3, titles                    # Import + Settings + Variables panels
assert ui['theme'] and ui['theme']['primary'] == 'Dark' and ui['theme']['alt'] == 'Light', ui['theme']
assert ui['altCount'] >= 3, ui['altCount']              # colors differ between dark and light
assert all(i['texts'] > 5 for i in ui['info']), ui['info']
sm = run('tests/browser/sample.html', [1280])
assert sm['theme'] is None and len(sm['pages']) == 1
assert sm['comps']['masters'] >= 1, sm['comps']
print('OK', titles, ui['comps'], sm['comps'])

# ---- dashboard: pages via anchors, a modal, links, dark theme through media query ----
DJS = '''async (html) => {
  const s = await h2f.Session.open(html, 1200);
  const det = s.detect();
  const out = {pages: det.pages.map(p => p.title), overlays: det.overlays, theme: det.themes.length > 1 ? {primary: det.themes[0].name, alt: det.themes[1].name} : null, links: [], overlayTexts: []};
  for (const p of det.pages) { s.showPage(p.id); const ex = s.extract({width: 1200, naming: 'semantic', maxNodes: 4000}); h2f.walk(ex.root, n => { if (n.link) out.links.push(n.link.kind + ':' + n.link.target); }); }
  s.showPage('base'); s.showOverlay(det.overlays[0].id);
  const ex = s.extract({width: 1200, naming: 'semantic', maxNodes: 4000});
  h2f.walk(ex.root, n => { if (n.kind === 'text') out.overlayTexts.push(n.text.content); if (n.link) out.links.push(n.link.kind + ':' + (n.link.target||'')); });
  let pseudo = 0, grad = 0; h2f.walk(ex.root, n => { if (n.tag === '::after' || n.tag === '::before') pseudo++; if (n.box.layers && n.box.layers.some(l => l.kind === 'linear')) grad++; });
  out.pseudo = pseudo; out.grad = grad;
  s.close(); return out; }'''
with sync_playwright() as p:
    b = p.chromium.launch(); pg = b.new_page(); pg.goto('about:blank'); pg.add_script_tag(path='/tmp/h2f-entry.js')
    d = pg.evaluate(DJS, open('tests/browser/dashboard.html', encoding='utf-8').read()); b.close()
print(json.dumps(d, ensure_ascii=False))
assert d['pages'] == ['Home', 'Reports', 'Team'], d['pages']
assert len(d['overlays']) == 1 and d['overlays'][0]['title'] == 'Delete data?', d['overlays']
assert 'Delete data?' in d['overlayTexts'] and d['theme'] and d['theme']['alt'] == 'Dark'
assert 'page:p1' in d['links'] and any(l.startswith('overlay:') for l in d['links']) and 'close:' in d['links'], d['links']
assert d['pseudo'] >= 3 and d['grad'] >= 3, (d['pseudo'], d['grad'])      # card scrims (::after + linear-gradient)
print('DASHBOARD OK')
