import { chromium } from 'playwright';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import assert from 'node:assert/strict';
const browser=await chromium.launch({channel:'chrome',headless:true});
for(const width of [380,500]){
 const page=await browser.newPage({viewport:{width,height:700}});
 await page.goto(pathToFileURL(path.resolve('dist/ui.html')).href);
 for(const theme of ['dark','light']){
  if(theme==='light')await page.click('#themeToggle');
  for(const tab of ['import','settings','variables']){
   await page.click(`[data-tab="${tab}"]`);
   const state=await page.evaluate(()=>{const b=document.querySelector('#importButton').getBoundingClientRect();return {overflow:document.documentElement.scrollWidth>innerWidth,actionVisible:b.top>=0&&b.bottom<=innerHeight,hidden:document.querySelector('#importButton').closest('.hidden')!==null};});
   assert.equal(state.overflow,false,`${width}/${theme}/${tab} horizontal overflow`);
   if(tab==='import'){assert.equal(state.actionVisible,true,`${width}/${theme} action is clipped`);const browse=await page.evaluate(()=>{const b=document.querySelector('#dropzone button').getBoundingClientRect(),f=document.querySelector('.footer').getBoundingClientRect();return b.bottom<=f.top});assert.equal(browse,true,`${width}/${theme} browse button is clipped`);}
  }
 }
 await page.evaluate(()=>window.postMessage({pluginMessage:{type:'AVAILABLE_FONTS',fonts:{Inter:['Regular','Bold'],Arial:['Regular']}}},'*'));
 await page.click('[data-tab="settings"]');await page.locator('#fallbackPicker input').click();
 const fontPopover=page.locator('.picker-list:popover-open');await fontPopover.waitFor({state:'visible'});
 const popupFits=await fontPopover.evaluate(e=>{const r=e.getBoundingClientRect();return r.top>=0&&r.bottom<=innerHeight&&r.left>=0&&r.right<=innerWidth});assert.equal(popupFits,true);
 await page.locator('#fallbackPicker input').press('ArrowDown');await page.locator('#fallbackPicker input').press('Enter');
 assert.equal(await page.locator('#fallbackPicker input').getAttribute('aria-expanded'),'false');
 await page.close();
}
await browser.close();console.log('UI: 380px/500px × dark/light × import/settings/variables; no horizontal overflow; source action visible at 700px height');
