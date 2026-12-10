import { LIMITS } from '../shared/types';
import { netFetch } from '../utils/net';

export function validateUrl(v: string): URL | null {
  try {
    const u = new URL(v.trim());
    return u.protocol === 'http:' || u.protocol === 'https:' ? u : null;
  } catch { return null; }
}

/** Fetches page HTML (through the plugin main thread when available). An optional user-configured proxy may be used. */
export async function fetchHtml(url: string, proxyTemplate: string): Promise<{ html: string; finalUrl: string }> {
  const target = proxyTemplate.trim() ? proxyTemplate.replace('{url}', encodeURIComponent(url)) : url;
  const r = await netFetch(target, 'text');
  if (!r.ok || r.text === undefined) {
    const why = r.status ? `the server answered ${r.status}${r.status === 403 || r.status === 401 ? ' (the site blocks automated access or needs a login)' : ''}` : (r.error || 'network error');
    throw new Error(`Could not load ${url}: ${why}. You can also save the page (Ctrl+S) and use "Local file", or paste its HTML.`);
  }
  if (r.text.length > LIMITS.maxHtmlBytes) throw new Error('Page is larger than 80 MB');
  return { html: r.text, finalUrl: proxyTemplate.trim() ? url : r.finalUrl || url };
}

export interface SanitizeResult { html: string; removedScripts: number; scriptText: string }

/** Removes anything executable. The preview iframe is additionally sandboxed without allow-scripts. */
export function sanitizeHtml(html: string, baseUrl?: string): SanitizeResult {
  const doc = new DOMParser().parseFromString(html, 'text/html');
  let removedScripts = 0;
  let scriptText = '';
  doc.querySelectorAll('script').forEach((s) => { if (scriptText.length < 3_000_000) scriptText += (s.textContent || '') + '\n'; s.remove(); removedScripts++; });
  // The preview emulates a browser with JavaScript on, where <noscript> fallbacks ("please enable JavaScript") are not rendered.
  doc.querySelectorAll('noscript').forEach((n) => n.remove());
  doc.querySelectorAll('iframe,object,embed,applet,frame,frameset').forEach((e) => e.remove());
  doc.querySelectorAll('meta[http-equiv="refresh" i]').forEach((e) => e.remove());
  doc.querySelectorAll('img[loading],iframe[loading]').forEach((e) => e.removeAttribute('loading'));   // lazy images would never load in the hidden preview
  doc.querySelectorAll('link[rel~="preload" i],link[rel~="prefetch" i],link[rel~="modulepreload" i]').forEach((e) => e.remove());
  doc.querySelectorAll('*').forEach((el) => {
    for (const a of Array.from(el.attributes)) {
      if (/^on/i.test(a.name)) { if (/^onclick$/i.test(a.name)) el.setAttribute('data-h2f-click', a.value.slice(0, 300)); el.removeAttribute(a.name); } // handler text is kept only as inert data to infer prototype links
      else if ((a.name === 'href' || a.name === 'src') && /^\s*javascript:/i.test(a.value)) el.removeAttribute(a.name);
    }
  });
  if (baseUrl && !doc.querySelector('base')) {
    const b = doc.createElement('base'); b.setAttribute('href', baseUrl);
    doc.head.insertBefore(b, doc.head.firstChild);
  }
  return { html: '<!DOCTYPE html>' + doc.documentElement.outerHTML, removedScripts, scriptText };
}

const readText = (f: File) => new Promise<string>((res, rej) => { const r = new FileReader(); r.onload = () => res(String(r.result)); r.onerror = () => rej(r.error); r.readAsText(f); });
const readDataUrl = (f: File) => new Promise<string>((res, rej) => { const r = new FileReader(); r.onload = () => res(String(r.result)); r.onerror = () => rej(r.error); r.readAsDataURL(f); });
const baseName = (p: string) => decodeURIComponent(p.split(/[?#]/)[0].split('/').pop() || '').toLowerCase();

/**
 * Reads one HTML file plus any selected CSS / image files and resolves relative references by file name.
 * Returns notes about references that could not be resolved.
 */
export async function readLocalFiles(files: File[]): Promise<{ html: string; notes: string[] }> {
  const htmlFile = files.find((f) => /\.html?$/i.test(f.name));
  if (!htmlFile) throw new Error('Select an .html or .htm file (you can add its .css and image files in the same selection).');
  if (htmlFile.size > LIMITS.maxHtmlBytes) throw new Error('HTML file is larger than 80 MB.');
  // A single self-contained file (typical for saved pages with inlined CSS / images) is passed through untouched.
  if (files.length === 1) return { html: await readText(htmlFile), notes: [] };
  const doc = new DOMParser().parseFromString(await readText(htmlFile), 'text/html');
  const byName = new Map(files.filter((f) => f !== htmlFile).map((f) => [f.name.toLowerCase(), f]));
  const notes: string[] = [];
  const isRemote = (u: string) => /^(https?:)?\/\//i.test(u) || u.startsWith('data:');

  const cssToInline = async (css: string): Promise<string> => {
    const urls = [...css.matchAll(/url\(\s*["']?([^"')]+)["']?\s*\)/g)];
    for (const m of urls) {
      if (isRemote(m[1])) continue;
      const f = byName.get(baseName(m[1]));
      if (f) css = css.split(m[0]).join(`url("${await readDataUrl(f)}")`);
      else notes.push(`CSS asset not provided: ${m[1]}`);
    }
    return css;
  };

  for (const link of Array.from(doc.querySelectorAll('link[rel~="stylesheet" i]'))) {
    const href = link.getAttribute('href') || '';
    if (isRemote(href)) continue;
    const f = byName.get(baseName(href));
    if (f) {
      const style = doc.createElement('style');
      style.textContent = await cssToInline(await readText(f));
      link.replaceWith(style);
    } else notes.push(`Stylesheet not provided: ${href}`);
  }
  for (const img of Array.from(doc.querySelectorAll('img[src]'))) {
    const src = img.getAttribute('src') || '';
    if (isRemote(src)) continue;
    const f = byName.get(baseName(src));
    if (f) img.setAttribute('src', await readDataUrl(f)); else notes.push(`Image not provided: ${src}`);
  }
  for (const st of Array.from(doc.querySelectorAll('style'))) st.textContent = await cssToInline(st.textContent || '');
  return { html: '<!DOCTYPE html>' + doc.documentElement.outerHTML, notes };
}

/**
 * Downloads linked stylesheets (when the server allows it) and inlines them so the sandboxed preview can read
 * their rules (needed for theme detection) and relative url() references resolve. Failures are ignored: the
 * <link> stays and the browser still applies it for layout.
 */
export async function inlineLinkedStyles(html: string, baseUrl: string): Promise<{ html: string; inlined: number; failed: number }> {
  const doc = new DOMParser().parseFromString(html, 'text/html');
  const links = Array.from(doc.querySelectorAll('link[rel~="stylesheet" i][href]'));
  let inlined = 0, failed = 0;
  await Promise.all(links.map(async (link) => {
    try {
      const abs = new URL(link.getAttribute('href') || '', doc.querySelector('base[href]')?.getAttribute('href') ? new URL(doc.querySelector('base[href]')!.getAttribute('href')!, baseUrl).href : baseUrl).href;
      const res = await netFetch(abs, 'text');
      if (!res.ok || res.text === undefined) throw new Error(res.error || String(res.status));
      let css = res.text;
      if (css.length > 2_000_000) throw new Error('too large');
      css = css.replace(/url\(\s*(["']?)(?!data:|https?:|\/\/|#)([^"')]+)\1\s*\)/g, (_m, q: string, u: string) => `url(${q}${new URL(u, res.finalUrl || abs).href}${q})`);
      const st = doc.createElement('style'); st.textContent = css;
      if (link.hasAttribute('media')) st.setAttribute('media', link.getAttribute('media')!);
      link.replaceWith(st); inlined++;
    } catch { failed++; }
  }));
  return { html: '<!DOCTYPE html>' + doc.documentElement.outerHTML, inlined, failed };
}

/** Detect application shells whose meaningful content can only be produced by JavaScript. */
export function needsJavaScript(html: string): boolean {
  const doc = new DOMParser().parseFromString(html, 'text/html');
  if (!doc.querySelector('script')) return false;
  const roots = doc.querySelectorAll('#app,#root,#__next,[data-reactroot]');
  return Array.from(roots).some((r) => !r.children.length && !(r.textContent || '').trim());
}
