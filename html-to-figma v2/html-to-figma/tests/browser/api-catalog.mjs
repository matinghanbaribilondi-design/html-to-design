import { chromium } from 'playwright';
import { writeFile, mkdir } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import path from 'node:path';
import assert from 'node:assert/strict';
if (!process.argv[2]) throw Error('Usage: node tests/browser/api-catalog.mjs <Vira-All-in-One.html>');
const browser=await chromium.launch({channel:'chrome',headless:true});
try {
 const page=await browser.newPage({viewport:{width:500,height:700}});
 const errors=[];page.on('pageerror',e=>errors.push(e.message));
 await page.goto(pathToFileURL(path.resolve('dist/ui.html')).href);
 await page.evaluate(()=>{
  window.__payloads=[];
  window.addEventListener('message',e=>{if(e.data?.pluginMessage?.type==='START_IMPORT')window.__payloads.push(e.data.pluginMessage.payload)});
  window.postMessage({pluginMessage:{type:'AVAILABLE_FONTS',fonts:{Inter:['Regular','Medium','Semi Bold','Bold'],Vazirmatn:['Regular','Medium','SemiBold','Bold']}}},'*');
 });
 assert.equal(await page.isChecked('#revealHidden'),false);
 await page.setInputFiles('#fileInput',process.argv[2]);
 await page.click('#importButton');
 await page.waitForSelector('#stage-options:not(.hidden)',{timeout:90000});
 await page.click('#pagesNone');
 await page.click('#choosePages');
 await page.locator('#pageList label').filter({hasText:'Vira — مدل‌ها'}).first().locator('input').check();
 await page.click('#selectionApply');
 await page.click('#dialogsNone');
 await page.click('#importButton');
 await page.waitForSelector('#stage-review:not(.hidden)',{timeout:60000});
 await page.click('#importButton');await page.waitForFunction(()=>window.__payloads.length===1);
 const payload=await page.evaluate(()=>window.__payloads[0]);
 assert.equal(payload.frames.length,2);
 for(const frame of payload.frames){
  const nodes=[];
  function visit(node,x=0,y=0){const px=x+node.rect.x,py=y+node.rect.y;nodes.push({node,x:px,y:py});node.children.forEach(c=>visit(c,px,py));}
  visit(frame.ir);
  const catalog=nodes.find(n=>n.node.cls?.includes('catalog-layout'));
  const footer=nodes.find(n=>n.node.cls?.includes('site-footer'));
  assert.ok(catalog&&footer);
  assert.ok(footer.y>=catalog.y+catalog.node.rect.h,'footer overlaps the catalog');
  assert.ok(footer.y+footer.node.rect.h<=frame.ir.rect.h+1,'footer falls outside root frame');
  const heading=nodes.find(n=>n.node.text?.content.startsWith('ایده‌ی شما'));
  assert.ok(heading);assert.ok(!heading.node.text.content.includes('\n'),'hidden desktop br produced a line break');
  assert.ok(!nodes.some(n=>n.node.text?.content.includes('رفتن به محتوای اصلی')),'offscreen skip link was revealed');
  assert.ok(nodes.filter(n=>n.node.tag==='input'&&n.node.rect.w===17&&n.node.box.border[0]>0).length>=4,'native checkboxes have no appearance');
  assert.ok(nodes.some(n=>n.node.name==='Select arrow'),'native select arrows are missing');
 }
 assert.deepEqual(errors,[]);
 if(process.env.H2F_ARTIFACT_DIR){await mkdir(process.env.H2F_ARTIFACT_DIR,{recursive:true});await writeFile(path.join(process.env.H2F_ARTIFACT_DIR,'api-payload.json'),JSON.stringify(payload));}
 console.log('API catalog: both themes preserve source visibility, desktop line breaks, native controls and non-overlapping footer geometry.');
} finally {await browser.close();}
