// Shared contracts between UI (iframe) and plugin main thread.

export interface RGBA { r: number; g: number; b: number; a: number } // 0..1
export interface Rect { x: number; y: number; w: number; h: number } // relative to parent border box
export type Dir = 'HORIZONTAL' | 'VERTICAL';
export type Align = 'MIN' | 'CENTER' | 'MAX';

export interface LayoutInfo {
  mode: 'AUTO' | 'NONE';
  dir: Dir;
  gap: number;
  pad: [number, number, number, number]; // top, right, bottom, left (Figma semantics: includes CSS border)
  main: Align | 'SPACE_BETWEEN';
  cross: Align;
  confidence: 'high' | 'medium' | 'low';
  deviation: number; // max px difference between simulated and source geometry
  hug: boolean;
  reason?: string;
}

export interface Shadow { x: number; y: number; blur: number; spread: number; color: RGBA; inset?: boolean }

export type BgLayer =
  | { kind: 'image'; src: string; scale: 'FILL' | 'FIT' | 'TILE' }
  | { kind: 'radial'; center: [number, number]; radius: [number, number]; stops: { pos: number; color: RGBA }[] }
  | { kind: 'linear'; angle: number; stops: { pos: number; color: RGBA }[] };

export interface BoxStyle {
  blur?: number; backdropBlur?: number;
  layers?: BgLayer[]; // CSS background layers, top first (images and linear gradients)
  bg: RGBA | null;
  bgImage: { src: string; scale: 'FILL' | 'FIT' | 'TILE' } | null;
  opacity: number;
  border: [number, number, number, number];
  borderColor: RGBA | null;
  radius: [number, number, number, number]; // tl, tr, br, bl
  shadows: Shadow[];
  clip: boolean;
  mask?: { src: string }; // CSS mask-image icon: the (svg) mask is tinted with the background color
}

export interface LayoutHints {
  display: string;
  flexDirection: string;
  justify: string;
  align: string;
  wrap: boolean;
  grow: number;
  position: string;
}

export interface TextStyle {
  family: string;
  stack: string[];
  size: number;
  weight: number;
  italic: boolean;
  lineHeight: number | null;
  letterSpacing: number;
  align: 'LEFT' | 'CENTER' | 'RIGHT' | 'JUSTIFIED';
  decoration: 'NONE' | 'UNDERLINE' | 'STRIKETHROUGH';
  color: RGBA;
}

export interface TextRun { s: number; e: number; style: TextStyle } // inline style ranges (bold, colored, smaller ...)

export interface IRNode {
  id: string;
  kind: 'frame' | 'text' | 'image' | 'svg';
  name: string;
  tag: string;
  cls?: string[]; // source CSS classes (used to name component variants)
  rect: Rect;
  box: BoxStyle;
  hints: LayoutHints;
  text?: { content: string; style: TextStyle; multiline: boolean; lineCount?: number; clamp?: number; runs?: TextRun[] };
  src?: string;
  fit?: 'FILL' | 'FIT';
  svg?: string;
  children: IRNode[];
  layout?: LayoutInfo;
  absolute?: boolean;
  z?: number; // CSS z-index of a positioned element (used to order overlapping siblings)
  synthetic?: boolean;
  fill?: { h: boolean; v: boolean };
  link?: { kind: 'page' | 'overlay' | 'close' | 'variant'; target?: string }; // prototype interaction found in the source
  component?: { key: string; role: 'master' | 'instance'; variant?: string };
}

export type AssetPayload =
  | { kind: 'raster'; bytes: Uint8Array }
  | { kind: 'svg'; svg: string }
  | { kind: 'error'; message: string };

// ---- Tokens ----
export interface ColorToken {
  key: string; value: RGBA; role: 'background' | 'text' | 'border';
  name: string; uses: number; origin: 'source' | 'inferred'; sourceName?: string;
  alts?: Record<string, RGBA>; // value in every other theme (by theme name), when detected
}
export interface FloatToken {
  key: string; // e.g. spacing:16
  kind: 'spacing' | 'radius' | 'fontSize'; value: number; name: string; uses: number;
}
export interface TextStyleToken {
  key: string; family: string; size: number; weight: number; italic: boolean;
  lineHeight: number | null; letterSpacing: number; decoration: TextStyle['decoration'];
  name: string; uses: number;
}
export interface EffectToken { key: string; shadows: Shadow[]; name: string; uses: number }
export interface TokenSet { colors: ColorToken[]; floats: FloatToken[]; textStyles: TextStyleToken[]; effects: EffectToken[] }

// ---- Config ----
export interface SizeSpec { w: number; h?: number; label?: string }
export type VariableMode = 'html' | 'figma' | 'both';
export type StyleMode = 'off' | 'figma' | 'create' | 'both';
export type PrototypeMode = 'off' | 'flat' | 'components';

export interface ImportConfig {
  source: 'url' | 'html' | 'file';
  importType: 'design' | 'components';
  sizing: 'fixed' | 'flexible';
  sizes: SizeSpec[];
  pages: string[]; // page ids to import ([] = all detected)
  overlays: string[]; // modal / popup ids to import
  overlayPresentation?: 'viewport' | 'panel';
  prototype: PrototypeMode;
  styleMode: StyleMode;
  layoutStrategy: 'auto' | 'hybrid' | 'absolute';
  autoLayoutBehavior: 'smart' | 'strict' | 'hybrid';
  convertFlexGrid: boolean;
  preserveSizing: boolean;
  absoluteOverlays: boolean;
  naming: 'semantic' | 'original' | 'descriptive';
  includeAssets: boolean;
  extractTokens: boolean;
  variableMode: VariableMode;
  themes: string[]; // theme names to import as full frames (the first detected is the page's default look)
  createColorVariables: boolean;
  createSpacingVariables: boolean;
  collectionName: string;
  variableNaming: 'semantic' | 'css' | 'source';
  askFont: boolean;
  fallbackFont: string;
  proxyTemplate: string;
  revealHidden: boolean;
  runScripts: boolean;
  captureMotion?: boolean;
}

/** One variant of a component (an appearance and/or an interaction state). */
export interface VariantSpec { name: string; props: Record<string, string>; ir: IRNode }
export interface ComponentDef {
  key: string; name: string;
  texts: string[];        // component TEXT property names, one per text layer in document order
  variantProps: string[]; // variant property names, e.g. ['Variant', 'State']
  variants: VariantSpec[];
  category?: string;     // Components-page section: Buttons, Cards, Navigation …
  description?: string;  // shown in Figma's component description and next to the component
  uses?: number;
}

export interface FrameSpec { group?: string; order?: number; sourceRoute?: string; motion?: { group: string; index: number; duration: number; loop: boolean }; name: string; theme?: string; page: string; pageId: string; overlayId?: string; ownerPageId?: string; width: number; ir: IRNode }

export interface ImportPayload {
  frames: FrameSpec[];
  assets: Record<string, AssetPayload>;
  config: ImportConfig;
  fontMap: Record<string, string>;
  tokens: TokenSet;
  themes: { primary: string; all: string[] } | null;
  components: ComponentDef[];
  warnings: string[];
}

export interface ImportReport {
  counts: { frames: number; texts: number; images: number; svgs: number; autoLayouts: number; components: number; instances: number };
  variables: { created: number; bound: number; reused: number; failed: number; modes: string[] };
  textStyles: number;
  styles: { created: number; applied: number; reused: number };
  prototype: { frames: number; links: number; found: number; page: string };
  fonts: { source: string; target: string; count: number; reason: string }[];
  warnings: string[];
  cancelled: boolean;
  rootIds: string[];
  durationMs: number;
}

// ---- Messaging ----
export type UIToMain =
  | { type: 'GET_AVAILABLE_FONTS' }
  | { type: 'GET_VARIABLES' }
  | { type: 'START_IMPORT'; requestId: string; payload: ImportPayload }
  | { type: 'FETCH_REQUEST'; id: string; url: string; as: 'text' | 'bytes' }
  | { type: 'CANCEL_IMPORT'; requestId: string };

export type MainToUI =
  | { type: 'AVAILABLE_FONTS'; fonts: Record<string, string[]> }
  | { type: 'VARIABLES_INFO'; collections: string[]; colorCount: number; floatCount: number }
  | { type: 'IMPORT_PROGRESS'; requestId: string; stage: string; done: number; total: number }
  | { type: 'IMPORT_COMPLETE'; requestId: string; report: ImportReport }
  | { type: 'IMPORT_ERROR'; requestId: string; message: string }
  | { type: 'FETCH_RESPONSE'; id: string; ok: boolean; status: number; finalUrl: string; text?: string; bytes?: Uint8Array; error?: string };

export const LIMITS = { maxNodes: 6000, maxHtmlBytes: 80_000_000, maxAssetBytes: 10_000_000 };
