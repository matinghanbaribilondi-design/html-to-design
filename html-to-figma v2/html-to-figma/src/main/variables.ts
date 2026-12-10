import { trackCreated } from './journal';
import type { ColorToken, FloatToken, ImportConfig, ImportReport, RGBA, TokenSet } from '../shared/types';
import { toHex } from '../utils/color';

const msg = (e: unknown) => (e instanceof Error ? e.message : String(e));
const eq = (a: number, b: number) => Math.abs(a - b) <= 1.01 / 255;

interface ExistingColor { v: Variable; values: RGBA[]; name: string }
interface ExistingFloat { v: Variable; values: number[]; name: string }

export interface VarBinding {
  collection: VariableCollection | null;
  modeIds: { primary: string; byTheme: Record<string, string> };
  colorFor(c: RGBA, role?: ColorToken['role'], theme?: string): Variable | null;
  floatFor(kind: FloatToken['kind'], value: number): Variable | null;
}

/** Reads variables that already exist in this Figma file (local collections), resolving aliases. */
async function loadExisting(report: ImportReport): Promise<{ colors: ExistingColor[]; floats: ExistingFloat[] }> {
  const colors: ExistingColor[] = [], floats: ExistingFloat[] = [];
  const cols = await figma.variables.getLocalVariableCollectionsAsync();
  const cache = new Map<string, Variable | null>();
  const get = async (id: string) => {
    if (!cache.has(id)) cache.set(id, await figma.variables.getVariableByIdAsync(id));
    return cache.get(id)!;
  };
  const resolve = async (v: Variable, modeId: string, depth = 0): Promise<VariableValue | null> => {
    const val = v.valuesByMode[modeId];
    if (val === undefined || depth > 8) return null;
    if (typeof val === 'object' && val !== null && 'type' in val && (val as VariableAlias).type === 'VARIABLE_ALIAS') {
      const target = await get((val as VariableAlias).id);
      if (!target) return null;
      const tcol = await figma.variables.getVariableCollectionByIdAsync(target.variableCollectionId);
      return resolve(target, tcol ? tcol.defaultModeId : Object.keys(target.valuesByMode)[0], depth + 1);
    }
    return val;
  };
  for (const col of cols) {
    for (const id of col.variableIds) {
      try {
        const v = await get(id); if (!v) continue;
        const name = `${col.name}/${v.name}`;
        if (v.resolvedType === 'COLOR') {
          const values: RGBA[] = [];
          for (const m of col.modes.filter((m) => m.modeId === (figma.currentPage.explicitVariableModes[col.id] || col.defaultModeId))) { const r = await resolve(v, m.modeId); if (r && typeof r === 'object' && 'r' in r) values.push({ r: r.r, g: r.g, b: r.b, a: 'a' in r ? r.a : 1 }); }
          if (values.length) colors.push({ v, values, name });
        } else if (v.resolvedType === 'FLOAT') {
          const values: number[] = [];
          for (const m of col.modes.filter((m) => m.modeId === (figma.currentPage.explicitVariableModes[col.id] || col.defaultModeId))) { const r = await resolve(v, m.modeId); if (typeof r === 'number') values.push(r); }
          if (values.length) floats.push({ v, values, name });
        }
      } catch (e) { report.warnings.push(`Could not read variable: ${msg(e)}`); }
    }
  }
  return { colors, floats };
}

const ROLE_HINT: Record<string, RegExp> = {
  background: /bg|background|surface|fill|canvas/i, text: /text|foreground|fg|content|on-/i, border: /border|stroke|outline|divider/i,
};
const FLOAT_HINT: Record<string, RegExp> = {
  spacing: /space|spacing|gap|padding|margin|size/i, radius: /radius|corner|round/i, fontSize: /font|text|type|size/i,
};

async function uniqueName(base: string): Promise<string> {
  const existing = new Set((await figma.variables.getLocalVariableCollectionsAsync()).map((c) => c.name));
  if (!existing.has(base)) return base;
  let i = 2; while (existing.has(`${base} (${i})`)) i++;
  return `${base} (${i})`;
}

/**
 * Variable strategy:
 *  html  - create variables from the page only
 *  figma - bind only to variables that already exist in this file (nothing is created)
 *  both  - bind to existing variables when a value matches, create the missing ones
 */
export async function prepareVariables(tokens: TokenSet, cfg: ImportConfig, themes: { primary: string; all: string[] } | null, report: ImportReport): Promise<VarBinding> {
  const mode = cfg.variableMode;
  const useExisting = mode !== 'html';
  const create = mode !== 'figma';
  const existing = useExisting ? await loadExisting(report) : { colors: [], floats: [] };
  if (useExisting) report.warnings.push(`Variables in this file: ${existing.colors.length} color, ${existing.floats.length} number (local collections).`);

  const created = { colors: new Map<string, Variable>(), floats: new Map<string, Variable>() };
  const rev = new Map<string, Map<string, Variable | null>>(); // theme -> that theme's color hex -> variable (frames imported in a non-default theme)
  const matched = { colors: new Map<string, Variable | null>(), floats: new Map<string, Variable | null>() };

  const findColor = (c: RGBA, role?: string): Variable | null => {
    if (c.a < 0.999) return null;
    const k = toHex(c) + (role || '');
    if (matched.colors.has(k)) return matched.colors.get(k)!;
    const hits = existing.colors.filter((e) => e.values.some((x) => x.a >= 0.999 && eq(x.r, c.r) && eq(x.g, c.g) && eq(x.b, c.b)));
    hits.sort((a, b) => (role && ROLE_HINT[role].test(b.name) ? 1 : 0) - (role && ROLE_HINT[role].test(a.name) ? 1 : 0) || a.name.length - b.name.length);
    const v = hits[0]?.v ?? null; matched.colors.set(k, v); return v;
  };
  const findFloat = (kind: string, value: number): Variable | null => {
    const k = `${kind}:${value}`;
    if (matched.floats.has(k)) return matched.floats.get(k)!;
    const hits = existing.floats.filter((e) => e.values.some((x) => Math.abs(x - value) < 0.01));
    hits.sort((a, b) => (FLOAT_HINT[kind].test(b.name) ? 1 : 0) - (FLOAT_HINT[kind].test(a.name) ? 1 : 0) || a.name.length - b.name.length);
    const v = hits[0]?.v ?? null; matched.floats.set(k, v); return v;
  };

  const binding: VarBinding = {
    collection: null, modeIds: { primary: '', byTheme: {} },
    colorFor: (c, role, theme) => {
      if (!cfg.createColorVariables) return null;
      if (theme && themes && theme !== themes.primary) { const v = rev.get(theme)?.get(toHex(c)); return v || null; }
      return (useExisting && findColor(c, role)) || created.colors.get(toHex(c)) || null;
    },
    floatFor: (kind, value) => !cfg.createSpacingVariables ? null : (useExisting && findFloat(kind, value)) || (Math.abs(value-Math.round(value))<.01 ? created.floats.get(`${kind}:${Math.round(value)}`) : null) || null,
  };

  const wantColors = cfg.createColorVariables ? tokens.colors.filter((c) => c.value.a >= 0.999) : [];
  const wantFloats = cfg.createSpacingVariables ? tokens.floats : [];
  if (cfg.createColorVariables && tokens.colors.length > wantColors.length) report.warnings.push(`${tokens.colors.length - wantColors.length} translucent color(s) were applied directly (not turned into variables).`);

  // Count how many tokens are satisfied by variables that already exist
  if (useExisting) {
    report.variables.reused += wantColors.filter((c) => findColor(c.value, c.role)).length + wantFloats.filter((f) => findFloat(f.kind, f.value)).length;
  }
  const toCreateColors: ColorToken[] = create ? wantColors.filter((c) => !(useExisting && findColor(c.value, c.role))) : [];
  const toCreateFloats: FloatToken[] = create ? wantFloats.filter((f) => !(useExisting && findFloat(f.kind, f.value))) : [];
  if (!toCreateColors.length && !toCreateFloats.length) return binding;

  let collection: VariableCollection;
  try { collection = trackCreated(figma.variables.createVariableCollection(await uniqueName(cfg.collectionName || 'Imported Website'))); }
  catch (e) { report.warnings.push(`Could not create a variable collection: ${msg(e)}`); report.variables.failed += toCreateColors.length + toCreateFloats.length; return binding; }
  binding.collection = collection;
  const primaryId = collection.modes[0].modeId;
  collection.renameMode(primaryId, themes ? themes.primary : 'Default');
  binding.modeIds.primary = primaryId;
  const modeOf = new Map<string, string>();
  if (cfg.themes.length > 1 && themes) {
    for (const t of themes.all) {
      if (t === themes.primary || !cfg.themes.includes(t)) continue;
      if (!toCreateColors.some((c) => c.alts && c.alts[t])) continue;
      try { modeOf.set(t, collection.addMode(t)); }
      catch (e) { report.warnings.push(`Could not add the "${t}" mode (your Figma plan may allow only a limited number of modes): ${msg(e)}`); break; }
    }
  }
  binding.modeIds.byTheme = Object.fromEntries(modeOf);
  report.variables.modes.push(themes ? themes.primary : 'Default', ...modeOf.keys());

  for (const c of toCreateColors) {
    try {
      const v = trackCreated(figma.variables.createVariable(c.name, collection, 'COLOR'));
      v.setValueForMode(primaryId, { r: c.value.r, g: c.value.g, b: c.value.b, a: 1 });
      for (const [t, mid] of modeOf) {
        const a = c.alts && c.alts[t] && c.alts[t].a >= 0.99 ? c.alts[t] : c.value;
        v.setValueForMode(mid, { r: a.r, g: a.g, b: a.b, a: 1 });
        if (c.alts && c.alts[t]) { let m = rev.get(t); if (!m) { m = new Map(); rev.set(t, m); } const key = toHex(c.alts[t]);
          if (m.has(key)) m.set(key, null); else m.set(key, v); }
      }
      created.colors.set(c.key, v); report.variables.created++;
    } catch (e) { report.variables.failed++; report.warnings.push(`Variable "${c.name}" failed: ${msg(e)}`); }
  }
  for (const f of toCreateFloats) {
    try {
      const v = trackCreated(figma.variables.createVariable(f.name, collection, 'FLOAT'));
      v.setValueForMode(primaryId, f.value); for (const mid of modeOf.values()) v.setValueForMode(mid, f.value);
      created.floats.set(f.key, v); report.variables.created++;
    } catch (e) { report.variables.failed++; report.warnings.push(`Variable "${f.name}" failed: ${msg(e)}`); }
  }
  return binding;
}

export async function existingCounts(): Promise<{ colorCount: number; floatCount: number; collections: string[] }> {
  const cols = await figma.variables.getLocalVariableCollectionsAsync();
  const vars = await figma.variables.getLocalVariablesAsync();
  return {
    collections: cols.map((c) => c.name),
    colorCount: vars.filter((v) => v.resolvedType === 'COLOR').length,
    floatCount: vars.filter((v) => v.resolvedType === 'FLOAT').length,
  };
}
