/** Figma nests the plugin UI in several sandbox frames. Host messages may come
 * from any ancestor (or a native bridge with null source), never a child preview. */
export function isHostSource(source: MessageEventSource | null, host: Window): boolean {
  if (source === null) return true;
  for (let depth = 0; depth < 16; depth++) {
    if (source === host) return true;
    try { if (host.parent === host) break; host = host.parent; }
    catch { break; }
  }
  return false;
}
