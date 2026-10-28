/**
 * Optional "run the page's JavaScript first" step for pages that build their content in the browser (product grids,
 * scroll-reveal animations ...). The page runs in an isolated iframe: `sandbox="allow-scripts"` WITHOUT same-origin, so it
 * cannot touch the plugin UI, the Figma file or any storage. Outbound requests from scripts are blocked by a CSP unless
 * the user imported a live URL. The rendered DOM is serialized and handed to the normal script-free measuring session.
 */
export interface PrerenderResult { html: string; ok: boolean; note: string }

const GUARD = (nonce: string, settleMs: number) => `
(function(){
  var pm = window.parent.postMessage.bind(window.parent);
  var me = document.currentScript; if (me && me.parentNode) me.parentNode.removeChild(me);
  // Scroll-triggered reveals: report every observed element as visible right away.
  window.IntersectionObserver = function(cb){
    var self = this;
    this.observe = function(el){ setTimeout(function(){ try { cb([{ target: el, isIntersecting: true, intersectionRatio: 1, boundingClientRect: el.getBoundingClientRect(), intersectionRect: el.getBoundingClientRect(), rootBounds: null, time: performance.now() }], self); } catch(e){} }, 30); };
    this.unobserve = function(){}; this.disconnect = function(){}; this.takeRecords = function(){ return []; };
  };
  function cssText(){
    var out = '';
    try { for (var i = 0; i < document.styleSheets.length; i++) { var sh = document.styleSheets[i]; if (sh.ownerNode && sh.ownerNode.tagName === 'STYLE') { var t=''; for (var j=0;j<sh.cssRules.length;j++) t += sh.cssRules[j].cssText + '\\n'; sh.ownerNode.textContent = t; } } } catch(e){}
    try { (document.adoptedStyleSheets||[]).forEach(function(sh){ var t=''; for (var j=0;j<sh.cssRules.length;j++) t += sh.cssRules[j].cssText + '\\n'; var st=document.createElement('style'); st.textContent=t; document.head.appendChild(st); }); } catch(e){}
  }
  function finish(){
    window.scrollTo(0, 0);
    setTimeout(function(){
      cssText();
      var html = '<!DOCTYPE html>' + document.documentElement.outerHTML;
      pm({ h2fSnapshot: true, nonce: ${JSON.stringify(nonce)}, html: html }, '*');
    }, 400);
  }
  window.addEventListener('load', function(){
    setTimeout(function(){
      var h = Math.max(document.documentElement.scrollHeight, document.body ? document.body.scrollHeight : 0), y = 0, step = Math.max(400, window.innerHeight * 0.8), n = 0;
      (function go(){
        window.scrollTo(0, y); window.dispatchEvent(new Event('scroll')); y += step; n++;
        if (y < h && n < 40) setTimeout(go, 80); else finish();
      })();
    }, ${settleMs});
  });
})();`;

export async function prerender(html: string, width: number, allowNetwork: boolean, timeoutMs = 25000): Promise<PrerenderResult> {
  const nonce = Math.random().toString(36).slice(2) + Date.now().toString(36);
  const csp = `<meta http-equiv="Content-Security-Policy" content="default-src * data: blob: 'unsafe-inline' 'unsafe-eval'; ${allowNetwork ? '' : "connect-src 'none'; "}form-action 'none'; frame-src 'none'; object-src 'none'">`;
  const guard = `<script>${GUARD(nonce, 1200)}</script>`;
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
      const d = e.data as { h2fSnapshot?: boolean; nonce?: string; html?: unknown } | null;
      if (!d || d.h2fSnapshot !== true || d.nonce !== nonce || typeof d.html !== 'string') return;
      finish({ html: d.html, ok: true, note: `JavaScript ran in an isolated sandbox and the rendered page was captured (${Math.round(d.html.length / 1024)} KB).` });
    };
    window.addEventListener('message', onMsg);
    const timer = setTimeout(() => finish({ html, ok: false, note: 'The page did not finish running its JavaScript in time; the static HTML was used instead.' }), timeoutMs);
    document.body.appendChild(iframe);
  });
}
