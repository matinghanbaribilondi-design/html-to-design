import type { ImportConfig, IRNode, RGBA, TokenSet } from '../shared/types';
import { applyLayout, LayoutOptions, LayoutStats } from '../layout/infer';
import { detectComponents, ComponentStats } from '../layout/components';
import { extractTokens } from '../variables/tokens';

export interface Analysis { layout: LayoutStats; components: ComponentStats | null; tokens: TokenSet; notes: string[] }

export function layoutOptions(c: ImportConfig): LayoutOptions {
  return {
    strategy: c.layoutStrategy, behavior: c.autoLayoutBehavior, mode: c.sizing === 'flexible' ? 'responsive' : 'visual',
    convertFlexGrid: c.convertFlexGrid, overlays: c.absoluteOverlays, preserveSizing: c.preserveSizing,
  };
}

/** Pure IR pipeline over every imported frame: layout -> components -> tokens. */
export function analyze(roots: IRNode[], c: ImportConfig, cssVars: Record<string, string>, alts?: Record<string, Map<string, RGBA>>, themeOf?: (string | undefined)[]): Analysis {
  const layout: LayoutStats = { auto: 0, none: 0, lowConfidence: 0, syntheticRows: 0, notes: [] };
  for (const r of roots) {
    const s = applyLayout(r, layoutOptions(c));
    layout.auto += s.auto; layout.none += s.none; layout.lowConfidence += s.lowConfidence; layout.syntheticRows += s.syntheticRows;
    layout.notes.push(...s.notes.slice(0, 20));
  }
  const notes = [...new Set(layout.notes)].slice(0, 30);
  let components: ComponentStats | null = null;
  if (c.importType === 'components') {
    // Components are found per color mode: the same structure in Light and Dark is one design (variable modes), not two variants.
    components = { masters: 0, instances: 0 };
    const themes = [...new Set(roots.map((_, i) => themeOf?.[i] ?? ''))];
    themes.forEach((t, ti) => {
      const subset = roots.filter((_, i) => (themeOf?.[i] ?? '') === t);
      const st = detectComponents(subset, 2, ti === 0 ? '' : `t${ti}-`);
      components!.masters += st.masters; components!.instances += st.instances;
    });
    if (!components.masters) notes.push('Components: no repeated identical structures were found, so nothing was converted.');
  }
  const wantFigma = c.variableMode === 'figma';
  const tokens = c.extractTokens
    ? extractTokens(roots, { naming: c.variableNaming, cssVars, minUses: wantFigma ? 1 : 2, alts })
    : { colors: [], floats: [], textStyles: [], effects: [] };
  return { layout, components, tokens, notes };
}
