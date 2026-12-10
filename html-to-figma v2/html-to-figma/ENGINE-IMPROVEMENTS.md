# Engine improvement priorities

## Implemented in this revision

- Deterministic canvas atlas: source page identity/order, numbered Sections, source titles, category grouping, two page sections per shelf, theme columns and viewport rows. Uses actual built frame sizes, with non-overlap tests.
- Per-screen HTML/body attributes preserved in dynamic snapshots and restored before each measurement. Themes applied after restoring page state.
- Fixed text bounding boxes preserved rather than allowing substituted fonts to grow entire Auto Layout chains; Arabic/Persian fallback candidates preferred for recognized Persian font families.
- Ambiguous primary-to-alternate color mappings are left unbound rather than silently applying the wrong theme color. Alternate-color collisions also fall back to direct paint.
- Native layout verification after building each container. In Fixed mode, deviation above 2px restores browser-measured geometry and records a warning. This deliberately retains fewer Auto Layout containers when Figma cannot represent the source accurately.

- Dynamic dialog discovery runs explicit opener controls in the isolated runtime and serializes their actual generated contents. It never clicks confirm/submit controls. Vira now yields 22 distinct screens and 8 dialogs, including support, search, workspace selection and API-key creation. Equivalent route aliases share one saved screen; existing captured dialogs survive deduplication.
- Conservative frame pruning removes only nonvisual single-child div/span wrappers with identical bounds and no interaction, transform or effect.
- Native radial-gradient subset, inset shadows, layer blur and backdrop blur. Unsupported gradient syntax and other CSS filters still require fallback.
- UI adapts the actual Watermelon Deployment Card source: neutral surfaces, orange action, mono metadata, real activity log, fixed action footer and independent content scroll. Initial native height is 700px to fit shorter displays.

## Remaining, in priority order

1. Independent runtime render per page × viewport × theme. CSS reflow alone cannot reproduce JS-dependent responsive charts or JS theme re-rendering.
2. Parameterized routes and a user-reviewable interaction inventory. Navigation space and aliases are now included; explicit-navigation capture has a 48-screen cap and cannot prove every possible application state was found.
3. Exact font availability and glyph coverage; rich text metrics and fallback-font comparison. Editable text with a different font cannot be pixel-identical.
4. More CSS paint fidelity: transforms/rotation, conic gradients, unsupported radial syntax/general filters and non-uniform border paints. Bounding-box approximation alone is insufficient for these.
5. Semantic, per-role theme tokens rather than global color-frequency pairing. Direct paint currently protects appearance when the mapping is ambiguous, but loses some cross-theme variable bindings.
6. Context-specific dialog variants, arbitrary menus/popovers and multi-step states. The new opener discovery captures actual JavaScript dialogs, but a shared opener is captured once; it cannot guarantee all contextual variants.
7. Native Figma benchmarks for components, nested variants, prototypes and larger-file performance, plus visual comparisons at representative zoom levels. The native run documented here validates design + variables, not all output combinations.

See VERIFICATION.md for observed results and limits. A successful import count is not equivalent to complete visual fidelity.


Native verification for this revision reached Done with all 60 Vira frames; the support dialog and its backdrop blur were inspected at 100%. Cancellation and rollback were also exercised. See VERIFICATION.md for exact metrics and unverified modes.


## Source visibility correction after API-page review

Preserve CSS visibility and clipping as the default. Never shorten a grid because it contains a sticky sidebar or expand a scrollport automatically. Hidden desktop br elements no longer create line breaks. Runtime snapshots settle actual entrance animations without revealing unrelated hidden UI and preserve form property state. Native form controls and replacement-font single-line fitting improve fidelity. See VERIFICATION.md for the paired API output and test limits.


## Dialog-state presentation and readable scope selection

Separate pages from dialog states in the UI, use draft/apply selection with source previews, and preserve owner-page context. Capture dialog viewport states at viewport height or isolate their content panels. Preserve inline margins and baseline shifts in separate editable nodes when text ranges cannot represent them. Finite ScrollTrigger entrances settle without exposing unrelated paused UI. See VERIFICATION.md for tests and the native-validation boundary.
