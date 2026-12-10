/**
 * Optional "run the page's JavaScript first" step for pages that build their content in the browser (product grids,
 * scroll-reveal animations ...). The page runs in an isolated iframe: `sandbox="allow-scripts"` WITHOUT same-origin, so it
 * cannot touch the plugin UI, the Figma file or any storage. Outbound requests from scripts are blocked by a CSP unless
 * the user imported a live URL. The rendered DOM is serialized and handed to the normal script-free measuring session.
 */
export interface PrerenderResult { html: string; ok: boolean; note: string }

const GUARD = (nonce: string, settleMs: number, capturePages: boolean) => `
(function(){
  var pm = window.parent.postMessage.bind(window.parent);
  var me = document.currentScript; if (me && me.parentNode) me.parentNode.removeChild(me);
  // Opaque srcdoc origins reject history state URLs. Keep client-side renderers working
  // without granting same-origin access or navigating the host page.
  ['pushState','replaceState'].forEach(function(key){
    var original=history[key].bind(history);
    history[key]=function(state,title,url){try{return original(state,title,url)}catch(e){if(e.name!=='SecurityError')throw e;}};
  });
  function snapshotNode(root){
    var clone=root.cloneNode(true), source=root.querySelectorAll('input,textarea,select'), copies=clone.querySelectorAll('input,textarea,select');
    source.forEach(function(el,i){var copy=copies[i];if(!copy)return;
      if(el.tagName==='INPUT'){copy.setAttribute('value',el.value);if(el.checked)copy.setAttribute('checked','');else copy.removeAttribute('checked');}
      else if(el.tagName==='TEXTAREA')copy.textContent=el.value;
      else Array.from(el.options).forEach(function(option,j){if(option.selected)copy.options[j].setAttribute('selected','');else copy.options[j].removeAttribute('selected')});
    });return clone;
  }
  function cssText(){
    var out = '';
    try { for (var i = 0; i < document.styleSheets.length; i++) { var sh = document.styleSheets[i]; if (sh.ownerNode && sh.ownerNode.tagName === 'STYLE') { var t=''; for (var j=0;j<sh.cssRules.length;j++) t += sh.cssRules[j].cssText + '\\n'; sh.ownerNode.textContent = t; } } } catch(e){}
    try { (document.adoptedStyleSheets||[]).forEach(function(sh){ var t=''; for (var j=0;j<sh.cssRules.length;j++) t += sh.cssRules[j].cssText + '\\n'; var st=document.createElement('style'); st.textContent=t; document.head.appendChild(st); }); } catch(e){}
  }
  function finish(){
    window.scrollTo(0, 0);
    setTimeout(function(){
      cssText();
      var pages = [], queue = [], seen = {}, limit = 48, dialogSeen = {}, dialogCount = 0, dynamicRoots = {}, pageSignatures = {};
      function discover(){
        document.querySelectorAll('[data-nav],a[href^="#/"],[data-action="docs"],[data-action="terms"]').forEach(function(el){
          var nav=el.getAttribute('data-nav'), href=el.getAttribute('href'), action=el.getAttribute('data-action');
          var space=el.getAttribute('data-space')||(nav&&nav.indexOf('a-')===0?'admin':nav&&nav.indexOf('c-')===0?'customer':nav==='p-home'?'public':document.body.classList.contains('is-public')?'public':document.querySelector('[data-nav^="a-"].active')?'admin':'customer');
          var key=nav ? 'nav:'+nav+'|'+space : action ? 'action:'+action+'|'+space : href;
          if (!key || seen[key]) return; seen[key]=true;
          queue.push({nav:nav,href:href,action:action,space:space,title:(el.textContent||'').trim().slice(0,60)});
        });
      }
      function settleEntrance(){
        // Complete actual finite entrance tweens; never reveal unrelated opacity:0 UI.
        try { if(window.gsap)window.gsap.globalTimeline.getChildren(true,true,false).forEach(function(t){if(t.repeat()!==-1 && !(t.paused&&t.paused()&&!t.scrollTrigger) && (!t.targets||t.targets().some(function(e){return e&&e.getClientRects&&e.getClientRects().length})))t.progress(1)}); } catch(e){}
        try { document.getAnimations().forEach(function(a){if(a.playState==='running'&&a.effect&&a.effect.getComputedTiming().iterations!==Infinity)a.finish()}); } catch(e){}
      }
      function save(title,route){
        settleEntrance();cssText();
        var body=snapshotNode(document.body);
        body.querySelectorAll('script').forEach(function(s){s.remove()});
        var content=document.querySelector('#app,#root,main')||document.body;
        var signature=document.title+'|'+document.body.className+'|'+(content.textContent||'').trim();
        if(pageSignatures[signature]){var existing=pageSignatures[signature];if(route&&existing.aliases.indexOf(route)<0)existing.aliases.push(route);return existing;}
        var space=document.body.classList.contains('is-public')?'public':document.querySelector('[data-nav^="a-"].active')?'admin':document.querySelector('.workspace')?'customer':'';
        pages.push({space:space,aliases:route?[route]:[],attrs:Array.from(document.body.attributes).map(function(a){return [a.name,a.value]}),htmlAttrs:Array.from(document.documentElement.attributes).map(function(a){return [a.name,a.value]}),title:title||document.title||'Page',route:route,html:body.innerHTML});
        pm({h2fProgress:true,nonce:${JSON.stringify(nonce)},count:pages.length,title:title||document.title},'*');
        pageSignatures[signature]=pages[pages.length-1];return pages[pages.length-1];
      }
      // Probe only explicit openers and form/detail actions, never submit/confirm controls.
      function captureDialogs(entry, done){
        var buttons=Array.from(document.querySelectorAll('[aria-haspopup="dialog"],[data-modal],[data-open],[data-bs-toggle="modal"],[data-action],[data-key]')).filter(function(el){
          if (el.closest('[role="dialog"],dialog,[aria-modal="true"]') || !el.getClientRects().length || (el.closest('form') && el.type !== 'button')) return false;
          var action=el.getAttribute('data-action')||'';
          return !action || /^(new-|open-|show-|view-|create-|support$|ticket$|search$|notifications$|spaces$|topup$|restrict$|adjust$)/.test(action);
        });
        var index=0, captured=[], local={}, mappings=[];
        function finishDialogs(){
          var body=document.createElement('div');body.innerHTML=entry.html;
          body.querySelectorAll('[id]').forEach(function(e){if(dynamicRoots[e.id]&&!e.hasAttribute('data-h2f-popup-id'))e.remove()});
          mappings.forEach(function(m){body.querySelectorAll('['+m.attr+']').forEach(function(e){if(e.getAttribute(m.attr)===m.value)e.setAttribute('data-h2f-open',m.key)})});
          entry.html=body.innerHTML+captured.map(function(p){return p.html}).join('');done();
        }
        function probe(){
          if(index>=buttons.length || dialogCount>=16){finishDialogs();return;}
          var el=buttons[index++], action=el.getAttribute('data-action')||el.getAttribute('data-key')||el.getAttribute('data-modal')||el.getAttribute('data-open')||el.textContent.trim();
          var identity=(el.hasAttribute('data-key')?'key:':'action:')+action;
          if(local[identity] || dialogSeen[identity]){if(dialogSeen[identity])mappings.push({attr:el.hasAttribute('data-key')?'data-key':'data-action',value:action,key:dialogSeen[identity]});probe();return;}local[identity]=true;
          try{el.click()}catch(e){probe();return;}
          setTimeout(function(){
            var dialog=Array.from(document.querySelectorAll('dialog,[role="dialog"],[role="alertdialog"],[role="menu"],[popover],.popup,.popover')).find(function(d){var cs=getComputedStyle(d),r=d.getBoundingClientRect();return cs.display!=='none'&&cs.visibility!=='hidden'&&r.width>0&&r.height>0});
            if(dialog){
              var root=dialog.closest('.overlay,.modal,[data-modal-backdrop]')||dialog;
              try{if(window.gsap)window.gsap.getTweensOf(dialog).forEach(function(t){t.progress(1)})}catch(e){}
              var clone=snapshotNode(root), key='h2f-popup-'+(++dialogCount);
              var title=dialog.querySelector('h1,h2,h3,[class*=title]')?.textContent||dialog.getAttribute('aria-label')||el.textContent.trim()||'Dialog';
              clone.setAttribute('data-h2f-popup-id',key);clone.setAttribute('aria-label',title.trim());clone.setAttribute('hidden','');clone.style.setProperty('display','none');
              captured.push({html:clone.outerHTML,originalId:root.id});if(root.id)dynamicRoots[root.id]=true;dialogSeen[identity]=key;
              mappings.push({attr:el.hasAttribute('data-key')?'data-key':el.hasAttribute('data-modal')?'data-modal':el.hasAttribute('data-open')?'data-open':'data-action',value:action,key:key});
              el.setAttribute('data-h2f-open',key);
              // All equivalent openers on this page receive the same target.
              buttons.forEach(function(b){if((b.getAttribute('data-action')||b.getAttribute('data-key')||'')===action)b.setAttribute('data-h2f-open',key)});
              var close=dialog.querySelector('[data-action="close"],[data-dismiss],[data-bs-dismiss],[aria-label="Close"],[aria-label="بستن"]');
              if(close)close.click();else{document.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true}));root.setAttribute('hidden','');}
              document.querySelectorAll('[inert]').forEach(function(n){n.removeAttribute('inert')});document.body.classList.remove('modal-open');
            }
            probe();
          },400);
        }
        probe();
      }
      function send(){
        var html;
        if (pages.length > 1 || dialogCount) {
          var root=document.documentElement.cloneNode(true), head=root.querySelector('head');
          root.querySelectorAll('script').forEach(function(s){s.remove()});
          var body=root.querySelector('body');body.innerHTML='';
          pages.forEach(function(p,i){var wrap=document.createElement('div');wrap.setAttribute('data-h2f-screen',String(i));wrap.setAttribute('data-h2f-space',p.space||'');wrap.setAttribute('data-h2f-aliases',JSON.stringify(p.aliases||[]));wrap.setAttribute('aria-label',p.title);wrap.setAttribute('data-h2f-body-attrs',JSON.stringify(p.attrs));wrap.setAttribute('data-h2f-html-attrs',JSON.stringify(p.htmlAttrs));wrap.className='h2f-runtime-screen';wrap.id=p.route||'h2f-screen-default';if(i)wrap.style.display='none';wrap.innerHTML=p.html;body.appendChild(wrap)});
          html='<!DOCTYPE html>'+root.outerHTML;
        } else html='<!DOCTYPE html>'+snapshotNode(document.documentElement).outerHTML;
        pm({h2fSnapshot:true,nonce:${JSON.stringify(nonce)},html:html,pages:pages.length,dialogs:dialogCount},'*');
      }
      if (!${capturePages}) { settleEntrance();send(); return; }
      var first=save();
      function next(){
        if (!queue.length || pages.length>=limit) {send();return;}
        var route=queue.shift(), before=document.querySelector('#app,#root,main')?.innerHTML;
        try {
          if(route.nav){var button=document.createElement('button');button.setAttribute('data-nav',route.nav);if(route.space)button.setAttribute('data-space',route.space);document.body.appendChild(button);button.click();button.remove();}
          else if(route.action){var button=document.createElement('button');button.setAttribute('data-action',route.action);document.body.appendChild(button);button.click();button.remove();}
          else {location.hash=route.href.slice(1);window.dispatchEvent(new Event('hashchange'));}
        } catch(e) {next();return;}
        setTimeout(function(){
          window.scrollTo(0,0);
          if (document.querySelector('#app,#root,main')?.innerHTML !== before) {var entry=save(document.title||route.title,route.nav||(route.action ? route.space+'-'+route.action : (route.href||'').slice(1)));captureDialogs(entry,function(){discover();next()});}
          else {discover();next();}
        },350);
      }
      captureDialogs(first,function(){discover();next()});
    }, 400);
  }
  var started=false;
  function start(){
    if(started)return;started=true;
    setTimeout(function(){
      var h = Math.max(document.documentElement.scrollHeight, document.body ? document.body.scrollHeight : 0), y = 0, step = Math.max(400, window.innerHeight * 0.8), n = 0;
      (function go(){
        window.scrollTo(0, y); window.dispatchEvent(new Event('scroll')); y += step; n++;
        if (y < h && n < 40) setTimeout(go, 80); else finish();
      })();
    }, ${settleMs});
  }
  window.addEventListener('load',start);
  // Unreachable fonts/images must not prevent an already rendered app from being captured.
  window.addEventListener('DOMContentLoaded',function(){setTimeout(start,1000)});
})();`;

export async function prerender(html: string, width: number, allowNetwork: boolean, timeoutMs = 25000, capturePages = false, onProgress?: (count: number, title: string) => void): Promise<PrerenderResult> {
  const nonce = Math.random().toString(36).slice(2) + Date.now().toString(36);
  const csp = `<meta http-equiv="Content-Security-Policy" content="default-src * data: blob: 'unsafe-inline' 'unsafe-eval'; ${allowNetwork ? '' : "connect-src 'none'; "}form-action 'none'; frame-src 'none'; object-src 'none'">`;
  const guard = `<script>${GUARD(nonce, 1200, capturePages)}</script>`;
  const injected = /<head[^>]*>/i.test(html) ? html.replace(/<head([^>]*)>/i, `<head$1>${csp}${guard}`) : `<!DOCTYPE html><html><head>${csp}${guard}</head><body>${html}</body></html>`;
  const iframe = document.createElement('iframe');
  iframe.setAttribute('sandbox', 'allow-scripts');   // no allow-same-origin: opaque origin, isolated from the plugin
  iframe.style.cssText = `position:fixed;left:-100000px;top:0;width:${width}px;height:900px;border:0;visibility:hidden`;
  iframe.srcdoc = injected;
  return new Promise<PrerenderResult>((resolve) => {
    let done = false;
    const finish = (r: PrerenderResult) => { if (done) return; done = true; window.removeEventListener('message', onMsg); clearTimeout(timer); iframe.remove(); resolve(r); };
    const onMsg = (e: MessageEvent) => {
      if (e.source !== iframe.contentWindow) return;
      const d = e.data as { h2fSnapshot?: boolean; nonce?: string; html?: unknown; pages?: number; dialogs?: number; h2fProgress?: boolean; count?: number; title?: string } | null;
      if (d?.nonce === nonce && d.h2fProgress) { onProgress?.(d.count || 0, d.title || ''); return; }
      if (!d || d.h2fSnapshot !== true || d.nonce !== nonce || typeof d.html !== 'string') return;
      finish({ html: d.html, ok: true, note: `JavaScript ran in an isolated sandbox and the rendered page was captured (${Math.round(d.html.length / 1024)} KB${d.pages && d.pages > 1 ? `, ${d.pages} app screens (limit 48)` : ''}${d.dialogs ? `, ${d.dialogs} opened dialogs` : ''}).` });
    };
    window.addEventListener('message', onMsg);
    const timer = setTimeout(() => finish({ html, ok: false, note: 'The page did not finish running its JavaScript in time; the static HTML was used instead.' }), capturePages ? Math.max(timeoutMs, 90000) : timeoutMs);
    document.body.appendChild(iframe);
  });
}
