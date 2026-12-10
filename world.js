/* 战地化学 Combat Chemistry · 地图生成：地面纹理、河流湖泊、建筑、森林、营地、实验室、泵站和水下沉船区。
   坐标单位是“美术像素”，碰撞网格每格 8 像素。 */
(() => {
  'use strict';
  const P = window.Pixel;
  const CELL = 8, T = 8;
  const F = { MOVE: 1, SHOT: 2, SIGHT: 4, DEEP: 8, SHALLOW: 16 };
  const WALL = F.MOVE | F.SHOT | F.SIGHT, SOLID = F.MOVE | F.SHOT, LOW = F.MOVE;
  // 能按空格翻过去的矮东西，和翻的动作：hop 跳过去（石头、花槽）、rail 单手撑着侧身翻（木栅栏、油桶）、slide 侧身从台面上滑过去（桌子、台面）、mantle 先爬上去再跳下来（沙袋墙、木箱堆、柴堆）
  const VAULT_FURN = { table: ['slide', '桌子'], desk: ['slide', '办公桌'], counter: ['slide', '台面'], bench: ['slide', '实验台'], planter: ['hop', '花槽'] };

  /* ---------- 工具 ---------- */
  // 高清：画布内部是 ART 倍像素，绘制时仍用“美术像素”坐标（ctx 自带缩放）
  const ART = P.ART || 1, HP = 1 / ART;
  const canvas = (w, h) => { const c = document.createElement('canvas'); c.width = Math.round(w * ART); c.height = Math.round(h * ART); c.ww = w; c.wh = h; return c; };
  const ctx2d = cv => { const c = cv.getContext('2d'); c.imageSmoothingEnabled = false; c.setTransform(ART, 0, 0, ART, 0, 0); c.art = ART; return c; };
  const rng = P.rng;
  const clamp = (v, a, b) => v < a ? a : v > b ? b : v;
  const BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];
  function R(c, x, y, w, h, col) {
    const s = c.art || 1, q = v => Math.round(v * s) / s;
    c.fillStyle = col; c.fillRect(q(x), q(y), Math.max(1 / s, q(w)), Math.max(1 / s, q(h)));
  }
  function disc(c, cx, cy, rx, ry, col) {
    const erase = col === null, s = c.art || 1, st = 1 / s;
    if (!erase) c.fillStyle = col;
    for (let Y = Math.floor((cy - ry) * s); Y <= Math.ceil((cy + ry) * s); Y++) {
      const y = Y / s, t = (y + st / 2 - cy) / ry; if (Math.abs(t) > 1) continue;
      const half = rx * Math.sqrt(1 - t * t), x0 = Math.round((cx - half) * s) / s, w = Math.max(st, Math.round(half * 2 * s) / s);
      if (erase) c.clearRect(x0, y, w, st); else c.fillRect(x0, y, w, st);
    }
  }
  // 给道具精灵描一圈 1 个高清像素的深色边，远看更清楚
  function crisp(cv, dark = .5) {
    if (ART < 2) return cv;
    P.texturize && P.texturize(cv);
    const c = cv.getContext('2d'), W = cv.width, H = cv.height, img = c.getImageData(0, 0, W, H), d = img.data, out = new Uint8ClampedArray(d);
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      const o = (y * W + x) * 4; if (d[o + 3] > 40) continue;
      let src = -1;
      for (const [dx, dy] of [[0, 1], [0, -1], [1, 0], [-1, 0]]) { const X = x + dx, Y = y + dy; if (X >= 0 && Y >= 0 && X < W && Y < H && d[(Y * W + X) * 4 + 3] > 200) { src = (Y * W + X) * 4; break; } }
      if (src < 0) continue;
      out[o] = d[src] * dark; out[o + 1] = d[src + 1] * dark; out[o + 2] = d[src + 2] * dark; out[o + 3] = 235;
    }
    img.data.set(out); c.putImageData(img, 0, 0);
    return cv;
  }
  function segDist(px, py, ax, ay, bx, by) {
    const dx = bx - ax, dy = by - ay, L = dx * dx + dy * dy || 1;
    const t = clamp(((px - ax) * dx + (py - ay) * dy) / L, 0, 1);
    return Math.hypot(px - ax - t * dx, py - ay - t * dy);
  }
  function polyDist(px, py, pts) { let d = 1e9; for (let i = 1; i < pts.length; i++) d = Math.min(d, segDist(px, py, pts[i - 1][0], pts[i - 1][1], pts[i][0], pts[i][1])); return d; }
  function makeNoise(size, cells, seed) {
    const r = rng(seed), g = new Float32Array(cells * cells).map(() => r() * 2 - 1), out = new Float32Array(size * size);
    for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
      const fx = x / size * cells, fy = y / size * cells, x0 = Math.floor(fx), y0 = Math.floor(fy);
      const tx = fx - x0, ty = fy - y0, sx = tx * tx * (3 - 2 * tx), sy = ty * ty * (3 - 2 * ty);
      const xa = x0 % cells, xb = (x0 + 1) % cells, ya = y0 % cells, yb = (y0 + 1) % cells;
      const a = g[ya * cells + xa], b = g[ya * cells + xb], c = g[yb * cells + xa], d = g[yb * cells + xb];
      out[y * size + x] = a + (b - a) * sx + (c - a) * sy + (a - b - c + d) * sx * sy;
    }
    return out;
  }
  const N1 = makeNoise(512, 16, 11), N2 = makeNoise(512, 64, 23), N3 = makeNoise(256, 6, 5);
  const noiseAt = (x, y) => N1[(y & 511) * 512 + (x & 511)] * .6 + N2[(y & 511) * 512 + (x & 511)] * .4;

  // 3×5 像素字体，用于招牌
  const FONT = {
    A: '010101111101101', B: '110101110101110', C: '011100100100011', D: '110101101101110', E: '111100110100111', F: '111100110100100',
    G: '011100101101011', H: '101101111101101', I: '111010010010111', J: '001001001101010', K: '101101110101101', L: '100100100100111',
    M: '101111111101101', N: '110101101101101', O: '010101101101010', P: '110101110100100', Q: '010101101110011', R: '110101110101101',
    S: '011100010001110', T: '111010010010010', U: '101101101101111', V: '101101101101010', W: '101101111111101', X: '101101010101101',
    Y: '101101010010010', Z: '111001010100111', 0: '111101101101111', 1: '010110010010111', 2: '110001010100111', 3: '110001010001110',
    4: '101101111001001', 5: '111100110001110', 6: '011100111101111', 7: '111001010010010', 8: '111101111101111', 9: '111101111001110',
    '-': '000000111000000', ' ': '000000000000000', '.': '000000000000010',
  };
  function pixelText(c, text, x, y, color) {
    c.fillStyle = color;
    for (const ch of String(text).toUpperCase()) {
      const g = FONT[ch] || FONT[' '];
      for (let i = 0; i < 15; i++) if (g[i] === '1') c.fillRect(x + i % 3, y + Math.floor(i / 3), 1, 1);
      x += 4;
    }
  }
  const textWidth = t => String(t).length * 4 - 1;

  /* ---------- 区域对象 ---------- */
  class Area {
    constructor(id, W, H) {
      Object.assign(this, { id, W, H, cols: W / CELL, rows: H / CELL });
      this.grid = new Uint8Array(this.cols * this.rows);
      this.reserved = new Uint8Array(this.cols * this.rows);
      this.trees = []; this.props = []; this.buildings = []; this.containers = []; this.doors = []; this.vaults = [];
      this.points = {}; this.groups = []; this.labels = []; this.sparkles = []; this.weeds = [];
    }
    cells(x, y, w, h, fn) {
      const x0 = clamp(Math.floor(x / CELL), 0, this.cols - 1), y0 = clamp(Math.floor(y / CELL), 0, this.rows - 1);
      const x1 = clamp(Math.ceil((x + w) / CELL) - 1, 0, this.cols - 1), y1 = clamp(Math.ceil((y + h) / CELL) - 1, 0, this.rows - 1);
      for (let cy = y0; cy <= y1; cy++) for (let cx = x0; cx <= x1; cx++) fn(cy * this.cols + cx);
    }
    mark(x, y, w, h, f) { this.cells(x, y, w, h, i => { this.grid[i] |= f; }); }
    unmark(x, y, w, h, f) { this.cells(x, y, w, h, i => { this.grid[i] &= ~f; }); }
    reserve(x, y, w, h) { this.cells(x, y, w, h, i => { this.reserved[i] = 1; }); }
    at(x, y) {
      const cx = Math.floor(x / CELL), cy = Math.floor(y / CELL);
      if (cx < 0 || cy < 0 || cx >= this.cols || cy >= this.rows) return WALL;
      return this.grid[cy * this.cols + cx];
    }
    isReserved(x, y) {
      const cx = Math.floor(x / CELL), cy = Math.floor(y / CELL);
      if (cx < 0 || cy < 0 || cx >= this.cols || cy >= this.rows) return true;
      return this.reserved[cy * this.cols + cx] === 1;
    }
  }

  /* ---------- 陆地布局数据 ---------- */
  const LW = 2400, LH = 1800;
  const RIVER = [[1190, -40], [1176, 110], [1204, 250], [1166, 400], [1134, 520], [1152, 660], [1196, 800], [1176, 940], [1136, 1080], [1124, 1200], [1140, 1300]];
  const RIVER_W = 62;
  const LAKES = [{ x: 1130, y: 1470, rx: 310, ry: 205 }, { x: 1350, y: 1560, rx: 170, ry: 130 }, { x: 960, y: 1570, rx: 160, ry: 110 }];
  const ROADS = [
    { w: 30, pts: [[232, 1700], [262, 1612], [330, 1500], [420, 1340], [480, 1220], [536, 1060], [450, 966], [368, 930]] },
    { w: 28, pts: [[536, 1060], [700, 1060], [880, 980], [1040, 900], [1120, 880], [1260, 880], [1400, 872], [1520, 940], [1640, 1010], [1696, 1040]] },
    { w: 28, pts: [[416, 752], [470, 690], [540, 600], [650, 500], [770, 470], [960, 430], [1100, 412], [1250, 412], [1400, 386], [1560, 366], [1640, 366]] },
    { w: 26, pts: [[1832, 480], [1900, 560], [1952, 640], [1920, 800], [1840, 940], [1696, 1040]] },
    { w: 26, pts: [[1696, 1248], [1760, 1320], [1880, 1420], [2000, 1520], [2120, 1610], [2208, 1664]] },
    { w: 24, pts: [[330, 1500], [520, 1480], [700, 1420], [780, 1372], [816, 1356]] },
    { w: 20, pts: [[650, 500], [560, 420], [470, 350], [432, 316]] },
    { w: 22, pts: [[1400, 872], [1408, 816]] },
  ];
  const FORESTS = [
    { x: 330, y: 330, rx: 390, ry: 330, d: .92 }, { x: 1200, y: 30, rx: 1350, ry: 95, d: .75 }, { x: 2260, y: 930, rx: 240, ry: 430, d: .85 },
    { x: 1880, y: 1680, rx: 580, ry: 230, d: .88 }, { x: 100, y: 1150, rx: 160, ry: 280, d: .8 }, { x: 1150, y: 1795, rx: 560, ry: 90, d: .6 },
    { x: 2340, y: 320, rx: 140, ry: 380, d: .65 }, { x: 760, y: 720, rx: 170, ry: 130, d: .65 }, { x: 1460, y: 560, rx: 120, ry: 140, d: .55 },
  ];
  const riverX = y => {
    for (let i = 1; i < RIVER.length; i++) if (y <= RIVER[i][1]) {
      const [x0, y0] = RIVER[i - 1], [x1, y1] = RIVER[i];
      return x0 + (x1 - x0) * (y - y0) / (y1 - y0);
    }
    return RIVER[RIVER.length - 1][0];
  };
  function waterSD(x, y) {
    let d = polyDist(x, y, RIVER) - RIVER_W / 2;
    for (const e of LAKES) { const nx = (x - e.x) / e.rx, ny = (y - e.y) / e.ry; d = Math.min(d, (Math.hypot(nx, ny) - 1) * Math.min(e.rx, e.ry)); }
    return d;
  }
  function roadSD(x, y) { let d = 1e9; for (const r of ROADS) d = Math.min(d, polyDist(x, y, r.pts) - r.w / 2); return d; }
  function forestDensity(x, y) {
    let d = 0.06;
    for (const f of FORESTS) { const r = Math.hypot((x - f.x) / f.rx, (y - f.y) / f.ry); d = Math.max(d, f.d * clamp((1 - r) / .35, 0, 1)); }
    return d;
  }

  /* ---------- 地面绘制小件 ---------- */
  function floorWood(c, x, y, w, h, r, base = '#8a6844') {
    const tn = P.tones(base);
    R(c, x, y, w, h, base);
    for (let yy = y; yy < y + h; yy += 6) {
      R(c, x, yy, w, 1, tn[3]);
      let xx = x - Math.floor(r() * 30);
      while (xx < x + w) {
        const L = 22 + Math.floor(r() * 30), x0 = Math.max(x, xx), x1 = Math.min(x + w, xx + L);
        if (x1 - x0 > 1) { R(c, x0, yy + 1, x1 - x0, 5, r() < .3 ? tn[2] : base); R(c, x0, yy + 1, x1 - x0, 1, tn[0]); }
        R(c, x0, yy + 1, 1, Math.min(5, y + h - yy - 1), tn[3]);
        xx += L;
      }
    }
  }
  function floorTile(c, x, y, w, h, a, b, s = 8) {
    for (let yy = y; yy < y + h; yy += s) for (let xx = x; xx < x + w; xx += s)
      R(c, xx, yy, Math.min(s, x + w - xx), Math.min(s, y + h - yy), (((xx - x) / s + (yy - y) / s) & 1) ? a : b);
    for (let yy = y; yy < y + h; yy += s) R(c, x, yy, w, 1, P.adjust(a, -.1, -6));
    for (let xx = x; xx < x + w; xx += s) R(c, xx, y, 1, h, P.adjust(a, -.1, -6));
  }
  function floorConcrete(c, x, y, w, h, r, base = '#8f938c') {
    R(c, x, y, w, h, base);
    for (let i = 0; i < w * h / 180; i++) disc(c, x + r() * w, y + r() * h, 2 + r() * 6, 1 + r() * 3, r() < .5 ? P.adjust(base, -.03, -4) : P.adjust(base, .03, 4));
    for (let yy = y; yy < y + h; yy += 32) R(c, x, yy, w, 1, P.adjust(base, -.08, -6));
    for (let xx = x; xx < x + w; xx += 32) R(c, xx, y, 1, h, P.adjust(base, -.08, -6));
  }
  function floorSoil(c, x, y, w, h, r) {
    R(c, x, y, w, h, '#6a5238');
    for (let i = 0; i < w * h / 6; i++) R(c, x + r() * w, y + r() * h, 1, 1, r() < .5 ? '#5a4430' : '#7a6044');
  }
  function floorTarp(c, x, y, w, h) {
    R(c, x, y, w, h, '#5e6646');
    for (let yy = y; yy < y + h; yy += 12) R(c, x, yy, w, 1, '#4e5638');
  }
  const WALL_STYLE = {
    log: ['#4e3622', '#7a5638', '#9a7048'], concrete: ['#5a5e5a', '#a6aaa4', '#c8ccc6'], brick: ['#5a3428', '#8a4e3a', '#a8664a'],
    glass: ['#5a7e7a', '#a8d4d0', '#e0f4f0'], canvas: ['#3e4630', '#6a7650', '#8a9668'], plank: ['#4e3a26', '#8a6a44', '#a8845a'],
  };
  function wallTop(c, kind, x, y, w, h) {
    const [dk, md, hi] = WALL_STYLE[kind] || WALL_STYLE.concrete;
    R(c, x, y, w, h, dk); R(c, x + 1, y + 1, Math.max(1, w - 2), Math.max(1, h - 2), md);
    if (w > h) R(c, x + 1, y + 1, w - 2, 1, hi); else R(c, x + 1, y + 1, 1, h - 2, hi);
    if (kind === 'brick') { for (let i = 2; i < Math.max(w, h); i += 6) w > h ? R(c, x + i, y + 2, 1, h - 3, dk) : R(c, x + 2, y + i, w - 3, 1, dk); }
    if (kind === 'log') { for (let i = 3; i < Math.max(w, h); i += 9) w > h ? R(c, x + i, y + 3, 2, 1, dk) : R(c, x + 3, y + i, 1, 2, dk); }
    if (ART > 1) { R(c, x, y + h - HP, w, HP, '#14120f'); R(c, x + w - HP, y, HP, h, '#14120f'); R(c, x + 1, y + 1, w - 2, HP, '#ffffff30'); }
  }

  /* ---------- 家具 ---------- */
  const FURN = {
    counter(c, x, y, w, h) { R(c, x, y, w, h, '#6e5e4c'); R(c, x, y, w, 4, '#b8b0a0'); R(c, x + 1, y + 1, w - 2, 1, '#dcd4c4'); for (let i = x + 10; i < x + w; i += 16) R(c, i, y + 6, 1, h - 7, '#4e4234'); },
    stove(c, x, y, w, h) { R(c, x, y, w, h, '#34343a'); R(c, x, y, w, 1, '#5a5a62'); for (const [a, b] of [[4, 4], [w - 5, 4], [4, h - 4], [w - 5, h - 4]]) disc(c, x + a, y + b, 2.4, 2.4, '#141418'); },
    table(c, x, y, w, h) {
      R(c, x - 7, y + 3, 6, 7, '#6a4a30'); R(c, x + w + 1, y + 3, 6, 7, '#6a4a30'); R(c, x + 6, y + h + 1, 7, 6, '#6a4a30');
      R(c, x, y, w, h, '#5e4028'); R(c, x + 1, y + 1, w - 2, h - 2, '#9a7048'); R(c, x + 1, y + 1, w - 2, 1, '#b88a58');
      disc(c, x + 10, y + 8, 3, 2.4, '#e8e4dc'); R(c, x + 24, y + 6, 5, 6, '#c8d8e0');
    },
    bed(c, x, y, w, h) { R(c, x, y, w, h, '#4e3a2a'); R(c, x + 1, y + 1, w - 2, h - 2, '#d8d0c0'); R(c, x + 2, y + 2, 9, h - 4, '#f4f0e8'); R(c, x + 13, y + 1, w - 14, h - 2, '#4a6a9a'); R(c, x + 13, y + 1, w - 14, 1, '#6a8aba'); for (let i = x + 16; i < x + w - 2; i += 6) R(c, i, y + 3, 1, h - 6, '#3a5a8a'); },
    wardrobe(c, x, y, w, h) { R(c, x, y, w, h, '#4e3622'); R(c, x + 1, y + 1, w - 2, h - 2, '#7a5a3a'); R(c, x + w / 2, y + 1, 1, h - 2, '#4e3622'); },
    toilet(c, x, y, w, h) { R(c, x + 2, y, w - 4, 5, '#e4e8e4'); disc(c, x + w / 2, y + h / 2 + 3, w / 2 - 1, h / 2 - 3, '#f4f6f4'); disc(c, x + w / 2, y + h / 2 + 3, w / 2 - 3, h / 2 - 5, '#9ac4d4'); },
    tub(c, x, y, w, h) { R(c, x, y, w, h, '#c8ccc8'); R(c, x + 1, y + 1, w - 2, h - 2, '#eef0ee'); R(c, x + 3, y + 3, w - 6, h - 6, '#9ac4d4'); R(c, x + 4, y + 4, w - 8, 1, '#cae4ec'); },
    fireplace(c, x, y, w, h, r) { R(c, x, y, w, h, '#5e5854'); for (let i = 0; i < 14; i++) R(c, x + r() * (w - 4), y + r() * (h - 3), 4, 3, r() < .5 ? '#7a7470' : '#6a6460'); R(c, x + 3, y + 6, w - 5, h - 12, '#1e1816'); R(c, x + 5, y + h / 2 - 2, w - 9, 4, '#c8502a'); R(c, x + 6, y + h / 2 - 1, w - 11, 2, '#ffb040'); },
    rack(c, x, y, w, h) { R(c, x, y, w, h, '#6a4a2e'); R(c, x, y, w, 1, '#8a6a44'); for (let i = 3; i < w; i += 5) R(c, x + i, y - 8, 1, h + 8, '#3a3a3a'); R(c, x + 2, y + 3, 4, 3, '#5f646b'); R(c, x + w - 7, y + 4, 4, 3, '#5f646b'); },
    bench(c, x, y, w, h, r) {
      R(c, x, y, w, h, '#4a5058'); R(c, x + 1, y + 1, w - 2, h - 2, '#dfe3e6'); R(c, x + 1, y + 1, w - 2, 1, '#f4f6f8');
      for (let i = x + 6; i < x + w - 6; i += 9 + Math.floor(r() * 6)) { const col = ['#e05040', '#3a8ad0', '#e8c040', '#5ab070', '#b060c0', '#d8eef4'][Math.floor(r() * 6)]; R(c, i, y + 3, 3, 5, '#c8e8f0'); R(c, i, y + 5, 3, 3, col); }
      R(c, x + w - 12, y + 2, 9, h - 4, '#9aa3ad'); R(c, x + w - 10, y + 4, 5, h - 8, '#6a7a8a');
    },
    hood(c, x, y, w, h) { R(c, x, y, w, h, '#6a7078'); R(c, x + 2, y + 2, w - 4, h - 4, '#c8dce4'); R(c, x + 2, y + 2, w - 4, 2, '#e8f4f8'); R(c, x + 6, y + 6, 4, 4, '#e8c040'); R(c, x + 14, y + 6, 3, 5, '#3a8ad0'); },
    desk(c, x, y, w, h) { R(c, x, y, w, h, '#4a4e54'); R(c, x + 1, y + 1, w - 2, h - 2, '#6a7078'); for (let i = x + 6; i < x + w - 10; i += 22) { R(c, i, y - 2, 14, 9, '#1e2226'); R(c, i + 1, y - 1, 12, 7, '#3ab07a'); R(c, i + 2, y + 1, 5, 1, '#c8ffd8'); } },
    pump(c, x, y, w, h) {
      disc(c, x + w / 2, y + h / 2, w / 2, h / 2, '#3e4a52'); disc(c, x + w / 2, y + h / 2, w / 2 - 3, h / 2 - 3, '#5e7480'); disc(c, x + w / 2 - 3, y + h / 2 - 3, w / 2 - 9, h / 2 - 9, '#7e98a4');
      disc(c, x + w / 2, y + h / 2, 5, 5, '#2e3a40'); R(c, x + w / 2 - 2, y - 6, 4, 8, '#5e6a72');
    },
    tank(c, x, y, w, h) { R(c, x, y, w, h, '#4a6a74'); R(c, x + 2, y + 2, w - 4, h - 4, '#6a8a94'); R(c, x + 3, y + 3, 2, h - 6, '#9abac4'); for (let i = y + 8; i < y + h; i += 10) R(c, x, i, w, 1, '#3a5a64'); },
    planter(c, x, y, w, h, r) {
      R(c, x, y, w, h, '#6a4a30'); R(c, x + 2, y + 2, w - 4, h - 4, '#4a3624');
      for (let i = x + 4; i < x + w - 3; i += 6) { disc(c, i + 1, y + h / 2, 3, 3, r() < .5 ? '#4a8a3a' : '#5a9a44'); R(c, i, y + h / 2 - 2, 2, 1, '#8ac060'); }
    },
    shelf(c, x, y, w, h, r) { R(c, x, y, w, h, '#5a5e62'); R(c, x + 1, y + 1, w - 2, h - 2, '#7a8086'); for (let i = x + 2; i < x + w - 3; i += 5) R(c, i, y + 2, 3, h - 4, ['#8a4a1a', '#d8eef4', '#3a8ad0', '#e8c040', '#c8703c'][Math.floor(r() * 5)]); },
    hazard(c, x, y, w, h) { for (let i = 0; i < w + h; i += 8) { c.fillStyle = '#e8c040'; for (let k = 0; k < 4; k++) for (let yy = 0; yy < h; yy++) { const xx = i + k - yy; if (xx >= 0 && xx < w) c.fillRect(x + xx, y + yy, 1, 1); } } },
    controlpanel(c, x, y, w, h) { R(c, x, y, w, h, '#3a4048'); for (let i = x + 3; i < x + w - 3; i += 5) R(c, i, y + 2, 2, 2, ['#e04040', '#40e070', '#e8c040'][i % 3]); },
    sandbag(c, x, y, w, h, r) {
      const horiz = w >= h;
      R(c, x, y + (horiz ? 4 : 0), w, h - (horiz ? 4 : 0), '#7a6a48');
      if (horiz) for (let i = x; i < x + w; i += 10) { R(c, i, y, 10, 8, '#a8946a'); R(c, i + 1, y + 1, 8, 2, '#c4b088'); R(c, i, y + 7, 10, 1, '#5a4c34'); R(c, i + 9, y, 1, 8, '#6a5a3e'); }
      else for (let j = y; j < y + h; j += 8) { R(c, x, j, w, 8, '#a8946a'); R(c, x + 1, j + 1, w - 2, 2, '#c4b088'); R(c, x, j + 7, w, 1, '#5a4c34'); }
    },
  };

  /* ---------- 屋顶与外立面（3/4 俯视，玩家进屋后屋顶会淡出） ---------- */
  function roofArt(b) {
    const { w, h, lift } = b, cv = canvas(w, h + lift), c = ctx2d(cv), r = rng(b.x * 7 + b.y);
    const facadeY = h; // 外立面画在下方 lift 行
    switch (b.roof) {
      case 'cabin': {
        R(c, 0, 0, w, h, '#36503a');
        for (let y = 0; y < h; y += 5) {
          const off = (y / 5) % 2 ? 4 : 0;
          for (let x = -off; x < w; x += 8) { R(c, x + 1, y + 1, 6, 3, r() < .15 ? '#3e5c40' : '#486a48'); R(c, x + 1, y + 1, 6, 1, '#5c8058'); }
          R(c, 0, y, w, 1, '#263c28');
        }
        R(c, 0, h / 2 - 3, w, 5, '#5e4e38'); R(c, 0, h / 2 - 3, w, 1, '#8a7656'); R(c, 0, h / 2 + 1, w, 1, '#3e3424');
        R(c, w - 54, 14, 14, 18, '#7a6a5e'); R(c, w - 54, 14, 14, 3, '#a09080'); R(c, w - 51, 11, 8, 4, '#2e2826');
        R(c, 0, 0, w, 2, '#22341f'); R(c, 0, 0, 2, h, '#22341f'); R(c, w - 2, 0, 2, h, '#22341f');
        for (let y = facadeY; y < facadeY + b.lift; y += 3) { R(c, 0, y, w, 3, '#7a5638'); R(c, 0, y, w, 1, '#9a7048'); }
        break;
      }
      case 'glass': {
        R(c, 0, 0, w, h, '#9cc8c0');
        for (let x = 0; x < w; x += 16) R(c, x, 0, 2, h, '#e8f4ee');
        for (let y = 0; y < h; y += 20) R(c, 0, y, w, 2, '#e8f4ee');
        R(c, 0, h / 2 - 2, w, 4, '#dfeee8');
        for (let i = 0; i < 30; i++) R(c, r() * w, r() * h, 3, 1, '#ffffff');
        for (let y = facadeY; y < facadeY + b.lift; y++) R(c, 0, y, w, 1, y % 4 ? '#b8e0d8' : '#e8f4ee');
        for (let x = 0; x < w; x += 16) R(c, x, facadeY, 2, b.lift, '#e8f4ee');
        break;
      }
      case 'lab': {
        R(c, 0, 0, w, h, '#a8aca6'); floorConcrete(c, 2, 2, w - 4, h - 4, r, '#b2b6ae');
        R(c, 0, 0, w, 3, '#7a7e78'); R(c, 0, 0, 3, h, '#7a7e78'); R(c, w - 3, 0, 3, h, '#7a7e78');
        for (const [x, y] of [[40, 30], [120, 30], [300, 40], [360, 170]]) { R(c, x, y, 34, 24, '#6a7078'); R(c, x + 2, y + 2, 30, 20, '#8a9098'); disc(c, x + 17, y + 12, 8, 8, '#4a5058'); disc(c, x + 17, y + 12, 6, 6, '#6a7078'); R(c, x + 16, y + 4, 2, 16, '#4a5058'); R(c, x + 9, y + 11, 16, 2, '#4a5058'); }
        for (const [x, y] of [[190, 70], [250, 70], [190, 150], [250, 150]]) { R(c, x, y, 36, 26, '#5a7a88'); R(c, x + 2, y + 2, 32, 22, '#8ac0d4'); R(c, x + 18, y + 2, 1, 22, '#5a7a88'); R(c, x + 3, y + 3, 10, 2, '#d8f0f8'); }
        FURN.hazard(c, w - 70, h - 60, 50, 6);
        pixelText(c, 'LAB-7', 24, h - 34, '#4a4e4a');
        for (let y = facadeY; y < facadeY + b.lift; y++) R(c, 0, y, w, 1, '#c8ccc6');
        R(c, 0, facadeY, w, 1, '#e4e8e2'); R(c, 0, facadeY + b.lift - 1, w, 1, '#7a7e78');
        for (let x = 12; x < w - 30; x += 40) { R(c, x, facadeY + 3, 24, b.lift - 7, '#4a6a7a'); R(c, x + 1, facadeY + 4, 22, 2, '#a8d0e0'); R(c, x + 12, facadeY + 3, 1, b.lift - 7, '#7a7e78'); }
        break;
      }
      case 'pump': {
        R(c, 0, 0, w, h, '#62727c');
        for (let x = 0; x < w; x += 6) { R(c, x, 0, 3, h, '#72848e'); R(c, x, 0, 1, h, '#8a9ca6'); }
        for (let i = 0; i < 14; i++) disc(c, r() * w, r() * h, 3 + r() * 8, 2 + r() * 5, '#8a5a3a80');
        R(c, 30, 40, w - 60, 8, '#4a5a62'); R(c, 30, 40, w - 60, 2, '#9aaab2');
        R(c, w - 70, h - 70, 40, 40, '#5a6a72'); disc(c, w - 50, h - 50, 14, 14, '#3a4a52'); disc(c, w - 50, h - 50, 10, 10, '#6a7a82');
        pixelText(c, 'PUMP 02', 20, 14, '#e8e4c8');
        for (let y = facadeY; y < facadeY + b.lift; y += 4) { R(c, 0, y, w, 4, '#8a4e3a'); R(c, 0, y + 3, w, 1, '#5a3428'); }
        for (let y = facadeY; y < facadeY + b.lift; y += 4) for (let x = (y / 4 % 2) * 4; x < w; x += 8) R(c, x, y, 1, 3, '#5a3428');
        break;
      }
      case 'tent': {
        R(c, 0, 0, w, h, '#5e6a46');
        R(c, 0, 0, w / 2, h, '#6e7a52'); R(c, w / 2 - 1, 0, 2, h, '#8a9668');
        for (let y = 10; y < h; y += 14) R(c, 0, y, w, 1, '#4a5438');
        R(c, 0, 0, w, 2, '#3e4630');
        for (let y = facadeY; y < facadeY + b.lift; y++) R(c, 0, y, w, 1, y % 3 ? '#6a7650' : '#5a6644');
        break;
      }
      case 'shack': {
        floorWood(c, 0, 0, w, h, r, '#6a5034');
        R(c, 0, h / 2 - 2, w, 4, '#4e3a26');
        for (let y = facadeY; y < facadeY + b.lift; y += 3) { R(c, 0, y, w, 3, '#8a6a44'); R(c, 0, y, w, 1, '#a8845a'); }
        R(c, 8, facadeY + 3, 12, b.lift - 6, '#9ac0c8');
        break;
      }
    }
    // 南墙门洞
    for (const d of b.doors.filter(d => d.side === 's')) {
      R(c, d.a - b.x, facadeY, d.b - d.a, b.lift, '#1e1a16');
      R(c, d.a - b.x - 1, facadeY, 1, b.lift, '#3a3028'); R(c, d.b - b.x, facadeY, 1, b.lift, '#3a3028');
    }
    if (b.roof === 'cabin') for (const wx of [34, 106, 170]) { if (b.doors.some(d => d.side === 's' && wx + b.x + 14 > d.a && wx + b.x < d.b)) continue; R(c, wx, facadeY + 3, 14, 8, '#3a2a1c'); R(c, wx + 1, facadeY + 4, 12, 6, '#9ac0c8'); R(c, wx + 7, facadeY + 4, 1, 6, '#7a5638'); }
    return P.texturize ? P.texturize(cv) : cv;
  }

  /* ---------- 道具精灵 ---------- */
  function tentSprite(w, h) {
    const cv = canvas(w + 2, h + 16), c = ctx2d(cv);
    R(c, 1, 2, w, h, '#4e5a3a'); R(c, 1, 2, w / 2, h, '#6a7650'); R(c, w / 2, 2, 2, h, '#8a9668');
    for (let y = 8; y < h; y += 10) R(c, 1, y, w, 1, '#46502f');
    R(c, 1, h + 2, w, 12, '#5a6644'); R(c, w / 2 - 6, h + 4, 12, 10, '#262a1e'); R(c, 1, h + 2, w, 1, '#8a9668');
    R(c, 0, 1, w + 2, 1, '#2e3422');
    return crisp(cv);
  }
  function towerSprite() {
    const cv = canvas(40, 64), c = ctx2d(cv);
    for (const x of [6, 30]) R(c, x, 26, 4, 38, '#5e432c');
    R(c, 8, 40, 24, 2, '#5e432c'); R(c, 8, 52, 24, 2, '#5e432c');
    R(c, 2, 20, 36, 10, '#7a5a3a'); R(c, 2, 20, 36, 2, '#9a7a52');
    R(c, 0, 4, 40, 16, '#4a3a2a'); R(c, 2, 2, 36, 4, '#6a5038'); for (let x = 2; x < 38; x += 4) R(c, x, 6, 1, 12, '#3a2c1e');
    return crisp(cv);
  }
  function truckSprite() {
    const cv = canvas(64, 40), c = ctx2d(cv);
    R(c, 2, 8, 60, 26, '#4a5636'); R(c, 2, 8, 40, 26, '#5a6842'); for (let x = 4; x < 40; x += 6) R(c, x, 9, 1, 24, '#4a5636');
    R(c, 44, 10, 18, 22, '#3e4a2e'); R(c, 48, 12, 10, 8, '#6a8a9a'); R(c, 2, 34, 60, 4, '#2a2e22');
    for (const x of [8, 22, 48]) { R(c, x, 32, 10, 7, '#1e1e1e'); R(c, x + 3, 34, 4, 3, '#4a4a4a'); }
    return crisp(cv);
  }
  function generatorSprite() {
    const cv = canvas(44, 34), c = ctx2d(cv);
    R(c, 2, 6, 40, 24, '#a89a3a'); R(c, 2, 6, 40, 3, '#c8ba5a'); R(c, 6, 12, 18, 12, '#3a3a3a'); for (let y = 13; y < 24; y += 2) R(c, 7, y, 16, 1, '#5a5a5a');
    R(c, 28, 12, 10, 6, '#2a2a2a'); R(c, 30, 14, 2, 2, '#40e070'); R(c, 2, 30, 40, 2, '#2a2a22');
    return crisp(cv);
  }
  function barrelSprite(col) {
    const cv = canvas(14, 18), c = ctx2d(cv);
    R(c, 1, 3, 12, 13, col); R(c, 1, 3, 4, 13, P.adjust(col, .1, 8)); R(c, 1, 7, 12, 1, P.adjust(col, -.15, -10)); R(c, 1, 12, 12, 1, P.adjust(col, -.15, -10));
    disc(c, 7, 3, 6, 2.2, P.adjust(col, .15, 8)); disc(c, 7, 3, 3, 1, P.adjust(col, -.2, -10));
    return crisp(cv);
  }
  function campfireSprite() {
    const cv = canvas(28, 18), c = ctx2d(cv);
    for (let a = 0; a < 8; a++) { const x = 14 + Math.cos(a / 8 * 6.28) * 10, y = 10 + Math.sin(a / 8 * 6.28) * 5; disc(c, x, y, 3, 2.2, '#7a7a74'); R(c, x - 2, y - 2, 2, 1, '#a8a8a0'); }
    R(c, 8, 9, 12, 3, '#5e3e24'); R(c, 12, 6, 3, 9, '#6e4a2c'); R(c, 10, 10, 8, 2, '#2a1e16');
    return crisp(cv);
  }
  function flagSprite() {
    const cv = canvas(20, 44), c = ctx2d(cv);
    R(c, 2, 2, 2, 42, '#8a8a8a'); R(c, 4, 3, 14, 9, '#a83a3a'); R(c, 4, 3, 14, 2, '#c85050'); R(c, 8, 6, 5, 3, '#e8c040');
    return crisp(cv);
  }
  function signSprite(color = '#e8c040') {
    const cv = canvas(18, 22), c = ctx2d(cv);
    R(c, 8, 8, 2, 14, '#5e432c'); R(c, 1, 1, 16, 9, '#5e432c'); R(c, 2, 2, 14, 7, color); R(c, 4, 4, 10, 1, '#3a2a1a'); R(c, 4, 6, 7, 1, '#3a2a1a');
    return crisp(cv);
  }
  function rowboatSprite() {
    const cv = canvas(46, 20), c = ctx2d(cv);
    disc(c, 23, 10, 22, 8, '#5a3e26'); disc(c, 23, 10, 19, 6, '#8a6440'); R(c, 12, 5, 2, 10, '#5a3e26'); R(c, 30, 5, 2, 10, '#5a3e26'); R(c, 6, 9, 34, 1, '#a8845a');
    return crisp(cv);
  }
  function crateStackSprite() {
    const cv = canvas(30, 26), c = ctx2d(cv);
    for (const [x, y] of [[1, 10], [15, 10], [8, 1]]) { R(c, x, y, 14, 14, '#7a5a38'); R(c, x + 1, y + 1, 12, 12, '#a07a4c'); R(c, x + 1, y + 1, 12, 1, '#c09a64'); R(c, x + 6, y + 1, 1, 12, '#7a5a38'); }
    return crisp(cv);
  }
  function logPileSprite() {
    const cv = canvas(34, 16), c = ctx2d(cv);
    for (const [x, y] of [[1, 8], [11, 8], [21, 8], [6, 2], [16, 2]]) { disc(c, x + 6, y + 4, 5.5, 4, '#6e4a2c'); disc(c, x + 6, y + 4, 3.5, 2.6, '#c8a070'); disc(c, x + 6, y + 4, 1.4, 1, '#9a7048'); }
    return crisp(cv);
  }
  function dummyBaseSprite() { const cv = canvas(16, 6), c = ctx2d(cv); disc(c, 8, 3, 7, 2.5, '#00000040'); return cv; }

  /* ---------- 建筑 ---------- */
  function addBuilding(A, g, spec) {
    const b = { lift: 14, roofAlpha: 1, outsideAlpha: 1, ...spec };
    const r = rng(b.x + b.y * 3);
    // 地面阴影
    g.fillStyle = 'rgba(16,24,14,.28)'; g.fillRect(b.x + b.w, b.y - b.lift + 6, 7, b.h + b.lift - 2); g.fillRect(b.x + 6, b.y + b.h, b.w + 1, 6);
    // 地板
    const fl = b.floor;
    const fill = (x, y, w, h, kind) => {
      if (kind === 'wood') floorWood(g, x, y, w, h, r);
      else if (kind === 'tile') floorTile(g, x, y, w, h, '#d8dcd8', '#c4c8c4');
      else if (kind === 'bluetile') floorTile(g, x, y, w, h, '#c8dce4', '#b4c8d0');
      else if (kind === 'labtile') floorTile(g, x, y, w, h, '#e0e2de', '#cfd2cd', 12);
      else if (kind === 'concrete') floorConcrete(g, x, y, w, h, r);
      else if (kind === 'soil') floorSoil(g, x, y, w, h, r);
      else if (kind === 'tarp') floorTarp(g, x, y, w, h);
      else floorWood(g, x, y, w, h, r, '#7a6040');
    };
    fill(b.x, b.y, b.w, b.h, fl);
    for (const f of b.floors || []) fill(f.x, f.y, f.w, f.h, f.kind);
    // 外墙
    const flags = b.wall === 'glass' ? SOLID : WALL;
    const sides = {
      n: { x: b.x, y: b.y, w: b.w, h: T, axis: 'x' }, s: { x: b.x, y: b.y + b.h - T, w: b.w, h: T, axis: 'x' },
      w: { x: b.x, y: b.y, w: T, h: b.h, axis: 'y' }, e: { x: b.x + b.w - T, y: b.y, w: T, h: b.h, axis: 'y' },
    };
    const walls = [];
    for (const [side, s] of Object.entries(sides)) {
      const gaps = b.doors.filter(d => d.side === side).map(d => [d.a, d.b]);
      walls.push(...split(s, gaps));
    }
    for (const iw of b.inner || []) walls.push(...split({ ...iw, axis: iw.w > iw.h ? 'x' : 'y' }, iw.gaps || []));
    for (const wseg of walls) { A.mark(wseg.x, wseg.y, wseg.w, wseg.h, flags); wallTop(g, b.wall, wseg.x, wseg.y, wseg.w, wseg.h); }
    // 门槛
    for (const d of b.doors) {
      const s = sides[d.side];
      if (s.axis === 'x') R(g, d.a, s.y, d.b - d.a, T, '#5a4a38'); else R(g, s.x, d.a, T, d.b - d.a, '#5a4a38');
    }
    // 家具
    for (const f of b.furniture || []) {
      FURN[f.kind](g, f.x, f.y, f.w, f.h, r);
      if (f.flags !== 0) A.mark(f.x, f.y, f.w, f.h, f.flags ?? LOW);
      if (VAULT_FURN[f.kind] && (f.flags ?? LOW) === LOW) A.vaults.push({ x: f.x, y: f.y, w: f.w, h: f.h, kind: VAULT_FURN[f.kind][0], name: VAULT_FURN[f.kind][1] });
    }
    // 门禁门
    for (const d of b.cardDoors || []) {
      A.mark(d.x, d.y, d.w, d.h, WALL);
      A.doors.push({ ...d, open: false, building: b.id });
    }
    if (P.texturize) P.texturize(g.canvas, Math.round(b.x * ART), Math.round(b.y * ART), Math.round(b.w * ART), Math.round(b.h * ART), false);   // 地板、墙、家具的纹理和立体边
    for (const c of b.containers || []) A.containers.push({ ...c, area: A.id, building: b.id });
    A.reserve(b.x - 20, b.y - b.lift - 16, b.w + 40, b.h + b.lift + 34);
    b.roofArt = roofArt(b);
    A.buildings.push(b);
    return b;
  }
  function split(s, gaps) {
    const out = [];
    let start = s.axis === 'x' ? s.x : s.y;
    const end = s.axis === 'x' ? s.x + s.w : s.y + s.h;
    for (const [a, b] of gaps.slice().sort((p, q) => p[0] - q[0])) {
      if (a > start) out.push(s.axis === 'x' ? { x: start, y: s.y, w: a - start, h: s.h } : { x: s.x, y: start, w: s.w, h: a - start });
      start = Math.max(start, b);
    }
    if (end > start) out.push(s.axis === 'x' ? { x: start, y: s.y, w: end - start, h: s.h } : { x: s.x, y: start, w: s.w, h: end - start });
    return out;
  }

  /* ---------- 陆地 ---------- */
  function buildLand() {
    const A = new Area('land', LW, LH);
    const ground = canvas(LW, LH), g = ctx2d(ground);
    const r = rng(20261126);

    // 1. 低分辨率场：水、路、森林（8 像素一格，再插值）
    const FS = 8, FW = LW / FS + 1, FH = LH / FS + 1;
    const fWater = new Float32Array(FW * FH), fRoad = new Float32Array(FW * FH), fForest = new Float32Array(FW * FH);
    const box = (pts, m) => { const xs = pts.map(p => p[0]), ys = pts.map(p => p[1]); return [Math.min(...xs) - m, Math.min(...ys) - m, Math.max(...xs) + m, Math.max(...ys) + m]; };
    const roadBoxes = ROADS.map(rd => box(rd.pts, 90)), riverBox = box(RIVER, 120);
    for (let j = 0; j < FH; j++) for (let i = 0; i < FW; i++) {
      const x = i * FS, y = j * FS, k = j * FW + i;
      let w = 120;
      if (x > riverBox[0] && x < riverBox[2]) w = polyDist(x, y, RIVER) - RIVER_W / 2;
      for (const e of LAKES) { const nx = (x - e.x) / e.rx, ny = (y - e.y) / e.ry; w = Math.min(w, (Math.sqrt(nx * nx + ny * ny) - 1) * Math.min(e.rx, e.ry)); }
      let rd = 90;
      for (let q = 0; q < ROADS.length; q++) {
        const bx = roadBoxes[q];
        if (x < bx[0] || x > bx[2] || y < bx[1] || y > bx[3]) continue;
        rd = Math.min(rd, polyDist(x, y, ROADS[q].pts) - ROADS[q].w / 2);
      }
      fWater[k] = w; fRoad[k] = rd; fForest[k] = forestDensity(x, y);
    }
    const sample = (f, x, y) => {
      const fx = x / FS, fy = y / FS, i = Math.max(0, Math.min(FW - 2, fx | 0)), j = Math.max(0, Math.min(FH - 2, fy | 0)), tx = fx - i, ty = fy - j, k = j * FW + i;
      return (f[k] * (1 - tx) + f[k + 1] * tx) * (1 - ty) + (f[k + FW] * (1 - tx) + f[k + FW + 1] * tx) * ty;
    };
    A.water = (x, y) => sample(fWater, x, y) + N1[((y | 0) & 511) * 512 + ((x | 0) & 511)] * 5;
    A.road = (x, y) => sample(fRoad, x, y);
    A.forest = (x, y) => sample(fForest, x, y);
    // 2 像素分辨率的插值场，供逐像素绘制使用
    const UW = LW / 2, UH = LH / 2;
    const uWater = new Float32Array(UW * UH), uRoad = new Float32Array(UW * UH), uForest = new Float32Array(UW * UH);
    for (let j = 0; j < UH; j++) for (let i = 0; i < UW; i++) {
      const x = i * 2 + 1, y = j * 2 + 1, k = j * UW + i;
      uWater[k] = sample(fWater, x, y); uRoad[k] = sample(fRoad, x, y); uForest[k] = sample(fForest, x, y);
    }
    // 2. 区域（混凝土、泥地）
    const ZONE = new Uint8Array(A.cols * A.rows);
    const zone = (x, y, w, h, z) => A.cells(x, y, w, h, i => { ZONE[i] = z; });
    zone(1584, 112, 720, 528, 1);   // 实验室院子
    zone(1568, 1008, 384, 272, 1);  // 泵站院子
    zone(608, 80, 448, 384, 2);     // 军营
    zone(96, 1552, 240, 208, 2);    // 出发营地
    zone(760, 1264, 120, 96, 2);    // 码头小屋

    // 3. 逐像素地面
    const pal = list => list.map(P.parse);
    const GRASS = pal(['#3f5f31', '#4a6b35', '#557739', '#61833e', '#6e9044', '#7c9a4a']);
    const FOREST = pal(['#2c4628', '#33502c', '#3b5a30', '#446434', '#4e6e38']);
    const ROAD = pal(['#7e6848', '#8c7450', '#9a8058', '#a68b60', '#b39868']);
    const DIRT = pal(['#6e5c40', '#7a6646', '#86704c', '#927a54']);
    const CONC = pal(['#828680', '#8e928b', '#999d96', '#a4a8a0']);
    const SAND = pal(['#a8986a', '#b6a676', '#c4b483', '#cfbf8e']);
    const SHAL = pal(['#4c8a86', '#56968f', '#62a298', '#6eaca0']);
    const DEEP = pal(['#24546a', '#2a5e72', '#31687a', '#387282', '#407c8a']);
    // 高清地面：每个美术像素拆成 ART×ART 个小像素，细噪声和抖动都在小像素上做
    const GW = LW * ART, GH = LH * ART, GRID = 32 * ART;
    const img = g.createImageData(GW, GH), d32 = new Uint32Array(img.data.buffer);
    const U = list => list.map(c => ((255 << 24) | (c[2] << 16) | (c[1] << 8) | c[0]) >>> 0);
    const uG = U(GRASS), uF = U(FOREST), uR = U(ROAD), uD = U(DIRT), uC = U(CONC), uS = U(SAND), uSh = U(SHAL), uDp = U(DEEP);
    for (let Y = 0; Y < GH; Y++) {
      const y = (Y / ART) | 0, zrow = (y >> 3) * A.cols, urow = (y >> 1) * UW, frow = (Y & 511) * 512, brow = (Y & 3) * 4;
      for (let X = 0; X < GW; X++) {
        const x = (X / ART) | 0;
        const ni = (y & 511) * 512 + (x & 511), n1 = N1[ni], n2 = N2[frow + (X & 511)], n3 = N3[((y >> 2) & 255) * 256 + ((x >> 2) & 255)];
        const uk = urow + (x >> 1);
        const w = uWater[uk] + n1 * 5;
        // 每个像素一个随机斑点：像《我的世界》的方块纹理，颗粒清楚、不发糊
        let hs = (Math.imul(X, 374761393) + Math.imul(Y, 668265263)) | 0; hs = Math.imul(hs ^ (hs >>> 13), 1274126177);
        const sp = ((hs ^ (hs >>> 16)) >>> 0) / 4294967296 - .5;
        let P0, v;
        if (w < 0) {
          if (w < -14) { P0 = uDp; v = clamp(-(w + 14) / 26, 0, 1) * -3.2 + 3.6 + n2 * .5 + sp * .35; }
          else { P0 = uSh; v = 3 + w / 14 * 2.2 + n2 * .6 + sp * .4; }
        } else if (w < 7 + n2 * 3) { P0 = uS; v = 1.6 + n1 * 1.2 + n2 * .8 + sp * .9; }
        else {
          const z = ZONE[zrow + (x >> 3)];
          const rd = uRoad[uk] + n2 * 3 + n1 * 2;
          if (z === 1) { P0 = uC; v = 1.6 + n1 * .9 + n2 * .6 + sp * .7 - ((X % GRID === 0 || Y % GRID === 0) ? 1.2 : 0); }
          else if (z === 2) { P0 = uD; v = 1.6 + n1 * 1.1 + n2 * .7 + sp * 1.1; }
          else if (rd < 0) { P0 = uR; v = 2 + n2 * 1.3 + n1 * .6 + sp * 1.1 + (rd > -4 ? -.8 : 0); }
          else if (rd < 4) { P0 = n2 > 0 ? uR : uG; v = (n2 > 0 ? 1 : 2.4) + sp * .8; }
          else {
            const f = uForest[uk] + n3 * .18;
            if (f > .5) { P0 = uF; v = 2 + n1 * 1.4 + n2 * .7 + sp * 1.2; }
            else { P0 = uG; v = 2.9 + n1 * 1.5 + n2 * .7 + n3 * .6 - f * 2.2 + sp * 1.2; }
          }
        }
        const top = P0.length - 1, fl = Math.floor(v), base = fl < 0 ? 0 : fl > top ? top : fl;
        const idx = (v >= 0 && v < top && (v - fl) * 16 > BAYER[brow + (X & 3)]) ? base + 1 : base;
        d32[Y * GW + X] = P0[idx];
      }
    }
    g.putImageData(img, 0, 0);
    // 4. 水域格子
    for (let cy = 0; cy < A.rows; cy++) for (let cx = 0; cx < A.cols; cx++) {
      const w = A.water(cx * CELL + 4, cy * CELL + 4), i = cy * A.cols + cx;
      if (w < -12) A.grid[i] |= F.MOVE | F.DEEP;
      else if (w < 0) A.grid[i] |= F.SHALLOW;
    }
    for (let cy = 0; cy < A.rows; cy++) for (let cx = 0; cx < A.cols; cx++) {
      const x = cx * CELL + 4, y = cy * CELL + 4;
      if (A.water(x, y) < 18) A.reserved[cy * A.cols + cx] = 1;
    }

    // 5. 桥和码头
    const bridges = [412, 880].map(y => ({ x: Math.round(riverX(y) - 76), y: y - 20, w: 152, h: 40 }));
    for (const b of bridges) {
      A.unmark(b.x, b.y, b.w, b.h, F.MOVE | F.DEEP | F.SHALLOW);
      A.mark(b.x, b.y - 4, b.w, 4, SOLID & ~F.SHOT); A.mark(b.x, b.y + b.h, b.w, 4, F.MOVE);
      R(g, b.x + 3, b.y + 6, b.w, b.h, 'rgba(10,30,30,.35)');
      R(g, b.x, b.y, b.w, b.h, '#5a4a36');
      for (let x = b.x; x < b.x + b.w; x += 7) { const c = ['#8d7b59', '#9c8963', '#aa956a', '#a38e65'][(x / 7 | 0) % 4]; R(g, x, b.y + 3, 6, b.h - 6, c); R(g, x, b.y + 3, 6, 1, '#c4ae80'); }
      for (const y of [b.y - 4, b.y + b.h]) { R(g, b.x - 2, y, b.w + 4, 4, '#5e4e38'); R(g, b.x - 2, y, b.w + 4, 1, '#b8a070'); for (let x = b.x; x <= b.x + b.w; x += 24) { R(g, x, y - 4, 4, 8, '#4e3e2a'); R(g, x, y - 4, 4, 1, '#c4ae80'); } }
      A.reserve(b.x - 30, b.y - 30, b.w + 60, b.h + 60);
      if (P.texturize) P.texturize(ground, (b.x - 4) * ART, (b.y - 8) * ART, (b.w + 8) * ART, (b.h + 16) * ART, false);
    }
    const dock = { x: 816, y: 1392, w: 152, h: 24 };
    A.unmark(dock.x, dock.y, dock.w, dock.h, F.MOVE | F.DEEP | F.SHALLOW);
    A.mark(dock.x + 24, dock.y - 6, dock.w - 24, 6, F.MOVE); A.mark(dock.x + 24, dock.y + dock.h, dock.w - 24, 6, F.MOVE); A.mark(dock.x + dock.w, dock.y, 6, dock.h, F.MOVE);
    R(g, dock.x + 3, dock.y + 5, dock.w, dock.h, 'rgba(10,30,30,.35)');
    for (let x = dock.x; x < dock.x + dock.w; x += 6) { R(g, x, dock.y, 5, dock.h, ['#8a6a44', '#9a7a50', '#a8845a'][(x / 6 | 0) % 3]); R(g, x, dock.y, 5, 1, '#c4a070'); }
    if (P.texturize) P.texturize(ground, dock.x * ART, dock.y * ART, dock.w * ART, dock.h * ART, false);
    for (const x of [dock.x + 24, dock.x + 70, dock.x + 116, dock.x + dock.w - 4]) for (const y of [dock.y - 3, dock.y + dock.h - 1]) { R(g, x, y, 5, 5, '#4e3a26'); R(g, x, y, 5, 1, '#8a6a44'); }
    R(g, dock.x + dock.w - 10, dock.y + 6, 6, 12, '#c8c8c0'); for (let y = dock.y + 7; y < dock.y + 18; y += 3) R(g, dock.x + dock.w - 10, y, 6, 1, '#7a7a74');
    A.reserve(dock.x - 10, dock.y - 40, dock.w + 30, dock.h + 60);
    A.points.dive = { x: dock.x + dock.w - 10, y: dock.y + 12 };
    A.props.push({ x: 1010, y: 1440, spr: rowboatSprite(), ox: 23, oy: 12, water: true });

    // 6. 建筑
    addBuilding(A, g, {
      id: 'cabin', name: '林间小屋', x: 288, y: 752, w: 224, h: 160, wall: 'log', floor: 'wood', roof: 'cabin',
      floors: [{ x: 440, y: 840, w: 64, h: 64, kind: 'tile' }],
      doors: [{ side: 's', a: 352, b: 384 }, { side: 'n', a: 400, b: 432 }],
      inner: [{ x: 432, y: 752, w: T, h: 160, gaps: [[784, 816], [864, 896]] }, { x: 440, y: 832, w: 72, h: T, gaps: [] }],
      furniture: [
        { kind: 'counter', x: 296, y: 760, w: 88, h: 12 }, { kind: 'stove', x: 344, y: 760, w: 16, h: 12 },
        { kind: 'table', x: 336, y: 828, w: 40, h: 20 }, { kind: 'fireplace', x: 296, y: 864, w: 14, h: 36, flags: SOLID },
        { kind: 'rack', x: 392, y: 852, w: 30, h: 8 }, { kind: 'bed', x: 448, y: 760, w: 44, h: 20 },
        { kind: 'toilet', x: 446, y: 880, w: 14, h: 18 }, { kind: 'tub', x: 470, y: 846, w: 32, h: 20 },
      ],
      containers: [
        { kind: 'cabinet', loot: 'kitchen', x: 318, y: 790 }, { kind: 'fridge', loot: 'fridge', x: 304, y: 828 },
        { kind: 'crate', loot: 'shed', x: 410, y: 900 }, { kind: 'footlocker', loot: 'bedroom', x: 494, y: 822 },
        { kind: 'safe', loot: 'safe', x: 462, y: 822, locked: true }, { kind: 'cabinet', loot: 'bathroom', x: 492, y: 900 },
      ],
    });
    addBuilding(A, g, {
      id: 'greenhouse', name: '温室', x: 416, y: 1072, w: 208, h: 112, wall: 'glass', floor: 'soil', roof: 'glass', outsideAlpha: .5, lift: 10,
      floors: [{ x: 424, y: 1104, w: 192, h: 32, kind: 'concrete' }],
      doors: [{ side: 'w', a: 1104, b: 1136 }, { side: 'e', a: 1104, b: 1136 }],
      furniture: [
        { kind: 'planter', x: 432, y: 1084, w: 72, h: 14 }, { kind: 'planter', x: 536, y: 1084, w: 72, h: 14 },
        { kind: 'planter', x: 432, y: 1156, w: 72, h: 14 }, { kind: 'planter', x: 536, y: 1156, w: 72, h: 14 },
      ],
      containers: [{ kind: 'cabinet', loot: 'greenhouse', x: 520, y: 1100 }, { kind: 'crate', loot: 'greenhouse', x: 520, y: 1172 }],
    });
    addBuilding(A, g, {
      id: 'lab', name: '实验室', x: 1712, y: 192, w: 448, h: 288, wall: 'concrete', floor: 'labtile', roof: 'lab', lift: 16,
      floors: [{ x: 1960, y: 200, w: 192, h: 136, kind: 'bluetile' }, { x: 1960, y: 344, w: 192, h: 128, kind: 'concrete' }],
      doors: [{ side: 's', a: 1808, b: 1856 }, { side: 'w', a: 304, b: 336 }],
      inner: [{ x: 1952, y: 192, w: T, h: 288, gaps: [[240, 272]] }, { x: 1960, y: 336, w: 200, h: T, gaps: [[2032, 2064]] }],
      cardDoors: [{ x: 2032, y: 336, w: 32, h: T, card: 'card_lab', name: '危险品储藏室' }],
      furniture: [
        { kind: 'hood', x: 1728, y: 200, w: 48, h: 14, flags: WALL }, { kind: 'bench', x: 1764, y: 252, w: 144, h: 14 },
        { kind: 'bench', x: 1764, y: 324, w: 144, h: 14 }, { kind: 'bench', x: 1764, y: 396, w: 112, h: 14 },
        { kind: 'desk', x: 1996, y: 292, w: 56, h: 12 }, { kind: 'shelf', x: 2080, y: 352, w: 64, h: 10, flags: WALL },
        { kind: 'hazard', x: 1968, y: 456, w: 60, h: 6, flags: 0 },
      ],
      containers: [
        { kind: 'reagent', loot: 'reagent', x: 1738, y: 296 }, { kind: 'reagent', loot: 'reagent', x: 1932, y: 230 },
        { kind: 'metals', loot: 'metals', x: 1930, y: 466 }, { kind: 'medfridge', loot: 'medfridge', x: 1978, y: 230 },
        { kind: 'medfridge', loot: 'medfridge', x: 2134, y: 230 }, { kind: 'reagent', loot: 'reagent', x: 2060, y: 230 },
        { kind: 'dewar', loot: 'dewar', x: 1982, y: 380 }, { kind: 'dewar', loot: 'dewar', x: 2004, y: 380 },
        { kind: 'dewar', loot: 'dewar', x: 2136, y: 400 }, { kind: 'labLocked', loot: 'labLocked', x: 2092, y: 466, locked: true },
      ],
    });
    addBuilding(A, g, {
      id: 'pump', name: '泵站', x: 1600, y: 1040, w: 320, h: 208, wall: 'brick', floor: 'concrete', roof: 'pump', lift: 16,
      doors: [{ side: 's', a: 1680, b: 1712 }, { side: 'w', a: 1120, b: 1152 }],
      inner: [{ x: 1792, y: 1040, w: T, h: 208, gaps: [[1072, 1104], [1184, 1216]] }, { x: 1800, y: 1152, w: 120, h: T, gaps: [] }],
      cardDoors: [{ x: 1792, y: 1072, w: T, h: 32, card: 'card_pump', name: '泵站控制室' }],
      furniture: [
        { kind: 'pump', x: 1632, y: 1068, w: 40, h: 40, flags: SOLID }, { kind: 'pump', x: 1712, y: 1068, w: 40, h: 40, flags: SOLID },
        { kind: 'tank', x: 1616, y: 1172, w: 30, h: 40, flags: SOLID }, { kind: 'desk', x: 1816, y: 1058, w: 80, h: 12 },
        { kind: 'controlpanel', x: 1904, y: 1064, w: 8, h: 40 },
      ],
      containers: [
        { kind: 'crate', loot: 'crate', x: 1662, y: 1238 }, { kind: 'parts', loot: 'parts', x: 1772, y: 1238 },
        { kind: 'parts', loot: 'parts', x: 1822, y: 1238 }, { kind: 'pipes', loot: 'pipes', x: 1880, y: 1238 },
        { kind: 'pumpLocked', loot: 'pumpLocked', x: 1894, y: 1144, locked: true },
        // 泵站控制室（蓝色门禁卡）：6 个液氮储存罐，每个一份液氮（液氮冰冻弹、冰冻弹的材料）
        ...[[1814, 1146], [1830, 1146], [1846, 1146], [1862, 1146], [1872, 1124], [1888, 1124]].map(([x, y]) => ({ kind: 'dewar', loot: 'dewar', name: '液氮储存罐', fixed: { ln2: 1 }, x, y })),
      ],
    });
    addBuilding(A, g, {
      id: 'command', name: '指挥帐篷', x: 864, y: 144, w: 128, h: 96, wall: 'canvas', floor: 'tarp', roof: 'tent', lift: 12,
      doors: [{ side: 's', a: 912, b: 944 }],
      furniture: [{ kind: 'table', x: 916, y: 172, w: 40, h: 22 }],
      containers: [{ kind: 'campLocked', loot: 'campLocked', x: 972, y: 230, locked: true }, { kind: 'footlocker', loot: 'footlocker', x: 886, y: 230 }, { kind: 'ammo', loot: 'ammo', x: 884, y: 168 }],
    });
    addBuilding(A, g, {
      id: 'shack', name: '潜水小屋', x: 784, y: 1280, w: 80, h: 64, wall: 'plank', floor: 'wood', roof: 'shack', lift: 12,
      doors: [{ side: 's', a: 800, b: 832 }],
      containers: [{ kind: 'oxygenRack', loot: 'oxygenRack', x: 818, y: 1314, fixed: { oxygen: 2 } }, { kind: 'crate', loot: 'dive', x: 846, y: 1334 }],
    });

    // 7. 实验室院子：围栏、卡车、发电机
    const fence = (x, y, w, h) => {
      A.mark(x, y, w, h, LOW);
      const horiz = w > h;
      for (let i = 0; i < (horiz ? w : h); i += 2) {
        const px = horiz ? x + i : x, py = horiz ? y : y + i;
        R(g, px, py + (horiz ? 1 : 0), horiz ? 1 : 3, horiz ? 3 : 1, (i / 2) % 2 ? '#9aa0a0' : '#6a7070');
      }
      for (let i = 0; i <= (horiz ? w : h); i += 24) R(g, horiz ? x + i : x - 1, horiz ? y - 4 : y + i, 3, horiz ? 8 : 3, '#4a5050');
    };
    fence(1584, 112, 720, 4); fence(1584, 636, 336, 4); fence(1984, 636, 320, 4);
    fence(1584, 112, 4, 224); fence(1584, 400, 4, 240); fence(2300, 112, 4, 528);
    A.reserve(1570, 100, 750, 560);
    const solidProp = (x, y, w, h, spr, ox, oy, flags = SOLID) => { A.mark(x - w / 2, y - h, w, h, flags); A.props.push({ x, y, spr, ox, oy }); };
    solidProp(1660, 196, 60, 22, truckSprite(), 32, 36);
    solidProp(2226, 560, 40, 20, generatorSprite(), 22, 32);
    for (const [x, y, col] of [[1620, 600, '#3a6ad0'], [1634, 604, '#3a6ad0'], [2260, 600, '#c84a30'], [2276, 596, '#e8c040']]) { solidProp(x, y, 12, 6, barrelSprite(col), 7, 17); A.vaults.push({ x: x - 6, y: y - 6, w: 12, h: 6, kind: 'rail', name: '油桶' }); }
    A.containers.push({ kind: 'crate', loot: 'crate', x: 2240, y: 220, area: 'land' }, { kind: 'crate', loot: 'crate', x: 1652, y: 560, area: 'land' });

    // 8. 军营：帐篷、沙袋、瞭望塔
    for (const [x, y] of [[640, 128], [736, 128], [640, 224]]) { A.mark(x, y, 72, 48, WALL); A.props.push({ x: x + 36, y: y + 48, spr: tentSprite(72, 48), ox: 37, oy: 50 }); }
    for (const [x, y, w, h] of [[624, 432, 112, 10], [800, 432, 128, 10], [608, 272, 10, 128], [1040, 280, 10, 120]]) { FURN.sandbag(g, x, y, w, h, r); A.mark(x, y, w, h, SOLID); A.vaults.push({ x, y, w, h, kind: 'mantle', name: '沙袋墙' }); }
    solidProp(1020, 392, 30, 10, towerSprite(), 20, 62);
    A.props.push({ x: 860, y: 306, spr: flagSprite(), ox: 3, oy: 42 });
    A.props.push({ x: 800, y: 368, spr: campfireSprite(), ox: 14, oy: 14, fire: true });
    A.props.push({ x: 960, y: 456, spr: crateStackSprite(), ox: 15, oy: 24 }); A.mark(946, 440, 28, 14, SOLID); A.vaults.push({ x: 946, y: 440, w: 28, h: 14, kind: 'mantle', name: '木箱堆' });
    A.containers.push(
      { kind: 'ammo', loot: 'ammo', x: 690, y: 312, area: 'land' }, { kind: 'ammo', loot: 'ammo', x: 786, y: 300, area: 'land' },
      { kind: 'footlocker', loot: 'footlocker', x: 676, y: 192, area: 'land' }, { kind: 'footlocker', loot: 'footlocker', x: 772, y: 192, area: 'land' },
      { kind: 'crate', loot: 'crate', x: 966, y: 312, area: 'land' });
    A.reserve(600, 72, 470, 410);

    // 9. 猎人瞭望台、出发营地、训练场、撤离点
    solidProp(420, 300, 34, 12, towerSprite(), 20, 62);
    A.containers.push({ kind: 'crate', loot: 'tower', x: 446, y: 322, area: 'land' });
    A.reserve(380, 230, 90, 110);
    A.mark(112, 1584, 64, 36, WALL); A.props.push({ x: 144, y: 1620, spr: tentSprite(64, 36), ox: 33, oy: 38 });
    A.props.push({ x: 206, y: 1640, spr: campfireSprite(), ox: 14, oy: 14, fire: true });
    A.props.push({ x: 286, y: 1604, spr: crateStackSprite(), ox: 15, oy: 24 }); A.mark(272, 1588, 28, 14, SOLID); A.vaults.push({ x: 272, y: 1588, w: 28, h: 14, kind: 'mantle', name: '木箱堆' });
    A.props.push({ x: 262, y: 1736, spr: signSprite(), ox: 9, oy: 21 });
    A.reserve(90, 1540, 260, 230);
    A.points.spawn = { x: 238, y: 1688 };
    // 训练场（教程）
    const TG = { x: 352, y: 1488, w: 208, h: 152 };
    for (const [x, y, w, h] of [[TG.x, TG.y, TG.w, 4], [TG.x, TG.y + TG.h, TG.w, 4], [TG.x + TG.w, TG.y, 4, TG.h + 4], [TG.x, TG.y, 4, 96]]) {
      for (let i = 0; i < Math.max(w, h); i += 3) R(g, w > h ? x + i : x, w > h ? y : y + i, w > h ? 2 : 3, w > h ? 3 : 2, '#8a6a44');
      for (let i = 0; i <= Math.max(w, h); i += 16) { R(g, w > h ? x + i : x - 1, w > h ? y - 3 : y + i, 3, 6, '#5e432c'); }
      A.mark(x, y, w, h, LOW); A.vaults.push({ x, y, w, h, kind: 'rail', name: '木栅栏' });
    }
    A.reserve(TG.x - 10, TG.y - 10, TG.w + 30, TG.h + 30);
    A.points.training = TG;
    A.points.dummies = [{ x: 520, y: 1520 }, { x: 538, y: 1568 }, { x: 512, y: 1612 }];
    A.containers.push({ kind: 'training', loot: 'training', x: 392, y: 1524, area: 'land', tutorial: true, fixed: { energy: 1, salt: 1, sugar: 1, water: 2, copper: 1 } },
      { kind: 'locked', loot: 'training', x: 448, y: 1524, area: 'land', tutorial: true, locked: true, fixed: { blueprint: 1, ammo_freeze: 20, smoke: 1 } });
    const pad = (x, y, paid) => {
      disc(g, x + 3, y + 3, 36, 24, 'rgba(20,30,20,.3)');
      disc(g, x, y, 36, 24, paid ? '#7a7a5e' : '#7a8474'); disc(g, x, y, 32, 21, paid ? '#8e8c6c' : '#8e9a86');
      const c = paid ? '#e8c890' : '#dfe8cc';
      R(g, x - 9, y - 10, 4, 20, c); R(g, x + 5, y - 10, 4, 20, c); R(g, x - 5, y - 2, 10, 4, c);
      for (let a = 0; a < 16; a++) { const t = a / 16 * Math.PI * 2; R(g, x + Math.cos(t) * 28 - 1, y + Math.sin(t) * 18.5 - 1, 3, 2, c); }
      A.reserve(x - 70, y - 60, 140, 120);
    };
    pad(1408, 816, false); pad(2208, 1664, true);
    A.props.push({ x: 1366, y: 790, spr: signSprite('#9bd0b0'), ox: 9, oy: 21 }, { x: 2166, y: 1638, spr: signSprite('#e8b060'), ox: 9, oy: 21 });
    A.points.exits = [{ kind: 'flare', x: 1408, y: 816 }, { kind: 'paid', x: 2208, y: 1664 }];
    A.reserve(1340, 700, 160, 100);

    // 10. 野外物资箱与柴堆
    for (const [x, y] of [[248, 520], [760, 690], [1010, 1190], [1490, 640], [2100, 890], [1520, 1400], [612, 1640], [1720, 1580], [2250, 1220], [2030, 300], [1300, 1100]])
      A.containers.push({ kind: 'crate', loot: 'crate', x, y, area: 'land' });
    A.props.push({ x: 560, y: 800, spr: logPileSprite(), ox: 17, oy: 14 }); A.mark(544, 788, 34, 12, SOLID); A.vaults.push({ x: 544, y: 788, w: 34, h: 12, kind: 'mantle', name: '柴堆' });
    A.containers.push({ kind: 'crate', loot: 'shed', x: 580, y: 830, area: 'land' });
    for (const c of A.containers) A.reserve(c.x - 14, c.y - 18, 28, 26);

    // 11. 树、灌木、石头
    const pines = [], leaves = [];
    for (let s = 0; s < 3; s++) for (let k = 0; k < 6; k++) { pines.push({ spr: P.pineSprite(100 + s * 17 + k, s, k), size: s }); leaves.push({ spr: P.leafSprite(300 + s * 13 + k, s, k % 4), size: s }); }
    const autumn = [P.leafSprite(901, 1, 4), P.leafSprite(902, 2, 4)];
    const burntPine = [P.burntSprite('pine', 1), P.burntSprite('pine', 2)], burntLeaf = [P.burntSprite('leaf', 3), P.burntSprite('leaf', 4)];
    const bushes = [0, 1, 2, 3, 4, 5].map(i => P.bushSprite(40 + i, i % 3 === 0));
    const rocks = [0, 1, 2, 3].map(i => P.rockSprite(60 + i, 14 + i * 3, 10 + i));
    const step = 22, treeGrid = new Map(), TGS = 32, GAP = 27;   // 树与树至少隔 27 像素，人能在林子里正常穿行
    const tooClose = (x, y, d = GAP) => { const gx = Math.floor(x / TGS), gy = Math.floor(y / TGS); for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) { const L = treeGrid.get((gx + i) + ',' + (gy + j)); if (L) for (const t of L) if (Math.hypot(t.x - x, t.y - y) < d) return true; } return false; };
    for (let y = 30; y < LH - 10; y += step) for (let x = 14; x < LW - 10; x += step) {
      const tx = Math.round(x + (r() - .5) * step * .9), ty = Math.round(y + (r() - .5) * step * .9);
      const dens = A.forest(tx, ty);
      if (r() > dens) continue;
      if (A.isReserved(tx, ty) || A.water(tx, ty) < 14 || A.road(tx, ty) < 10) continue;
      if (A.at(tx, ty) & F.MOVE) continue;
      if (tooClose(tx, ty)) continue;
      const pineChance = dens > .5 ? .7 : .35;
      const isPine = r() < pineChance;
      const pool = isPine ? pines : (r() < .08 ? autumn.map(s => ({ spr: s })) : leaves);
      const v = pool[Math.floor(r() * pool.length)];
      const tree = { x: tx, y: ty, kind: isPine ? 'pine' : 'leaf', spr: v.spr, burnt: isPine ? burntPine[Math.floor(r() * 2)] : burntLeaf[Math.floor(r() * 2)], state: 0 };
      tree.ox = Math.floor(tree.spr.ww / 2); tree.oy = tree.spr.wh - 2;
      A.trees.push(tree);
      const key = Math.floor(tx / TGS) + ',' + Math.floor(ty / TGS); if (!treeGrid.has(key)) treeGrid.set(key, []); treeGrid.get(key).push(tree);
      A.mark(tx - 3, ty - 4, 6, 6, SOLID);
    }
    // 树林深处藏着补给箱
    let supplies = 0;
    for (let k = 0; k < 4000 && supplies < 10; k++) {
      const x = Math.round(40 + r() * (LW - 80)), y = Math.round(40 + r() * (LH - 80));
      if (A.forest(x, y) < .55 || A.isReserved(x, y) || A.water(x, y) < 20 || A.road(x, y) < 20 || (A.at(x, y) & F.MOVE) || tooClose(x, y, 18)) continue;
      if (A.containers.some(c => Math.hypot(c.x - x, c.y - y) < 260)) continue;
      A.containers.push({ kind: 'supply', loot: 'supply', x, y, area: 'land' });
      A.reserve(x - 14, y - 18, 28, 26); supplies++;
    }
    for (const t of A.trees) {
      const s = t.spr.ww / 34;
      disc(g, t.x + 5 * s, t.y + 1, 13 * s, 4.5 * s, 'rgba(18,30,16,.32)');
    }
    for (let i = 0; i < 900; i++) {
      const x = r() * LW, y = r() * LH;
      if (A.isReserved(x, y) || A.water(x, y) < 10 || A.road(x, y) < 4 || (A.at(x, y) & F.MOVE)) continue;
      if (i % 5 === 0) {
        const spr = rocks[i % rocks.length]; A.props.push({ x, y, spr, ox: spr.ww / 2, oy: spr.wh - 2 }); A.mark(x - spr.ww / 2 + 2, y - 5, spr.ww - 4, 6, SOLID); A.vaults.push({ x: x - spr.ww / 2 + 2, y: y - 5, w: spr.ww - 4, h: 6, kind: 'hop', name: '石头' });
      } else if (A.forest(x, y) > .15 || r() < .4) {
        const spr = bushes[i % bushes.length]; A.props.push({ x, y, spr, ox: spr.ww / 2, oy: spr.wh - 2, bush: true });
      }
    }

    // 12. 地面细节：草丛、花、碎石、芦苇、睡莲
    const tuftCols = ['#86a452', '#6e9044', '#9ab45c', '#5e7e3c'];
    for (let i = 0; i < 26000; i++) {
      const x = Math.floor(r() * LW), y = Math.floor(r() * LH);
      const w = A.water(x, y); if (w < 6) continue;
      const zc = ZONE[(y >> 3) * A.cols + (x >> 3)];
      if (zc === 1 && r() > .08) continue;
      if (A.isReserved(x, y) && (r() > .4 || A.at(x, y) !== 0 || A.buildings.some(b => x >= b.x - 2 && x < b.x + b.w + 2 && y >= b.y - 4 && y < b.y + b.h + 2))) continue;
      const rd = A.road(x, y);
      if (rd < -2) { if (r() < .5) R(g, x, y, 1 + (r() < .3), 1, r() < .5 ? '#c4ae84' : '#7a6646'); if (ART > 1) R(g, x, y, HP, HP, '#d8c49a'); continue; }
      const f = A.forest(x, y);
      if (f > .55) {
        if (r() < .5) { R(g, x, y, 2, 1, r() < .5 ? '#5a4a30' : '#2a3e26'); if (ART > 1) R(g, x, y, 2, HP, '#6e5c3e'); }
        else if (ART > 1) { R(g, x, y, HP, 2, '#4e7038'); R(g, x + .5, y - .5, HP, 2.5, '#5e8044'); R(g, x + 1.5, y + .5, HP, 2, '#3e5e30'); R(g, x + 2, y + 1, HP, 1.5, '#4e7038'); }
        else { R(g, x, y, 1, 2, '#4e7038'); R(g, x + 2, y + 1, 1, 2, '#3e5e30'); }
        continue;
      }
      const c = tuftCols[Math.floor(r() * tuftCols.length)];
      if (ART > 1) {
        // 一撮细草：5 根粗细只有半像素的草叶，左亮右暗
        const hi = P.adjust(c, .1, 8), lo = P.adjust(c, -.1, -8);
        R(g, x, y + .5, HP, 1.5, hi); R(g, x + .5, y - .5, HP, 2.5, c); R(g, x + 1, y - 1.5, HP, 3.5, c); R(g, x + 1.5, y - .5, HP, 2.5, lo); R(g, x + 2, y + .5, HP, 1.5, lo);
        R(g, x + 1, y - 1.5, HP, HP, hi);
      } else { R(g, x, y, 1, 2, c); R(g, x + 1, y - 1, 1, 3, c); R(g, x + 2, y, 1, 2, P.adjust(c, -.08, -6)); }
    }
    const flowers = ['#f4f0e0', '#f0d040', '#c070d0', '#e06060', '#70a0f0'];
    for (let i = 0; i < 1400; i++) {
      const x = Math.floor(r() * LW), y = Math.floor(r() * LH);
      if (A.isReserved(x, y) || A.water(x, y) < 10 || A.road(x, y) < 3 || A.forest(x, y) > .55) continue;
      const c = flowers[Math.floor(r() * flowers.length)];
      R(g, x, y + 1, HP, 2, '#4e7a38');
      if (ART > 1) { R(g, x + .5, y + 2, 1, HP, '#5e8a44'); for (const [a, b] of [[-1, 0], [1, 0], [0, -1], [0, 1]]) R(g, x + a * .5 - .25, y + b * .5 - .25, 1, 1, c); R(g, x - .5, y - .5, HP, HP, P.adjust(c, .1, 10)); R(g, x, y, HP, HP, '#f8d040'); }
      else { R(g, x - 1, y, 3, 1, c); R(g, x, y - 1, 1, 3, c); R(g, x, y, 1, 1, '#f8e070'); }
    }
    for (let i = 0; i < 2600; i++) {
      const x = Math.floor(r() * LW), y = Math.floor(r() * LH), w = A.water(x, y);
      if (w > -1 && w < 6 && r() < .7) { R(g, x, y - 5, HP, 6, r() < .5 ? '#6a8a3e' : '#8a9a4e'); R(g, x + 1, y - 3, HP, 4, '#5a7a36'); if (ART > 1) R(g, x + .5, y - 4, HP, 5, '#7a9a46'); if (r() < .2) R(g, x, y - 7, 1, 2, '#7a5030'); }
      else if (w < -8 && w > -40 && r() < .08) { disc(g, x, y, 3.5, 2.5, '#4a8a44'); R(g, x, y - 1, 2, 1, '#2e5a2c'); if (r() < .2) R(g, x + 1, y - 1, 2, 2, '#f0c8e0'); }
    }
    for (let i = 0; i < 1600; i++) {
      const x = r() * LW, y = r() * LH, w = A.water(x, y);
      if (w < -2) A.sparkles.push({ x: Math.round(x), y: Math.round(y), len: 2 + Math.floor(r() * 4), ph: r() * 6.28, river: polyDist(x, y, RIVER) < RIVER_W });
    }
    A.sparkles.sort((a, b) => a.y - b.y);

    // 13. 敌人刷新组
    A.groups = [
      { id: 'forestW', x: 300, y: 470, r: 90, count: [0, 1], types: ['rifle'], zone: '森林' },
      { id: 'forestN', x: 760, y: 640, r: 80, count: [0, 1], types: ['rifle'], zone: '森林' },
      { id: 'cabin', x: 400, y: 960, r: 60, count: [2, 3], types: ['leader', 'rifle', 'rifle'], zone: '林间小屋', inside: { x: 360, y: 800 } },
      { id: 'greenhouse', x: 520, y: 1210, r: 50, count: [2, 3], types: ['leader', 'rifle', 'rifle'], zone: '温室' },
      { id: 'camp', x: 830, y: 330, r: 90, count: [3, 4], types: ['leader', 'rifle', 'rifle', 'rifle'], zone: '军营' },
      { id: 'labPatrol', route: [[960, 436], [1170, 412], [1400, 388], [1560, 368], [1700, 470], [1560, 368], [1400, 388], [1170, 412]], count: [3, 3], types: ['leader', 'rifle', 'rifle'], card: 'card_lab', zone: '实验室巡逻' },
      { id: 'labYard', x: 1700, y: 560, r: 70, count: [2, 3], types: ['leader', 'rifle', 'rifle'], zone: '实验室' },
      { id: 'labIn', x: 1840, y: 300, r: 50, count: [3, 3], types: ['leader', 'rifle', 'rifle'], zone: '实验室' },
      { id: 'pumpPatrol', route: [[1560, 1010], [1960, 1010], [1960, 1280], [1560, 1280]], count: [2, 2], types: ['leader', 'rifle'], card: 'card_pump', zone: '泵站巡逻' },
      { id: 'pump', x: 1700, y: 1180, r: 40, count: [2, 3], types: ['leader', 'rifle', 'rifle'], zone: '泵站' },
      { id: 'lake', x: 1000, y: 1250, r: 70, count: [1, 2], types: ['rifle'], zone: '湖岸' },
      { id: 'eastWood', x: 2140, y: 900, r: 80, count: [1, 1], types: ['rifle'], zone: '东林' },
      { id: 'flare', x: 1440, y: 720, r: 60, count: [1, 2], types: ['rifle', 'rifle'], zone: '信号弹撤离点' },
    ];
    A.labels = [
      { x: 400, y: 736, t: '林间小屋' }, { x: 520, y: 1056, t: '温室' }, { x: 830, y: 74, t: '军营' }, { x: 1936, y: 160, t: '实验室' },
      { x: 1760, y: 1010, t: '泵站' }, { x: 860, y: 1262, t: '潜水小屋 · 码头' }, { x: 420, y: 216, t: '猎人瞭望台' }, { x: 200, y: 1530, t: '出发营地' },
      { x: 1408, y: 770, t: '信号弹撤离' }, { x: 2208, y: 1616, t: '材料撤离' }, { x: 1150, y: 1500, t: '湖' }, { x: 300, y: 420, t: '森林' },
    ];
    A.ground = ground;
    A.minimap = minimapOf(A, 8);
    return A;
  }

  function minimapOf(A, scale) {
    const w = Math.ceil(A.W / scale), h = Math.ceil(A.H / scale), cv = document.createElement('canvas'), c = (cv.width = w, cv.height = h, cv.getContext('2d'));
    c.imageSmoothingEnabled = true; c.drawImage(A.ground, 0, 0, w, h);
    for (const t of A.trees) { c.fillStyle = t.kind === 'pine' ? '#284a30' : '#3e6a34'; c.fillRect(t.x / scale - 1, t.y / scale - 2, 3, 3); }
    for (const b of A.buildings) {
      c.fillStyle = '#20241e'; c.fillRect(b.x / scale - 1, b.y / scale - 1, b.w / scale + 2, b.h / scale + 2);
      c.fillStyle = { cabin: '#8a6a48', glass: '#9cc8c0', lab: '#c8ccc6', pump: '#7a8c96', tent: '#6e7a52', shack: '#8a6a44' }[b.roof] || '#999';
      c.fillRect(b.x / scale, b.y / scale, b.w / scale, b.h / scale);
    }
    return cv;
  }

  /* ---------- 水下 ---------- */
  function buildWater() {
    const W = 1400, H = 900, A = new Area('water', W, H);
    const ground = canvas(W, H), g = ctx2d(ground), r = rng(77);
    const wreck = { cx: 720, cy: 500, rx: 196, ry: 70 };
    const hull = (x, y) => Math.hypot((x - wreck.cx) / wreck.rx, (y - wreck.cy) / wreck.ry);
    const edge = (x, y) => Math.min(x, y, W - x, H - y) + N1[(y & 511) * 512 + (x & 511)] * 34 + N2[(y & 511) * 512 + (x & 511)] * 10;
    const SANDP = ['#3e6e6c', '#467872', '#4e8278', '#588c7e', '#62947f'].map(P.parse);
    const ROCKP = ['#1c3440', '#22404a', '#2a4c54', '#33585e'].map(P.parse);
    const GW = W * ART, GH = H * ART, img = g.createImageData(GW, GH), d = img.data;
    for (let Y = 0; Y < GH; Y++) for (let X = 0; X < GW; X++) {
      const x = (X / ART) | 0, y = (Y / ART) | 0;
      const ni = (y & 511) * 512 + (x & 511), n1 = N1[ni], n2 = N2[(Y & 511) * 512 + (X & 511)];
      const e = edge(x, y);
      let hs = (Math.imul(X, 374761393) + Math.imul(Y, 668265263)) | 0; hs = Math.imul(hs ^ (hs >>> 13), 1274126177);
      const sp = ((hs ^ (hs >>> 16)) >>> 0) / 4294967296 - .5;
      let pal, v;
      if (e < 46) { pal = ROCKP; v = 1.5 + n2 * 1.6 + (e - 30) / 20 + sp * 1.1; }
      else {
        pal = SANDP;
        const ripple = Math.sin((X * .7 + Y * .35) / ART * .22 + n1 * 3) * .55;
        v = 2 + n1 * 1.1 + ripple + n2 * .4 - Math.max(0, 1 - e / 160) * 1.4 + sp * .9;
      }
      const top = pal.length - 1, base = clamp(Math.floor(v), 0, top), frac = v - Math.floor(v);
      const idx = (v >= 0 && v < top && frac * 16 > BAYER[(Y & 3) * 4 + (X & 3)]) ? base + 1 : base;
      const col = pal[idx], o = (Y * GW + X) * 4;
      d[o] = col[0]; d[o + 1] = col[1]; d[o + 2] = col[2]; d[o + 3] = 255;
    }
    g.putImageData(img, 0, 0);
    for (let cy = 0; cy < A.rows; cy++) for (let cx = 0; cx < A.cols; cx++) if (edge(cx * CELL + 4, cy * CELL + 4) < 40) A.grid[cy * A.cols + cx] |= SOLID;
    // 沉船
    for (let y = wreck.cy - wreck.ry - 8; y < wreck.cy + wreck.ry + 8; y++) for (let x = wreck.cx - wreck.rx - 8; x < wreck.cx + wreck.rx + 8; x++) {
      const h = hull(x, y);
      if (h < .92) { if ((x + (y >> 3)) % 9 === 0) R(g, x, y, 1, 1, '#3a2a1e'); else R(g, x, y, 1, 1, ((y >> 3) & 1) ? '#5a4632' : '#4e3c2a'); }
      else if (h < 1.04) R(g, x, y, 1, 1, h < .97 ? '#6e5640' : '#3a2c20');
    }
    const breach = (x, y) => x < wreck.cx - 90 && y > wreck.cy + 10;
    for (let cy = 0; cy < A.rows; cy++) for (let cx = 0; cx < A.cols; cx++) {
      const x = cx * CELL + 4, y = cy * CELL + 4, h = hull(x, y);
      if (h > .88 && h < 1.08 && !breach(x, y)) A.grid[cy * A.cols + cx] |= SOLID;
    }
    disc(g, wreck.cx - 150, wreck.cy + 44, 26, 12, '#2a4a4c');
    R(g, wreck.cx - 20, wreck.cy - 30, 70, 50, '#3e3024'); R(g, wreck.cx - 18, wreck.cy - 28, 66, 46, '#6a5440'); R(g, wreck.cx - 18, wreck.cy - 28, 66, 2, '#8a7058');
    A.mark(wreck.cx - 20, wreck.cy - 30, 70, 50, SOLID);
    for (const [x, y] of [[wreck.cx - 110, wreck.cy - 6], [wreck.cx + 120, wreck.cy + 2]]) { disc(g, x, y, 6, 6, '#3a2c20'); disc(g, x, y, 4, 4, '#5a4632'); }
    R(g, wreck.cx + 60, wreck.cy - 4, 110, 4, '#4e3c2a');
    // 锚和桶
    const anchor = canvas(20, 26), ac = ctx2d(anchor);
    R(ac, 9, 2, 3, 20, '#4a5258'); R(ac, 5, 5, 11, 2, '#4a5258'); disc(ac, 10.5, 2.5, 3, 3, '#4a5258'); disc(ac, 10.5, 2.5, 1.4, 1.4, null);
    R(ac, 3, 20, 15, 3, '#4a5258'); R(ac, 2, 16, 3, 5, '#4a5258'); R(ac, 16, 16, 3, 5, '#4a5258'); R(ac, 9, 2, 1, 20, '#7a8288');
    A.props.push({ x: 1040, y: 340, spr: anchor, ox: 10, oy: 24 });
    for (const [x, y] of [[360, 640], [376, 650], [1100, 560]]) A.props.push({ x, y, spr: barrelSprite('#4a6a5a'), ox: 7, oy: 17 });
    // 石头和水草
    const rocks = [0, 1, 2].map(i => P.rockSprite(80 + i, 18 + i * 6, 12 + i * 3, false));
    for (let i = 0; i < 46; i++) {
      const x = 70 + r() * (W - 140), y = 70 + r() * (H - 140);
      if (hull(x, y) < 1.3 || Math.hypot(x - 700, y - 100) < 60 || edge(x | 0, y | 0) < 60) continue;
      const spr = rocks[i % 3];
      A.props.push({ x, y, spr, ox: spr.ww / 2, oy: spr.wh - 2, tint: true }); A.mark(x - spr.ww / 2 + 2, y - 6, spr.ww - 4, 7, SOLID);
    }
    for (let i = 0; i < 160; i++) {
      const x = 60 + r() * (W - 120), y = 60 + r() * (H - 120);
      if (hull(x, y) < 1.1 || edge(x | 0, y | 0) < 50) continue;
      A.weeds.push({ x: Math.round(x), y: Math.round(y), h: 8 + r() * 16, ph: r() * 6.28, c: r() < .5 ? '#3e8a5a' : '#5a9a4a' });
    }
    A.weeds.sort((a, b) => a.y - b.y);
    A.points.ascend = { x: 700, y: 110 };
    A.points.spawn = { x: 700, y: 128 };
    disc(g, 700, 110, 22, 10, '#5e9a8c');
    A.containers.push(
      { kind: 'wreckLocked', loot: 'wreckLocked', x: 640, y: 520, area: 'water', locked: true },
      { kind: 'wreck', loot: 'wreck', x: 800, y: 530, area: 'water' },
      { kind: 'wreck', loot: 'wreck', x: 250, y: 320, area: 'water' },
      { kind: 'wreck', loot: 'wreck', x: 1150, y: 720, area: 'water' },
      { kind: 'wreckLocked', loot: 'wreckLocked', x: 1210, y: 250, area: 'water', locked: true },
    );
    A.labels = [{ x: 720, y: 400, t: '沉船' }, { x: 700, y: 80, t: '上浮绳' }];
    A.ground = ground;
    A.minimap = minimapOf(A, 8);
    return A;
  }

  let cache = null;
  function build() {
    if (!cache) cache = { land: buildLand(), water: buildWater() };
    return cache;
  }

  window.World = { build, CELL, F, WALL, SOLID, LOW, pixelText, textWidth, R, disc, riverX };
})();
