// Kingdom of Claude: the art kit, drawn in code.
// Buildings, trees, town walls, towers and mill bodies are small 3D models, rendered once per season
// into cached sprites by a tiny software rasterizer. Every model is lit by the same sun as the ground
// and casts its shadow from its real shape, so nothing looks cut out and pasted on.
//
// World space: u and v run along the ground (the town's streets follow them), z is up. The screen is
// x = u - v, y = (u + v) / 2 - z, the same isometric view as village.js.
"use strict";
const A3 = (() => {
  const OUT_HI = 3, OUT_LO = 1;   // sprite pixels per world unit: crisp up to 3x zoom, or a quick version for the wide view
  let OUT = OUT_HI;
  const SS = 2;           // supersampling per output pixel, for smooth edges
  const nrm = (a) => { const l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
  const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  const SUN = nrm([-1.25, 0.75, 1.5]);          // toward the sun: a summer forenoon from the west-north-west, shadows a little longer than the things that cast them
  const proj = (p) => [p[0] - p[1], (p[0] + p[1]) / 2 - p[2]];
  const ground = (p) => [p[0] - SUN[0] * p[2] / SUN[2], p[1] - SUN[1] * p[2] / SUN[2], 0], groundSun = ground;
  // a sprite's shadow as the sun stands now: cast again from its real shape along the turned sunlight (th: the turn from the
  // drawn direction, in the ground plane; L: how much longer it lies), so the foot of the shadow stays under the thing itself.
  // One is kept per sprite, made anew when the sun has moved on (k: the sun's step, 0 for the drawn direction). Always drawn through cast()
  const sunCast = (castAt, S0) => { let key = 0, S = S0; return (th, L, k, high) => {
    if (k !== key) { const c = Math.cos(th) * L, s = Math.sin(th) * L, gu = -SUN[0] / SUN[2], gv = -SUN[1] / SUN[2], du = c * gu - s * gv, dv = s * gu + c * gv; S.shadow.width = S.shadow.height = 0; S = castAt((p) => [p[0] + du * p[2], p[1] + dv * p[2], 0], high); key = k; }   // (the old one's picture given back at once: a town holds hundreds)
    return S; }; };
  const hash = (a, b) => { let h = (Math.imul(a | 0, 374761393) + Math.imul(b | 0, 668265263)) | 0; h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; };
  const vn = (x, y) => {
    const ix = Math.floor(x), iy = Math.floor(y); let fx = x - ix, fy = y - iy; fx = fx * fx * (3 - 2 * fx); fy = fy * fy * (3 - 2 * fy);
    const a = hash(ix, iy), b = hash(ix + 1, iy), c = hash(ix, iy + 1), d = hash(ix + 1, iy + 1);
    return (a + (b - a) * fx) * (1 - fy) + (c + (d - c) * fx) * fy;
  };
  const mix = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
  const mul = (a, k) => [a[0] * k, a[1] * k, a[2] * k];

  // ---------------------------------------------------------------- palette (muted, warm, a little dusty)
  const C = {
    plaster: [214, 203, 176], white: [224, 218, 200], ochre: [204, 180, 136], timber: [74, 56, 40], dtimber: [54, 42, 32],
    stone: [142, 134, 120], dstone: [112, 106, 96], sand: [168, 150, 118], planks: [126, 96, 66], logs: [112, 84, 56],
    thatch: [172, 146, 98], moss: [124, 126, 82], tile: [156, 76, 54], dtile: [118, 58, 46], slate: [92, 105, 118],
    shingle: [112, 98, 82], glass: [38, 42, 50], frame: [62, 46, 32], door: [96, 66, 40], snow: [236, 240, 246],
  };
  // limewashed render in the soft colours of a country village: white, cream, a faded blue, a dusty pink
  const RENDER = [[232, 228, 216], [230, 216, 180], [178, 194, 206], [214, 178, 160], [224, 222, 210]];

  // ---------------------------------------------------------------- painted textures and tree sprites (generated art in assets/gen)
  // Each texture is scaled once to the size it is sampled at (about 3 pixels per world unit for walls and roofs,
  // 1 per unit for the ground), so sampling is a plain lookup. Without them the procedural materials below are used.
  const TEX = { ready: false, t: {}, img: null, imgW: null };
  const TEX_SPEC = { canvas: 256, grass: 256, dirt: 256, cobble: 110, wheat: 96, vegetables: 64, sunflowers: 72,
    roof_tile: 168, slate: 150, thatch: 120, plaster: 180, stone: 144, planks: 120,
    roof_tile_old: 168, plaster_old: 180, thatch_old: 120, brick: 132, siding: 150, rock: 150, spoil: 96 };
  const TREE_IMG = { broad: ["kv-tree-broadleaf-1-4", "kv-tree-broadleaf-2-4", "kv-tree-broadleaf-3-4", "kv-tree-broadleaf-4-4"], birch: ["kv-tree-birch-1-2", "kv-tree-birch-2-2"],
    spruce: ["kv-tree-spruce-1-3", "kv-tree-spruce-2-3", "kv-tree-spruce-3-3"], bush: ["kv-bush-1-3", "kv-bush-2-3", "kv-bush-3-3"] };
  const TREE_IMG_W = { broad: ["kv-tree-broadleaf-w-1-3", "kv-tree-broadleaf-w-2-3", "kv-tree-broadleaf-w-3-3"], birch: ["kv-tree-birch-w-1-2", "kv-tree-birch-w-2-2"],   // winter: bare, and the spruces in snow
    spruce: ["kv-tree-spruce-w-1-3", "kv-tree-spruce-w-2-3", "kv-tree-spruce-w-3-3"], bush: ["kv-bush-w-1-2", "kv-bush-w-2-2"] };
  const loadImg = (src) => new Promise((res) => { const i = new Image(); i.onload = () => res(i); i.onerror = () => res(null); i.src = src; });
  // every picture is kept as .webp (a fraction of the bytes) with the same picture as .png beside it, for a browser that will not take the first
  const loadArt = async (stem) => (await loadImg(stem + ".webp")) || loadImg(stem + ".png");
  // the trees' paintings come in two sets, in leaf (img) and bare (imgW): only what the season on show wants is fetched, the
  // other when a season first asks for it (a day of the turn into or out of winter wants both)
  let artBase = "assets/gen/"; const treeSets = {};
  const treesOf = (key) => { const SI = sinfo(key); return key === "winter" ? ["imgW"] : SI.day > 0 && SI.land ? ["img", "imgW"] : ["img"]; };
  const loadTreeSet = (w) => treeSets[w] || (treeSets[w] = Promise.all(Object.entries(w === "imgW" ? TREE_IMG_W : TREE_IMG).map(async ([k, fs]) => [k, (await Promise.all(fs.map((f) => loadArt(artBase + "trees/" + f)))).filter(Boolean)]))
    .then((sets) => { TEX[w] = Object.fromEntries(sets); return true; }));
  const treesReady = (key) => !TEX.ready || treesOf(key).every((w) => !!TEX[w]);   // (no painted art at all: the drawn trees need nothing)
  const loadTrees = (key) => Promise.all(treesOf(key).map(loadTreeSet));
  async function loadTextures(base = "assets/gen/", season = "summer") {
    artBase = base;
    await Promise.all(Object.entries(TEX_SPEC).map(async ([k, n]) => {
      const im = await loadArt(base + k); if (!im) return;
      const c = document.createElement("canvas"); c.width = n; c.height = n;
      const g = c.getContext("2d"); g.imageSmoothingQuality = "high"; g.drawImage(im, 0, 0, n, n);
      const d = g.getImageData(0, 0, n, n).data; let r = 0, gg = 0, b = 0;
      for (let i = 0; i < d.length; i += 4) { r += d[i]; gg += d[i + 1]; b += d[i + 2]; }
      const m = d.length / 4; TEX.t[k] = { w: n, h: n, d, mean: [r / m, gg / m, b / m] };
    }));
    await loadTrees(season);
    TEX.ready = Object.keys(TEX.t).length === Object.keys(TEX_SPEC).length;
    cache.clear(); hiPx = 0; gen++;
    return TEX.ready;
  }
  const texAt = (k, x, y) => {
    const T = TEX.t[k]; let ix = Math.floor(x) % T.w, iy = Math.floor(y) % T.h; if (ix < 0) ix += T.w; if (iy < 0) iy += T.h;
    const o = (iy * T.w + ix) * 4; return [T.d[o], T.d[o + 1], T.d[o + 2]];
  };
  // the texture's detail, recoloured so that its average is base
  const texTint = (k, x, y, base) => { const T = TEX.t[k], c = texAt(k, x, y); return base ? [c[0] * base[0] / T.mean[0], c[1] * base[1] / T.mean[1], c[2] * base[2] / T.mean[2]] : c; };
  // moss tints a roof rather than covering it: it takes the moss's hue at the tile's own brightness, so courses and gaps still show
  const mossOn = (c, mc, a) => { const l = (c[0] * 0.3 + c[1] * 0.55 + c[2] * 0.15) / 100; return mix(c, mul(mc, Math.max(0.45, Math.min(1.35, l))), a); };
  const hasTex = (k) => TEX.ready && !!TEX.t[k];

  // ---------------------------------------------------------------- materials: albedo at a point on a face
  // s runs along the face from its left end on screen, t is height (walls) or distance up the slope (roofs)
  // each building is new, middling or old: old ones take the weathered textures, and every roof has its own tint
  // WEAR (0 to 1): how long the town has stood, and how long since anyone worked in it. A town left alone does not fall
  // down, but it goes on weathering: grime and damp climb the walls, ivy takes the corners, render flakes off the stone,
  // moss spreads over the roofs and tiles slip. Set while a building is drawn (see building and row below).
  let WEAR = 0;
  const aged = (seed, k) => (hash(seed, 77) < 0.5 + WEAR * 0.5) && hasTex(k + "_old") ? k + "_old" : k;
  const tintOf = (seed, base, to = [128, 104, 84], lo = 0) => { const a = hash(seed, 91), b = hash(seed, 93); return mul(mix(base, to, lo + b * 0.35), 0.84 + 0.26 * a); };
  // weather on top of every material: damp blotches and rain streaks, mud splashed up the foot and moss in it,
  // patched and lichened roofs. Old buildings (half of them) carry twice as much.
  const WEATHERED = new Set(["plaster", "timber", "brick", "siding", "stone", "planks", "logs", "stake"]);
  function matColor(m, s, t, f, seed) {
    let c = matColor0(m, s, t, f, seed);
    const k = m.k, old = Math.min(2.2, (hash(seed, 77) < 0.5 ? 1 : 0.45) * (m.fresh ? 0.4 + 0.6 * WEAR : 1) * (1 + 1.3 * WEAR));
    if (f.wall && WEATHERED.has(k)) {
      const fz = t - f.zb, tz = f.top != null ? f.top - t : 99;
      const dp = vn(s / 6.5 + seed * 0.31, t / 8.5);                                          // damp: broad dark blotches, greener low down
      if (dp > 0.6) c = mix(mul(c, 1 - (dp - 0.6) * 0.75 * old), [70, 78, 52], Math.min(0.25, (dp - 0.6) * 0.8 * old) * (fz < 9 ? 1 : 0.3));
      const st = vn(s / 1.3 + seed, t / 16);                                                  // streaks run down from the eaves and the sills
      if (st > 0.64 && tz < 16) c = mul(c, 1 - (st - 0.64) * 0.7 * old * (1 - Math.max(0, tz - 4) / 14));
      if (k !== "plaster" && k !== "timber" && fz < 6) c = mix(c, [84, 72, 54], 0.38 * Math.pow(1 - fz / 6, 1.3) * (0.6 + 0.4 * vn(s / 2, t)));
      if (fz < 3.2 && vn(s / 2.6 + 7, t / 1.6) > 0.58) c = mix(c, [84, 100, 56], 0.42 * old * (1 - fz / 3.2));   // moss and weeds in the splash zone
      const fd = vn(s / 11 + 3, t / 13 + seed * 0.2);                                         // sun-faded patches
      if (fd > 0.68) c = mix(c, [196, 186, 164], (fd - 0.68) * 0.6 * old);
      if (WEAR > 0.2) {
        if (k === "plaster" && vn(s / 3.2 + seed * 0.7, t / 2.6) > 0.8 - 0.14 * WEAR) c = mix(c, hash(Math.floor(s / 2), Math.floor(t / 1.5) + seed) < 0.5 ? [150, 118, 96] : [132, 126, 116], 0.7);   // render flaked off, the brick and stone showing
        const iv = vn(s / 4.5 + seed * 1.3, t / 5) + (hash(seed, 55) < 0.25 + 0.5 * WEAR ? 0 : -1);   // ivy up some of the walls, from the ground
        if (iv > 0.56 && fz < 4 + 16 * WEAR * vn(s / 2 + 5, seed)) c = mix(c, vn(s * 1.7, t * 1.7) > 0.5 ? [58, 82, 40] : [84, 108, 52], Math.min(0.85, (iv - 0.56) * 5));
      }
    } else if (f.roof && (k === "tile" || k === "slate" || k === "shingle" || k === "thatch")) {
      const pj = Math.floor(t / 4.2), pi = Math.floor(s / 5 + (pj % 2) * 0.5), ph = hash(pi * 31 + pj, seed + 3);
      if (ph < 0.06 * old * 2) {   // a patch mended with newer stuff: a few tiles' worth, its edge following the courses, fading in rather than a hard square
        const eu = Math.abs((s / 5 + (pj % 2) * 0.5) % 1 - 0.5) * 2, ev = Math.abs((t / 4.2) % 1 - 0.5) * 2, a = Math.min(1, (1 - Math.max(eu, ev) + 0.25 * (vn(s * 1.3, t * 1.3 + seed) - 0.5)) * 3.5);
        if (a > 0) c = k === "thatch" ? mix(c, [196, 172, 112], 0.45 * a) : mul(c, 1 + (ph < 0.05 * old ? -0.16 : 0.13) * a);
      }
      if (k !== "thatch" && hash(Math.floor(s * 2.2), Math.floor(t * 2.2) + seed) > 0.992 - 0.01 * old) c = mix(c, [188, 182, 140], 0.6);   // lichen
      const sag = vn(s / 18 + seed, t / 30);
      if (sag > 0.66) c = mul(c, 1 - (sag - 0.66) * 0.55 * old);                              // a sag where the old roof has settled
      // wear that reads from afar: each roof its own tint, broad dark weathering, moss and soot, rain streaks down the slope
      const tr = hash(seed, 13), tg = hash(seed, 29);
      c = [c[0] * (0.9 + tr * 0.16), c[1] * (0.92 + tg * 0.12), c[2] * (0.92 + (1 - tr) * 0.12)];
      if (k === "tile") {   // tiles from different kilns and of different ages: some weathered to brown, some pale and sandy, some a deep burnt red
        const fam = hash(seed, 17);
        if (fam < 0.3) c = mix(c, [124, 89, 73], 0.36);
        else if (fam < 0.5) c = mix(c, [202, 142, 92], 0.38);
        else if (fam < 0.65) c = mix(c, [142, 52, 40], 0.34);
      }
      if (f.t1 > 4 && !m.ridge) c = mul(c, 0.92 + 0.17 * t / f.t1);   // weather pales the high courses
      const bl = vn(s / 9 + seed * 0.7, t / 7 + 3);
      if (bl > 0.52) c = mix(mul(c, 1 - (bl - 0.52) * 0.6 * old), k === "thatch" ? [92, 86, 52] : [92, 96, 68], Math.min(0.35, (bl - 0.52) * 0.9 * old));
      else if (bl < 0.26 && k !== "thatch") c = mix(c, [190, 176, 150], (0.26 - bl) * 0.6 * old);   // sun-bleached
      const rs = vn(s / 1.5 + seed, t / 12);
      if (rs > 0.64) c = mul(c, 1 - (rs - 0.64) * 0.55);
      if (WEAR > 0.2) {
        const mo = vn(s / 5 + seed * 0.9, t / 4 + 1);   // moss spreading in cushions over the roof
        if (mo > 0.68 - 0.16 * WEAR) c = mossOn(c, vn(s * 2, t * 2) > 0.5 ? [92, 106, 58] : [118, 124, 70], Math.min(0.5, (mo - 0.68 + 0.16 * WEAR) * 3) * WEAR);
        if (k !== "thatch") {   // a slipped tile, the dark batten showing: one tile's width, a short dark slot under the course above, not a black square
          const tj = Math.floor(t / 2.9), su = s / 2.5 + (tj % 2) * 0.5, tv = t / 2.9 - tj;
          if (tv > 0.3 && hash(Math.floor(su) * 13 + tj, seed + 7) > 0.991 - 0.02 * WEAR) c = mul(c, 0.52 + 0.3 * (1 - tv) + (Math.abs(su % 1 - 0.5) > 0.38 ? 0.2 : 0));
        }
      }
    }
    return c;
  }
  function matColor0(m, s, t, f, seed) {
    const k = m.k;
    if (m.plinth && f.wall && t - f.zb < m.plinth) return stone(s, t, seed, m.pc || C.stone);
    if (k === "plaster" || k === "timber") {
      let c = hasTex("plaster") ? texTint(aged(seed, "plaster"), s * 3 + seed * 37, -t * 3, mul(m.c || C.plaster, 0.92 + 0.12 * hash(seed, 95))) : mul(m.c || C.plaster, 0.9 + 0.1 * vn(s / 6, t / 6) + 0.06 * vn(s / 1.7, t / 1.7));
      if (m.fresh) c = mix(c, mul(m.c, 0.96 + 0.06 * vn(s / 5, t / 5)), 0.6);   // limewash kept up: the colour reads, the texture only shows through
      const fz = t - f.zb, tz = f.top != null ? f.top - t : 99;
      if (fz < 10) c = mix(c, [86, 74, 56], (m.fresh ? 0.3 : 0.5) * Math.pow(1 - fz / 10, 1.4) * (0.6 + 0.4 * vn(s / 2, t)));   // splash and grime at the foot
      const rs = vn(s / 1.6, t / 22);                                                       // rain streaks down from the eaves
      if (rs > 0.6) c = mul(c, 1 - (rs - 0.6) * 0.45 * (tz < 12 ? 1 : 0.6));
      if (k === "plaster" && !hasTex("plaster")) {
        const lp = vn(s / 5 + 3.1, t / 4 + seed * 0.37);                                   // render fallen away, showing stone
        if (lp > 0.79) { const st = stone(s, t, seed, [138, 112, 90]); c = lp > 0.81 ? st : mix(c, [120, 108, 90], 0.6); }
      }
      if (k === "timber" && f.wall) {
        const tc = m.tc || C.timber, post = m.post || 11, sp = ((s % post) + post) % post;
        if (sp < 2.1 || s < 1.8 || s > f.sw - 1.8) return mul(tc, 0.9 + 0.2 * vn(s * 2, t / 3));
        for (const fl of m.floors || []) if (Math.abs(t - fl) < 1.2) return mul(tc, 0.95 + 0.1 * vn(s / 2, t));
        if (f.top != null && f.top - t < 1.6) return tc;
        if (m.brace && t > (m.floors && m.floors[0] || 0) + 1) {          // diagonal braces in the upper panels
          const panel = Math.floor(s / post), x = sp - 2.1, h = post - 2.1, lo = m.floors ? m.floors[m.floors.length - 1] : f.zb;
          const y = (t - lo) / Math.max(1, ((f.top ?? t) - lo)) * h;
          if (panel % 2 === 0 && Math.abs(x - y) < 1.1) return tc;
          if (panel % 2 === 1 && Math.abs(h - x - y) < 1.1) return tc;
        }
      }
      return c;
    }
    if ((k === "brick" || k === "siding") && hasTex(k)) {   // red brick or painted board walls, grimy at the foot
      let c = texAt(k, s * 3 + seed * 17, -t * 3);
      if (m.c) c = mix(c, m.c, 0.35);
      const fz = t - f.zb;
      if (fz < 8) c = mix(c, [86, 74, 56], 0.45 * Math.pow(1 - fz / 8, 1.4) * (0.6 + 0.4 * vn(s / 2, t)));
      return c;
    }
    if (k === "brick") return stone(s, t, seed, [150, 82, 64]);
    if (k === "siding") return mul([118, 132, 140], 0.9 + 0.1 * vn(s, t / 6));
    if (k === "stone" && m.moss) {   // old river masonry: moss and lichen in patches, thickest near the water
      const c = stone(s, t, seed, m.c || C.stone), mz = vn(s / 3.2 + seed, t / 2.4) * 0.75 + vn(s, t) * 0.25 + Math.max(0, 3 - t) * 0.09;
      return mz > 0.62 ? mix(c, mz > 0.7 ? [70, 86, 48] : [104, 112, 70], Math.min(0.75, (mz - 0.62) * 5)) : c;
    }
    if (k === "stone") return stone(s, t, seed, m.c || C.stone);
    if (k === "planks" && hasTex("planks")) return texTint("planks", s * 3 + seed * 13, -t * 3, m.c || C.planks);
    if (k === "planks") {
      const b = Math.floor(s / 3.6), e = s - b * 3.6, c = mul(m.c || C.planks, 0.86 + 0.24 * hash(b, seed) + 0.08 * vn(s, t / 7));
      return e < 0.55 ? mul(c, 0.62) : c;
    }
    if (k === "logs") {
      const r = Math.floor(t / 3.2), e = t - r * 3.2, c = mul(m.c || C.logs, 0.9 + 0.16 * hash(r, seed) + 0.06 * vn(s / 3, r));
      return mul(c, 0.72 + 0.34 * Math.sin(Math.PI * e / 3.2));
    }
    if (k === "thatch") {
      const base = m.c || C.thatch, st = vn(s * 1.6, t / 5) * 0.55 + vn(s * 5, t / 2) * 0.25, layer = (t % 5.5) < 0.8 ? 0.78 : 1;
      let c = hasTex("thatch") ? mul(texTint(aged(seed, "thatch"), s * 3 + seed * 7, -t * 3, tintOf(seed, base)), 0.9 + 0.1 * layer) : mul(base, (0.74 + 0.42 * st) * layer);
      if (hasTex("thatch")) c = mul(mix(c, tintOf(seed, base), 0.34), 0.9 + 0.2 * vn(s * 4.5 + seed, t / 3.5));   // the courses softened, and the straw combed down the slope: a coat of thatch, not rows of boards
      c = mix(c, [118, 104, 80], Math.max(0, vn(s / 10, t / 8) - 0.45) * 0.9);                  // grey weathered patches
      if (m.moss) c = mix(c, [96, 108, 64], Math.min(0.55, Math.max(0, vn(s / 9, t / 9) - 0.55) * 1.6));
      if (m.ridge) {   // the ridge wrap: paler new straw, hazel liggers pinned along it and crossed between
        const x = ((s + t * 1.1) % 3.2 + 3.2) % 3.2, y = ((s - t * 1.1) % 3.2 + 3.2) % 3.2;
        if (Math.abs(t - 0.7) < 0.24 || Math.abs(t - (f.t1 || 4) + 0.9) < 0.22 || ((x < 0.26 || y < 0.26) && t > 0.7 && t < (f.t1 || 4) - 0.9)) c = mix(c, [84, 62, 42], 0.62);
        return c;
      }
      if (t < 2.4) c = mul(c, 0.7);                                                         // the cut edge at the eave
      return c;
    }
    if (k === "tile" || k === "slate" || k === "shingle") {
      const rh = k === "slate" ? 3 : k === "tile" ? 3.8 : 3.4, tw = k === "slate" ? 4.6 : k === "tile" ? 4.4 : 3.4;
      const r = Math.floor(t / rh), e = (t - r * rh) / rh, sx = s + (r % 2) * tw / 2, ti = Math.floor(sx / tw), ex = sx - ti * tw;
      const base = m.c || C[k], hv = hash(ti * 7 + r, seed);
      // three tones of tile, a few odd ones (replaced, burnt, faded), and broad weathering across the roof
      const tk = k === "slate" ? "slate" : k === "tile" ? "roof_tile" : null;
      let c;
      if (tk && hasTex(tk)) c = mul(texTint(tk === "roof_tile" ? aged(seed, tk) : tk, s * 3 + seed * 41, -t * 3, k === "tile" ? tintOf(seed, base, [132, 58, 42], 0.12) : tintOf(seed, base, [86, 94, 108])), 0.92 + 0.16 * vn(s / 14, t / 10));
      else {
        c = hv < 0.12 ? mul(base, 0.68) : hv > 0.9 ? mix(base, [176, 150, 120], 0.35) : mul(base, 0.84 + 0.3 * hash(ti * 3 + r * 5, seed + 1));
        c = mul(c, 0.86 + 0.22 * vn(s / 14, t / 10));
        c = mul(c, e < 0.2 ? 0.58 : 0.84 + 0.26 * e);                                          // each course overlaps the one below
        if (ex < 0.5) c = mul(c, 0.72);
      }
      if (k === "tile" && hash(seed, 77) < 0.5) { const bh = vn(s / 3.2 + seed, t / 2.6) * 0.75 + vn(s, t) * 0.25; if (bh > 0.78 && t > 3) c = bh > 0.81 ? mul([60, 44, 34], 0.8 + 0.4 * hash(Math.floor(s / 1.3), Math.floor(t / 1.3))) : mul(c, 0.6); }
      if (t < 0.8) c = mul(c, 0.66);                                                          // the lowest course's edge, in its own shadow over the eave
      const streak = vn(s / 2.2, t / 26);                                                   // rain streaks and soot down the slope
      if (streak > 0.68) c = mul(c, 1 - (streak - 0.68) * 0.9);
      const mz = vn(s / 7, t / 7) * 0.7 + vn(s / 2, t / 2) * 0.3, mt = m.moss ? 0.5 : k === "slate" ? 0.72 : 0.64;
      const lo = f.t1 ? Math.max(0, 1 - t / (f.t1 * 0.75)) : 1;                               // moss, thickest along the eaves and thinning up the slope
      if (mz > mt - 0.08 * lo && lo > 0) c = mossOn(c, [92, 104, 60], Math.min(0.5, (mz - mt + 0.08 * lo) * 2.2) * (0.4 + 0.6 * lo));
      return c;
    }
    if (k === "fascia") return mul(C.dtimber, 0.9 + 0.2 * vn(s, t));
    if (k === "stake") { const e = Math.max(0, Math.min(1, s / Math.max(0.5, f.sw))); return mul(m.c, (0.6 + 0.52 * Math.sin(Math.PI * e)) * (0.86 + 0.22 * vn(s * 4 + seed, t / 6)) * (vn(s * 9, t / 2.5 + seed) > 0.78 ? 0.78 : 1)); }   // a round trunk, darker to its edges, the bark furrowed
    if (k === "soil") { const c = hasTex("dirt") ? texTint("dirt", s * 2.2 + seed * 9, t * 2.2, m.c) : m.c; return mul(c, 0.8 + 0.3 * vn(s / 2.2 + seed, t / 1.6) + 0.1 * hash(Math.floor(s * 2), Math.floor(t * 2))); }   // dug earth: clods and damp patches
    if (k === "ridge") { const e = ((s % m.n) + m.n) % m.n; return mul(m.c, e < 0.34 ? 0.6 : 0.9 + 0.22 * hash(Math.floor(s / m.n), seed)); }   // ridge tiles butted end to end, each its own shade
    if (k === "thatchcut") { const b = tintOf(seed, m.c); return mul(mix(b, [96, 80, 56], 0.45), 0.78 + 0.3 * vn(s * 2.6, t * 1.2) + 0.12 * hash(Math.floor(s * 3), seed)); }   // the cut ends of the straw, darker and close-packed
    if (k === "awning") return mul(Math.floor(s / 1.6) % 2 ? m.c : m.c2, 0.9 + 0.1 * vn(s / 2, t) - (t < 0.8 ? 0.12 : 0));
    if (k === "flat") return m.c;
    if (k === "rock") {   // living rock: broad pale and dark beds, a grain, cracks; turf creeping up its foot and lying on its flatter shoulders
      const b = vn(s / 5 + seed, t / 3.4), g = vn(s * 1.3 + 3, t * 1.3 + seed), cr = vn(s / 1.7 + 11, t / 7 + seed);
      const tk = m.heap ? "spoil" : "rock";   // the painted rock face (and loose spoil for a heap), where it has loaded
      let c = hasTex(tk) ? mul(texTint(tk, s * 3 + seed * 23, -t * 3, m.c), 0.86 + 0.22 * b) : mul(m.c, (0.8 + 0.36 * b) * (0.9 + 0.2 * g));
      if (!hasTex(tk) && b > 0.6) c = mix(c, [156, 146, 124], (b - 0.6) * 1.1);
      if (!hasTex(tk) && Math.abs(cr - 0.5) < 0.016) c = mul(c, 0.74);
      if (m.heap) return c;
      const tz = m.tz || 2.5, turf = SEAS === "autumn" ? [128, 116, 62] : SEAS === "winter" ? [150, 150, 132] : [100, 112, 58], gz = (PZ - tz - tz * 2.8 * vn(s / 4 + 7, t / 4 + seed)) * 2.5 / tz;
      if (gz < 0) c = mix(c, mul(turf, 0.85 + 0.3 * g), Math.min(0.9, -gz * 0.5));
      else if (f.n[2] > 0.8 && vn(s / 3 + 5, t / 3 + seed) > 0.52) c = mix(c, mul(turf, 0.8 + 0.3 * g), 0.6);
      return c;
    }
    if (k === "water") {   // still water in a basin, rippled and catching the sky; or a thin fall of it, streaked white
      if (SEAS === "winter") {   // frozen: the falls hang as icicles, the basin is a sheet of grey-white ice, cracked, with snow blown over part of it
        if (m.fall) return mix([206, 222, 232], [244, 248, 250], vn(s * 2.5, t / 2));
        const ic = mix([176, 192, 200], [226, 232, 236], vn(s / 2.2 + seed, t / 2.2)), ck = vn(s / 1.1 + 5, t / 3.5 + seed);
        return Math.abs(ck - 0.5) < 0.02 ? mul(ic, 0.82) : vn(s / 3 + 9, t / 3 + seed) > 0.6 ? [236, 240, 246] : ic;
      }
      if (m.fall) return mul(mix(m.c, [236, 244, 246], vn(s * 2, t / 1.2) * 0.6), 0.9 + 0.2 * vn(s * 3, t));
      const x = s - f.sw / 2, y = t - f.t1 / 2, r = 2 * Math.sqrt(x * x + y * y) / f.sw;
      const rp = vn((x - y) / 2.8 + seed, (x + y) * 1.6);   // slivers of sky across the ripples
      const foam = f.sw > 10 ? Math.max(0, 1 - Math.abs(r - 0.63 + (rp - 0.5) * 0.15) * 12) : 0;
      const c = mul(m.c, 0.86 + 0.39 * rp - 0.32 * Math.max(0, (r - 0.76) * 4));
      const glint = Math.max(0, rp - 0.7) * 2.6;
      return mix(c, [210, 242, 246], Math.max(foam * rp * rp, glint));
    }
    if (k === "setts") {   // a paved bridge deck: rows of small squared setts, worn smooth and pale down the middle where the wheels run
      const rw = t / 1.7, ri = Math.floor(rw), a = s / 2.2 + (ri % 2) * 0.5, b = Math.floor(a), hv = hash(b * 13 + ri, seed), ex = a - b, ey = rw - ri;
      let c = mul(mix(m.c, hash(b + 7, ri * 3 + seed) < 0.3 ? [138, 116, 92] : [112, 110, 104], 0.35), 0.78 + 0.34 * hv + 0.06 * vn(s / 3, t / 3));
      c = mul(c, 1.06 - 0.16 * Math.hypot(ex - 0.5, ey - 0.5));   // each stone's crown worn bright
      return ex < 0.1 || ey < 0.12 ? mul(m.c, 0.5) : c;
    }
    if (k === "heap") { const hv = hash(Math.floor(s * 1.6) + seed, Math.floor(t * 1.6)); return mul(m.c, hv < 0.18 ? 0.62 : 0.84 + 0.36 * hv); }   // a heap of produce: each apple, onion or loaf its own shade, dark gaps between
    if (k === "cloth") {   // painted canvas: its wrinkles and weave, fine on a coat, broad on an awning; and a fold hanging down the cloth
      if (hasTex("canvas")) { const q = m.fine ? 4 : 1, T = TEX.t.canvas, x = texAt("canvas", s * 3 * q + seed * 17, -t * 3 * q + seed * 5), l = (x[0] + x[1] + x[2]) / (T.mean[0] + T.mean[1] + T.mean[2]), k2 = Math.max(0.45, 1 + (l - 1) * (m.fine ? 2.4 : 2.0));   // the canvas light and dark, drawn up so its folds read
        return mul(m.c, k2 * (0.9 + 0.18 * vn(s / 0.8 + seed * 0.1, t / 4.5))); }
      return mul(m.c, 0.82 + 0.26 * vn(s / 0.8 + seed * 0.1, t / 4.5) + 0.06 * hash(Math.floor(s * 3), Math.floor(t * 3)));
    }
    return [255, 0, 255];
  }
  function stone(s, t, seed, base) {
    if (hasTex("stone")) return texTint("stone", s * 3 + seed * 29, -t * 3, base);
    const rh = 4.2, r = Math.floor(t / rh), e = t - r * rh, off = (r % 2) * 3.7, L = 6.5 + 2.5 * hash(r, 11);
    const b = Math.floor((s + off) / L), ex = (s + off) - b * L, h = hash(b * 31 + r, seed);
    let c = mul(base, 0.8 + 0.32 * h + 0.07 * vn(s / 2, t / 2));
    c = mix(c, [150, 136, 110], hash(b + 5, r + seed) * 0.25);
    if (e < 0.6 || ex < 0.6) c = mul(base, 0.62);
    return c;
  }
  // ---- a season, or a day of the turn from one to the next ("winter>spring:2": the second of its three days, see seasonSpan
  // in village.js). from, to, day (0: a whole season), t (how far turned), dom (the one with the upper hand), and how much
  // snow lies that day: on the ground, on the roofs, on the spruces; the ice on the rivers, the hoar frost
  const SINFO = new Map();
  function sinfo(key) {
    let v = SINFO.get(key); if (v) return v;
    const m = /^([a-z]+)>([a-z]+):([123])$/.exec(key || "");
    if (!m) { const w = key === "winter" ? 1 : 0; v = { key, from: key, to: key, day: 0, t: 0, dom: key, land: null, wK: w, snow: w, roof: w, tsnow: w, ice: w, frost: 0 }; }
    else {
      const from = m[1], to = m[2], day = +m[3], k = day - 1, out = from === "winter", into = to === "winter", pick = (a, b) => out ? a[k] : into ? b[k] : 0;
      v = { key, from, to, day, t: day / 4, dom: day >= 2 ? to : from, land: out ? to : into ? from : null, wK: out ? 1 - day / 4 : into ? day / 4 : 0,
        snow: pick([0.7, 0.4, 0.12], [0.06, 0.42, 0.8]), roof: pick([0.72, 0.42, 0.14], [0.08, 0.45, 0.8]), tsnow: pick([0.6, 0.28, 0.06], [0.06, 0.4, 0.75]),
        ice: pick([0.65, 0.3, 0], [0, 0.3, 0.65]), frost: pick([0, 0, 0], [0.55, 0.45, 0.3]) };
    }
    SINFO.set(key, v); return v;
  }
  const domOf = (key) => sinfo(key).dom;
  let PZ = 0, SEAS = "summer";   // set by the rasterizer: the height of the point being coloured, and the season
  let LIT = 0;   // set by decal when the point is a window's glass that is lit at night
  // windows, doors, a clock: drawn on the face before its material
  function decal(f, s, t) {
    for (const d of f.dec || []) {
      const x = s - d.s, y = t - d.t;
      if (d.sh && y >= 0 && y <= d.h && ((x < 0 && x > -d.w * 0.48) || (x > d.w && x < d.w * 1.48))) {   // painted shutters folded back beside the window
        const ex = x < 0 ? -x : x - d.w, c = mul(d.sh, 0.86 + 0.22 * vn(s * 3, t / 2));
        return ex < 0.35 || y < 0.35 || y > d.h - 0.35 || Math.abs(y - d.h / 2) < 0.3 ? mul(c, 0.7) : c;
      }
      if ((d.k === "win" || d.k === "door") && !d.arch && d.w < 12 && f.mat) {   // a sill under a window and a lintel over it (and over a door): timber in a framed or boarded wall, dressed stone in masonry
        const mk = f.mat.k, wood = mk === "timber" || mk === "planks" || mk === "logs" || mk === "siding", ms = mk === "stone" || mk === "brick";
        if (d.k === "win" && y < 0 && y > -0.75 && x > -0.55 && x < d.w + 0.55) return wood ? mul([112, 86, 60], 0.9 + 0.2 * vn(s * 2, 1)) : mul([186, 178, 160], y > -0.22 ? 0.72 : 0.95 + 0.1 * vn(s * 2, 3));
        if (y > d.h && y < d.h + (ms ? 1.15 : 0.8) && x > -0.6 && x < d.w + 0.6) return wood || mk === "plaster" ? mul(C.dtimber, 0.9 + 0.25 * vn(s * 1.5, 2)) : mul([170, 162, 146], (x + 0.6) % 1.9 < 0.28 ? 0.7 : 0.92 + 0.12 * hash(Math.floor((x + 0.6) / 1.9), 5));
      }
      if (x < 0 || x > d.w || y < 0 || y > d.h + (d.arch ? d.w / 2 : 0)) continue;
      let inside = y <= d.h;
      if (d.arch && !inside) { const cx = d.w / 2, dy = y - d.h; inside = (x - cx) ** 2 + dy * dy <= cx * cx; }
      if (!inside) continue;
      if (d.k === "clock") {
        const cx = d.w / 2, cy = d.h / 2, r = Math.hypot(x - cx, y - cy);
        if (r > cx) continue; if (r > cx - 0.9) return C.frame;
        const a = Math.atan2(y - cy, x - cx);
        if ((Math.abs(a - 1.1) < 0.12 && r < cx * 0.7) || (Math.abs(a - Math.PI / 2) < 0.14 && r < cx * 0.85)) return C.dtimber;
        return [226, 218, 196];
      }
      if (d.k === "gate") {   // a gateway: a dressed stone arch, dark passage, the portcullis half raised
        const ring = y > d.h ? (x - d.w / 2) ** 2 + (y - d.h) ** 2 > (d.w / 2 - 1.2) ** 2 : x < 1.2 || x > d.w - 1.2;
        if (ring) return mul([150, 140, 124], 0.85 + 0.2 * hash(Math.floor(x * 1.3 + y), 4));
        if (y > d.h * 0.45 && ((x - 1.2) % 1.9 < 0.5 || y % 2.3 < 0.5)) return [62, 58, 54];
        return y > d.h * 0.45 ? [26, 24, 24] : [34, 30, 28];
      }
      if (d.k === "slit") {   // an arrow slit: a dark slot in a dressed stone surround
        if (x < 0.55 || x > d.w - 0.55 || y < 0.6 || y > d.h - 0.6) return mul([164, 156, 140], 0.9 + 0.15 * hash(Math.floor(y * 2), 6));
        return [28, 26, 26];
      }
      const fw = d.k === "win" ? 0.62 : 0.85, edge = x < fw || x > d.w - fw || y < fw || (!d.arch && y > d.h - fw);
      if (d.k === "door") {
        if (edge) return C.dtimber;
        const b = Math.floor((x - fw) / 2.4), e2 = (x - fw) - b * 2.4;
        const c = mul(d.c || C.door, 0.85 + 0.25 * hash(b, 3) + 0.06 * vn(x, y / 5));
        if (Math.abs(y - d.h * 0.62) < 0.6 || Math.abs(y - d.h * 0.22) < 0.6) return (x - fw) < d.w * 0.62 ? [52, 46, 42] : mul(c, 0.7);   // strap hinges of black iron, reaching across from the hanging side
        if (Math.hypot(x - d.w + fw + 1.1, y - d.h * 0.45) < 0.5) return [40, 36, 34];   // the ring of the latch
        if (y < 0.7) return mul(c, 0.55);   // the foot of the door, dark with wet and kicks
        return e2 < 0.45 ? mul(c, 0.68) : c;
      }
      if (d.k === "win") {
        const fr = f.mat && (f.mat.k === "plaster" || f.mat.k === "stone" || f.mat.k === "brick" || f.mat.k === "siding") ? [214, 208, 192] : [104, 80, 56];   // (a framed house's casements: oak, paler than the dark posts round them)
        if (edge) return x < fw * 0.45 || y > d.h - fw * 0.45 ? mul(fr, 0.74) : fr;   // the frame, its outer arris in shade
        if (Math.abs(x - d.w / 2) < 0.32 || (d.h > 4.6 && Math.abs(y - d.h * 0.55) < 0.32)) return fr;
        LIT = hash(Math.floor(d.s * 7 + d.t * 3), Math.floor(d.w * 5 + f.n[0] * 11 + f.n[1] * 17)) < 0.7 ? 1 : 0;   // the glass: most panes lit after dark (see lit)
        if (y > d.h - 1.3 || x < fw + 0.35) return mul(C.glass, 0.62);   // the reveal: the frame's own shadow across the head and down one side
        // old glass in small leaded panes: dark indoors behind it, a sheen of sky low and to one side, and here and there a pane that catches the light
        const pu = (x + y * 0.9) / 1.15, pv = (x - y * 0.9) / 1.15, lead = Math.min(pu - Math.floor(pu), pv - Math.floor(pv)) < 0.16;
        let g = mix(C.glass, [104, 120, 134], Math.max(0, Math.min(0.75, 0.15 + 0.6 * (x / d.w) - 0.5 * (y / d.h))));
        if (hash(Math.floor(pu) * 7 + Math.floor(d.s * 3), Math.floor(pv) + Math.floor(d.t * 5)) > 0.8) g = mix(g, [150, 166, 176], 0.5);
        return lead ? mul(g, 0.62) : g;
      }
      if (d.k === "sill") return mul(C.stone, 1.1);
    }
    return null;
  }

  // ---------------------------------------------------------------- model building
  class Model {
    constructor(seed) { this.f = []; this.seed = seed; this.chims = []; this.flags = []; }
    // a pole for the town's pennant: the cloth itself is flown by village.js from the pole's head, in the town's own colours (s: its size)
    flag(u, v, z, h = 12, s = 1) { this.sbox(u - 0.3, u + 0.3, v - 0.3, v + 0.3, z, z + h, { k: "flat", c: [70, 54, 40] }, { k: "flat", c: [176, 150, 84] }); this.flags.push([u, v, z + h, s]); }
    face(pts, mat, center, o = {}) {
      let n = [0, 0, 0];
      for (let i = 0; i < pts.length; i++) {
        const a = pts[i], b = pts[(i + 1) % pts.length];
        n[0] += (a[1] - b[1]) * (a[2] + b[2]); n[1] += (a[2] - b[2]) * (a[0] + b[0]); n[2] += (a[0] - b[0]) * (a[1] + b[1]);
      }
      n = nrm(n);
      const ctr = pts.reduce((a, p) => [a[0] + p[0] / pts.length, a[1] + p[1] / pts.length, a[2] + p[2] / pts.length], [0, 0, 0]);
      if (dot(n, [ctr[0] - center[0], ctr[1] - center[1], ctr[2] - center[2]]) < 0) n = [-n[0], -n[1], -n[2]];
      const wall = Math.abs(n[2]) < 0.2;
      let e1 = Math.hypot(n[0], n[1]) < 1e-6 ? [1, 0, 0] : nrm([-n[1], n[0], 0]);
      if (e1[0] - e1[1] < 0) e1 = [-e1[0], -e1[1], -e1[2]];
      let e2 = wall ? [0, 0, 1] : nrm(cross(n, e1)); if (e2[2] < 0) e2 = [-e2[0], -e2[1], -e2[2]];
      const s0 = Math.min(...pts.map((p) => dot(p, e1))), s1 = Math.max(...pts.map((p) => dot(p, e1)));
      const t0 = wall ? 0 : Math.min(...pts.map((p) => dot(p, e2))), t1 = wall ? null : Math.max(...pts.map((p) => dot(p, e2))) - t0;
      const zs = pts.map((p) => p[2]);
      if (o.abs) this.f.push({ pts, mat, n, d: dot(n, pts[0]), vis: n[0] + n[1] + n[2], wall, e1, e2, s0: 0, t0: 0, t1: null, sw: 1e9,
        zb: o.zb ?? Math.min(...zs), top: null, eave: false, dec: null, roof: false, nosnow: !!o.nosnow, noshadow: !!o.noshadow, sm: o.sm || null });
      else this.f.push({ pts, mat, n, d: dot(n, pts[0]), vis: n[0] + n[1] + n[2], wall, e1, e2, s0, t0, t1, sw: s1 - s0,
        zb: o.zb ?? Math.min(...zs), top: o.top ?? (wall ? Math.max(...zs) : null), eave: o.eave ?? null, dec: o.dec || null, roof: !wall && n[2] > 0.25, nosnow: !!o.nosnow, noshadow: !!o.noshadow, sm: o.sm || null });
    }
    // a box; o.dec = { u: [...], v: [...] } decals on the +u and +v faces; o.top = material for the top or null
    box(u0, u1, v0, v1, z0, z1, mat, o = {}) {
      const c = [(u0 + u1) / 2, (v0 + v1) / 2, (z0 + z1) / 2], w = { zb: o.zb ?? z0, eave: o.eave ?? null };
      this.face([[u1, v0, z0], [u1, v1, z0], [u1, v1, z1], [u1, v0, z1]], mat, c, { ...w, dec: o.dec && o.dec.u });
      this.face([[u0, v1, z0], [u1, v1, z0], [u1, v1, z1], [u0, v1, z1]], mat, c, { ...w, dec: o.dec && o.dec.v });
      this.face([[u0, v0, z0], [u0, v1, z0], [u0, v1, z1], [u0, v0, z1]], mat, c, w);
      this.face([[u0, v0, z0], [u1, v0, z0], [u1, v0, z1], [u0, v0, z1]], mat, c, w);
      if (o.top !== null) this.face([[u0, v0, z1], [u1, v0, z1], [u1, v1, z1], [u0, v1, z1]], o.top || mat, c);
    }
    // a pitched roof over [u0,u1]x[v0,v1] from wall height z1, ridge along axis "u" or "v"
    gable(u0, u1, v0, v1, z1, rise, axis, mat, oh, gmat, gdec) {
      const thatch = mat.k === "thatch", F = thatch ? { k: "thatchcut", c: mat.c || C.thatch } : { k: "fascia" }, th = thatch ? 2.5 : 1.4;   // thatch is laid thick: its cut edge shows at the eaves and up the verge
      const fo = thatch ? { nosnow: true, eave: false, zb: -9 } : { nosnow: true };
      if (axis === "v") {   // mirror the u version
        const sw = (p) => [p[1], p[0], p[2]], tmp = new Model(this.seed);
        tmp.gable(v0, v1, u0, u1, z1, rise, "u", mat, oh, gmat, gdec);
        for (const f of tmp.f) { const c = f.pts.reduce((a, p) => [a[0] + p[1] / f.pts.length, a[1] + p[0] / f.pts.length, a[2] + p[2] / f.pts.length], [0, 0, 0]);
          this.face(f.pts.map(sw), f.mat, [c[0] - f.n[1], c[1] - f.n[0], c[2] - f.n[2]], { dec: f.dec, zb: f.zb, top: f.top, eave: f.eave, nosnow: f.nosnow }); }
        return;
      }
      const vm = (v0 + v1) / 2, k = rise / ((v1 - v0) / 2), ze = z1 - oh * k, zr = z1 + rise, c = [(u0 + u1) / 2, vm, z1 - 5];
      const a = u0 - oh, b = u1 + oh;
      this.face([[a, v1 + oh, ze], [b, v1 + oh, ze], [b, vm, zr], [a, vm, zr]], mat, c);
      this.face([[a, v0 - oh, ze], [a, vm, zr], [b, vm, zr], [b, v0 - oh, ze]], mat, c);
      this.face([[a, v1 + oh, ze], [b, v1 + oh, ze], [b, v1 + oh, ze - th], [a, v1 + oh, ze - th]], F, c, fo);
      this.face([[b, v1 + oh, ze], [b, vm, zr], [b, vm, zr - th], [b, v1 + oh, ze - th]], F, c, fo);
      this.face([[b, v0 - oh, ze], [b, vm, zr], [b, vm, zr - th], [b, v0 - oh, ze - th]], F, c, fo);
      this.ridge(a, b, vm, zr, k, mat);
      this.face([[u1, v0, z1], [u1, v1, z1], [u1, vm, zr]], gmat, c, { zb: z1, top: zr, dec: gdec });
      this.face([[u0, v0, z1], [u0, v1, z1], [u0, vm, zr]], gmat, c, { zb: z1, top: zr });
    }
    // the crest of a roof along u from a to b at v = vm: a run of ridge tiles on tile and slate, a board on shingle,
    // and on thatch a thicker wrap of straw laid over the top and pinned down with hazel rods
    ridge(a, b, vm, zr, k, mat) {
      const c = [(a + b) / 2, vm, zr - 4];
      if (mat.k === "thatch") {
        const w = 3.4, up = 0.55, R = { k: "thatch", c: mix(mat.c || C.thatch, [206, 180, 122], 0.45), ridge: 1 }, E = { k: "thatchcut", c: mat.c || C.thatch };
        for (const sd of [1, -1]) {
          this.face([[a - 0.3, vm + sd * w, zr - w * k + up], [b + 0.3, vm + sd * w, zr - w * k + up], [b + 0.3, vm, zr + up], [a - 0.3, vm, zr + up]], R, c);
          this.face([[a - 0.3, vm + sd * w, zr - w * k + up], [b + 0.3, vm + sd * w, zr - w * k + up], [b + 0.3, vm + sd * w, zr - w * k - 0.15], [a - 0.3, vm + sd * w, zr - w * k - 0.15]], E, [c[0], vm, zr - w * k], { nosnow: true, eave: false, zb: -9 });
        }
        this.face([[b + 0.3, vm - w, zr - w * k + up], [b + 0.3, vm + w, zr - w * k + up], [b + 0.3, vm, zr + up]], E, c, { nosnow: true, eave: false, zb: -9 });
        return;
      }
      const rc = mat.k === "tile" ? mix(mat.c || C.tile, [168, 108, 80], 0.4) : mat.k === "slate" ? mix(mat.c || C.slate, [128, 126, 122], 0.4) : [88, 72, 58], w = mat.k === "tile" ? 0.85 : 0.7;
      this.sbox(a - 0.25, b + 0.25, vm - w, vm + w, zr - 0.6, zr + (mat.k === "tile" ? 0.6 : 0.4), { k: "ridge", c: mul(rc, 0.9), n: mat.k === "tile" ? 2.4 : mat.k === "slate" ? 5 : 9 }, { k: "ridge", c: rc, n: mat.k === "tile" ? 2.4 : mat.k === "slate" ? 5 : 9 });
    }
    // a hipped roof, its ridge along u: every side slopes, so no gable shows
    hip(u0, u1, v0, v1, z1, rise, mat, oh = 1.5) {
      const vm = (v0 + v1) / 2, hw = (v1 - v0) / 2, k = rise / hw, ze = z1 - oh * k, zr = z1 + rise, a = u0 - oh, b = u1 + oh, p = v0 - oh, q = v1 + oh;
      const r0 = Math.min((u0 + u1) / 2 - 0.5, u0 + hw), r1 = Math.max((u0 + u1) / 2 + 0.5, u1 - hw), c = [(u0 + u1) / 2, vm, z1 - 5];
      this.face([[a, q, ze], [b, q, ze], [r1, vm, zr], [r0, vm, zr]], mat, c);
      this.face([[a, p, ze], [r0, vm, zr], [r1, vm, zr], [b, p, ze]], mat, c);
      this.face([[b, p, ze], [b, q, ze], [r1, vm, zr]], mat, c);
      this.face([[a, p, ze], [r0, vm, zr], [a, q, ze]], mat, c);
      const F = { k: "fascia" };
      this.face([[a, q, ze], [b, q, ze], [b, q, ze - 1.2], [a, q, ze - 1.2]], F, c, { nosnow: true });
      this.face([[b, p, ze], [b, q, ze], [b, q, ze - 1.2], [b, p, ze - 1.2]], F, c, { nosnow: true });
      if (r1 - r0 > 2) this.ridge(r0, r1, vm, zr, k, mat);
    }
    pyramid(u0, u1, v0, v1, z1, rise, mat, oh = 2) {
      const a = u0 - oh, b = u1 + oh, p = v0 - oh, q = v1 + oh, ze = z1 - oh * rise / ((u1 - u0) / 2 + 0.01) * 0.4;
      const ap = [(u0 + u1) / 2, (v0 + v1) / 2, z1 + rise], c = [ap[0], ap[1], z1];
      this.face([[a, q, ze], [b, q, ze], ap], mat, c); this.face([[b, p, ze], [b, q, ze], ap], mat, c);
      this.face([[a, p, ze], [a, q, ze], ap], mat, c); this.face([[a, p, ze], [b, p, ze], ap], mat, c);
    }
    // an n-sided upright prism (round towers, mill bodies), narrowing to r1 at the top
    prism(cu, cv, r0, r1, z0, z1, n, mat, o = {}) {
      const c = [cu, cv, (z0 + z1) / 2];
      for (let i = 0; i < n; i++) {
        const a0 = (i / n) * Math.PI * 2 + 0.3, a1 = ((i + 1) / n) * Math.PI * 2 + 0.3;
        this.face([[cu + Math.cos(a0) * r0, cv + Math.sin(a0) * r0, z0], [cu + Math.cos(a1) * r0, cv + Math.sin(a1) * r0, z0],
          [cu + Math.cos(a1) * r1, cv + Math.sin(a1) * r1, z1], [cu + Math.cos(a0) * r1, cv + Math.sin(a0) * r1, z1]], mat, c, { zb: z0, dec: o.decs ? o.decs[i] || null : i === o.decSide ? o.dec : null, sm: o.sm || null, eave: o.sm ? false : null });
      }
    }
    cone(cu, cv, r, z1, rise, n, mat) {
      const ap = [cu, cv, z1 + rise], c = [cu, cv, z1];
      for (let i = 0; i < n; i++) {
        const a0 = (i / n) * Math.PI * 2 + 0.3, a1 = ((i + 1) / n) * Math.PI * 2 + 0.3;
        this.face([[cu + Math.cos(a0) * r, cv + Math.sin(a0) * r, z1], [cu + Math.cos(a1) * r, cv + Math.sin(a1) * r, z1], ap], mat, c);
      }
    }
    chimney(u, v, zTop, h = 9, w = 4.5) {   // a stack with an oversailing course at the top and a pot or two on it
      const S = { k: "stone", c: C.dstone }, n = w > 4 ? 2 : 1;
      this.chims.push([u, v, zTop + 3.2]);
      this.box(u - w / 2, u + w / 2, v - w / 2, v + w / 2, zTop - h - 6, zTop - 1.3, S, { top: null });
      this.sbox(u - w / 2 - 0.7, u + w / 2 + 0.7, v - w / 2 - 0.7, v + w / 2 + 0.7, zTop - 1.3, zTop, { k: "flat", c: [96, 86, 74] });
      for (let i = 0; i < n; i++) { const pu = n === 1 ? u : u + (i - 0.5) * w * 0.48, pc = [[156, 88, 58], [138, 80, 56], [120, 108, 94]][(this.seed + i) % 3]; this.sbox(pu - 0.8, pu + 0.8, v - 0.8, v + 0.8, zTop, zTop + 2.4, { k: "flat", c: pc }); }
    }
    // a small box seen only from the camera's side, lit evenly (no wall-foot or eave shading): pots, steps, trims
    sbox(u0, u1, v0, v1, z0, z1, mat, top = mat) {
      const c = [(u0 + u1) / 2, (v0 + v1) / 2, (z0 + z1) / 2], o = { zb: -9, eave: false, nosnow: true };
      this.face([[u1, v0, z0], [u1, v1, z0], [u1, v1, z1], [u1, v0, z1]], mat, c, o);
      this.face([[u0, v1, z0], [u1, v1, z0], [u1, v1, z1], [u0, v1, z1]], mat, c, o);
      if (top) this.face([[u0, v0, z1], [u1, v0, z1], [u1, v1, z1], [u0, v1, z1]], top, c, { zb: -9, eave: false });
    }
    // what stands on the point of a spire: a cross (kind 1), or a ball and a weathervane's arrow (kind 2), in dull gilt or iron
    finial(u, v, z, kind = 1, h = 7) {
      const G = { k: "flat", c: kind === 1 ? [186, 158, 84] : [58, 52, 48] };
      this.sbox(u - 0.35, u + 0.35, v - 0.35, v + 0.35, z - 1, z + h, G);
      if (kind === 1) this.sbox(u - h * 0.3, u + h * 0.3, v - 0.3, v + 0.3, z + h * 0.56, z + h * 0.56 + 0.8, G);
      else { this.sbox(u - 0.8, u + 0.8, v - 0.8, v + 0.8, z + h * 0.35, z + h * 0.35 + 1.5, { k: "flat", c: [176, 150, 84] }); this.sbox(u - 3, u + 3.4, v - 0.2, v + 0.2, z + h - 0.9, z + h - 0.3, G); this.sbox(u - 3, u - 1.6, v - 0.2, v + 0.2, z + h - 1.7, z + h + 0.5, G); }
    }
    scaled(k) {   // the same model, k times the size
      const m = new Model(this.seed);
      for (const f of this.f) {
        const pts = f.pts.map((p) => [p[0] * k, p[1] * k, p[2] * k]), c = pts.reduce((a, p) => [a[0] + p[0] / pts.length, a[1] + p[1] / pts.length, a[2] + p[2] / pts.length], [0, 0, 0]);
        m.face(pts, f.mat, [c[0] - f.n[0], c[1] - f.n[1], c[2] - f.n[2]], { dec: f.dec, zb: f.zb * k, top: f.top == null ? f.top : f.top * k, nosnow: f.nosnow, eave: f.eave, sm: f.sm && { a: f.sm.a.map((x) => x * k), b: f.sm.b.map((x) => x * k) } });
      }
      m.anchor = this.anchor; m.chims = this.chims.map((p) => p.map((x) => x * k)); m.flags = this.flags.map((p) => p.map((x) => x * k)); return m; }
    rotated(deg) {   // turned about the upright through its anchor, by deg degrees (for things set at an angle, not square to the grid)
      const a = deg * Math.PI / 180, ca = Math.cos(a), sa = Math.sin(a), R = (p) => [p[0] * ca - p[1] * sa, p[0] * sa + p[1] * ca, p[2]], m = new Model(this.seed);
      for (const f of this.f) {
        const pts = f.pts.map(R), n = R(f.n), c = pts.reduce((q, p) => [q[0] + p[0] / pts.length, q[1] + p[1] / pts.length, q[2] + p[2] / pts.length], [0, 0, 0]);
        m.face(pts, f.mat, [c[0] - n[0], c[1] - n[1], c[2] - n[2]], { zb: f.zb, top: f.top, nosnow: f.nosnow, eave: f.eave, noshadow: f.noshadow, sm: f.sm && { a: R(f.sm.a), b: R(f.sm.b) } });
      }
      m.anchor = this.anchor; m.chims = this.chims.map(R); m.flags = this.flags.map((p) => [...R(p), p[3]]); return m; }
    mirror() {   // each face keeps its own outward side (mirrored), wherever it stands in the model
      const m = new Model(this.seed);
      for (const f of this.f) {
        const pts = f.pts.map((p) => [p[1], p[0], p[2]]), c = pts.reduce((a, p) => [a[0] + p[0] / pts.length, a[1] + p[1] / pts.length, a[2] + p[2] / pts.length], [0, 0, 0]);
        m.face(pts, f.mat, [c[0] - f.n[1], c[1] - f.n[0], c[2] - f.n[2]], { dec: f.dec, zb: f.zb, top: f.top, nosnow: f.nosnow, eave: f.eave, sm: f.sm && { a: [f.sm.a[1], f.sm.a[0], f.sm.a[2]], b: [f.sm.b[1], f.sm.b[0], f.sm.b[2]] } });
      }
      m.anchor = this.anchor; m.chims = this.chims.map((p) => [p[1], p[0], p[2]]); m.flags = this.flags.map((p) => [p[1], p[0], p[2], p[3]]); return m; }
  }

  // ---------------------------------------------------------------- rasterizer
  const SKYFILL = new Set(["stake", "logs", "planks", "siding"]);
  function render(model, season, opts = {}) {
    const faces = model.f, S = OUT * SS, SI = sinfo(season), RS = SI.roof, winter = RS > 0; SEAS = SI.dom;   // RS: how much of the roofs' snow lies (all of it in winter, some through a turn of the season)
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const f of faces) for (const p of f.pts) { const q = proj(p); x0 = Math.min(x0, q[0]); x1 = Math.max(x1, q[0]); y0 = Math.min(y0, q[1]); y1 = Math.max(y1, q[1]); }
    x0 = Math.floor(x0) - 1; y0 = Math.floor(y0) - 1; x1 = Math.ceil(x1) + 1; y1 = Math.ceil(y1) + 1;
    const W = (x1 - x0) * S, H = (y1 - y0) * S, zb = new Float32Array(W * H).fill(-1e9), cb = new Float32Array(W * H * 3), lb = new Uint8Array(W * H);
    for (const f of faces) {
      if (f.vis <= 0.02) continue;
      const q = f.pts.map((p) => { const r = proj(p); return [(r[0] - x0) * S, (r[1] - y0) * S]; });
      let area = 0; for (let i = 0; i < q.length; i++) { const a = q[i], b = q[(i + 1) % q.length]; area += a[0] * b[1] - b[0] * a[1]; }
      if (Math.abs(area) < 0.5) continue;
      const sg = Math.sign(area);
      const bx0 = Math.max(0, Math.floor(Math.min(...q.map((p) => p[0])))), bx1 = Math.min(W - 1, Math.ceil(Math.max(...q.map((p) => p[0]))));
      const by0 = Math.max(0, Math.floor(Math.min(...q.map((p) => p[1])))), by1 = Math.min(H - 1, Math.ceil(Math.max(...q.map((p) => p[1]))));
      const ndl0 = Math.max(0, dot(f.n, SUN)), sky0 = Math.max(0, f.n[2]);
      const light = f.roof ? 0.38 + 0.92 * ndl0 + 0.12 * sky0 : 0.41 + 1.44 * ndl0 + 0.1 * sky0;
      const fill = f.wall && SKYFILL.has(f.mat.k) ? (f.mat.k === "stake" ? 0.22 : 0.14) : 0;
      const stream = f.mat.fall && SEAS !== "winter";
      for (let py = by0; py <= by1; py++) for (let px = bx0; px <= bx1; px++) {
        const X = px + 0.5, Y = py + 0.5;
        let ok = true;
        for (let i = 0; i < q.length && ok; i++) { const a = q[i], b = q[(i + 1) % q.length]; if (((b[0] - a[0]) * (Y - a[1]) - (b[1] - a[1]) * (X - a[0])) * sg < -1e-6) ok = false; }
        if (!ok) continue;
        const sx = X / S + x0, sy = Y / S + y0, P0 = [sy + sx / 2, sy - sx / 2, 0], tt = (f.d - dot(f.n, P0)) / f.vis;
        const P = [P0[0] + tt, P0[1] + tt, tt], depth = P[0] + P[1] + P[2], i = py * W + px;
        if (depth <= zb[i]) continue;
        zb[i] = depth;
        const s = dot(P, f.e1) - f.s0, t = f.wall ? P[2] : dot(P, f.e2) - f.t0;
        LIT = 0; PZ = P[2]; let col = decal(f, s, t) || matColor(f.mat, s, t, f, model.seed); lb[i] = LIT;
        let snowy = false;
        if (winter && f.mat.k === "rock") {   // on rock the snow lies on the shoulders and leaves the steep faces bare
          const up = f.sm ? nrm([P[0] - f.sm.a[0], P[1] - f.sm.a[1], P[2] - f.sm.a[2]])[2] : 1;
          if (0.5 * up + 0.5 * f.n[2] + 0.3 * (vn(P[0] / 5 + model.seed, P[1] / 5) - 0.5) > 0.8 + (1 - RS) * 0.22) { col = mul(C.snow, 0.9 + 0.1 * vn(P[0] / 3, P[1] / 3)); snowy = true; }
        } else if (winter && f.roof && !f.nosnow) {   // snow lies whole on a roof: it thins to a ragged lip at the eave, and a few patches have slid or melted off (more on the sunny pitch), different on every roof
          const sd = model.seed * 0.37, melt = vn(s / 9 + sd, t / 7 + sd * 0.6) + 0.22 * vn(s / 2.6 + sd, t / 2.6), lip = 0.5 + 1.3 * vn(s / 2.2 + sd, 9.1), bare = hash(model.seed, 41), cut0 = (bare < 0.4 ? 0.06 : 0.17 + 0.13 * bare) + 0.1 * ndl0, cut = RS >= 1 ? cut0 : Math.max(cut0, 0.6 + (0.5 - RS) * 0.62 + 0.3 * (ndl0 - 0.3) + 0.1 * (bare - 0.5));   // (part gone: the sunny pitch first, and each roof a little ahead of or behind its neighbour)
          if (SI.frost > 0) col = mix(col, [218, 226, 234], SI.frost * 0.5 * (0.5 + 0.5 * vn(s / 1.7 + sd, t / 1.3)) * (ndl0 > 0.3 ? 0.6 : 1));   // hoar frost on the roof, before the snow comes
          if (t > lip && melt > cut) {
            const e = Math.min(1, (t - lip) / 0.9, (melt - cut) / 0.07);                         // the rim of the snow: thin, wet and grey, then the full depth
            col = mix(mix(col, [150, 156, 166], 0.55), mul(C.snow, 0.9 + 0.1 * vn(s / 3 + sd, t / 3)), 0.25 + 0.75 * e); snowy = true;
          }
        }
        let drift = false;
        if (RS > 0.6 && f.wall && f.zb < 0.5 && f.mat.k !== "flat" && !f.nosnow && f.sw > 5) {   // (not on people, nor up a post)   // a drift against the foot of the wall, deepest in the corners
          // low and uneven, banked up on the side the sun does not reach and in the corners; its top edge is broken, snow stuck to the wall, not a white plinth
          const ec = Math.min(s, f.sw - s), lee = ndl0 > 0.05 ? 0.45 : 1, dh = (0.5 + 3.4 * vn(s / 6 + model.seed, 3.7) * vn(s / 17 + 5, model.seed * 0.3 + 1.2) * 1.6 + Math.max(0, 3.5 - ec) * 0.7) * lee * (RS >= 1 ? 1 : (RS - 0.6) * 2);
          const dz = dh - P[2] + 0.7 * (vn(s * 1.1 + 3, P[2] * 1.4) - 0.5);
          if (dz > 0) { drift = dz > 0.5; col = mix(col, mul(C.snow, 0.9 + 0.08 * vn(s * 1.5, P[2] * 2)), drift ? 1 : 0.35 + 1.1 * dz); }
        }
        // warm sunlight, cool sky in the shade, darker at the foot of walls and under the eaves
        let ndl = ndl0, sky = sky0;
        if (f.sm) {   // a rounded part (a limb or a lump of a figure): lit by its true curve, not by the flat facet
          const A = f.sm.a, B = f.sm.b, ab = [B[0] - A[0], B[1] - A[1], B[2] - A[2]], L2 = dot(ab, ab), tq = L2 > 1e-9 ? Math.max(0, Math.min(1, (dot(P, ab) - dot(A, ab)) / L2)) : 0;
          const N = nrm([P[0] - A[0] - ab[0] * tq, P[1] - A[1] - ab[1] * tq, P[2] - A[2] - ab[2] * tq]), M = nrm([N[0] * 0.8 + f.n[0] * 0.2, N[1] * 0.8 + f.n[1] * 0.2, N[2] * 0.8 + f.n[2] * 0.2]);
          ndl = Math.max(0, dot(M, SUN)) * 0.84; sky = Math.max(0, M[2]);   // cloth and skin take the sun more softly than limewash
        }
        let lk = f.sm ? 0.52 + 0.96 * ndl + 0.09 * sky : light;
        if (fill && ndl < 0.2) lk += fill * (1 - ndl * 5);
        if (stream) lk = Math.max(lk, 0.86);   // even the shaded streams catch the sky
        else if (f.wall && !drift) {
          const fz = P[2] - f.zb;
          lk *= 1 - 0.32 * Math.max(0, 1 - fz / 5);
          if (f.top != null && f.eave !== false) {   // a narrow trim or a crate gets only a trace of eave shade
            const ed = f.top - P[2], overhang = Math.min(1, (f.top - f.zb) / 9);
            lk *= 1 - overhang * (0.22 * Math.max(0, 1 - ed / 5) + 0.19 * Math.max(0, 1 - ed / 1.8));
          }
        }
        if (drift) lk = Math.max(lk, 0.66 + 0.36 * ndl) * (P[2] < 0.8 ? 0.9 + 0.12 * P[2] : 1);
        if (snowy) lk = Math.max(f.roof ? 0.31 + 0.95 * ndl + 0.14 * sky : lk, 0.62 + 0.45 * ndl);
        if (snowy || drift) lb[i] |= 2;   // keep snow highlights separate from the lit glass in bit 0
        const warm = ndl * 0.62 / lk;
        if (snowy || drift) { const g = 0.55; cb[i * 3] = col[0] * lk * (0.88 + 0.22 * warm + (1 - warm) * 0.06 * g); cb[i * 3 + 1] = col[1] * lk * (0.95 + 0.08 * warm + (1 - warm) * 0.01); cb[i * 3 + 2] = col[2] * lk * (1.14 - 0.24 * warm - (1 - warm) * 0.1 * g); continue; }
        cb[i * 3] = col[0] * lk * (0.88 + 0.22 * warm); cb[i * 3 + 1] = col[1] * lk * (0.95 + 0.08 * warm); cb[i * 3 + 2] = col[2] * lk * (1.14 - 0.24 * warm);   // warm where the sun falls, cool in the shade
      }
    }
    // downsample to the sprite
    const w = x1 - x0, h = y1 - y0, c = document.createElement("canvas"); c.width = w * OUT; c.height = h * OUT;
    const g = c.getContext("2d"), im = g.createImageData(c.width, c.height), px = im.data;
    const lit = [];   // the lit window glass, as runs along the rows [x, y, length] in sprite pixels: drawn warm at night
    for (let y = 0; y < c.height; y++) for (let x = 0; x < c.width; x++) {
      let r = 0, gg = 0, b = 0, n = 0, nl = 0, flags = 0;
      for (let j = 0; j < SS; j++) for (let k = 0; k < SS; k++) { const i = (y * SS + j) * W + (x * SS + k); if (zb[i] > -1e8) { r += cb[i * 3]; gg += cb[i * 3 + 1]; b += cb[i * 3 + 2]; n++; nl += lb[i] & 1; flags |= lb[i]; } }
      if (nl * 2 >= SS * SS) { const L = lit[lit.length - 1]; if (L && L[1] === y && L[0] + L[2] === x) L[2]++; else lit.push([x, y, 1]); }
      if (!n) continue;
      // Ease bright cloth and limewash into white, keeping the weave and hue.
      const peak = Math.max(r, gg, b) / n, d = peak - 212, gain = d > 0 && !(flags & 2) ? (212 + 43 * d / (43 + d)) / peak : 1;
      const o = (y * c.width + x) * 4; px[o] = r * gain / n; px[o + 1] = gg * gain / n; px[o + 2] = b * gain / n; px[o + 3] = Math.round(255 * n / (SS * SS));
    }
    g.putImageData(im, 0, 0);
    // the shadow: every face pressed onto the ground along the sunlight, softened
    const an = model.anchor || [0, 0], OUT0 = OUT, spts = faces.filter((f) => !f.noshadow).map((f) => f.pts);
    let cu = 0, cv = 0, nn = 0; for (const f of faces) for (const p of f.pts) if (p[2] < 0.5) { cu += p[0]; cv += p[1]; nn++; }
    const b0 = proj([nn ? cu / nn : 0, nn ? cv / nn : 0, 0]);
    const castAt = (ground, high = 1) => { const OUT = OUT0;
    let sx0 = Infinity, sy0 = Infinity, sx1 = -Infinity, sy1 = -Infinity;
    const shp = spts.map((pts) => pts.map((p) => { const q = proj(ground(p)); sx0 = Math.min(sx0, q[0]); sx1 = Math.max(sx1, q[0]); sy0 = Math.min(sy0, q[1]); sy1 = Math.max(sy1, q[1]); return q; }));
    sx0 = Math.floor(sx0) - 6; sy0 = Math.floor(sy0) - 6; sx1 = Math.ceil(sx1) + 6; sy1 = Math.ceil(sy1) + 6;
    const sc = document.createElement("canvas"); sc.width = (sx1 - sx0) * OUT; sc.height = (sy1 - sy0) * OUT;
    const sgx = sc.getContext("2d"); sgx.filter = `blur(${OUT * 1.05}px)`; sgx.fillStyle = "#18222c";   // a crisp, cool shadow: the blue sky lights what the sun does not
    sgx.beginPath();
    for (const q0 of shp) {   // every outline wound the same way, so faces seen from behind add to the shadow instead of cutting holes in it
      let ar = 0; for (let i = 0; i < q0.length; i++) { const a = q0[i], b = q0[(i + 1) % q0.length]; ar += a[0] * b[1] - b[0] * a[1]; }
      const q = ar < 0 ? q0.slice().reverse() : q0;
      q.forEach((p, i) => { const X = (p[0] - sx0) * OUT, Y = (p[1] - sy0) * OUT; if (i) sgx.lineTo(X, Y); else sgx.moveTo(X, Y); }); sgx.closePath(); }
    if (shp.length) sgx.fill("nonzero");
    if (shp.length) {   // darkest at the object's foot, opening up as it reaches away: the sky fills a long shadow, and its far edge goes softer
      const bx = (b0[0] - sx0) * OUT, by = (b0[1] - sy0) * OUT, far = Math.hypot(sc.width, sc.height);
      const fade = sgx.createRadialGradient(bx, by, 0, bx, by, far * 0.8);
      fade.addColorStop(0, "rgba(0,0,0,1)"); fade.addColorStop(0.3, `rgba(0,0,0,${0.87 + 0.08 * (1 - high)})`); fade.addColorStop(1, `rgba(0,0,0,${0.46 + 0.14 * (1 - high)})`);
      sgx.filter = "none"; sgx.globalCompositeOperation = "destination-in"; sgx.fillStyle = fade; sgx.fillRect(0, 0, sc.width, sc.height); sgx.globalCompositeOperation = "source-over";
    }
    return { shadow: sc, sox: sx0 - an[0], soy: sy0 - an[1], sw: sx1 - sx0, sh: sy1 - sy0 }; };
    const S0 = castAt(ground);
    const chims = (model.chims || []).map((p) => { const q = proj(p); return [q[0] - an[0], q[1] - an[1]]; });
    const hub = model.hub ? ((q) => [q[0] - an[0], q[1] - an[1]])(proj(model.hub)) : null;   // where a mill's sails turn, from its anchor
    const flags = (model.flags || []).map((p) => { const q = proj(p); return [q[0] - an[0], q[1] - an[1], p[3] || 1]; });   // where its pennants fly from, from its anchor
    return { c, chims, hub, flags, lit: lit.length ? lit : null, ox: x0 - an[0], oy: y0 - an[1], w, h, ...S0, cast: sunCast(castAt, S0) };
  }

  // ---------------------------------------------------------------- the buildings
  // Each is centred on its footprint; its anchor is the front corner of the footprint on screen (the street side).
  const win = (s, t, w = 4.2, h = 6, sh) => ({ k: "win", s, t, w, h, sh });
  const SHUT = [[70, 96, 70], [64, 86, 112], [112, 70, 52], [96, 84, 64]];
  const door = (s, t, w = 5.5, h = 10, c) => ({ k: "door", s, t, w, h, c });
  const awin = (s, t, w = 4, h = 8) => ({ k: "win", s, t, w, h, arch: true });
  const adoor = (s, t, w = 7, h = 11) => ({ k: "door", s, t, w, h, arch: true });

  // a lean-to shed against a gable end at u = ue: plank walls, a single slope of shingle or tile running down and away
  function leanTo(m, ue, V, q) {
    const d = 8 + q * 4, w = V * (0.5 + q * 0.3), v0 = -V / 2 + 2, v1 = v0 + w, hi = 11, lo = 7;
    m.box(ue, ue + d, v0, v1, 0, lo, { k: "planks", c: [112, 86, 60] }, { top: null, dec: { u: [door(2, 0, 4.5, 6.5, [92, 70, 48])] } });
    m.face([[ue, v0, lo], [ue + d, v0, lo], [ue, v0, hi]], { k: "planks", c: [112, 86, 60] }, [ue + d / 2, v0 + 5, lo]);
    m.face([[ue, v1, hi], [ue + d, v1, lo], [ue, v1, lo]], { k: "planks", c: [112, 86, 60] }, [ue + d / 2, v1 - 5, lo]);
    const roof = q < 0.5 ? { k: "shingle", c: [104, 84, 66] } : { k: "tile", c: [132, 78, 58] };
    m.face([[ue - 0.5, v0 - 1, hi + 0.6], [ue + d + 1.2, v0 - 1, lo - 0.4], [ue + d + 1.2, v1 + 1, lo - 0.4], [ue - 0.5, v1 + 1, hi + 0.6]], roof, [ue + d / 2, (v0 + v1) / 2, 0]);
  }
  // an upper storey jutting out over the street (and over the side, on a corner): the ground floor sits back under it
  function jettied(m, u0, u1, v0, v1, H, fl, walls, dec, ju, jv, j = 1.8) {
    const lo = (a) => (a || []).filter((d) => d.t < fl), hi = (a) => (a || []).filter((d) => d.t >= fl);
    m.box(u0, u1 - (ju ? j : 0), v0, v1 - (jv ? j : 0), 0, fl, walls, { top: null, dec: { u: lo(dec.u), v: lo(dec.v) } });
    m.box(u0, u1, v0, v1, fl, H, walls, { top: null, zb: 0, dec: { u: hi(dec.u), v: hi(dec.v) } });
    const B = { k: "flat", c: [64, 46, 34] };   // the joist ends under the overhang
    if (jv) for (let u = u0 + 1.5; u < u1 - 1; u += 3.2) m.sbox(u, u + 0.9, v1 - j, v1 - 0.2, fl - 0.9, fl, B, null);
    if (ju) for (let v = v0 + 1.5; v < v1 - 1; v += 3.2) m.sbox(u1 - j, u1 - 0.2, v, v + 0.9, fl - 0.9, fl, B, null);
  }
  // what stands at a cottage's door and against its walls: a hood over the door, a step, a water butt, logs stacked under the eaves
  function doorHood(m, u, v1, w, z, mat) {
    m.face([[u - 1.2, v1, z + 1.4], [u + w + 1.2, v1, z + 1.4], [u + w + 1.2, v1 + 3.2, z], [u - 1.2, v1 + 3.2, z]], mat, [u + w / 2, v1 + 1.6, 0], { eave: false });
    m.sbox(u - 1.2, u + w + 1.2, v1 + 2.9, v1 + 3.2, z - 0.7, z, { k: "flat", c: [70, 52, 38] }, null);
    for (const pu of [u - 0.9, u + w + 0.3]) m.sbox(pu, pu + 0.6, v1, v1 + 2.2, z - 2.4 + (pu > u ? 0 : 0), z - 1.6, { k: "flat", c: [80, 60, 42] }, null);
    m.sbox(u - 0.8, u + w + 0.8, v1, v1 + 2.2, 0, 0.9, { k: "flat", c: [138, 130, 116] });
  }
  function waterButt(m, u, v, h = 4.6) {
    m.prism(u, v, 1.9, 1.75, 0, h, 8, { k: "planks", c: [104, 78, 52] });
    m.face(Array.from({ length: 8 }, (_, i) => { const a = (i / 8) * Math.PI * 2 + 0.3; return [u + Math.cos(a) * 1.75, v + Math.sin(a) * 1.75, h]; }), { k: "flat", c: [46, 52, 56] }, [u, v, 0]);
    for (const z of [1, h - 1.1]) m.sbox(u - 1.95, u + 1.95, v - 1.95, v + 1.95, z, z + 0.35, { k: "flat", c: [58, 52, 46] }, null);
  }
  function woodStack(m, u, v0, v1, h, along = "v") {   // split logs against a wall, the cut ends toward us
    const L = { k: "logs", c: [132, 98, 64] }, E = { k: "flat", c: [176, 140, 96] };
    if (along === "v") { m.box(u, u + 2.6, v0, v1, 0, h, L, { top: { k: "flat", c: [112, 84, 56] } }); for (let z = 0.4; z < h - 0.6; z += 1.5) for (let v = v0 + 0.3 + (z % 3 > 1 ? 0.7 : 0); v < v1 - 1; v += 1.5) m.sbox(u + 2.6, u + 2.7, v, v + 1.2, z, z + 1.2, { k: "flat", c: mul(E.c, 0.8 + 0.35 * hash(Math.round(v * 3), Math.round(z * 3))) }, null); }
    else m.box(v0, v1, u, u + 2.6, 0, h, L, { top: { k: "flat", c: [112, 84, 56] } });
  }
  function house(id, variant) {
    const r = (k) => hash(variant * 13 + k, id.length * 7), m = new Model(variant * 977 + id.length);
    const P = (lo, hi, k) => lo + (hi - lo) * r(k);
    let U, V;
    if (id === "hut") {
      U = 26; V = 20; const H = 11 + r(3) * 3;
      m.box(-U / 2, U / 2, -V / 2, V / 2, 0, H, r(5) < 0.5 ? { k: "logs" } : { k: "planks", c: [126, 98, 70] }, { top: null, dec: { v: [door(U / 2 - 4, 0, 5, 9)], u: [win(V / 2 - 7, 5, 3.6, 4)] } });
      m.gable(-U / 2, U / 2, -V / 2, V / 2, H, 9 + r(6) * 5, "u", { k: "thatch", c: mix(C.thatch, [150, 130, 90], r(2)) }, 3, { k: "planks" });
      if (r(4) < 0.45) m.chimney(-U / 2 + 4, 0, H + 13, 7, 3.6);
      if (r(7) < 0.35) leanTo(m, U / 2, V, 0.1);
    } else if (id === "tent") {   // a camp: a canvas tent, sometimes a second, smaller one beside it
      U = 28; V = 22;
      const CL = [[210, 196, 164], [190, 176, 140], [172, 152, 120], [198, 184, 150], [160, 150, 128], [214, 204, 176]][variant % 6];
      const tent = (u0, u1, v0, v1, hgt, cl) => {   // canvas over a ridge pole: each side sags a little between ridge and ground, the door flaps tied back, pegs and a guy rope
        const vm = (v0 + v1) / 2, cm = [(u0 + u1) / 2, vm, hgt * 0.3], hw = (v1 - v0) / 2, cv = { k: "cloth", c: cl }, cs = { k: "cloth", c: mul(cl, 0.9) }, o = { eave: false, zb: -9 };
        for (const sd of [1, -1]) {
          const ve = vm + sd * hw, vq = vm + sd * hw * 0.56, zq = hgt * 0.4;   // the knee of the sag
          m.face([[u0, ve, 0], [u1, ve, 0], [u1, vq, zq], [u0, vq, zq]], cv, [cm[0], vm, 0], o);
          m.face([[u0, vq, zq], [u1, vq, zq], [u1, vm, hgt], [u0, vm, hgt]], cv, [cm[0], vm, 0], o);
          for (const ue of [u1, u0]) m.face([[ue, ve, 0], [ue, vq, zq], [ue, vm, hgt], [ue, vm, 0]], cs, [cm[0], vm, hgt * 0.3], o);
          for (let u = u0 + 1.5; u < u1; u += 4.5) m.sbox(u - 0.3, u + 0.3, ve + sd * 1.1 - 0.3, ve + sd * 1.1 + 0.3, 0, 1.1, { k: "flat", c: [92, 70, 48] });   // pegs
        }
        m.face([[u1 + 0.06, vm - hw * 0.3, 0], [u1 + 0.06, vm + hw * 0.3, 0], [u1 + 0.06, vm, hgt * 0.7]], { k: "flat", c: [36, 30, 24] }, [u0, vm, 0], o);   // the dark of the doorway
        for (const sd of [1, -1]) m.face([[u1 + 0.12, vm + sd * hw * 0.3, 0], [u1 + 0.12, vm + sd * hw * 0.5, 0], [u1 + 0.12, vm + sd * hw * 0.12, hgt * 0.6]], { k: "cloth", c: mul(cl, 0.78) }, [u0, vm, 0], o);   // the flaps, folded back
        m.prism(u1 + 0.4, vm, 0.32, 0.32, 0, hgt + 2, 4, { k: "planks", c: [96, 74, 52] }); m.prism(u0 - 0.4, vm, 0.32, 0.32, 0, hgt + 2, 4, { k: "planks", c: [96, 74, 52] });
        limb(m, [u1 + 0.4, vm, hgt + 1.2], [u1 + 4.6, vm + 0.6, 0.2], 0.16, { k: "flat", c: [150, 132, 100] }); m.sbox(u1 + 4.3, u1 + 4.9, vm + 0.3, vm + 0.9, 0, 1.1, { k: "flat", c: [92, 70, 48] });
      };
      tent(-U / 2, U / 2 - 10, -V / 2, V / 2 - 6, 12, CL);
      if (r(3) < 0.6) tent(-2, U / 2, 2, V / 2, 8, mix(CL, [150, 120, 90], 0.3)); else m.box(2, 10, 4, 9, 0, 3, { k: "logs", c: [124, 94, 62] }, { top: { k: "logs", c: [138, 106, 70] } });
    } else if (id === "shack") {   // a plank shack under one sloping roof, patched and leaning a little
      U = 22; V = 16; const H = 10 + r(3) * 2, lo = H - 3;
      m.box(-U / 2, U / 2, -V / 2, V / 2, 0, lo, { k: "planks", c: mix([128, 100, 70], [104, 92, 78], r(2)) }, { top: null, dec: { v: [door(U / 2 - 5, 0, 4.5, 7.5, [92, 70, 48])], u: [win(V / 2 - 2, 4, 3, 3)] } });
      m.face([[-U / 2, -V / 2, lo], [U / 2, -V / 2, lo], [U / 2, -V / 2, H], [-U / 2, -V / 2, H]], { k: "planks", c: [118, 92, 64] }, [0, 0, lo]);
      m.face([[-U / 2, -V / 2, lo], [-U / 2, -V / 2, H], [-U / 2, V / 2, lo]], { k: "planks", c: [118, 92, 64] }, [0, 0, lo]);
      m.face([[U / 2, -V / 2, lo], [U / 2, V / 2, lo], [U / 2, -V / 2, H]], { k: "planks", c: [118, 92, 64] }, [0, 0, lo]);
      const rf = r(4) < 0.5 ? { k: "shingle", c: [100, 84, 68] } : { k: "thatch", c: mix(C.thatch, [140, 124, 92], 0.4) };
      m.face([[-U / 2 - 1, -V / 2 - 1, H + 0.5], [U / 2 + 1, -V / 2 - 1, H + 0.5], [U / 2 + 1, V / 2 + 1.5, lo - 0.6], [-U / 2 - 1, V / 2 + 1.5, lo - 0.6]], rf, [0, 0, 0]);
      if (r(6) < 0.5) m.chimney(-U / 2 + 3, -V / 2 + 3, H + 6, 6, 3);
    } else if (id === "cabin") {   // a log cabin with a stone chimney at one end and a little porch roof over the door
      U = 30; V = 22; const H = 13 + r(3) * 2;
      m.box(-U / 2, U / 2, -V / 2, V / 2, 0, H, { k: "logs", c: mix(C.logs || [120, 92, 62], [150, 118, 80], r(2)) }, { top: null, dec: { v: [door(U / 2 - 6, 0, 5, 9), win(6, 5, 4, 4)], u: [win(V / 2 - 2, 5, 3.6, 4)] } });
      m.gable(-U / 2, U / 2, -V / 2, V / 2, H, 10, "u", r(5) < 0.5 ? { k: "shingle", c: [96, 80, 64] } : { k: "thatch", c: mix(C.thatch, C.moss, 0.25), moss: true }, 3, { k: "logs" });
      m.box(-U / 2 - 3, -U / 2 + 1, -3, 3, 0, H + 12, { k: "stone", c: [150, 140, 124] }, { top: { k: "flat", c: [52, 46, 42] } }); m.chims.push([-U / 2 - 1, 0, H + 13]);
      m.box(U / 2 - 12, U / 2 - 2, V / 2, V / 2 + 0.6, 0, 0.6, { k: "planks", c: [120, 92, 62] }, {});
      m.face([[U / 2 - 13, V / 2 - 0.5, 9.5], [U / 2 - 1, V / 2 - 0.5, 9.5], [U / 2 - 1, V / 2 + 5, 7.5], [U / 2 - 13, V / 2 + 5, 7.5]], { k: "shingle", c: [100, 84, 68] }, [U / 2 - 7, V / 2 + 2, 0]);
      for (const pu of [U / 2 - 12.5, U / 2 - 1.5]) m.box(pu - 0.4, pu + 0.4, V / 2 + 4.2, V / 2 + 5, 0, 7.6, { k: "planks", c: [96, 74, 52] }, {});
    } else if (id === "bothy") {   // a round stone hut under a cone of thatch: a shepherd's or a charcoal burner's
      U = 22; V = 22; const H = 8 + r(3) * 2;
      m.prism(0, 0, 10, 9.4, 0, H, 12, { k: "stone", c: mix(C.stone, [140, 128, 110], r(2)) });
      m.face([[2.6, 9.15, 0], [6.2, 7.4, 0], [6.2, 7.4, 6.5], [2.6, 9.15, 6.5]], { k: "flat", c: [58, 44, 32] }, [0, 0, 3]);
      m.cone(0, 0, 11.5, H, 11 + r(4) * 3, 12, { k: "thatch", c: mix(C.thatch, [150, 132, 96], r(5) * 0.6) });
    } else if (id === "barn") {   // a big plank barn by the fields: tall double doors, a loft hatch, a steep roof, often a lean-to
      U = 48 + Math.round(r(3) * 10); V = 30 + Math.round(r(11) * 4); const H = 14 + r(4) * 3;
      const walls = r(6) < 0.22 ? { k: "stone", c: mix(C.stone, [150, 138, 118], r(12)) } : { k: "planks", c: mix([124, 92, 62], [100, 88, 76], r(5)), plinth: 2.5, pc: C.dstone };
      m.box(-U / 2, U / 2, -V / 2, V / 2, 0, H, walls, { top: null, dec: { v: [door(U / 2 - 7, 0, 13, 12.5, [84, 62, 42]), win(5, 7, 3, 3)], u: [door(V / 2 - 3, H - 6, 5, 4.5, [68, 52, 36])] } });
      const q = r(7), rf = q < 0.45 ? { k: "thatch", c: mix(C.thatch, [150, 132, 98], r(13)), moss: r(14) < 0.4 } : q < 0.75 ? { k: "shingle", c: [98, 82, 66] } : { k: "tile", c: mix(C.tile, [150, 96, 70], 0.5) };
      m.gable(-U / 2, U / 2, -V / 2, V / 2, H, 16 + r(8) * 6, "u", rf, 3, walls.k === "stone" ? walls : { k: "planks", c: walls.c });
      if (r(9) < 0.6) leanTo(m, U / 2, V, r(10));
    } else if (id.startsWith("cottage")) {
      U = 38 + Math.round(r(30) * 10); V = 26 + Math.round(r(31) * 4); const H = 16 + Math.round(r(32) * 4);   // no two quite the same size
      const wv = r(10);   // the same plan in brick, painted boards or render, so a street is never all one wall
      const rend = { k: "plaster", c: RENDER[Math.floor(r(11) * RENDER.length)], plinth: 3.5, pc: C.dstone, fresh: true };
      const walls = id === "cottage_red" ? (wv < 0.6 ? rend : wv < 0.85 ? { k: "brick", plinth: 2.5, pc: C.dstone } : { k: "stone" }) : id === "cottage_moss" ? (wv < 0.5 ? { k: "siding", c: [[118, 134, 150], [150, 140, 112], [126, 140, 118]][Math.floor(r(11) * 3)], plinth: 3 } : { k: "planks", plinth: 3 }) : wv < 0.2 ? { k: "siding", c: [[118, 134, 150], [168, 156, 120]][Math.floor(r(11) * 2)], plinth: 3.5 } : wv < 0.32 ? { k: "brick", plinth: 3.5, pc: C.dstone } : rend;
      const THATCH = [[196, 166, 100], [172, 146, 98], [150, 132, 98], [184, 150, 88]];   // new straw, a few seasons old, grey with age, a darker reed
      const roof = id === "cottage_red" ? { k: "tile", c: mix(C.tile, [160, 100, 70], r(4) * 0.5) } : id === "cottage_moss" ? { k: "thatch", c: mix(C.thatch, C.moss, 0.35), moss: true } : { k: "thatch", c: THATCH[Math.floor(r(12) * THATCH.length)], moss: r(13) < 0.3 };
      const ds = P(4, U - 12, 5), sh = r(16) < 0.7 ? SHUT[Math.floor(r(17) * SHUT.length)] : null;
      m.box(-U / 2, U / 2, -V / 2, V / 2, 0, H, walls, { top: null, dec: { v: [door(ds, 0), win(ds > U / 2 ? 5 : U - 10, 7, 4.2, 6, sh), win(ds > U / 2 ? ds - 9 : ds + 9, 7, 4.2, 6, sh)], u: [win(V / 2 - 2, 7, 4.2, 6, sh)] } });
      const rise = roof.k === "thatch" ? 16 + Math.round(r(14) * 6) : 13 + Math.round(r(14) * 4);   // no two roofs pitched quite alike
      m.gable(-U / 2, U / 2, -V / 2, V / 2, H, rise, "u", roof, roof.k === "thatch" ? 4 : 3, walls.k === "stone" || walls.k === "brick" || walls.k === "siding" ? walls : { k: walls.k === "planks" ? "planks" : "plaster", c: walls.c, fresh: walls.fresh });
      m.chimney(P(-U / 2 + 6, U / 2 - 6, 6), 0, H + rise + 4);
      doorHood(m, -U / 2 + ds, V / 2, 5.5, 11.6, roof.k === "tile" ? { k: "tile", c: roof.c } : { k: "shingle", c: [100, 84, 68] });
      const lean = r(8) < 0.55;
      if (lean) leanTo(m, U / 2, V, r(9));
      if (r(18) < 0.7) waterButt(m, U / 2 + 2.3, V / 2 - 1.4);
      if (!lean && r(19) < 0.6) woodStack(m, U / 2, -V / 2 + 3, V / 2 - 6, 5 + r(20) * 2);
      if (r(12) < 0.5) {
        const ww = 13 + r(13) * 5, wu1 = r(14) < 0.5 ? U / 2 - 3 : -U / 2 + 3 + ww, wu0 = wu1 - ww, wd = 12 + r(15) * 5, wh = H - 3;
        m.box(wu0, wu1, -V / 2 - wd, -V / 2 + 2, 0, wh, walls, { top: null, dec: { u: [win(wd / 2 - 2, 6)] } });
        m.gable(wu0, wu1, -V / 2 - wd, -V / 2 + 2, wh, ww * (roof.k === "thatch" ? 0.62 : 0.5), "v", roof, roof.k === "thatch" ? 3 : 2, walls.k === "stone" || walls.k === "brick" || walls.k === "siding" ? walls : { k: walls.k === "planks" ? "planks" : "plaster", c: walls.c, fresh: walls.fresh });
      }
    } else if (id.startsWith("townhouse")) {
      U = 32; V = 30; const H = 33 + Math.round(r(20) * 7), fl = 17, dark = id === "townhouse_dark";
      const walls = { k: "timber", c: dark ? C.ochre : C.white, tc: dark ? C.dtimber : C.timber, floors: [fl], post: 10, brace: r(1) > 0.4, plinth: 4, pc: C.dstone };
      jettied(m, -U / 2, U / 2, -V / 2, V / 2, H, fl, walls, {
        v: [door(5, 0, 6, 11), win(17, 5), win(24, 5), win(5, fl + 4), win(14, fl + 4), win(23, fl + 4)],
        u: [win(5, 5), win(18, 5), win(5, fl + 4), win(18, fl + 4)] }, true, true, 2.2);
      const roof = dark ? { k: "tile", c: C.dtile } : r(24) < 0.65 ? { k: "tile", c: mix(C.tile, [168, 96, 66], r(25) * 0.6) } : { k: "slate" };   // mostly red tile, as a country town is
      m.gable(-U / 2, U / 2, -V / 2, V / 2, H, 17 + r(21) * 6, "v", roof, 3, walls, [win(U / 2 - 3, H + 4, 4, 5)]);
      m.chimney(-U / 2 + 6, P(-6, 6, 7), H + 24);
      if (r(22) < 0.4) leanTo(m, U / 2, V, r(23));
    } else if (id === "longhouse") {
      U = 60; V = 26; const H = 20;
      const walls = { k: "timber", c: C.plaster, floors: [], post: 12, brace: true, plinth: 3 };
      m.box(-U / 2, U / 2, -V / 2, V / 2, 0, H, walls, { top: null, dec: { v: [door(26, 0), win(6, 7), win(15, 7), win(38, 7), win(48, 7)], u: [win(V / 2 - 2, 7)] } });
      m.gable(-U / 2, U / 2, -V / 2, V / 2, H, 16, "u", { k: "tile", c: mix(C.tile, C.dtile, r(2)) }, 3, { k: "plaster" });
      m.chimney(-U / 2 + 12, 0, H + 20); m.chimney(U / 2 - 14, 0, H + 20);
      if (r(8) < 0.6) leanTo(m, U / 2, V, r(9));
    } else if (id === "tavern") {
      U = 54; V = 38; const H = 34, fl = 14;
      const walls = { k: "timber", c: C.ochre, floors: [fl], post: 11, brace: true, plinth: fl, pc: C.stone };
      // a lower wing behind, then the main house
      m.box(-U / 2 - 24, -U / 2, -V / 2 + 4, V / 2 - 6, 0, 22, { k: "stone" }, { top: null, dec: { v: [win(8, 8), door(16, 0, 5, 9)] } });
      m.gable(-U / 2 - 24, -U / 2 + 2, -V / 2 + 4, V / 2 - 6, 22, 12, "u", { k: "tile", c: C.dtile }, 2, { k: "stone" });
      m.box(-U / 2, U / 2, -V / 2, V / 2, 0, H, walls, { top: null, dec: {
        v: [door(22, 0, 9, 12), win(6, 4, 6, 6), win(38, 4, 6, 6), win(5, fl + 5), win(15, fl + 5), win(27, fl + 5), win(39, fl + 5), win(47, fl + 5)],
        u: [win(6, 4, 6, 6), win(26, 4, 6, 6), win(8, fl + 5), win(26, fl + 5)] } });
      m.gable(-U / 2, U / 2, -V / 2, V / 2, H, 22, "u", { k: "tile" }, 3, walls);
      m.chimney(-U / 2 + 8, -4, H + 26); m.chimney(U / 2 - 10, 2, H + 26);
      // the hanging sign
      m.box(-2, 7, V / 2, V / 2 + 7, 22, 23, { k: "flat", c: C.dtimber });
      m.box(1, 6, V / 2 + 6, V / 2 + 6.8, 15, 21.5, { k: "planks", c: [140, 96, 52] }, {});
    } else if (id === "school") {   // the school: one tall schoolroom of brick, high windows to light the desks, a bell in a cote on the gable
      U = 50; V = 28; const H = 19;
      const walls = { k: "brick", plinth: 2.5, pc: C.dstone };
      m.box(-U / 2, U / 2, -V / 2, V / 2, 0, H, walls, { top: null, dec: { v: [adoor(6, 0, 6, 10), awin(16, 5, 4.4, 10), awin(25, 5, 4.4, 10), awin(34, 5, 4.4, 10), awin(43, 5, 4.4, 10)], u: [awin(V / 2 - 2.2, 5, 4.4, 10)] } });
      m.gable(-U / 2, U / 2, -V / 2, V / 2, H, 14, "u", { k: "slate" }, 2.5, walls);
      m.box(U / 2 - 4.5, U / 2 + 0.5, -2.5, 2.5, H + 9, H + 15, { k: "stone", c: [176, 168, 150] }, { top: null, dec: { u: [{ k: "win", s: 1, t: H + 10, w: 3, h: 4, arch: true }] } });   // the bell-cote
      m.pyramid(U / 2 - 4.5, U / 2 + 0.5, -2.5, 2.5, H + 15, 4, { k: "slate" }, 0.8);
      m.chimney(-U / 2 + 7, 0, H + 18);
      doorHood(m, -U / 2 + 6, V / 2, 6.5, 11.6, { k: "slate" });
      for (let i = 0; i < 6; i++) m.box(-U / 2 + 8 + i * 6, -U / 2 + 8.8 + i * 6, V / 2 + 9, V / 2 + 9.8, 0, 3.6, { k: "planks", c: [104, 80, 56] }, {});   // the playground's railing
      m.box(-U / 2 + 8, -U / 2 + 39, V / 2 + 9, V / 2 + 9.8, 2.8, 3.6, { k: "planks", c: [104, 80, 56] }, {});
    } else if (id === "smithy") {   // the blacksmith: a stone forge with its great chimney, an open-fronted shoeing shed, the anvil out by the door
      U = 34; V = 24; const H = 14;
      const walls = { k: "stone", c: mix(C.stone, [126, 118, 106], 0.5) };
      m.box(-U / 2, U / 2 - 12, -V / 2, V / 2, 0, H, walls, { top: null, dec: { v: [door(4, 0, 5, 9, [70, 54, 40]), win(13, 4, 3.6, 4)] } });
      m.gable(-U / 2, U / 2 - 12, -V / 2, V / 2, H, 10, "u", { k: "slate" }, 2.5, walls);
      m.box(-U / 2 + 2, -U / 2 + 8, -4, 2, 0, H + 18, walls, { top: { k: "flat", c: [40, 36, 34] } }); m.chims.push([-U / 2 + 5, -1, H + 19]);   // the forge chimney
      // the open shed: posts, a sloping roof, the forge's glow inside and a dark back wall
      const sh = { k: "planks", c: [98, 74, 52] }, u0 = U / 2 - 12, u1 = U / 2;
      m.face([[u0, -V / 2, 0], [u0, V / 2, 0], [u0, V / 2, 10], [u0, -V / 2, 10]], { k: "flat", c: [44, 38, 34] }, [u0 - 3, 0, 5], { eave: false });
      m.box(u0 + 1, u0 + 6, -V / 2 + 3, -V / 2 + 9, 0, 4, { k: "stone", c: [96, 86, 76] }, { top: { k: "flat", c: [232, 126, 52] } });   // the hearth, glowing
      for (const [pu, pv] of [[u1 - 0.8, -V / 2 + 0.8], [u1 - 0.8, V / 2 - 0.8]]) m.box(pu - 0.6, pu + 0.6, pv - 0.6, pv + 0.6, 0, 9.6, sh, {});
      m.face([[u0 - 1, -V / 2 - 1, H - 1], [u1 + 1.5, -V / 2 - 1, 9.5], [u1 + 1.5, V / 2 + 1, 9.5], [u0 - 1, V / 2 + 1, H - 1]], { k: "shingle", c: [94, 78, 62] }, [u0 + 6, 0, 0]);
      m.box(u1 + 2, u1 + 4.6, -2, 0, 0, 2.6, { k: "stone", c: [110, 100, 90] }, {}); m.box(u1 + 1.6, u1 + 5, -2.3, 0.3, 2.6, 3.6, { k: "flat", c: [48, 48, 50] }, {});   // the anvil on its block
      m.box(u1 + 2, u1 + 7, 4, 6.5, 0, 1.8, { k: "planks", c: [86, 66, 46] }, { top: { k: "flat", c: [70, 92, 104] } });   // the quenching trough
    } else if (id === "tanner") {   // the tannery: a long timber shed, hides stretched on frames to dry, the vats in a row
      U = 40; V = 22; const H = 13;
      const walls = { k: "planks", c: [116, 92, 66], plinth: 2, pc: C.dstone };
      m.box(-U / 2, U / 2, -V / 2, V / 2, 0, H, walls, { top: null, dec: { v: [door(6, 0, 6, 9, [84, 62, 42]), win(18, 5, 3.6, 3.6), win(30, 5, 3.6, 3.6)], u: [door(V / 2 - 3, H - 5, 5, 4, [70, 52, 36])] } });
      m.gable(-U / 2, U / 2, -V / 2, V / 2, H, 11, "u", { k: "thatch", c: mix(C.thatch, [140, 124, 92], 0.5) }, 3, walls);
      const fr = { k: "planks", c: [96, 74, 52] }, HIDES = [[150, 112, 78], [128, 92, 62], [170, 138, 100], [112, 80, 56]];
      for (let i = 0; i < 3; i++) {   // drying frames, each with a hide laced in it
        const u = -U / 2 + 4 + i * 11, v = V / 2 + 8;
        m.box(u - 0.4, u + 0.4, v - 0.4, v + 0.4, 0, 9, fr, {}); m.box(u + 7.6, u + 8.4, v - 0.4, v + 0.4, 0, 9, fr, {});
        m.box(u, u + 8, v - 0.3, v + 0.3, 8.4, 9, fr, {});
        m.face([[u + 0.8, v, 2.2], [u + 7.2, v, 2.6], [u + 7, v, 8], [u + 1, v, 7.6]], { k: "flat", c: HIDES[(i + Math.floor(r(5) * 4)) % 4] }, [u + 4, v - 2, 5], { eave: false });
        m.face([[u + 0.8, v, 2.2], [u + 1, v, 7.6], [u + 7, v, 8], [u + 7.2, v, 2.6]], { k: "flat", c: mul(HIDES[(i + Math.floor(r(5) * 4)) % 4], 0.85) }, [u + 4, v + 2, 5], { eave: false });
      }
      for (let i = 0; i < 3; i++) {   // the vats
        const vu = U / 2 + 5, vv = -V / 2 + 4 + i * 7;
        m.prism(vu, vv, 3, 3, 0, 3.2, 10, { k: "planks", c: [104, 80, 56] });
        m.face(Array.from({ length: 10 }, (_, k) => { const t = k / 10 * Math.PI * 2 + 0.3; return [vu + Math.cos(t) * 2.7, vv + Math.sin(t) * 2.7, 2.8]; }), { k: "flat", c: [[96, 70, 44], [118, 96, 58], [82, 66, 50]][i] }, [vu, vv, 0], { nosnow: true });
      }
    } else if (id === "bakery") {   // the bakery: a rendered shop and house, the bread oven bulging out of its gable end, a wide window of loaves under an awning
      U = 34; V = 26; const H = 24, fl = 12;
      const walls = { k: "plaster", c: [226, 206, 168], plinth: 3, pc: C.dstone, fresh: true };
      m.box(-U / 2, U / 2, -V / 2, V / 2, 0, H, walls, { top: null, dec: { v: [door(4, 0, 5.5, 10), { k: "win", s: 12, t: 3, w: 14, h: 6 }, win(6, fl + 3), win(16, fl + 3), win(26, fl + 3)], u: [win(V / 2 - 2, fl + 3)] } });
      m.gable(-U / 2, U / 2, -V / 2, V / 2, H, 13, "u", { k: "tile", c: mix(C.tile, [170, 100, 66], 0.4) }, 3, walls);
      m.prism(-U / 2 - 4, -2, 6, 6, 0, 6, 10, { k: "brick" }); m.cone(-U / 2 - 4, -2, 6.4, 6, 5, 10, { k: "brick" });   // the oven
      m.box(-U / 2 - 5.5, -U / 2 - 2.5, -3.5, -0.5, 6, H + 10, { k: "brick" }, { top: { k: "flat", c: [40, 36, 34] } }); m.chims.push([-U / 2 - 4, -2, H + 11]);
      m.face([[-U / 2 + 10, V / 2, 10.5], [-U / 2 + 28, V / 2, 10.5], [-U / 2 + 28, V / 2 + 5, 8], [-U / 2 + 10, V / 2 + 5, 8]], { k: "awning", c: [168, 62, 52], c2: [228, 214, 186] }, [-U / 2 + 19, V / 2 - 3, 0], { eave: false });
      m.box(-U / 2 + 10, -U / 2 + 28, V / 2, V / 2 + 3, 0, 3, { k: "planks", c: [120, 92, 62] }, { top: { k: "heap", c: [196, 150, 86] } });   // the loaves set out on the board
      m.box(1, 7, V / 2, V / 2 + 0.6, 13.5, 16.5, { k: "flat", c: [196, 160, 72] }, {});   // its sign: a golden loaf
    } else if (id === "shop") {   // a shop: a tall timber-framed house over a broad shop window, its goods out under a striped awning
      U = 28; V = 26; const H = 30, fl = 13, dark = r(1) < 0.4;
      const walls = { k: "timber", c: dark ? C.ochre : C.white, tc: dark ? C.dtimber : C.timber, floors: [fl], post: 9, brace: r(2) > 0.5, plinth: 3, pc: C.dstone };
      jettied(m, -U / 2, U / 2, -V / 2, V / 2, H, fl, walls, { v: [door(3, 0, 5, 10), { k: "win", s: 10, t: 2.5, w: 14, h: 7 }, win(5, fl + 4), win(14, fl + 4), win(22, fl + 4)], u: [win(V / 2 - 2, fl + 4)] }, true, true, 2);
      m.gable(-U / 2, U / 2, -V / 2, V / 2, H, 15, "v", r(3) < 0.6 ? { k: "tile", c: mix(C.tile, [168, 96, 66], r(4) * 0.6) } : { k: "slate" }, 3, walls);
      m.chimney(-U / 2 + 5, 0, H + 20);
      const AW = [[[60, 96, 140], [226, 214, 190]], [[150, 54, 48], [226, 214, 190]], [[70, 116, 72], [232, 220, 196]], [[176, 132, 48], [236, 226, 200]]][Math.floor(r(5) * 4)];
      m.face([[-U / 2 + 8, V / 2, 11], [U / 2 - 1, V / 2, 11], [U / 2 - 1, V / 2 + 6, 8.5], [-U / 2 + 8, V / 2 + 6, 8.5]], { k: "awning", c: AW[0], c2: AW[1] }, [4, V / 2 - 3, 0], { eave: false });
      const GOODS = [[180, 70, 56], [208, 176, 90], [110, 140, 70], [150, 110, 160], [92, 120, 160]];
      for (let i = 0; i < 4; i++) m.box(-U / 2 + 9 + i * 4.2, -U / 2 + 12.4 + i * 4.2, V / 2 + 1, V / 2 + 4, 0, 2 + r(6 + i) * 1.6, { k: "planks", c: [110, 84, 58] }, { top: { k: "heap", c: GOODS[Math.floor(r(9 + i) * 5)] } });
      m.box(U / 2 - 1, U / 2 - 0.4, V / 2 + 1, V / 2 + 6, 15, 15.6, { k: "flat", c: C.dtimber }, {}); m.box(U / 2 - 1, U / 2 - 0.5, V / 2 + 3, V / 2 + 6, 11.8, 15, { k: "planks", c: [150, 110, 60] }, {});   // a hanging sign
    } else if (id === "town_hall") {
      U = 64; V = 44; const H = 38, fl = 17;
      const walls = { k: "stone", c: [150, 142, 126] };
      m.box(-U / 2, U / 2, -V / 2, V / 2, 0, H, walls, { top: null, dec: {
        v: [adoor(28, 0, 9, 12), awin(6, 6, 4, 6), awin(14, 6, 4, 6), awin(44, 6, 4, 6), awin(52, 6, 4, 6), win(6, fl + 6, 4, 7), win(14, fl + 6, 4, 7), win(30, fl + 6, 4, 7), win(44, fl + 6, 4, 7), win(52, fl + 6, 4, 7)],
        u: [awin(8, 6, 4, 6), awin(20, 6, 4, 6), awin(32, 6, 4, 6), win(8, fl + 6, 4, 7), win(20, fl + 6, 4, 7), win(32, fl + 6, 4, 7)] } });
      m.gable(-U / 2, U / 2, -V / 2, V / 2, H, 22, "u", { k: "slate" }, 3, walls);
      // the clock tower rising from the middle of the roof
      m.box(-8, 8, -8, 8, H, H + 44, walls, { top: null, dec: { v: [{ k: "clock", s: 3.5, t: H + 30, w: 9, h: 9 }], u: [{ k: "clock", s: 3.5, t: H + 30, w: 9, h: 9 }, awin(6, H + 16, 4, 7)] } });
      m.pyramid(-8, 8, -8, 8, H + 44, 24, { k: "slate" }, 2.5); m.finial(0, 0, H + 68, 2, 8);
      const band = { k: "stone", c: [170, 162, 144] };   // a string course at the first floor, a cornice under the eaves and round the tower's head
      m.box(-U / 2 - 0.5, U / 2 + 0.5, -V / 2 - 0.5, V / 2 + 0.5, fl - 0.4, fl + 1, band, { top: null, zb: 0 });
      m.box(-8.6, 8.6, -8.6, 8.6, H + 41.5, H + 43.2, band, { top: null, zb: H + 30 }); m.box(-8.5, 8.5, -8.5, 8.5, H + 24, H + 25.2, band, { top: null, zb: H + 10 });
      m.chimney(-U / 2 + 8, -10, H + 24); m.chimney(U / 2 - 8, 10, H + 24);
    }
    m.anchor = [0, (U + V) / 4]; m.U = U; m.V = V;
    return m;
  }

  function church(stage, variant) {
    const m = new Model(500 + stage * 31 + variant);
    let U, V;
    if (stage <= 1) {
      U = 44; V = 24; const H = 19;
      m.box(-U / 2, U / 2, -V / 2, V / 2, 0, H, { k: "planks", plinth: 3 }, { top: null, dec: { v: [awin(8, 6, 3.5, 6), awin(20, 6, 3.5, 6), awin(32, 6, 3.5, 6)], u: [adoor(V / 2 - 3.5, 0, 7, 10)] } });
      m.gable(-U / 2, U / 2, -V / 2, V / 2, H, 14, "u", { k: "shingle" }, 3, { k: "planks" });
      m.box(U / 2 - 12, U / 2 - 5, -3.5, 3.5, H + 8, H + 22, { k: "planks" }, { top: null });   // belfry
      m.pyramid(U / 2 - 12, U / 2 - 5, -3.5, 3.5, H + 22, 10, { k: "shingle" }, 1.5); m.finial(U / 2 - 8.5, 0, H + 32, 1, 5);
    } else {
      const big = stage >= 4;
      U = big ? 80 : stage === 3 ? 62 : 58; V = big ? 32 : 28; const H = big ? 34 : 28, white = variant % 2 === 0;   // half the churches are whitewashed under red tile, the rest bare stone under slate
      const st = white ? { k: "plaster", c: [228, 222, 206], plinth: 4, pc: C.stone } : { k: "stone", c: big ? [154, 146, 130] : C.stone };
      const roof = stage === 2 || white ? { k: "tile", c: C.dtile } : { k: "slate" };
      const n = Math.floor((U - 16) / 11);
      m.box(-U / 2, U / 2, -V / 2, V / 2, 0, H, st, { top: null, dec: { v: Array.from({ length: n }, (_, i) => awin(8 + i * 11, 8, 4, big ? 12 : 9)), u: stage === 2 ? [adoor(V / 2 - 4, 0, 8, 12), awin(V / 2 - 2, 18, 4, 6)] : [] } });
      m.gable(-U / 2, U / 2, -V / 2, V / 2, H, big ? 22 : 18, "u", roof, 3, st);
      {   // stepped buttresses between the windows, in bare stone even on a whitewashed church
        const B = { k: "stone", c: white ? [168, 160, 144] : st.c }, bt = H * 0.52, CAP = { k: "flat", c: [118, 112, 100] };
        const bAt = [-U / 2 + 1.6]; for (let i = 0; i < n - 1; i++) bAt.push(-U / 2 + 15.5 + i * 11 - 1.2); bAt.push(U / 2 - 2.6);
        for (const bu of bAt) {
          if (big && bu > -13 && bu < 9) continue;   // the transept stands there
          m.box(bu, bu + 2.6, V / 2, V / 2 + 3.4, 0, bt, B, { top: null });
          m.face([[bu, V / 2 + 3.4, bt], [bu + 2.6, V / 2 + 3.4, bt], [bu + 2.6, V / 2 + 1.6, bt + 2.6], [bu, V / 2 + 1.6, bt + 2.6]], CAP, [bu + 1.3, V / 2, 0], { eave: false });
          m.box(bu + 0.3, bu + 2.3, V / 2, V / 2 + 1.6, bt, H * 0.8, B, { top: null, zb: 0 });
          m.face([[bu + 0.3, V / 2 + 1.6, H * 0.8], [bu + 2.3, V / 2 + 1.6, H * 0.8], [bu + 2.3, V / 2, H * 0.8 + 2], [bu + 0.3, V / 2, H * 0.8 + 2]], CAP, [bu + 1.3, V / 2 - 2, 0], { eave: false });
        }
      }
      if (big) {   // transept
        m.box(-12, 8, -V / 2 - 14, V / 2 + 14, 0, H, st, { top: null, dec: { v: [awin(6, 8, 7, 12)], u: [awin(6, 8, 4, 10), awin(34, 8, 4, 10)] } });
        m.gable(-12, 8, -V / 2 - 14, V / 2 + 14, H, 20, "v", roof, 3, st, [{ k: "win", s: 7, t: H + 4, w: 6, h: 6, arch: true }]);
      }
      if (stage === 2) { m.box(U / 2 - 3, U / 2 + 1, -3, 3, H + 14, H + 24, st, { top: null }); m.pyramid(U / 2 - 3, U / 2 + 1, -3, 3, H + 24, 6, roof, 1); m.finial(U / 2 - 1, 0, H + 30, 1, 5); }
      else {   // the tower at the west front, the door in its foot
        const tw = big ? 22 : 18, th = big ? 84 : 64, tu0 = U / 2, tu1 = U / 2 + tw;
        m.box(tu0, tu1, -tw / 2, tw / 2, 0, th, st, { top: null, dec: {
          u: [adoor(tw / 2 - 4, 0, 8, 13), awin(tw / 2 - 2, th - 16, 4, 9)], v: [awin(tw / 2 - 2, 26, 3.5, 7), awin(tw / 2 - 2, th - 16, 4, 9)] } });
        // the tower dressed: string courses, a corbelled parapet with a pinnacle on each corner, and the cross on the spire
        const band = { k: "stone", c: white ? [176, 168, 152] : mul(st.c || C.stone, 1.12) }, tm = (tu0 + tu1) / 2;
        for (const z of [th * 0.36, th - 21]) m.box(tu0 - 0.5, tu1 + 0.5, -tw / 2 - 0.5, tw / 2 + 0.5, z, z + 1.3, band, { top: null, zb: 0 });
        m.box(tu0 - 0.9, tu1 + 0.9, -tw / 2 - 0.9, tw / 2 + 0.9, th - 2.6, th + 1.2, band, { top: null, zb: th - 8 });
        for (const [cu, cv] of [[tu0, -tw / 2], [tu1, -tw / 2], [tu1, tw / 2], [tu0, tw / 2]]) { m.box(cu - 1.5, cu + 1.5, cv - 1.5, cv + 1.5, th + 1.2, th + 6, band, { top: null, zb: th - 8 }); m.pyramid(cu - 1.5, cu + 1.5, cv - 1.5, cv + 1.5, th + 6, 5, { k: "stone", c: mul(band.c, 0.9) }, 0.3); }
        if (big) m.pyramid(tu0, tu1, -tw / 2, tw / 2, th, 58, white ? { k: "shingle", c: [92, 74, 60] } : { k: "slate" }, 1.5);
        else m.pyramid(tu0 + 1.2, tu1 - 1.2, -tw / 2 + 1.2, tw / 2 - 1.2, th + 1.2, 24, roof, 0.6);
        m.finial(tm, 0, th + (big ? 58 : 25.2), 1, big ? 9 : 7);
        U = U + tw * 2;   // keep the anchor under the whole church
      }
    }
    m.anchor = [0, (U + V) / 4]; m.U = U; m.V = V;
    return m;
  }


  // ---------------------------------------------------------------- the keep, and the castles it grows into
  // stage 1 keep · 2 castle · 3 fortress · 4 citadel. Each stands beside its town; every stage keeps the last one's
  // keep at its heart and builds out round it.
  function crenel(m, loop, z, mat, step = 6, w = 3.2, h = 4.5) {   // merlons along a closed loop of [u, v] points
    for (let i = 0; i < loop.length; i++) {
      const a = loop[i], b = loop[(i + 1) % loop.length], L = Math.hypot(b[0] - a[0], b[1] - a[1]), n = Math.max(2, Math.round(L / step));
      for (let k = 0; k < n; k += 2) { const t = (k + 0.5) / n, u = a[0] + (b[0] - a[0]) * t, v = a[1] + (b[1] - a[1]) * t; m.box(u - w / 2, u + w / 2, v - w / 2, v + w / 2, z, z + h, mat); }
    }
  }
  const sq = (u0, u1, v0, v1) => [[u0, v0], [u1, v0], [u1, v1], [u0, v1]];
  const ring = (u, v, r, n = 10) => Array.from({ length: n }, (_, i) => [u + Math.cos(i / n * Math.PI * 2 + 0.3) * r, v + Math.sin(i / n * Math.PI * 2 + 0.3) * r]);
  function roundTower(m, u, v, r, h, mat, roof) {
    m.prism(u, v, r, r * 0.95, 0, h, 12, mat);
    if (roof) { m.prism(u, v, r * 0.95 + 1.2, r * 0.95 + 1.2, h - 3, h, 12, mat); m.cone(u, v, r + 2.2, h, r * 2.2, 12, roof); }
    else { m.prism(u, v, r + 1.4, r + 1.4, h - 3, h, 12, mat); crenel(m, ring(u, v, r + 0.6, 12), h, mat, 4.5, 3, 4); }
  }
  function keepTower(m, K, h, mat, roofed) {
    const k = K / 2;
    const slit = (s, t) => ({ k: "slit", s, t, w: 1.5, h: 5 });
    m.box(-k, k, -k, k, 0, h, { ...mat, plinth: 6, pc: mul(mat.c, 0.8) }, { top: { k: "stone", c: mul(mat.c, 0.62) }, dec: {   // (the roof leads, dark between the pale battlements)
      v: [awin(k - 2.2, h * 0.3, 4.4, 8), awin(k - 2.2, h * 0.53, 4.4, 9), awin(k * 0.4 - 0.6, h * 0.76, 3.8, 8), awin(k * 1.4 - 0.6, h * 0.76, 3.8, 8), slit(k * 0.38, h * 0.2), slit(k * 1.55, h * 0.2), slit(k * 0.38, h * 0.47), slit(k * 1.55, h * 0.47)],
      u: [awin(k - 2.2, h * 0.45, 4.4, 9), awin(k * 0.4 - 0.6, h * 0.76, 3.8, 8), awin(k * 1.4 - 0.6, h * 0.76, 3.8, 8), slit(k * 0.38, h * 0.24), slit(k * 1.55, h * 0.24), slit(k - 0.75, h * 0.2)] } });
    if (roofed) { m.box(-k + 3, k - 3, -k + 3, k - 3, h, h + 12, mat, { top: null, dec: { v: [win(k - 5, h + 3, 3, 5), win(k + 1, h + 3, 3, 5)], u: [win(k - 3, h + 3, 3, 5)] } }); m.pyramid(-k + 3, k - 3, -k + 3, k - 3, h + 12, k * 0.9, { k: "slate" }, 1.5); }
    crenel(m, sq(-k, k, -k, k), h, mat, 5.5);
    const band = { k: mat.k, c: mat.c.map((x) => Math.min(255, x + 14)) };
    for (const z of [h * 0.36, h * 0.66]) m.box(-k - 0.8, k + 0.8, -k - 0.8, k + 0.8, z, z + 1.6, band, { top: null });   // string courses
    m.box(-k - 1.2, k + 1.2, -k - 1.2, k + 1.2, h - 4, h, band);   // the parapet, corbelled out a little
    for (const t of [-0.5, 0.5]) {   // pilaster buttresses up each face, thicker at the foot
      m.box(t * k - 2.5, t * k + 2.5, k, k + 2.4, 0, h - 5, mat, { top: null }); m.box(k, k + 2.4, t * k - 2.5, t * k + 2.5, 0, h - 5, mat, { top: null });
      m.box(t * k - 3.5, t * k + 3.5, k, k + 4, 0, 9, mat); m.box(k, k + 4, t * k - 3.5, t * k + 3.5, 0, 9, mat);
    }
    if (!roofed) {   // the lord's banner on its pole above the roof
      m.box(-0.6, 0.6, -0.6, 0.6, h, h + 26, { k: "planks", c: [80, 62, 44] });
      m.flags.push([0, 0, h + 25.6, 1.25]);
    } else m.flag(0, 0, h + 12 + k * 0.9 - 1.5, 13, 1.1);
    for (const [cu, cv] of [[-k, -k], [k, -k], [k, k], [-k, k]]) {   // corner turrets, corbelled out at the top
      m.prism(cu, cv, 3.6, 3.6, h - 10, h + 6, 8, mat); m.cone(cu, cv, 4.6, h + 6, 8, 8, { k: "slate" });
    }
  }
  // a part built about its own origin, set down at (du, dv) in the model
  function setAt(m, du, dv, build) {
    const sub = new Model(m.seed + 1); build(sub);
    for (const f of sub.f) m.face(f.pts.map((p) => [p[0] + du, p[1] + dv, p[2]]), f.mat, [du, dv, 20], { dec: f.dec, zb: f.zb, top: f.top });
    for (const p of sub.flags) m.flags.push([p[0] + du, p[1] + dv, p[2], p[3]]);
  }
  // a range of building: stone walls, a row of windows on its two visible faces, a gabled roof along its length
  function range(m, u0, u1, v0, v1, h, mat, roof, axis, foot) {
    const Lu = u1 - u0, Lv = v1 - v0, row = (L, t) => Array.from({ length: Math.max(1, Math.floor((L - 8) / 11)) }, (_, i) => awin(6 + i * 11, t, 3.4, 8));
    m.box(u0, u1, v0, v1, 0, h, foot ? { ...mat, plinth: mat.plinth ?? 4.5, pc: mat.pc || mul(mat.c, 0.78) } : mat, { top: null, dec: { u: row(Lv, h * 0.45), v: row(Lu, h * 0.45) } });   // (on a darker footing course, like the keep beside it: it stands on the ground)
    if (foot) m.box(u0 - 0.9, u1 + 0.9, v0 - 0.9, v1 + 0.9, 0, 1.6, { k: mat.k, c: mul(mat.c, 0.7) }, { top: { k: "stone", c: mul(mat.c, 0.62) } });   // and a step of footing stone out beyond the wall all round
    m.gable(u0, u1, v0, v1, h, axis === "v" ? Lu * 0.42 : Lv * 0.42, axis, roof, 2, mat);
  }
  // a great round tower: a battered foot, arrow slits up the shaft, a string course, and the fighting top corbelled out in
  // two steps under its battlements, the wall-walk within them (z0: where it stands, top: the height of the walk's parapet)
  function crownTower(m, u, v, r, z0, top, mat, pole = 15, fs = 1) {
    const n = 12, H = top - z0, dk = { k: "stone", c: mul(mat.c, 0.8) }, lt = { k: "stone", c: mat.c.map((x) => Math.min(255, x + 10)) }, w = 2 * r * Math.sin(Math.PI / n);
    const sl = (t, hh = 7.5) => ({ k: "slit", s: w / 2 - 1, t, w: 2, h: hh }), rp = r + 2.5, ri = r + 0.9;
    const at = (rad, i, z) => { const a = (i / n) * Math.PI * 2 + 0.3; return [u + Math.cos(a) * rad, v + Math.sin(a) * rad, z]; };
    m.prism(u, v, r + 2.2, r + 0.2, z0, z0 + 8, n, dk);
    m.prism(u, v, r, r * 0.95, z0 + 8, top - 7, n, mat, { decs: { 11: [sl(z0 + H * 0.3), sl(top - 22)], 2: [sl(z0 + H * 0.36), sl(top - 25)], 0: [sl(z0 + H * 0.56, 5.5)], 1: [sl(z0 + H * 0.2, 5.5)] } });
    m.prism(u, v, r * 0.975 + 0.5, r * 0.97 + 0.5, z0 + H * 0.47, z0 + H * 0.47 + 1.3, n, dk);      // a string course
    m.prism(u, v, r * 0.95 + 0.8, r * 0.95 + 0.8, top - 8.6, top - 6.6, n, dk);                    // the corbel table, stepping out
    m.prism(u, v, r + 1.7, r + 1.7, top - 6.6, top - 4.6, n, dk);
    m.prism(u, v, rp, rp, top - 4.6, top, n, lt);                                                  // the parapet
    for (let i = 0; i < n; i++) {
      m.face([at(ri, i, top - 3.4), at(ri, i + 1, top - 3.4), at(ri, i + 1, top), at(ri, i, top)], dk, at(ri * 3, i + 0.5, top), { zb: top - 4, eave: false });   // its inner face, seen across the top
      m.face([at(ri, i, top), at(ri, i + 1, top), at(rp, i + 1, top), at(rp, i, top)], lt, [u, v, top - 9], { nosnow: true });
    }
    m.face(Array.from({ length: n }, (_, i) => at(ri, i, top - 3.4)), { k: "stone", c: mul(mat.c, 0.6) }, [u, v, top - 20]);   // the leads of the walk
    crenel(m, Array.from({ length: n }, (_, i) => at(rp - 0.8, i, 0).slice(0, 2)), top, lt, 4.5, 3, 4.2);
    if (pole) m.flag(u, v, top - 3.4, pole + 3.4, fs);
  }
  // a stretch of curtain wall between two towers, standing on z0: a dripstone course, a walk, battlements on both edges
  function curtain(m, u0, u1, v0, v1, z0, zt, mat, decs) {
    const dk = { k: "stone", c: mul(mat.c, 0.8) }, walk = { k: "stone", c: mul(mat.c, 0.62) }, lt = { k: "stone", c: mat.c.map((x) => Math.min(255, x + 10)) }, alongU = u1 - u0 > v1 - v0;
    m.box(u0, u1, v0, v1, z0, zt, mat, { top: walk, dec: decs });
    m.box(u0 - (alongU ? 0 : 0.9), u1 + (alongU ? 0 : 0.9), v0 - (alongU ? 0.9 : 0), v1 + (alongU ? 0.9 : 0), zt - 1.8, zt, dk, { top: walk, zb: zt - 6 });
    const L = alongU ? u1 - u0 : v1 - v0;
    for (let s = 2; s < L - 3; s += 6) for (const e of [0, 1]) {
      if (alongU) m.box(u0 + s, u0 + s + 3.2, e ? v1 - 0.7 : v0 - 0.9, e ? v1 + 0.9 : v0 + 0.7, zt, zt + 4.5, lt, { zb: zt - 6 });
      else m.box(e ? u1 - 0.7 : u0 - 0.9, e ? u1 + 0.9 : u0 + 0.7, v0 + s, v0 + s + 3.2, zt, zt + 4.5, lt, { zb: zt - 6 });
    }
  }
  // the outcrop a castle stands on: living rock rising steep from the ground to a level top (hw: half the top's width;
  // the foot spreads further at the back and the sides than toward +v, where the way up is)
  function outcrop(m, hw, H, seed, c = [128, 120, 104], dc = [104, 98, 88]) {
    const N = 32, P = 5, lv = [[1.22, 0], [1.15, 0.36], [1.05, 0.76], [1, 1]];
    const rr = (a) => hw / Math.pow(Math.pow(Math.abs(Math.cos(a)), P) + Math.pow(Math.abs(Math.sin(a)), P), 1 / P);
    const R = lv.map(([k, z], q) => Array.from({ length: N }, (_, i) => {
      const a = i / N * Math.PI * 2 + 0.1, toV = Math.max(0, Math.sin(a)), kk = 1 + (k - 1) * (1 - 0.6 * toV) * (q < 3 ? 0.55 + 0.62 * hash(seed + i * 3, 11 + q) : 1), r = rr(a) * kk;
      return [Math.cos(a) * r, Math.sin(a) * r, z * H * (q && q < 3 ? 0.88 + 0.24 * hash(seed + i, 5 + q) : 1)]; }));
    const core = [0, 0, -hw * 0.5], o = { sm: { a: core, b: core }, eave: false, zb: -9 };
    for (let q = 0; q + 1 < R.length; q++) for (let i = 0; i < N; i++) { const j = (i + 1) % N, k = 0.9 + 0.2 * hash(seed + i * 5 + q, 7 + i);
      m.face([R[q][i], R[q][j], R[q + 1][j], R[q + 1][i]], { k: "rock", c: (hash(seed + i * 3, q * 11) < 0.3 ? dc : c).map((x) => Math.round(x * k)), tz: 2 }, [0, 0, 0], o); }
    m.face(R[R.length - 1], { k: "rock", c, tz: 2 }, [0, 0, -20], { eave: false, zb: -9 });
  }
  // The high castle (the keep's last stage), on its rock: tall round towers with corbelled fighting tops at three corners
  // and midway along one wall, a shorter round tower under a conical roof at the fourth, high curtain walls with
  // battlements between them, a square gate keep in the wall toward +v, the hall and lodgings roofed within; and the way
  // up to the gate: a stone stair against the rock, then a timber trestle bridge along under the wall to the gate.
  function highCastle(m, variant) {
    const z0 = 18, st = { k: "stone", c: [172, 164, 147] }, st2 = { k: "stone", c: [163, 155, 138] }, dk = { k: "stone", c: [130, 124, 111] }, slate = { k: "slate" }, red = { k: "tile", c: [150, 82, 62] };
    const E = 40, T = 2.6, zt = z0 + 29, sl = (s, t, hh = 6.5) => ({ k: "slit", s, t, w: 1.7, h: hh });
    outcrop(m, 51, z0, 930 + variant);
    for (const [bu, bv, br, bh] of [[-60, 14, 5, 6], [57, -22, 4.5, 5], [-24, -61, 4, 4.5]]) heap(m, bu, bv, br, br * 0.8, bh, [124, 117, 102], 5 + variant, [[1, 0], [0.62, 0.6]], {});   // boulders fallen at its foot
    m.box(-E, E, -E, E, z0, z0 + 0.3, dk, { top: { k: "stone", c: [132, 126, 112] } });   // the court, paved
    // within: the great hall under red tiles along one side, the lodgings slated across the back
    const rangeAt = (u0, u1, v0, v1, h, roof, axis) => {
      const Lu = u1 - u0, Lv = v1 - v0, row = (L) => Array.from({ length: Math.max(1, Math.floor((L - 8) / 11)) }, (_, i) => awin(6 + i * 11, z0 + h * 0.5, 3.4, 8));
      m.box(u0, u1, v0, v1, z0, z0 + h, st2, { top: null, dec: { u: row(Lv), v: row(Lu) } }); m.gable(u0, u1, v0, v1, z0 + h, axis === "v" ? Lu * 0.44 : Lv * 0.44, axis, roof, 2, st2); };
    rangeAt(-35, -13, -30, 22, 31, red, "v"); rangeAt(-9, 29, -35, -15, 29, slate, "u");
    m.chims.push([-24, -18, z0 + 46], [10, -25, z0 + 42]);
    // the curtain, high on the rock's edge
    curtain(m, -E, E, E - T, E + T, z0, zt, st, { v: [sl(18, z0 + 15), sl(60, z0 + 15)] });
    curtain(m, E - T, E + T, -E, E, z0, zt, st, { u: [sl(20, z0 + 15), sl(60.5, z0 + 15)] });
    curtain(m, -E, E, -E - T, -E + T, z0, zt, st); curtain(m, -E - T, -E + T, -E, E, z0, zt, st);
    // the towers
    crownTower(m, -E, -E, 11.5, 4, 96, st, 17, 1.15);
    crownTower(m, -E, E, 10.5, 4, 106, st, 15, 1);
    crownTower(m, E, -E, 10.5, 4, 111, st, 15, 1);
    crownTower(m, E + 1, -2, 8, 5, 80, st2, 12, 0.9);
    { const u = E, v = E, r = 10.5, top = 66, w = 2 * r * Math.sin(Math.PI / 12), s2 = (t) => sl(w / 2 - 0.85, t, 6);   // the shorter tower, under its conical roof
      m.prism(u, v, r + 2.2, r + 0.2, 4, 12, 12, dk);
      m.prism(u, v, r, r * 0.96, 12, top - 5, 12, st2, { decs: { 11: [s2(26), s2(top - 19)], 2: [s2(31), s2(top - 21)], 0: [s2(18)] } });
      m.prism(u, v, r * 0.97 + 0.5, r * 0.97 + 0.5, 40, 41.3, 12, dk);
      m.prism(u, v, r * 0.96 + 0.9, r * 0.96 + 0.9, top - 6.5, top - 4.5, 12, dk); m.prism(u, v, r + 1.8, r + 1.8, top - 4.5, top, 12, st2, { decs: { 11: [win(1.6, top - 3.6, 2, 2.4)], 0: [win(1.6, top - 3.6, 2, 2.4)], 2: [win(1.6, top - 3.6, 2, 2.4)] } });
      m.cone(u, v, r + 3.4, top, 27, 12, { k: "tile", c: [142, 80, 60] }); m.flag(u, v, top + 25.5, 11, 0.9); }
    // the square gate keep, astride the wall: the gate under its arch, a chamber over it, battlements corbelled out
    { const gu = 12.5, v0 = E - 9, v1 = E + 10, top = z0 + 66, band = { k: "stone", c: [164, 158, 145] };
      m.box(-gu, gu, v0, v1, z0 - 6, top, { ...st, plinth: z0 + 5, pc: dk.c }, { top: { k: "stone", c: [94, 90, 82] }, dec: {
        v: [{ k: "gate", s: gu - 5.5, t: z0, w: 11, h: 14.5, arch: true }, awin(gu - 6.6, z0 + 27, 3.2, 8), awin(gu + 3.4, z0 + 27, 3.2, 8), sl(gu - 0.85, z0 + 43, 7)],
        u: [sl(5, z0 + 13), sl(11.5, z0 + 29, 7), awin(7, z0 + 43, 3.2, 7)] } });
      for (const z of [z0 + 21, z0 + 39]) m.box(-gu - 0.7, gu + 0.7, v0 - 0.7, v1 + 0.7, z, z + 1.5, band, { top: null });
      m.box(-gu - 0.9, gu + 0.9, v0 - 0.9, v1 + 0.9, top - 7, top - 5, dk, { top: null }); m.box(-gu - 1.9, gu + 1.9, v0 - 1.9, v1 + 1.9, top - 5, top, band, { top: { k: "stone", c: [94, 90, 82] } });
      crenel(m, sq(-gu - 1.1, gu + 1.1, v0 - 1.1, v1 + 1.1), top, band, 5, 3.2, 4.6);
      for (const [cu, cv] of [[-gu, v1], [gu, v1]]) { m.prism(cu, cv, 3.4, 3.4, top - 11, top + 5, 8, st); m.cone(cu, cv, 4.4, top + 5, 8, 8, slate); }   // bartizans at its outer corners
      m.flag(0, (v0 + v1) / 2, top, 17, 1.1); }
    // the way up: the stair in stone, then the trestle
    const W = { k: "planks", c: [124, 96, 64] }, DW = { k: "flat", c: [84, 64, 44] }, a0 = E + 13.4, a1 = E + 23.4, uS = 41, n = 9;
    for (let i = 0; i < n; i++) { const ua = 64 - (64 - uS) * (i + 1) / n, ub = 64 - (64 - uS) * i / n; m.box(ua, ub, a0, a1, 0, z0 * (i + 1) / n, st2, { top: { k: "stone", c: [156, 150, 136] } }); }
    m.box(uS - 5, uS, a0 - 0.6, a1 + 0.6, 0, z0, st, { top: { k: "stone", c: [150, 144, 130] } });   // the stair head: a stone pier the bridge springs from
    m.box(uS, 64.5, a0 - 1.2, a0, 0, z0 + 3, st, { top: { k: "stone", c: [150, 144, 130] } });       // and a wall up its inner side
    const d0 = -10, d1 = uS - 5;
    m.box(d0, d1, a0, a1, z0 - 1.1, z0, W, { top: { k: "planks", c: [146, 116, 80] }, zb: 0 });
    for (let u = d1 - 4; u > d0; u -= 7.5) {   // the bents: two posts, a cap, cross-braced
      for (const v of [a0 + 0.9, a1 - 0.9]) m.sbox(u - 0.6, u + 0.6, v - 0.6, v + 0.6, 0, z0 - 1.1, DW, null);
      m.sbox(u - 0.7, u + 0.7, a0 - 0.4, a1 + 0.4, z0 - 2.3, z0 - 1.1, DW);
      limb(m, [u, a0 + 0.9, 1], [u, a1 - 0.9, z0 - 2.6], 0.7, DW); limb(m, [u, a1 - 0.9, 1], [u, a0 + 0.9, z0 - 2.6], 0.7, DW);
      if (u - 7.5 > d0) limb(m, [u, a1 - 0.9, z0 - 2.4], [u - 7.5, a1 - 0.9, 1.5], 0.6, DW);
    }
    m.box(-8, 8, E + 9.5, a0, z0 - 1.1, z0, W, { top: { k: "planks", c: [146, 116, 80] }, zb: 0 });   // the landing before the gate
    for (const v of [a0 + 0.3, a1 - 0.3]) for (let u = d1; u >= d0; u -= 7.5) if (v > a0 + 1 || Math.abs(u) > 7) m.sbox(u - 0.3, u + 0.3, v - 0.3, v + 0.3, z0, z0 + 3.6, DW, null);   // a handrail either side
    m.sbox(d0, d1, a1 - 0.52, a1 - 0.08, z0 + 3.1, z0 + 3.6, DW); m.sbox(7, d1, a0 + 0.08, a0 + 0.52, z0 + 3.1, z0 + 3.6, DW); m.sbox(d0, -7, a0 + 0.08, a0 + 0.52, z0 + 3.1, z0 + 3.6, DW);
  }
  // The keep, the great building at the heart of its ward (the ward's walls, towers and gate are the town's own wall
  // pieces, laid out by the village). 0 the site: footings, the first courses under scaffolding, stone and timber
  // stacked, the masons' lodge · 1 a great keep with its forebuilding and a hall · 2 a castle: keep, great hall, chapel
  // and a range of lodgings round a court · 3 a fortress: the keep roofed and taller, a chapel spire, a round tower ·
  // 4 the high castle on its rock (highCastle).
  function castle(stage, variant) {
    const m = new Model(900 + stage * 17 + variant), st = { k: "stone", c: stage >= 3 ? [152, 146, 134] : [142, 134, 120] }, roof = { k: "slate" }, red = { k: "tile", c: [150, 82, 62] };
    const wood = { k: "planks", c: [118, 90, 60] }, dwood = { k: "planks", c: [92, 70, 48] }, SB = { k: "stone", c: [168, 158, 138] };
    let H;
    if (stage >= 4) { highCastle(m, variant); H = 66; }
    else if (stage === 0) {
      H = 52;
      // the keep's footings, a course or two up, and its back corner already rising under scaffolding
      const K = 46, k = K / 2, c0 = -10, T = 5;
      for (const [u0, u1, v0, v1] of [[c0 - k, c0 + k, c0 - k, c0 - k + T], [c0 - k, c0 - k + T, c0 - k, c0 + k], [c0 + k - T, c0 + k, c0 - k, c0 + k], [c0 - k, c0 + k, c0 + k - T, c0 + k]]) m.box(u0, u1, v0, v1, 0, 3, st, { top: { k: "stone", c: [112, 106, 94] } });
      m.box(c0 - k, c0 + k, c0 - k, c0 - k + T, 3, 22, st); m.box(c0 - k, c0 - k + T, c0 - k, c0 + 6, 3, 15, st);
      m.box(c0 - k + T, c0 + k - T, c0 - k + T, c0 + k - T, 0, 0.6, { k: "flat", c: [110, 92, 68] }, { top: { k: "soil", c: [112, 94, 70] } });   // the floor within, trodden earth and mortar droppings
      for (let u = c0 - k - 3; u <= c0 + k + 3; u += 9) for (const v of [c0 - k - 3, c0 - k + T + 2]) m.box(u - 0.5, u + 0.5, v - 0.5, v + 0.5, 0, 30, dwood, {});   // scaffold poles
      for (const z of [11, 21, 29]) m.box(c0 - k - 4, c0 + k + 4, c0 - k - 4, c0 - k + T + 3, z, z + 0.8, wood, { top: { k: "planks", c: [140, 110, 76] } });
      // the hall's footings beside it
      for (const [u0, u1, v0, v1] of [[18, 44, -40, -36], [18, 22, -40, 14], [40, 44, -40, 14], [18, 44, 10, 14]]) m.box(u0, u1, v0, v1, 0, 2.5, st, { top: { k: "stone", c: [112, 106, 94] } });
      // dressed stone and squared timber stacked ready, a lime pit, the masons' lodge
      for (let i = 0; i < 4; i++) for (let j = 0; j < 3; j++) m.box(-46 + i * 4.4, -42 + i * 4.4, 30 + j * 4.4, 34 + j * 4.4, 0, 3.4, SB);
      for (let i = 0; i < 3; i++) m.box(-44 + i * 4.4, -40 + i * 4.4, 32, 36, 3.4, 6.8, SB);
      m.box(-20, -2, 36, 44, 0, 5, { k: "logs", c: [132, 98, 64] }, { top: { k: "planks", c: [124, 96, 64] } });
      m.box(5.4, 16.6, 29.4, 40.6, 0, 1.1, { k: "planks", c: [112, 88, 62] }, { top: { k: "planks", c: [128, 100, 70] } }); m.box(6, 16, 30, 40, 0, 1.15, { k: "flat", c: [150, 146, 136] }, { top: { k: "soil", c: [146, 142, 132] } });   // the lime pit: boarded round, the slaked lime grey-white and crusted
      m.cone(-8, 27, 5.5, 0, 3.6, 9, { k: "heap", c: [176, 150, 104] });   // a heap of sand for the mortar
      { const lu = c0 + k + 5.4, lv = c0 - k + 2, W2 = { k: "planks", c: [150, 120, 84] };   // a ladder up to the first lift of the scaffold
        for (const dv of [0, 2]) limb(m, [lu + 4, lv + dv, 0], [lu, lv + dv, 12], 0.5, W2);
        for (let i = 1; i < 6; i++) limb(m, [lu + 4 - i * 0.66, lv, i * 2], [lu + 4 - i * 0.66, lv + 2, i * 2], 0.35, W2); }
      m.box(26, 46, 24, 38, 0, 11, wood, { top: null, dec: { v: [adoor(8, 0, 5, 8)] } }); m.gable(26, 46, 24, 38, 11, 7, "u", { k: "thatch" }, 1.5, wood);
    } else {
      const K = stage === 1 ? 46 : stage === 2 ? 50 : 54, kh = [0, 84, 92, 104, 112][stage], kc = -14;
      if (stage >= 2) {   // the ranges round the court: the great hall along the back, lodgings down the side, a chapel
        range(m, -6, 56, -62, -38, 30, st, roof, "u", true);
        range(m, 34, 58, -36, 34, 24, st, red, "v", true);
        m.box(-58, -40, 18, 52, 0, 26, st, { top: null, dec: { u: [awin(8, 10, 4, 12), awin(20, 10, 4, 12)] } }); m.gable(-58, -40, 18, 52, 26, 10, "v", roof, 2, st);
        m.prism(-49, 54, 9, 9, 0, 26, 10, st); m.cone(-49, 54, 10, 26, 8, 10, roof);   // the chapel's apse
        if (stage >= 3) { m.box(-55, -43, 6, 18, 0, 42, st, { top: null }); m.pyramid(-55, -43, 6, 18, 42, 26, roof, 1); }   // its spire
      } else range(m, 14, 40, -42, 20, 26, st, roof, "v", true);   // the hall beside the keep
      setAt(m, kc, kc, (sub) => keepTower(sub, K, kh, st, stage >= 3));
      // the forebuilding, with the stair up to the door
      m.box(kc - 8, kc + 8, kc + K / 2, kc + K / 2 + 16, 0, 30, st, { dec: { v: [adoor(5, 0, 6, 10), awin(5.5, 18, 3, 6)] } }); crenel(m, sq(kc - 8, kc + 8, kc + K / 2, kc + K / 2 + 16), 30, st, 5);
      if (stage >= 3) roundTower(m, 50, 44, 12, 64, st, roof);
      H = stage === 1 ? 50 : 66;
    }
    // the whole of it half as big again: a very large building, its windows spread over the bigger walls
    const F = stage === 0 ? 1.35 : 1.5, big = new Model(m.seed);
    for (const f of m.f) big.face(f.pts.map((q) => [q[0] * F, q[1] * F, q[2] * F]), f.mat, f.pts.reduce((a, q) => [a[0] + q[0] * F / f.pts.length - f.n[0] / f.pts.length, a[1] + q[1] * F / f.pts.length - f.n[1] / f.pts.length, a[2] + q[2] * F / f.pts.length - f.n[2] / f.pts.length], [0, 0, 0]), { dec: f.dec && f.dec.map((d) => ({ ...d, s: d.s * F, t: d.t * F, w: d.w * 1.2, h: d.h * 1.2 })), zb: f.zb != null ? f.zb * F : f.zb, top: f.top, eave: f.eave });
    big.chims = m.chims; big.flags = m.flags.map((q) => [q[0] * F, q[1] * F, q[2] * F, (q[3] || 1) * 1.25]);
    const U = Math.round(H * 2 * F);
    big.anchor = [0, U / 2]; big.U = U; big.V = U;
    return big;
  }

  // ---------------------------------------------------------------- docks and ports (stage 1 jetty · 2 harbour · 3 port)
  // built with the land behind (-v) and the water ahead (+v): the anchor is where the shore runs
  const TIMBER = { k: "planks", c: [120, 92, 64] }, DTIMBER = { k: "planks", c: [92, 70, 50] };
  // a hull lying along v, stern at -v and stem at +v: clinker strakes swelling amidships and drawn in to the stem, the
  // sheer rising to both ends, a deck below the gunwale. Returns the deck's height and the half-beam at a station (0..1)
  function hullShape(m, u, v, L, B, H, tar = [92, 68, 48]) {
    const PR = [[0, 0.52], [0.1, 0.8], [0.26, 1], [0.58, 1], [0.76, 0.8], [0.9, 0.46], [1, 0.05]], v0 = v - L / 2, dz = H * 0.72, wl = 0.8;
    const hw = (t) => { for (let i = 1; i < PR.length; i++) if (t <= PR[i][0]) { const a = PR[i - 1], b = PR[i]; return B / 2 * (a[1] + (b[1] - a[1]) * (t - a[0]) / (b[0] - a[0])); } return 0.03 * B; };
    const gz = (t) => H + H * 0.3 * (2 * t - 1) ** 2 + (t > 0.8 ? (t - 0.8) * H * 0.9 : 0), N = 10, hull = { k: "logs", c: tar }, cap = { k: "flat", c: [150, 122, 86] }, o = { zb: 0, eave: false, nosnow: true };
    const C0 = [u, v, H / 2];
    for (let i = 0; i < N; i++) {
      const t0 = i / N, t1 = (i + 1) / N, a = v0 + L * t0, b = v0 + L * t1, w0 = hw(t0), w1 = hw(t1), g0 = gz(t0), g1 = gz(t1);
      for (const sd of [1, -1]) {
        m.face([[u + sd * w0 * 0.8, a, 0], [u + sd * w1 * 0.8, b, 0], [u + sd * w1, b, g1], [u + sd * w0, a, g0]], hull, C0, o);                                   // the side, flaring up from the water
        m.face([[u + sd * (w0 - wl), a, dz], [u + sd * (w1 - wl), b, dz], [u + sd * (w1 - wl), b, g1], [u + sd * (w0 - wl), a, g0]], { k: "planks", c: mul(tar, 1.25) }, [u + sd * 60, v, H], { zb: dz, eave: false, nosnow: true });   // the bulwark, seen from inboard
        m.face([[u + sd * w0, a, g0], [u + sd * w1, b, g1], [u + sd * (w1 - wl), b, g1], [u + sd * (w0 - wl), a, g0]], cap, [u, v, -20], { nosnow: true });           // the gunwale
      }
      m.face([[u - w0 + wl, a, dz], [u + w0 - wl, a, dz], [u + w1 - wl, b, dz], [u - w1 + wl, b, dz]], { k: "planks", c: [156, 126, 88] }, [u, v, -20], { abs: true });   // the deck
    }
    m.face([[u - hw(0) * 0.8, v0, 0], [u + hw(0) * 0.8, v0, 0], [u + hw(0), v0, gz(0)], [u - hw(0), v0, gz(0)]], hull, C0, o);   // the transom
    m.face([[u - hw(0) + wl, v0 + wl, dz], [u + hw(0) - wl, v0 + wl, dz], [u + hw(0) - wl, v0 + wl, gz(0)], [u - hw(0) + wl, v0 + wl, gz(0)]], { k: "planks", c: mul(tar, 1.25) }, [u, v0 - 60, H], { zb: dz, eave: false, nosnow: true });
    return { dz, hw, gz, v0 };
  }
  function ship(m, u, v, L, big, set) {   // a cog moored along v: the hull, a castle at the stern, the mast and its yard, the sail furled along it (or set)
    const B = big ? 22 : 17, H = big ? 13 : 10, LL = L + 2, S = hullShape(m, u, v + 1, LL, B, H), { dz } = S, wood = { k: "planks", c: [112, 84, 58] }, rope = { k: "flat", c: [64, 54, 44] };
    // the sterncastle: a planked stage over the quarter with a rail round it
    const c0 = S.v0 + 0.4, c1 = S.v0 + LL * 0.2, cw = S.hw(0.1) - 0.3, cz = S.gz(0) + 2.6;
    m.box(u - cw, u + cw, c0, c1, dz, cz, { k: "planks", c: [104, 78, 54] }, { top: { k: "planks", c: [160, 130, 92] }, dec: { v: [door(cw - 1.6, dz, 3.2, cz - dz - 1.2, [70, 52, 38])] } });
    for (const [a0, a1, b0, b1] of [[u - cw, u - cw + 0.5, c0, c1], [u + cw - 0.5, u + cw, c0, c1], [u - cw, u + cw, c0, c0 + 0.5], [u - cw, u + cw, c1 - 0.5, c1]]) m.box(a0, a1, b0, b1, cz + 1.9, cz + 2.5, wood, {});
    for (const a of [u - cw + 0.3, u + cw - 0.3]) for (const b of [c0 + 0.3, (c0 + c1) / 2, c1 - 0.3]) m.sbox(a - 0.3, a + 0.3, b - 0.3, b + 0.3, cz, cz + 1.9, wood, null);
    // cargo on deck
    for (const [du, dv, r] of [[-B * 0.2, LL * 0.2, 1.9], [B * 0.14, LL * 0.26, 1.7]]) { m.prism(u + du, v + dv, r, r * 1.08, dz, dz + 3.6, 8, { k: "planks", c: [128, 92, 58] }); m.prism(u + du, v + dv, r * 1.1, r * 1.1, dz + 1.5, dz + 1.9, 8, { k: "flat", c: [60, 52, 46] }); }
    m.box(u - B * 0.1, u + B * 0.16, v + LL * 0.1, v + LL * 0.1 + 4.2, dz, dz + 3, { k: "planks", c: [146, 112, 74] }, {});
    // mast, yard and sail
    const mh = big ? 62 : 48, vm = v + LL * 0.02, zt = H + mh, zy = H + mh * 0.8, sz = big ? 22 : 16.5, cream = [224, 214, 188];
    m.prism(u, vm, 1.0, 0.6, dz, zt, 6, DTIMBER); m.sbox(u - 1.5, u + 1.5, vm - 1.5, vm + 1.5, zy + 3.4, zy + 6.2, { k: "planks", c: [104, 78, 54] });   // (the top, a little tub for the lookout)
    limb(m, [u - sz, vm + 1, zy], [u + sz, vm + 1, zy], 0.9, DTIMBER);
    if (set) {   // the sail set and filling: bellied forward between the yard and its foot, in broad stripes
      const NC = 6, zb2 = H + 9, bel = (a, r) => 0.9 + 3.6 * Math.sin(Math.PI * a) * Math.sin(Math.PI * (0.25 + 0.6 * r));
      for (let k = 0; k < NC; k++) for (let r = 0; r < 3; r++) {
        const a0 = k / NC, a1 = (k + 1) / NC, r0 = r / 3, r1 = (r + 1) / 3, X = (a) => u - sz * 0.94 + 2 * sz * 0.94 * a, Z = (q) => zy - 0.6 - (zy - 0.6 - zb2) * q;
        m.face([[X(a0), vm + 1 + bel(a0, r0), Z(r0)], [X(a1), vm + 1 + bel(a1, r0), Z(r0)], [X(a1), vm + 1 + bel(a1, r1), Z(r1)], [X(a0), vm + 1 + bel(a0, r1), Z(r1)]], { k: "cloth", c: k % 2 ? [168, 84, 62] : cream }, [u, vm - 30, (zy + zb2) / 2], { ...FIG });
        m.face([[X(a0), vm + 0.9 + bel(a0, r0), Z(r0)], [X(a1), vm + 0.9 + bel(a1, r0), Z(r0)], [X(a1), vm + 0.9 + bel(a1, r1), Z(r1)], [X(a0), vm + 0.9 + bel(a0, r1), Z(r1)]], { k: "cloth", c: mul(k % 2 ? [168, 84, 62] : cream, 0.8) }, [u, vm + 30, (zy + zb2) / 2], { ...FIG });
      }
      for (const sd of [-1, 1]) limb(m, [u + sd * sz * 0.94, vm + 1.9, zb2], [u + sd * S.hw(0.3), v - LL * 0.2, S.gz(0.3)], 0.2, rope);   // the sheets
    } else {   // furled: the canvas gathered up along the yard and lashed
      limb(m, [u - sz * 0.92, vm + 1.2, zy - 1.5], [u + sz * 0.92, vm + 1.2, zy - 1.5], 2.7, { k: "cloth", c: cream });
      for (let k = -3; k <= 3; k++) m.sbox(u + k * sz * 0.27 - 0.25, u + k * sz * 0.27 + 0.25, vm - 0.3, vm + 2.7, zy - 3, zy + 0.6, rope, rope);
    }
    // standing rigging: stays to the stem and the stern, shrouds to either side; a pennant at the masthead
    limb(m, [u, vm, zt - 2], [u, S.v0 + LL - 0.6, S.gz(1) + 0.4], 0.22, rope); limb(m, [u, vm, zt - 2], [u, c0 + 1, cz + 2.4], 0.22, rope);
    for (const sd of [-1, 1]) for (const dv of [-3.5, 3]) limb(m, [u, vm, zy + 3], [u + sd * (S.hw(0.5) - 0.3), vm + dv, S.gz(0.5)], 0.2, rope);
    m.box(u + 0.5, u + 7, vm - 0.15, vm + 0.15, zt - 4.4, zt - 0.8, { k: "flat", c: big ? [158, 40, 38] : [60, 92, 136] }, { top: null });
  }
  function dockModel(stage, variant) {
    const m = new Model(1300 + stage * 13 + variant), L = stage === 1 ? 80 : stage === 2 ? 130 : 160;
    const pier = (u, len, w) => {
      m.box(u - w / 2, u + w / 2, -4, len, 4, 6, TIMBER, { top: { k: "planks", c: [146, 116, 82] } });
      for (let v = 6; v < len; v += 14) for (const s of [-1, 1]) m.box(u + s * (w / 2 - 1) - 1, u + s * (w / 2 - 1) + 1, v - 1, v + 1, 0, 8, DTIMBER, { top: null });
    };
    if (stage === 1) {
      pier(0, L, 9);
      m.box(-24, -4, -30, -8, 0, 14, TIMBER, { top: null, dec: { v: [adoor(7, 0, 8, 10)] } }); m.gable(-24, -4, -30, -8, 14, 9, "u", { k: "shingle" }, 2, TIMBER);   // a boat shed
      { const S = hullShape(m, 12, 44, 22, 8.4, 3.6, [112, 82, 54]);   // a rowing boat alongside: thwarts across her, the oars shipped
        for (const t of [0.3, 0.55]) m.sbox(12 - S.hw(t) + 0.6, 12 + S.hw(t) - 0.6, S.v0 + 22 * t, S.v0 + 22 * t + 1.3, S.dz, S.dz + 0.9, { k: "planks", c: [150, 120, 84] });
        limb(m, [11, 36, S.dz + 1.2], [13.5, 51, S.dz + 1.5], 0.4, { k: "planks", c: [140, 112, 78] }); }
      for (const [a, b, r] of [[16, -14, 2.6], [21, -18, 2.3], [18.5, -9.5, 2.1]]) { m.prism(a, b, r, r * 1.1, 0, 5.2, 8, { k: "planks", c: [124, 90, 58] }); m.prism(a, b, r * 1.13, r * 1.13, 1.2, 1.6, 8, { k: "flat", c: [60, 52, 46] }); m.prism(a, b, r * 1.13, r * 1.13, 3.7, 4.1, 8, { k: "flat", c: [60, 52, 46] }); }   // barrels on the shore
    } else {
      // the quay along the shore, then the piers out into the water
      const Q = stage === 2 ? 50 : 84, qm = stage >= 3 ? { k: "stone", c: [150, 142, 128] } : TIMBER;
      m.box(-Q, Q, -10, 6, 0, 6, qm, { top: stage >= 3 ? { k: "stone", c: [168, 160, 144] } : { k: "planks", c: [146, 116, 82] } });
      const piers = stage === 2 ? [0] : [-46, 46];
      for (const pu of piers) pier(pu, L, 12);
      // warehouses behind the quay
      const sheds = stage === 2 ? [[-44, -6]] : [[-80, -42], [-30, 8], [40, 78]];
      for (const [a, b] of sheds) { m.box(a, b, -46, -16, 0, 22, { k: "plaster" }, { top: null, dec: { v: [adoor((b - a) / 2 - 5, 0, 10, 14), win(6, 12), win(b - a - 10, 12)] } }); m.gable(a, b, -46, -16, 22, 12, "u", { k: "tile" }, 2, { k: "plaster" }); }
      // a crane on the quay
      // a treadwheel crane on the quay: the wheelhouse under its own little roof, the jib reaching out over the water, a bale on the hook
      const cu = stage === 2 ? 22 : 0; m.box(cu - 4, cu + 4, -6, 2, 6, 21, { k: "planks", c: [104, 80, 56], plinth: 0 }, { top: null, dec: { v: [door(2.6, 6, 2.8, 6, [66, 50, 36])], u: [win(2.4, 12, 3, 3.4)] } });
      m.pyramid(cu - 4, cu + 4, -6, 2, 21, 7.5, { k: "shingle", c: [96, 78, 62] }, 1.2);
      limb(m, [cu, -1, 22], [cu, 19, 33.5], 2.2, DTIMBER, 1.5); limb(m, [cu, -2, 27], [cu, 8, 27.4], 0.8, DTIMBER);
      limb(m, [cu, 18.6, 33.2], [cu, 18.6, 13.5], 0.22, { k: "flat", c: [64, 54, 44] }); m.box(cu - 1.8, cu + 1.8, 16.8, 20.4, 10, 13.5, { k: "cloth", c: [186, 166, 122] }, {});
      for (const [a, b, r] of [[cu + 9, -5, 2.3], [cu + 13.5, -4, 2.1], [cu + 11, -1, 2]]) { m.prism(a, b, r, r * 1.1, 6, 10.8, 8, { k: "planks", c: [124, 90, 58] }); m.prism(a, b, r * 1.13, r * 1.13, 7.2, 7.6, 8, { k: "flat", c: [60, 52, 46] }); }
      m.box(cu - 15, cu - 9.5, -6.5, -2, 6, 10, { k: "planks", c: [146, 112, 74] }, {}); m.box(cu - 14, cu - 10.5, -6, -2.6, 10, 13, { k: "planks", c: [134, 102, 68] }, {});
      for (const pu of piers) ship(m, pu + (stage === 2 ? 26 : -30), L * 0.6, stage === 2 ? 76 : 92, stage >= 3);
      if (stage === 3) {   // the lighthouse at the end of the far pier
        roundTower(m, 46, L + 4, 8, 52, { k: "stone", c: [210, 204, 190] }, { k: "tile", c: [150, 70, 52] });
        ship(m, 78, L * 0.5, 76, false, true);
      }
      if (stage >= 4) {   // the great harbour: a stone mole beyond the far pier, and on its head a great lighthouse, banded red, its lantern lit at night
        const lu = 46, lv = L + 14, wst = { k: "stone", c: [214, 208, 194] }, mole = { k: "stone", c: [146, 138, 124] };
        m.box(lu - 9, lu + 9, L - 6, lv + 14, 0, 7, mole, { top: { k: "stone", c: [164, 156, 140] } });
        m.box(lu + 9, lu + 44, lv + 4, lv + 14, 0, 6, mole, { top: { k: "stone", c: [164, 156, 140] } });   // the mole's arm, sheltering the roads
        m.prism(lu, lv, 11, 10, 7, 14, 10, mole);
        m.prism(lu, lv, 8.6, 6.6, 14, 74, 12, wst);
        for (const z of [30, 52]) m.prism(lu, lv, 8.6 - (z - 14) / 30 + 0.12, 8.6 - (z + 8 - 14) / 30 + 0.12, z, z + 8, 12, { k: "flat", c: [172, 72, 58] });
        m.prism(lu, lv, 9.2, 9.2, 74, 75.6, 12, mole);   // the gallery
        for (let i = 0; i < 12; i++) { const a = i / 12 * Math.PI * 2 + 0.3; m.sbox(lu + Math.cos(a) * 8.9 - 0.25, lu + Math.cos(a) * 8.9 + 0.25, lv + Math.sin(a) * 8.9 - 0.25, lv + Math.sin(a) * 8.9 + 0.25, 75.6, 78.6, { k: "flat", c: [58, 52, 48] }, null); }
        m.prism(lu, lv, 4.8, 4.8, 75.6, 84, 8, { k: "flat", c: [240, 212, 128] }, { sm: null });   // the lantern
        m.cone(lu, lv, 6.2, 84, 7, 8, { k: "tile", c: [150, 70, 52] }); m.finial(lu, lv, 91, 2, 5);
        ship(m, 78, L * 0.5, 76, false, true); ship(m, -112, L * 0.78, 84, true, true);
      }
    }
    const U = stage >= 3 ? 180 : stage === 2 ? 110 : 70;
    m.anchor = [0, 0]; m.U = U; m.V = 40;
    return m;
  }

  // ---------------------------------------------------------------- a port city's harbour, piece by piece
  // (see portHarbour in village.js). Each piece is a sprite of its own, built as the docks are: the quay behind (-v),
  // the water ahead (+v), its anchor on the quay's edge. In winter ice closes round the piles and the hulls.
  let HSEAS = "summer";
  const HARBOUR = new Set(["hpier", "hjetty", "hrow", "hsmack", "hcog", "hcrane", "hlight", "hcargo", "hbollard"]);
  function iceSheet(m, u, v, ru, rv, seed) {   // a ragged sheet of ice lying on the water, snow blown over the middle of it
    if (HSEAS !== "winter") return;
    const N = 14, ring = (k, z) => Array.from({ length: N }, (_, i) => { const a = i / N * Math.PI * 2, r = k * (0.8 + 0.34 * hash(seed + i * 7, 5)); return [u + Math.cos(a) * ru * r, v + Math.sin(a) * rv * r, z]; });
    m.face(ring(1, 0.12), { k: "flat", c: [168, 192, 206] }, [u, v, -20], { nosnow: true, noshadow: true });
    m.face(ring(0.86, 0.2), { k: "flat", c: [214, 226, 234] }, [u, v, -20], { nosnow: true, noshadow: true });
    m.face(ring(0.5, 0.28), { k: "flat", c: [228, 236, 242] }, [u, v, -20], { nosnow: true, noshadow: true });
  }
  const hBarrel = (m, a, b, r, z = 0) => { m.prism(a, b, r, r * 1.1, z, z + 5.2, 8, { k: "planks", c: [124, 90, 58] }); m.prism(a, b, r * 1.13, r * 1.13, z + 1.2, z + 1.6, 8, { k: "flat", c: [60, 52, 46] }); m.prism(a, b, r * 1.13, r * 1.13, z + 3.7, z + 4.1, 8, { k: "flat", c: [60, 52, 46] }); };
  function hPier(m, u, len, w, z = 6, v0 = -5) {   // a timber pier out over the water on piles, mooring posts along it
    m.box(u - w / 2, u + w / 2, v0, len, z - 2, z, TIMBER, { top: { k: "planks", c: [146, 116, 82] } });
    for (let v = 6; v < len; v += 14) for (const s of [-1, 1]) m.box(u + s * (w / 2 - 1) - 1, u + s * (w / 2 - 1) + 1, v - 1, v + 1, 0, z + 2, DTIMBER, { top: null });
    for (const s of [-1, 1]) m.box(u + s * (w / 2 - 1) - 1, u + s * (w / 2 - 1) + 1, len - 2, len, 0, z + 2, DTIMBER, { top: null });
  }
  function harbourPiece(kind, seed) {
    const m = new Model(1400 + kind.length * 31 + seed * 7 + (HSEAS === "winter" ? 1 : 0)), rope = { k: "flat", c: [64, 54, 44] };
    if (kind === "hpier") {              // a timber dock: seed 0 short, 1 middling, 2 long and broad
      const len = [62, 88, 118][seed % 3], w = [9, 11, 13][seed % 3];
      iceSheet(m, 0, len * 0.5, w * 0.5 + 9, len * 0.5 + 8, seed);
      hPier(m, 0, len, w);
      if (seed % 3) { hBarrel(m, -w / 2 + 3, len - 9, 2.1, 6); hBarrel(m, w / 2 - 3.4, len - 14, 2, 6); m.box(-w / 2 + 1.5, -w / 2 + 6.5, len - 24, len - 19, 6, 9.6, { k: "planks", c: [146, 112, 74] }, {}); }
      else { m.box(w / 2 - 5, w / 2 - 1, len - 12, len - 8, 6, 8.8, { k: "planks", c: [146, 112, 74] }, {}); limb(m, [-w / 2 + 1, len - 6, 6.4], [-w / 2 + 3.5, len - 20, 6.4], 1.3, { k: "cloth", c: [150, 132, 100] }); }
    } else if (kind === "hjetty") {      // the fishermen's jetty: low and narrow, nets hung to dry at its foot, pots and floats, a skiff tied up
      const len = 50;
      iceSheet(m, 3, len * 0.5, 15, len * 0.5 + 7, seed + 3);
      hPier(m, 0, len, 6.5, 4.2);
      for (const u of [-13, -7]) for (const v of [-16, -4]) m.sbox(u - 0.4, u + 0.4, v - 0.4, v + 0.4, 0, 9, DTIMBER, null);   // the drying rack, on the shore beside it
      for (const u of [-13, -7]) limb(m, [u, -16, 8.6], [u, -4, 8.6], 0.6, DTIMBER);
      for (const [a, b] of [[-13, -7]]) { m.face([[a, -15.5, 8.5], [b, -15.5, 8.5], [b, -10, 3.4], [a, -10, 3.4]], { k: "cloth", c: [112, 104, 84] }, [0, -60, 6], { ...FIG }); m.face([[a, -4.5, 8.5], [b, -4.5, 8.5], [b, -10, 3.4], [a, -10, 3.4]], { k: "cloth", c: [128, 118, 94] }, [0, 60, 6], { ...FIG }); }
      for (const [a, b] of [[1.6, 30], [-1.4, 36], [1.2, 41]]) { m.prism(a, b, 1.5, 1.2, 4.2, 6.4, 7, { k: "flat", c: [134, 108, 72] }); m.prism(a, b, 1.25, 1.25, 6.4, 6.6, 7, { k: "flat", c: [84, 66, 46] }); }   // wicker pots
      m.prism(-1.6, 12, 1.1, 1.1, 4.2, 5.6, 7, { k: "flat", c: [176, 70, 52] });   // a float
      const S = hullShape(m, 9, 30, 20, 7.6, 3.2, [112, 82, 54]);
      for (const t of [0.3, 0.58]) m.sbox(9 - S.hw(t) + 0.6, 9 + S.hw(t) - 0.6, S.v0 + 20 * t, S.v0 + 20 * t + 1.2, S.dz, S.dz + 0.8, { k: "planks", c: [150, 120, 84] });
      limb(m, [4, 24, 5.6], [9 - S.hw(0.2), 24, S.gz(0.2)], 0.2, rope);
    } else if (kind === "hrow") {        // a rowing boat lying to a post: thwarts across her, the oars shipped
      iceSheet(m, 0, 0, 8.5, 15, seed + 5);
      const S = hullShape(m, 0, 0, 22, 8.4, 3.6, seed % 2 ? [100, 86, 66] : [112, 82, 54]);
      for (const t of [0.3, 0.55]) m.sbox(-S.hw(t) + 0.6, S.hw(t) - 0.6, S.v0 + 22 * t, S.v0 + 22 * t + 1.3, S.dz, S.dz + 0.9, { k: "planks", c: [150, 120, 84] });
      limb(m, [-1, -8, S.dz + 1.2], [1.5, 7, S.dz + 1.5], 0.4, { k: "planks", c: [140, 112, 78] });
    } else if (kind === "hsmack") {      // a fishing smack: a stout little boat, one mast, the sail rolled along its yard, the catch in baskets, a net heaped aft
      const L = 38, S = hullShape(m, 0, 0, L, 12.5, 5.6, seed % 2 ? [84, 70, 58] : [100, 74, 50]), dz = S.dz;
      iceSheet(m, 0, 0, 12, L * 0.5 + 6, seed + 9);
      m.box(-3.2, 3.2, S.v0 + 2, S.v0 + 8.5, dz, dz + 3.4, { k: "planks", c: [112, 86, 60] }, { top: { k: "planks", c: [150, 122, 88] } });
      for (const [a, b] of [[-2, 6], [2.2, 9]]) { m.prism(a, b, 1.6, 1.9, dz, dz + 2.2, 7, { k: "flat", c: [150, 124, 84] }); m.prism(a, b, 1.5, 1.5, dz + 2.2, dz + 2.5, 7, { k: "flat", c: [176, 184, 190] }); }
      blob(m, [0.5, -6, dz + 1.2], 3.2, 3.4, 1.5, { k: "cloth", c: [116, 106, 84] }, 6, 3);
      const zt = 5.6 + 30, zy = 5.6 + 24;
      m.prism(0, 1, 0.8, 0.5, dz, zt, 6, DTIMBER); limb(m, [-10, 2, zy], [10, 2, zy], 0.7, DTIMBER);
      limb(m, [-9.2, 2.2, zy - 1.3], [9.2, 2.2, zy - 1.3], 2.2, { k: "cloth", c: seed % 2 ? [176, 104, 72] : [214, 202, 176] });
      limb(m, [0, 1, zt - 1], [0, S.v0 + L - 0.6, S.gz(1) + 0.3], 0.2, rope); limb(m, [0, 1, zt - 1], [0, S.v0 + 1, S.gz(0) + 0.3], 0.2, rope);
      m.box(0.4, 5, 0.85, 1.15, zt - 3.4, zt - 0.8, { k: "flat", c: seed % 2 ? [60, 92, 136] : [158, 40, 38] }, { top: null });
    } else if (kind === "hcog") {        // a merchant cog at her berth: seed 0 a small one, her sail furled; 1 a great one, furled; 2 a great one with her sail loosed to dry; 3 a small one, sail set
      const big = seed % 4 === 1 || seed % 4 === 2, L = big ? 90 : 74;
      iceSheet(m, 0, 0, (big ? 22 : 17) * 0.5 + 7, L * 0.5 + 8, seed + 11);
      ship(m, 0, 0, L, big, seed % 4 >= 2);
    } else if (kind === "hcrane") {      // a treadwheel crane on the quay's edge: the wheelhouse under its own little roof, the jib out over the water, a bale on the hook
      m.box(-5, 5, -9, 1, 0, 17, { k: "planks", c: [104, 80, 56], plinth: 2, pc: C.dstone }, { top: null, dec: { v: [door(3.6, 0, 2.8, 6.4, [66, 50, 36])], u: [win(3.4, 8, 3, 3.4)] } });
      m.pyramid(-5, 5, -9, 1, 17, 8.5, { k: seed % 2 ? "slate" : "shingle", c: seed % 2 ? [96, 96, 104] : [96, 78, 62] }, 1.4);
      limb(m, [0, -3, 18], [0, 20, 31], 2.3, DTIMBER, 1.5); limb(m, [0, -5, 23.5], [0, 8, 24], 0.8, DTIMBER);
      limb(m, [0, 19.6, 30.7], [0, 19.6, 10.5], 0.22, rope); m.box(-1.9, 1.9, 17.7, 21.5, 7, 10.5, { k: "cloth", c: [186, 166, 122] }, {});
      hBarrel(m, 9.5, -5.5, 2.3); hBarrel(m, 13.8, -4, 2.1); hBarrel(m, 11.4, -0.8, 2);
      m.box(-15, -9.5, -7, -2.5, 0, 4, { k: "planks", c: [146, 112, 74] }, {}); m.box(-14, -10.5, -6.4, -3, 4, 7, { k: "planks", c: [134, 102, 68] }, {});
    } else if (kind === "hcargo") {      // goods landed on the quay: barrels, bales and crates waiting for the carters
      const n = 3 + seed % 3;
      for (let i = 0; i < n; i++) { const a = -8 + (i % 3) * 6 + hash(seed, i) * 2, b = -8 + Math.floor(i / 3) * 6 + hash(seed, i + 9) * 2; if ((i + seed) % 3 === 0) m.box(a - 2.4, a + 2.4, b - 2.4, b + 2.4, 0, 4, { k: "planks", c: mul([146, 112, 74], 0.9 + 0.2 * hash(seed, i + 3)) }, {}); else if ((i + seed) % 3 === 1) hBarrel(m, a, b, 2.2); else m.box(a - 2.2, a + 2.2, b - 1.7, b + 1.7, 0, 3.2, { k: "cloth", c: mul([186, 166, 122], 0.9 + 0.16 * hash(seed, i + 5)) }, {}); }
    } else if (kind === "hbollard") {    // a stone mooring bollard on the quay's edge, a hawser round it
      m.prism(0, 0, 1.7, 1.4, 0, 3.4, 8, { k: "stone", c: [120, 114, 104] }); m.prism(0, 0, 1.9, 1.9, 3.4, 4.3, 8, { k: "stone", c: [136, 128, 116] }); m.prism(0, 0, 1.85, 1.85, 1.4, 2, 8, rope);
    } else if (kind === "hlight") {      // the great lighthouse on the mole's head: banded red, a gallery round the lantern, lit at night
      const wst = { k: "stone", c: [214, 208, 194] }, mole = { k: "stone", c: [146, 138, 124] };
      m.prism(0, 0, 14, 13, 0, 5, 10, mole); m.prism(0, 0, 11, 10, 5, 13, 10, mole, { decSide: 2, dec: [{ k: "door", s: 2.2, t: 0, w: 3.4, h: 6.6, arch: true }] });
      m.prism(0, 0, 8.6, 6.6, 13, 73, 12, wst, { decSide: 2, dec: [{ k: "slit", s: 1.6, t: 12, w: 1.4, h: 4.6 }, { k: "slit", s: 1.5, t: 40, w: 1.3, h: 4.4 }] });
      for (const z of [29, 51]) m.prism(0, 0, 8.6 - (z - 13) / 30 + 0.12, 8.6 - (z + 8 - 13) / 30 + 0.12, z, z + 8, 12, { k: "flat", c: [172, 72, 58] });
      m.prism(0, 0, 9.2, 9.2, 73, 74.6, 12, mole);
      for (let i = 0; i < 12; i++) { const a = i / 12 * Math.PI * 2 + 0.3; m.sbox(Math.cos(a) * 8.9 - 0.25, Math.cos(a) * 8.9 + 0.25, Math.sin(a) * 8.9 - 0.25, Math.sin(a) * 8.9 + 0.25, 74.6, 77.6, { k: "flat", c: [58, 52, 48] }, null); }
      m.prism(0, 0, 4.8, 4.8, 74.6, 83, 8, { k: "flat", c: [240, 212, 128] }, { sm: null });
      m.cone(0, 0, 6.2, 83, 7, 8, { k: "tile", c: [150, 70, 52] }); m.finial(0, 0, 90, 2, 5);
    }
    m.anchor = [0, 0];
    return m;
  }
  // the harbour's own buildings, on the quays: warehouses (three sorts) and the customs house
  function harbourHouse(id, variant) {
    const m = new Model(1500 + id.length * 17 + variant); let U, V;
    if (id === "warehouse") {            // a merchant's warehouse: stone below, a loft above with its hoist beam and loading door in the gable toward the water
      U = 40; V = 28; const k = variant % 3, H = k === 1 ? 24 : 21, rise = k === 1 ? 15 : 13;
      const wall = k === 0 ? { k: "plaster", c: [206, 196, 172], plinth: 4, pc: C.dstone } : k === 1 ? { k: "stone", c: [150, 142, 126] } : { k: "timber", c: C.ochre, tc: C.dtimber, floors: [11], post: 7, brace: true, plinth: 4, pc: C.dstone };
      const roof = k === 1 ? { k: "slate", c: [96, 96, 104] } : { k: "tile", c: k ? [150, 78, 56] : [162, 84, 60] };
      m.box(-U / 2, U / 2, -V / 2, V / 2, 0, H, wall, { top: null, dec: { v: [adoor(U / 2 - 5, 0, 10, 13), win(5, 13, 4, 5), win(U - 9, 13, 4, 5)], u: [adoor(V / 2 - 4, 0, 8, 11), win(V / 2 - 2, H - 6.5, 4, 5)] } });
      m.gable(-U / 2, U / 2, -V / 2, V / 2, H, rise, "u", roof, 2, wall, [{ k: "door", s: V / 2 - 2.4, t: H + 1.5, w: 4.8, h: 7, c: [84, 62, 44] }]);
      limb(m, [U / 2, 0, H + rise - 2.2], [U / 2 + 6.5, 0, H + rise - 2.2], 1.1, DTIMBER);   // the hoist beam, a bale hanging from it
      limb(m, [U / 2 + 5.6, 0, H + rise - 2.6], [U / 2 + 5.6, 0, 9.5], 0.2, { k: "flat", c: [64, 54, 44] }); m.box(U / 2 + 3.9, U / 2 + 7.3, -1.7, 1.7, 6, 9.5, { k: "cloth", c: [186, 166, 122] }, {});
    } else {                             // the customs house: dressed stone, an arcade toward the quay where goods are weighed, a hipped slate roof, the king's flag
      U = 46; V = 32; const H = 27, st = { k: "stone", c: [168, 160, 142], plinth: 3, pc: C.dstone };
      m.box(-U / 2, U / 2, -V / 2, V / 2, 0, H, st, { top: null, dec: { v: [adoor(4, 0, 8, 12), adoor(14.5, 0, 8, 12), adoor(25, 0, 8, 12), adoor(35.5, 0, 8, 12), awin(6, 16, 4.4, 7), awin(16, 16, 4.4, 7), awin(26, 16, 4.4, 7), awin(36, 16, 4.4, 7)], u: [adoor(V / 2 - 4, 0, 8, 12), awin(5, 16, 4.4, 7), awin(V - 9.5, 16, 4.4, 7)] } });
      m.box(-U / 2 - 0.8, U / 2 + 0.8, -V / 2 - 0.8, V / 2 + 0.8, H - 1.6, H, { k: "stone", c: C.dstone }, { top: null, zb: -9, eave: false });
      m.hip(-U / 2, U / 2, -V / 2, V / 2, H, 13, { k: "slate", c: [92, 92, 100] }, 2);
      m.box(-4, 4, -4, 4, H + 9, H + 19, st, { top: null, dec: { v: [awin(2, H + 11, 4, 5.5)], u: [awin(2, H + 11, 4, 5.5)] } }); m.pyramid(-4, 4, -4, 4, H + 19, 9, { k: "slate", c: [92, 92, 100] }, 1.2);
      m.sbox(-0.35, 0.35, -0.35, 0.35, H + 27, H + 39, { k: "flat", c: [78, 60, 44] }); m.box(0.35, 8, -0.3, 0.3, H + 33.4, H + 38.4, { k: "cloth", c: [158, 40, 38] }, { top: null });
    }
    m.anchor = [0, (U + V) / 4]; m.U = U; m.V = V;
    return m;
  }

  // a craggy outcrop: a low-poly mound of rock, a dome roughened by noise, steeper on its +v face where it is dug into
  function crag(m, cu, cv, R, H, seed, mat, dmat) {
    const N = 12, h = (i, j) => {
      const u = (i / N) * 2 - 1, v = (j / N) * 2 - 1, r = Math.hypot(u, v * 1.1);
      if (r >= 1) return 0;
      const lump = 0.55 + 0.45 * Math.cos((u + 0.4) * 2.3) * Math.cos((v + 0.2) * 1.9);   // a higher shoulder to one side
      return H * Math.pow(1 - r * r, 0.8) * lump * (0.62 + 0.66 * hash(seed + Math.round(i * 0.75) * 17, Math.round(j * 0.75) * 31)) * (v > 0.2 ? 0.75 : 1);
    };
    const P = (i, j) => { let u = (i / N) * 2 - 1, v = (j / N) * 2 - 1; const r = Math.hypot(u, v * 1.1); if (r > 1) { u /= r; v /= r; } return [cu + u * R, cv + v * R, h(i, j)]; };   // (the grid's corners drawn in to the foot of the mound, so its edge is round)
    const core = [cu, cv, -R * 1.2];
    for (let i = 0; i < N; i++) for (let j = 0; j < N; j++) {
      const a = P(i, j), b = P(i + 1, j), c = P(i + 1, j + 1), d = P(i, j + 1);
      for (const t of (i + j) % 2 ? [[a, b, c], [a, c, d]] : [[a, b, d], [b, c, d]]) {
        if (t.every((p) => p[2] <= 0.4)) continue;
        const k = 0.92 + 0.16 * hash(seed + i * 5 + j, 7 + i), base = hash(seed + j * 3, i * 11) < 0.3 ? dmat.c : mat.c;
        m.face(t, { k: "rock", c: base.map((x) => Math.round(x * k)) }, [cu, cv, -R * 2], { sm: { a: core, b: core }, eave: false, zb: -9 });
      }
    }
  }
  // a tipped heap (spoil, ore, charcoal): a lumpy cone, lit as a rounded thing
  function heap(m, cu, cv, ru, rv, H, c, seed = 3, prof = [[1, 0], [0.5, 0.62]], mo = { heap: 1 }) {   // prof: the rings below the top, as [share of the radius, share of the height]
    const n = 10, ring = (k, z, q) => Array.from({ length: n }, (_, i) => { const a = i / n * Math.PI * 2 + 0.3, w = k * (0.84 + 0.3 * hash(seed + i, 5 + q)); return [cu + Math.cos(a) * ru * w, cv + Math.sin(a) * rv * w, z]; });
    const R = prof.map(([k, z], q) => ring(k, z * H, q)), top = [cu + ru * 0.08, cv - rv * 0.05, H], mat = { k: "rock", c, ...mo }, core = [cu, cv, H * 0.15], o = { sm: { a: core, b: core }, eave: false, zb: -9 }, in0 = [cu, cv, 0];
    for (let i = 0; i < n; i++) { const j = (i + 1) % n; for (let q = 0; q + 1 < R.length; q++) m.face([R[q][i], R[q][j], R[q + 1][j], R[q + 1][i]], mat, in0, o); m.face([R[R.length - 1][i], R[R.length - 1][j], top], mat, in0, o); }
  }
  // ---------------------------------------------------------------- mines (stage 1 adit · 2 pithead · 3 works with a smelter)
  // dug into an outcrop of the hills; the way in faces +v
  function mineModel(stage, variant) {
    const m = new Model(1500 + stage * 11 + variant), rock = { c: [128, 120, 104] }, drock = { c: [104, 98, 88] };
    const R = stage === 1 ? 34 : stage === 2 ? 44 : 52;
    crag(m, -R * 0.3, -R * 0.45, R * 1.15, R * 0.8, 1500 + variant, rock, drock);
    // the adit: a timbered mouth in the rock, rails running out of it, a cart
    const au = -R * 0.25, av = R * 0.32;
    m.box(au - 9, au + 9, av, av + 2, 0, 15, { k: "flat", c: [30, 26, 24] }, { top: null });
    for (const s of [-1, 1]) m.box(au + s * 8 - 1.5, au + s * 8 + 1.5, av + 1, av + 4, 0, 16, DTIMBER);
    m.box(au - 10, au + 10, av + 1, av + 4, 14, 17.5, DTIMBER);
    for (const s of [-1, 1]) m.box(au + s * 3 - 0.6, au + s * 3 + 0.6, av + 2, av + 40, 0, 0.8, { k: "flat", c: [70, 62, 56] }, { top: null });
    m.box(au - 4, au + 4, av + 18, av + 28, 1, 7, { k: "planks", c: [84, 64, 48] });
    heap(m, au, av + 23, 3.8, 4.8, 10, [84, 78, 74], 5); for (const dv of [20.5, 25.5]) m.sbox(au + 4, au + 4.6, av + dv - 1.3, av + dv + 1.3, 0, 2.6, { k: "flat", c: [52, 44, 38] }, null);   // ore heaped in the cart, on its wheels
    // the spoil heap
    heap(m, R * 0.5 + 13, R * 0.1 + 12, 14, 13, 11, [126, 112, 94], 1); heap(m, R * 0.5 + 21, R * 0.1 + 19, 6, 6, 5, [112, 100, 86], 2);
    if (stage >= 2) {   // a winding house and the headframe over the shaft
      const hu = R * 0.9, hv = -R * 0.3;
      m.box(hu - 10, hu + 10, hv - 8, hv + 12, 0, 16, TIMBER, { top: null, dec: { v: [adoor(7, 0, 7, 10)], u: [win(8, 8)] } }); m.gable(hu - 10, hu + 10, hv - 8, hv + 12, 16, 8, "u", { k: "shingle" }, 2, TIMBER);
      const fu = R * 0.6, fv = R * 0.6;
      // the headframe: four raking legs braced with saltires, a boarded cap, and the winding wheel upright over the shaft with its rope down
      const HB = { k: "flat", c: [96, 74, 52] }, HD = { k: "flat", c: [72, 56, 42] }, lg = (a, b, z) => [fu + a * (7 - 2.6 * z / 32), fv + b * (7 - 2.6 * z / 32), z];
      for (const [a, b] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) limb(m, lg(a, b, 0), lg(a, b, 32), 2.3, HB, 2);
      for (const [p, q] of [[[1, -1], [1, 1]], [[-1, 1], [1, 1]]]) { limb(m, lg(...p, 16), lg(...q, 16), 1.1, HD); limb(m, lg(...p, 2), lg(...q, 15), 0.9, HD); limb(m, lg(...q, 17), lg(...p, 30), 0.9, HD); }
      m.box(fu - 5.4, fu + 5.4, fv - 5.4, fv + 5.4, 31.5, 33.5, DTIMBER, { eave: false });
      for (const a of [-1.6, 1.6]) limb(m, [fu + a, fv - 2, 33.5], [fu + a, fv, 41], 1, HD);
      { const pts = []; for (let k = 0; k < 14; k++) { const an = k / 14 * Math.PI * 2; pts.push([fu, fv + Math.cos(an) * 5.2, 40.5 + Math.sin(an) * 5.2]); } m.face(pts, { k: "flat", c: [70, 58, 48] }, [fu - 3, fv, 40.5], FIG); m.face(pts.map((q) => [fu + 0.01, fv + (q[1] - fv) * 0.72, 40.5 + (q[2] - 40.5) * 0.72]), { k: "flat", c: [108, 86, 60] }, [fu - 3, fv, 40.5], FIG); }
      limb(m, [fu, fv + 5, 40], [fu, fv + 5, 1], 0.35, { k: "flat", c: [60, 52, 44] });
    }
    if (stage >= 3) {   // the smelter: a stone furnace with its chimney, a stack of charcoal
      const su = -R * 1.15, sv = R * 0.55;
      m.box(su - 12, su + 12, sv - 10, sv + 10, 0, 20, { k: "stone", c: [140, 120, 100] }, { top: { k: "flat", c: [70, 60, 54] }, dec: { v: [adoor(9, 0, 7, 8)] } });
      m.chimney(su + 4, sv - 2, 46, 26, 7);
      heap(m, su + 23, sv - 1, 8, 8, 8, [54, 50, 48], 4);
    }
    m.anchor = [0, R * 0.5]; m.U = 2 * R; m.V = 2 * R;
    return m;
  }

  // ---------------------------------------------------------------- a great city's later buildings (see CIVICS in village.js)
  // each stands on a plot among the rowhouses: a guild hall, a market hall, a college, a playhouse, a mint
  function civic(id, variant) {
    const m = new Model(2100 + id.length * 37 + variant); let U, V;
    const flag = (u, v, z0, h, c) => { m.sbox(u - 0.35, u + 0.35, v - 0.35, v + 0.35, z0, z0 + h, { k: "flat", c: [78, 60, 44] }); m.box(u + 0.35, u + 7.5, v - 0.3, v + 0.3, z0 + h - 5.4, z0 + h - 0.6, { k: "cloth", c }, { top: null }); };
    if (id === "guildhall") {   // the guild hall: a long timber-framed hall jettied over its ground floor, crow-stepped stone gables, a fleche on the ridge
      U = 50; V = 28; const fl = 13, H = 29, rise = 17;
      const st = { k: "stone", c: [160, 150, 132] }, walls = { k: "timber", c: C.ochre, tc: C.dtimber, floors: [fl], post: 8, brace: true, plinth: 3, pc: C.dstone };
      jettied(m, -U / 2, U / 2, -V / 2, V / 2, H, fl, walls, {
        v: [adoor(21, 0, 8, 11), awin(5, 3, 4.4, 7), awin(12.5, 3, 4.4, 7), awin(33, 3, 4.4, 7), awin(40.5, 3, 4.4, 7), win(4, fl + 5, 4.4, 7), win(12, fl + 5, 4.4, 7), win(20, fl + 5, 4.4, 7), win(28, fl + 5, 4.4, 7), win(36, fl + 5, 4.4, 7), win(44, fl + 5, 4.4, 7)],
        u: [awin(6, 3, 4.4, 7), awin(17, 3, 4.4, 7), win(5, fl + 5, 4.4, 7), win(12, fl + 5, 4.4, 7), win(19, fl + 5, 4.4, 7)] }, true, true, 1.8);
      m.gable(-U / 2, U / 2, -V / 2, V / 2, H, rise, "u", { k: "tile", c: [156, 80, 58] }, 2.4, st, [{ k: "win", s: V / 2 - 2.2, t: H + 3, w: 4.4, h: 6, arch: true }]);
      for (const eu of [U / 2, -U / 2]) for (let i = 0; i < 5; i++) for (const sd of [-1, 1]) {   // the crow-steps up each gable
        const v = sd * (V / 2 + 1.6 - i * 3.5), z = H - 2 + i * rise / 4.6;
        m.box(eu - 1.3, eu + 1.3, v - 1.9, v + 1.9, z, z + 4.4, st, { zb: H });
      }
      m.box(-U / 2 - 0.4, -U / 2 + 2.2, -1.8, 1.8, H + rise - 1, H + rise + 4, st, { zb: H }); m.box(U / 2 - 2.2, U / 2 + 0.4, -1.8, 1.8, H + rise - 1, H + rise + 4, st, { zb: H });
      m.box(-3, 3, -3, 3, H + rise - 3, H + rise + 7, { k: "planks", c: [110, 86, 60] }, { top: null, zb: H + rise - 3, dec: { v: [{ k: "win", s: 1.6, t: H + rise + 1.5, w: 2.8, h: 4, arch: true }], u: [{ k: "win", s: 1.6, t: H + rise + 1.5, w: 2.8, h: 4, arch: true }] } });   // the fleche, with the guild's bell
      m.pyramid(-3, 3, -3, 3, H + rise + 7, 15, { k: "slate" }, 1); m.finial(0, 0, H + rise + 22, 2, 6);
      m.chimney(-U / 2 + 9, -6, H + rise + 2); m.chimney(U / 2 - 11, 6, H + rise - 2);
      for (const [i, c] of [[168, 52, 46], [52, 84, 138], [196, 158, 60]].entries()) m.box(-U / 2 + 9 + i * 14, -U / 2 + 13 + i * 14, V / 2, V / 2 + 0.5, fl + 0.6, fl + 4.2, { k: "cloth", c }, { top: null });   // the guilds' arms hung along the front
      doorHood(m, -U / 2 + 25, V / 2 - 1.8, 9, 12.4, { k: "slate" });
    } else if (id === "markethall") {   // the market hall: an open arcade of stone piers for the stalls, the corn hall above, a hipped roof and a clock turret
      U = 56; V = 30; const fl = 12, H = 25, st = { k: "stone", c: [170, 160, 140] }, up = { k: "plaster", c: [226, 214, 186], fresh: true }, dark = { k: "flat", c: [46, 40, 36] };
      m.box(-U / 2 + 3, U / 2 - 3, -V / 2 + 3, V / 2 - 3, 0, fl, dark, { top: null });   // the shade under the hall
      for (let u = -U / 2; u <= U / 2 - 2.6 + 0.01; u += (U - 2.6) / 6) for (const v of [-V / 2, V / 2 - 2.6]) m.box(u, u + 2.6, v, v + 2.6, 0, fl - 1.6, st, { top: null });   // the piers
      for (let v = -V / 2 + (V - 2.6) / 3; v < V / 2 - 3; v += (V - 2.6) / 3) for (const u of [-U / 2, U / 2 - 2.6]) m.box(u, u + 2.6, v, v + 2.6, 0, fl - 1.6, st, { top: null });
      m.box(-U / 2 - 0.4, U / 2 + 0.4, -V / 2 - 0.4, V / 2 + 0.4, fl - 1.6, fl, st, { top: null, zb: 0 });   // the beam they carry
      m.box(-U / 2, U / 2, -V / 2, V / 2, fl, H, up, { top: null, zb: 0, dec: { v: Array.from({ length: 6 }, (_, i) => awin(4.5 + i * 8.9, fl + 3.5, 4, 7.5)), u: Array.from({ length: 3 }, (_, i) => awin(4.5 + i * 8.6, fl + 3.5, 4, 7.5)) } });
      m.hip(-U / 2, U / 2, -V / 2, V / 2, H, 13, { k: "slate" }, 2.2);
      m.box(-4, 4, -4, 4, H + 9, H + 21, { k: "planks", c: [206, 198, 178] }, { top: null, zb: H + 9, dec: { v: [{ k: "clock", s: 1.5, t: H + 13.5, w: 5, h: 5 }], u: [{ k: "clock", s: 1.5, t: H + 13.5, w: 5, h: 5 }] } });   // the clock turret
      m.pyramid(-4, 4, -4, 4, H + 21, 9, { k: "slate" }, 1.2); m.finial(0, 0, H + 30, 2, 6);
      const GOODS = [[188, 78, 58], [210, 178, 92], [116, 146, 74], [150, 112, 162], [222, 206, 170]];
      for (let i = 0; i < 6; i++) { const u = -U / 2 + 4.6 + i * (U - 2.6) / 6; m.box(u, u + 4.6, V / 2 - 7.5, V / 2 - 3.5, 0, 2.6, { k: "planks", c: [118, 90, 62] }, { top: { k: "heap", c: GOODS[(i + variant) % 5] } }); }   // the stalls' boards under the arches
      for (const [u, v] of [[U / 2 + 4, -4], [U / 2 + 4.5, 2], [U / 2 + 8, -1]]) { m.prism(u, v, 2.3, 2.5, 0, 5, 8, { k: "planks", c: [124, 90, 58] }); m.prism(u, v, 2.62, 2.62, 1.2, 1.6, 8, { k: "flat", c: [60, 52, 46] }); }
    } else if (id === "college") {   // the college: four ranges of honey stone round a court, the hall at the back with its lantern, a gate tower to the street
      U = 60; V = 52; const hs = { k: "stone", c: [186, 170, 136] }, sl = { k: "slate" };
      range(m, -30, 30, -26, -10, 25, hs, sl, "u");
      range(m, -30, -15, -10, 26, 19, hs, sl, "v");
      range(m, 15, 30, -10, 26, 19, hs, sl, "v");
      m.box(-15, 15, -10, 13, 0, 0.5, { k: "flat", c: [112, 132, 82] }, { top: { k: "soil", c: [112, 132, 82] } });   // the court's lawn
      m.box(-1.2, 1.2, -1, 4, 0.5, 0.9, { k: "flat", c: [170, 160, 140] }, {});
      range(m, -15, 15, 13, 26, 15, hs, sl, "u");
      m.box(-6.5, 6.5, 12, 27, 0, 33, hs, { top: { k: "stone", c: mul(hs.c, 0.66) }, dec: { v: [adoor(3, 0, 7, 11), awin(4.3, 17, 4.4, 9)], u: [awin(5.3, 19, 4.4, 8)] } });   // the gate tower
      crenel(m, sq(-6.5, 6.5, 12, 27), 33, hs, 4.4, 2.6, 3.6);
      for (const [cu, cv] of [[6.5, 27], [-6.5, 27], [6.5, 12]]) { m.prism(cu, cv, 2.6, 2.6, 20, 38, 8, hs); m.cone(cu, cv, 3.3, 38, 6, 8, sl); }
      m.box(-0.5, 0.5, 26.9, 27.4, 13, 16, { k: "flat", c: [176, 60, 50] }, {});   // the founder's arms over the gate
      m.prism(-8, -18, 3.4, 3.4, 33, 41, 8, { k: "planks", c: [214, 206, 186] }); m.cone(-8, -18, 4.4, 41, 9, 8, { k: "flat", c: [112, 132, 122] }); m.finial(-8, -18, 50, 2, 5);   // the hall's lantern, leaded green
      m.chimney(20, -18, 40); m.chimney(-22.5, 6, 31); m.chimney(22.5, 12, 31);
    } else if (id === "playhouse") {   // the playhouse: a many-sided timber gallery round an open yard, thatched, the stage house and its flag rising above
      U = 44; V = 44; const R0 = 20, N = 14, H = 23;
      const walls = { k: "plaster", c: [232, 224, 204], plinth: 2, pc: C.dstone, fresh: true }, TB = { k: "flat", c: [78, 58, 42] };
      m.prism(0, 0, R0, R0, 0, H, N, walls, { decs: Array.from({ length: N }, () => [win(3, 4.5, 3, 4), win(3, 15, 3, 4)]) });
      for (let i = 0; i < N; i++) { const an = i / N * Math.PI * 2 + 0.3, pu = Math.cos(an) * (R0 + 0.1), pv = Math.sin(an) * (R0 + 0.1); m.sbox(pu - 0.6, pu + 0.6, pv - 0.6, pv + 0.6, 2, H - 1, TB, null); }   // the frame: a post at every corner, a rail at each gallery floor
      for (const z of [11.6, 20.4]) m.prism(0, 0, R0 + 0.25, R0 + 0.25, z, z + 1, N, TB, { sm: null });
      m.prism(0, 0, R0 + 2, 11.5, H - 1.2, H + 8.5, N, { k: "thatch", c: [176, 150, 100] });
      m.face(Array.from({ length: N }, (_, i) => { const a = i / N * Math.PI * 2 + 0.3; return [Math.cos(a) * 11.6, Math.sin(a) * 11.6, H + 8.3]; }), { k: "flat", c: [58, 48, 40] }, [0, 0, 0], { nosnow: true, eave: false });   // the yard, open to the sky
      m.box(-7, 7, -15, -5, H + 2, H + 15, { ...walls, plinth: 0 }, { top: null, zb: H + 2, dec: { v: [win(5.4, H + 8, 3.2, 4)] } });   // the stage house
      m.gable(-7, 7, -15, -5, H + 15, 7, "u", { k: "thatch", c: [176, 150, 100] }, 2, { k: "plaster", c: C.white });
      flag(0, -10, H + 22, 13, [188, 50, 44]);
      m.box(-5.5, 5.5, R0 - 1, R0 + 5, 0, 12, walls, { top: null, dec: { v: [adoor(2, 0, 7, 10)] } });   // the door, under its own little roof
      m.gable(-5.5, 5.5, R0 - 1, R0 + 5, 12, 6, "v", { k: "thatch", c: [176, 150, 100] }, 1.6, { k: "plaster", c: C.white });
      m.box(R0 + 1, R0 + 1.6, 6, 12, 3, 9, { k: "cloth", c: [226, 212, 176] }, { top: null });   // a playbill
    } else if (id === "mint") {   // the mint: a strong house of dark stone, barred and battlemented, its melting-house chimneys behind
      U = 42; V = 32; const H = 25, st = { k: "stone", c: [134, 128, 120], plinth: 5, pc: [108, 102, 96] };
      const slit = (s, t) => ({ k: "slit", s, t, w: 1.4, h: 4.6 });
      m.box(-U / 2, U / 2, -V / 2, V / 2, 0, H, st, { top: { k: "stone", c: mul(st.c, 0.6) }, dec: {
        v: [adoor(17, 0, 8, 11), slit(6, 5), slit(12, 5), slit(31, 5), slit(37, 5), win(5, 15, 3.4, 4.2), win(13, 15, 3.4, 4.2), win(21, 15, 3.4, 4.2), win(29, 15, 3.4, 4.2), win(36, 15, 3.4, 4.2)],
        u: [slit(8, 5), slit(16, 5), slit(24, 5), win(6, 15, 3.4, 4.2), win(14.5, 15, 3.4, 4.2), win(23, 15, 3.4, 4.2)] } });
      const band = { k: "stone", c: [156, 150, 140] };
      m.box(-U / 2 - 0.9, U / 2 + 0.9, -V / 2 - 0.9, V / 2 + 0.9, H - 3, H, band, { zb: H - 8 });
      crenel(m, sq(-U / 2 - 0.4, U / 2 + 0.4, -V / 2 - 0.4, V / 2 + 0.4), H, band, 5.4, 3, 4);
      for (const [cu, cv] of [[U / 2, V / 2], [-U / 2, V / 2], [U / 2, -V / 2]]) { m.prism(cu, cv, 3.6, 3.6, H - 10, H + 6, 8, band); m.cone(cu, cv, 4.6, H + 6, 8, 8, { k: "slate" }); }
      for (const [cu, cv, h] of [[-9, -7, 20], [4, -8, 16]]) { m.box(cu - 3, cu + 3, cv - 3, cv + 3, H, H + h, { k: "brick" }, { top: { k: "flat", c: [40, 36, 34] }, zb: H }); m.sbox(cu - 3.6, cu + 3.6, cv - 3.6, cv + 3.6, H + h - 1.4, H + h, { k: "flat", c: [96, 86, 74] }); m.chims.push([cu, cv, H + h + 1]); }   // the melting-house stacks
      m.box(-3.4, 3.4, V / 2, V / 2 + 0.5, 12.6, 19.4, { k: "flat", c: [70, 56, 44] }, {}); m.prism(0, V / 2 + 0.7, 2.6, 2.6, 13.4, 13.9, 10, { k: "flat", c: [214, 178, 76] });   // its sign: a gold coin
      m.face(Array.from({ length: 10 }, (_, i) => { const a = i / 10 * Math.PI * 2; return [Math.cos(a) * 2.5, V / 2 + 0.56, 16 + Math.sin(a) * 2.5]; }), { k: "flat", c: [214, 178, 76] }, [0, 0, 16], { eave: false, nosnow: true });
      flag(U / 2 - 8, -V / 2 + 6, H, 15, [52, 70, 122]);
      for (let i = 0; i < 3; i++) m.box(U / 2 + 2 + (i % 2) * 4.6, U / 2 + 6 + (i % 2) * 4.6, 2 + i * 2.6, 6 + i * 2.6, 0, 3.6, { k: "planks", c: [112, 86, 58] }, { top: { k: "flat", c: [86, 66, 46] } });   // strong-boxes waiting for the cart
    }
    m.anchor = [0, (U + V) / 4]; m.U = U; m.V = V;
    return m;
  }
  const CIVIC_IDS = new Set(["guildhall", "markethall", "college", "playhouse", "mint"]);
  const modelOf = (id, stage, variant) => CIVIC_IDS.has(id) ? civic(id, variant) : id === "warehouse" || id === "customs" ? harbourHouse(id, variant) : id === "church" ? church(stage, variant) : id === "keep" ? castle(stage, variant) : id === "dock" ? dockModel(stage, variant) : id === "mine" ? mineModel(stage, variant) : house(id, variant);

  // ---------------------------------------------------------------- a merchant's cart on the road: a horse and a two-wheeled cart
  // built heading +u; turned to any of the four ways along the grid (0 +u, 1 +v, 2 -u, 3 -v)
  function turned(m, dir) {
    if (!dir) return m;
    const T = [null, (p) => [p[1], p[0], p[2]], (p) => [-p[0], -p[1], p[2]], (p) => [-p[1], -p[0], p[2]]][dir];
    const o = new Model(m.seed);
    for (const f of m.f) {
      const pts = f.pts.map(T), c = pts.reduce((a, q) => [a[0] + q[0] / pts.length, a[1] + q[1] / pts.length, a[2] + q[2] / pts.length], [0, 0, 0]), n = T(f.n);
      o.face(pts, f.mat, [c[0] - n[0], c[1] - n[1], c[2] - n[2]], { dec: f.dec, zb: f.zb, top: f.top, nosnow: f.nosnow, sm: f.sm && { a: T(f.sm.a), b: T(f.sm.b) } });
    }
    o.anchor = m.anchor; return o;
  }
  function wheel(m, u, v, r, mat) {
    const pts = []; for (let k = 0; k < 12; k++) { const a = k / 12 * Math.PI * 2; pts.push([u + Math.cos(a) * r, v, r + Math.sin(a) * r]); }
    m.face(pts, mat, [u, v - Math.sign(v) * 3, r]);
  }
  // ---------------------------------------------------------------- people, horses and wagons
  // Small painted figures in the same light as the houses: built from rounded solids (blob) and limbs (a squared rod between
  // two points), lit as cloth and hide rather than walls (no wall-foot or eave shading, no snow on them).
  const FIG = { eave: false, zb: -9, nosnow: true };
  function limb(m, a, b, w, mat, w2 = w) {   // a rod from a to b, w across at a and w2 at b
    const d = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], L = Math.hypot(...d) || 1, t = d.map((x) => x / L);
    let s0 = Math.abs(t[2]) > 0.9 ? [1, 0, 0] : [0, 0, 1];
    const p = nrm(cross(t, s0)), q = nrm(cross(t, p));
    // round in section (eight sides for a body, six for an arm or a leg), so a figure reads as cloth over a body, not as boxes
    const n = Math.max(w, w2) >= 4 ? 18 : Math.max(w, w2) >= 1.8 ? 12 : 8, CS = Array.from({ length: n }, (_, k) => [Math.cos((k + 0.5) / n * Math.PI * 2), Math.sin((k + 0.5) / n * Math.PI * 2)]);
    const ring = (o, r) => CS.map(([i, j]) => [o[0] + (p[0] * i + q[0] * j) * r / 2, o[1] + (p[1] * i + q[1] * j) * r / 2, o[2] + (p[2] * i + q[2] * j) * r / 2]);
    const A = ring(a, w), B = ring(b, w2), c = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2];
    const F2 = { ...FIG, sm: { a, b } };
    for (let k = 0; k < n; k++) m.face([A[k], A[(k + 1) % n], B[(k + 1) % n], B[k]], mat, c, F2);
    m.face([...A].reverse(), mat, c, F2); m.face(B, mat, c, F2);
  }
  function blob(m, c, rx, ry, rz, mat, nu = 8, nv = 5, top = mat) {   // a rounded lump (an ellipsoid of quads)
    const P = (i, j) => { const a = i / nu * Math.PI * 2 + 0.2, b = -Math.PI / 2 + j / nv * Math.PI; return [c[0] + Math.cos(a) * Math.cos(b) * rx, c[1] + Math.sin(a) * Math.cos(b) * ry, c[2] + Math.sin(b) * rz]; };
    for (let i = 0; i < nu; i++) for (let j = 0; j < nv; j++) {
      const pts = [P(i, j), P(i + 1, j), P(i + 1, j + 1), P(i, j + 1)].filter((p, k, arr) => k === 0 || Math.hypot(p[0] - arr[k - 1][0], p[1] - arr[k - 1][1], p[2] - arr[k - 1][2]) > 1e-6);
      if (pts.length >= 3) m.face(pts, j >= nv - 1 ? top : mat, c, { ...FIG, sm: { a: c, b: c } });
    }
  }
  const CLOTH = [[138, 68, 52], [164, 128, 70], [98, 108, 58], [74, 92, 122], [122, 92, 66], [112, 74, 88]];   // madder, weld yellow, olive, woad, undyed brown, a dull plum: the dyes of a village
  const OVER = [[176, 166, 142], [96, 70, 50], [132, 60, 46], [150, 142, 112], [80, 88, 64], [70, 78, 98]];   // a hood, shawl or apron over them, in a second colour
  const SKIN = [[226, 184, 146], [204, 158, 118], [168, 122, 88]], HAIR = [[78, 52, 32], [44, 34, 28], [156, 116, 64], [110, 80, 50]];
  const fl = (c) => ({ k: "flat", c }), clo = (c) => ({ k: "cloth", c, fine: 1 });
  // body 0: a man in a belted tunic; 1: a farmhand with a pitchfork; 2: a woman in a long dress and apron, a basket on her head;
  // 3: a traveller with a pack and a staff. pose: 0, 1 walking; 2 sitting; 3 at work; 4 carrying a log; 5 carrying a stone;
  // standing about at market: 6 at rest, hands clasped before them; 7 haggling, a hand held out, the other on the hip; 8 a basket on the arm.
  function figureModel(body, tone, pose) {
    const m = new Model(5000 + body * 100 + tone * 10 + pose), CT = body === 2 ? CLOTH[(tone + 3) % 6] : CLOTH[tone], cl = clo(CT), over = clo(OVER[(tone + body) % 6]), dk = fl(mul(CT, 0.62)), slv = clo(mul(CT, 0.8)), skin = fl(SKIN[(tone + body) % 3]);
    const hair = fl(HAIR[(tone * 3 + body) % 4]), hose = fl(tone % 2 ? [74, 60, 46] : [96, 84, 66]), shoe = fl([52, 40, 32]), wood = fl([128, 96, 62]), stoneM = { k: "stone", c: [150, 144, 132] };
    const woman = body === 2, sit = pose === 2, walk = [0, 1, 4, 5, 9, 10, 11, 12, 17, 18, 25, 26].includes(pose), ph = [1, 10, 12, 18, 26].includes(pose) ? -1 : 1, st = walk ? ph * 1.1 : 0;
    const hip = sit ? 1.6 : 6, dz = hip - 6;   // a seated figure drops onto its haunches
    // legs
    if (sit) { for (const sd of [-0.65, 0.65]) { limb(m, [0, sd, 1.4], [3.4, sd, 1.2], 1.15, hose); limb(m, [3.4, sd, 1.2], [3.8, sd, 0.2], 1.1, hose); limb(m, [3.6, sd, 0.3], [4.6, sd, 0.3], 0.9, shoe); } }
    else if (!woman) for (const [sd, s] of [[-0.65, st], [0.65, -st]]) { limb(m, [0, sd, 6], [s * 0.9, sd, 0.6], 1.15, hose, 1.0); limb(m, [s * 0.9 - 0.2, sd, 0.4], [s * 0.9 + 1.1, sd, 0.4], 0.95, shoe); }
    else for (const [sd, s] of [[-0.6, st], [0.6, -st]]) limb(m, [s * 0.7 - 0.2, sd, 0.4], [s * 0.7 + 1, sd, 0.4], 0.9, shoe);
    // body
    if (woman) {
      if (sit) blob(m, [0, 0, 1.4], 2.5, 2.4, 1.4, cl, 10, 4);   // the skirt over her knees
      else { limb(m, [0, 0, 0.35], [0, 0, 3.4], 4.9 + st * 0.15, cl, 3.9); limb(m, [0, 0, 3.4], [0, 0, hip + 0.2], 3.9, cl, 2.6); limb(m, [0, 0, 0.3], [0, 0, 0.75], 5.0, dk, 4.9); }   // the skirt, a bell to the ground with a darker hem
      limb(m, [0, 0, hip - (sit ? 0 : 0.4)], [0, 0, 9.4 + dz], 2.6, cl, 2.2);   // bodice
      limb(m, [0, 0, hip + 0.4], [0, 0, hip + 1.0], 2.7, dk, 2.6);   // a laced girdle at the waist
      if (tone % 2 === 0) blob(m, [-0.15, 0, 8.7 + dz], 1.85, 2.15, 1.2, over, 10, 4);   // a shawl about the shoulders
      if (tone % 2 && !sit) { const ap = clo([190, 180, 156]); m.face([[2.42, -1.0, 0.9], [2.42, 1.0, 0.9], [1.5, 0.75, hip + 0.3], [1.5, -0.75, hip + 0.3]], ap, [0, 0, 3.4], FIG); }   // an apron, on some: a panel down the front of the skirt
    } else {
      limb(m, [0, 0, hip - 1.2], [0, 0, 9.6 + dz], 2.9, cl, 2.5);   // tunic
      if (!sit) limb(m, [0, 0, hip - 2.2], [0, 0, hip - 0.6], 3.5, cl, 3.0);   // its skirt, flared over the thighs
      limb(m, [0, 0, hip - 0.1], [0, 0, hip + 0.5], 3.0, fl([70, 50, 34]));   // belt
      blob(m, [0.9, 1.1, hip - 0.6], 0.45, 0.4, 0.7, fl([96, 72, 46]), 5, 3);   // a purse at the belt
      if (tone % 2) { blob(m, [-0.2, 0, 8.9 + dz], 2.1, 2.3, 1.3, over, 10, 4); blob(m, [-1.1, 0, 9.9 + dz], 0.9, 1.1, 0.8, over, 6, 3); }   // a hood thrown back, its cape over the shoulders
      else limb(m, [0, 0, 9.2 + dz], [0, 0, 9.9 + dz], 2.7, dk, 2.0);   // or a plain collar
    }
    const sh = 9.4 + dz;   // shoulders
    // arms: swinging as they walk, raised or held out at work
    const arm = (sd, end, mid) => { const s = [0, sd * 1.55, sh - 0.2]; blob(m, s, 0.75, 0.7, 0.7, slv, 6, 3); limb(m, s, mid || end, 1.1, slv, 0.95); if (mid) limb(m, mid, end, 0.95, slv, 0.85); blob(m, end, 0.55, 0.5, 0.6, skin, 6, 3); };   // sleeves a shade darker than the body, so the arms read against it
    if (pose === 3 && body !== 1) {   // swinging a mallet at a block of stone
      arm(1, [1.4, 1.2, 12.2 + dz], [0.6, 1.8, 10.8 + dz]); limb(m, [1.4, 1.2, 12.2 + dz], [1.6, 1.2, 14.6 + dz], 0.35, wood); limb(m, [1.0, 1.2, 14.8 + dz], [2.2, 1.2, 14.8 + dz], 1.0, fl([92, 84, 76]));
      arm(-1, [2.0, -0.6, 7.4 + dz], [0.8, -1.4, 8.2 + dz]);
      m.box(2.6, 6.4, -2.2, 2.2, 0, 3.4, stoneM, { eave: false });
    } else if (pose === 3) {   // sawing a plank on a trestle
      arm(1, [2.6, 0.9, 6.6], [1.2, 1.6, 7.8]); arm(-1, [2.6, -0.7, 6.4], [1.2, -1.6, 7.6]);
      limb(m, [3.2, -4.5, 5.4], [3.2, 4.5, 5.4], 1.4, fl([170, 136, 92])); for (const v of [-3.6, 3.6]) limb(m, [3.2, v, 0], [3.2, v, 4.8], 0.6, wood);
      limb(m, [2.4, 0.2, 7.2], [4.4, 0.2, 4.4], 0.3, fl([150, 150, 150]));
    } else if (pose === 4) {   // a log on the shoulder
      arm(1, [0.6, 1.6, 11.6 + dz], [0.6, 2.0, 10.6]); arm(-1, [-st * 0.6, -1.9, 5.4]);
      limb(m, [-5.5, 1.4, 11.4], [5.5, 1.4, 11.8], 1.9, { k: "logs", c: [116, 90, 62] });
    } else if (pose === 5) {   // a stone held to the chest
      arm(1, [1.8, 0.9, 7.6], [0.9, 1.7, 8.2]); arm(-1, [1.8, -0.9, 7.6], [0.9, -1.7, 8.2]);
      blob(m, [2.4, 0, 7.4], 1.4, 1.6, 1.2, stoneM, 6, 3);
    } else if (pose >= 9 && pose <= 12) {   // walking out to work, an axe (9, 10) or a pick (11, 12) over the shoulder
      const iron = fl([96, 94, 92]);
      arm(1, [1.4, 1.6, 9.9 + dz], [0.6, 2.1, 8.4 + dz]); arm(-1, [st * 0.8 + 0.2, -2.15, 5.7]);
      limb(m, [1.6, 1.5, 10.0], [-3.4, 1.5, 12.2], 0.35, wood);
      if (pose <= 10) m.face([[-3.0, 1.5, 11.7], [-4.4, 1.5, 11.4], [-4.6, 1.5, 13.6], [-3.4, 1.5, 13.2]], iron, [-3.8, 0, 12.4], FIG);
      else limb(m, [-4.2, 1.5, 10.6], [-2.9, 1.5, 13.8], 0.42, iron);
    } else if (pose === 13 || pose === 14) {   // felling: the axe swung up over the head (13), then into the trunk (14)
      const iron = fl([96, 94, 92]), up = pose === 13, h = up ? [0.2, 0, 13.4] : [3.0, 0, 7.2], e = up ? [-1.8, 0, 15.8] : [6.0, 0, 5.4];
      arm(1, [h[0], 0.4, h[2]], up ? [0.3, 1.6, 11.6] : [1.4, 1.6, 8.6]); arm(-1, [h[0], -0.4, h[2] - 0.2], up ? [0.3, -1.6, 11.4] : [1.4, -1.6, 8.4]);
      limb(m, h, e, 0.35, wood);
      const bx = e[0], bz = e[2]; m.face([[bx - 0.3, 0, bz - 0.9], [bx + 1.2, 0, bz - 1.3], [bx + 1.3, 0, bz + 1.1], [bx - 0.3, 0, bz + 0.7]].map((q) => up ? [q[0] - 0.4, q[1], q[2]] : q), iron, [bx, -1, bz], FIG);
    } else if (pose === 17 || pose === 18) {   // a hunter walking: bow in the left hand, a quiver on the back
      arm(-1, [0.6, -2.3, 6.0]); arm(1, [-st * 0.8 + 0.2, 2.15, 5.7]);
      limb(m, [0.9, -2.5, 3.0], [1.4, -2.5, 6.0], 0.3, wood); limb(m, [1.4, -2.5, 6.0], [0.9, -2.5, 9.0], 0.3, wood);
      limb(m, [-1.6, 0.6, 6.4], [-2.0, 0.9, 10.8], 0.75, fl([110, 76, 44]));
    } else if (pose === 19) {   // drawing the bow, an arrow on the string
      arm(-1, [4.2, -0.4, 9.4], [2.0, -1.6, 9.4]); arm(1, [0.4, 0.6, 9.6], [1.6, 1.7, 9.2]);
      limb(m, [4.0, -0.4, 6.6], [4.7, -0.4, 9.4], 0.3, wood); limb(m, [4.7, -0.4, 9.4], [4.0, -0.4, 12.2], 0.3, wood);
      limb(m, [4.0, -0.4, 6.7], [0.5, 0.4, 9.5], 0.08, fl([210, 200, 180])); limb(m, [0.5, 0.4, 9.5], [4.0, -0.4, 12.1], 0.08, fl([210, 200, 180]));
      limb(m, [0.4, 0.3, 9.5], [5.6, -0.4, 9.4], 0.16, fl([150, 120, 84]));
      limb(m, [-1.6, 0.6, 6.4], [-2.0, 0.9, 10.8], 0.75, fl([110, 76, 44]));
    } else if (pose === 20) {   // a tankard raised
      arm(1, [1.2, 1.0, 12.6], [0.6, 1.9, 10.8]); arm(-1, [0.8, -2.2, 7.4], [-0.4, -2.4, 8.6]);
      blob(m, [1.4, 1.0, 13.3], 0.7, 0.7, 0.9, fl([150, 142, 128]), 6, 3); blob(m, [1.4, 1.0, 14.1], 0.6, 0.6, 0.3, fl([236, 226, 200]), 6, 2);
    } else if (pose === 21 || pose === 22) {   // at the anvil: the hammer up (21), then down (22), tongs in the left hand
      const iron = fl([70, 68, 66]), up = pose === 21;
      if (up) { arm(1, [0.6, 1.2, 12.6], [0.4, 1.9, 10.8]); limb(m, [0.6, 1.2, 12.4], [0.6, 1.2, 14.6], 0.35, wood); limb(m, [-0.2, 1.2, 14.8], [1.4, 1.2, 14.8], 1.0, iron); }
      else { arm(1, [3.0, 0.6, 7.6], [1.6, 1.6, 9.0]); limb(m, [3.0, 0.6, 7.6], [4.8, 0.6, 7.4], 0.35, wood); limb(m, [4.8, 0.6, 6.6], [4.8, 0.6, 8.2], 1.0, iron); }
      arm(-1, [3.0, -0.6, 7.0], [1.4, -1.6, 8.0]); limb(m, [3.0, -0.6, 7.0], [4.6, -0.2, 6.5], 0.22, iron);
      m.face([[-0.3, -2.2, 9.3], [-0.3, 2.2, 9.3], [2.6, 2.0, 1.2], [2.6, -2.0, 1.2]], fl([78, 58, 40]), [0, 0, 5], FIG);   // a leather apron
    } else if (pose === 23 || pose === 24) {   // scraping a hide on its frame
      const f = pose === 23 ? 0 : 1.1;
      arm(1, [3.2 + f, 0.8, 6.4 - f * 0.4], [1.4, 1.7, 7.6]); arm(-1, [3.2 + f, -0.8, 6.4 - f * 0.4], [1.4, -1.7, 7.6]);
      limb(m, [3.3 + f, -1.3, 6.3 - f * 0.4], [3.3 + f, 1.3, 6.3 - f * 0.4], 0.35, wood);
      m.face([[-0.3, -2.2, 9.3], [-0.3, 2.2, 9.3], [2.6, 2.0, 1.2], [2.6, -2.0, 1.2]], fl([96, 78, 52]), [0, 0, 5], FIG);
    } else if (pose === 25 || pose === 26) {   // home from the hunt, a deer across the shoulders
      const fur = fl([150, 100, 60]);
      arm(1, [0.7, 2.5, 10.6], [0.6, 2.3, 9.2]); arm(-1, [0.7, -2.5, 10.6], [0.6, -2.3, 9.2]);
      blob(m, [-0.5, 0, 11.6], 1.4, 3.3, 1.2, fur, 8, 3); blob(m, [-0.4, 3.6, 11.0], 0.7, 0.8, 0.7, fur, 6, 3);
      for (const y of [-3.0, -2.4, 2.4, 3.0]) limb(m, [0.4, y, 11.2], [0.9, y, 8.6], 0.32, fl([96, 64, 40]));
    } else if (sit) { arm(1, [2.6, 1.0, 3.0], [1.0, 1.7, 4.2]); arm(-1, [2.6, -1.0, 3.0], [1.0, -1.7, 4.2]); }
    else if (pose === 6) { arm(1, [1.75, 0.35, 6.6], [0.5, 2.05, 7.8]); arm(-1, [1.75, -0.35, 6.5], [0.5, -2.05, 7.8]); }
    else if (pose === 7) { arm(1, [3.4, 1.3, 9.0], [1.3, 2.1, 8.0]); arm(-1, [0.3, -2.0, 6.2], [-0.5, -2.8, 7.6]); }
    else if (pose === 8) {
      arm(-1, [1.7, -2.15, 6.8], [0.4, -2.3, 7.6]); arm(1, [0.2, 2.15, 5.7]);
      const wick = { k: "planks", c: [168, 132, 82] };
      m.prism(1.7, -2.5, 1.25, 1.45, 3.6, 5.6, 9, wick); blob(m, [1.7, -2.5, 5.7], 1.15, 1.15, 0.5, fl([tone % 2 ? 168 : 112, tone % 2 ? 60 : 136, 52]), 7, 3);
      limb(m, [0.7, -2.5, 5.6], [1.7, -2.5, 7.4], 0.25, wick); limb(m, [1.7, -2.5, 7.4], [2.7, -2.5, 5.6], 0.25, wick);
    }
    else {
      arm(1, [-st * 0.8 + 0.2, 2.15, 5.7]); arm(-1, [st * 0.8 + 0.2, -2.15, 5.7]);
      const fork = false;   // (no pitchforks among the shoppers: a farmhand comes to market with a sack)
      if (body === 1 && !fork) blob(m, [-0.4, -1.2, sh + 0.9], 1.5, 1.4, 1.2, clo([188, 170, 128]), 8, 4);   // a sack humped on the shoulder
      if (fork) limb(m, [-st * 0.8 + 0.4, 2.4, 0.3], [-st * 0.8 + 0.1, 2.4, 15.5], 0.4, wood);   // the pitchfork, its tines up
      if (fork) for (const v of [-0.5, 0, 0.5]) limb(m, [-st * 0.8 + 0.1, 2.4 + v, 15.4], [-st * 0.8 + 0.1, 2.4 + v, 17.2], 0.22, fl([110, 108, 104]));
    }
    // head
    limb(m, [0, 0, sh - 0.2], [0, 0, sh + 0.8], 0.9, skin);
    blob(m, [0.15, 0, sh + 2.05], 1.38, 1.3, 1.58, skin, 12, 6, hair);
    blob(m, [1.46, 0, sh + 1.88], 0.32, 0.26, 0.42, skin, 5, 3);   // the nose
    for (const v of [-0.48, 0.48]) blob(m, [1.34, v, sh + 2.35], 0.16, 0.2, 0.18, fl([40, 30, 26]), 4, 2);   // the eyes, two dark points under the brow
    blob(m, [-0.36, 0, sh + 1.95], 1.2, 1.34, 1.5, hair, 10, 4);   // the hair, over the back of the head and down to the nape
    if (woman) {   // a kerchief, white or dyed; some carry a wicker basket on the head, others a bundle at the hip
      const KER = [[222, 214, 196], [176, 70, 56], [80, 104, 140], [204, 178, 110], [120, 132, 86], [222, 214, 196]];
      blob(m, [-0.15, 0, sh + 2.4], 1.45, 1.4, 1.3, fl(KER[tone % KER.length]), 8, 3);
      if (!sit && pose < 3 && tone % 3 === 0) { limb(m, [0, 0, sh + 3.4], [0, 0, sh + 4.6], 2.6, fl([118, 86, 52]), 3.0); blob(m, [0, 0, sh + 4.6], 1.3, 1.3, 0.55, fl(tone % 2 ? [150, 60, 46] : [120, 128, 64]), 7, 3); }
      else if (!sit && pose < 3 && tone % 3 === 1) blob(m, [0.2, 2.3, 5.6], 1.0, 1.1, 1.1, fl([196, 182, 150]), 6, 3);
    }
    else if (tone % 3 === 0) { limb(m, [-0.2, 0, sh + 2.8], [-0.2, 0, sh + 3.6], 3.2, dk, 2.4); }   // a felt hat
    else blob(m, [-0.25, 0, sh + 2.35], 1.42, 1.32, 1.3, hair, 8, 3);
    if (body === 3) { limb(m, [-1.9, 0, 5.6], [-1.9, 0, 9.6], 2.6, fl([120, 96, 66]), 2.3); limb(m, [st * 0.8 + 0.6, -2.1, 0.2], [st * 0.8 + 0.3, -2.1, 13.5], 0.4, wood); }   // a pack and a staff
    // proportions: built stocky, then the body is drawn out and the head brought down, to about six and a half heads tall
    const NECK = sh - 0.1, KL = 1.16, HK = 0.84;
    const R = (p) => p[2] < NECK ? [p[0], p[1], p[2] * KL] : [p[0] * HK, p[1] * HK, NECK * KL + (p[2] - NECK) * HK];
    const o = new Model(m.seed);
    for (const f of m.f) { const pts = f.pts.map(R), c = pts.reduce((a, q) => [a[0] + q[0] / pts.length, a[1] + q[1] / pts.length, a[2] + q[2] / pts.length], [0, 0, 0]);
      o.face(pts, f.mat, [c[0] - f.n[0], c[1] - f.n[1], c[2] - f.n[2]], { ...FIG, sm: f.sm && { a: R(f.sm.a), b: R(f.sm.b) } }); }
    o.anchor = [0, 0];
    return o;
  }
  // a horse (or a grey donkey), heading +u; harnessed between shafts when hitched. gait: "s" standing square, "w" a
  // four-beat walk, "g" a gallop; fr: which of its four frames. Each leg is a hip, a knee (a fore knee bends forward,
  // a hind hock back) and a fetlock set where that frame puts the hoof; the body rises in the gallop's leaps and rocks
  // fore and aft, the neck reaches out and the tail streams behind.
  const HORSE_GAIT = {
    // [fore -v, fore +v, hind -v, hind +v]: [hoof fore/aft of the hip, hoof height]; lift; pitch (nose up +); head reach
    g: [
      { L: [[4.2, 2.0], [3.2, 2.8], [-4.0, 2.2], [-3.0, 3.0]], lift: 1.2, pitch: 0, reach: 1 },    // stretched out in the air
      { L: [[2.6, 1.4], [1.0, 3.4], [1.4, 0], [0.2, 0]], lift: 0.1, pitch: 0.05, reach: 0.6 },     // the hinds come down under it
      { L: [[0.6, 0], [-0.9, 0], [-2.4, 1.6], [-1.2, 0.3]], lift: -0.2, pitch: -0.06, reach: 0.8 }, // the fores take its weight
      { L: [[-1.6, 3.8], [-0.6, 3.0], [2.4, 3.0], [1.6, 3.8]], lift: 1.0, pitch: 0.02, reach: 0.4 }, // gathered up under it
    ],
  };
  { const w = []; for (let f = 0; f < 4; f++) { const L = [0.25, 0.75, 0, 0.5].map((o) => { const a = (f / 4 + o) * Math.PI * 2; return [1.8 * Math.sin(a), 1.4 * Math.max(0, Math.cos(a))]; }); w.push({ L, lift: 0, pitch: 0, reach: 0, nod: Math.cos(f / 2 * Math.PI) * 0.4 }); } HORSE_GAIT.w = w; }
  HORSE_GAIT.s = [{ L: [[0.4, 0], [-0.2, 0], [-0.3, 0], [0.3, 0]], lift: 0, pitch: 0, reach: 0 }];
  function horseModel(m, u0, coat, gait, fr, harness) {
    const hide = fl(coat), dark = fl(mul(coat, 0.55)), sock = fl([226, 220, 206]), hoof = fl([46, 38, 32]), mane = fl(coat[0] > 180 ? [120, 116, 110] : [40, 30, 26]);
    const G = (HORSE_GAIT[gait] || HORSE_GAIT.s), F = G[fr % G.length], rch = F.reach, nod = F.nod || 0;
    const P = (u, v, z) => [u0 + u, v, z + F.lift + F.pitch * u];   // a point on the body, carried up and rocked with it
    blob(m, P(0, 0, 11), 6.6, 2.7, 2.9, hide, 10, 5);                // the barrel of the body
    blob(m, P(4.6, 0, 11.6), 2.8, 2.5, 3.0, hide, 8, 4);             // chest and shoulder
    blob(m, P(-4.6, 0, 11.4), 2.9, 2.6, 2.9, hide, 8, 4);            // the rump
    const A = 5.4, B = 4.9;   // upper and lower leg
    [[4.4, -1.3], [4.4, 1.3], [-4.6, -1.3], [-4.6, 1.3]].forEach(([u, v], k) => {
      const fore = u > 0, H = P(u, v, 10), [s, l] = F.L[k], Ft = [u0 + u + s, v, 1.1 + l];
      let du = Ft[0] - H[0], dz = Ft[2] - H[2]; const d0 = Math.hypot(du, dz), d = Math.max(Math.abs(A - B) + 0.1, Math.min(A + B - 0.05, d0)), eu = du / d0, ez = dz / d0;
      const ca = (A * A + d * d - B * B) / (2 * A * d), sa = Math.sqrt(Math.max(0, 1 - ca * ca)), sg = fore ? 1 : -1;
      const nu = -ez * sg, nz = eu * sg;   // the side the joint bends to: forward for a knee, back for a hock
      const K = [H[0] + (eu * ca + nu * sa) * A, v, H[2] + (ez * ca + nz * sa) * A], Fe = [H[0] + eu * d, v, H[2] + ez * d];
      const tuck = Math.min(1, l / 2.5) * (fore ? -1 : 0.6), Ho = [Fe[0] + 0.2 + tuck * 0.9, v, Fe[2] - 1.1 + Math.abs(tuck) * 0.5];   // a lifted hoof folds back under the fetlock
      limb(m, H, K, 1.4, hide, 1.0);
      limb(m, K, Fe, 0.95, fore && coat[0] < 180 ? sock : hide, 0.85);
      limb(m, Fe, Ho, 1.0, hoof);
    });
    // the neck, arched up at a stand or a walk, stretched out at a gallop
    const nx = 3 * rch, nzd = -3.2 * rch, hd = [8.6 + nx * 0.6, 17.6 + nzd * 0.6 + nod];
    limb(m, P(5.6, 0, 12.6), P(hd[0], 0, hd[1]), 2.6, hide, 1.9);
    limb(m, P(5.4, 0, 14.6), P(hd[0] - 0.4, 0, hd[1] + 1), 0.7, mane, 0.6);     // its mane
    const nose = [hd[0] + 3.2 + 0.6 * rch, hd[1] - 2.8 + 1.2 * rch];
    limb(m, P(hd[0] - 0.2, 0, hd[1] + 0.8), P(nose[0], 0, nose[1]), 2.1, hide, 1.3);    // the head, nose down (out, at a gallop)
    blob(m, P(nose[0], 0, nose[1] - 0.1), 0.9, 0.85, 0.9, dark, 6, 3);           // the muzzle
    if (coat[0] < 180) limb(m, P(hd[0] + 1.0, 0, hd[1]), P(nose[0] - 0.2, 0, nose[1] + 0.5), 0.5, sock, 0.4);   // a white blaze
    for (const v of [-0.6, 0.6]) limb(m, P(hd[0] - 0.2, v, hd[1] + 1.4), P(hd[0] - 0.4 - rch * 0.8, v * 1.3, hd[1] + 3 - rch * 0.4), 0.45, hide, 0.2);   // ears (laid back at a gallop)
    limb(m, P(-7, 0, 12.4), P(-8.6 - 2.4 * rch, 0, 6.4 + 4.6 * rch), 1.0, mane, 0.7);       // the tail, streaming out behind at a gallop
    if (harness) {
      const tack = fl([44, 36, 52]), strap = fl([70, 50, 34]);
      blob(m, P(6.2, 0, 13.6), 1.1, 2.4, 2.2, tack, 8, 3);             // the collar
      limb(m, P(1.5, -2.8, 13.4), P(1.5, 2.8, 13.4), 1.4, strap);   // the saddle pad and girth
      limb(m, P(1.5, -2.85, 13.2), P(1.5, -2.85, 8.4), 0.5, strap); limb(m, P(1.5, 2.85, 13.2), P(1.5, 2.85, 8.4), 0.5, strap);
      limb(m, P(6.2, -2.6, 12.2), P(-4.6, -2.8, 11.8), 0.4, strap); limb(m, P(6.2, 2.6, 12.2), P(-4.6, 2.8, 11.8), 0.4, strap);
      limb(m, P(hd[0] + 1.8, -1.05, hd[1] - 0.4), P(hd[0] + 1.8, 1.05, hd[1] - 0.4), 0.4, strap);   // the bridle
    }
  }
  // a four-wheeled farm wagon drawn by a horse or a donkey: a plank bed with low sides, loaded with sacks, hay, barrels or under a canvas tilt
  const CART_COATS = [[120, 74, 44], [92, 60, 38], [214, 208, 196], [70, 52, 40], [150, 104, 62]];
  // the wagon alone (its horse is drawn apart, so it can walk and gallop without the wagon made again for every stride)
  function cartModel(load) {
    const m = new Model(1700 + load), wood = { k: "planks", c: [132, 104, 74] }, dwood = { k: "planks", c: [104, 80, 58] }, iron = fl([58, 50, 44]);
    for (const sd of [-1, 1]) limb(m, [-1, sd * 3.4, 8.2], [19.5, sd * 3.2, 11.6], 0.7, dwood);   // the shafts
    // the bed
    m.box(-15, 0, -5, 5, 6.2, 7.4, wood, { eave: false, top: { k: "planks", c: [146, 116, 82] } });
    for (const sd of [-1, 1]) m.box(-15, 0, sd * 5 - (sd > 0 ? 0.7 : 0), sd * 5 + (sd < 0 ? 0.7 : 0), 7.4, 9.6, dwood, { eave: false });
    m.box(-15, -14.3, -5, 5, 7.4, 9.6, dwood, { eave: false }); m.box(-0.7, 0, -5, 5, 7.4, 9.6, dwood, { eave: false });
    limb(m, [-13.5, 0, 5.4], [-1.5, 0, 5.4], 1.2, iron);   // the axle beam
    // four spoked wheels, iron-shod
    for (const u of [-11.5, -3]) for (const sd of [-1, 1]) {
      const r = u < -6 ? 4.4 : 3.8, v = sd * 5.8, pts = [], c = [u, v, r];
      for (let k = 0; k < 14; k++) { const a = k / 14 * Math.PI * 2; pts.push([u + Math.cos(a) * r, v, r + Math.sin(a) * r]); }
      m.face(pts, fl([66, 50, 38]), [u, v - sd * 3, r], FIG);
      const pin = []; for (let k = 0; k < 14; k++) { const a = k / 14 * Math.PI * 2; pin.push([u + Math.cos(a) * r * 0.8, v + sd * 0.05, r + Math.sin(a) * r * 0.8]); }
      m.face(pin, fl([112, 88, 62]), [u, v - sd * 3, r], FIG);
      for (let k = 0; k < 6; k++) { const a = k / 6 * Math.PI; limb(m, [u + Math.cos(a) * r * 0.78, v + sd * 0.12, r + Math.sin(a) * r * 0.78], [u - Math.cos(a) * r * 0.78, v + sd * 0.12, r - Math.sin(a) * r * 0.78], 0.32, fl([70, 54, 40])); }
      blob(m, [u, v + sd * 0.3, r], 0.7, 0.4, 0.7, iron, 6, 3);
    }
    // the load
    const k3 = load % 4;
    if (k3 === 0) { m.box(-14.6, -0.4, -4.6, 4.6, 7.4, 12.6, { k: "plaster", c: [214, 204, 180] }, { top: null, eave: false }); m.gable(-14.6, -0.4, -4.6, 4.6, 12.6, 3.5, "u", { k: "flat", c: [222, 212, 188] }, 0.4, { k: "plaster", c: [214, 204, 180] }); }
    else if (k3 === 1) { for (const [a, b] of [[-11.5, -2.2], [-11.5, 2.2], [-4.5, -2.2], [-4.5, 2.2]]) { blob(m, [a, b, 10], 2.1, 2.1, 2.7, fl([124, 88, 56]), 8, 4, fl([150, 112, 72])); limb(m, [a, b, 8.6], [a, b, 8.9], 4.3, fl([60, 52, 46])); limb(m, [a, b, 11.1], [a, b, 11.4], 4.3, fl([60, 52, 46])); } }
    else if (k3 === 2) { blob(m, [-7.4, 0, 10.4], 8, 5.4, 4.2, fl([184, 160, 88]), 10, 4, fl([206, 184, 106])); }   // a load of hay, heaped
    else for (const [a, b, h, r] of [[-11.5, -2.2, 3.6, 2.3], [-11, 2.2, 3.2, 2.2], [-5.6, -1.6, 3.8, 2.4], [-5, 2.4, 3, 2.1]]) blob(m, [a, b, 7.4 + h / 2 + 0.6], r, r * 0.9, h / 2 + 0.6, fl([206, 192, 158]), 8, 3);   // sacks
    // the driver up on the front of the bed
    const drv = figureModel(0, (load * 7) % 6, 2); for (const f of drv.f) { const D = (p) => [p[0] - 2.4, p[1], p[2] + 7.2], pts = f.pts.map(D), c = pts.reduce((a, p) => [a[0] + p[0] / pts.length - f.n[0] / pts.length, a[1] + p[1] / pts.length - f.n[1] / pts.length, a[2] + p[2] / pts.length - f.n[2] / pts.length], [0, 0, 0]); m.face(pts, f.mat, c, { ...FIG, sm: f.sm && { a: D(f.sm.a), b: D(f.sm.b) } }); }
    m.anchor = [0, 0];
    return m;
  }

  // ---------------------------------------------------------------- rowhouses
  // one narrow house of a terrace; neighbours share walls, so each differs in height, colour and roof
  // spec: { w, d, h, roof: "u" (eaves to the street) | "v" (gable to the street), pal, seed, back, chim, shop }
  const ROW_WALLS = [
    { k: "timber", c: C.white, tc: C.timber },
    { k: "timber", c: C.ochre, tc: C.dtimber },
    { k: "plaster", c: [228, 214, 180], fresh: true },
    { k: "stone", c: [150, 140, 122] },
    { k: "plaster", c: [180, 196, 208], fresh: true },
    { k: "brick" },
    { k: "timber", c: [210, 196, 170], tc: [92, 60, 44] },
  ];
  const ROW_ROOFS = [{ k: "tile" }, { k: "slate" }, { k: "tile", c: C.dtile }, { k: "tile", c: [164, 78, 56] }, { k: "tile", c: [156, 96, 72] },
    { k: "tile", c: [168, 118, 74] }, { k: "tile", c: [140, 66, 50] }, { k: "shingle", c: [110, 92, 72] }, { k: "tile", c: [176, 90, 62] }];   // ochre, moss-darkened and brown tiles, weathered slate and old shingle
  // a unit's look follows from its width, depth and design number, so a town reuses a small set of sprites
  function rowSpec(u) {
    const v = u.v | 0, k = v * 7 + u.w * 3 + u.d;
    return { w: u.w, d: u.d, h: [24, 28, 32, 36, 40][v] + (u.w % 4 === 1 ? 4 : 0), roof: (k >> 1) % 2 ? "v" : "u", pal: (k * 5 + 3) % 7, seed: k % 36, back: !!u.back, shop: !!u.shop, chim: k % 3 !== 0 };
  }
  function rowModel(u) {
    const sp = rowSpec(u);
    const m = new Model(1200 + sp.seed), w = sp.w, d = sp.d, h = sp.h, storeys = h >= 33 ? 3 : 2, fh = (h - 1) / storeys;
    const base = ROW_WALLS[sp.pal % ROW_WALLS.length], floors = []; for (let i = 1; i < storeys; i++) floors.push(Math.round(i * fh));
    const walls = { ...base, floors, post: w / 2 - 0.2, brace: (sp.seed % 3) === 0, plinth: base.k === "stone" ? 0 : 3, pc: C.dstone };
    const front = [], side = [];
    if (sp.back) front.push(door(w - 6, 0, 4, 8, [80, 62, 44]), win(2, 4, 3.4, 4));
    else if (sp.shop) front.push(door(1.6, 0, 4.6, 9), win(w / 2, 2.5, w / 2 - 1.6, 6.5));
    else front.push(door(1.8, 0, 4.4, 9), win(w - 6, 4, 3.8, 5.5));
    for (const fl of floors) { front.push(win(2, fl + 3.5, 3.6, 5.5)); if (w > 13) front.push(win(w - 5.8, fl + 3.5, 3.6, 5.5)); side.push(win(d / 2 - 2, fl + 3.5, 3.6, 5)); }
    const jet = !sp.back && floors.length && (base.k === "timber" || base.k === "plaster") && sp.seed % 3 !== 1;   // most timber and rendered houses jut over the street
    if (jet) jettied(m, -w / 2, w / 2, -d / 2, d / 2, h, floors[0], walls, { v: front, u: side }, false, true, 1.8);
    else m.box(-w / 2, w / 2, -d / 2, d / 2, 0, h, walls, { top: null, dec: { v: front, u: side } });
    if (sp.shop) {   // a striped cloth over the shop window
      const AW = [[[176, 58, 46], [222, 208, 180]], [[52, 92, 134], [220, 212, 190]], [[74, 112, 66], [214, 204, 170]], [[178, 132, 52], [96, 64, 44]]][sp.seed % 4];
      const a0 = -w / 2 + w / 2 - 0.6, a1 = w / 2 - 0.8, vf = d / 2 - (jet ? 1.8 : 0), zt = 10.4;
      m.face([[a0, vf, zt], [a1, vf, zt], [a1, vf + 4.2, zt - 2.4], [a0, vf + 4.2, zt - 2.4]], { k: "awning", c: AW[0], c2: AW[1] }, [0, vf + 2, 0], { eave: false });
      m.face([[a0, vf + 4.2, zt - 2.4], [a1, vf + 4.2, zt - 2.4], [a1, vf + 4.2, zt - 3.6], [a0, vf + 4.2, zt - 3.6]], { k: "awning", c: AW[0], c2: AW[1] }, [0, vf, zt], { zb: -9, eave: false, nosnow: true });
    }
    const roof = ROW_ROOFS[(sp.seed * 5 + sp.pal) % ROW_ROOFS.length];
    if (sp.roof === "v") m.gable(-w / 2, w / 2, -d / 2, d / 2, h, w * 0.72, "v", roof, 1.2, walls, [win(w / 2 - 1.6, h + 2.5, 3.2, 4)]);
    else if (w >= 14 && sp.seed % 4 === 1) m.hip(-w / 2, w / 2, -d / 2, d / 2, h, d * 0.42, roof, 1.4);   // now and then a hipped roof breaks the run of gables
    else {
      m.gable(-w / 2, w / 2, -d / 2, d / 2, h, d * 0.42, "u", roof, 1.2, walls);
      if (w >= 11 && sp.seed % 5 < 3) {   // a dormer on the street slope
        const dw = Math.min(6.5, w * 0.42), du = ((sp.seed % 3) - 1) * (w / 2 - dw / 2 - 1.5) * 0.6, k = (d * 0.42) / (d / 2), v1 = d / 2 - 3.2, z0 = h + (d / 2 - v1) * k, z1 = z0 + 5.4;
        m.box(du - dw / 2, du + dw / 2, 0, v1, h, z1, walls, { top: null, dec: { v: [win(dw / 2 - 1.7, z0 + 0.6, 3.4, 3.8)] } });
        m.gable(du - dw / 2, du + dw / 2, 0, v1, z1, dw * 0.45, "v", roof, 0.8, walls);
      }
    }
    if (sp.chim) m.chimney(sp.roof === "v" ? -w / 2 + 3 : 0, sp.roof === "v" ? 0 : -d / 4, h + (sp.roof === "v" ? w * 0.72 : d * 0.42) * 0.7 + 4, 6, 3.5);
    m.anchor = [0, (w + d) / 4]; m.U = w; m.V = d;
    return m;
  }
  // ---------------------------------------------------------------- trees, in clumps
  const LEAF = {
    summer: [[74, 104, 44], [90, 120, 50], [64, 94, 44], [106, 130, 58], [118, 138, 66]],
    spring: [[104, 132, 62], [120, 142, 70], [92, 124, 60], [132, 146, 76]],
    autumn: [[172, 104, 44], [190, 146, 58], [140, 82, 40], [112, 112, 52], [196, 124, 48]],
    winter: [[96, 86, 76], [104, 94, 82]],
  };
  const PINE = { summer: [46, 78, 44], spring: [52, 80, 52], autumn: [46, 70, 48], winter: [40, 62, 50] };
  const LS = nrm([-0.78, -0.42, 0.55]);   // the sun, in screen terms (left, a little up, toward us)
  // clumps: a tile whose alpha is on over about d of it, in soft-edged blots (leaves in bud, or the last ones hanging on)
  const SPECK = new Map();
  function speckle(d) {
    const q = Math.round(d * 20) / 20; let c = SPECK.get(q); if (c) return c;
    const N = 160, thr = 0.5 + (0.5 - q) * 0.62; c = document.createElement("canvas"); c.width = c.height = N;
    const g = c.getContext("2d"), im = g.createImageData(N, N);
    for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
      const v = vn(x / 6.5 + 31, y / 5.5 + 7) * 0.55 + vn(x / 2.4, y / 2.2 + 13) * 0.45;
      im.data[(y * N + x) * 4 + 3] = 255 * Math.max(0, Math.min(1, (v - thr + 0.03) / 0.06));
    }
    g.putImageData(im, 0, 0); SPECK.set(q, c); return c;
  }
  function grove(n, season, bush, lone) {   // lone: one or two trees standing by a house
    // (season: a season, or a day of a turn from one to the next; then SI says how far, and `season` is the one with the upper hand)
    const key = season, SI = sinfo(key), TURN = SI.day > 0, dual = TURN && !!SI.land, kd = SI.day - 1; season = SI.dom;
    const rng = (k) => hash(n * 101 + k + (bush ? 5000 : 0) + (lone ? 9000 : 0), 77), trees = [], count = bush ? 1 + Math.floor(rng(1) * 3) : lone ? 1 + Math.floor(rng(1) * 1.6) : 5 + Math.floor(rng(1) * 4);
    for (let i = 0; i < count; i++) {
      const a = rng(10 + i) * Math.PI * 2, d = i === 0 ? 0 : bush ? 3 + rng(20 + i) * 5 : lone ? 10 + rng(20 + i) * 8 : 12 + rng(20 + i) * 36;
      const pine = !bush && rng(30 + i) < (key === "winter" ? 0.45 : 0.38);
      trees.push({ u: Math.cos(a) * d, v: Math.sin(a) * d, h: bush ? 9 + rng(40 + i) * 7 : 28 + rng(40 + i) * 38, pine, k: i, bush });
    }
    trees.sort((a, b) => (a.u + a.v) - (b.u + b.v));
    const blobs = [];   // {x, y, depth, r, col, kind}
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    const shadows = [];
    for (const t of trees) {
      const base = proj([t.u, t.v, 0]), dep = t.u + t.v;
      if (t.pine) {
        const w = t.h * 0.34; blobs.push({ kind: "pine", x: base[0], y: base[1], h: t.h * 1.15, w, depth: dep, col: PINE[season] });
        x0 = Math.min(x0, base[0] - w); x1 = Math.max(x1, base[0] + w); y0 = Math.min(y0, base[1] - t.h * 1.15); y1 = Math.max(y1, base[1] + 2);
        shadows.push({ pine: true, u: t.u, v: t.v, h: t.h * 1.15, w });
      } else {
        const pal = LEAF[season], col = pal[Math.floor(rng(50 + t.k) * pal.length)], nb = t.bush ? 2 + Math.floor(rng(60 + t.k) * 2) : 5 + Math.floor(rng(60 + t.k) * 3), R = t.h * (t.bush ? 0.5 : 0.36);
        if (!t.bush) blobs.push({ kind: "trunk", x: base[0], y: base[1], h: t.h * 0.5, depth: dep - 0.5 });
        for (let j = 0; j < nb; j++) {
          const aa = rng(70 + t.k * 9 + j) * Math.PI * 2, dd = j === 0 ? 0 : R * (0.5 + rng(95 + j) * 0.35), zz = t.bush ? R * (0.7 + rng(90 + j) * 0.3) : t.h * 0.56 + (j === 0 ? R * 0.25 : rng(90 + j) * R * 0.6 - R * 0.2);
          const cu = t.u + Math.cos(aa) * dd, cv = t.v + Math.sin(aa) * dd, r = R * (j === 0 ? 1 : 0.62 + rng(80 + j) * 0.3), q = proj([cu, cv, zz]);
          blobs.push({ kind: "blob", x: q[0], y: q[1], r, depth: cu + cv + zz, col, blossom: season === "spring" && rng(5 + t.k) < 0.3, bare: season === "winter" });
          x0 = Math.min(x0, q[0] - r); x1 = Math.max(x1, q[0] + r); y0 = Math.min(y0, q[1] - r); y1 = Math.max(y1, q[1] + r);
          shadows.push({ u: cu, v: cv, z: zz, r });
        }
        y1 = Math.max(y1, base[1] + 2);
      }
    }
    // painted trees: each one a generated sprite standing on its root, nearest drawn last
    const IM = key === "winter" ? TEX.imgW : TEX.img, IMW = dual ? TEX.imgW : null, full = (I) => I && I.broad && I.broad.length > 0 && I.spruce.length > 0 && I.bush.length > 0;
    const useImg = TEX.ready && full(IM) && (!dual || full(IMW));
    const placed = [];
    if (useImg) for (const t of trees) {
      const base = proj([t.u, t.v, 0]);
      const sq = t.pine ? 1 : t.bush ? 0.78 + 0.55 * rng(160 + t.k) : 0.88 + 0.26 * rng(160 + t.k);   // squat and spreading or tall and narrow: the same painting stretched, so no two shrubs share a shape
      const pick = (I) => {
        const set = t.pine ? I.spruce : t.bush ? I.bush : (rng(120 + t.k) < 0.28 && I.birch.length ? I.birch : I.broad);
        const im = set[Math.floor(rng(130 + t.k) * set.length)], H = (t.pine ? t.h * 1.25 : t.bush ? t.h * 1.6 : t.h * 1.3) * (t.bush ? 1.12 - 0.3 * (sq - 0.78) : 1), Wd = H * im.width / im.height * sq;
        x0 = Math.min(x0, base[0] - Wd / 2); x1 = Math.max(x1, base[0] + Wd / 2); y0 = Math.min(y0, base[1] - H); y1 = Math.max(y1, base[1] + 2);
        return { im, x: base[0] - Wd / 2, y: base[1] - H * 0.98, w: Wd, h: H };
      };
      placed.push({ ...pick(IM), bare: dual ? pick(IMW) : null, pine: t.pine, bush: t.bush, k: t.k, vb: rng(140 + t.k), vh: rng(150 + t.k), vt: rng(170 + t.k), bloom: !t.pine && !t.bush && rng(5 + t.k) < 0.3 });
    }
    x0 = Math.floor(x0) - 2; y0 = Math.floor(y0) - 2; x1 = Math.ceil(x1) + 2; y1 = Math.ceil(y1) + 2;
    if (useImg && key !== "winter") { x0 -= 7; x1 += 7; y1 += 3; }   // room for the undergrowth round the feet
    let c, w, h;
    if (useImg) {
      w = x1 - x0; h = y1 - y0; c = document.createElement("canvas"); c.width = w * OUT; c.height = h * OUT;
      const g = c.getContext("2d"); g.imageSmoothingQuality = "high";
      // ---- the turn of the season on a tree. Into and out of winter each tree is its bare winter painting with its leaves laid
      // over it in clumps: a few buds, then more, then nearly the whole crown (or the other way about, browning as they go);
      // a spruce takes its snow, or loses it, by degrees. Between the other seasons the leaves change colour, each tree at its own pace
      const out = dual && SI.from === "winter", into = dual && SI.to === "winter";
      const FP = (sn, p, vb, vh) => sn === "winter" ? [0, 0.9, (p.pine ? 0.97 : 1) + vb * 0.6] : sn === "autumn" ? [-32 + vh, 1.25, 0.98 + vb] : sn === "spring" ? [6 + vh, 0.95, 0.92 + vb] : [8 + vh, p.bush ? 0.86 : 0.8, (p.bush ? 0.92 : 0.84) + vb];
      const FS = (a) => `hue-rotate(${a[0].toFixed(1)}deg) saturate(${a[1].toFixed(3)}) brightness(${a[2].toFixed(3)})`, c01 = (v) => Math.max(0, Math.min(1, v));
      const scratch = TURN || season === "spring" || season === "autumn" ? document.createElement("canvas") : null, sg = scratch && scratch.getContext("2d");
      const stamp = (r, paint) => {   // one layer of one tree, made apart (so it can be cut to clumps, or painted only where the tree is) and then set in its place
        const W = Math.max(1, Math.ceil(r.w * OUT)), H = Math.max(1, Math.ceil(r.h * OUT)); scratch.width = W; scratch.height = H; sg.imageSmoothingQuality = "high";
        paint(sg, W, H); sg.filter = "none"; sg.globalAlpha = 1; sg.globalCompositeOperation = "source-over";
        g.drawImage(scratch, (r.x - x0) * OUT, (r.y - y0) * OUT);
      };
      const clumps = (cx, d, p) => {   // keep only clumps of what is drawn: d of it, each tree's own
        cx.filter = "none"; cx.globalCompositeOperation = "destination-in"; const pat = cx.createPattern(speckle(d), "repeat");
        pat.setTransform(new DOMMatrix().scaleSelf(OUT * 0.42).translateSelf(-p.vb * 90, -p.vh * 70)); cx.fillStyle = pat; cx.fillRect(0, 0, cx.canvas.width, cx.canvas.height); cx.globalCompositeOperation = "source-over";
      };
      const flowers = (cx, W, H, p, amt) => {   // blossom over the crown: white, or pink
        const FL = rng(180 + p.k) < 0.5 ? [248, 240, 238] : [244, 196, 212]; cx.filter = "none"; cx.globalCompositeOperation = "source-atop";
        for (let q = 0, nq = Math.round(150 * amt); q < nq; q++) {
          cx.fillStyle = `rgba(${FL[0]},${FL[1]},${FL[2]},${0.6 + 0.35 * rng(900 + q + p.k * 7)})`;
          cx.beginPath(); cx.arc(rng(1100 + q * 3 + p.k) * W, rng(1300 + q * 5 + p.k) * H * 0.7, (0.5 + 0.55 * rng(1500 + q)) * OUT, 0, Math.PI * 2); cx.fill();
        }
        cx.globalCompositeOperation = "source-over";
      };
      const bloomK = !TURN ? (season === "spring" ? 1 : 0) : out ? [0, 0, 0.45][kd] : SI.from === "spring" ? [0.6, 0.3, 0.1][kd] : 0;
      const fallK = !TURN ? (season === "autumn" ? 0.8 : 0) : SI.to === "autumn" ? [0.12, 0.4, 0.65][kd] : into ? [1, 0.7, 0.3][kd] : 0;
      if (fallK > 0) placed.forEach((p, pi) => {   // fallen leaves lying under the broadleaf trees
        if (p.pine || p.bush) return;
        const bx = p.x + p.w / 2 - x0, by = p.y + p.h * 0.98 - y0, LC = LEAF.autumn;
        for (let q = 0, nq = Math.round(46 * fallK); q < nq; q++) {
          const a = rng(2000 + pi * 53 + q) * 6.283, d = Math.sqrt(rng(2100 + pi * 53 + q)), lc = LC[Math.floor(rng(2200 + pi * 53 + q) * LC.length)];
          g.fillStyle = `rgba(${lc[0]},${lc[1]},${lc[2]},0.85)`; g.beginPath(); g.ellipse((bx + Math.cos(a) * d * (p.w * 0.42 + 3)) * OUT, (by - 0.6 + Math.sin(a) * d * 3.4) * OUT, 0.75 * OUT, 0.42 * OUT, a, 0, 6.3); g.fill();
        }
      });
      // each plant its own shade: a bush may be a pale hazel or a dark box, a broadleaf yellower or bluer, so no two read as one stamp
      for (const p of placed) {
        // a spruce's painting is dark by nature: lifted a little, each its own shade, so the conifers read as trees and not holes
        const vb = p.pine ? 0.13 + (p.vb - 0.5) * 0.1 : (p.vb - 0.5) * (p.bush ? 0.2 : 0.12), vh = p.pine ? (p.vh - 0.5) * 8 : (p.vh - 0.5) * (p.bush ? 26 : 16);
        const plain = season === "winter" ? `saturate(0.9) brightness(${(p.pine ? 0.97 : 1) + vb * 0.6})` : season === "autumn" ? `hue-rotate(${-32 + vh}deg) saturate(1.25) brightness(${0.98 + vb})` : season === "spring" ? `saturate(0.95) brightness(${0.92 + vb}) hue-rotate(${6 + vh}deg)` : `saturate(${p.bush ? 0.86 : 0.8}) brightness(${(p.bush ? 0.92 : 0.84) + vb}) hue-rotate(${8 + vh}deg)`;
        const bloom = p.bloom && bloomK > 0;
        if (!TURN) {
          if (bloom) stamp(p, (cx, W, H) => { cx.filter = plain; cx.drawImage(p.im, 0, 0, W, H); flowers(cx, W, H, p, bloomK); });
          else { g.filter = plain; g.drawImage(p.im, (p.x - x0) * OUT, (p.y - y0) * OUT, p.w * OUT, p.h * OUT); g.filter = "none"; }
        } else if (!dual) {   // spring to summer, summer to autumn: the same crown, its colour turning (some trees early, some late)
          const tt = ((u) => u * u * (3 - 2 * u))(c01(SI.t + (p.vt - 0.5) * (SI.to === "autumn" ? 0.5 : 0.25))), A = FP(SI.from, p, vb, vh), B = FP(SI.to, p, vb, vh), F = FS(A.map((v, i) => v + (B[i] - v) * tt));
          if (bloom) stamp(p, (cx, W, H) => { cx.filter = F; cx.drawImage(p.im, 0, 0, W, H); flowers(cx, W, H, p, bloomK); });
          else { g.filter = F; g.drawImage(p.im, (p.x - x0) * OUT, (p.y - y0) * OUT, p.w * OUT, p.h * OUT); g.filter = "none"; }
        } else {
          const b = p.bare, WF = FS(FP("winter", p, vb, vh)), LF0 = FP(SI.land, p, vb, vh);
          if (p.pine) {   // the spruce in leaf all year: the snow on its boughs comes and goes
            const sn = c01(SI.tsnow + (p.vt - 0.5) * 0.24);
            stamp(p, (cx, W, H) => { cx.filter = FS(LF0); cx.drawImage(p.im, 0, 0, W, H); cx.globalCompositeOperation = "source-atop"; cx.globalAlpha = sn; cx.filter = WF; cx.drawImage(b.im, 0, 0, W, H); });
            continue;
          }
          // how much of the crown is in leaf, and the leaves' colour: young and yellow-green in the first days of spring, brown and dull as the last of them hang on into the snow
          const d = c01((out ? [0.13, 0.4, 0.76] : [0.55, 0.26, 0.08])[kd] + (p.vt - 0.5) * 0.2);
          const LF = out ? [LF0[0] - 16 * (1 - SI.t), LF0[1] * (1 + 0.25 * (1 - SI.t)), LF0[2] * (1 + 0.22 * (1 - SI.t))] : [LF0[0] - 4 * SI.t, LF0[1] * (1 - 0.5 * SI.t), LF0[2] * (1 - 0.22 * SI.t)];
          if (p.bush && SI.tsnow < 0.25) stamp(p, (cx, W, H) => { cx.filter = "saturate(0.3) brightness(0.42)"; cx.drawImage(p.im, 0, 0, W, H); clumps(cx, 0.78, { vb: p.vh, vh: p.vb }); });   // (a bush without its cap of snow: its own twigs, dark)
          else { g.filter = WF; g.drawImage(b.im, (b.x - x0) * OUT, (b.y - y0) * OUT, b.w * OUT, b.h * OUT); g.filter = "none"; }
          if (d > 0.02) stamp(p, (cx, W, H) => { cx.filter = FS(LF); cx.drawImage(p.im, 0, 0, W, H); clumps(cx, d, p); if (bloom) flowers(cx, W, H, p, bloomK); });
        }
      }
      g.filter = "none";
      if (bush && (season === "summer" || season === "spring") && (!dual || SI.day === 3) && rng(300) < 0.3) {   // a flowering shrub: elder, dog rose, broom or lilac, in bloom over its outer leaves
        const FL = [[238, 236, 222], [236, 172, 196], [240, 208, 88], [196, 156, 222]][Math.floor(rng(301) * 4)];
        g.globalCompositeOperation = "source-atop";
        for (let k = 0; k < 70; k++) {
          const fx = rng(400 + k), fy = rng(500 + k), px = fx * w, py = fy * h * 0.85;
          g.fillStyle = `rgba(${FL[0]},${FL[1]},${FL[2]},${0.55 + 0.4 * rng(600 + k)})`;
          g.beginPath(); g.arc(px * OUT, py * OUT, (0.55 + 0.5 * rng(700 + k)) * OUT, 0, Math.PI * 2); g.fill();
        }
        g.globalCompositeOperation = "source-over";
      }
      if (dual ? SI.tsnow < 0.5 : season !== "winter") {   // undergrowth at every foot: fern fronds and tufts of rank grass, so nothing stands on bare lawn
        const G1 = dual && !(out && SI.day === 3) ? [[92, 80, 52], [122, 108, 72], [146, 132, 92]] : season === "autumn" ? [[104, 84, 42], [150, 120, 60], [176, 140, 70]] : [[50, 70, 34], [76, 96, 46], [104, 114, 60]];   // (dead and dull where the snow has lain, or is coming)
        g.lineCap = "round";
        placed.forEach((p, pi) => {
          const bx = p.x + p.w / 2 - x0, by = p.y + p.h * 0.98 - y0, nT = p.bush ? 2 + Math.floor(rng(800 + pi) * 2) : 3 + Math.floor(rng(800 + pi) * 3);
          for (let k = 0; k < nT; k++) {
            const ox = bx + (rng(810 + pi * 13 + k) - 0.5) * (p.w * (p.bush ? 1.1 : 0.7) + 8), oy = by - 0.5 + rng(820 + pi * 13 + k) * 3.4, fern = rng(830 + pi * 13 + k) < 0.45, sz = (fern ? 3.6 : 3.4) + rng(840 + pi * 13 + k) * 2.6;
            const nb = fern ? 7 : 9;
            for (let b = 0; b < nb; b++) {
              const a = -Math.PI / 2 + (b / (nb - 1) - 0.5) * (fern ? 2.0 : 1.1) + (rng(850 + b + k * 9 + pi) - 0.5) * 0.3, l = sz * (fern ? 0.7 + 0.3 * Math.cos((b / (nb - 1) - 0.5) * 2.4) : 0.6 + 0.4 * rng(860 + b + k * 9));
              g.strokeStyle = `rgb(${G1[(b + k) % 3].join(",")})`; g.globalAlpha = 0.85; g.lineWidth = (fern ? 0.8 : 0.45) * OUT;
              g.beginPath(); g.moveTo(ox * OUT, oy * OUT);
              g.quadraticCurveTo((ox + Math.cos(a) * l * 0.6) * OUT, (oy + Math.sin(a) * l * 0.75) * OUT, (ox + Math.cos(a) * l + (fern ? Math.cos(a) * 0.6 : 0)) * OUT, (oy + Math.sin(a) * l * (fern ? 0.8 : 1) + (fern ? 0.4 : 0)) * OUT);
              g.stroke();
            }
          }
        });
        g.globalAlpha = 1;
      }
    } else {
    const S = OUT * SS, W = (x1 - x0) * S, H = (y1 - y0) * S, zb = new Float32Array(W * H).fill(-1e9), cb = new Float32Array(W * H * 3), ab = new Uint8Array(W * H);
    const put = (px, py, depth, col) => { const i = py * W + px; if (depth <= zb[i]) return; zb[i] = depth; cb[i * 3] = col[0]; cb[i * 3 + 1] = col[1]; cb[i * 3 + 2] = col[2]; ab[i] = 1; };
    const winter = season === "winter";
    for (const b of blobs) {
      if (b.kind === "trunk") {
        const tw = 1.6;
        for (let py = Math.floor((b.y - b.h - y0) * S); py < (b.y - y0) * S; py++) for (let px = Math.floor((b.x - tw - x0) * S); px < (b.x + tw - x0) * S; px++) {
          const fx = ((px / S + x0) - (b.x - tw)) / (2 * tw);
          put(px, py, b.depth + (1 - Math.abs(fx - 0.5) * 2) * 2, mul([76, 68, 56], 0.6 + 0.45 * (1 - fx)));
        }
        continue;
      }
      if (b.kind === "pine") {
        const tiers = 6;
        for (let py = Math.floor((b.y - b.h - y0) * S); py < (b.y - y0) * S; py++) {
          const Y = py / S + y0, h = b.y - Y, fr = h / b.h;
          if (fr < 0.08) { for (let px = Math.floor((b.x - 1.4 - x0) * S); px < (b.x + 1.4 - x0) * S; px++) put(px, py, b.depth, [70, 54, 40]); continue; }
          const ti = Math.min(tiers - 1, Math.floor((fr - 0.08) / 0.92 * tiers)), tf = ((fr - 0.08) / 0.92 * tiers) - ti;
          const half = b.w * 0.82 * (1 - (ti / tiers) * 0.7) * (1 - tf * 0.7) * (0.84 + 0.16 * vn(Y * 1.3, ti));
          for (let px = Math.floor((b.x - half - x0) * S); px < (b.x + half - x0) * S; px++) {
            const X = px / S + x0, fx = (X - b.x) / Math.max(1, half);
            if (Math.abs(fx) > 0.72 && vn(X * 1.4, Y * 2.2) < (Math.abs(fx) - 0.72) * 3) continue;   // ragged tips of the branches
            const nl = 0.5 - fx * 0.5 + (1 - tf) * -0.12, needles = 0.7 + 0.45 * vn(X * 1.3, Y * 1.9) * vn(X * 0.5 + 3, Y * 0.7);
            let col = mul(b.col, (0.62 + 0.7 * Math.max(0, nl)) * needles);
            if (tf < 0.18) col = mul(col, 0.72);                                                  // shade under each tier
            if (winter && tf > 0.45 && vn(X * 0.8, Y * 0.8) > 0.35 && fx < 0.4) col = mul(C.snow, 0.9 + 0.1 * (0.5 - fx * 0.3));
            put(px, py, b.depth + (1 - Math.abs(fx)) * half * 0.6, col);
          }
        }
        continue;
      }
      // a leafy blob: shaded as a lumpy sphere, its leaves in small clumps
      for (let py = Math.floor((b.y - b.r - y0) * S); py < (b.y + b.r - y0) * S; py++) for (let px = Math.floor((b.x - b.r - x0) * S); px < (b.x + b.r - x0) * S; px++) {
        const X = px / S + x0, Y = py / S + y0, dx = (X - b.x) / b.r, dy = (Y - b.y) / b.r, d2 = dx * dx + dy * dy;
        const lump = 0.78 + 0.18 * vn(X / 3.2 + b.r, Y / 3.2) + 0.1 * vn(X / 1.3, Y / 1.3) + 0.1 * (vn(X / 0.6, Y / 0.6) - 0.5);   // a ragged, leafy outline
        if (d2 > lump * lump) continue;
        if (b.bare && vn(X / 1.4, Y / 1.4) < 0.52) continue;                                       // bare winter crowns: twigs and gaps
        const nz = Math.sqrt(Math.max(0, 1 - d2));
        // leaf clusters: a jittered cell pattern, each cell a small lit dome; gaps between them fall into deep shade
        const cs = Math.max(4, b.r * (0.42 + 0.14 * ((b.r * 7.3) % 1))), gx = X / cs + b.r, gy = Y / cs, ix = Math.floor(gx), iy = Math.floor(gy);
        let d1 = 9, ox = 0, oy = 0, hc = 0;
        for (let j = -1; j <= 1; j++) for (let k = -1; k <= 1; k++) {
          const cx = ix + k, cy = iy + j, fx = cx + 0.1 + 0.8 * hash(cx, cy + 41), fy = cy + 0.1 + 0.8 * hash(cy - 17, cx), dd = ((gx - fx) ** 2 + (gy - fy) ** 2) / (0.7 + 0.6 * hash(cx + 5, cy + 9));
          if (dd < d1) { d1 = dd; ox = gx - fx; oy = gy - fy; hc = hash(cx * 13, cy * 7); }
        }
        const cr = 0.74, cd = Math.sqrt(d1) / cr, cz = Math.sqrt(Math.max(0, 1 - Math.min(1, cd * cd)));
        const n2 = nrm([dx * 0.8 + (ox / cr) * 0.45, dy * 0.8 + (oy / cr) * 0.45, nz * 0.7 + cz * 0.4]);
        let lk = 0.24 + 1.06 * Math.max(0, dot(n2, LS));
        lk *= 0.78 + 0.22 * vn(X / 9 + b.r, Y / 9);                                              // broad light and dark masses in the crown
        if (cd > 0.9) lk *= 0.78 + 0.12 * nz;                                                     // soft hollows between the clumps
        const lf = vn(X / 0.85 + b.r, Y / 0.85), lf2 = vn(X / 2.1, Y / 1.6 + b.r);                 // single leaves and little sprays of them
        lk *= 0.8 + 0.34 * lf;
        if (lf2 < 0.26) lk *= 0.62;                                                               // dark holes into the crown
        lk *= 0.56 + 0.44 * Math.max(0, 1 - Math.max(0, dy) * 1.25);                              // the underside in its own shade
        const bc = mix(b.col, hc < 0.5 ? mul(b.col, 0.82) : [b.col[0] * 1.12, b.col[1] * 1.08, b.col[2] * 0.86], Math.abs(hc - 0.5) * 0.7);   // each cluster its own tint
        let col = lk > 1 ? mix(bc, [168, 176, 100], Math.min(0.35, (lk - 1) * 1.0)) : mul(bc, lk);
        if (lk > 1) col = mul(col, 1 + (lk - 1) * 0.2);
        if (b.blossom && vn(X * 1.3, Y * 1.3) > 0.68) col = mul([236, 210, 214], 0.75 + 0.3 * lk);
        if (b.bare && dy < -0.25 && vn(X, Y) > 0.5) col = mul(C.snow, 0.92);
        put(px, py, b.depth + nz * b.r, col);
      }
    }
    w = x1 - x0; h = y1 - y0; c = document.createElement("canvas"); c.width = w * OUT; c.height = h * OUT;
    const g = c.getContext("2d"), im = g.createImageData(c.width, c.height), pxs = im.data;
    for (let y = 0; y < c.height; y++) for (let x = 0; x < c.width; x++) {
      let r = 0, gg = 0, bb = 0, k = 0;
      for (let j = 0; j < SS; j++) for (let q = 0; q < SS; q++) { const i = (y * SS + j) * W + (x * SS + q); if (ab[i]) { r += cb[i * 3]; gg += cb[i * 3 + 1]; bb += cb[i * 3 + 2]; k++; } }
      if (!k) continue;
      const o = (y * c.width + x) * 4; pxs[o] = r / k; pxs[o + 1] = gg / k; pxs[o + 2] = bb / k; pxs[o + 3] = Math.round(255 * k / (SS * SS));
    }
    g.putImageData(im, 0, 0);
    }
    // shadows on the ground. A mirrored grove (drawn flipped) needs its own shadow, not a mirrored one: mirroring
    // the picture swaps u and v, so the shadow is cast again from the swapped positions and still falls away from the sun.
    const OUT0 = OUT, shade = (swap, groundSun = ground) => { const OUT = OUT0;
      const UV2 = (u, v) => swap ? [v, u] : [u, v];
      const ground = (p) => { const q = groundSun(p); return [p[0] + (q[0] - p[0]) * 0.72, p[1] + (q[1] - p[1]) * 0.72, 0]; };   // trees cast a little shorter, so crown and trunk stay joined
      let sx0 = Infinity, sy0 = Infinity, sx1 = -Infinity, sy1 = -Infinity; const sh = [];
      const grow = (p, r) => { sx0 = Math.min(sx0, p[0] - r); sx1 = Math.max(sx1, p[0] + r); sy0 = Math.min(sy0, p[1] - r); sy1 = Math.max(sy1, p[1] + r); };
      for (const s of shadows) {
        const [u, v] = UV2(s.u, s.v);
        if (s.pine) { const a = proj([u, v, 0]), tip = proj(ground([u, v, s.h])), mid = proj(ground([u, v, s.h * 0.15])); sh.push({ tri: [[a[0] - s.w * 0.5, a[1]], [mid[0] - s.w * 0.4, mid[1] + s.w * 0.25], tip, [mid[0] + s.w * 0.4, mid[1] - s.w * 0.1], [a[0] + s.w * 0.5, a[1]]] }); grow(a, s.w); grow(tip, s.w); }
        else { const q = proj(ground([u, v, s.z])); sh.push({ x: q[0], y: q[1], rx: s.r * 1.05, ry: s.r * 0.62 }); grow(q, s.r * 1.1); }
      }
      for (const t of trees) {   // the trunk's own shadow, joining the crown's shadow to the foot of the tree
        const [u, v] = UV2(t.u, t.v), a = proj([u, v, 0]);
        sh.push({ x: a[0], y: a[1], rx: 5, ry: 2.5 });
        if (!t.pine && !t.bush) { const top = proj(ground([u, v, t.h * 0.52])), wd = 2.2; sh.push({ tri: [[a[0] - wd, a[1] - wd * 0.5], [a[0] + wd, a[1] + wd * 0.5], [top[0] + wd * 1.6, top[1] + wd], [top[0] - wd * 1.6, top[1] - wd]] }); grow(top, 4); }
      }
      const bx0 = swap ? -x1 : x0, bx1 = swap ? -x0 : x1;
      sx0 = Math.floor(Math.min(sx0, bx0)) - 6; sy0 = Math.floor(Math.min(sy0, y0)) - 6; sx1 = Math.ceil(Math.max(sx1, bx1)) + 6; sy1 = Math.ceil(Math.max(sy1, y1)) + 6;
      const sc = document.createElement("canvas"); sc.width = (sx1 - sx0) * OUT; sc.height = (sy1 - sy0) * OUT;
      const sg = sc.getContext("2d"); sg.filter = `blur(${OUT * 1.6}px)`; sg.fillStyle = "#182528"; sg.beginPath();
      for (const s of sh) {
        if (s.tri) { s.tri.forEach((p, i) => { const X = (p[0] - sx0) * OUT, Y = (p[1] - sy0) * OUT; if (i) sg.lineTo(X, Y); else sg.moveTo(X, Y); }); sg.closePath(); }
        else { sg.moveTo((s.x + s.rx - sx0) * OUT, (s.y - sy0) * OUT); sg.ellipse((s.x - sx0) * OUT, (s.y - sy0) * OUT, s.rx * OUT, s.ry * OUT, -0.12, 0, Math.PI * 2); }
      }
      sg.fill("nonzero");
      {   // each tree's shadow is densest under the crown and opens up towards its tip
        const bases = sh.filter((q) => !q.tri); let bxs = 0, bys = 0; for (const q of bases) { bxs += q.x; bys += q.y; }
        const bx = ((bases.length ? bxs / bases.length : 0) - sx0) * OUT, by = ((bases.length ? bys / bases.length : 0) - sy0) * OUT, far = Math.hypot(sc.width, sc.height);
        const fade = sg.createRadialGradient(bx, by, 0, bx, by, far * 0.7);
        fade.addColorStop(0, "rgba(0,0,0,1)"); fade.addColorStop(0.35, "rgba(0,0,0,0.92)"); fade.addColorStop(1, "rgba(0,0,0,0.55)");
        sg.filter = "none"; sg.globalCompositeOperation = "destination-in"; sg.fillStyle = fade; sg.fillRect(0, 0, sc.width, sc.height); sg.globalCompositeOperation = "source-over";
      }
      return { shadow: sc, sox: sx0, soy: sy0, sw: sx1 - sx0, sh: sy1 - sy0 };
    };
    const S0 = shade(false), S1 = shade(true);
    S0.cast = sunCast((gs) => shade(false, gs), S0); S1.cast = sunCast((gs) => shade(true, gs), S1);
    const crowns = trees.filter((t) => !t.pine && !t.bush).map((t) => { const q = proj([t.u, t.v, t.h * 0.62]), b = proj([t.u, t.v, 0]); return { x: q[0], y: q[1], r: t.h * 0.34, gy: b[1] }; });   // where leaves can fall from (broadleaf crowns, and the ground under each)
    return { c, ox: x0, oy: y0, w, h, ...S0, flipShadow: S1, crowns };
  }

  // ---------------------------------------------------------------- walls, towers, mill bodies
  const UV = (p) => [p.y + p.x / 2, p.y - p.x / 2];   // screen point on the ground -> (u, v)
  function wallModel(pa, pb, kind) {
    // built from the segment's start, so every equal segment of a wall shares one sprite
    const m = new Model(Math.round((pb.x - pa.x) * 3 + (pb.y - pa.y))), A = [0, 0], B = UV({ x: pb.x - pa.x, y: pb.y - pa.y }), du = B[0] - A[0], dv = B[1] - A[1], L = Math.hypot(du, dv) || 1;
    const ex = [du / L, dv / L], nx = [-dv / L, du / L], T = kind === "wood" ? 2.2 : kind === "fort" ? 4.6 : 3.4, Hh = kind === "wood" ? 20 : kind === "fort" ? 33 : 24;   // (a fortress wall: higher, thicker, darker stone)
    const quad = (s0, s1, o0, o1, z0, z1, mat, top, dec) => {
      const P = (s, o, z) => [A[0] + ex[0] * s + nx[0] * o, A[1] + ex[1] * s + nx[1] * o, z], c = P((s0 + s1) / 2, (o0 + o1) / 2, (z0 + z1) / 2);
      m.face([P(s0, o0, z0), P(s1, o0, z0), P(s1, o0, z1), P(s0, o0, z1)], mat, c, { zb: z0, eave: false, dec });
      m.face([P(s0, o1, z0), P(s1, o1, z0), P(s1, o1, z1), P(s0, o1, z1)], mat, c, { zb: z0, eave: false, dec });
      m.face([P(s0, o0, z0), P(s0, o1, z0), P(s0, o1, z1), P(s0, o0, z1)], mat, c, { zb: z0, eave: false });
      m.face([P(s1, o0, z0), P(s1, o1, z0), P(s1, o1, z1), P(s1, o0, z1)], mat, c, { zb: z0, eave: false });
      if (top) m.face([P(s0, o0, z1), P(s1, o0, z1), P(s1, o1, z1), P(s0, o1, z1)], top, c);
    };
    if (kind === "wood") {   // a palisade: sharpened logs side by side, with a rail behind
      for (let s = 0; s < L - 0.5; s += 3) {
        const s1 = Math.min(L, s + 2.8), h = Hh - 2 + hash(Math.round(s), 7) * 3, P = (ss, o, z) => [A[0] + ex[0] * ss + nx[0] * o, A[1] + ex[1] * ss + nx[1] * o, z];
        const bark = mul([126, 97, 66], 0.86 + 0.3 * hash(Math.round(s), 5)), cut = { k: "flat", c: mul([168, 136, 94], 0.88 + 0.2 * hash(Math.round(s), 6)) };   // each stake a trunk of its own: round, barked, its point hewn pale
        quad(s, s1, -T / 2, T / 2, 0, h, { k: "stake", c: bark }, null);
        const c = P((s + s1) / 2, 0, h), tip = P((s + s1) / 2, 0, h + 3.5);
        m.face([P(s, -T / 2, h), P(s1, -T / 2, h), tip], cut, c, { nosnow: true });
        m.face([P(s, T / 2, h), P(s1, T / 2, h), tip], cut, c, { nosnow: true });
        m.face([P(s, -T / 2, h), P(s, T / 2, h), tip], cut, c, { nosnow: true });
        m.face([P(s1, -T / 2, h), P(s1, T / 2, h), tip], cut, c, { nosnow: true });
      }
      for (const z of [Hh * 0.3, Hh * 0.7]) quad(0, L, -T / 2 - 0.45, T / 2 + 0.45, z, z + 1.1, { k: "flat", c: [74, 56, 40] }, { k: "flat", c: [96, 74, 52] });   // the rails the stakes are pinned to, outside and in
    } else {   // stone curtain wall with a walkway and merlons
      // weathered ashlar in a warm grey, a sloping plinth at the foot, a dripstone under the battlements, arrow slits and the odd buttress
      const sc = kind === "fort" ? mix([122, 118, 110], [132, 124, 110], hash(Math.round(L), 3)) : mix([150, 142, 126], [158, 146, 122], hash(Math.round(L), 3)), st = { k: "stone", c: sc }, dk = { k: "stone", c: mul(sc, 0.78) };
      const slits = L > 8 ? [{ k: "slit", s: L / 2 - 0.9, t: Hh - 12, w: 1.8, h: 6.5 }] : [];
      quad(0, L, -T, T, 0, Hh, st, { k: "stone", c: C.dstone }, slits);
      quad(0, L, -T - 2, T + 2, 0, 3.2, dk, { k: "stone", c: mul(sc, 0.72) });            // the plinth, stepped out
      quad(0, L, -T - 1, T + 1, 3.2, 5, dk, { k: "stone", c: mul(sc, 0.8) });
      quad(0, L, -T - 0.9, T + 0.9, Hh - 1.6, Hh, dk, { k: "stone", c: C.dstone });          // the dripstone course
      for (const sd of [-1, 1]) quad(0, 3, sd > 0 ? T : -T - 2.2, sd > 0 ? T + 2.2 : -T, 0, Hh - 4, st, { k: "stone", c: mul(sc, 0.9) });   // a pilaster buttress at every joint, both faces
      for (let s = 1; s < L - 2; s += 6) quad(s, Math.min(L, s + 3.2), -T, -T + 1.6, Hh, Hh + 4.5, st, { k: "stone", c: mul(sc, 1.04) });
      for (let s = 1; s < L - 2; s += 6) quad(s, Math.min(L, s + 3.2), T - 1.6, T, Hh, Hh + 4.5, st, { k: "stone", c: mul(sc, 1.04) });
    }
    return m;
  }
  function towerModel(kind, tall) {
    const m = new Model(tall === 2 ? 73 : tall ? 71 : 72);
    if (kind === "wood") {   // a watchtower: four posts, a planked room, a roof
      // a lookout on four raking legs, cross-braced; a jettied platform with a boarded breastwork, open above it under a thatched cap; a ladder up one side
      const r = 7, top = tall ? 36 : 28, fl = top - 10, LG = { k: "flat", c: [112, 86, 58] }, BR = { k: "flat", c: [88, 66, 46] }, PL = { k: "planks", c: [128, 100, 68] }, DK = { k: "planks", c: [92, 72, 52] };
      const ft = r - 0.6, hd = r - 2.4, legs = [[-1, -1], [1, -1], [-1, 1], [1, 1]];
      for (const [a, b] of legs) limb(m, [a * ft, b * ft, 0], [a * hd, b * hd, fl], 2.2, LG, 1.9);
      const at = (a, b, z) => { const k = ft + (hd - ft) * z / fl; return [a * k, b * k, z]; };
      for (const [p, q] of [[[1, -1], [1, 1]], [[-1, 1], [1, 1]], [[-1, -1], [1, -1]], [[-1, -1], [-1, 1]]]) {   // a rail at mid height all round, and a saltire on each side
        limb(m, at(...p, fl * 0.5), at(...q, fl * 0.5), 1.1, BR);
        limb(m, at(...p, 1.5), at(...q, fl * 0.5 - 0.6), 0.9, BR); limb(m, at(...q, fl * 0.5 + 0.6), at(...p, fl - 1), 0.9, BR);
      }
      const R = r + 1;
      for (let k = -1; k <= 1; k++) { m.sbox(k * 5 - 0.6, k * 5 + 0.6, -R - 0.9, R + 0.9, fl - 1.5, fl - 0.3, BR, { k: "flat", c: [124, 98, 68] }); }   // joists, their ends showing under the platform
      m.box(-R, R, -R, R, fl - 0.3, fl + 0.5, DK, { top: { k: "flat", c: [70, 56, 42] }, eave: false });
      const bw = fl + 5.2, W = { top: { k: "flat", c: [146, 118, 82] }, eave: false, zb: fl };
      m.box(-R, R, -R, -R + 0.8, fl + 0.5, bw, DK, W); m.box(-R, -R + 0.8, -R, R, fl + 0.5, bw, DK, W);       // the breastwork: the far sides seen from within, the near ones from without
      m.box(-R, R, R - 0.8, R, fl + 0.5, bw, PL, W); m.box(R - 0.8, R, -R, R, fl + 0.5, bw, PL, W);
      for (const [a, b] of legs) m.sbox(a * (R - 0.6) - 0.6, a * (R - 0.6) + 0.6, b * (R - 0.6) - 0.6, b * (R - 0.6) + 0.6, fl + 0.5, top + 0.4, BR, null);
      m.pyramid(-R, R, -R, R, top, 12, { k: "thatch" }, 2.5);   // (thatched, as it was: the pale cap is what picks the towers out along a dark palisade)
      for (const du of [-1.6, 1.6]) limb(m, [du - 2.5, R + 3.2, 0], [du - 2.5, R + 0.5, fl + 0.4], 0.6, BR);                                // the ladder
      for (let z = 2.2; z < fl; z += 2.6) m.sbox(-4.1, -0.9, R + 3.2 - 2.7 * z / fl - 0.2, R + 3.2 - 2.7 * z / fl + 0.2, z, z + 0.45, BR, null);
    } else if (tall === 2) {   // a great tower: round, its fighting top corbelled out and crenellated
      crownTower(m, 0, 0, 8.6, 0, 56, { k: "stone", c: [156, 149, 133] }, 0);
    } else {   // a round stone tower with a conical roof
      const r = 8.5, top = tall ? 46 : 36, sc = [150, 142, 126];
      m.prism(0, 0, r + 1.8, r + 0.2, 0, 6, 12, { k: "stone", c: mul(sc, 0.82) });             // a battered base
      m.prism(0, 0, r, r * 0.94, 6, top, 12, { k: "stone", c: sc }, { decSide: 2, dec: [{ k: "slit", s: 2.5, t: top - 16, w: 1.6, h: 5.5 }, { k: "slit", s: 2.5, t: 13, w: 1.6, h: 5 }] });
      m.prism(0, 0, r * 0.97, r * 0.97, top - 6, top - 4.8, 12, { k: "stone", c: mul(sc, 0.75) });
      m.prism(0, 0, r + 1.4, r + 1.4, top - 3, top + 3, 12, { k: "stone", c: C.dstone });   // the corbelled fighting gallery
      m.cone(0, 0, r + 2.4, top + 3, tall ? 24 : 18, 12, tall ? { k: "slate", c: [92, 92, 98] } : { k: "slate", c: [120, 72, 58] });
    }
    m.anchor = [0, 0];
    return m;
  }
  // a gatehouse over a gateway in the wall: dir is the wall's direction on screen, gap the half-width of the opening
  const sdFlag = (ex) => ex[0] + ex[1] >= 0 ? -1 : 1;   // the tower further from the eye, so its flag flies clear of the other roof
  function gatehouseModel(dir, gap, kind) {
    const m = new Model(kind === "wood" ? 61 : 62), E = UV(dir), L = Math.hypot(E[0], E[1]) || 1;
    const ex = [E[0] / L, E[1] / L], nx = [-ex[1], ex[0]], h = gap * L - 3;
    const P = (s, o, z) => [ex[0] * s + nx[0] * o, ex[1] * s + nx[1] * o, z];
    const quad = (s0, s1, o0, o1, z0, z1, mat, top, dec, dec2, zb = z0) => {   // dec on the two faces along the wall, dec2 on the two end faces
      const c = P((s0 + s1) / 2, (o0 + o1) / 2, (z0 + z1) / 2), w = { zb, eave: false };
      m.face([P(s0, o0, z0), P(s1, o0, z0), P(s1, o0, z1), P(s0, o0, z1)], mat, c, { ...w, dec });
      m.face([P(s0, o1, z0), P(s1, o1, z0), P(s1, o1, z1), P(s0, o1, z1)], mat, c, { ...w, dec });
      m.face([P(s0, o0, z0), P(s0, o1, z0), P(s0, o1, z1), P(s0, o0, z1)], mat, c, { ...w, dec: dec2 });
      m.face([P(s1, o0, z0), P(s1, o1, z0), P(s1, o1, z1), P(s1, o0, z1)], mat, c, { ...w, dec: dec2 });
      if (top) m.face([P(s0, o0, z1), P(s1, o0, z1), P(s1, o1, z1), P(s0, o1, z1)], top, c);
    };
    const hip = (s0, s1, o0, o1, z, rise, mat) => {   // a hipped roof, its ridge along the longer side
      const c = P((s0 + s1) / 2, (o0 + o1) / 2, z);
      if (s1 - s0 >= o1 - o0) {
        const r = (o1 - o0) / 2, om = (o0 + o1) / 2, a = P(s0 + r, om, z + rise), b = P(s1 - r, om, z + rise);
        m.face([P(s0, o0, z), P(s1, o0, z), b, a], mat, c); m.face([P(s0, o1, z), P(s1, o1, z), b, a], mat, c);
        m.face([P(s0, o0, z), P(s0, o1, z), a], mat, c); m.face([P(s1, o0, z), P(s1, o1, z), b], mat, c);
      } else {
        const r = (s1 - s0) / 2, sm = (s0 + s1) / 2, a = P(sm, o0 + r, z + rise), b = P(sm, o1 - r, z + rise);
        m.face([P(s0, o0, z), P(s0, o1, z), b, a], mat, c); m.face([P(s1, o0, z), P(s1, o1, z), b, a], mat, c);
        m.face([P(s0, o0, z), P(s1, o0, z), a], mat, c); m.face([P(s0, o1, z), P(s1, o1, z), b], mat, c);
      }
    };
    const S = 2 * h, gw = 12;
    if (kind === "wood") {
      // a timber gate: two log towers with the gates hung between them, set back under a boarded fighting gallery that
      // oversails on beam ends; a thatched roof over all, with a raised lookout at one end and the town's pennant on it
      const D = 6, tw = Math.max(3.5, Math.min(9, (S - 13) / 2)), Sc = S - 2 * tw, LG = { k: "logs", c: [108, 82, 54] }, PL = { k: "planks", c: [138, 108, 74] }, BM = { k: "flat", c: [76, 58, 42] }, RF = { k: "thatch" };
      for (const sd of [-1, 1]) { const s0 = sd > 0 ? h - tw : -h; quad(s0, s0 + tw, -D, D, 0, 21, LG, null); }
      quad(-h + tw, h - tw, -D + 2.2, D - 2.2, 0, 21, { k: "planks", c: [100, 76, 52] }, null, [{ k: "door", s: Sc / 2 - gw / 2, t: 0, w: gw, h: 14, c: [112, 82, 52] }]);
      quad(-h + tw - 0.4, h - tw + 0.4, -D + 1.6, D - 1.6, 14.6, 16.4, BM, BM, null, null, -9);                                         // the lintel over the gates
      for (let k = 0, n = Math.max(3, Math.round(S / 5)); k <= n; k++) { const a = -h - 1 + (S + 2) * k / n; quad(a - 0.55, a + 0.55, -D - 2.6, D + 2.6, 19.4, 20.8, BM, BM, null, null, -9); }   // beam ends under the gallery
      const gs = [win(S / 2 - 6, 23.6, 2.6, 2.6), win(S / 2 + 4.6, 23.6, 2.6, 2.6)];
      quad(-h - 1.5, h + 1.5, -D - 1.8, D + 1.8, 20.8, 28.6, PL, null, S > 20 ? gs : [win(S / 2, 23.6, 2.6, 2.6)], [win(D + 0.4, 23.6, 2.6, 2.6)]);
      quad(-h - 1.8, h + 1.8, -D - 2.1, D + 2.1, 20.8, 21.7, BM, BM, null, null, -9);
      hip(-h - 3, h + 3, -D - 3.3, D + 3.3, 28.6, 8, RF);
      { const sd = sdFlag(ex), c0 = sd * (h - tw / 2), w = Math.min(tw, 6) / 2 + 0.6, z0 = 30.5, z1 = 37;   // the lookout: a boarded turret through the roof
        quad(c0 - w, c0 + w, -w, w, z0, z1, PL, null, [win(w - 1, z0 + 3.4, 2, 2)], [win(w - 1, z0 + 3.4, 2, 2)], z0);
        hip(c0 - w - 1.2, c0 + w + 1.2, -w - 1.2, w + 1.2, z1, 5.5, RF);
        const q = P(c0, 0, 0), z = z1 + 4.6;
        m.box(q[0] - 0.3, q[0] + 0.3, q[1] - 0.3, q[1] + 0.3, z, z + 10, { k: "flat", c: [70, 54, 40] }, { top: null });
        m.flags.push([q[0], q[1], z + 10, 0.8]); }
    } else {
      // a towered gate: the gate passage with its arch and portcullis set back between two taller towers, each with its
      // own battlements and a steep little roof; all on the old footprint (the wall's line, D either side of it)
      const D = 9, Hc = 35, Ht = 47, tw = Math.max(4.5, Math.min(13, (S - 15) / 2)), Sc = S - 2 * tw;
      const st = { k: "stone", c: [150, 142, 126], plinth: 5, pc: [116, 110, 98] }, lt = { k: "stone", c: [160, 152, 136] }, dk = { k: "stone", c: C.dstone }, rf = { k: "slate", c: [120, 72, 58] };
      const walk = { k: "stone", c: [104, 98, 88] }, mer = (s0, s1, o0, o1, z) => quad(s0, s1, o0, o1, z, z + 4.5, lt, { k: "stone", c: [124, 118, 106] }, null, null, z - 6);
      const over = Sc >= 19 ? [awin(Sc / 2 - 6.6, 24, 2.4, 6), awin(Sc / 2 + 4.2, 24, 2.4, 6)] : [{ k: "slit", s: Sc / 2 - 0.9, t: 21, w: 1.8, h: 6.5 }];
      quad(-h + tw - 0.5, h - tw + 0.5, -D + 1.6, D - 1.6, 0, Hc, st, walk, [{ k: "gate", s: Sc / 2 + 0.5 - gw / 2, t: 0, w: gw, h: 13, arch: true }, ...over.map((d) => ({ ...d, s: d.s + 0.5 }))]);
      for (const sd of [-1, 1]) {   // the machicolated parapet over the gate, on both faces
        const o0 = sd > 0 ? D - 1.6 : -D + 0.2, o1 = o0 + 1.4;
        quad(-h + tw, h - tw, o0, o1, Hc - 3.2, Hc, dk, dk, null, null, Hc - 8);
        for (let k = 0, n = Math.max(2, Math.round(Sc / 5.2)); k < n; k++) { const a = -h + tw + (k + 0.2) * Sc / n; mer(a, a + Sc / n * 0.56, o0, o1, Hc); }
      }
      hip(-h + tw, h - tw, -D + 3, D - 3, Hc + 0.4, 10, rf);
      for (const sd of [-1, 1]) {
        const s0 = sd > 0 ? h - tw : -h, s1 = s0 + tw, o0 = -D - 0.4, o1 = D + 0.4, sl = (w, t, hh) => ({ k: "slit", s: w / 2 - 0.8, t, w: 1.6, h: hh });
        quad(s0, s1, o0, o1, 0, Ht, st, walk, [sl(tw, Ht - 19, 6), sl(tw, 15, 5.5)], [sl(o1 - o0, Ht - 19, 6), sl(o1 - o0, 26, 5.5), sl(o1 - o0, 12, 5)]);
        quad(s0 - 0.25, s1 + 0.25, o0 - 0.25, o1 + 0.25, Ht * 0.56, Ht * 0.56 + 1.3, dk, dk, null, null, 0);     // a string course
        quad(s0 - 0.7, s1 + 0.7, o0 - 0.7, o1 + 0.7, Ht - 3.4, Ht, dk, walk, null, null, Ht - 9);               // the parapet, corbelled out
        const ns = Math.max(1, Math.round(tw / 5)), no = 4;
        for (const oo of [o0 - 0.7, o1 - 0.9]) for (let k = 0; k < ns; k++) { const a = s0 - 0.7 + (k + 0.22) * (tw + 1.4) / ns; mer(a, a + (tw + 1.4) / ns * 0.56, oo, oo + 1.6, Ht); }
        for (const ss of [s0 - 0.7, s1 - 0.9]) for (let k = 0; k < no; k++) { const a = o0 - 0.7 + (k + 0.22) * (o1 - o0 + 1.4) / no; mer(ss, ss + 1.6, a, a + (o1 - o0 + 1.4) / no * 0.56, Ht); }
        if (tw >= 7) hip(s0 + 1.2, s1 - 1.2, o0 + 1.2, o1 - 1.2, Ht + 0.4, Math.max(9, tw * 1.1), rf);
      }
      { const q = P(sdFlag(ex) * (h - tw / 2), 0, 0), z = tw >= 7 ? Ht + Math.max(9, tw * 1.1) - 1 : Ht;   // the town's pennant over one tower
        m.box(q[0] - 0.35, q[0] + 0.35, q[1] - 0.35, q[1] + 0.35, z, z + 13, { k: "flat", c: [70, 54, 40] }, { top: null });
        m.flags.push([q[0], q[1], z + 13, 0.9]); }
    }
    m.anchor = [0, 0];
    return m;
  }
  function millModel() {
    const m = new Model(81);
    // a tower mill: limewashed over a tarred stone foot, the door facing us under a little hood, a window to each floor,
    // a tarred band where the cap turns, and the boarded cap with its finial
    m.prism(0, 0, 10, 7.2, 0, 44, 8, { k: "plaster", c: C.white, plinth: 5.5, pc: [112, 104, 92] }, { decs: { 0: [door(1.6, 0, 4.4, 8.5, [86, 62, 40]), win(2.0, 26, 3.4, 4.6)], 1: [win(2.1, 15, 3.4, 4.8)], 7: [win(2.1, 17, 3.4, 4.8), win(2.2, 32, 3.2, 4.4)] } });
    m.prism(0, 0, 7.75, 7.55, 40.5, 44.2, 8, { k: "planks", c: [70, 56, 44] });
    m.cone(0, 0, 8.9, 44, 13, 8, { k: "shingle", c: [96, 76, 60] });
    m.box(-0.4, 0.4, -0.4, 0.4, 56, 60.5, { k: "flat", c: [60, 48, 38] }, { top: null }); m.sbox(-0.9, 0.9, -0.9, 0.9, 60.5, 61.8, { k: "flat", c: [150, 128, 70] });
    // the windshaft: it comes out through the front of the cap, and the sails (drawn turning by village.js) hang on its end
    m.sbox(1.8, 4.8, 1.8, 4.8, 50.6, 53.4, { k: "flat", c: [66, 50, 36] }); m.sbox(4.5, 5.6, 4.5, 5.6, 51.2, 52.8, { k: "flat", c: [44, 34, 26] });
    m.hub = [5.6, 5.6, 52];
    m.anchor = [0, 0];
    return m;
  }

  // a water mill on a river bank: a stone-footed mill house, its undershot wheel hung off the wall on the water side
  // with its foot down in the river. axis: the river runs along u or v; side: which way (+/-) the water lies from the
  // house; fr: the wheel's turn, one of WM_FR frames between one paddle and the next (so the frames loop)
  const WM_FR = 8;
  function watermillModel(axis, side, fr) {
    const m = new Model(97), P = (a, n, z) => axis === "u" ? [a, n * side, z] : [n * side, a, z];
    const R2 = (a0, a1, n0, n1) => { const p = P(a0, n0, 0), q = P(a1, n1, 0); return [Math.min(p[0], q[0]), Math.max(p[0], q[0]), Math.min(p[1], q[1]), Math.max(p[1], q[1])]; };
    // the mill house, long side to the river: a stone ground floor (the mill room) under a whitewashed timber loft
    const [u0, u1, v0, v1] = R2(-13, 13, -21, -3);
    m.box(u0, u1, v0, v1, 0, 8, { k: "stone", c: [134, 124, 108] }, { top: null, dec: { u: [door(5, 0, 5, 7.5), win(13, 3, 3.4, 3.6)], v: [door(6, 0, 5, 7.5), win(16, 3, 3.4, 3.6)] } });
    m.box(u0 - 0.4, u1 + 0.4, v0 - 0.4, v1 + 0.4, 8, 16, { k: "timber", c: C.white, tc: C.timber, post: 8, brace: true }, { top: null, zb: 8, dec: { u: [win(4, 10.5, 3.6, 4.4), win(16, 10.5, 3.6, 4.4)], v: [win(5, 10.5, 3.6, 4.4), win(14, 10.5, 3.6, 4.4)] } });
    m.gable(u0 - 0.4, u1 + 0.4, v0 - 0.4, v1 + 0.4, 16, 10, axis, { k: "thatch", c: [176, 148, 92] }, 2.4, { k: "timber", c: C.white, tc: C.timber });
    const ch = P(-9, -15, 0); m.chimney(ch[0], ch[1], 26, 8, 4);
    // a lean-to over the wheel pit against the wall, and the wheel's outer bearing on a post out in the water
    const wood = { k: "planks", c: [128, 98, 66] }, wet = { k: "planks", c: [84, 66, 48] }, Z = (z) => Math.max(z, -0.3);   // (the wheel's foot cut off at the water)
    const WA = 1, WZ = 5.2, R = 12.5, n1 = 1.2, n2 = 5.6;
    { const q = P(WA, n2 + 1.6, 0); m.box(q[0] - 0.6, q[0] + 0.6, q[1] - 0.6, q[1] + 0.6, -1.2, WZ + 0.6, wet, {}); }   // (open above, so the whole wheel shows)
    { const [a0, a1, b0, b1] = R2(WA - 0.5, WA + 0.5, -3, n2 + 2.2); m.box(a0, a1, b0, b1, WZ - 0.5, WZ + 0.5, { k: "flat", c: [52, 48, 44] }, {}); }   // the axle
    // the wheel: rim, spokes and paddles, turned by fr
    const rot = -fr / WM_FR * (Math.PI * 2 / 12), at = (r, th) => [WA + r * Math.cos(th), WZ + r * Math.sin(th)];
    const F = (pts, mat, ctr) => { if (pts.every((q) => q[2] < -0.2)) return; m.face(pts.map((q) => [q[0], q[1], Z(q[2])]), mat, ctr, { nosnow: true, eave: false }); };
    const NS = 24;
    for (let k = 0; k < NS; k++) {
      const t0 = rot + k / NS * Math.PI * 2, t1 = rot + (k + 1) / NS * Math.PI * 2;
      const [a0, z0] = at(R, t0), [a1, z1] = at(R, t1), [b0, y0] = at(R - 1.3, t0), [b1, y1] = at(R - 1.3, t1), [cm, zm] = at(R - 0.65, (t0 + t1) / 2);
      F([P(a0, n1, z0), P(a1, n1, z1), P(a1, n2, z1), P(a0, n2, z0)], wood, P(cm, (n1 + n2) / 2, zm));
      for (const [nn, dn] of [[n1, 1], [n2, -1]]) F([P(a0, nn, z0), P(a1, nn, z1), P(b1, nn, y1), P(b0, nn, y0)], wood, P(cm, nn + dn, zm));
    }
    for (let j = 0; j < 12; j++) {
      const th = rot + j / 12 * Math.PI * 2, [ra, za] = at(R - 2.6, th), [rb, zb] = at(R + 1.7, th), [ca, cz] = at(R - 0.5, th - 0.12), [cb, cz2] = at(R - 0.5, th + 0.12);
      F([P(ra, n1 - 0.3, za), P(rb, n1 - 0.3, zb), P(rb, n2 + 0.3, zb), P(ra, n2 + 0.3, za)], wet, P(ca, (n1 + n2) / 2, cz));   // a paddle (both faces)
      F([P(ra, n1 - 0.3, za), P(ra, n2 + 0.3, za), P(rb, n2 + 0.3, zb), P(rb, n1 - 0.3, zb)], wet, P(cb, (n1 + n2) / 2, cz2));
      if (j % 2 === 0) for (const [nn, dn] of [[n1 + 0.2, 1], [n2 - 0.2, -1]]) {   // six spokes each side
        const [h0, g0] = at(1.2, th - 0.09), [h1, g1] = at(1.2, th + 0.09), [e0, f0] = at(R - 1.2, th - 0.05), [e1, f1] = at(R - 1.2, th + 0.05), [mc, mz] = at(R / 2, th);
        F([P(h0, nn, g0), P(e0, nn, f0), P(e1, nn, f1), P(h1, nn, g1)], wood, P(mc, nn + dn, mz));
      }
    }
    m.anchor = [0, 0];
    return m;
  }

  // ---------------------------------------------------------------- yards and props
  // a fenced plot of w x d (u x v): a vegetable garden, or a paddock with a haystack; open on the side facing the house
  function yardModel(w, d, kind, seed, open, season) {
    const m = new Model(900 + seed), r = (k) => hash(seed * 17 + k, 5);
    const soil = { k: "soil", c: [92, 70, 50] };
    if (kind === "garden") {
      m.face([[-w / 2, -d / 2, 0.2], [w / 2, -d / 2, 0.2], [w / 2, d / 2, 0.2], [-w / 2, d / 2, 0.2]], soil, [0, 0, -5], { noshadow: true });
      const crops = [[88, 120, 56], [70, 104, 50], [120, 128, 60], [96, 112, 48]];
      if (season === "winter") for (let i = 0, y = -d / 2 + 2.5; y < d / 2 - 2; y += 4, i++) {     // dug over for the winter: the ridges of the beds dark through the snow, a few dead stalks and cabbage stumps left standing
        for (let x = -w / 2 + 1.5; x < w / 2 - 2; x += 2.6) { if (r(i * 37 + Math.round(x)) < 0.28) continue; const l = 1.6 + 1.4 * r(i * 41 + Math.round(x * 2));
          m.face([[x, y, 0.5], [x + l, y, 0.5], [x + l, y + 1.1, 0.5], [x, y + 1.1, 0.5]], { k: "soil", c: [84, 66, 50] }, [x, y, -5], { nosnow: true, noshadow: true });
          if (r(i * 43 + Math.round(x * 3)) < 0.16) m.sbox(x + 0.5, x + 1, y + 0.3, y + 0.8, 0.4, 1.8 + r(i + Math.round(x)) * 1.2, { k: "flat", c: [122, 104, 66] }); }
      }
      if (season !== "winter") for (let i = 0, y = -d / 2 + 2.5; y < d / 2 - 2; y += 4, i++) {     // crop rows: little lumps of leaves
        const col = crops[Math.floor(r(i) * crops.length)];
        for (let x = -w / 2 + 2; x < w / 2 - 2.5; x += 2.6) m.box(x, x + 2, y, y + 2, 0.2, 1.6 + r(i * 31 + Math.round(x)) * 1.2, { k: "flat", c: mul(col, 0.9 + 0.2 * r(Math.round(x * 3) + i)) }, {});
      }
    } else {
      // (no floor of its own: the paddock is the painted ground, grazed, with loose hay trodden about the stack)
      for (let i = 0; i < 9; i++) { const a = r(40 + i) * 6.28, q = 5 + r(50 + i) * 4.5, x = -w / 6 + Math.cos(a) * q, y = -d / 6 + Math.sin(a) * q, l = 0.8 + r(60 + i) * 1.2;
        if (Math.abs(x) < w / 2 - 2 && Math.abs(y) < d / 2 - 2) m.face([[x - l, y - 0.5, 0.12], [x + l, y - 0.3, 0.12], [x + l * 0.8, y + 0.5, 0.12], [x - l * 0.7, y + 0.4, 0.12]], { k: "flat", c: mul([196, 170, 108], 0.85 + 0.3 * r(70 + i)) }, [x, y, -5], { noshadow: true, nosnow: true }); }
      m.prism(-w / 6, -d / 6, 5.5, 4.2, 0, 6, 9, { k: "thatch", c: [190, 160, 96] }); m.cone(-w / 6, -d / 6, 4.2, 6, 4, 9, { k: "thatch", c: [196, 166, 100] });
      if (r(3) < 0.6) { m.box(w / 5, w / 5 + 6, d / 6, d / 6 + 2.4, 0, 2.4, { k: "planks" }, {}); }   // a trough
    }
    // the fence: posts and two rails, with a gate gap on the side toward the house
    const wood = { k: "planks", c: [118, 92, 64] }, H = 4.2;
    const run = (a, b, side) => {
      const L = Math.hypot(b[0] - a[0], b[1] - a[1]), n = Math.max(1, Math.round(L / 3.5));
      for (let i = 0; i <= n; i++) {
        const t = i / n, x = a[0] + (b[0] - a[0]) * t, y = a[1] + (b[1] - a[1]) * t;
        if (side === open && Math.abs(t - 0.5) < 0.18) continue;
        m.box(x - 0.45, x + 0.45, y - 0.45, y + 0.45, 0, H, wood, {});
      }
      for (const z of [1.6, 3.4]) {
        const ux = (b[0] - a[0]) / L, uy = (b[1] - a[1]) / L, nx = -uy * 0.25, ny = ux * 0.25;
        const segs = side === open ? [[0, 0.32], [0.68, 1]] : [[0, 1]];
        for (const [t0, t1] of segs) m.face([[a[0] + (b[0] - a[0]) * t0 + nx, a[1] + (b[1] - a[1]) * t0 + ny, z], [a[0] + (b[0] - a[0]) * t1 + nx, a[1] + (b[1] - a[1]) * t1 + ny, z], [a[0] + (b[0] - a[0]) * t1 + nx, a[1] + (b[1] - a[1]) * t1 + ny, z + 0.8], [a[0] + (b[0] - a[0]) * t0 + nx, a[1] + (b[1] - a[1]) * t0 + ny, z + 0.8]], wood, [a[0] + (b[0] - a[0]) * 0.5 - nx * 9, a[1] + (b[1] - a[1]) * 0.5 - ny * 9, z], { nosnow: true });
      }
    };
    const A = [-w / 2, -d / 2], B = [w / 2, -d / 2], Cc = [w / 2, d / 2], D = [-w / 2, d / 2];
    run(A, B, "-v"); run(B, Cc, "+u"); run(D, Cc, "+v"); run(A, D, "-u");
    m.anchor = [0, (w + d) / 4];
    return m;
  }
  const PROP_FULL = new Set(["stall", "well", "reeds", "laundry", "fence", "cart", "fountain", "cross", "statue", "hpier", "hjetty", "hrow", "hsmack", "hcog", "hcrane", "hlight", "hcargo", "hbollard"]);   // props already drawn at full size
  const PROP_BIG = { fountain: 1.55, cross: 1.6, statue: 1.75, well: 1.4, maypole: 1.25, signpost: 2 };   // the centrepieces of the squares, drawn to hold the eye
  function propModel(kind, seed) {
    if (HARBOUR.has(kind)) return harbourPiece(kind, seed);
    const m = new Model(950 + seed), r = (k) => hash(seed * 13 + k, 9);
    if (kind === "woodpile") {           // split logs stacked under a little lean-to
      for (let i = 0; i < 3; i++) for (let j = 0; j < 2; j++) {   // lengths of split log laid two deep, their pale cut ends toward us
        const v = -1.1 + j * 2.2 + (i % 2) * 0.3, z = 1.1 + i * 2.1, bark = { k: "flat", c: mul([122, 92, 60], 0.85 + 0.3 * r(20 + i * 2 + j)) }, u1 = 7 - 0.8 * r(30 + i * 2 + j);
        limb(m, [-7, v, z], [u1, v, z], 2.2, bark);
        m.face(Array.from({ length: 8 }, (_, k) => { const a = k / 8 * Math.PI * 2; return [u1 + 0.02, v + Math.cos(a) * 0.95, z + Math.sin(a) * 0.95]; }), { k: "flat", c: mul([196, 160, 112], 0.9 + 0.15 * r(40 + i * 2 + j)) }, [0, v, z], FIG);
      }
      m.box(-7.5, 7.5, -3, 3.2, 7, 7.7, { k: "planks", c: [96, 76, 56] }, {});
    } else if (kind === "barrels") {
      const n = 2 + Math.floor(r(1) * 2);
      for (let i = 0; i < n; i++) { const u = (i % 2) * 4.6 - 2, v = Math.floor(i / 2) * 4.6 - 1 + (i % 2) * 0.8, W = { k: "planks", c: mul([132, 94, 58], 0.9 + 0.2 * r(5 + i)) }, HP = { k: "flat", c: [58, 50, 44] }, sm = { a: [u, v, 0], b: [u, v, 5.4] };
        m.prism(u, v, 1.85, 2.3, 0, 2.7, 10, W, { sm }); m.prism(u, v, 2.3, 1.85, 2.7, 5.4, 10, W, { sm });                                   // staves bellied out in the middle, iron hoops, the head set down inside the chime
        for (const [z, rr] of [[0.7, 2.05], [2.4, 2.36], [4.3, 2.08]]) m.prism(u, v, rr, rr, z, z + 0.55, 10, HP, { sm });
        const top = (rr, z) => Array.from({ length: 10 }, (_, k) => { const a = k / 10 * Math.PI * 2 + 0.3; return [u + Math.cos(a) * rr, v + Math.sin(a) * rr, z]; });
        m.face(top(1.85, 5.4), { k: "flat", c: [84, 62, 42] }, [u, v, 0], { eave: false }); m.face(top(1.5, 5.42), { k: "flat", c: [150, 114, 74] }, [u, v, 0], { eave: false }); }
    } else if (kind === "crates") {
      m.box(-3, 2, -2.5, 2.5, 0, 4.6, { k: "planks", c: [150, 116, 76] }, {});
      m.box(-2.2, 1.6, -1.8, 1.8, 4.6, 8.2, { k: "planks", c: [140, 108, 70] }, {});
      m.box(2.6, 6.6, -1.5, 2.5, 0, 4, { k: "planks", c: [132, 100, 66] }, {});
    } else if (kind === "haystack") {
      m.prism(0, 0, 6.5, 5.2, 0, 6.5, 10, { k: "thatch", c: [192, 160, 94] }); m.cone(0, 0, 5.2, 6.5, 5, 10, { k: "thatch", c: [198, 166, 100] });
    } else if (kind === "cart") {
      m.box(-6, 6, -3.2, 3.2, 3, 4, { k: "planks", c: [130, 98, 64] }, {});
      for (const sd of [-1, 1]) m.box(-6, 6, sd * 3.2 - 0.4, sd * 3.2 + 0.4, 4, 6, { k: "planks", c: [118, 88, 58] }, {});
      for (const sd of [-1, 1]) m.prism(0, sd * 3.8, 3, 3, 0.5, 0.5, 10, { k: "flat", c: [70, 54, 40] });
      for (const sd of [-1, 1]) { const c = [0, sd * 3.9, 2.8], pts = []; for (let k = 0; k < 12; k++) { const a = k / 12 * Math.PI * 2; pts.push([Math.cos(a) * 2.8, sd * 3.9, 2.8 + Math.sin(a) * 2.8]); } m.face(pts, { k: "flat", c: [92, 70, 48] }, [0, 0, 2.8]); }
      m.box(6, 12, -0.4, 0.4, 3, 3.8, { k: "planks", c: [110, 84, 56] }, {});
    } else if (kind === "well") {        // a round stone well under a little shingled roof
      m.prism(0, 0, 5.2, 5.2, 0, 4.6, 12, { k: "stone", c: [150, 142, 128] });
      m.prism(0, 0, 4.0, 4.0, 4.6, 4.7, 12, { k: "flat", c: [34, 44, 42] });
      for (const sd of [-1, 1]) m.box(-0.6, 0.6, sd * 4.6 - 0.6, sd * 4.6 + 0.6, 4.6, 12, { k: "planks", c: [104, 80, 56] }, {});
      m.box(-0.4, 0.4, -4.6, 4.6, 9.4, 10.2, { k: "planks", c: [96, 74, 52] }, {});
      m.prism(0, 0, 0.1, 0.1, 12, 12, 4, { k: "flat", c: [90, 70, 50] });
      m.cone(0, 0, 6.4, 12, 4.5, 4, { k: "shingle", c: [104, 82, 62] });
    } else if (kind === "stall") {       // a market stall: a trestle counter of goods under an awning, in one of four builds
      const K = 2.05, cloth = [[168, 64, 52], [78, 116, 82], [62, 92, 136], [120, 140, 70], [142, 84, 120], [190, 128, 50]][seed % 6], design = Math.floor(seed / 6) % 4;
      const L = design === 3 ? 5 : 7, post = { k: "planks", c: [104, 80, 56] }, GOODS = [[176, 84, 54], [196, 166, 70], [104, 126, 60], [150, 112, 70], [180, 150, 96], [118, 88, 128], [214, 196, 150]];
      const hb = design === 1 ? 10.5 : 11, hf = design === 1 ? 10.5 : 9;
      for (const [u, v] of [[-L, -4], [L, -4], [-L, 4], [L, 4]]) m.box((u - 0.7) * K, (u + 0.7) * K, (v - 0.7) * K, (v + 0.7) * K, 0, (v < 0 ? hb : hf) * K, post, {});
      m.box(-L * K, L * K, -3.4 * K, 3.4 * K, 3.6 * K, 4.6 * K, { k: "planks", c: [132, 100, 66] }, {});
      const ng = design === 3 ? 5 : 7, trade = Math.floor(seed / 3) % 5;   // each stall keeps one trade: greengrocer, baker, cheesemonger, potter, draper
      const TRADE = [[0, 1, 2], [3], [4, 3], [5], [6]];
      // the goods, each a thing of its own so it reads from the street: apples and cabbages piled in baskets, loaves, cheeses, pots
      const ball = (c, cu, cv, z, rr, n, col, jit) => { for (let k = 0; k < n; k++) { const a = k * 2.4 + seed, d = k ? rr * (0.55 + 0.3 * hash(seed + k, 9)) : 0, h = k ? 0 : rr * 0.5;
        blob(m, [cu + Math.cos(a) * d, cv + Math.sin(a) * d, z + h + c * 0.9], c, c, c * 0.92, { k: "flat", c: mul(col, 0.86 + 0.28 * hash(seed * 3 + k, jit)) }, 6, 4); } };
      for (let i = 0; i < ng; i++) {
        const cu = (-L + 1.3 + i * (2 * L - 2.6) / (ng - 1)) * K, gc = GOODS[(i * 3 + seed) % GOODS.length], tl = TRADE[trade], what = tl[Math.floor(hash(seed * 7 + i, 3) * tl.length)], top = 4.6 * K;
        if (what <= 1) {   // a round basket heaped with apples, pears or onions
          m.prism(cu, 0, 1.15 * K, 1.3 * K, top, top + 1.0 * K, 9, { k: "planks", c: [158, 122, 76] });
          ball(0.62 * K, cu, 0, top + 0.7 * K, 0.95 * K, 8, what ? [198, 54, 40] : [212, 182, 62], 5);
        } else if (what === 2) {   // cabbages, a row of them on the bare board
          for (const dv of [-1.4, 0, 1.4]) blob(m, [cu, dv * K, top + 0.9 * K], 1.1 * K, 1.1 * K, 0.95 * K, { k: "heap", c: [118, 160, 72] }, 8, 4);
        } else if (what === 3) {   // loaves, brown and crusted
          for (const [du, dv] of [[-0.6, -1.2], [0.6, -0.2], [-0.5, 0.9], [0.5, 1.8]]) blob(m, [cu + du * K, dv * K, top + 0.45 * K], 0.9 * K, 0.6 * K, 0.5 * K, { k: "flat", c: [176, 124, 68] }, 7, 3, { k: "flat", c: [150, 98, 52] });
        } else if (what === 4) {   // wheels of cheese stacked
          for (let k = 0; k < 3; k++) m.prism(cu + (k === 2 ? 0 : 0), (k === 1 ? 1.3 : -0.9) * K, 1.0 * K, 1.0 * K, top + (k === 2 ? 0.7 : 0) * K, top + (k === 2 ? 1.4 : 0.7) * K, 10, { k: "flat", c: k === 2 ? [236, 196, 84] : [224, 180, 70] });
        } else if (what === 6) {   // bolts of dyed cloth, laid across the board
          for (const [dv, cc] of [[-1.2, gc], [0, mul(GOODS[(i + seed + 2) % GOODS.length], 0.9)], [1.2, [196, 186, 160]]]) limb(m, [cu - 0.9 * K, dv * K, top + 0.55 * K], [cu + 0.9 * K, dv * K, top + 0.55 * K], 1.05 * K, { k: "cloth", c: cc, fine: 1 });
        } else {   // earthen pots and jugs
          for (const [dv, h] of [[-1.3, 1.6], [0.2, 2.2], [1.5, 1.4]]) { m.prism(cu, dv * K, 0.75 * K, 0.55 * K, top, top + h * K, 8, { k: "flat", c: mul(gc[0] > 150 ? [168, 96, 62] : [138, 106, 78], 1) }); m.prism(cu, dv * K, 0.45 * K, 0.45 * K, top + h * K, top + (h + 0.25) * K, 8, { k: "flat", c: [92, 62, 44] }); }
        }
      }
      // the stallholder behind the counter, facing the street
      { const fk = 1.3, vd = figureModel(seed % 2 ? 2 : 0, (seed * 5 + 1) % 6, seed % 3 ? 7 : 6), du = ((seed % 3) - 1) * 2.2 * K, dv = -2.4 * K;
        for (const f of vd.f) { const pts = f.pts.map((p) => [du - p[1] * fk, dv + p[0] * fk, p[2] * fk]), c = pts.reduce((a, p) => [a[0] + p[0] / pts.length, a[1] + p[1] / pts.length, a[2] + p[2] / pts.length], [0, 0, 0]), n = [-f.n[1], f.n[0], f.n[2]];
          const V = (p) => [du - p[1] * fk, dv + p[0] * fk, p[2] * fk]; m.face(pts, f.mat, [c[0] - n[0], c[1] - n[1], c[2] - n[2]], { ...FIG, sm: f.sm && { a: V(f.sm.a), b: V(f.sm.b) } }); } }
      // a cloth hung over the front of the counter, and strings of goods hanging from the awning beam
      m.face([[-L * K, 3.45 * K, 4.6 * K], [L * K, 3.45 * K, 4.6 * K], [L * K, 3.45 * K, 2.2 * K], [-L * K, 3.45 * K, 2.2 * K]], { k: "cloth", c: mul(cloth, 0.85) }, [0, 0, 3.4 * K], { eave: false, zb: -9 });
      if (design !== 1) for (let k = 0; k < 4; k++) {
        const u = (-L + 1.6 + k * (2 * L - 3.2) / 3) * K, len = (2.2 + hash(seed, 20 + k) * 1.4) * K, z0 = 9.1 * K, kind = (seed + k) % 3;
        limb(m, [u, 4.6 * K, z0], [u, 4.6 * K, z0 - len], 0.12 * K, fl([150, 130, 96]));
        for (let j = 0; j < 4; j++) blob(m, [u + ((j % 2) - 0.5) * 0.4 * K, 4.6 * K, z0 - len * (0.35 + j * 0.18)], 0.42 * K, 0.42 * K, 0.42 * K, fl(kind === 0 ? [214, 196, 160] : kind === 1 ? [168, 112, 62] : [128, 62, 48]), 5, 3);   // garlic, onions, sausages
      }
      // a painted board hung from the front beam, in the trade's colour
      { const sc = [[104, 140, 70], [176, 124, 62], [214, 176, 80], [150, 92, 60], [120, 70, 110]][trade], su = (L - 0.6) * K;
        limb(m, [su, 5.2 * K, 9.4 * K], [su, 5.2 * K, 8.2 * K], 0.12 * K, fl([90, 80, 64]));
        m.box(su - 1.3 * K, su + 1.3 * K, 5.1 * K, 5.3 * K, 6.4 * K, 8.2 * K, { k: "planks", c: [120, 92, 62] }, { eave: false });
        m.face([[su - 0.8 * K, 5.32 * K, 6.8 * K], [su + 0.8 * K, 5.32 * K, 6.8 * K], [su + 0.8 * K, 5.32 * K, 7.8 * K], [su - 0.8 * K, 5.32 * K, 7.8 * K]], fl(sc), [su, 0, 7.3 * K], { eave: false, zb: -9 }); }
      // stock on the ground beside: a sack slumped against the post, a barrel
      const sd = seed % 2 ? 1 : -1;
      m.prism((sd * (L + 1.6)) * K, 2.2 * K, 1.3 * K, 1.0 * K, 0, 2.6 * K, 8, { k: "cloth", c: [190, 172, 128] }); blob(m, [(sd * (L + 1.6)) * K, 2.2 * K, 2.6 * K], 1.0 * K, 1.0 * K, 0.5 * K, fl([176, 158, 116]), 6, 3);
      if (design !== 3) { m.prism((sd * (L + 1.8)) * K, -1.6 * K, 1.4 * K, 1.4 * K, 0, 3.2 * K, 10, { k: "planks", c: [124, 92, 60] }); for (const z of [0.6, 2.6]) m.prism((sd * (L + 1.8)) * K, -1.6 * K, 1.48 * K, 1.48 * K, z * K, (z + 0.25) * K, 10, fl([62, 54, 48])); }
      // the cloth sags between the poles (two panels a stripe, the middle let down), and at its low edge hangs a scalloped valance
      const W = L + 1, strip = (c, z0, z1, v0, v1, val = z1 < z0) => {
        const vm = (v0 + v1) / 2, zm = (z0 + z1) / 2 - 1.0;   // the cloth sags under its own weight
        for (let i = 0; i < 6; i++) {
          const u0 = (-W + i * 2 * W / 6) * K, u1 = u0 + 2 * W / 6 * K, ce = [(u0 + u1) / 2, (v0 + v1) / 2 * K, 0], mt = { k: "cloth", c: c(i) };   // canvas: folds and weave, not a flat sheet
          m.face([[u0, v0 * K, z0 * K], [u1, v0 * K, z0 * K], [u1, vm * K, zm * K], [u0, vm * K, zm * K]], mt, ce);
          m.face([[u0, vm * K, zm * K], [u1, vm * K, zm * K], [u1, v1 * K, z1 * K], [u0, v1 * K, z1 * K]], mt, ce);
          if (val) { const z = z1 * K, um = (u0 + u1) / 2; m.face([[u0, v1 * K, z], [u1, v1 * K, z], [u1, v1 * K, z - 0.7 * K], [um, v1 * K, z - 1.4 * K], [u0, v1 * K, z - 0.7 * K]], { k: "flat", c: mul(c(i), 0.9) }, [um, (v1 - 2) * K, z], { eave: false }); }
        }
      };
      if (design === 0) strip((i) => i % 2 ? [226, 214, 186] : cloth, 11.4, 9.2, -5, 5);   // a striped cloth sloping to the front
      else if (design === 1) { strip(() => cloth, 10.6, 13.6, -5.4, 0); strip(() => mul(cloth, 0.92), 13.6, 10.6, 0, 5.4); }   // a plain canvas pitched like a tent
      else if (design === 2) { strip((i) => i % 2 ? cloth : mul(cloth, 0.62), 11.4, 9.2, -5, 5); m.face([[-W * K, 5 * K, 9.2 * K], [W * K, 5 * K, 9.2 * K], [W * K, 5 * K, 7.8 * K], [-W * K, 5 * K, 7.8 * K]], { k: "flat", c: mul(cloth, 0.8) }, [0, 0, 9 * K], { eave: false, zb: -9 }); }   // a two-tone cloth with a valance
      else { strip((i) => i % 2 ? [214, 204, 176] : cloth, 11.4, 9.2, -5, 5); for (const u of [-L - 2.2, L + 2.2]) m.box((u - 1.4) * K, (u + 1.4) * K, -1.4 * K, 1.4 * K, 0, 2.8 * K, { k: "planks", c: [118, 88, 58] }, { top: { k: "flat", c: GOODS[(seed + 2) % GOODS.length] } }); }   // a small counter with a crate of goods each side
    } else if (kind === "reeds") {       // a clump of rushes: slim spikes leaning every way, a few with brown seed heads
      const n = 26 + Math.floor(r(1) * 12);
      for (let i = 0; i < n; i++) {
        const a = r(10 + i) * 6.28, d = Math.sqrt(r(20 + i)) * 6, u = Math.cos(a) * d, v = Math.sin(a) * d, hgt = 5 + r(30 + i) * 6 * (1 - d / 9);
        const c = mix([128, 150, 70], [196, 188, 112], r(50 + i) * 0.8);
        const lu = (r(40 + i) - 0.5) * 2.4, lv = (r(45 + i) - 0.5) * 2.4, ap = [u + lu, v + lv, hgt];   // a blade leaning a little: a slim three-sided spike, lit as a plant (no wall-foot or eave shading)
        for (let k = 0; k < 3; k++) { const a0 = k / 3 * 6.28 + a, a1 = (k + 1) / 3 * 6.28 + a; m.face([[u + Math.cos(a0) * 0.9, v + Math.sin(a0) * 0.9, 0], [u + Math.cos(a1) * 0.9, v + Math.sin(a1) * 0.9, 0], ap], { k: "flat", c }, [u, v, hgt * 0.3], { eave: false, zb: -9 }); }
        if (r(60 + i) < 0.15) m.prism(u, v, 0.45, 0.45, hgt - 0.4, hgt + 1.4, 4, { k: "flat", c: [104, 70, 42] });
      }
    } else if (kind === "rocks") {       // a few weathered boulders half sunk in the grass
      const n = 2 + Math.floor(r(1) * 3);
      for (let i = 0; i < n; i++) { const a = r(10 + i) * 6.28, d = i ? 2.5 + r(20 + i) * 3 : 0, rr = (i ? 1.4 : 2.6) + r(30 + i) * 1.6, hh = rr * (0.75 + r(40 + i) * 0.5), u = Math.cos(a) * d, v = Math.sin(a) * d, c = mul(mix([138, 132, 118], [150, 138, 116], r(60 + i)), 0.88 + r(50 + i) * 0.26);
        heap(m, u, v, rr * (1 + 0.25 * r(70 + i)), rr, hh * 1.25, c, seed * 7 + i, [[1, 0], [1.02, 0.34], [0.74, 0.76]], { tz: 0.35 }); }   // rounded, bedded and cracked, the grass grown up round their feet and moss on their tops
    } else if (kind === "stump") {       // a felled tree: the stump, and the trunk sawn into lengths beside it
      m.prism(0, 0, 3, 2.2, 0, 2.6, 10, { k: "flat", c: [104, 80, 56] }, { sm: { a: [0, 0, 0], b: [0, 0, 2.6] } }); m.face(Array.from({ length: 10 }, (_, k) => { const a = k / 10 * Math.PI * 2 + 0.3; return [Math.cos(a) * 2.2, Math.sin(a) * 2.2, 2.6]; }), { k: "flat", c: [184, 150, 104] }, [0, 0, 0], { eave: false }); m.face(Array.from({ length: 8 }, (_, k) => { const a = k / 8 * Math.PI * 2; return [Math.cos(a) * 1.1 + 0.2, Math.sin(a) * 1.1, 2.62]; }), { k: "flat", c: [160, 126, 86] }, [0, 0, 0], { eave: false });
      for (let i = 0; i < 1 + Math.floor(r(2) * 2); i++) m.box(3.5, 11 + r(3 + i) * 3, -4 - i * 2.4, -2 - i * 2.4, 0, 2, { k: "logs", c: [120, 92, 62] }, { top: { k: "logs", c: [132, 102, 68] } });
    } else if (kind === "laundry") {     // a washing line between two posts
      for (const u of [-9, 9]) m.box(u - 0.5, u + 0.5, -0.5, 0.5, 0, 10, { k: "planks", c: [104, 80, 56] }, {});
      m.box(-9, 9, -0.12, 0.12, 9.2, 9.45, { k: "flat", c: [200, 190, 170] }, {});
      const CL = [[226, 220, 204], [176, 70, 58], [96, 120, 150], [214, 196, 140], [230, 226, 214]];
      let u = -8;
      while (u < 7) { const w = 2.4 + r(60 + u) * 2.6, hgt = 3 + r(70 + u) * 2.5, c = CL[Math.floor(r(80 + u) * CL.length)];
        m.face([[u, 0, 9.2], [Math.min(8.4, u + w), 0, 9.2], [Math.min(8.4, u + w), 0, 9.2 - hgt], [u, 0, 9.2 - hgt]], { k: "flat", c }, [u + w / 2, -1, 0]);
        m.face([[Math.min(8.4, u + w), 0, 9.2], [u, 0, 9.2], [u, 0, 9.2 - hgt], [Math.min(8.4, u + w), 0, 9.2 - hgt]], { k: "flat", c: mul(c, 0.8) }, [u + w / 2, 1, 0]);
        u += w + 0.8 + r(90 + u) * 1.5; }
    } else if (kind === "sacks") {       // grain sacks slumped against each other
      const n = 2 + Math.floor(r(1) * 3);
      for (let i = 0; i < n; i++) { const u = (i % 3) * 2.8 - 2.8, v = Math.floor(i / 3) * 2.8 + (i % 2) * 0.6, c = mul([184, 164, 120], 0.9 + r(5 + i) * 0.2);
        m.prism(u, v, 1.5, 1.3, 0, 3, 7, { k: "flat", c }); m.cone(u, v, 1.3, 3, 1.1, 7, { k: "flat", c: mul(c, 1.06) }); }
    } else if (kind === "trough") {      // a plank water trough
      m.box(-5, 5, -1.8, 1.8, 0.7, 3, { k: "planks", c: [120, 92, 62] }, { top: { k: "flat", c: [150, 118, 80] }, eave: false });   // on two bearers, the water lying a little below its rim
      m.face([[-4.5, -1.3, 3.02], [4.5, -1.3, 3.02], [4.5, 1.3, 3.02], [-4.5, 1.3, 3.02]], { k: "flat", c: [54, 70, 74] }, [0, 0, 0], { nosnow: true, eave: false });
      m.face([[-4.5, 0.2, 3.03], [1.5, 0.2, 3.03], [1.5, 1.3, 3.03], [-4.5, 1.3, 3.03]], { k: "flat", c: [86, 108, 112] }, [0, 0, 0], { nosnow: true, eave: false });
      for (const u of [-3.6, 3.6]) m.sbox(u - 0.6, u + 0.6, -2.2, 2.2, 0, 0.7, { k: "flat", c: [84, 64, 46] });
    } else if (kind === "fence") {       // a stretch of old split-rail fence, a post or two gone
      for (let i = 0; i < 6; i++) { if (i && i < 5 && r(3 + i) < 0.2) continue; const u = -10 + i * 4; m.box(u - 0.45, u + 0.45, -0.45, 0.45, 0, 5.6 - r(9 + i), { k: "planks", c: [112, 88, 62] }, {}); }
      for (const z of [2.2, 4.4]) m.box(-10, 10 - (r(20 + z) < 0.3 ? 6 : 0), -0.25, 0.25, z, z + 0.6, { k: "planks", c: [126, 98, 68] }, {});
    } else if (kind === "logpile") {     // timber stacked to season
      for (let row = 0; row < 3; row++) for (let i = 0; i < 4 - row; i++) m.box(-7, 7, -4 + i * 2.2 + row * 1.1, -2 + i * 2.2 + row * 1.1, row * 1.8, row * 1.8 + 2, { k: "logs", c: [124, 94, 62] }, { top: { k: "logs", c: [138, 106, 70] } });
    } else if (kind === "handcart") {    // a two-wheeled barrow tipped on its legs
      m.box(-4, 4, -2.4, 2.4, 2.2, 3, { k: "planks", c: [128, 96, 64] }, {});
      for (const sd of [-1, 1]) m.box(-4, 4, sd * 2.4 - 0.3, sd * 2.4 + 0.3, 3, 4.4, { k: "planks", c: [116, 88, 58] }, {});
      for (const sd of [-1, 1]) { const pts = []; for (let k = 0; k < 10; k++) { const a = k / 10 * Math.PI * 2; pts.push([1 + Math.cos(a) * 2.2, sd * 2.9, 2.2 + Math.sin(a) * 2.2]); } m.face(pts, { k: "flat", c: [74, 58, 42] }, [1, sd * 9, 2.2]); }
      for (const sd of [-1, 1]) m.box(-9, -4, sd * 1.6 - 0.3, sd * 1.6 + 0.3, 1.2, 1.8, { k: "planks", c: [104, 80, 54] }, {});
    } else if (kind === "fountain") {    // an eight-sided stone basin, a column in the middle and a little bowl spilling over
      // a basin of water: the rim's outer wall, its capstones, the inside of the rim down to the water, and the water
      const ring = (n, r, a) => { const t = (a / n) * Math.PI * 2 + 0.3; return [Math.cos(t) * r, Math.sin(t) * r]; };
      const pool = (rOut, rIn, z0, zr, zw, n, wc) => {
        m.prism(0, 0, rOut + 0.3, rOut, z0, zr, n, { k: "stone", c: [168, 160, 144] });
        for (let i = 0; i < n; i++) {
          const [ax, ay] = ring(n, rOut, i), [bx, by] = ring(n, rOut, i + 1), [cx, cy] = ring(n, rIn, i + 1), [dx, dy] = ring(n, rIn, i);
          m.face([[ax, ay, zr], [bx, by, zr], [cx, cy, zr], [dx, dy, zr]], { k: "flat", c: [182, 174, 158] }, [0, 0, zr - 3], {});   // the capstones
          m.face([[dx, dy, zw], [cx, cy, zw], [cx, cy, zr], [dx, dy, zr]], { k: "stone", c: [130, 124, 112] }, [ax * 1.3, ay * 1.3, (zw + zr) / 2], { zb: zw, abs: true });   // the inside of the rim
        }
        m.face(Array.from({ length: n }, (_, i) => { const [x, y] = ring(n, rIn, i); return [x, y, zw]; }), { k: "water", c: wc }, [0, 0, zw - 3], { nosnow: true, noshadow: true });
      };
      pool(8.2, 7.2, 0, 2.6, 2.0, 8, [70, 112, 124]);
      m.prism(0, 0, 1.4, 1.1, 2.0, 8.5, 8, { k: "stone", c: [176, 168, 150] });
      m.prism(0, 0, 1.2, 3.2, 8.5, 9.6, 8, { k: "stone", c: [170, 162, 146] });
      pool(3.2, 2.7, 9.6, 9.9, 9.6, 8, [96, 140, 150]);
      m.prism(0, 0, 0.5, 0.3, 9.6, 11.4, 6, { k: "stone", c: [180, 172, 154] });
      for (let i = 0; i < 8; i++) {   // water spilling over the bowl's lip in thin falls down into the basin
        const t = (i / 8) * Math.PI * 2 + 0.3 + Math.PI / 8, ux = Math.cos(t), uy = Math.sin(t), px = -uy * 0.35, py = ux * 0.35;
        const top = [ux * 3.5, uy * 3.5, 9.8], bot = [ux * 4.4, uy * 4.4, 2.05];
        const fall = [[top[0] - px, top[1] - py, top[2]], [top[0] + px, top[1] + py, top[2]], [bot[0] + px, bot[1] + py, bot[2]], [bot[0] - px, bot[1] - py, bot[2]]];
        m.face(fall, { k: "water", c: [168, 204, 214], fall: 1 }, [ux * 2, uy * 2, 6], { nosnow: true, noshadow: true, abs: true });
      }
    } else if (kind === "signpost") {    // a fingerpost at a province's edge: an oak post on a stone, one board pointing the way on
      m.prism(0, 0, 2.2, 1.9, 0, 1, 8, { k: "stone", c: [150, 142, 128] });
      m.box(-0.55, 0.55, -0.55, 0.55, 1, 15, { k: "planks", c: [104, 80, 56] }, {});
      m.box(-0.4, 7, -0.75, -0.55, 10.6, 13.6, { k: "planks", c: [196, 170, 120] }, {}); m.box(7, 8.2, -0.75, -0.55, 11.3, 12.9, { k: "planks", c: [196, 170, 120] }, {}); m.box(8.2, 9.2, -0.75, -0.55, 11.8, 12.4, { k: "planks", c: [196, 170, 120] }, {});
      m.cone(0, 0, 1, 15, 1.2, 4, { k: "flat", c: [84, 64, 46] });
    } else if (kind === "cross") {       // a market cross on its steps
      m.prism(0, 0, 5.6, 5.6, 0, 1.3, 8, { k: "stone", c: [156, 148, 132] }); m.prism(0, 0, 3.8, 3.8, 1.3, 2.6, 8, { k: "stone", c: [164, 156, 140] });
      m.box(-0.8, 0.8, -0.8, 0.8, 2.6, 16, { k: "stone", c: [170, 162, 146] }, {});
      m.box(-3, 3, -0.7, 0.7, 12.4, 13.8, { k: "stone", c: [170, 162, 146] }, {});
    } else if (kind === "statue") {      // a figure on a plinth: some old lord, gone green
      m.box(-3.6, 3.6, -3.6, 3.6, 0, 1.2, { k: "stone", c: [150, 142, 128] }, {});
      m.box(-2.8, 2.8, -2.8, 2.8, 1.2, 6.5, { k: "stone", c: [168, 160, 144] }, {});
      const br = [92, 122, 106];
      m.prism(0, 0, 1.9, 1.3, 6.5, 11.5, 8, { k: "flat", c: br }); m.prism(0, 0, 1.0, 0.9, 11.5, 13.4, 8, { k: "flat", c: mul(br, 1.08) });
      m.box(1.2, 1.9, -0.4, 0.4, 9.5, 14.8, { k: "flat", c: mul(br, 0.9) }, {});
    } else if (kind === "maypole") {     // a tall pole, a garland at the top and ribbons pegged out round it
      m.prism(0, 0, 0.6, 0.4, 0, 26, 6, { k: "planks", c: [170, 140, 100] });
      m.prism(0, 0, 2.4, 2.4, 22, 23.2, 10, { k: "flat", c: [86, 128, 60] });
      const RB = [[196, 60, 52], [226, 206, 120], [70, 104, 160], [232, 232, 220], [120, 160, 70]];
      for (let i = 0; i < 10; i++) { const a = i / 10 * Math.PI * 2, g = [Math.cos(a) * 9, Math.sin(a) * 9, 0.1], g2 = [Math.cos(a + 0.2) * 9, Math.sin(a + 0.2) * 9, 0.1];
        m.face([[0, 0, 22.4], g, g2], { k: "flat", c: RB[i % RB.length] }, [0, 0, -50], { eave: false, zb: -9, noshadow: i % 2 === 1 }); }
    } else if (kind === "hens") {        // a few hens pecking about
      const n = 3 + Math.floor(r(1) * 3), HC = [[236, 228, 210], [168, 100, 56], [120, 74, 44], [226, 214, 190]];
      for (let i = 0; i < n; i++) { const u = (r(10 + i) - 0.5) * 16, v = (r(20 + i) - 0.5) * 11, c = HC[Math.floor(r(30 + i) * HC.length)], dir = r(40 + i) < 0.5 ? 1 : -1, peck = r(50 + i) < 0.4;
        const k = 1.45;   // a hen about a quarter of a person's height
        m.prism(u, v, 0.9 * k, 0.7 * k, 0.5 * k, 1.9 * k, 6, { k: "flat", c }); m.prism(u + dir * k, v, 0.45 * k, 0.4 * k, (peck ? 0.4 : 1.8) * k, (peck ? 1.2 : 2.7) * k, 5, { k: "flat", c: mul(c, 1.05) });
        m.prism(u + dir * 1.35 * k, v, 0.18 * k, 0.18 * k, (peck ? 0.6 : 2.3) * k, (peck ? 0.9 : 2.6) * k, 4, { k: "flat", c: [196, 56, 44] });
        m.prism(u - dir * 0.9 * k, v, 0.4 * k, 0.2 * k, 1.4 * k, 2.6 * k, 4, { k: "flat", c: mul(c, 0.85) }); }
    } else if (kind === "cows" || kind === "sheep" || kind === "goats") {   // a few beasts grazing, each its own way round
      const n = kind === "cows" ? 2 + Math.floor(r(1) * 3) : 3 + Math.floor(r(1) * 4);
      const COAT = kind === "cows" ? [[118, 74, 46], [86, 58, 40], [222, 214, 198], [60, 48, 40], [150, 104, 64]] : kind === "sheep" ? [[226, 220, 202], [214, 206, 186], [236, 230, 214], [70, 62, 56]] : [[236, 230, 218], [140, 104, 72], [96, 76, 60], [196, 170, 130]];
      const S = kind === "cows" ? 2.3 : kind === "sheep" ? 1.3 : 1.4, spread = kind === "cows" ? 62 : 40, at = [];   // sized against a person (about 17 tall): a cow's back at about 0.65 of that, a sheep's or a goat's at 0.4
      for (let i = 0; i < n; i++) {
        let u = 0, v = 0;
        for (let t = 0; t < 8; t++) { u = (r(10 + i * 3 + t) - 0.5) * spread; v = (r(20 + i * 3 + t) - 0.5) * spread * 0.7; if (at.every(([a, b]) => Math.hypot(a - u, b - v) > 7 * S + 2)) break; }
        at.push([u, v]);
        const c = COAT[Math.floor(r(30 + i) * COAT.length)], along = r(40 + i) < 0.5, dir = r(50 + i) < 0.5 ? 1 : -1, graze = r(60 + i) < 0.55;
        const L = 3.6 * S, W = 1.35 * S, z0 = 2.4 * S, z1 = (kind === "sheep" ? 5.0 : 4.8) * S, coat = { k: "flat", c }, dark = { k: "flat", c: mul(c, 0.72) };
        const B = (du0, du1, dv0, dv1, h0, h1, mat) => along ? m.box(u + du0, u + du1, v + dv0, v + dv1, h0, h1, mat, {}) : m.box(u + dv0, u + dv1, v + du0, v + du1, h0, h1, mat, {});
        if (kind === "sheep") { B(-L * 0.95, L * 0.95, -W * 1.3, W * 1.3, z0 - 0.4, z1 - 0.6 * S, coat); B(-L * 0.75, L * 0.75, -W * 1.05, W * 1.05, z1 - 0.6 * S, z1 + 0.3 * S, { k: "flat", c: mul(c, 1.04) }); }   // a deep fleece, rounded over the back
        else B(-L, L, -W, W, z0, z1, coat);
        if (kind === "cows" && r(70 + i) < 0.6) B(-L * 0.3, L * 0.4, -W - 0.05, W + 0.05, z0 + 0.6, z1 - 0.3, { k: "flat", c: [232, 226, 212] });   // a pied flank
        for (const fu of [-L * 0.75, L * 0.75]) for (const fv of [-W * 0.6, W * 0.6]) B(fu - 0.35 * S, fu + 0.35 * S, fv - 0.3 * S, fv + 0.3 * S, 0, z0, dark);   // legs
        const hu = dir * (L + 0.9 * S), hz0 = graze ? 0.6 * S : z1 - 0.8 * S, hz1 = graze ? 2.4 * S : z1 + 1.4 * S;
        B(hu - 0.8 * S, hu + 0.8 * S, -W * 0.5, W * 0.5, hz0, hz1, kind === "sheep" ? { k: "flat", c: [92, 82, 72] } : coat);   // the head, down at the grass or up
        if (!graze) B(dir * L - 0.5 * S, dir * L + 0.5 * S, -W * 0.5, W * 0.5, z1 - 1.2 * S, z1 + 0.6 * S, coat);   // the neck
        if (kind === "goats") B(hu - 0.2 * S, hu + 0.2 * S, -W * 0.5, W * 0.5, hz1, hz1 + 1.4 * S, { k: "flat", c: [90, 80, 66] });   // horns
        if (kind === "cows") B(-dir * L - 0.25, -dir * L + 0.25, -0.25, 0.25, z0 - 0.6, z1 - 0.4, dark);   // the tail
      }
    } else if (kind === "stocks") {      // the stocks: two posts and a hinged plank with holes
      for (const u of [-3.4, 3.4]) m.box(u - 0.5, u + 0.5, -0.5, 0.5, 0, 5.2, { k: "planks", c: [104, 80, 56] }, {});
      m.box(-4, 4, -0.6, 0.6, 3, 4.6, { k: "planks", c: [132, 100, 66] }, {});
    } else if (kind === "bench") {       // a plank bench, a little worn
      m.box(-5, 5, -1.3, 1.3, 2.6, 3.2, { k: "planks", c: [138, 106, 70] }, { top: { k: "planks", c: [150, 116, 78] } });
      for (const u of [-3.8, 3.8]) m.box(u - 0.5, u + 0.5, -1, 1, 0, 2.6, { k: "planks", c: [96, 74, 52] }, {});
    } else if (kind === "baskets") {     // wicker baskets of produce
      const n = 2 + Math.floor(r(1) * 3), GOODS = [[170, 52, 40], [112, 140, 58], [204, 160, 76], [150, 92, 52], [96, 70, 110]];
      for (let i = 0; i < n; i++) { const u = (i % 3) * 3.4 - 3.4 + r(7 + i) * 0.8, v = Math.floor(i / 3) * 3.4 + (i % 2) * 0.9, rr = 1.3 + r(3 + i) * 0.5;
        m.prism(u, v, rr * 0.85, rr, 0, 2.2, 8, { k: "flat", c: mul([150, 116, 70], 0.85 + r(9 + i) * 0.3) });
        m.cone(u, v, rr * 0.92, 2.2, 0.7, 8, { k: "flat", c: GOODS[Math.floor(r(11 + i) * GOODS.length)] }); }
    } else if (kind === "pots") {        // clay jars and pots
      const n = 2 + Math.floor(r(1) * 3);
      for (let i = 0; i < n; i++) { const u = (i % 3) * 2.8 - 2.8 + r(5 + i), v = Math.floor(i / 3) * 2.8 + (i % 2) * 0.7, s0 = 0.8 + r(3 + i) * 0.6, c = mul([170, 102, 66], 0.85 + r(13 + i) * 0.3);
        m.prism(u, v, 1.0 * s0, 1.7 * s0, 0, 2 * s0, 8, { k: "flat", c }); m.prism(u, v, 1.7 * s0, 0.8 * s0, 2 * s0, 3.6 * s0, 8, { k: "flat", c: mul(c, 1.05) });
        m.prism(u, v, 0.8 * s0, 0.95 * s0, 3.6 * s0, 4.2 * s0, 8, { k: "flat", c: mul(c, 0.9) }); }
    } else if (kind === "debris") {      // odd planks, a broken crate and stones left lying about
      for (let i = 0; i < 3 + Math.floor(r(1) * 3); i++) { const u = (r(20 + i) - 0.5) * 10, v = (r(30 + i) - 0.5) * 8, L2 = 2 + r(40 + i) * 4, c = mul([128, 100, 68], 0.75 + r(50 + i) * 0.4);
        if (r(60 + i) < 0.5) m.box(u - L2, u + L2, v - 0.5, v + 0.5, 0, 0.5, { k: "planks", c }, {}); else m.box(u - 0.5, u + 0.5, v - L2, v + L2, 0, 0.5, { k: "planks", c }, {}); }
      if (r(2) < 0.6) m.box(-1.5, 1.8, -1.2, 1.8, 0, 2.2, { k: "planks", c: [120, 94, 62] }, {});
      for (let i = 0; i < 3; i++) { const u = (r(70 + i) - 0.5) * 9, v = (r(80 + i) - 0.5) * 7, rr = 0.6 + r(90 + i) * 0.7; m.prism(u, v, rr, rr * 0.6, 0, rr, 5, { k: "stone", c: [146, 140, 128] }); }
    } else if (kind === "cartload") {    // a parked cart loaded with sacks
      m.box(-6, 6, -3.2, 3.2, 3, 4, { k: "planks", c: [130, 98, 64] }, {});
      for (const sd of [-1, 1]) m.box(-6, 6, sd * 3.2 - 0.4, sd * 3.2 + 0.4, 4, 6, { k: "planks", c: [118, 88, 58] }, {});
      for (const sd of [-1, 1]) { const pts = []; for (let k = 0; k < 12; k++) { const a = k / 12 * Math.PI * 2; pts.push([Math.cos(a) * 2.8, sd * 3.9, 2.8 + Math.sin(a) * 2.8]); } m.face(pts, { k: "flat", c: [92, 70, 48] }, [0, sd * 9, 2.8]); }
      m.box(6, 12, -0.4, 0.4, 3, 3.8, { k: "planks", c: [110, 84, 56] }, {});
      for (let i = 0; i < 4; i++) { const u = -4 + i * 2.7, v = (i % 2) * 1.4 - 0.7, c = mul([186, 166, 122], 0.9 + r(5 + i) * 0.2); m.prism(u, v, 1.4, 1.2, 4, 6.6, 7, { k: "flat", c }); m.cone(u, v, 1.2, 6.6, 0.9, 7, { k: "flat", c: mul(c, 1.06) }); }
    } else if (kind === "goods") {       // barrels, a crate and sacks stacked together outside a door
      for (let i = 0; i < 2; i++) { const u = -3 + i * 4.4, v = -1.5; m.prism(u, v, 2, 2.2, 0, 5.2, 8, { k: "planks", c: [128, 90, 56] }); m.prism(u, v, 2.05, 2.05, 5.2, 5.3, 8, { k: "flat", c: [70, 54, 40] }); }
      m.box(-1, 3, 1.8, 5.4, 0, 3.6, { k: "planks", c: [150, 116, 76] }, {});
      for (let i = 0; i < 2; i++) { const u = -4 + i * 2.6, v = 3.2, c = mul([184, 164, 120], 0.9 + r(5 + i) * 0.2); m.prism(u, v, 1.4, 1.2, 0, 2.8, 7, { k: "flat", c }); m.cone(u, v, 1.2, 2.8, 1, 7, { k: "flat", c: mul(c, 1.06) }); }
    }
    m.anchor = [0, 0];
    return m;
  }

  // ---------------------------------------------------------------- bridges
  // o: { len, hw (ground-plane px), dx, dy (ground-plane direction), stone, ww (water width) }
  const SQ2 = Math.SQRT2;
  function bridgeShape(o) {
    const Lu = o.len / SQ2, W = o.hw / SQ2 * 1.4, wu = (o.ww || (o.len - 40) / 1.6) / SQ2;
    const span = Math.min(Lu * 0.78, wu * 1.25 + 6), n = o.stone ? Math.max(1, Math.ceil(span / 46)) : 1, pier = 4;
    const each = (span - pier * (n - 1)) / n, Ha = o.stone ? Math.min(each * 0.36, 12) : Math.min(each * 0.24, 7.5), Hd = Ha + (o.stone ? 4 : 2.6);
    if (o.draw) return { Lu, W, span, Hd: 3, deck: () => 3, arch: () => null };   // a drawbridge: a flat timber deck on piles
    const deck = (sx) => { const q = Math.min(1, Math.abs(sx) / (Lu / 2)); return Hd * Math.max(0, 1 - Math.pow(q, 2.6)); };
    const arch = (sx) => {   // the soffit height over an opening, or null where the bridge is solid to the ground
      if (Math.abs(sx) > span / 2) return null;
      const k = Math.min(n - 1, Math.floor((sx + span / 2) / (each + pier))), c0 = -span / 2 + k * (each + pier), t = (sx - c0) / each;
      if (t < 0 || t > 1) return null;
      const f = 2 * t - 1; return Ha * Math.sqrt(Math.max(0, 1 - f * f)) - 1.5;
    };
    return { Lu, W, span, Hd, deck, arch, n, each, pier };
  }
  function bridgeModel(o) {
    const m = new Model(Math.round(o.len * 7 + o.hw)), B = bridgeShape(o), { Lu, W } = B;
    const ex = [(o.dx + o.dy) / 2 * SQ2, (o.dy - o.dx) / 2 * SQ2], nx = [-ex[1], ex[0]];
    const P = (sx, so, z) => [ex[0] * sx + nx[0] * so, ex[1] * sx + nx[1] * so, z];
    const N = Math.max(16, Math.round(Lu / 2.5)), ds = Lu / N;
    const stoneM = { k: "stone", c: [132, 122, 106], moss: 1 }, deckM = o.stone ? { k: "setts", c: [118, 108, 94] } : { k: "planks", c: [124, 94, 62] };
    const wood = { k: "planks", c: [104, 78, 52] }, dark = { k: "planks", c: [82, 62, 44] };
    const par = o.stone ? 3.6 : 0, pt = 1.4;
    const dbl = (pts, mat, ctr, opt) => {   // a thin board seen from both sides
      m.face(pts, mat, ctr, opt);
      const c = pts.reduce((a, q) => [a[0] + q[0] / pts.length, a[1] + q[1] / pts.length, a[2] + q[2] / pts.length], [0, 0, 0]);
      m.face(pts, mat, [2 * c[0] - ctr[0], 2 * c[1] - ctr[1], 2 * c[2] - ctr[2]], opt);
    };
    for (let k = 0; k < N; k++) {
      const s0 = -Lu / 2 + k * ds, s1 = s0 + ds, z0 = B.deck(s0), z1 = B.deck(s1), a0 = B.arch(s0), a1 = B.arch(s1);
      const ctr = P((s0 + s1) / 2, 0, Math.min(z0, z1) - 6);
      // the deck (on a drawbridge, the lifting leaf next to the gate is darker, with iron straps)
      const leaf = o.draw && ((s0 + s1) / 2) * (o.gateEnd || 1) > Lu / 2 - Math.min(16, Lu * 0.4);
      const dm = leaf ? { k: "planks", c: (Math.round((s0 + Lu) / ds) % 4 === 0) ? [60, 56, 52] : [104, 78, 50] } : deckM;
      if (!o.stone && !leaf) {   // a timber deck: boards laid across, each its own shade, with dark gaps between
        const sg = s0 + (s1 - s0) * 0.86, zg = z0 + (z1 - z0) * 0.86, bc = mul([128, 98, 66], 0.82 + 0.3 * hash(k, o.x & 255));
        m.face([P(s0, -W, z0), P(sg, -W, zg), P(sg, W, zg), P(s0, W, z0)], { k: "planks", c: bc }, ctr, { abs: true });
        m.face([P(sg, -W, zg), P(s1, -W, z1), P(s1, W, z1), P(sg, W, zg)], { k: "flat", c: [52, 40, 30] }, ctr, { abs: true });
      } else
      m.face([P(s0, -W + (o.draw ? 0 : pt), z0), P(s1, -W + (o.draw ? 0 : pt), z1), P(s1, W - (o.draw ? 0 : pt), z1), P(s0, W - (o.draw ? 0 : pt), z0)], dm, ctr, { abs: true });
      if (o.stone) {
        const b0 = a0 == null ? -2 : a0, b1 = a1 == null ? -2 : a1;
        for (const sd of [-1, 1]) {
          const c2 = P((s0 + s1) / 2, sd * (W - pt / 2), Math.min(z0, z1) - 2), cin = P((s0 + s1) / 2, sd * (W - pt / 2), z0 + par / 2);   // (inside the parapet, so its face toward the deck shows)
          m.face([P(s0, sd * W, b0), P(s1, sd * W, b1), P(s1, sd * W, z1 + par), P(s0, sd * W, z0 + par)], stoneM, c2, { zb: -2, abs: true });   // spandrel and parapet
          m.face([P(s0, sd * (W - pt), z0), P(s1, sd * (W - pt), z1), P(s1, sd * (W - pt), z1 + par), P(s0, sd * (W - pt), z0 + par)], stoneM, cin, { zb: z0, abs: true });
          // the coping: a dressed capstone along the parapet, jutting a little either side
          const cop = { k: "flat", c: mul([150, 142, 126], 0.92 + 0.14 * hash(k, 3 + sd)) }, cz0 = z0 + par + 0.6, cz1 = z1 + par + 0.6, co = 0.35;
          m.face([P(s0, sd * (W + co), cz0), P(s1, sd * (W + co), cz1), P(s1, sd * (W - pt - co), cz1), P(s0, sd * (W - pt - co), cz0)], cop, P((s0 + s1) / 2, sd * (W - pt / 2), -5), { abs: true });
          m.face([P(s0, sd * (W + co), z0 + par - 0.2), P(s1, sd * (W + co), z1 + par - 0.2), P(s1, sd * (W + co), cz1), P(s0, sd * (W + co), cz0)], { k: "flat", c: mul(cop.c, 0.9) }, P((s0 + s1) / 2, sd * (W - pt / 2), z0 + par), { zb: z0 + par, abs: true });
          if (a0 != null && a1 != null) {   // a ring of dressed voussoirs round the arch, a pale keystone at its crown
            const sm = (s0 + s1) / 2, oi = Math.floor((sm + B.span / 2) / (B.each + B.pier)), crown = Math.abs(sm - (-B.span / 2 + oi * (B.each + B.pier) + B.each / 2)) < ds * 0.6;
            const vc = crown ? [158, 148, 130] : k % 2 ? [118, 108, 94] : [98, 90, 80], vw = 2.8;
            m.face([P(s0, sd * (W + 0.3), a0), P(s1, sd * (W + 0.3), a1), P(s1, sd * (W + 0.3), a1 + vw), P(s0, sd * (W + 0.3), a0 + vw)], { k: "flat", c: mul(vc, 0.94 + 0.1 * hash(k, 9)) }, P(sm, 0, a0), { zb: a0, abs: true });
            m.face([P(s0, sd * (W + 0.3), a0), P(s1, sd * (W + 0.3), a1), P(s1, sd * W, a1), P(s0, sd * W, a0)], { k: "flat", c: [70, 66, 60] }, P(sm, 0, a0 + 2), { abs: true });
          } else if (Math.abs((s0 + s1) / 2) < B.span / 2) {   // a pier standing in the river: dark and weed-stained up to the flood line
            m.face([P(s0, sd * (W + 0.08), -2), P(s1, sd * (W + 0.08), -2), P(s1, sd * (W + 0.08), 1.6), P(s0, sd * (W + 0.08), 1.6)], { k: "stone", c: [86, 90, 74] }, P((s0 + s1) / 2, 0, 0), { zb: -2, abs: true });
          }
        }
      } else {
        for (const sd of [-1, 1]) {
          const c2 = P((s0 + s1) / 2, sd * (W - 2), Math.min(z0, z1) - 2);
          m.face([P(s0, sd * W, z0 - 1.6), P(s1, sd * W, z1 - 1.6), P(s1, sd * W, z1), P(s0, sd * W, z0)], dark, c2, { eave: false });             // the fascia beam
          if (a0 != null && a1 != null) m.face([P(s0, sd * W, a0), P(s1, sd * W, a1), P(s1, sd * W, a1 + 1.8), P(s0, sd * W, a0 + 1.8)], dark, c2, { eave: false });   // the timber arch
          if (!o.draw) {
            dbl([P(s0, sd * W, z0 + 3.4), P(s1, sd * W, z1 + 3.4), P(s1, sd * W, z1 + 4.2), P(s0, sd * W, z0 + 4.2)], wood, P((s0 + s1) / 2, 0, z0), { eave: false });   // the hand rail
            m.face([P(s0, sd * (W - 0.6), z0 + 4.2), P(s1, sd * (W - 0.6), z1 + 4.2), P(s1, sd * (W + 0.3), z1 + 4.2), P(s0, sd * (W + 0.3), z0 + 4.2)], { k: "planks", c: [150, 124, 90] }, P((s0 + s1) / 2, sd * W, z0), { abs: true });   // its top, worn pale by hands
            dbl([P(s0, sd * W, z0 + 1.5), P(s1, sd * W, z1 + 1.5), P(s1, sd * W, z1 + 2.0), P(s0, sd * W, z0 + 2.0)], dark, P((s0 + s1) / 2, 0, z0), { eave: false });   // and a mid rail
          }
        }
      }
    }
    if (o.draw) {   // piles under the deck, and the lifting chains running up from the leaf into the gatehouse
      const g = o.gateEnd || 1, leafL = Math.min(16, Lu * 0.4);
      for (let sx = -Lu / 2 + 3; sx < Lu / 2 - leafL; sx += 7) for (const sd of [-1, 1]) { const pp = P(sx, sd * (W - 0.8), 0); m.box(pp[0] - 0.8, pp[0] + 0.8, pp[1] - 0.8, pp[1] + 0.8, -2, 1.6, dark, {}); }
      const iron = { k: "flat", c: [44, 42, 40] };
      for (const sd of [-1, 1]) for (let k = 0; k <= 12; k++) {
        const t = k / 12, sx = g * (Lu / 2 - leafL + 1.5 + t * (leafL + 4)), z = 3 + t * 21, pp = P(sx, sd * (W - 0.6), 0);
        m.box(pp[0] - 0.35, pp[0] + 0.35, pp[1] - 0.35, pp[1] + 0.35, z, z + 1.6, iron, { top: null });
      }
    } else if (!o.stone) {   // posts: railing posts, and struts from the arch up to the deck
      for (let sx = -Lu / 2 + 2; sx <= Lu / 2 - 1; sx += 4.5) for (const sd of [-1, 1]) {
        const z = B.deck(sx), a = B.arch(sx), at = (so, z0, z1) => { const p0 = P(sx, so, 0); return [p0[0], p0[1], z0, z1]; };
        const pp = at(sd * W, 0, 0);
        m.box(pp[0] - 0.5, pp[0] + 0.5, pp[1] - 0.5, pp[1] + 0.5, z - 1.6, z + 4.4, wood, {});
        if (a != null && z - a > 3) m.box(pp[0] - 0.45, pp[0] + 0.45, pp[1] - 0.45, pp[1] + 0.45, a + 1, z - 1.6, dark, {});
        if (a == null && z > 2.5) m.box(pp[0] - 0.6, pp[0] + 0.6, pp[1] - 0.6, pp[1] + 0.6, -2, z - 1.6, dark, {});
        if (sx + 4.5 <= Lu / 2 - 1) {   // a diagonal brace in each bay of the railing
          const x1 = sx + 4.5, za = z, zb = B.deck(x1), up = Math.round((sx + Lu) / 4.5) % 2;
          const lo = up ? [sx, za + 0.1] : [x1, zb + 0.1], hi = up ? [x1, zb + 3.3] : [sx, za + 3.3];
          dbl([P(lo[0], sd * (W + 0.05), lo[1]), P(lo[0], sd * (W + 0.05), lo[1] + 0.55), P(hi[0], sd * (W + 0.05), hi[1]), P(hi[0], sd * (W + 0.05), hi[1] - 0.55)], wood, P((sx + x1) / 2, 0, za + 1.5), { eave: false });
        }
      }
      for (const e of [-1, 1]) {   // a bent of piles where the arch springs from the bank, cross-braced
        const sx = e * B.span / 2, z = B.deck(sx);
        for (const so of [-W + 0.8, 0, W - 0.8]) { const q = P(sx, so, 0); m.box(q[0] - 0.7, q[0] + 0.7, q[1] - 0.7, q[1] + 0.7, -3, z - 1.4, dark, {}); }
        for (const sg of [-1, 1]) m.face([P(sx, -sg * (W - 0.8), -1.5), P(sx, -sg * (W - 0.8), -0.8), P(sx, sg * (W - 0.8), z - 1.6), P(sx, sg * (W - 0.8), z - 2.3)], wood, P(sx - e, 0, z / 2), { eave: false });
      }
    } else {   // piers and their cutwaters; and a squared newel at each end of each parapet
      const { n, pier, each } = B, cw = { k: "stone", c: [120, 112, 98] };
      for (let j = 0; j < n - 1; j++) {
        const sc = -B.span / 2 + (j + 1) * each + j * pier + pier / 2, zc = Math.max(3, B.arch(sc - pier / 2 - 1) ?? 4) * 0.6;
        for (const sd of [-1, 1]) {
          const A = (z) => P(sc - pier / 2, sd * W, z), Bp = (z) => P(sc + pier / 2, sd * W, z), T = (z) => P(sc, sd * (W + pier * 0.75), z), ins = P(sc, sd * (W - 1), zc / 2), ap = P(sc, sd * W, zc + 2.4);
          m.face([A(-2), T(-2), T(zc), A(zc)], cw, ins, { zb: -2, abs: true });
          m.face([T(-2), Bp(-2), Bp(zc), T(zc)], cw, ins, { zb: -2, abs: true });
          m.face([A(zc), T(zc), ap], { k: "stone", c: [138, 130, 114] }, P(sc, sd * W, zc - 1), { abs: true });
          m.face([T(zc), Bp(zc), ap], { k: "stone", c: [138, 130, 114] }, P(sc, sd * W, zc - 1), { abs: true });
          m.face([A(-2), T(-2), T(1.4), A(1.4)], { k: "stone", c: [84, 88, 72] }, ins, { zb: -2, abs: true });   // the waterline
          m.face([T(-2), Bp(-2), Bp(1.4), T(1.4)], { k: "stone", c: [84, 88, 72] }, ins, { zb: -2, abs: true });
        }
      }
      for (const e of [-1, 1]) for (const sd of [-1, 1]) {
        const sx = e * (Lu / 2 - 1.2), z = B.deck(sx), q = P(sx, sd * (W - pt / 2), 0), h = 1.25;
        m.box(q[0] - h, q[0] + h, q[1] - h, q[1] + h, z - 1, z + par + 1.8, { k: "stone", c: [128, 120, 106] }, { top: { k: "flat", c: [156, 148, 132] } });
      }
    }
    m.anchor = [0, 0];
    return m;
  }
  // ---------------------------------------------------------------- under construction
  // the same model built only up to a height (level of 8 of its full height), with timber scaffolding round it
  function building3(m, level) {
    if (!level || level >= 8) return m;
    let zmax = 0, u0 = Infinity, u1 = -Infinity, v0 = Infinity, v1 = -Infinity;
    for (const f of m.f) for (const p of f.pts) { zmax = Math.max(zmax, p[2]); if (p[2] < 1) { u0 = Math.min(u0, p[0]); u1 = Math.max(u1, p[0]); v0 = Math.min(v0, p[1]); v1 = Math.max(v1, p[1]); } }
    const zc = Math.max(4, zmax * level / 8), o = new Model(m.seed);
    for (const f of m.f) {
      if (Math.min(...f.pts.map((p) => p[2])) >= zc) continue;
      let pts = f.pts;
      if (Math.max(...pts.map((p) => p[2])) > zc) {   // clip the face to z <= zc
        const out = [];
        for (let i = 0; i < pts.length; i++) {
          const a = pts[i], b = pts[(i + 1) % pts.length], ia = a[2] <= zc, ib = b[2] <= zc;
          if (ia) out.push(a);
          if (ia !== ib) { const t = (zc - a[2]) / (b[2] - a[2]); out.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, zc]); }
        }
        if (out.length < 3) continue;
        pts = out;
      }
      const c = pts.reduce((a, q) => [a[0] + q[0] / pts.length, a[1] + q[1] / pts.length, a[2] + q[2] / pts.length], [0, 0, 0]);
      o.face(pts, f.mat, [c[0] - f.n[0], c[1] - f.n[1], c[2] - f.n[2]], { dec: f.dec, zb: f.zb, top: f.top != null ? Math.min(f.top, zc) : f.top, nosnow: true });
    }
    if (isFinite(u0)) {
      const P = { k: "flat", c: [96, 74, 50] }, L = { k: "planks", c: [150, 118, 80] }, g = 2.5, a = u0 - g, b = u1 + g, c0 = v0 - g, c1 = v1 + g, top = zc + 5;
      const posts = []; for (const [p0, p1, q] of [[a, b, c1], [a, b, c0]]) { const n = Math.max(1, Math.round((p1 - p0) / 14)); for (let i = 0; i <= n; i++) posts.push([p0 + (p1 - p0) * i / n, q]); }
      for (const [p0, p1, q] of [[c0, c1, a], [c0, c1, b]]) { const n = Math.max(1, Math.round((p1 - p0) / 14)); for (let i = 1; i < n; i++) posts.push([q, p0 + (p1 - p0) * i / n]); }
      for (const [u, v] of posts) o.box(u - 0.6, u + 0.6, v - 0.6, v + 0.6, 0, top, P, { top: null });
      for (let z = 8; z < top; z += 8) {   // ledgers all round, and a plank walk at each lift on the two near sides
        o.box(a - 0.4, b + 0.4, c1 - 0.4, c1 + 0.4, z - 0.6, z, P); o.box(b - 0.4, b + 0.4, c0, c1, z - 0.6, z, P);
        o.box(a - 0.4, b + 0.4, c0 - 0.4, c0 + 0.4, z - 0.6, z, P); o.box(a - 0.4, a + 0.4, c0, c1, z - 0.6, z, P);
      }
      o.box(a, b, c1 - 0.2, c1 + 2.6, top - 5.6, top - 5, L); o.box(b - 0.2, b + 2.6, c0, c1, top - 5.6, top - 5, L);
    }
    o.anchor = m.anchor; o.U = m.U; o.V = m.V; o.chims = [];
    return o;
  }

  // ---------------------------------------------------------------- caches and the public face
  const cache = new Map();
  // a sprite let go: its canvases emptied at once, so the graphics memory comes back now and not whenever they are collected
  const free = (sp) => { if (sp) for (const v of Object.values(sp)) if (v instanceof HTMLCanvasElement) v.width = v.height = 0; };
  let deadline = Infinity, nowLeft = 2;   // sprites are built a few at a time, so a new view never stalls a frame for long
  // small things seen up close (people, carts, market stalls) are drawn at more pixels per unit, so they stay crisp at street zoom
  const fine = (k, make) => () => { const o = OUT; if (OUT === OUT_HI) OUT = OUT_HI * k; try { return make(); } finally { OUT = o; } };
  // ---- the sharp pictures (made for close views) are large, and a tour of the towns would keep every one ever made: past
  // HI_MAX pixels of them, those not drawn for a few seconds are let go, the longest unused first. gen counts every time
  // pictures are let go, for whoever holds on to one (see spriteFor in village.js)
  const HI_MAX = 48e6, HI_IDLE = 5000;
  let gen = 0, hiPx = 0, tnow = 0;
  const pxOf = (sp) => { let n = 0; for (const v of Object.values(sp)) if (v instanceof HTMLCanvasElement) n += v.width * v.height; return n; };
  const drop = (k, v) => { if (v && v._px) hiPx -= v._px; free(v); cache.delete(k); };
  const trim = () => {
    const old = []; for (const [k, v] of cache) if (v && v._px && v._at < tnow - HI_IDLE) old.push([k, v]);
    old.sort((a, b) => a[1]._at - b[1]._at);
    for (const [k, v] of old) { if (hiPx <= HI_MAX * 0.7) break; drop(k, v); }
    gen++;
  };
  const get = (key, make) => {
    const hi = OUT !== OUT_LO; key = OUT + key; let v = cache.get(key);
    if (!v) { if (performance.now() > deadline) return null; v = make(); cache.set(key, v); if (v && hi) { v._px = pxOf(v); hiPx += v._px; if (hiPx > HI_MAX) trim(); } }
    if (v) v._at = tnow;
    return v;
  };
  const metaCache = new Map();
  function meta(id, stage, variant = 0) {
    const key = id + (stage || 0) + "|" + variant;
    if (metaCache.has(key)) return metaCache.get(key);
    const r = (() => {
      const m = modelOf(id, stage, variant);
      let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity, eu = 0, ev = 0;
      for (const f of m.f) for (const p of f.pts) if (p[2] < 1.5) { eu = Math.max(eu, Math.abs(p[0])); ev = Math.max(ev, Math.abs(p[1])); }   // the real footprint, wings and lean-tos included
      for (const f of m.f) for (const p of f.pts) { const q = proj(p); x0 = Math.min(x0, q[0]); x1 = Math.max(x1, q[0]); y0 = Math.min(y0, q[1]); y1 = Math.max(y1, q[1]); }
      const an = m.anchor;
      return { w: Math.round(x1 - x0), h: Math.round(y1 - y0), ax: Math.round(an[0] - x0), ay: Math.round(an[1] - y0), U: Math.max(m.U || 0, Math.ceil(eu * 2)), V: Math.max(m.V || 0, Math.ceil(ev * 2)), cy: an[1] };   // cy: how far the anchor sits below the footprint's centre
    })();
    metaCache.set(key, r); return r;
  }
  return {
    get OUT() { return OUT; },
    // which detail sprites are made (and looked up) at: "hi" for close views, "lo" (a ninth of the pixels) for the wide view
    detail: (d) => { const was = OUT === OUT_HI ? "hi" : "lo"; if (d) OUT = d === "hi" ? OUT_HI : OUT_LO; return was; },
    has: (key) => cache.has(key),
    meta,
    frameStart: (ms) => { tnow = performance.now(); deadline = tnow + ms; nowLeft = 2; },
    get gen() { return gen; },
    // let go of every picture made for another season: kept, they pile up with each change of season until the browser
    // has no room left for new ones, and the map comes up as bare ground and lamps
    purge: (keep, keep2) => { const re = /(?:spring|summer|autumn|winter)(?:>[a-z]+:\d)?/; for (const k of [...cache.keys()]) { const m = re.exec(k); if (m && m[0] !== keep && m[0] !== keep2) drop(k, cache.get(k)); } gen++; },   // (keep: the season, or the day of a turn; keep2: the people's, who dress for the season by name)
    sinfo,
    // every picture drawn again from scratch (the browser threw its canvases away when it ran short of graphics memory)
    clear: () => { cache.clear(); hiPx = 0; gen++; },
    pending: () => performance.now() > deadline,
    building: (id, stage, variant, face, season, level = 0, wear = 0) => get(`b${id}|${stage}|${variant}|${face}|${season}|${level}|${wear}`, () => {
      let m = building3(modelOf(id, stage, variant), level);
      if (face === "u") m = m.mirror();
      WEAR = wear / 3; try { return render(m, season); } finally { WEAR = 0; }
    }),
    row: (u, face, season, wear = 0) => get(`r${u.w}|${u.d}|${u.v}|${!!u.back}|${!!u.shop}|${face}|${season}|${wear}`, () => {
      let m = rowModel(u); if (face === "u") m = m.mirror(); WEAR = wear / 3; try { return render(m, season); } finally { WEAR = 0; }
    }),
    rowSpec,
    rowMeta: (u) => { const sp = rowSpec(u); const w = sp.w, d = sp.d, top = sp.h + (sp.roof === "v" ? sp.w * 0.72 : sp.d * 0.42) + 2; return { w: Math.round(w + d), h: Math.round((w + d) / 2 + top), ax: Math.round((w + d) / 2), ay: Math.round((w + d) / 2 + top), U: w, V: d }; },
    grove: (n, season) => get(`g${n}|${season}`, () => grove(n, season)),
    bush: (n, season) => get(`b${n}|${season}`, () => grove(n, season, true)),
    tree: (n, season) => get(`lt${n}|${season}`, () => grove(n, season, false, true)),
    loadTextures, treesReady, loadTrees, texAt: (k, x, y) => texAt(k, x, y), texTint: (k, x, y, b) => texTint(k, x, y, b), hasTex: (k) => hasTex(k), texMean: (k) => TEX.t[k] && TEX.t[k].mean,
    wall: (pa, pb, kind, season, level = 0) => get(`w${(pb.x - pa.x).toFixed(1)},${(pb.y - pa.y).toFixed(1)},${kind},${season}|${level}`, () => { const w = wallModel(pa, pb, kind); w.anchor = [0, 0]; const m = building3(w, level); m.anchor = [0, 0]; const r = render(m, season); return r; }),
    tower: (kind, tall, season) => get(`t${kind}${tall}${season}`, () => render(towerModel(kind, tall), season)),
    yard: (w, d, kind, seed, open, season) => get(`y${w}|${d}|${kind}|${seed}|${open}|${season}`, () => render(yardModel(w, d, kind, seed, open, domOf(season)), season)),
    prop: (kind, seed, rot, season) => get(`p${kind}|${seed}|${rot}|${season}`, (kind === "stall" ? (f) => fine(2, f) : (f) => f)(() => { HSEAS = domOf(season); let m = propModel(kind, seed); if (PROP_BIG[kind]) m = m.scaled(PROP_BIG[kind]); else if (!PROP_FULL.has(kind)) m = m.scaled(1.2 + 0.06 * (seed % 3)); if (rot === "v") m = m.mirror(); else if (rot && rot[0] === "a") m = m.rotated(+rot.slice(1)); return render(m, season); })),
    bridge: (o, season) => get(`br${o.x},${o.y},${o.len},${o.hw},${(+o.dx || 0).toFixed(3)},${(+o.dy || 0).toFixed(3)},${o.ww || 0},${o.stone},${o.draw ? o.gateEnd : 0},${season}`, () => render(bridgeModel(o), season)),
    gatehouse: (o, season) => get(`gh${o.dir.x.toFixed(3)},${o.dir.y.toFixed(3)},${o.gap},${o.kind},${season}`, () => render(gatehouseModel(o.dir, o.gap, o.kind), season)),
    // the height of the deck at a ground-plane distance along the bridge from its middle (for villagers crossing)
    bridgeDeck: (o, al) => { const B = bridgeShape(o); return B.deck(al / SQ2); },
    mill: (season) => get(`m${season}`, () => render(millModel(), season)),
    watermill: (axis, side, fr, season) => get(`wm${axis}${side}|${fr}|${season}`, () => render(watermillModel(axis, side, fr), season)),
    WM_FR,
    // a carrier's wagon (without its horse), heading one of the four ways along the grid
    cart: (dir, load, season) => get(`ct${dir}|${load}|${season}`, fine(2, () => render(turned(cartModel(load), dir), season))),
    // the horse in its shafts, 13 paces ahead of the wagon's front: gait "s" (standing), "w" (walking) or "g" (galloping), fr the frame of it (0-3)
    cartHorse: (dir, load, season, gait = "s", fr = 0) => { const f = gait === "s" ? 0 : fr & 3, k = `ch${dir}|${load % 5}|${gait}${f}|${season}`;
      return get(k, fine(2, () => { const m = new Model(1800 + load % 5); horseModel(m, 0, CART_COATS[load % 5], gait, f, true); m.anchor = [0, 0]; return render(turned(m, dir), season); })); },
    cartHorsePeek: (dir, load, season, gait = "s", fr = 0) => cache.get(OUT + `ch${dir}|${load % 5}|${gait}${gait === "s" ? 0 : fr & 3}|${season}`) || null,
    figureNow(body, tone, pose, flip, season) { if (nowLeft <= 0) return null; nowLeft--; const d = deadline; deadline = Infinity; try { return this.figure(body, tone, pose, flip, season); } finally { deadline = d; } },   // made now, whatever this frame's budget
    figurePeek: (body, tone, pose, flip, season) => cache.get(OUT + `fg${body}|${tone}|${pose}|${flip ? 1 : 0}|${season}`) || null,   // only if already made
    figure: (body, tone, pose, flip, season) => get(`fg${body}|${tone}|${pose}|${flip ? 1 : 0}|${season}`, fine(3, () => { let m = figureModel(body, tone, pose); if (flip) m = m.mirror(); return render(m, season); })),
  };
})();
