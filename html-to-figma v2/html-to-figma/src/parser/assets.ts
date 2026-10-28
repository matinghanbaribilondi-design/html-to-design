import { AssetPayload, LIMITS } from '../shared/types';
import { netFetch } from '../utils/net';

function decodeDataUrl(src: string): AssetPayload {
  const m = src.match(/^data:([^;,]*)(;base64)?,(.*)$/s);
  if (!m) return { kind: 'error', message: 'Malformed data URL' };
  const mime = m[1] || 'text/plain';
  const raw = m[2] ? atob(decodeURIComponent(m[3])) : decodeURIComponent(m[3]);
  if (/svg/.test(mime)) return { kind: 'svg', svg: raw };
  const bytes = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i);
  if (bytes.length > LIMITS.maxAssetBytes) return { kind: 'error', message: 'Image larger than 10 MB' };
  return { kind: 'raster', bytes };
}

/** Reads width/height from a PNG, GIF or JPEG header without decoding. */
function peekSize(b: Uint8Array): [number, number] | null {
  if (b[0] === 0x89 && b.length > 24) return [((b[16] << 24) | (b[17] << 16) | (b[18] << 8) | b[19]) >>> 0, ((b[20] << 24) | (b[21] << 16) | (b[22] << 8) | b[23]) >>> 0];
  if (b[0] === 0x47 && b.length > 10) return [b[6] | (b[7] << 8), b[8] | (b[9] << 8)];
  if (b[0] === 0xFF && b[1] === 0xD8) {
    let i = 2;
    while (i + 9 < b.length) {
      if (b[i] !== 0xFF) { i++; continue; }
      const m = b[i + 1];
      if (m >= 0xC0 && m <= 0xC3) return [(b[i + 7] << 8) | b[i + 8], (b[i + 5] << 8) | b[i + 6]];
      i += 2 + ((b[i + 2] << 8) | b[i + 3]);
    }
  }
  return null;
}

/**
 * Figma only accepts PNG, JPEG and GIF (max 4096 px). WebP / AVIF / BMP ... and oversized images are re-encoded as PNG here.
 */
async function normalizeRaster(bytes: Uint8Array): Promise<AssetPayload> {
  const png = bytes[0] === 0x89 && bytes[1] === 0x50, jpg = bytes[0] === 0xFF && bytes[1] === 0xD8, gif = bytes[0] === 0x47 && bytes[1] === 0x49;
  const supported = png || jpg || gif;
  const dim = peekSize(bytes);
  if (supported && dim && Math.max(dim[0], dim[1]) <= 4096) return { kind: 'raster', bytes };
  let bmp: ImageBitmap;
  try { bmp = await createImageBitmap(new Blob([bytes as BlobPart])); }
  catch { return supported ? { kind: 'raster', bytes } : { kind: 'error', message: 'Unsupported image format that the browser could not decode' }; }
  try {
    const max = Math.max(bmp.width, bmp.height);
    if (supported && max <= 4096) return { kind: 'raster', bytes };
    const k = Math.min(1, 4096 / max);
    const cv = document.createElement('canvas'); cv.width = Math.max(1, Math.round(bmp.width * k)); cv.height = Math.max(1, Math.round(bmp.height * k));
    const g = cv.getContext('2d'); if (!g) return { kind: 'error', message: 'Canvas unavailable for image conversion' };
    g.drawImage(bmp, 0, 0, cv.width, cv.height);
    const blob = await new Promise<Blob | null>((res) => cv.toBlob(res, 'image/png'));
    if (!blob) return { kind: 'error', message: 'Could not convert the image to PNG' };
    return { kind: 'raster', bytes: new Uint8Array(await blob.arrayBuffer()) };
  } finally { bmp.close(); }
}

async function loadOne(src: string): Promise<AssetPayload> {
  const r = await loadRaw(src);
  return r.kind === 'raster' ? normalizeRaster(r.bytes) : r;
}

async function loadRaw(src: string): Promise<AssetPayload> {
  try {
    if (src.startsWith('data:')) return decodeDataUrl(src);
    const isSvg = /\.svg(\?|#|$)/i.test(src);
    const r = await netFetch(src, isSvg ? 'text' : 'bytes');
    if (!r.ok) return { kind: 'error', message: `Could not download (${r.error || r.status})` };
    if (r.text !== undefined) return /<svg/i.test(r.text) ? { kind: 'svg', svg: r.text } : { kind: 'error', message: 'Not an SVG file' };
    const bytes = r.bytes!;
    if (bytes.length > LIMITS.maxAssetBytes) return { kind: 'error', message: 'Image larger than 10 MB' };
    const head = String.fromCharCode(...bytes.slice(0, 5));
    if (/^<(\?xml|svg)/i.test(head)) return { kind: 'svg', svg: new TextDecoder().decode(bytes) };
    return { kind: 'raster', bytes };
  } catch (e) { return { kind: 'error', message: e instanceof Error ? e.message : String(e) }; }
}

/** Downloads each referenced asset with a small concurrency pool. Never throws; failures become `error` payloads. */
export async function loadAssets(refs: string[], onProgress: (done: number, total: number) => void, isCancelled: () => boolean): Promise<Record<string, AssetPayload>> {
  const out: Record<string, AssetPayload> = {};
  let i = 0, done = 0;
  const worker = async () => {
    while (i < refs.length && !isCancelled()) {
      const src = refs[i++];
      out[src] = await loadOne(src);
      onProgress(++done, refs.length);
    }
  };
  await Promise.all(Array.from({ length: Math.min(5, refs.length) }, worker));
  return out;
}
