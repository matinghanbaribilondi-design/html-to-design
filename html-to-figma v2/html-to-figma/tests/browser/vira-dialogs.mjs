import {chromium} from 'playwright';
import {build} from 'esbuild';
import {readFile} from 'node:fs/promises';
import assert from 'node:assert/strict';
const browser=await chromium.launch({channel:'chrome',headless:true});
const page=await browser.newPage();
const bundle=await build({entryPoints:['tests/browser/entry.ts'],bundle:true,write:false,format:'iife'});
await page.addScriptTag({content:bundle.outputFiles[0].text});
const html=await readFile(process.argv[2],'utf8');
const result=await page.evaluate(async html=>{
 const rendered=await h2f.prerender(html,1440,false,90000,true);
 const session=await h2f.Session.open(rendered.html,1440);
 const detection=session.detect();const dialogs=[];
 for(const overlay of detection.overlays){
  session.setContext({pageId:overlay.ownerPageId,overlayId:overlay.id,width:1440});
  const ir=session.extract({width:1440,naming:'semantic',maxNodes:6000}).root;
  const texts=[];const walk=node=>{if(node.text)texts.push(node.text.content);node.children.forEach(walk)};
  walk(ir);
  const el=[...session.doc.querySelectorAll('[data-h2f-popup-id]')].find(el=>getComputedStyle(el).display!=='none');
  dialogs.push({title:overlay.title,text:el?.textContent||'',irText:texts.join(' '),bounds:el?{width:el.getBoundingClientRect().width,height:el.getBoundingClientRect().height}:null});
 }
 session.close();return dialogs;
},html);
assert.equal(result.length,8);
for(const dialog of result){assert.ok(dialog.text.includes(dialog.title),JSON.stringify(dialog));assert.ok(dialog.text.trim().length>40);assert.ok(dialog.irText.includes(dialog.title),`Missing native layer content: ${dialog.title}`);assert.ok(dialog.bounds?.width>100&&dialog.bounds.height>100);}
console.log('All 8 Vira dialogs contain their actual title/body and become visible at measurement time:',result.map(x=>({title:x.title,characters:x.text.trim().length})));
await browser.close();
