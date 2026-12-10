/** Tracks only resources created by the active import; existing file resources are never removed. */
let resources: { remove(): void }[] | null = null;
export function beginImport(): void { resources = []; }
export function trackCreated<T extends { remove(): void }>(resource: T): T { resources?.push(resource); return resource; }
export function finishImport(rollback: boolean): void {
  const pending = resources; resources = null;
  if (rollback) for (const resource of (pending || []).reverse()) {
    try { resource.remove(); } catch { /* a removed parent may already have removed its children */ }
  }
}
