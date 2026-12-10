# Figma Desktop verification — 2026-11-14

Source: user-provided Vira-All-in-One.html (not copied into the repository).
Destination: research (Copy), Page 3, page node 2013:3155.
Method: native Figma Desktop UI, running the built development plugin; no simulated Figma API.

Observed completion:

- 19 detected app screens, Dark and Light, 38 created canvas frames.
- 4,988 frames, 3,470 text layers, 1,048 SVG conversions; no downloaded raster images.
- 4,089 Auto Layout frames.
- 81 variables created, 25,924 bindings, Dark/Light modes.
- 227.6 seconds for native layer construction.
- UI reached Done, displayed "Done — 38 frame(s) created", and enabled Generate again, Edit options and New source.

This run used Design only, HTML variables, styles off, prototype off. It validates multiframe construction and the complete host-message/UI lifecycle; it does not validate every component/prototype configuration or pixel-perfect font substitution. Unavailable source fonts were mapped to Inter. The importer reported 189 notes/limitations.

Fixes verified:

- Accept host messages across the actual ancestor iframe chain, rather than only the immediate parent. Child preview sources remain rejected.
- Enable linked-screen capture by default.
- Allow 90 seconds for linked-screen capture in Desktop and report each captured screen; the original 25-second budget timed out in the actual app.
- Report current/total frame counts during layer construction.

Automated verification: TypeScript check, 26 unit tests, browser import regression including native null-source completion -> Done and enabled controls. Earlier tests that ended at START_IMPORT payload generation were insufficient to prove native completion.

An earlier native trial was interrupted by rebuilding dist during the run (development auto-reload). The completed run above used frozen build artifacts on a separate page. Existing user outputs were not deleted. Figma displayed an offline/local-unsaved-changes notice; cloud synchronization was not verified.

## Accuracy and canvas-atlas revision — native Desktop run

Destination: research (Copy), Page 4 (page node 2016:15416). Previous output on Page 3 was retained for comparison.

Observed native result: Done; 38 root frames in 19 numbered page Sections, packed in two-section shelves, with Light and Dark beside one another. Source groups are Public website, Customer workspace and Administration. Section/frame names include the source page title; frame names also include viewport width and mode. Source IDs, rather than titles, define page identity.

Actual construction: 233.0 seconds; 4,988 frames, 3,470 texts, 1,048 SVG conversions, 3,823 Auto Layout frames, 81 variables, 23,258 variable bindings. The run used Design only, HTML variables, styles off, prototype off. Persian fallback selected Vazirmatn. UI returned to Done with enabled controls.

New checks: preserve per-screen body/html attributes; restore body-dependent computed styles; keep fixed-import text bounds; reject ambiguous theme-color aliases; verify actual native Auto Layout geometry and restore measured positions if deviation exceeds 2px in Fixed mode. Unsupported effects and missing fonts still prevent a universal pixel-perfect claim.

Automated checks: TypeScript passed; 30 unit tests passed; browser regressions passed (including independent body classes/colors per captured page, host completion delivery and motion capture); Vira browser test passed for 19 screens and 38 frame specifications.


## Dynamic dialogs, paints and Deployment Card UI revision

Automated checks: TypeScript passed; 30 unit tests passed; browser regressions passed, including actual dynamic dialog contents, exclusion of confirm actions, original base-screen preservation, radial-gradient parameters, inset shadows, backdrop blur and conservative wrapper pruning. Vira browser analysis found 22 distinct screens and all 8 generated dialogs, producing 60 Dark/Light frame specifications. Drag/drop was exercised with a real DataTransfer/File event. UI checks passed at 380px and 500px widths, both themes and all three tabs, with the source action visible at 700px height.

Native paint probe: tests/fixtures/native-paints.html imported into the QA page in 0.7 seconds. A blue linear-gradient fill remained visible above a red base fill. A radial gradient showed the expected blue center/yellow edge and native green inner shadow. This directly checked the paint stacking order; no speculative reversal was applied. The native properties panel showed Radial and Inner shadow. The initially suspected stacking issue was not reproduced.

Native cancellation: a 60-frame test was cancelled at frame 8; UI reached Import cancelled, enabled retry/options/new-source controls and removed the partially constructed output from the QA page. No rebuild was used to interrupt that run.

Final full native run: Done, 60 root frames (22 screens + 8 dialogs, both themes), 8,680 frames, 6,152 text layers, 1,890 SVG conversions, 6,601 Auto Layout frames, 82 variables and 40,411 bindings. Native construction took 503.4 seconds. Design only, HTML variables, styles off, prototype off. The complete run used frozen build artifacts. The final UI-only compact-spacing build retained an identical SHA-256 hash for dist/code.js.

At 100% zoom, the Light support modal was visually inspected in native Figma: actual heading, subject field, textarea/placeholder, security notice, close and submit buttons, and backdrop blur were visible. The selected heading node is 2019:48976. The review still reported 360 notes/limitations, primarily substitutions, unsupported paint/transform approximations and parser notes; the visible report contained no native node-build failure. This is a targeted visual check and a complete construction check, not a claim that every frame is pixel-perfect. Components and prototype modes were not exercised in this native run.

Source fonts Estedad, Instrument and Bricolage were unavailable; Vazirmatn/Inter replacements were used. Some CSS gradients and transforms remain approximated/unsupported. Shared modal openers are captured once; contextual/multistep variants are not fully enumerated.

 The QA page is Vira · Dialog & fidelity QA (page 2019:27696), with the paint probe retained as a separate Section. Existing outputs on Page 3 and Page 4 were retained.


## API catalog visibility and fidelity correction

User reference: section 2019:52778. Its old output had a 1275px root and a 1438px catalog child, so later rows overflowed the frame and crossed the footer. The sticky-region heuristic had reduced the entire grid to the sidebar height. That heuristic and automatic scrollport expansion were removed. Source clipping, max-height and sticky layout now remain intact.

Other root causes and fixes:
- A CSS-hidden desktop br was still collected as a newline, producing a two-line title in a one-line heading. Inline text collection now checks visibility before handling br.
- Offscreen skip links, opacity:0 controls and paused hidden states stay hidden by default. Revealing opacity:0 is an explicit option. The fake IntersectionObserver that reported every observed element as visible was removed.
- Actual finite entrance animations settle before runtime serialization. Paused/infinite animations are not force-finished. CSS motion identity remains available for prototype sampling.
- Dynamic form values, checked states and selected options survive snapshot serialization.
- Native checkbox/radio appearance and select arrows are represented by editable frames/vectors. Custom appearance:none controls retain their own CSS treatment.
- Fixed single-line text with a wider replacement font is fitted to its measured source width, preventing unintended breaks in model names, prices and wordmarks. Fitted font sizes remain unbound. Rich text and soft-wrapped paragraphs do not use this fitting shortcut.
- Fractional source spacing/typography values no longer round up to match integer variables.

Verification: TypeScript passed; 31 unit tests passed; browser regressions passed for source visibility, hidden desktop br, unchanged sticky-grid height, scrollport clipping, paused/active entrance states, form serialization/native controls and motion capture. The real Vira API catalog regression passed in both themes with the footer below all rows and no revealed skip link.

Corrected output: API fidelity page 2021:52799, section 2028:2; Light root 2026:2 and Dark root 2027:2. Both roots are 1440 × 2083; their heading is one line with 52.7px bounds, root clipping is enabled and each has all four native filter checkboxes. Each theme contains 196 frames, 160 text layers, 37 SVG conversions and 156 Auto Layout frames. Full paired screenshot was inspected against the HTML. The original user-reported output remains unchanged for comparison.

The verification uses the actual parser/UI-generated payload and the plugin's actual Builder through Figma MCP, with variables/styles/components disabled for this focused visual check. Temporary text probes and the initial intermediate Light output were removed. Source fonts are still substituted with Vazirmatn/Inter; fitted text improves geometry but is not identical typography. This is not a universal pixel-perfect claim or a new complete native test of every project page.


## Scope picker, typography and dialog presentation revision — 2026-11-15

UI: replace the inline page/dialog checklists with two distinct scope cards and a native modal picker. The picker has one scrolling list, searchable titles and owner-page metadata, staged selection with Apply/Cancel, select/clear search results, visible empty state, source previews, focus isolation and Escape handling. Titles use 13px type with bidi isolation; form/description/action typography uses 12–13px. Page states and extra opened-dialog states have different labels and visual treatment. Font search uses a positioned native popover to escape panel clipping and choose space above/below the field.

Output: Page + dialog is a clipped viewport-height frame (default 900px), rather than a full-page-height duplicate or a stretched backdrop. Dialog only isolates the measured content panel and filters asset references to that panel. Base-page hidden states remain unchanged. Inline elements with margins/padding/baseline offsets are not flattened into one rich-text range, retaining visible unit and superscript spacing.

An actual Vira regression initially exposed missing scroll-triggered content. Finite entrance tweens controlled by ScrollTrigger now settle even when paused by the scroll controller; ordinary paused UI states remain hidden. The re-run passed: rendered landing 298 nodes; 22 screens and 8 actual dialogs; complete 60-frame two-theme analysis. Counts are parser/payload checks, not native fidelity scores.

Verification: TypeScript passed; 31 unit tests passed; browser regressions passed including preserved inline-unit spacing and paused-vs-scroll-triggered entrance distinction. tests/browser/selection.mjs passed draft/cancel/apply, search, keyboard/focus, real source preview, 380/500px widths in both themes, viewport cropping and panel-only content. tests/browser/api-catalog.mjs passed both API themes. tests/browser/vira-ui.mjs passed with the real Vira fixture; screenshots show actual Persian titles, owner pages and support-dialog preview. Font-popup bounds/keyboard were checked in tests/browser/ui-layout.mjs. This revision was verified in Chromium; a new Figma Desktop layer-construction run was not performed.
