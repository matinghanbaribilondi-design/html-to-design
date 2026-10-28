/**
 * Network transport. In the plugin UI a transport is registered that routes requests through the plugin's main
 * thread (not subject to the browser CORS rules that block most direct fetches from the UI iframe). Without a
 * transport (tests) a plain fetch is used.
 */
export interface NetResult { ok: boolean; status: number; finalUrl: string; text?: string; bytes?: Uint8Array; error?: string }
export type Transport = (url: string, as: 'text' | 'bytes') => Promise<NetResult>;

let transport: Transport | null = null;
export function describeError(e: unknown): string {
  if (e instanceof Error) return e.message || e.name;
  if (typeof e === 'string') return e;
  if (e && typeof e === 'object') {
    const o = e as Record<string, unknown>;
    for (const k of ['message', 'error', 'statusText', 'reason']) if (typeof o[k] === 'string' && o[k]) return o[k] as string;
    try { const j = JSON.stringify(e); if (j && j !== '{}') return j.slice(0, 200); } catch { /* ignore */ }
  }
  return String(e) === '[object Object]' ? 'unknown network error (blocked by the site, offline, or the domain is not allowed)' : String(e);
}

export const setTransport = (t: Transport) => { transport = t; };

async function direct(url: string, as: 'text' | 'bytes'): Promise<NetResult> {
  const ctrl = new AbortController(); const t = setTimeout(() => ctrl.abort(), 20000);
  try {
    const res = await fetch(url, { signal: ctrl.signal, credentials: 'omit' });
    if (!res.ok) return { ok: false, status: res.status, finalUrl: res.url || url, error: `HTTP ${res.status}` };
    return as === 'text'
      ? { ok: true, status: res.status, finalUrl: res.url || url, text: await res.text() }
      : { ok: true, status: res.status, finalUrl: res.url || url, bytes: new Uint8Array(await res.arrayBuffer()) };
  } catch (e) {
    return { ok: false, status: 0, finalUrl: url, error: e instanceof Error && e.name === 'AbortError' ? 'timed out after 20 s' : describeError(e) };
  } finally { clearTimeout(t); }
}

/** Tries the main-thread transport first, then a direct fetch. Returns the most informative failure. */
export async function netFetch(url: string, as: 'text' | 'bytes'): Promise<NetResult> {
  let first: NetResult | null = null;
  if (transport) { first = await transport(url, as); if (first.ok) return first; }
  const second = await direct(url, as);
  if (second.ok) return second;
  if (first && second && !first.status && !second.status) return { ...second, error: `plugin network: ${first.error}; direct: ${second.error}` };
  return first && first.status ? first : second.status ? second : (first || second);
}
