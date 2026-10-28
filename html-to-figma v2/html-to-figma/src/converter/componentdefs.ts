import type { ComponentDef, IRNode, RGBA, VariantSpec } from '../shared/types';
import { toHex } from '../utils/color';

export interface Member { node: IRNode; frame: number }
export interface Group { key: string; members: Member[] }

/** Collects the nodes marked by detectComponents(), grouped by component key in document order. */
export function collectGroups(roots: IRNode[]): Group[] {
  const map = new Map<string, Group>();
  roots.forEach((r, frame) => {
    const visit = (n: IRNode) => {
      if (n.component && n.component.key.startsWith('ts-')) return;   // tab-set instances have their own definitions
      if (n.component) { let g = map.get(n.component.key); if (!g) { g = { key: n.component.key, members: [] }; map.set(n.component.key, g); } g.members.push({ node: n, frame }); if (n.component.role === 'instance') return; /* an instance's body is never built; a master's body is, so look inside it */ }
      n.children.forEach(visit);
    };
    visit(r);
  });
  return [...map.values()];
}

const col = (c: RGBA | null | undefined) => (c ? toHex(c) : '-');

/** Everything that makes two structurally identical nodes look different: colors, opacity, shadows, text decoration. */
export function lookOf(n: IRNode): string {
  const out: string[] = [];
  const visit = (x: IRNode) => {
    out.push([col(x.box.bg), col(x.box.borderColor), x.box.opacity, JSON.stringify(x.box.shadows.map((s) => [s.x, s.y, s.blur, s.spread, col(s.color)])), x.box.radius.join(','), x.box.border.join(',')].join('|'));
    if (x.text) out.push([col(x.text.style.color), x.text.style.weight, x.text.style.decoration, x.text.style.size].join('|'));
    x.children.forEach(visit);
  };
  visit(n);
  return out.join('/');
}

export function sameStructure(a: IRNode, b: IRNode): boolean {
  if (a.kind !== b.kind || a.children.length !== b.children.length) return false;
  return a.children.every((c, i) => sameStructure(c, b.children[i]));
}

const title = (s: string) => s.replace(/[-_]+/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase()).trim();

function textRole(n: IRNode): string {
  if (/^h[1-6]$/.test(n.tag)) return 'Title';
  if (n.tag === 'p') return 'Description';
  if (['a', 'button', 'label', 'li', 'span', 'strong', 'b'].includes(n.tag)) return 'Label';
  return 'Text';
}

export function textNames(master: IRNode): string[] {
  const names: string[] = []; const used = new Map<string, number>();
  const visit = (n: IRNode) => {
    if (n.kind === 'text') { const r = textRole(n); const c = (used.get(r) || 0) + 1; used.set(r, c); names.push(c === 1 ? r : `${r} ${c}`); }
    n.children.forEach(visit);
  };
  visit(master);
  return names;
}

/**
 * Builds component definitions: one component per group. Members whose look differs (primary / secondary / disabled
 * buttons ...) become values of a "Variant" property; text layers become TEXT properties. Interaction states are added
 * later by addStates().
 */
const kindSeq = (n: IRNode): string => n.children.map((c) => (c.kind === 'frame' ? 'F' : c.kind[0].toUpperCase())).join('');

export function buildDefs(groups: Group[]): ComponentDef[] {
  const defs: ComponentDef[] = []; const taken = new Map<string, number>(); const families = new Map<string, ComponentDef>();
  for (const g of groups) {
    const master = g.members[0].node;
    const clsName = (master.cls || []).map((c) => (/^(btn|button)([-_]|$)/i.test(c) ? 'Button' : '')).find(Boolean) || (master.cls && master.cls[0] ? title(master.cls[0]) : '');
    const family = master.cls && master.cls[0] ? `${master.tag}|${master.cls[0]}|${kindSeq(master)}` : '';

    // distinct looks, in order of first appearance (capped); first look is "Default"
    const looks: { look: string; rep: IRNode; members: IRNode[] }[] = [];
    for (const m of g.members) {
      const look = lookOf(m.node);
      let l = looks.find((x) => x.look === look);
      if (!l) { if (looks.length >= 6) l = looks[0]; else { l = { look, rep: m.node, members: [] }; looks.push(l); } }
      l.members.push(m.node);
    }
    const common = new Set((master.cls || []).filter((c) => g.members.every((m) => (m.node.cls || []).includes(c))));
    const names = looks.map((l, i) => {
      if (i === 0) return 'Default';
      const uniq = (l.rep.cls || []).filter((c) => !common.has(c) && !looks[0].rep.cls?.includes(c));
      return uniq.length ? title(uniq[0]) : `Variant ${i + 1}`;
    });

    // structurally similar groups of the same kind (same tag + primary class + child kinds) join one component as extra variants
    const into = family ? families.get(family) : undefined;
    if (into) {
      const k = into.variants.filter((v) => v.props.Layout !== undefined || true).length;
      const used = new Set(into.variants.map((v) => v.props.Variant));
      names.forEach((nm, i) => {
        let x = i === 0 ? `Layout ${families.size + k}` : `${nm}`; let n = 2; const base = x;
        while (used.has(x)) x = `${base} ${n++}`; used.add(x); names[i] = x;
      });
      looks.forEach((l, i) => l.members.forEach((m) => { m.component!.key = into.key; m.component!.variant = names[i]; }));
      looks.forEach((l, i) => into.variants.push({ name: `Variant=${names[i]}`, props: { Variant: names[i] }, ir: l.rep }));
      if (!into.variantProps.includes('Variant')) { into.variantProps = ['Variant', ...into.variantProps]; into.variants.forEach((v) => { if (v.props.Variant === undefined) { v.props = { Variant: 'Default', ...v.props }; v.name = `Variant=Default`; } }); }
      into.texts = []; // text counts differ between layouts: copy is edited directly, not through properties
      into.uses = (into.uses || 0) + g.members.length;
      continue;
    }
    const seen = new Set<string>(); names.forEach((nm, i) => { let x = nm, k = 2; while (seen.has(x)) x = `${nm} ${k++}`; seen.add(x); names[i] = x; });
    looks.forEach((l, i) => l.members.forEach((m) => { m.component!.variant = names[i]; }));
    const TAGNAMES: Record<string, string> = { td: 'Table Cell', th: 'Table Header', tr: 'Table Row', li: 'List Item', a: 'Link', button: 'Button', p: 'Paragraph', span: 'Label', img: 'Image' };
    let base = clsName || (master.name && !/^(frame|row \d+)$/i.test(master.name) ? master.name : TAGNAMES[master.tag] || 'Component');
    const n = (taken.get(base) || 0) + 1; taken.set(base, n); if (n > 1) base = `${base} ${n}`;
    const multi = looks.length > 1;
    const variants: VariantSpec[] = looks.map((l, i) => ({ name: multi ? `Variant=${names[i]}` : base, props: (multi ? { Variant: names[i] } : {}) as Record<string, string>, ir: l.rep }));
    const def: ComponentDef = { key: g.key, name: base, texts: textNames(master), variantProps: multi ? ['Variant'] : [], variants, uses: g.members.length };
    defs.push(def); if (family) families.set(family, def);
  }
  return defs;
}

const CATS: [string, RegExp][] = [
  ['Buttons', /(^|[-_\s])(btn|button|cta)([-_\s]|$)/i], ['Badges & Tags', /(badge|chip|tag|pill|status|meta)/i],
  ['Forms', /(input|field|form|select|checkbox|radio|switch|search)/i], ['Navigation', /(^|[-_\s])(nav|menu|tabs?|breadcrumb|pagination|sidebar|toolbar)([-_\s]|$)/i],
  ['Cards', /(card|tile|box|panel|kpi|stat|feature|product)/i], ['Tables', /(^|\s)(table|tr|td|th)(\s|$)|(row|cell|sum-)/i], ['Lists', /(list|li$|entry|item|step)/i],
  ['Sections', /(header|footer|hero|section|block)/i],
];
export function categorize(master: IRNode, def: ComponentDef): string {
  if (def.variantProps.includes('Tab')) return 'Tabs';
  const hay = `${master.tag} ${(master.cls || []).join(' ')} ${master.name}`;
  if (master.tag === 'button' || (master.tag === 'a' && master.children.length === 1 && master.children[0].kind === 'text' && master.box.bg)) return 'Buttons';
  for (const [c, re] of CATS) if (re.test(hay)) return c;
  return master.children.length > 6 ? 'Sections' : 'Components';
}

/** Category + human description for every definition (shown in Figma and on the Components page). */
export function finalizeDefs(defs: ComponentDef[], masters: Map<string, IRNode>): void {
  for (const d of defs) {
    const m = masters.get(d.key) || d.variants[0].ir;
    d.category = categorize(m, d);
    const looks = d.variantProps.includes('Variant') ? [...new Set(d.variants.map((v) => v.props.Variant))] : [];
    const tabs = d.variantProps.includes('Tab') ? d.variants.map((v) => v.props.Tab) : [];
    const states = d.variantProps.includes('State') ? [...new Set(d.variants.map((v) => v.props.State))].filter((x) => x !== 'Default') : [];
    d.description = [
      `${d.name} — ${d.category === 'Components' ? '' : d.category.toLowerCase().replace(/s$/, '').replace(/ & tag$/, '') + ' '}component${d.uses ? `, used ${d.uses}× in the import` : ''}.`,
      `Source: <${m.tag}${m.cls && m.cls.length ? ` class="${m.cls.join(' ')}"` : ''}>.`,
      looks.length > 1 ? `Variants: ${looks.join(', ')}.` : '', tabs.length ? `Tabs: ${tabs.join(', ')} (click a tab in prototype mode).` : '',
      states.length ? `States: ${states.join(', ')} (hover / press in prototype mode).` : '', d.texts.length ? `Text properties: ${d.texts.join(', ')}.` : '',
    ].filter(Boolean).join(' ');
  }
}

/**
 * Adds interaction-state variants (Hover / Active / Focus / Disabled) to a definition.
 * `capture` renders the master element in a state and returns its subtree, or null.
 */
export async function addStates(def: ComponentDef, master: IRNode, capture: (state: 'hover' | 'active' | 'focus' | 'disabled') => IRNode | null): Promise<number> {
  const first = def.variants[0];
  const baseLook = lookOf(first.ir);
  const found: VariantSpec[] = [];
  for (const st of ['hover', 'active', 'focus', 'disabled'] as const) {
    const ir = capture(st);
    if (!ir || !sameStructure(master, ir) || lookOf(ir) === baseLook) continue;
    const State = st[0].toUpperCase() + st.slice(1);
    const appearance = def.variantProps.includes('Variant') ? def.variants[0].props.Variant : '';
    const props: Record<string, string> = appearance ? { Variant: appearance, State } : { State };
    found.push({ name: Object.entries(props).map(([k, v]) => `${k}=${v}`).join(', '), props, ir });
  }
  if (!found.length) return 0;
  // every existing variant gets State=Default; state variants follow
  const withState = def.variants.map((v) => { const props = { ...v.props, State: 'Default' }; return { ...v, props, name: Object.entries(props).map(([k, x]) => `${k}=${x}`).join(', ') }; });
  def.variants = [...withState, ...found];
  if (!def.variantProps.includes('State')) def.variantProps = [...def.variantProps, 'State'];
  return found.length;
}
