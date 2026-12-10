# HTML to Figma

Figma plugin that turns HTML/CSS into native, editable Figma layers (frames, text, images, SVG vectors, Auto Layout, Variables, text styles, components).

## Install & run
```bash
npm install
npm run build          # -> dist/code.js + dist/ui.html
npm run dev            # rebuild on change
npm run typecheck && npm test
npm run test:browser   # real Chromium integration test (needs python3 + playwright)
```
In Figma desktop: **Plugins → Development → Import plugin from manifest…** → select `manifest.json`.
Before publishing, replace the placeholder `id` in `manifest.json`.

## How it works
1. **UI iframe** loads the HTML into a hidden, script-less sandboxed iframe (`allow-same-origin` only) and reads real computed styles and bounding boxes (`src/parser`). The Figma main thread has no DOM, so measuring happens here.
2. The DOM becomes an **intermediate representation** (`src/shared/types.ts`).
3. `src/layout` infers Auto Layout from measured geometry (direction, gap, padding, alignment, SPACE_BETWEEN), verifies it by simulating Figma's placement, and falls back to absolute positions if it can't match within tolerance. Grids / wrapped flex become stacked row frames. Absolute elements stay out of flow. Repeated identical structures become components.
4. `src/variables` extracts and deduplicates tokens; `src/fonts` maps CSS weights to Figma styles.
5. The **main thread** (`src/main`) validates messages and builds native nodes, variables and styles, with progress and cancel.

## v0.2 changes
- Two-step flow: **Analyze** (detects pages, themes) -> choose pages / sizes / output -> **Import**.
- **Pages**: panels/tabs that are hidden until a nav item is clicked are detected and imported as separate frames.
- **Themes**: dark/light detected from `prefers-color-scheme`, `.dark/.light` classes or `data-theme`; both become variable modes (values paired node-by-node); optional extra frames for the other theme.
- **Responsive**: any number of sizes (presets + custom width/height); each is re-rendered so media queries apply.
- **Import type**: Design only / Design + components (global detection across pages and sizes).
- **Variables**: From HTML / From this file (local variables, matched by value) / Both (reuse, create only missing).
- Searchable font picker; per-node error isolation in the builder; single reusable preview iframe + cached styles for speed.
- Tests: `npm test`, `npm run test:browser` (extractor, pages, themes on the UI prototype), `python3 tests/browser/ui_smoke.py`.

## v0.3 changes
- **Modals / popups**: hidden dialogs (`dialog`, `[role=dialog]`, `.modal`, `.popup`, `.drawer`, …) are opened (state classes / `open` / inline display) and imported as extra frames over their page.
- **Prototype page**: tabs/nav items -> pages, buttons -> modals, close buttons -> Back, inferred from `href="#id"`, `data-tab/page/target/modal`, `aria-controls`, inline `onclick` text and nav labels. Output: "Prototype" (design only, instances detached) or "Prototype (components)".
- **Components**: matching ignores colors/opacity/background images (applied as instance overrides), 8px size buckets, global across pages/sizes/modals. Masters go to a **Components** page and an instance is left in place; failures keep the frame and are reported.
- **Styles** (text / color / effect): Off / use this file's / create new / both.
- **URL import**: requests go through the plugin main thread (no browser CORS), then fall back to a direct fetch; linked CSS and images use the same path. Clear error messages (HTTP status, login/bot blocks).

## v0.4 changes
- **Staged flow**: Source -> Options -> Analyze/Review -> Generate -> Done. After generating you can *Generate again*, *Edit options* or start a *New source* without closing the plugin (the preview session stays open).
- **Color modes**: every detected theme (prefers-color-scheme, `.dark/.light`, `[data-theme=x]`, any number) is selectable and imported as complete frames; colors become variable modes and alt-theme frames get the matching explicit mode.
- **Components**: properties and variants. Text layers -> TEXT properties; differently colored members -> `Variant` property (named from CSS classes); `:hover/:active/:focus/:disabled` rules are emulated in the preview and captured as `State` variants with hover/press prototype reactions. Per color mode; nested components allowed; page-sized containers are never components. Components are listed in Review with checkboxes.
- **Prototype**: links are paired with Figma nodes by structure (not node ids), so tabs/nav/buttons inside components are wired too.
- **URL import**: errors now show the real reason; requests go through the plugin main thread.
- opacity:0 elements are imported visible (option in Settings).

## v0.5 changes
- **Large files**: the HTML size limit is now 80 MB (saved pages with inlined images/fonts, e.g. a 20 MB Digikala page). A single local file is read without extra parsing. Node limit 6000.
- **Inner tab groups** (e.g. phase blocks with "base / full" tabs) are no longer imported as separate full-page frames. With "Design + components" each tab group becomes one component with a `Tab` variant per tab; clicking a tab inside the component switches variant (CHANGE_TO reactions defined inside the component, so every instance works).
- **Fewer, better components**: only visual or rich blocks, page-sized containers excluded, top 40 by uses x richness, similar structures (same tag + class + child kinds) merged into one component with variants, nested components allowed.
- **Components page**: organised in Figma Sections by category (Buttons, Cards, Navigation, Forms, Badges & Tags, Tables, Lists, Sections, Tabs), each component captioned with a name and description (also set as the Figma component description).
- **Layout fixes**: fixed viewport height (vh units no longer grow with the page - this caused huge dark frames), pinned `position: sticky` scroll regions collapsed, inner scroll containers expanded, finite CSS animations jump to their end state, infinite ones rest, `opacity:0` reveal elements shown (stacked slides left alone), z-index paint order respected, absolute backgrounds stay behind the text they sit under, decorative cursor/loader elements skipped.
- **Run the page's JavaScript (opt-in)**: isolated sandbox (no same-origin), scroll reveals triggered, result captured as static HTML. Tested: Morrow Coffee 179 -> 289 nodes (product grid appears).
- Color modes: false positives like `.dark-strip` no longer count; brand themes (e.g. `data-dds-theme="shop"`) are listed but off by default.

## v0.6 changes (Digikala / Morrow fixes)
- **Images**: Figma only accepts PNG/JPEG/GIF up to 4096 px. WebP/AVIF/BMP and oversized images are re-encoded to PNG in the UI (the saved Digikala page has 178 WebP images - only the JPEGs used to import). Lazy-loading is disabled in the preview.
- **Icons**: inline SVG now bakes computed fill/stroke, inlines `<use href="#sprite">` symbols and copies referenced gradients/clip paths; CSS `mask-image` icons are drawn from the SVG and tinted with the element's color; SVG CSS backgrounds are drawn as icons.
- **Text**: inline bold/colored/smaller spans become real text ranges; `-webkit-line-clamp` / ellipsis becomes Figma truncation with max lines (no more overlapping prices); single-line RTL/centered text keeps its anchored edge when the fallback font changes its width.
- Tests: `tests/browser/ui_file.py <file>` runs a big saved page through the real UI.

## v0.7 changes (Morrow follow-up)
- **`<noscript>` fallbacks are removed**: the "please enable JavaScript" block pushed every Morrow page down by 26 px, so the header nav sat on the light page background instead of over the hero.
- **No more fake reveals**: elements waiting for a scroll/JS reveal are made visible only by the layout-preparation step, which leaves stacked alternates (story steps) hidden. The old second reveal made all three story steps overlap.
- **Off-canvas drawers** (cart drawer parked with `transform`) are no longer dropped outside the frame; they are detected as an overlay ("Cart") you can import as its own frame.
- **Gradients**: CSS `linear-gradient()` (angle, `to` directions, stops, several layers with images) becomes Figma gradient fills. **Pseudo-elements**: absolutely positioned `::before/::after` boxes (scrims, bars, quote marks) become frames.
- Arrow glyphs (↗) get a text-presentation selector so Figma does not substitute the blue emoji box.
- **JavaScript hint**: when empty containers are filled by the page's scripts (e.g. the product grid), the Options step says so and offers "Load again with JavaScript".

## v0.6 changes (Digikala / Morrow fixes)
- **Images**: Figma only accepts PNG/JPEG/GIF up to 4096 px. WebP/AVIF/BMP and oversized images are now re-encoded to PNG in the plugin UI (the saved Digikala page has 171 WebP/PNG images; before, only the JPEGs arrived). `loading="lazy"` is removed so lazy images load.
- **Icons**: `mask-image` icons (147 on Digikala) are drawn from their SVG and tinted with the element's color; SVG backgrounds are drawn; inline `<svg>` with `<use href="#sprite-id">` (Morrow) are inlined from the sprite; computed fill/stroke are baked in so CSS-styled icons keep their colors; referenced gradients/clip paths are copied.
- **Text**: inline bold/colored/smaller spans are kept as text ranges (no more flattening); `-webkit-line-clamp` and single-line ellipsis become Figma truncation with max lines (stops long titles overlapping prices); hugging single-line text keeps its anchored edge for RTL/centered text.
- Paint order: absolute backgrounds stay behind the text they sit under; z-index respected.

## Current validation and remaining scope

The importer supports optional components, new or existing local styles and variables, detected hidden panels, dialogs and color themes. Auto Layout is inferred from measured geometry; unsupported arrangements retain absolute placement to avoid corrupting the design. It does not guarantee every HTML document or every hidden application route.

### CSS motion prototype capture

Enable **Capture CSS animations** and select a prototype output. The importer samples one CSS animation cycle at three points, imports editable layers for each sample and connects them with timed Smart Animate transitions. Looping CSS animations repeat. Each capture has its own prototype starting point. Hover/press component states and tab variants also use Smart Animate; dialogs use overlay open/close actions.

This is an approximation: CSS easing, multiple animations with different durations, intermediate keyframes, filters, pseudo-element animation and JavaScript/scroll timelines are not reproduced exactly. External application state, authenticated routes and routes not present in the source HTML cannot be discovered reliably from static HTML. No native Figma Motion styles are created by this implementation.

### Verification

```sh
pnpm install
pnpm exec playwright install chromium
pnpm run typecheck
pnpm test
pnpm run test:browser
```

For an installed Chrome browser, set `H2F_BROWSER_CHANNEL=chrome` before running browser tests. Browser regression tests cover CSS animation geometry, page/modal/theme detection, hidden state restoration and the UI source/review/import payload. Legacy Python scripts are retained under `test:browser:legacy`; some need external fixtures and Linux paths.

Build output is `dist/code.js` and `dist/ui.html`. Import `manifest.json` as a development plugin in Figma. Actual Figma rendering, variable mode behavior, component fidelity and prototype playback still require validation inside Figma.

### Next acceptance work

- Expand fixtures for complex grids, RTL typography, nested tabs/modals and theme-dependent DOM structures.
- Preserve semantic color roles when one source color maps to multiple colors in another theme.
- Improve cross-theme reuse of existing variable collections and aliases.
- Extend animation capture to richer keyframe timelines and report unsupported effects precisely.
- Compare editable output, geometry and responsive behavior against a shared HTML benchmark set before making competitor quality claims.

## Vira import fix and interface redesign

The interface adapts the actual [Watermelon Deployment Card](https://ui.watermelon.sh/animated-components/deployment-card) source to the plugin's local HTML UI: neutral surfaces, orange actions, mono metadata and real import activity. The original source and attribution are in references/. Both themes, settings, variables, review and the pinned action footer share the same palette. No remote UI scripts are loaded.

- Drag one HTML file and optional CSS/images/fonts onto the plugin, or use Browse files. Remove individual files from the selected list. HTML size is limited to 80 MB; multiple HTML documents in a single drop are rejected.
- JavaScript rendering is enabled initially so empty application shells such as Vira can produce their content. Disabling it for an empty shell stops the import with an actionable message rather than importing only a skip link.
- **Capture app screens & dialogs** traverses explicit navigation and recognized dialog openers in the isolated preview, with a 48-screen and 16-dialog cap. It captures generated dialog contents, preserves opener targets and deduplicates equivalent route aliases. Confirm/submit actions are excluded. Routes absent from navigation, login-protected content, network-dependent states and contextual/multistep dialog variants are not guaranteed.
- The preview tolerates same-document History API restrictions in its opaque sandbox while keeping same-origin access disabled. Host navigation is never granted.

Vira regression (uses your local fixture; the source HTML is not copied into this repository):

```sh
node tests/browser/vira.mjs "C:/Users/LENOVO/Downloads/Vira-All-in-One.html"
```

Measured browser result: static input 2 nodes; rendered landing 294 extracted nodes; final two-theme payload 298 nodes and 119 text layers per theme at 1440 × 4418. Capture found 22 distinct screens and 8 generated dialogs, producing 60 theme frame specifications. These are browser/parser measurements, not a claim of verified pixel fidelity in Figma.

## Desktop transport regression

Figma Desktop wraps the UI in multiple sandbox frames. Host messages are accepted from ancestor windows (and native null-source relays); messages from child page previews are rejected. A direct-parent-only check dropped progress and completion messages even after layers were created. `tests/bridge.test.ts` covers the ancestor chain, and the browser regression now verifies `IMPORT_COMPLETE -> Done` with enabled controls, rather than stopping at payload generation.

Linked-screen capture is enabled initially. Its 90-second budget allows for background iframe timer throttling in Desktop; individual captures report their screen count and title. Single-page rendering retains its 25-second budget.


## Preserve source visibility

Imports preserve source scrollports, clipping and hidden UI by default, including CSS-hidden line breaks and offscreen skip links. The opacity:0 reveal option is opt-in. Runtime entrance animations settle separately from persistent hidden states. Native checkbox/radio controls and select arrows are editable; dynamic form values are serialized with the snapshot. Fixed single-line replacement text is fitted to source width to avoid unexpected wrapping. Original fonts are still required for identical typography.

Focused Vira API catalog regression:

```sh
node tests/browser/api-catalog.mjs "C:/Users/LENOVO/Downloads/Vira-All-in-One.html"
```


## Choose pages and dialog states

Pages and dialogs use separate scope cards. Choose pages / Choose dialogs opens a searchable picker with owner-page details and a script-disabled source preview. Changes are staged until Apply selection; Cancel and Escape discard the draft. Select results and Clear results affect only the current search, preserving hidden search matches.

Dialog output has two explicit modes: Page + dialog captures the source viewport (900px by default), while Dialog only imports the measured panel. Closed states in the base pages are preserved. Inline spacing around styled units is retained. The selection UI uses one scroll surface rather than nested scroll lists; font menus open outside clipped panels.
