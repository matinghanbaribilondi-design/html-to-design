import { chromium } from 'playwright';
import { build } from 'esbuild';
import { readFile } from 'node:fs/promises';
import assert from 'node:assert/strict';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
const b=await chromium.launch({channel:'chrome',headless:true}); const p=await b.newPage({viewport:{width:500,height:860}});
const errors=[];p.on('pageerror',e=>errors.push(e.message));
const bundle=await build({entryPoints:['tests/browser/entry.ts'],bundle:true,write:false,format:'iife'});await p.addScriptTag({content:bundle.outputFiles[0].text});
if (!process.argv[2]) throw new Error('Usage: node tests/browser/vira.mjs <Vira-All-in-One.html>');
const html=await readFile(process.argv[2],'utf8');
const counts = await p.evaluate(async html=>{const s=await h2f.Session.open(html,1440);const ex=s.extract({width:1440,naming:'semantic',maxNodes:6000});s.close();const pr=await h2f.prerender(html,1440,false);const t=await h2f.Session.open(pr.html,1440);const r=t.extract({width:1440,naming:'semantic',maxNodes:6000});const out={before:ex.nodeCount,note:pr.note,after:r.nodeCount,app:t.doc.querySelector('#app')?.children.length,themes:t.detect().themes,pages:t.detect().pages};t.close();return out;},html);
console.log(counts, errors);assert.equal(counts.before,0); assert.ok(counts.after>200);
const routes = await p.evaluate(async html => {
 const pr = await h2f.prerender(html,1440,false,25000,true);
 const session=await h2f.Session.open(pr.html,1440);const d=session.detect();
 const measured=[];for(const page of d.pages){session.showPage(page.id);const ex=session.extract({width:1440,naming:'semantic',maxNodes:6000});measured.push({title:page.title,nodes:ex.nodeCount});}
 session.close();return {ok:pr.ok,note:pr.note,pages:measured,dialogs:d.overlays.map(o=>o.title)};
},html);
console.log('Runtime navigation:',routes);assert.equal(routes.ok,true);assert.ok(routes.pages.length>3);assert.ok(routes.pages.every(p=>p.nodes>10));assert.ok(routes.dialogs.length>=8,JSON.stringify(routes.dialogs));
await p.goto(pathToFileURL(path.resolve('dist/ui.html')).href);
await p.evaluate(()=>{window.__payloads=[];window.addEventListener('message',e=>{if(e.data?.pluginMessage?.type==='START_IMPORT')window.__payloads.push(e.data.pluginMessage.payload)});window.postMessage({pluginMessage:{type:'AVAILABLE_FONTS',fonts:{Inter:['Regular','Bold'],Estedad:['Regular','Bold']}}},'*')});
await p.uncheck('#capturePages');
// Exercise the actual drag/drop handler rather than writing the file input directly.
await p.evaluate(({html})=>{const dt=new DataTransfer();dt.items.add(new File([html],'Vira-All-in-One.html',{type:'text/html'}));document.querySelector('#dropzone').dispatchEvent(new DragEvent('drop',{bubbles:true,cancelable:true,dataTransfer:dt}));},{html});
assert.match(await p.locator('#fileList').innerText(),/Vira-All-in-One.html/);
await p.screenshot({path:'dist/plugin-source.png',fullPage:true});
await p.click('#importButton');await p.waitForSelector('#stage-options:not(.hidden)',{timeout:60000});
assert.equal(await p.locator('#themeList input:checked').count(),2);
await p.click('#importButton');await p.waitForSelector('#stage-review:not(.hidden)',{timeout:60000});
console.log('Review:',await p.locator('#reviewBody').innerText());
await p.screenshot({path:'dist/plugin-vira-review.png',fullPage:true});
await p.click('#importButton');await p.waitForFunction(()=>window.__payloads.length>0);
const summary=await p.evaluate(()=>window.__payloads[0].frames.map(f=>{let nodes=0,texts=0;function walk(n){nodes++;if(n.kind==='text')texts++;n.children.forEach(walk)}walk(f.ir);return {name:f.name,height:f.ir.rect.h,nodes,texts}}));
assert.equal(summary.length,2);assert.ok(summary.every(s=>s.nodes>200 && s.texts>30 && s.height>500));
assert.deepEqual(errors,[]);console.log('Vira drag/drop -> dynamic rendering -> two-theme import payload passed:',summary);
// Re-load the same file with runtime navigation enabled and analyze every discovered screen.
await p.reload();
await p.evaluate(()=>{window.__payloads=[];window.addEventListener('message',e=>{if(e.data?.pluginMessage?.type==='START_IMPORT')window.__payloads.push(e.data.pluginMessage.payload)});window.postMessage({pluginMessage:{type:'AVAILABLE_FONTS',fonts:{Inter:['Regular','Bold'],Estedad:['Regular','Bold']}}},'*')});
await p.setInputFiles('#fileInput',process.argv[2]);await p.check('#capturePages');
await p.click('#importButton');await p.waitForSelector('#stage-options:not(.hidden)',{timeout:60000});
const screens=await p.locator('#pageList input:checked').count();assert.ok(screens>=19);
await p.click('#importButton');await p.waitForSelector('#stage-review:not(.hidden)',{timeout:60000});
await p.click('#importButton');await p.waitForFunction(()=>window.__payloads.length===1);
const all=await p.evaluate(()=>window.__payloads[0].frames.map(f=>({theme:f.theme,height:f.ir.rect.h,children:f.ir.children.length,overlay:f.overlayId})));
assert.equal(all.filter(f=>!f.overlay).length,screens*2);assert.ok(all.filter(f=>f.overlay).length>=16);assert.ok(all.every(f=>f.height>200 && f.children>0));
assert.deepEqual(errors,[]);console.log(`Vira all-screen UI analysis passed: ${screens} screens, ${all.length} theme frames`);

await b.close();
