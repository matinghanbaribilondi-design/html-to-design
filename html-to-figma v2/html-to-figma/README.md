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

## Status
Implemented: three tabs, dark/light theme, URL/paste/local-file (+CSS/images) sources, frame presets, three conversion modes, layout strategies, font detection with confirmation dialog and manual mappings, color/spacing/radius/font-size variables bound to layers, text styles, optional placeholder Dark mode, component detection with text/image overrides, assets (raster + SVG), progress/cancel/report.

Partial: grid (equal-ish rows only), flex-wrap (as rows), non-uniform margins between siblings (falls back to absolute), inline text runs (flattened to the block's style), `object-position`, shadows (drop only).

Not implemented: library (team) variables, page states that need JavaScript (only static hidden panels), CSS gradients, pseudo-elements, transforms/filters, JS-rendered content, web fonts from files, real dark-theme detection, effect styles.

## Limits you should know
- URL import is a plain `fetch` from the plugin UI, so most sites fail on CORS. Use Paste/Local file, or set your own proxy in Settings (your URLs are then sent to it). Nothing goes to third parties by default.
- Remote images are fetched only if the host allows CORS; failures become gray placeholders and are listed in the report.
- Not yet run inside Figma itself; the Figma API calls are type-checked against `@figma/plugin-typings` only.
