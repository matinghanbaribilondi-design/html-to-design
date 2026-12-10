import { chromium } from 'playwright';
import { pathToFileURL } from 'node:url';
import path from 'node:path';
import assert from 'node:assert/strict';
const dialogs=Array.from({length:8},(_,i)=>`<div id="modal-${i}" class="modal" hidden><div role="dialog" aria-label="گفتگوی شماره ${i+1}"><h2>گفتگوی شماره ${i+1}</h2><p>Actual dialog body ${i+1}</p><button data-action="close">Close</button></div></div>`).join('');
const html=`<!doctype html><html><head><title>Scope regression</title><style>body{margin:0;background:#edf0f5;font:16px Arial}.screen{min-height:2600px;background:#edf0f5}.modal{position:fixed;inset:0;background:#0008;display:flex;align-items:center;justify-content:center}.modal[hidden]{display:none}.modal [role=dialog]{width:340px;height:220px;background:white;border-radius:18px;padding:20px;box-sizing:border-box}h1{margin:0;padding:30px}</style></head><body>${Array.from({length:22},(_,i)=>`<div class="screen" id="page-${i}" data-h2f-screen="${i}" aria-label="${i===21?'Documentation 21':'Vira — صفحه شماره '+(i+1)}" ${i?'style="display:none"':''}><h1>Page section visible ${i}</h1><p>Original background page content stays closed.</p><button>Open</button>${i===0?dialogs:''}</div>`).join('')}</body></html>`;
const browser=await chromium.launch({channel:'chrome',headless:true});
try{
 const page=await browser.newPage({viewport:{width:500,height:700}});const errors=[];page.on('pageerror',e=>errors.push(e.message));
 await page.goto(pathToFileURL(path.resolve('dist/ui.html')).href);
 await page.evaluate(()=>{window.__payloads=[];window.addEventListener('message',e=>{if(e.data?.pluginMessage?.type==='START_IMPORT')window.__payloads.push(e.data.pluginMessage.payload)});window.postMessage({pluginMessage:{type:'AVAILABLE_FONTS',fonts:{Arial:['Regular','Bold'],Inter:['Regular','Bold']}}},'*')});
 await page.click('[data-source=html]');await page.fill('#htmlInput',html);await page.uncheck('#runScripts');await page.click('#importButton');await page.waitForSelector('#stage-options:not(.hidden)');
 assert.equal(await page.locator('#pageCount').innerText(),'22');assert.equal(await page.locator('#overlayCount').innerText(),'8');
 await page.click('#choosePages');await page.waitForSelector('#selectionDialog[open]');
 assert.equal(await page.locator('#selectionSearch').evaluate(e=>e===document.activeElement),true);
 const layout=await page.evaluate(()=>{const scroll=document.querySelector('.selection-scroll'),first=document.querySelector('#pageList .choice-row'),r=first.getBoundingClientRect(),s=scroll.getBoundingClientRect();return{scrolls:scroll.scrollHeight>scroll.clientHeight,firstVisible:r.top>=s.top&&r.bottom<=s.bottom,listOverflow:getComputedStyle(document.querySelector('#pageList')).overflowY,font:parseFloat(getComputedStyle(document.querySelector('.choice-title')).fontSize)}});
 assert.equal(layout.scrolls,true);assert.equal(layout.firstVisible,true);assert.equal(layout.listOverflow,'visible');assert.ok(layout.font>=13);
 await page.fill('#selectionSearch','Documentation 21');assert.equal(await page.locator('#pageList .choice-row:visible').count(),1);await page.click('#selectionClearVisible');await page.click('#selectionCancel');
 assert.match(await page.locator('#pagesSelectionSummary').innerText(),/22 of 22/);
 await page.click('#choosePages');await page.fill('#selectionSearch','Documentation 21');assert.equal(await page.locator('#pageList .choice-row:visible input').isChecked(),true);await page.click('#selectionClearVisible');await page.click('#selectionApply');
 assert.match(await page.locator('#pagesSelectionSummary').innerText(),/21 of 22/);
 await page.click('#chooseDialogs');await page.fill('#selectionSearch','nothing matches');assert.equal(await page.locator('#selectionEmpty').isVisible(),true);await page.click('#selectionResetSearch');
 await page.locator('#overlayList .choice-preview').first().click();await page.frameLocator('#selectionPreviewFrame').locator('#modal-0').waitFor({state:'visible',timeout:2000});
 assert.equal(await page.locator('#selectionPreviewFrame').getAttribute('sandbox'),'allow-same-origin');
 for(const width of [380,500])for(const light of [false,true]){
  await page.setViewportSize({width,height:700});await page.evaluate(light=>document.body.classList.toggle('light',light),light);
  const fit=await page.evaluate(()=>{const d=document.querySelector('#selectionDialog').getBoundingClientRect(),f=document.querySelector('.selection-dialog-footer').getBoundingClientRect();return{dialogVisible:d.top>=0&&d.bottom<=innerHeight&&d.left>=0&&d.right<=innerWidth,footerVisible:f.bottom<=innerHeight,overflow:document.querySelector('#selectionDialog').scrollWidth>document.querySelector('#selectionDialog').clientWidth}});
  assert.equal(fit.dialogVisible,true);assert.equal(fit.footerVisible,true);assert.equal(fit.overflow,false);
 }
 await page.press('#selectionSearch','Escape');assert.equal(await page.locator('#selectionDialog').getAttribute('open'),null);
 await page.setViewportSize({width:500,height:700});await page.click('#pagesNone');await page.click('#dialogsNone');await page.click('#chooseDialogs');await page.locator('#overlayList input').first().check();await page.click('#selectionApply');
 await page.click('#importButton');await page.waitForSelector('#stage-review:not(.hidden)');await page.click('#importButton');await page.waitForFunction(()=>window.__payloads.length===1);
 const first=await page.evaluate(()=>window.__payloads[0]);assert.equal(first.frames.length,1);assert.equal(first.frames[0].ir.rect.h,900);assert.equal(first.frames[0].ir.box.clip,true);
 // Test panel-only independently; this test stops at the import payload boundary.
 await page.reload();await page.evaluate(()=>{window.__payloads=[];window.addEventListener('message',e=>{if(e.data?.pluginMessage?.type==='START_IMPORT')window.__payloads.push(e.data.pluginMessage.payload)});window.postMessage({pluginMessage:{type:'AVAILABLE_FONTS',fonts:{Arial:['Regular','Bold'],Inter:['Regular','Bold']}}},'*')});
 await page.click('[data-source=html]');await page.fill('#htmlInput',html);await page.uncheck('#runScripts');await page.click('#importButton');await page.waitForSelector('#stage-options:not(.hidden)');await page.click('#pagesNone');await page.click('#dialogsNone');await page.click('#chooseDialogs');await page.locator('#overlayList input').first().check();await page.click('#selectionApply');await page.check('input[name=dialogOutput][value=panel]');
 await page.click('#importButton');await page.waitForSelector('#stage-review:not(.hidden)');await page.click('#importButton');await page.waitForFunction(()=>window.__payloads.length===1);
 const panel=await page.evaluate(()=>{const f=window.__payloads[0].frames[0];let text='';function visit(n){if(n.text)text+=n.text.content;n.children.forEach(visit)}visit(f.ir);return{w:f.ir.rect.w,h:f.ir.rect.h,text}});
 assert.equal(panel.w,340);assert.equal(panel.h,220);assert.match(panel.text,/Actual dialog body/);assert.doesNotMatch(panel.text,/Page section visible/);assert.deepEqual(errors,[]);
 console.log('Scope dialog: search, draft cancel/apply, focus/Escape, source preview, single scrolling surface, responsive themes, viewport and panel-only output passed');
}finally{await browser.close();}
