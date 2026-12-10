"use strict";
(() => {
  var __defProp = Object.defineProperty;
  var __defProps = Object.defineProperties;
  var __getOwnPropDescs = Object.getOwnPropertyDescriptors;
  var __getOwnPropSymbols = Object.getOwnPropertySymbols;
  var __hasOwnProp = Object.prototype.hasOwnProperty;
  var __propIsEnum = Object.prototype.propertyIsEnumerable;
  var __defNormalProp = (obj, key, value) => key in obj ? __defProp(obj, key, { enumerable: true, configurable: true, writable: true, value }) : obj[key] = value;
  var __spreadValues = (a, b) => {
    for (var prop in b || (b = {}))
      if (__hasOwnProp.call(b, prop))
        __defNormalProp(a, prop, b[prop]);
    if (__getOwnPropSymbols)
      for (var prop of __getOwnPropSymbols(b)) {
        if (__propIsEnum.call(b, prop))
          __defNormalProp(a, prop, b[prop]);
      }
    return a;
  };
  var __spreadProps = (a, b) => __defProps(a, __getOwnPropDescs(b));

  // src/main/board.ts
  var clean = (s) => s.replace(/[\u0000-\u001f]/g, " ").replace(/\s+/g, " ").trim();
  function planBoard(items) {
    const themes = [...new Set(items.map((i) => i.spec.theme || "Default"))];
    themes.sort((a, b) => a === "Light" ? -1 : b === "Light" ? 1 : a === "Dark" ? -1 : b === "Dark" ? 1 : 0);
    const groups = /* @__PURE__ */ new Map();
    items.forEach((item, index) => {
      const key = `${item.spec.group || "Pages"}|${item.spec.pageId}`;
      const list = groups.get(key) || [];
      list.push({ index, item });
      groups.set(key, list);
    });
    const rank = { "Public website": 0, "Customer workspace": 1, "Administration": 2 };
    const pages = [...groups.values()].sort((a, b) => {
      var _a, _b, _c, _d;
      return ((_a = rank[a[0].item.spec.group || "Pages"]) != null ? _a : 3) - ((_b = rank[b[0].item.spec.group || "Pages"]) != null ? _b : 3) || ((_c = a[0].item.spec.order) != null ? _c : a[0].index) - ((_d = b[0].item.spec.order) != null ? _d : b[0].index);
    });
    const sections = [];
    pages.forEach((entries, order) => {
      const spec = entries[0].item.spec, number = String(order + 1).padStart(2, "0");
      const widths = [...new Set(entries.map((e) => e.item.spec.width))].sort((a, b) => b - a);
      const columnWidths = themes.map((t) => Math.max(0, ...entries.filter((e) => (e.item.spec.theme || "Default") === t).map((e) => e.item.width)));
      const cells = [];
      let y2 = 80;
      for (const width of widths) {
        const states = [...new Set(entries.filter((e) => e.item.spec.width === width).map((e) => e.item.spec.overlayId || (e.item.spec.motion ? `motion-${e.item.spec.motion.index}` : "base")))];
        for (const state of states) {
          let x = 64, rowH = 0;
          themes.forEach((theme, col) => {
            const matches = entries.filter((e) => e.item.spec.width === width && (e.item.spec.theme || "Default") === theme && (e.item.spec.overlayId || (e.item.spec.motion ? `motion-${e.item.spec.motion.index}` : "base")) === state);
            for (const e of matches) {
              const label = e.item.spec.overlayId || e.item.spec.motion ? clean(e.item.spec.name) : clean(spec.page);
              cells.push({ index: e.index, x, y: y2, name: `${number} / ${label} / ${width}px / ${theme}` });
              rowH = Math.max(rowH, e.item.height);
            }
            x += columnWidths[col] + 120;
          });
          y2 += rowH + 120;
        }
      }
      sections.push({ name: `${number} / ${clean(spec.group || "Pages")} / ${clean(spec.page)}`, x: 0, y: 0, width: columnWidths.reduce((a, b) => a + b, 0) + Math.max(0, themes.length - 1) * 120 + 128, height: y2 - 120 + 64, cells });
    });
    let y = 0;
    for (let i = 0; i < sections.length; ) {
      const group = pages[i][0].item.spec.group;
      const shelf = [];
      for (let n = 0; n < 2 && i < sections.length && pages[i][0].item.spec.group === group; n++, i++) shelf.push(sections[i]);
      let x = 0;
      for (const section of shelf) {
        section.x = x;
        section.y = y;
        x += section.width + 240;
      }
      y += Math.max(...shelf.map((s) => s.height)) + 240;
    }
    return sections;
  }

  // src/main/journal.ts
  var resources = null;
  function beginImport() {
    resources = [];
  }
  function trackCreated(resource) {
    resources == null ? void 0 : resources.push(resource);
    return resource;
  }
  function finishImport(rollback) {
    const pending = resources;
    resources = null;
    if (rollback) for (const resource of (pending || []).reverse()) {
      try {
        resource.remove();
      } catch (e) {
      }
    }
  }

  // src/utils/validate.ts
  var isObj = (v) => typeof v === "object" && v !== null;
  function parseUIMessage(raw) {
    if (!isObj(raw) || typeof raw.type !== "string") return null;
    switch (raw.type) {
      case "GET_AVAILABLE_FONTS":
        return { type: "GET_AVAILABLE_FONTS" };
      case "GET_VARIABLES":
        return { type: "GET_VARIABLES" };
      case "CANCEL_IMPORT":
        return typeof raw.requestId === "string" ? { type: "CANCEL_IMPORT", requestId: raw.requestId } : null;
      case "FETCH_REQUEST":
        return typeof raw.id === "string" && typeof raw.url === "string" && (raw.as === "text" || raw.as === "bytes") ? raw : null;
      case "START_IMPORT": {
        const p = raw.payload;
        if (typeof raw.requestId !== "string" || !isObj(p)) return null;
        if (!Array.isArray(p.frames) || !p.frames.every((f) => isObj(f) && isObj(f.ir) && Array.isArray(f.ir.children))) return null;
        if (!isObj(p.config) || !isObj(p.assets) || !isObj(p.fontMap) || !isObj(p.tokens)) return null;
        return raw;
      }
      default:
        return null;
    }
  }
  function safeText(s, max = 300) {
    return String(s != null ? s : "").replace(/[\u0000-\u001f]+/g, " ").slice(0, max);
  }

  // src/fonts/fonts.ts
  var WEIGHTS = [
    [100, ["thin", "hairline"]],
    [200, ["extralight", "ultralight"]],
    [300, ["light"]],
    [400, ["regular", "normal", "book", "roman", ""]],
    [500, ["medium"]],
    [600, ["semibold", "demibold"]],
    [700, ["bold"]],
    [800, ["extrabold", "ultrabold"]],
    [900, ["black", "heavy"]]
  ];
  var norm = (s) => s.toLowerCase().replace(/[\s_-]/g, "");
  var isItalicStyle = (s) => /italic|oblique/i.test(s);
  function styleWeight(style) {
    const base = norm(style.replace(/italic|oblique/gi, ""));
    for (const [w, names] of WEIGHTS) if (names.includes(base)) return w;
    return null;
  }
  function resolveFontStyle(styles, weight, italic) {
    if (!styles.length) return null;
    const cands = styles.map((s) => ({ s, w: styleWeight(s), i: isItalicStyle(s) })).filter((x) => x.w !== null);
    if (!cands.length) return { style: styles[0], exact: false };
    const pool = cands.filter((c) => c.i === italic);
    const use = pool.length ? pool : cands;
    use.sort((a, b) => Math.abs(a.w - weight) - Math.abs(b.w - weight));
    const best = use[0];
    return { style: best.s, exact: best.w === Math.round(weight / 100) * 100 && best.i === italic };
  }
  function findFamily(available, name) {
    if (available[name]) return name;
    const lower = name.toLowerCase();
    for (const k of Object.keys(available)) if (k.toLowerCase() === lower) return k;
    return null;
  }

  // src/main/prototype.ts
  var errMsg = (e) => e instanceof Error ? e.message : String(e);
  function collectLinks(ir, node, out = []) {
    if (ir.link) out.push({ node, link: ir.link });
    const kids = node.children;
    if (kids && kids.length === ir.children.length) for (let i = 0; i < kids.length; i++) collectLinks(ir.children[i], kids[i], out);
    return out;
  }
  async function buildPrototype(built, mode, report) {
    const page = trackCreated(figma.createPage());
    page.name = mode === "flat" ? "Prototype" : "Prototype (components)";
    const pageFrames = /* @__PURE__ */ new Map();
    const overlayFrames = /* @__PURE__ */ new Map();
    const pending = [];
    const widths = [...new Set(built.map((b) => b.spec.width))].sort((a, b) => b - a);
    const rowY = /* @__PURE__ */ new Map();
    const cursor = /* @__PURE__ */ new Map();
    let y = 0;
    for (const w of widths) {
      rowY.set(w, y);
      cursor.set(w, 0);
      y += Math.max(...built.filter((b) => b.spec.width === w).map((b) => b.frame.height)) + 200;
    }
    const seen = /* @__PURE__ */ new Set();
    const motionGroups = /* @__PURE__ */ new Map();
    for (const b of built) {
      const key = `${b.spec.pageId}|${b.spec.overlayId || ""}|${b.spec.width}`;
      if (seen.has(key)) continue;
      seen.add(key);
      const cl = trackCreated(b.frame.clone());
      page.appendChild(cl);
      if (mode === "flat") {
        let guard = 0, inst;
        while (guard++ < 5e3 && (inst = cl.findOne((n) => n.type === "INSTANCE"))) {
          try {
            inst.detachInstance();
          } catch (e) {
            report.warnings.push(`Could not detach an instance for the prototype: ${errMsg(e)}`);
            break;
          }
        }
      }
      if (b.spec.motion) {
        const group = motionGroups.get(b.spec.motion.group) || [];
        group.push({ spec: b.spec, frame: cl });
        motionGroups.set(b.spec.motion.group, group);
      }
      const w = b.spec.width;
      cl.x = cursor.get(w);
      cl.y = rowY.get(w);
      cursor.set(w, cl.x + Math.round(cl.width) + 160);
      cl.name = b.spec.overlayId ? b.spec.name : b.spec.name;
      if (b.spec.overlayId) overlayFrames.set(`${b.spec.overlayId}|${w}`, cl);
      else pageFrames.set(`${b.spec.pageId}|${w}`, cl);
      for (const h of collectLinks(b.spec.ir, cl)) if (h.link.kind !== "variant") pending.push({ node: h.node, link: h.link, width: w });
    }
    for (const group of motionGroups.values()) {
      group.sort((a, b) => a.spec.motion.index - b.spec.motion.index);
      for (let i = 0; i < group.length; i++) {
        const current = group[i];
        const next = group[i + 1] || (current.spec.motion.loop ? group[0] : null);
        if (!next) continue;
        await current.frame.setReactionsAsync([{ trigger: { type: "AFTER_TIMEOUT", timeout: 0.01 }, actions: [{ type: "NODE", destinationId: next.frame.id, navigation: "NAVIGATE", transition: { type: "SMART_ANIMATE", easing: { type: "LINEAR" }, duration: i === group.length - 1 ? 0.01 : current.spec.motion.duration }, resetVideoPosition: false }] }]);
      }
    }
    let wired = 0, failed = 0, firstErr = "";
    for (const p of pending) {
      try {
        let action = null;
        if (p.link.kind === "close") action = { type: "CLOSE" };
        else {
          const dest = p.link.kind === "page" ? pageFrames.get(`${p.link.target}|${p.width}`) : overlayFrames.get(`${p.link.target}|${p.width}`);
          if (dest) action = { type: "NODE", destinationId: dest.id, navigation: p.link.kind === "overlay" ? "OVERLAY" : "NAVIGATE", transition: p.link.kind === "overlay" ? { type: "DISSOLVE", easing: { type: "EASE_OUT" }, duration: 0.2 } : { type: "SMART_ANIMATE", easing: { type: "EASE_IN_AND_OUT" }, duration: 0.3 }, resetVideoPosition: false };
        }
        if (!action) continue;
        await p.node.setReactionsAsync([{ actions: [action], trigger: { type: "ON_CLICK" } }]);
        wired++;
      } catch (e) {
        failed++;
        if (!firstErr) firstErr = errMsg(e);
      }
    }
    if (failed) report.warnings.push(`${failed} interaction(s) could not be added (${firstErr}).`);
    const first = [...pageFrames.values()][0];
    try {
      page.flowStartingPoints = [...first ? [{ nodeId: first.id, name: "Start" }] : [], ...[...motionGroups.values()].map((g) => ({ nodeId: g[0].frame.id, name: `${g[0].frame.name} \xB7 Play motion` }))];
    } catch (e) {
    }
    report.prototype = { frames: seen.size, links: wired, found: pending.length, page: page.name };
    if (!wired && !motionGroups.size) report.warnings.push(`Prototype page created with ${pending.length} candidate link(s) but none could be connected. Links are inferred only from in-page navigation (tabs, #anchors, data-tab, modal buttons); ordinary links to other URLs are not followed.`);
    return page;
  }

  // src/main/builder.ts
  var errMsg2 = (e) => e instanceof Error ? e.message : String(e);
  var yieldUI = () => new Promise((r) => setTimeout(r, 0));
  var Builder = class {
    constructor(p, avail, vars, styles, report, isCancelled, progress) {
      this.p = p;
      this.avail = avail;
      this.vars = vars;
      this.styles = styles;
      this.report = report;
      this.isCancelled = isCancelled;
      this.progress = progress;
      this.fontCache = /* @__PURE__ */ new Map();
      this.loaded = /* @__PURE__ */ new Set();
      this.images = /* @__PURE__ */ new Map();
      this.defs = /* @__PURE__ */ new Map();
      this.built = /* @__PURE__ */ new Map();
      this.styleIds = /* @__PURE__ */ new Map();
      this.fontNotes = /* @__PURE__ */ new Map();
      this.done = 0;
      /** Source nodes that carry a prototype interaction: Figma node id -> link + the frame it lives in. */
      this.links = [];
      this.frameKey = "";
      this.compPage = null;
      this.compCursor = { x: 0, y: 0, rowH: 0 };
      this.geometryFallbacks = 0;
      this.compNames = /* @__PURE__ */ new Map();
      this.textFits = 0;
      this.sections = /* @__PURE__ */ new Map();
      p.components.forEach((d) => this.defs.set(d.key, d));
    }
    // ---------- public ----------
    async prepare() {
      await this.createTextStyles();
    }
    async buildRoot(ir, name, frameKey, theme) {
      this.frameKey = frameKey;
      this.theme = theme;
      const root = await this.makeFrame(ir, true);
      root.name = name;
      await this.buildChildren(ir, root);
      this.tick();
      this.report.fonts = [...this.fontNotes.values()];
      return root;
    }
    async buildChildren(ir, frame) {
      for (const c of ir.children) {
        if (this.isCancelled()) return;
        await this.buildChild(c, frame);
      }
      this.verifyFrameGeometry(ir, frame);
    }
    async buildChild(ir, parent) {
      const parentAuto = parent.layoutMode !== "NONE";
      let node = null;
      if (ir.component && this.defs.has(ir.component.key)) {
        try {
          node = await this.makeInstance(ir);
          parent.appendChild(node);
        } catch (e) {
          this.report.warnings.push(`Component "${ir.name}" could not be instantiated (${errMsg2(e)}); it was built as a normal frame.`);
          node = null;
        }
      }
      try {
        if (!node) {
          node = await this.make(ir);
          parent.appendChild(node);
          if (ir.kind === "frame") await this.buildChildren(ir, node);
        }
      } catch (e) {
        this.report.warnings.push(`Layer "${ir.name || ir.tag}" could not be built (${errMsg2(e)}); an empty frame was placed instead.`);
        const f = trackCreated(figma.createFrame());
        f.name = `${ir.name || ir.tag} (failed)`;
        f.fills = [];
        f.resize(Math.max(1, ir.rect.w), Math.max(1, ir.rect.h));
        parent.appendChild(f);
        node = f;
      }
      this.place(node, ir, parent, parentAuto);
      this.tick();
      await this.maybeYield();
    }
    /** Validate actual native Auto Layout, not only the pre-build simulation. */
    verifyFrameGeometry(ir, frame) {
      if (this.isCancelled() || frame.layoutMode === "NONE" || frame.children.length !== ir.children.length) return;
      const tolerance = this.p.config.sizing === "fixed" ? 2 : 8;
      const drift = frame.children.some((node, i) => {
        const r = ir.children[i].rect;
        return Math.max(Math.abs(node.x - r.x), Math.abs(node.y - r.y), Math.abs(node.width - r.w), Math.abs(node.height - r.h)) > tolerance;
      });
      if (!drift) return;
      frame.layoutMode = "NONE";
      frame.resize(Math.max(1, ir.rect.w), Math.max(1, ir.rect.h));
      frame.children.forEach((node, i) => {
        const r = ir.children[i].rect;
        if ("resize" in node) node.resize(Math.max(1, r.w), Math.max(1, r.h));
        node.x = r.x;
        node.y = r.y;
      });
      this.report.counts.autoLayouts--;
      this.geometryFallbacks++;
      if (this.geometryFallbacks <= 10) this.report.warnings.push(`"${ir.name}" kept measured positions because native Auto Layout drifted by more than ${tolerance}px.`);
    }
    uniqueComponentName(base) {
      const n = (this.compNames.get(base) || 0) + 1;
      this.compNames.set(base, n);
      return n === 1 ? base : `${base} ${n}`;
    }
    tick() {
      this.done++;
      if (this.done % 20 === 0) this.progress(this.done);
    }
    // Throttled cooperative yield so the UI can repaint and deliver CANCEL messages.
    async maybeYield() {
      if (this.done % 40 === 0) await yieldUI();
    }
    place(node, ir, parent, parentAuto) {
      try {
        if (!parentAuto) {
          node.x = ir.rect.x;
          node.y = ir.rect.y;
          if (this.p.config.sizing !== "fixed" && ir.kind === "text" && ir.text && !ir.text.multiline) {
            if (ir.text.style.align === "RIGHT") node.x = ir.rect.x + ir.rect.w - node.width;
            else if (ir.text.style.align === "CENTER") node.x = ir.rect.x + (ir.rect.w - node.width) / 2;
          }
          return;
        }
        if (ir.absolute) {
          node.layoutPositioning = "ABSOLUTE";
          node.x = ir.rect.x;
          node.y = ir.rect.y;
          return;
        }
        if (ir.fill) {
          const n = node;
          if (ir.fill.h) n.layoutSizingHorizontal = "FILL";
          if (ir.fill.v) n.layoutSizingVertical = "FILL";
        }
      } catch (e) {
        this.report.warnings.push(`Positioning "${ir.name || ir.tag}" failed: ${errMsg2(e)}`);
      }
    }
    // ---------- node factories ----------
    async make(ir) {
      switch (ir.kind) {
        case "text":
          return this.makeText(ir);
        case "image":
          return this.makeImage(ir);
        case "svg":
          return this.makeSvg(ir);
        default:
          return this.makeFrame(ir, false);
      }
    }
    async makeFrame(ir, isRoot) {
      const f = trackCreated(figma.createFrame());
      f.name = ir.name || "Frame";
      f.fills = [];
      f.clipsContent = ir.box.clip;
      const L = ir.layout;
      const auto = !!L && L.mode === "AUTO";
      if (auto && L) {
        f.layoutMode = L.dir;
        f.primaryAxisSizingMode = "FIXED";
        f.counterAxisSizingMode = "FIXED";
        f.itemSpacing = L.gap;
        this.bindFloat(f, "itemSpacing", "spacing", L.gap);
        f.paddingTop = L.pad[0];
        f.paddingRight = L.pad[1];
        f.paddingBottom = L.pad[2];
        f.paddingLeft = L.pad[3];
        ["paddingTop", "paddingRight", "paddingBottom", "paddingLeft"].forEach((k, i) => this.bindFloat(f, k, "spacing", L.pad[i]));
        f.primaryAxisAlignItems = L.main;
        f.counterAxisAlignItems = L.cross;
        this.report.counts.autoLayouts++;
      }
      f.resize(Math.max(1, ir.rect.w), Math.max(1, ir.rect.h));
      if (auto) {
        f.primaryAxisSizingMode = "FIXED";
        f.counterAxisSizingMode = "FIXED";
      }
      if (auto && L && L.hug && !isRoot) {
        f.primaryAxisSizingMode = "AUTO";
        f.counterAxisSizingMode = "AUTO";
      }
      await this.applyBox(f, ir);
      this.report.counts.frames++;
      return f;
    }
    solid(c, role) {
      let p = { type: "SOLID", color: { r: c.r, g: c.g, b: c.b }, opacity: c.a };
      const v = c.a >= 0.999 ? this.vars.colorFor(c, role, this.theme) : null;
      if (v && c.a >= 0.999) {
        try {
          p = figma.variables.setBoundVariableForPaint(p, "color", v);
          this.report.variables.bound++;
        } catch (e) {
          this.report.variables.failed++;
        }
      }
      return p;
    }
    /** CSS linear-gradient -> Figma linear gradient paint (handles in the node's unit square). */
    gradientPaint(l, w, h) {
      if (l.kind === "radial") {
        const [cx, cy] = l.center, [rx, ry] = l.radius;
        return { type: "GRADIENT_RADIAL", gradientTransform: [[1 / (2 * rx), 0, 0.5 - cx / (2 * rx)], [0, 1 / (2 * ry), 0.5 - cy / (2 * ry)]], gradientStops: l.stops.map((s) => ({ position: s.pos, color: s.color })) };
      }
      const rad = l.angle * Math.PI / 180;
      const dx = Math.sin(rad), dy = -Math.cos(rad);
      const L = Math.abs(w * Math.sin(rad)) + Math.abs(h * Math.cos(rad));
      const sx = 0.5 - dx * L / 2 / Math.max(1, w), sy = 0.5 - dy * L / 2 / Math.max(1, h);
      const ex = 0.5 + dx * L / 2 / Math.max(1, w), ey = 0.5 + dy * L / 2 / Math.max(1, h);
      const ux = ex - sx, uy = ey - sy;
      const len2 = ux * ux + uy * uy || 1;
      const vx = -uy, vy = ux;
      return {
        type: "GRADIENT_LINEAR",
        gradientTransform: [[ux / len2, uy / len2, -(sx * ux + sy * uy) / len2], [vx / len2, vy / len2, 0.5 - (sx * vx + sy * vy) / len2]],
        gradientStops: l.stops.map((s) => ({ position: s.pos, color: { r: s.color.r, g: s.color.g, b: s.color.b, a: s.color.a } }))
      };
    }
    /** Draws an svg (CSS background or mask icon) inside a frame, scaled to fit and centred; `tint` recolors it (mask-image). */
    async svgIcon(src, frame, tint, contain) {
      const a = this.p.assets[src];
      if (!a || a.kind !== "svg") return;
      try {
        const n = trackCreated(figma.createNodeFromSvg(a.svg));
        const sc = contain ? Math.min(frame.width / Math.max(1, n.width), frame.height / Math.max(1, n.height)) : Math.max(frame.width / Math.max(1, n.width), frame.height / Math.max(1, n.height));
        n.resize(Math.max(1, n.width * sc), Math.max(1, n.height * sc));
        if (tint) {
          const paint = { type: "SOLID", color: { r: tint.r, g: tint.g, b: tint.b }, opacity: tint.a };
          for (const v of n.findAll((x) => "fills" in x)) {
            const fv = v;
            if (Array.isArray(fv.fills) && fv.fills.length) fv.fills = [paint];
            if (Array.isArray(fv.strokes) && fv.strokes.length) fv.strokes = [paint];
          }
        }
        frame.appendChild(n);
        if (frame.layoutMode !== "NONE") n.layoutPositioning = "ABSOLUTE";
        n.x = (frame.width - n.width) / 2;
        n.y = (frame.height - n.height) / 2;
        n.name = tint ? "Icon (mask)" : "Background icon";
        this.report.counts.svgs++;
      } catch (e) {
        this.report.warnings.push(`Icon from CSS could not be created (${errMsg2(e)}).`);
      }
    }
    /** Applies a color style unless the paint is already bound to a variable (variables take precedence). */
    async paintStyle(node, kind, c) {
      if (c.a >= 0.999 && this.vars.colorFor(c, void 0, this.theme)) return;
      const st = this.styles.paintFor(c);
      if (!st) return;
      try {
        if (kind === "fill") await node.setFillStyleIdAsync(st.id);
        else await node.setStrokeStyleIdAsync(st.id);
        this.report.styles.applied++;
      } catch (e) {
      }
    }
    bindFloat(node, field, kind, value) {
      if (Math.round(value) <= 0) return;
      const v = this.vars.floatFor(kind, value);
      if (!v) return;
      try {
        node.setBoundVariable(field, v);
        this.report.variables.bound++;
      } catch (e) {
        this.report.variables.failed++;
      }
    }
    async applyBox(f, ir) {
      var _a, _b, _c;
      const b = ir.box;
      const fills = [];
      const maskSvg = !!b.mask && ((_a = this.p.assets[b.mask.src]) == null ? void 0 : _a.kind) === "svg";
      const bgSvg = !!b.bgImage && ((_b = this.p.assets[b.bgImage.src]) == null ? void 0 : _b.kind) === "svg";
      if (b.bg && !maskSvg) fills.push(this.solid(b.bg, "background"));
      if (b.layers && b.layers.length) {
        for (const layer of [...b.layers].reverse()) {
          if (layer.kind === "image") {
            if (((_c = this.p.assets[layer.src]) == null ? void 0 : _c.kind) === "svg") continue;
            const img = await this.getImage(layer.src);
            if (img) fills.push({ type: "IMAGE", imageHash: img.hash, scaleMode: layer.scale === "FIT" ? "FIT" : layer.scale === "TILE" ? "TILE" : "FILL" });
          } else {
            fills.push(this.gradientPaint(layer, f.width, f.height));
          }
        }
      } else if (b.bgImage && !bgSvg) {
        const img = await this.getImage(b.bgImage.src);
        if (img) fills.push({ type: "IMAGE", imageHash: img.hash, scaleMode: b.bgImage.scale === "FIT" ? "FIT" : b.bgImage.scale === "TILE" ? "TILE" : "FILL" });
      }
      if (fills.length || ir.kind === "frame") f.fills = fills;
      if (b.bg && !maskSvg && fills.length === 1) await this.paintStyle(f, "fill", b.bg);
      if (f.type === "FRAME") {
        if (maskSvg) await this.svgIcon(b.mask.src, f, b.bg, true);
        else if (bgSvg) await this.svgIcon(b.bgImage.src, f, null, b.bgImage.scale === "FIT");
      }
      if (b.borderColor && b.border.some((x) => x > 0)) {
        f.strokes = [this.solid(b.borderColor, "border")];
        f.strokeAlign = "INSIDE";
        const [t, r, bt, l] = b.border;
        if (t === r && r === bt && bt === l) f.strokeWeight = t;
        else {
          f.strokeTopWeight = t;
          f.strokeRightWeight = r;
          f.strokeBottomWeight = bt;
          f.strokeLeftWeight = l;
        }
        await this.paintStyle(f, "stroke", b.borderColor);
      }
      const [tl, tr, br, bl] = b.radius;
      if (tl === tr && tr === br && br === bl) {
        f.cornerRadius = tl;
      } else {
        f.topLeftRadius = tl;
        f.topRightRadius = tr;
        f.bottomRightRadius = br;
        f.bottomLeftRadius = bl;
      }
      ["topLeftRadius", "topRightRadius", "bottomRightRadius", "bottomLeftRadius"].forEach((k, i) => this.bindFloat(f, k, "radius", b.radius[i]));
      if (b.opacity < 1) f.opacity = b.opacity;
      if (b.shadows.length || b.blur || b.backdropBlur) {
        f.effects = this.styles.toEffects(b.shadows);
        if (b.blur) f.effects = [...f.effects, { type: "LAYER_BLUR", blurType: "NORMAL", radius: b.blur, visible: true }];
        if (b.backdropBlur) f.effects = [...f.effects, { type: "BACKGROUND_BLUR", blurType: "NORMAL", radius: b.backdropBlur, visible: true }];
        const es = !b.blur && !b.backdropBlur ? this.styles.effectFor(b.shadows) : null;
        if (es) {
          try {
            await f.setEffectStyleIdAsync(es.id);
            this.report.styles.applied++;
          } catch (e) {
          }
        }
      }
    }
    // ---------- images / svg ----------
    async getImage(src) {
      if (this.images.has(src)) return this.images.get(src);
      const a = this.p.assets[src];
      let img = null;
      if (a && a.kind === "raster") {
        try {
          img = figma.createImage(new Uint8Array(a.bytes));
        } catch (e) {
          this.report.warnings.push(`Image could not be decoded by Figma (${errMsg2(e)}): ${src.slice(0, 80)}`);
        }
      } else if (a && a.kind === "error") this.report.warnings.push(`Image not imported (${a.message}): ${src.slice(0, 80)}`);
      else if (!a) this.report.warnings.push(`Image not downloaded (asset import disabled or missing): ${src.slice(0, 80)}`);
      else if (a.kind === "svg") this.report.warnings.push(`SVG used as a CSS background is not supported: ${src.slice(0, 80)}`);
      this.images.set(src, img);
      return img;
    }
    async makeImage(ir) {
      const a = ir.src ? this.p.assets[ir.src] : void 0;
      if (a && a.kind === "svg") {
        try {
          const n = trackCreated(figma.createNodeFromSvg(a.svg));
          n.name = ir.name || "Image";
          n.resize(Math.max(1, ir.rect.w), Math.max(1, ir.rect.h));
          this.report.counts.svgs++;
          return n;
        } catch (e) {
          this.report.warnings.push(`SVG image failed: ${errMsg2(e)}`);
        }
      }
      const r = trackCreated(figma.createRectangle());
      r.name = ir.name || "Image";
      r.resize(Math.max(1, ir.rect.w), Math.max(1, ir.rect.h));
      const img = ir.src ? await this.getImage(ir.src) : null;
      if (img) r.fills = [{ type: "IMAGE", imageHash: img.hash, scaleMode: ir.fit === "FIT" ? "FIT" : "FILL" }];
      else r.fills = [{ type: "SOLID", color: { r: 0.85, g: 0.85, b: 0.85 } }];
      const copy = __spreadProps(__spreadValues({}, ir), { box: __spreadProps(__spreadValues({}, ir.box), { bg: null, bgImage: null }) });
      await this.applyBox(r, copy);
      this.report.counts.images++;
      return r;
    }
    async makeSvg(ir) {
      try {
        const n = trackCreated(figma.createNodeFromSvg(ir.svg || ""));
        n.name = ir.name || "Icon";
        if (Math.abs(n.width - ir.rect.w) > 1 || Math.abs(n.height - ir.rect.h) > 1) n.resize(Math.max(1, ir.rect.w), Math.max(1, ir.rect.h));
        if (ir.box.opacity < 1) n.opacity = ir.box.opacity;
        this.report.counts.svgs++;
        return n;
      } catch (e) {
        this.report.warnings.push(`Inline SVG could not be converted (${errMsg2(e)}); a placeholder was created.`);
        const r = trackCreated(figma.createRectangle());
        r.name = `${ir.name || "Icon"} (placeholder)`;
        r.resize(Math.max(1, ir.rect.w), Math.max(1, ir.rect.h));
        r.fills = [{ type: "SOLID", color: { r: 0.85, g: 0.85, b: 0.85 } }];
        return r;
      }
    }
    // ---------- text & fonts ----------
    async resolveFont(family, weight, italic) {
      var _a;
      const key = `${family}|${weight}|${italic}`;
      const cached = this.fontCache.get(key);
      if (cached) return cached;
      const target = (_a = this.p.fontMap[family]) != null ? _a : family;
      let fam = findFamily(this.avail, target);
      let reason = this.p.fontMap[family] && this.p.fontMap[family] !== family ? "mapped by you" : "available";
      if (!fam) {
        fam = findFamily(this.avail, "Inter") || Object.keys(this.avail)[0] || "Inter";
        reason = "not available in Figma - fell back";
      }
      const res = resolveFontStyle(this.avail[fam] || ["Regular"], weight, italic);
      let fn = { family: fam, style: res ? res.style : "Regular" };
      if (res && !res.exact) reason += `; weight ${weight} approximated as "${res.style}"`;
      try {
        await this.load(fn);
      } catch (e) {
        fn = { family: "Inter", style: "Regular" };
        reason = "failed to load - fell back to Inter Regular";
        await this.load(fn);
      }
      const nk = `${family}>${fn.family}|${reason}`;
      const note = this.fontNotes.get(nk) || { source: family, target: `${fn.family}`, count: 0, reason };
      note.count++;
      this.fontNotes.set(nk, note);
      this.fontCache.set(key, fn);
      return fn;
    }
    async load(fn) {
      const k = `${fn.family}|${fn.style}`;
      if (this.loaded.has(k)) return;
      await figma.loadFontAsync(fn);
      this.loaded.add(k);
    }
    async createTextStyles() {
      if (!this.styles.create) return;
      for (const t of this.p.tokens.textStyles) {
        try {
          const fn = await this.resolveFont(t.family, t.weight, t.italic);
          if (this.styles.existingTextFor(fn, t.size, t.lineHeight, t.letterSpacing)) {
            this.report.styles.reused++;
            continue;
          }
          const s = trackCreated(figma.createTextStyle());
          s.name = t.name;
          s.fontName = fn;
          s.fontSize = t.size;
          s.lineHeight = t.lineHeight ? { unit: "PIXELS", value: t.lineHeight } : { unit: "AUTO" };
          s.letterSpacing = { unit: "PIXELS", value: t.letterSpacing };
          s.textDecoration = t.decoration;
          this.styleIds.set(t.key, s);
          this.report.textStyles++;
          this.report.styles.created++;
        } catch (e) {
          this.report.warnings.push(`Text style "${t.name}" failed: ${errMsg2(e)}`);
        }
      }
    }
    styleKey(t) {
      const s = t.style;
      return [s.family, Math.round(s.size), s.weight, s.italic, s.lineHeight && Math.round(s.lineHeight), s.letterSpacing, s.decoration].join("|");
    }
    /** Keep source single lines from wrapping when the replacement font is wider. */
    fitTextToSource(n, ir) {
      var _a;
      const t = ir.text;
      const explicitLines = t.content.split("\n").length;
      if (this.p.config.sizing !== "fixed" || ((_a = t.runs) == null ? void 0 : _a.length) || t.clamp || t.multiline && t.lineCount !== explicitLines) return false;
      n.textAutoResize = "WIDTH_AND_HEIGHT";
      let fitted = false;
      for (let attempt = 0; attempt < 3 && n.width > ir.rect.w + 0.1; attempt++) {
        const ratio = Math.min(1, Math.max(0.1, (ir.rect.w - 0.15) / n.width));
        n.fontSize = Number(n.fontSize) * ratio;
        fitted = true;
      }
      n.textAutoResize = "NONE";
      n.resize(Math.max(1, ir.rect.w), Math.max(1, ir.rect.h));
      if (fitted && ++this.textFits <= 3) this.report.warnings.push(`Text "${t.content.slice(0, 45)}" fitted to its source line width after font substitution; font size kept unbound to preserve the fit.`);
      return fitted;
    }
    async makeText(ir) {
      var _a, _b;
      const t = ir.text;
      const s = t.style;
      const n = trackCreated(figma.createText());
      const fn = await this.resolveFont(s.family, s.weight, s.italic);
      n.fontName = fn;
      n.characters = t.content;
      n.fontSize = s.size;
      n.lineHeight = s.lineHeight ? { unit: "PIXELS", value: s.lineHeight } : { unit: "AUTO" };
      n.letterSpacing = { unit: "PIXELS", value: s.letterSpacing };
      n.textAlignHorizontal = s.align;
      n.textDecoration = s.decoration;
      n.fills = [this.solid(s.color, "text")];
      if ((_a = t.runs) == null ? void 0 : _a.length) this.bindFloat(n, "fontSize", "fontSize", s.size);
      if (this.p.config.sizing === "fixed") {
        n.textAutoResize = "NONE";
        n.resize(Math.max(1, ir.rect.w), Math.max(1, ir.rect.h));
      } else if (t.multiline) {
        n.resize(Math.max(1, ir.rect.w), Math.max(1, ir.rect.h));
        n.textAutoResize = "HEIGHT";
      } else n.textAutoResize = "WIDTH_AND_HEIGHT";
      if (t.clamp) {
        try {
          n.textTruncation = "ENDING";
          n.maxLines = t.clamp;
        } catch (e) {
        }
      }
      if (ir.box.opacity < 1) n.opacity = ir.box.opacity;
      if (t.runs && t.runs.length) {
        for (const r of t.runs) {
          try {
            const rs = r.style;
            const rf = await this.resolveFont(rs.family, rs.weight, rs.italic);
            n.setRangeFontName(r.s, r.e, rf);
            n.setRangeFontSize(r.s, r.e, rs.size);
            n.setRangeFills(r.s, r.e, [{ type: "SOLID", color: { r: rs.color.r, g: rs.color.g, b: rs.color.b }, opacity: rs.color.a }]);
            n.setRangeTextDecoration(r.s, r.e, rs.decoration);
            n.setRangeLetterSpacing(r.s, r.e, { unit: "PIXELS", value: rs.letterSpacing });
          } catch (e) {
            this.report.warnings.push(`Text style range failed: ${errMsg2(e)}`);
            break;
          }
        }
        this.report.counts.texts++;
        return n;
      }
      await this.paintStyle(n, "fill", s.color);
      const st = (_b = this.styleIds.get(this.styleKey(t))) != null ? _b : this.styles.existingTextFor(fn, s.size, s.lineHeight, s.letterSpacing);
      if (st) {
        try {
          await n.setTextStyleIdAsync(st.id);
          this.report.styles.applied++;
        } catch (e) {
        }
      }
      if (!this.fitTextToSource(n, ir)) this.bindFloat(n, "fontSize", "fontSize", s.size);
      this.report.counts.texts++;
      return n;
    }
    // ---------- component instances ----------
    // ---------- components: properties + variants ----------
    ensureCompPage() {
      if (!this.compPage) {
        this.compPage = trackCreated(figma.createPage());
        this.compPage.name = "Components";
      }
      return this.compPage;
    }
    /** Puts a component on the Components page inside a section named after its category, with a caption above it. */
    async parkOnCompPage(node, def) {
      const page = this.ensureCompPage();
      const cat = def.category || "Components";
      let sec = this.sections.get(cat);
      if (!sec) {
        let s = null;
        try {
          s = trackCreated(figma.createSection());
          s.name = cat;
          page.appendChild(s);
        } catch (e) {
          s = null;
        }
        sec = { sec: s, x: 80, y: 120, rowH: 0, maxX: 0 };
        this.sections.set(cat, sec);
      }
      const parent = sec.sec || page;
      const cellW = Math.max(Math.round(node.width), 380);
      if (sec.x + cellW > 2600) {
        sec.x = 80;
        sec.y += sec.rowH + 80;
        sec.rowH = 0;
      }
      try {
        await this.load({ family: "Inter", style: "Regular" });
        await this.load({ family: "Inter", style: "Bold" });
        const cap = trackCreated(figma.createText());
        cap.fontName = { family: "Inter", style: "Bold" };
        cap.characters = def.name;
        cap.fontSize = 14;
        const desc = trackCreated(figma.createText());
        desc.fontName = { family: "Inter", style: "Regular" };
        desc.fontSize = 11;
        desc.characters = def.description || def.name;
        desc.resize(cellW, 40);
        desc.textAutoResize = "HEIGHT";
        desc.opacity = 0.7;
        parent.appendChild(cap);
        parent.appendChild(desc);
        cap.x = sec.x;
        cap.y = sec.y;
        desc.x = sec.x;
        desc.y = sec.y + 22;
        parent.appendChild(node);
        node.x = sec.x;
        node.y = sec.y + 22 + Math.round(desc.height) + 16;
      } catch (e) {
        parent.appendChild(node);
        node.x = sec.x;
        node.y = sec.y;
        this.report.warnings.push(`Component caption failed: ${errMsg2(e)}`);
      }
      try {
        node.description = def.description || "";
      } catch (e) {
      }
      sec.x += cellW + 80;
      sec.maxX = Math.max(sec.maxX, sec.x);
      sec.rowH = Math.max(sec.rowH, node.y - sec.y + Math.round(node.height));
    }
    /** Sizes each section around its content and stacks the sections on the Components page. Call after all frames are built. */
    finalizeComponents() {
      if (this.geometryFallbacks) this.report.warnings.push(`${this.geometryFallbacks} container(s) restored to measured browser geometry after native layout verification.`);
      let y = 0;
      for (const sec of this.sections.values()) {
        if (!sec.sec) continue;
        try {
          const w = Math.max(600, sec.maxX), h = sec.y + sec.rowH + 100;
          sec.sec.resizeWithoutConstraints(w, h);
          sec.sec.x = 0;
          sec.sec.y = y;
          y += h + 160;
        } catch (e) {
          this.report.warnings.push(`Section layout failed: ${errMsg2(e)}`);
        }
      }
    }
    /** Builds the component (or component set with Variant / State properties) for a definition, once. */
    async ensureComponent(key) {
      var _a;
      const have = this.built.get(key);
      if (have) return have;
      const def = this.defs.get(key);
      const comps = [];
      const byName = /* @__PURE__ */ new Map();
      let y = 0;
      for (const v of def.variants) {
        const f = await this.makeFrame(v.ir, false);
        await this.buildChildren(v.ir, f);
        const c = trackCreated(figma.createComponentFromNode(f));
        c.name = def.variants.length > 1 ? v.name : this.uniqueComponentName(def.name);
        c.x = 0;
        c.y = y;
        y += Math.round(c.height) + 40;
        comps.push(c);
        byName.set(v.name, c);
      }
      let container;
      if (comps.length > 1) {
        container = figma.combineAsVariants(comps, this.ensureCompPage());
        container.name = this.uniqueComponentName(def.name);
        await this.parkOnCompPage(container, def);
      } else {
        container = comps[0];
        await this.parkOnCompPage(container, def);
      }
      this.report.counts.components++;
      const textKeys = [];
      const textsOf = (c) => c.findAll((n) => n.type === "TEXT");
      const first = textsOf(comps[0]);
      if (first.length === def.texts.length && def.texts.length > 0 && comps.every((c) => textsOf(c).length === first.length)) {
        for (let i = 0; i < first.length; i++) {
          try {
            const k = container.addComponentProperty(def.texts[i], "TEXT", first[i].characters);
            textKeys.push(k);
            for (const c of comps) {
              const t = textsOf(c);
              if (t.length === first.length) t[i].componentPropertyReferences = { characters: k };
            }
          } catch (e) {
            this.report.warnings.push(`Component property "${def.texts[i]}" failed: ${errMsg2(e)}`);
            textKeys.push("");
          }
        }
      }
      if (def.variantProps.includes("Tab")) {
        for (let i = 0; i < def.variants.length; i++) {
          let hits = 0;
          for (const h of collectLinks(def.variants[i].ir, comps[i])) {
            if (h.link.kind !== "variant") continue;
            const dest = (_a = [...byName.entries()].find(([, c]) => c.name === `Tab=${h.link.target}`)) == null ? void 0 : _a[1];
            if (!dest) continue;
            try {
              await h.node.setReactionsAsync([{ trigger: { type: "ON_CLICK" }, actions: [{ type: "NODE", destinationId: dest.id, navigation: "CHANGE_TO", transition: { type: "SMART_ANIMATE", easing: { type: "EASE_IN_AND_OUT" }, duration: 0.2 }, resetVideoPosition: false }] }]);
              hits++;
            } catch (e) {
              this.report.warnings.push(`Tab interaction failed: ${errMsg2(e)}`);
              break;
            }
          }
          this.report.prototype.links += hits;
        }
      }
      const cb = { def, byName, textKeys };
      this.built.set(key, cb);
      return cb;
    }
    variantName(def, appearance, state) {
      if (def.variants.length === 1) return def.variants[0].name;
      const hit = def.variants.find((v) => (!def.variantProps.includes("Variant") || v.props.Variant === appearance) && (!def.variantProps.includes("Tab") || v.props.Tab === appearance) && (!def.variantProps.includes("State") || v.props.State === state));
      return hit ? hit.name : null;
    }
    async makeInstance(ir) {
      var _a;
      const cb = await this.ensureComponent(ir.component.key);
      const def = cb.def;
      const appearance = ir.component.variant || "Default";
      const vname = (_a = this.variantName(def, appearance, "Default")) != null ? _a : def.variants[0].name;
      const comp = cb.byName.get(vname);
      const inst = trackCreated(comp.createInstance());
      inst.name = ir.name || def.name;
      const props = {};
      if (def.variantProps.includes("Variant")) props.Variant = appearance;
      if (def.variantProps.includes("Tab")) props.Tab = appearance;
      if (def.variantProps.includes("State")) props.State = "Default";
      const srcTexts = [];
      const srcImgs = [];
      const all = [];
      const collect = (n) => {
        n.children.forEach((c) => {
          all.push(c);
          if (c.kind === "text") srcTexts.push(c);
          else if (c.kind === "image") srcImgs.push(c);
          collect(c);
        });
      };
      collect(ir);
      cb.textKeys.forEach((k, i) => {
        if (k && srcTexts[i]) props[k] = srcTexts[i].text.content;
      });
      try {
        inst.setProperties(props);
      } catch (e) {
        this.report.warnings.push(`Instance properties of "${def.name}" failed: ${errMsg2(e)}`);
      }
      if (Math.abs(inst.width - ir.rect.w) > 1 || Math.abs(inst.height - ir.rect.h) > 1) {
        try {
          inst.resize(Math.max(1, ir.rect.w), Math.max(1, ir.rect.h));
        } catch (e) {
        }
      }
      const dst = inst.findAll();
      if (dst.length === all.length) {
        for (let i = 0; i < all.length; i++) {
          const s = all[i], d = dst[i];
          try {
            if (s.kind === "image" && d.type === "RECTANGLE" && s.src) {
              const img = await this.getImage(s.src);
              if (img) d.fills = [{ type: "IMAGE", imageHash: img.hash, scaleMode: s.fit === "FIT" ? "FIT" : "FILL" }];
            }
          } catch (e) {
            this.report.warnings.push(`Instance override failed: ${errMsg2(e)}`);
          }
        }
      }
      if (def.variantProps.includes("State")) {
        const reactions = [];
        const to = (state, trigger) => {
          const n = this.variantName(def, appearance, state);
          const c = n && cb.byName.get(n);
          if (c && n !== vname) reactions.push({ trigger, actions: [{ type: "NODE", destinationId: c.id, navigation: "CHANGE_TO", transition: { type: "SMART_ANIMATE", easing: { type: "EASE_IN_AND_OUT" }, duration: 0.2 }, resetVideoPosition: false }] });
        };
        to("Hover", { type: "ON_HOVER" });
        to("Active", { type: "ON_PRESS" });
        if (reactions.length) {
          try {
            await inst.setReactionsAsync(reactions);
          } catch (e) {
            this.report.warnings.push(`State interactions failed: ${errMsg2(e)}`);
          }
        }
      }
      this.report.counts.instances++;
      return inst;
    }
  };

  // src/utils/color.ts
  var clamp = (n) => Math.min(1, Math.max(0, n));
  var hex2 = (n) => Math.round(clamp(n) * 255).toString(16).padStart(2, "0");
  function toHex(c) {
    const base = `#${hex2(c.r)}${hex2(c.g)}${hex2(c.b)}`.toUpperCase();
    return c.a < 0.999 ? base + hex2(c.a).toUpperCase() : base;
  }

  // src/main/styles.ts
  var msg = (e) => e instanceof Error ? e.message : String(e);
  var near = (a, b, t = 1.01 / 255) => Math.abs(a - b) <= t;
  var Styles = class _Styles {
    constructor() {
      this.useExisting = false;
      this.create = false;
      this.text = [];
      this.paint = [];
      this.effect = [];
      this.createdPaint = /* @__PURE__ */ new Map();
      this.createdEffect = /* @__PURE__ */ new Map();
      this.memoPaint = /* @__PURE__ */ new Map();
      this.memoEffect = /* @__PURE__ */ new Map();
    }
    static async prepare(tokens, cfg, report) {
      const s = new _Styles();
      s.useExisting = cfg.styleMode === "figma" || cfg.styleMode === "both";
      s.create = cfg.styleMode === "create" || cfg.styleMode === "both";
      if (cfg.styleMode === "off") return s;
      if (s.useExisting) {
        try {
          s.text = await figma.getLocalTextStylesAsync();
          s.paint = await figma.getLocalPaintStylesAsync();
          s.effect = await figma.getLocalEffectStylesAsync();
          report.warnings.push(`Styles in this file: ${s.text.length} text, ${s.paint.length} color, ${s.effect.length} effect.`);
        } catch (e) {
          report.warnings.push(`Could not read the styles in this file: ${msg(e)}`);
          s.useExisting = false;
        }
      }
      if (s.create) {
        for (const c of tokens.colors) {
          if (s.useExisting && s.existingPaint(c.value)) {
            report.styles.reused++;
            continue;
          }
          try {
            const st = trackCreated(figma.createPaintStyle());
            st.name = c.name;
            st.paints = [{ type: "SOLID", color: { r: c.value.r, g: c.value.g, b: c.value.b }, opacity: c.value.a }];
            s.createdPaint.set(toHex(c.value), st);
            report.styles.created++;
          } catch (e) {
            report.warnings.push(`Color style "${c.name}" failed: ${msg(e)}`);
          }
        }
        for (const e of tokens.effects) {
          if (s.useExisting && s.existingEffect(e.shadows)) {
            report.styles.reused++;
            continue;
          }
          try {
            const st = trackCreated(figma.createEffectStyle());
            st.name = e.name;
            st.effects = s.toEffects(e.shadows);
            s.createdEffect.set(e.key, st);
            report.styles.created++;
          } catch (er) {
            report.warnings.push(`Effect style "${e.name}" failed: ${msg(er)}`);
          }
        }
      }
      return s;
    }
    toEffects(sh) {
      return sh.map((x) => ({ type: x.inset ? "INNER_SHADOW" : "DROP_SHADOW", color: { r: x.color.r, g: x.color.g, b: x.color.b, a: x.color.a }, offset: { x: x.x, y: x.y }, radius: Math.max(0, x.blur), spread: x.spread, visible: true, blendMode: "NORMAL" }));
    }
    existingPaint(c) {
      var _a;
      const k = toHex(c);
      if (this.memoPaint.has(k)) return this.memoPaint.get(k);
      const hit = (_a = this.paint.find((s) => {
        var _a2;
        const p = s.paints[0];
        return s.paints.length === 1 && p.type === "SOLID" && near(p.color.r, c.r) && near(p.color.g, c.g) && near(p.color.b, c.b) && Math.abs(((_a2 = p.opacity) != null ? _a2 : 1) - c.a) < 0.02;
      })) != null ? _a : null;
      this.memoPaint.set(k, hit);
      return hit;
    }
    paintFor(c) {
      if (!this.useExisting && !this.create) return null;
      return this.useExisting && this.existingPaint(c) || this.createdPaint.get(toHex(c)) || null;
    }
    eKey(sh) {
      return JSON.stringify(sh.map((x) => [x.x, x.y, x.blur, x.spread, !!x.inset, toHex(x.color)]));
    }
    existingEffect(sh) {
      var _a;
      const k = this.eKey(sh);
      if (this.memoEffect.has(k)) return this.memoEffect.get(k);
      const hit = (_a = this.effect.find((s) => s.effects.length === sh.length && s.effects.every((e, i) => {
        var _a2;
        const x = sh[i];
        return e.type === (x.inset ? "INNER_SHADOW" : "DROP_SHADOW") && near(e.color.r, x.color.r, 0.01) && near(e.color.g, x.color.g, 0.01) && near(e.color.b, x.color.b, 0.01) && Math.abs(e.color.a - x.color.a) < 0.02 && e.offset.x === x.x && e.offset.y === x.y && Math.abs(e.radius - x.blur) < 0.5 && Math.abs(((_a2 = e.spread) != null ? _a2 : 0) - x.spread) < 0.5;
      }))) != null ? _a : null;
      this.memoEffect.set(k, hit);
      return hit;
    }
    effectFor(sh) {
      if (!this.useExisting && !this.create) return null;
      return this.useExisting && this.existingEffect(sh) || this.createdEffect.get(this.eKey(sh)) || null;
    }
    existingTextFor(fn, size, lineHeight, letterSpacing) {
      var _a;
      if (!this.useExisting) return null;
      return (_a = this.text.find((s) => {
        if (s.fontName.family !== fn.family || s.fontName.style !== fn.style || Math.abs(s.fontSize - size) > 0.1) return false;
        const lh = s.lineHeight;
        if (lineHeight === null ? lh.unit !== "AUTO" : !(lh.unit === "PIXELS" && Math.abs(lh.value - lineHeight) <= 0.6)) return false;
        const ls = s.letterSpacing;
        return Math.abs((ls.unit === "PIXELS" ? ls.value : 0) - letterSpacing) <= 0.15;
      })) != null ? _a : null;
    }
  };

  // src/utils/net.ts
  function describeError(e) {
    if (e instanceof Error) return e.message || e.name;
    if (typeof e === "string") return e;
    if (e && typeof e === "object") {
      const o = e;
      for (const k of ["message", "error", "statusText", "reason"]) if (typeof o[k] === "string" && o[k]) return o[k];
      try {
        const j = JSON.stringify(e);
        if (j && j !== "{}") return j.slice(0, 200);
      } catch (e2) {
      }
    }
    return String(e) === "[object Object]" ? "unknown network error (blocked by the site, offline, or the domain is not allowed)" : String(e);
  }

  // src/main/variables.ts
  var msg2 = (e) => e instanceof Error ? e.message : String(e);
  var eq = (a, b) => Math.abs(a - b) <= 1.01 / 255;
  async function loadExisting(report) {
    const colors = [], floats = [];
    const cols = await figma.variables.getLocalVariableCollectionsAsync();
    const cache = /* @__PURE__ */ new Map();
    const get = async (id) => {
      if (!cache.has(id)) cache.set(id, await figma.variables.getVariableByIdAsync(id));
      return cache.get(id);
    };
    const resolve = async (v, modeId, depth = 0) => {
      const val = v.valuesByMode[modeId];
      if (val === void 0 || depth > 8) return null;
      if (typeof val === "object" && val !== null && "type" in val && val.type === "VARIABLE_ALIAS") {
        const target = await get(val.id);
        if (!target) return null;
        const tcol = await figma.variables.getVariableCollectionByIdAsync(target.variableCollectionId);
        return resolve(target, tcol ? tcol.defaultModeId : Object.keys(target.valuesByMode)[0], depth + 1);
      }
      return val;
    };
    for (const col of cols) {
      for (const id of col.variableIds) {
        try {
          const v = await get(id);
          if (!v) continue;
          const name = `${col.name}/${v.name}`;
          if (v.resolvedType === "COLOR") {
            const values = [];
            for (const m of col.modes.filter((m2) => m2.modeId === (figma.currentPage.explicitVariableModes[col.id] || col.defaultModeId))) {
              const r = await resolve(v, m.modeId);
              if (r && typeof r === "object" && "r" in r) values.push({ r: r.r, g: r.g, b: r.b, a: "a" in r ? r.a : 1 });
            }
            if (values.length) colors.push({ v, values, name });
          } else if (v.resolvedType === "FLOAT") {
            const values = [];
            for (const m of col.modes.filter((m2) => m2.modeId === (figma.currentPage.explicitVariableModes[col.id] || col.defaultModeId))) {
              const r = await resolve(v, m.modeId);
              if (typeof r === "number") values.push(r);
            }
            if (values.length) floats.push({ v, values, name });
          }
        } catch (e) {
          report.warnings.push(`Could not read variable: ${msg2(e)}`);
        }
      }
    }
    return { colors, floats };
  }
  var ROLE_HINT = {
    background: /bg|background|surface|fill|canvas/i,
    text: /text|foreground|fg|content|on-/i,
    border: /border|stroke|outline|divider/i
  };
  var FLOAT_HINT = {
    spacing: /space|spacing|gap|padding|margin|size/i,
    radius: /radius|corner|round/i,
    fontSize: /font|text|type|size/i
  };
  async function uniqueName(base) {
    const existing = new Set((await figma.variables.getLocalVariableCollectionsAsync()).map((c) => c.name));
    if (!existing.has(base)) return base;
    let i = 2;
    while (existing.has(`${base} (${i})`)) i++;
    return `${base} (${i})`;
  }
  async function prepareVariables(tokens, cfg, themes, report) {
    const mode = cfg.variableMode;
    const useExisting = mode !== "html";
    const create = mode !== "figma";
    const existing = useExisting ? await loadExisting(report) : { colors: [], floats: [] };
    if (useExisting) report.warnings.push(`Variables in this file: ${existing.colors.length} color, ${existing.floats.length} number (local collections).`);
    const created = { colors: /* @__PURE__ */ new Map(), floats: /* @__PURE__ */ new Map() };
    const rev = /* @__PURE__ */ new Map();
    const matched = { colors: /* @__PURE__ */ new Map(), floats: /* @__PURE__ */ new Map() };
    const findColor = (c, role) => {
      var _a, _b;
      if (c.a < 0.999) return null;
      const k = toHex(c) + (role || "");
      if (matched.colors.has(k)) return matched.colors.get(k);
      const hits = existing.colors.filter((e) => e.values.some((x) => x.a >= 0.999 && eq(x.r, c.r) && eq(x.g, c.g) && eq(x.b, c.b)));
      hits.sort((a, b) => (role && ROLE_HINT[role].test(b.name) ? 1 : 0) - (role && ROLE_HINT[role].test(a.name) ? 1 : 0) || a.name.length - b.name.length);
      const v = (_b = (_a = hits[0]) == null ? void 0 : _a.v) != null ? _b : null;
      matched.colors.set(k, v);
      return v;
    };
    const findFloat = (kind, value) => {
      var _a, _b;
      const k = `${kind}:${value}`;
      if (matched.floats.has(k)) return matched.floats.get(k);
      const hits = existing.floats.filter((e) => e.values.some((x) => Math.abs(x - value) < 0.01));
      hits.sort((a, b) => (FLOAT_HINT[kind].test(b.name) ? 1 : 0) - (FLOAT_HINT[kind].test(a.name) ? 1 : 0) || a.name.length - b.name.length);
      const v = (_b = (_a = hits[0]) == null ? void 0 : _a.v) != null ? _b : null;
      matched.floats.set(k, v);
      return v;
    };
    const binding = {
      collection: null,
      modeIds: { primary: "", byTheme: {} },
      colorFor: (c, role, theme) => {
        var _a;
        if (!cfg.createColorVariables) return null;
        if (theme && themes && theme !== themes.primary) {
          const v = (_a = rev.get(theme)) == null ? void 0 : _a.get(toHex(c));
          return v || null;
        }
        return useExisting && findColor(c, role) || created.colors.get(toHex(c)) || null;
      },
      floatFor: (kind, value) => !cfg.createSpacingVariables ? null : useExisting && findFloat(kind, value) || (Math.abs(value - Math.round(value)) < 0.01 ? created.floats.get(`${kind}:${Math.round(value)}`) : null) || null
    };
    const wantColors = cfg.createColorVariables ? tokens.colors.filter((c) => c.value.a >= 0.999) : [];
    const wantFloats = cfg.createSpacingVariables ? tokens.floats : [];
    if (cfg.createColorVariables && tokens.colors.length > wantColors.length) report.warnings.push(`${tokens.colors.length - wantColors.length} translucent color(s) were applied directly (not turned into variables).`);
    if (useExisting) {
      report.variables.reused += wantColors.filter((c) => findColor(c.value, c.role)).length + wantFloats.filter((f) => findFloat(f.kind, f.value)).length;
    }
    const toCreateColors = create ? wantColors.filter((c) => !(useExisting && findColor(c.value, c.role))) : [];
    const toCreateFloats = create ? wantFloats.filter((f) => !(useExisting && findFloat(f.kind, f.value))) : [];
    if (!toCreateColors.length && !toCreateFloats.length) return binding;
    let collection;
    try {
      collection = trackCreated(figma.variables.createVariableCollection(await uniqueName(cfg.collectionName || "Imported Website")));
    } catch (e) {
      report.warnings.push(`Could not create a variable collection: ${msg2(e)}`);
      report.variables.failed += toCreateColors.length + toCreateFloats.length;
      return binding;
    }
    binding.collection = collection;
    const primaryId = collection.modes[0].modeId;
    collection.renameMode(primaryId, themes ? themes.primary : "Default");
    binding.modeIds.primary = primaryId;
    const modeOf = /* @__PURE__ */ new Map();
    if (cfg.themes.length > 1 && themes) {
      for (const t of themes.all) {
        if (t === themes.primary || !cfg.themes.includes(t)) continue;
        if (!toCreateColors.some((c) => c.alts && c.alts[t])) continue;
        try {
          modeOf.set(t, collection.addMode(t));
        } catch (e) {
          report.warnings.push(`Could not add the "${t}" mode (your Figma plan may allow only a limited number of modes): ${msg2(e)}`);
          break;
        }
      }
    }
    binding.modeIds.byTheme = Object.fromEntries(modeOf);
    report.variables.modes.push(themes ? themes.primary : "Default", ...modeOf.keys());
    for (const c of toCreateColors) {
      try {
        const v = trackCreated(figma.variables.createVariable(c.name, collection, "COLOR"));
        v.setValueForMode(primaryId, { r: c.value.r, g: c.value.g, b: c.value.b, a: 1 });
        for (const [t, mid] of modeOf) {
          const a = c.alts && c.alts[t] && c.alts[t].a >= 0.99 ? c.alts[t] : c.value;
          v.setValueForMode(mid, { r: a.r, g: a.g, b: a.b, a: 1 });
          if (c.alts && c.alts[t]) {
            let m = rev.get(t);
            if (!m) {
              m = /* @__PURE__ */ new Map();
              rev.set(t, m);
            }
            const key = toHex(c.alts[t]);
            if (m.has(key)) m.set(key, null);
            else m.set(key, v);
          }
        }
        created.colors.set(c.key, v);
        report.variables.created++;
      } catch (e) {
        report.variables.failed++;
        report.warnings.push(`Variable "${c.name}" failed: ${msg2(e)}`);
      }
    }
    for (const f of toCreateFloats) {
      try {
        const v = trackCreated(figma.variables.createVariable(f.name, collection, "FLOAT"));
        v.setValueForMode(primaryId, f.value);
        for (const mid of modeOf.values()) v.setValueForMode(mid, f.value);
        created.floats.set(f.key, v);
        report.variables.created++;
      } catch (e) {
        report.variables.failed++;
        report.warnings.push(`Variable "${f.name}" failed: ${msg2(e)}`);
      }
    }
    return binding;
  }
  async function existingCounts() {
    const cols = await figma.variables.getLocalVariableCollectionsAsync();
    const vars = await figma.variables.getLocalVariablesAsync();
    return {
      collections: cols.map((c) => c.name),
      colorCount: vars.filter((v) => v.resolvedType === "COLOR").length,
      floatCount: vars.filter((v) => v.resolvedType === "FLOAT").length
    };
  }

  // src/main/code.ts
  figma.showUI(__html__, { width: 500, height: 700, themeColors: true });
  var post = (m) => figma.ui.postMessage(m);
  var active = null;
  async function availableFonts() {
    var _a;
    const out = {};
    for (const f of await figma.listAvailableFontsAsync()) (out[_a = f.fontName.family] || (out[_a] = [])).push(f.fontName.style);
    return out;
  }
  function countNodes(n) {
    return 1 + n.children.reduce((a, c) => a + countNodes(c), 0);
  }
  async function runImport(requestId, payload) {
    var _a;
    const started = Date.now();
    const job = { id: requestId, cancelled: false };
    active = job;
    beginImport();
    const report = {
      counts: { frames: 0, texts: 0, images: 0, svgs: 0, autoLayouts: 0, components: 0, instances: 0 },
      variables: { created: 0, bound: 0, reused: 0, failed: 0, modes: [] },
      textStyles: 0,
      styles: { created: 0, applied: 0, reused: 0 },
      prototype: { frames: 0, links: 0, found: 0, page: "" },
      fonts: [],
      warnings: [...payload.warnings],
      cancelled: false,
      rootIds: [],
      durationMs: 0
    };
    const total = payload.frames.reduce((a, f) => a + countNodes(f.ir), 0);
    const built = [];
    const builtSpecs = [];
    const extraPages = [];
    try {
      post({ type: "IMPORT_PROGRESS", requestId, stage: "Preparing fonts and variables", done: 0, total });
      const avail = await availableFonts();
      const vars = await prepareVariables(payload.tokens, payload.config, payload.themes, report);
      const styles = await Styles.prepare(payload.tokens, payload.config, report);
      const builder = new Builder(
        payload,
        avail,
        vars,
        styles,
        report,
        () => job.cancelled,
        (done) => post({ type: "IMPORT_PROGRESS", requestId, stage: `Building layers (${built.length + 1}/${payload.frames.length} frames)`, done: Math.min(done, total), total })
      );
      await builder.prepare();
      const origin = figma.viewport.center;
      for (const [index, spec] of payload.frames.entries()) {
        if (job.cancelled) break;
        const root = await builder.buildRoot(spec.ir, spec.name, `${spec.pageId}|${spec.overlayId || ""}|${spec.width}`, spec.theme);
        const tm = spec.theme ? vars.modeIds.byTheme[spec.theme] || (((_a = payload.themes) == null ? void 0 : _a.primary) === spec.theme ? vars.modeIds.primary : void 0) : void 0;
        if (tm && vars.collection) root.setExplicitVariableModeForCollection(vars.collection, tm);
        figma.currentPage.appendChild(root);
        root.x = origin.x + index % 4 * (root.width + 120);
        root.y = origin.y;
        built.push(root);
        builtSpecs.push({ spec, frame: root });
        post({ type: "IMPORT_PROGRESS", requestId, stage: `Created ${built.length}/${payload.frames.length} frames`, done: Math.min(builder.done, total), total });
      }
      if (!job.cancelled) {
        const sections = planBoard(builtSpecs.map((b) => ({ spec: b.spec, width: b.frame.width, height: b.frame.height })));
        for (const plan of sections) {
          const section = trackCreated(figma.createSection());
          section.name = plan.name;
          section.resizeWithoutConstraints(plan.width, plan.height);
          section.x = Math.round(origin.x + plan.x);
          section.y = Math.round(origin.y + plan.y);
          for (const cell of plan.cells) {
            const root = built[cell.index];
            section.appendChild(root);
            root.name = cell.name;
            root.x = cell.x;
            root.y = cell.y;
          }
        }
      }
      if (job.cancelled) {
        finishImport(true);
        report.cancelled = true;
      } else {
        if (payload.config.prototype !== "off" && builtSpecs.length > 1) {
          try {
            const pg = await buildPrototype(builtSpecs, payload.config.prototype, report);
            if (pg) extraPages.push(pg);
          } catch (e) {
            report.warnings.push(`Prototype page failed: ${e instanceof Error ? e.message : String(e)}`);
          }
        }
        builder.finalizeComponents();
        if (builder.compPage) report.warnings.push(`Components were placed on the "Components" page (${report.counts.components}); each place on the canvas now holds an instance.`);
        if (job.cancelled) {
          finishImport(true);
          report.cancelled = true;
        } else {
          built.forEach((r) => report.rootIds.push(r.id));
          if (built.length) {
            figma.currentPage.selection = built;
            figma.viewport.scrollAndZoomIntoView(built);
          }
        }
      }
      finishImport(false);
      report.durationMs = Date.now() - started;
      post({ type: "IMPORT_COMPLETE", requestId, report });
    } catch (e) {
      finishImport(true);
      post({ type: "IMPORT_ERROR", requestId, message: safeText(e instanceof Error ? e.message : e, 500) });
    } finally {
      active = null;
    }
  }
  figma.ui.onmessage = async (raw) => {
    const msg3 = parseUIMessage(raw);
    if (!msg3) return;
    switch (msg3.type) {
      case "GET_AVAILABLE_FONTS":
        post({ type: "AVAILABLE_FONTS", fonts: await availableFonts() });
        break;
      case "GET_VARIABLES":
        post(__spreadValues({ type: "VARIABLES_INFO" }, await existingCounts()));
        break;
      case "FETCH_REQUEST": {
        try {
          const res = await fetch(msg3.url, { headers: { Accept: msg3.as === "text" ? "text/html,application/xhtml+xml,text/css,*/*;q=0.8" : "*/*", "Accept-Language": "en-US,en;q=0.9,fa;q=0.8" } });
          if (!res.ok) {
            post({ type: "FETCH_RESPONSE", id: msg3.id, ok: false, status: res.status, finalUrl: msg3.url, error: `HTTP ${res.status}` });
            break;
          }
          if (msg3.as === "text") post({ type: "FETCH_RESPONSE", id: msg3.id, ok: true, status: res.status, finalUrl: res.url || msg3.url, text: await res.text() });
          else {
            const bytes = new Uint8Array(await res.arrayBuffer());
            if (bytes.length > 15e6) post({ type: "FETCH_RESPONSE", id: msg3.id, ok: false, status: 0, finalUrl: msg3.url, error: "File larger than 15 MB" });
            else post({ type: "FETCH_RESPONSE", id: msg3.id, ok: true, status: res.status, finalUrl: res.url || msg3.url, bytes });
          }
        } catch (e) {
          post({ type: "FETCH_RESPONSE", id: msg3.id, ok: false, status: 0, finalUrl: msg3.url, error: describeError(e) });
        }
        break;
      }
      case "CANCEL_IMPORT":
        if (active && active.id === msg3.requestId) active.cancelled = true;
        break;
      case "START_IMPORT":
        if (active) {
          post({ type: "IMPORT_ERROR", requestId: msg3.requestId, message: "Another import is already running." });
          break;
        }
        await runImport(msg3.requestId, msg3.payload);
        break;
    }
  };
})();
