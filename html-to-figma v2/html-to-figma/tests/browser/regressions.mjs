import { chromium } from 'playwright';
import path from 'node:path';
import { readFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import assert from 'node:assert/strict';
import { build } from 'esbuild';
const bundle = await build({ entryPoints: ['tests/browser/entry.ts'], bundle: true, write: false, format: 'iife' });
const browser = await chromium.launch({headless:true, ...(process.env.H2F_BROWSER_CHANNEL ? {channel:process.env.H2F_BROWSER_CHANNEL} : {})});
try {
 const page = await browser.newPage();
 await page.addScriptTag({content: bundle.outputFiles[0].text});
 const result = await page.evaluate(async () => {
   const s = await h2f.Session.open(`<style>@keyframes slide{from{transform:translateX(0px)}to{transform:translateX(100px)}}.moving{width:40px;height:40px;background:red;animation:slide 2s linear infinite}</style><div class="moving"></div>`,600);
   const motion = s.captureMotion({width:600,naming:'semantic',maxNodes:100,revealHidden:false});
   const xs = motion?.frames.map(f=>f.root.children.find(n=>n.cls?.includes('moving'))?.rect.x);
   s.close();
   return {xs, duration:motion?.duration, loop:motion?.loop};
 });
 assert.equal(result.loop,true); assert.equal(result.duration,2); assert.equal(result.xs.length,3);
 assert.ok(result.xs[1]-result.xs[0]>45,JSON.stringify(result));
 assert.ok(result.xs[2]-result.xs[0]>95,JSON.stringify(result));
 console.log('CSS animation sampling passed:',result);
 const css = await page.evaluate(async () => {
   h2f.setTransport(async () => ({ok:true,status:200,finalUrl:'https://cdn.example.com/v2/main.css',text:'.hero{background:url(../image.png)}'}));
   return (await h2f.inlineLinkedStyles('<link rel="stylesheet" media="print" href="main.css">','https://example.com/page/')).html;
 });
 assert.ok(css.includes('media="print"')); assert.ok(css.includes('https://cdn.example.com/image.png'));
 console.log('Conditional CSS and redirected asset base passed');
 const contexts = await page.evaluate(async () => {
   const html='<style>body.public main{padding:30px;color:rgb(200,0,0)}body.workspace main{padding:5px;color:rgb(0,0,200)}</style><div id="app"></div><script>function render(view){document.body.className=view;document.title=view;document.querySelector("#app").innerHTML="<main><h1>"+view+"</h1><p>Page content long enough to detect.</p><button data-nav=workspace>Workspace</button></main>"}document.addEventListener("click",e=>{if(e.target.dataset.nav)render(e.target.dataset.nav)});render("public")</script>';
   const pr=await h2f.prerender(html,600,false,10000,true);const session=await h2f.Session.open(pr.html,600);const d=session.detect();
   const actual=d.pages.map(p=>{session.showPage(p.id);return {title:p.title,body:session.doc.body.className,color:session.win.getComputedStyle(session.doc.querySelector('main')).color}});
   session.showPage('base');const base=session.doc.body.className;session.close();return {actual,base};
 });
 assert.equal(contexts.actual.length,2);assert.equal(contexts.actual[0].body,'public');assert.equal(contexts.actual[1].body,'workspace');assert.equal(contexts.base,'public');
 console.log('Per-screen body context restoration passed:',contexts);
 const dialogs = await page.evaluate(async () => {
   const html='<div id="app"><h1>Example application page</h1><p>Content must remain unchanged after probes.</p><button data-action="open-dialog">Open dialog</button></div><div id="overlay" hidden></div><script>document.addEventListener("click",e=>{if(e.target.dataset.action==="open-dialog"){document.querySelector("#overlay").hidden=false;document.querySelector("#overlay").innerHTML="<div role=dialog><h2>Actual dynamic content</h2><p>Loaded only after click</p><button data-action=confirm-delete>Delete</button><button data-action=close>Close</button></div>"}if(e.target.dataset.action==="close")document.querySelector("#overlay").hidden=true;if(e.target.dataset.action==="confirm-delete")throw Error("Must never submit")})</script>';
   const pr=await h2f.prerender(html,600,false,10000,true);const s=await h2f.Session.open(pr.html,600);const d=s.detect();
   s.showOverlay(d.overlays[0]?.id || null);const ex=s.extract({width:600,naming:'semantic',maxNodes:1000});let text='';h2f.walk(ex.root,n=>{if(n.text)text+=n.text.content});s.close();return {count:d.overlays.length,text};
 });
 assert.equal(dialogs.count,1);assert.match(dialogs.text,/Actual dynamic content/);assert.match(dialogs.text,/Content must remain unchanged/);
 const paints=await page.evaluate(async()=>{
  const s=await h2f.Session.open('<div style="width:300px;height:100px;background:radial-gradient(ellipse at 25% 45%,rgb(255,0,0),transparent 60%);box-shadow:inset 0 2px 4px rgba(0,0,0,.2);backdrop-filter:blur(12px)"></div><div style="width:40px;height:40px"><div style="width:40px;height:40px;background:blue"></div></div>',600);
  const ex=s.extract({width:600,naming:'semantic',maxNodes:100});const first=ex.root.children[0];const collapsed=ex.root.children[1];s.close();return {box:first.box,childCount:collapsed.children.length,w:collapsed.rect.w};
 });
 assert.equal(paints.box.layers[0].kind,'radial');assert.deepEqual(paints.box.layers[0].center,[.25,.45]);assert.equal(paints.box.shadows[0].inset,true);assert.equal(paints.box.backdropBlur,12);assert.equal(paints.childCount,0);assert.equal(paints.w,40);
 console.log('Dynamic dialog contents, opener safety, radial gradients, inset shadows, blur and wrapper pruning passed');
 const visibility = await page.evaluate(async()=>{
   const source='<style>body{margin:0}.layout{display:grid;grid-template-columns:200px 1fr;align-items:start}.sticky{position:sticky;top:0;height:100px;background:blue}.tall{height:900px;background:#eee}.scroll{height:90px;overflow:auto}.inside{height:350px;background:red}.sr{position:absolute;top:-50px}h1 br{display:none}</style><a class="sr">Skip target</a><h1>Keep this <br>on one line</h1><div style="display:none">Display secret</div><div style="visibility:hidden">Visibility secret</div><div style="opacity:0">Opacity secret</div><div class="layout"><aside class="sticky"></aside><div class="tall"></div></div><div class="scroll"><div class="inside"></div></div><footer>Visible footer</footer>';
   const session=await h2f.Session.open(source,900);
   const before=session.doc.querySelector('footer').getBoundingClientRect().top;
   const ex=session.extract({width:900,naming:'semantic',maxNodes:1000});
   const texts=[];let scroll;h2f.walk(ex.root,n=>{if(n.text)texts.push(n.text.content);if(n.cls?.includes('scroll'))scroll={h:n.rect.h,clip:n.box.clip,childH:n.children[0]?.rect.h}});
   const after=session.doc.querySelector('footer').getBoundingClientRect().top;
   session.close();return {texts,scroll,before,after,rootClip:ex.root.box.clip};
 });
 assert.equal(visibility.before,visibility.after);assert.equal(visibility.scroll.h,90);assert.equal(visibility.scroll.clip,true);assert.equal(visibility.scroll.childH,350);assert.equal(visibility.rootClip,true);
 assert.ok(visibility.texts.includes('Keep this on one line'));assert.ok(!visibility.texts.join(' ').includes('secret'));assert.ok(!visibility.texts.join(' ').includes('Skip target'));
 const entrance=await page.evaluate(async()=>{
   const source='<div id="entrance" style="opacity:0">Entrance content</div><div id="closed-state" style="opacity:0">Closed state</div><div id="scroll-entry" style="opacity:0">Scroll entrance</div><script>window.gsap={globalTimeline:{getChildren:()=>[{repeat:()=>0,progress:()=>{document.querySelector("#entrance").style.opacity=1}},{repeat:()=>0,paused:()=>true,progress:()=>{document.querySelector("#closed-state").style.opacity=1}},{repeat:()=>0,paused:()=>true,scrollTrigger:{},targets:()=>[document.querySelector("#scroll-entry")],progress:()=>{document.querySelector("#scroll-entry").style.opacity=1}}]}}</script>';
   const pr=await h2f.prerender(source,600,false,10000,false);const session=await h2f.Session.open(pr.html,600);const ex=session.extract({width:600,naming:'semantic',maxNodes:100});let text='';h2f.walk(ex.root,n=>{if(n.text)text+=n.text.content});session.close();return text;
 });
 assert.match(entrance,/Entrance content/);assert.match(entrance,/Scroll entrance/);assert.doesNotMatch(entrance,/Closed state/);
 const controls=await page.evaluate(async()=>{
   const html='<style>@keyframes entrance{from{opacity:0}to{opacity:1}}.paused{animation:entrance 2s both paused}.active{animation:entrance 2s both}</style><div class="paused">Paused state secret</div><div class="active">Active entrance</div><input id="check" type="checkbox"><select><option>A</option><option>B</option></select><input id="value"><script>document.querySelector("#check").checked=true;document.querySelector("select").value="B";document.querySelector("#value").value="Current input value";</script>';
   const pr=await h2f.prerender(html,600,false,10000,false);const session=await h2f.Session.open(pr.html,600);const ex=session.extract({width:600,naming:'semantic',maxNodes:100});const texts=[],controls=[];h2f.walk(ex.root,n=>{if(n.text)texts.push(n.text.content);if(n.tag==='input'||n.tag==='select')controls.push({box:n.box,children:n.children.map(c=>({name:c.name,svg:c.svg,text:c.text?.content}))})});session.close();return {texts,controls};
 });
 assert.ok(!controls.texts.includes('Paused state secret'));assert.ok(controls.texts.includes('Active entrance'));assert.ok(controls.texts.includes('B'));assert.ok(controls.texts.includes('Current input value'));
 assert.ok(controls.controls.some(c=>c.box.border[0]===1&&c.children.some(n=>n.name==='Checked')));assert.ok(controls.controls.some(c=>c.children.some(n=>n.name==='Select arrow')));
 console.log('Source visibility, hidden desktop br, clipped scrollport, sticky grid height and finite JS entrance preservation passed');
 const inlineGap=await page.evaluate(async()=>{
   const session=await h2f.Session.open('<p style="font:20px Arial">25<span style="margin-left:8px;font-size:12px">kg</span></p>',600);
   const ex=session.extract({width:600,naming:'semantic',maxNodes:100});const text=[];function visit(n,x=0){if(n.text)text.push({value:n.text.content,x:x+n.rect.x,w:n.rect.w});n.children.forEach(c=>visit(c,x+n.rect.x))}visit(ex.root);session.close();return text;
 });
 assert.equal(inlineGap.length,2);assert.ok(Math.abs(inlineGap[1].x-inlineGap[0].x-inlineGap[0].w-8)<.1);
 console.log('Inline unit spacing preserved instead of flattening separated text');
 const dashboard = await readFile('tests/browser/dashboard.html','utf8');
 const detection = await page.evaluate(async html => {
   const s = await h2f.Session.open(html,1200); const d=s.detect();
   const hidden = s.doc.querySelector('#reports'); if (hidden) hidden.setAttribute('hidden','');
   for (const p of d.pages) s.showPage(p.id);
   s.showPage('base');
   const restored = hidden ? hidden.hasAttribute('hidden') : true;
   s.close(); return {pages:d.pages.length, overlays:d.overlays.length,themes:d.themes.length,restored};
 },dashboard);
 assert.equal(detection.pages,3); assert.equal(detection.overlays,1); assert.equal(detection.themes,2); assert.equal(detection.restored,true);
 console.log('Pages, modal, themes and state restoration passed:',detection);
 await page.goto(pathToFileURL(path.resolve('dist/ui.html')).href);
 await page.evaluate(() => { window.__payloads=[]; window.addEventListener('message', e=>{if(e.data?.pluginMessage?.type==='START_IMPORT') {window.__payloads.push(e.data.pluginMessage.payload);window.__requestId=e.data.pluginMessage.requestId;}}); window.postMessage({pluginMessage:{type:'AVAILABLE_FONTS',fonts:{Inter:['Regular','Bold']}}},'*'); });
 await page.evaluate(() => { const dt=new DataTransfer();dt.items.add(new File(['bad'],'invalid.txt'));document.querySelector('#dropzone').dispatchEvent(new DragEvent('drop',{bubbles:true,cancelable:true,dataTransfer:dt})); });
 assert.equal(await page.locator('#fileInput').evaluate(e=>e.files.length),0);
 assert.match(await page.locator('.report.error').innerText(),/one HTML file/);
 await page.click('[data-source=html]'); await page.fill('#htmlInput','<script>document.querySelector("#app").innerHTML="<main>Rendered application</main>"</script><div id="app"></div>');
 await page.uncheck('#runScripts');await page.click('#importButton');await page.waitForFunction(()=>document.querySelector('.report.error')?.textContent.includes('JavaScript application'));
 assert.equal(await page.locator('#stage-options').isVisible(),false);
 await page.check('#runScripts');
 await page.click('[data-source=html]'); await page.fill('#htmlInput','<style>@keyframes move{to{transform:translateX(100px)}}.box{animation:move 2s linear infinite;width:100px;height:50px;background:red}</style><div class="box">Motion</div>');
 await page.click('#importButton'); await page.waitForSelector('#stage-options:not(.hidden)');
 await page.selectOption('#prototype','flat'); await page.check('#captureMotion');
 await page.click('#importButton'); await page.waitForSelector('#stage-review:not(.hidden)');
 await page.click('#importButton'); await page.waitForFunction(()=>window.__payloads.length>0);
 const specs=await page.evaluate(()=>window.__payloads[0].frames.map(f=>({name:f.name,motion:f.motion})));
 assert.equal(specs.filter(f=>f.motion).length,3); console.log('UI source -> review -> motion import payload passed');
 // The desktop bridge may relay terminal messages with source=null, rather than window.parent.
 await page.evaluate(() => window.dispatchEvent(new MessageEvent('message',{source:null,data:{pluginMessage:{type:'IMPORT_COMPLETE',requestId:window.__requestId,report:{cancelled:false,rootIds:['root-1'],counts:{frames:4,texts:4,images:0,svgs:0,autoLayouts:4,components:0,instances:0},variables:{created:0,reused:0,bound:0,failed:0,modes:[]},styles:{created:0,applied:0,reused:0},prototype:{page:'',links:0,found:0},durationMs:100,fonts:[],warnings:[]}}}})));
 await page.waitForSelector('#stage-done:not(.hidden)');assert.equal(await page.locator('#importButton').isEnabled(),true);
 assert.match(await page.locator('#footerStatus').innerText(),/Done/);
 console.log('Native bridge IMPORT_COMPLETE -> Done and enabled controls passed');

} finally { await browser.close(); }
