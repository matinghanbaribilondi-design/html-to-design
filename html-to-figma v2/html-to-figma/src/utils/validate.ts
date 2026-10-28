import type { UIToMain } from '../shared/types';

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null;

/** Validates messages coming from the UI iframe. Returns null for anything malformed. */
export function parseUIMessage(raw: unknown): UIToMain | null {
  if (!isObj(raw) || typeof raw.type !== 'string') return null;
  switch (raw.type) {
    case 'GET_AVAILABLE_FONTS':
      return { type: 'GET_AVAILABLE_FONTS' };
    case 'GET_VARIABLES':
      return { type: 'GET_VARIABLES' };
    case 'CANCEL_IMPORT':
      return typeof raw.requestId === 'string' ? { type: 'CANCEL_IMPORT', requestId: raw.requestId } : null;
    case 'FETCH_REQUEST':
      return typeof raw.id === 'string' && typeof raw.url === 'string' && (raw.as === 'text' || raw.as === 'bytes') ? (raw as unknown as UIToMain) : null;
    case 'START_IMPORT': {
      const p = raw.payload;
      if (typeof raw.requestId !== 'string' || !isObj(p)) return null;
      if (!Array.isArray(p.frames) || !p.frames.every((f) => isObj(f) && isObj(f.ir) && Array.isArray((f.ir as Record<string, unknown>).children))) return null;
      if (!isObj(p.config) || !isObj(p.assets) || !isObj(p.fontMap) || !isObj(p.tokens)) return null;
      return raw as unknown as UIToMain;
    }
    default:
      return null;
  }
}

export function safeText(s: unknown, max = 300): string {
  return String(s ?? '').replace(/[\u0000-\u001f]+/g, ' ').slice(0, max);
}
