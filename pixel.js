/* 战地化学 Combat Chemistry · 像素美术：调色、像素画笔、物品图标、角色、树木和容器精灵。
   所有图像都在运行时用代码绘制，原创内容。 */
(() => {
  'use strict';

  /* ---------- 颜色工具 ---------- */
  function parse(hex) {
    let h = hex.replace('#', '');
    if (h.length === 3 || h.length === 4) h = h.split('').map(c => c + c).join('');
    const n = parseInt(h.slice(0, 6), 16);
    return [n >> 16 & 255, n >> 8 & 255, n & 255, h.length === 8 ? parseInt(h.slice(6, 8), 16) : 255];
  }
  function toHex([r, g, b, a = 255]) {
    const c = v => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0');
    return '#' + c(r) + c(g) + c(b) + (a < 255 ? c(a) : '');
  }
  function rgb2hsl(r, g, b) {
    r /= 255; g /= 255; b /= 255;
    const max = Math.max(r, g, b), min = Math.min(r, g, b);
    let h = 0, s = 0; const l = (max + min) / 2;
    if (max !== min) {
      const d = max - min;
      s = l > .5 ? d / (2 - max - min) : d / (max + min);
      h = max === r ? (g - b) / d + (g < b ? 6 : 0) : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
      h *= 60;
    }
    return [h, s, l];
  }
  function hsl2rgb(h, s, l) {
    h = ((h % 360) + 360) % 360;
    const c = (1 - Math.abs(2 * l - 1)) * s, x = c * (1 - Math.abs((h / 60) % 2 - 1)), m = l - c / 2;
    const [r, g, b] = h < 60 ? [c, x, 0] : h < 120 ? [x, c, 0] : h < 180 ? [0, c, x] : h < 240 ? [0, x, c] : h < 300 ? [x, 0, c] : [c, 0, x];
    return [(r + m) * 255, (g + m) * 255, (b + m) * 255];
  }
  function toward(h, target, amount) {
    let d = ((target - h + 540) % 360) - 180;
    return h + Math.sign(d) * Math.min(Math.abs(d), amount);
  }
  // 高光偏暖、阴影偏冷的色阶，像素画常用的“色相偏移”。
  function adjust(hex, dl, warm, ds = 0) {
    const [r, g, b, a] = parse(hex);
    let [h, s, l] = rgb2hsl(r, g, b);
    if (s > 0.04) h = warm > 0 ? toward(h, 55, warm) : toward(h, 235, -warm);
    s = Math.max(0, Math.min(1, s + ds));
    l = Math.max(0, Math.min(1, l + dl));
    return toHex([...hsl2rgb(h, s, l), a]);
  }
  const toneCache = new Map();
  function tones(hex) {
    if (toneCache.has(hex)) return toneCache.get(hex);
    const t = [adjust(hex, 0.11, 10, 0.03), hex, adjust(hex, -0.1, -10, -0.02), adjust(hex, -0.22, -18, -0.05)];
    toneCache.set(hex, t);
    return t;
  }
  function mix(a, b, t) {
    const A = parse(a), B = parse(b);
    return toHex(A.map((v, i) => v + (B[i] - v) * t));
  }

  /* ---------- 像素画笔（高清：所有形状按 ART 倍密度栅格化） ---------- */
  // 画质：高清 = 每个世界单位 2 个像素；流畅 = 1 个像素（老电脑用）
  // 默认“方块像素”：每个美术像素在屏幕上是整数倍的大方块（像《我的世界》）；“精细”模式像素小一半
  const ART = 2;   // 每个世界单位 2×2 像素（高清像素），镜头只按整数倍放大，保证锐利
  class Painter {
    // w、h、坐标都用“逻辑像素”，内部缓冲是 s 倍
    constructor(w, h, s = ART) {
      this.s = s; this.lw = w; this.lh = h;
      this.w = Math.round(w * s); this.h = Math.round(h * s);
      const n = this.w * this.h;
      this.mat = new Int16Array(n).fill(-1);
      this.tone = new Int8Array(n).fill(1);
      this.fixed = new Uint8Array(n);
      this.mats = []; this.keys = new Map(); this.extra = new Map();
    }
    M(c) {
      let i = this.keys.get(c);
      if (i === undefined) { i = this.mats.length; this.mats.push(tones(c)); this.keys.set(c, i); }
      return i;
    }
    // 高清像素（内部坐标）
    fpx(X, Y, c, t) {
      X = Math.floor(X); Y = Math.floor(Y);
      if (X < 0 || Y < 0 || X >= this.w || Y >= this.h) return;
      const i = Y * this.w + X;
      if (c === null) { this.mat[i] = -1; this.extra.delete(i); return; }
      this.mat[i] = this.M(c);
      if (t != null) { this.tone[i] = t; this.fixed[i] = 1; } else { this.tone[i] = 1; this.fixed[i] = 0; }
    }
    // 逻辑像素：填一个 s×s 的块
    px(x, y, c, t) {
      const s = this.s, X = Math.floor(x * s), Y = Math.floor(y * s);
      for (let j = 0; j < s; j++) for (let i = 0; i < s; i++) this.fpx(X + i, Y + j, c, t);
    }
    getH(X, Y) { return X < 0 || Y < 0 || X >= this.w || Y >= this.h ? -1 : this.mat[Y * this.w + X]; }
    get(x, y) { return this.getH(Math.floor(x * this.s), Math.floor(y * this.s)); }
    rect(x, y, w, h, c, t) {
      const s = this.s, X0 = Math.round(x * s), Y0 = Math.round(y * s), X1 = Math.round((x + w) * s), Y1 = Math.round((y + h) * s);
      for (let Y = Y0; Y < Y1; Y++) for (let X = X0; X < X1; X++) this.fpx(X, Y, c, t);
      return this;
    }
    ellipse(cx, cy, rx, ry, c, t) {
      const s = this.s;
      for (let Y = Math.floor((cy - ry - 1) * s); Y <= Math.ceil((cy + ry) * s); Y++)
        for (let X = Math.floor((cx - rx - 1) * s); X <= Math.ceil((cx + rx) * s); X++) {
          const dx = ((X + .5) / s - cx) / rx, dy = ((Y + .5) / s - cy) / ry;
          if (dx * dx + dy * dy <= 1) this.fpx(X, Y, c, t);
        }
      return this;
    }
    poly(pts, c, t) {
      const s = this.s, P0 = pts.map(([x, y]) => [x * s, y * s]), ys = P0.map(p => p[1]);
      for (let Y = Math.floor(Math.min(...ys)); Y <= Math.ceil(Math.max(...ys)); Y++) {
        const yc = Y + .5, xs = [];
        for (let i = 0, j = P0.length - 1; i < P0.length; j = i++) {
          const [x1, y1] = P0[j], [x2, y2] = P0[i];
          if ((y1 <= yc && yc < y2) || (y2 <= yc && yc < y1)) xs.push(x1 + (yc - y1) * (x2 - x1) / (y2 - y1));
        }
        xs.sort((a, b) => a - b);
        for (let k = 0; k + 1 < xs.length; k += 2)
          for (let X = Math.ceil(xs[k] - .5); X < Math.ceil(xs[k + 1] - .5); X++) this.fpx(X, Y, c, t);
      }
      return this;
    }
    line(x0, y0, x1, y1, c, t, w = 1) {
      const s = this.s, b = Math.max(1, Math.round(w * s));
      let X0 = Math.round(x0 * s), Y0 = Math.round(y0 * s);
      const X1 = Math.round(x1 * s), Y1 = Math.round(y1 * s);
      const dx = Math.abs(X1 - X0), dy = -Math.abs(Y1 - Y0), sx = X0 < X1 ? 1 : -1, sy = Y0 < Y1 ? 1 : -1;
      let err = dx + dy;
      for (;;) {
        for (let j = 0; j < b; j++) for (let i = 0; i < b; i++) this.fpx(X0 + i, Y0 + j, c, t);
        if (X0 === X1 && Y0 === Y1) break;
        const e2 = 2 * err;
        if (e2 >= dy) { err += dy; X0 += sx; }
        if (e2 <= dx) { err += dx; Y0 += sy; }
      }
      return this;
    }
    // 边缘光照：左上亮、右下暗（高清下是更细的一圈）
    shade(strength = 1) {
      const { w, h } = this, src = this.mat.slice();
      for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
        const i = y * w + x, m = src[i];
        if (m < 0 || this.fixed[i]) continue;
        const up = y > 0 ? src[i - w] : -1, left = x > 0 ? src[i - 1] : -1;
        const down = y < h - 1 ? src[i + w] : -1, right = x < w - 1 ? src[i + 1] : -1;
        if (down !== m || (strength > 1 && right !== m)) this.tone[i] = 2;
        else if (up !== m || left !== m) this.tone[i] = 0;
      }
      return this;
    }
    // 球面光照（只作用于给定颜色，或所有未固定像素）
    round(cx, cy, rx, ry, c, hi = .42, lo = -.3, dark = -.78) {
      const m = c ? this.M(c) : -2, s = this.s;
      for (let y = 0; y < this.h; y++) for (let x = 0; x < this.w; x++) {
        const i = y * this.w + x;
        if (this.mat[i] < 0 || this.fixed[i] || (m !== -2 && this.mat[i] !== m)) continue;
        const d = -(((x + .5) / s - cx) / rx * .62 + ((y + .5) / s - cy) / ry * .78);
        this.tone[i] = d > hi ? 0 : d < dark ? 3 : d < lo ? 2 : 1;
      }
      return this;
    }
    noise(c, rate, tone, seed = 7) {
      const m = this.M(c); let s = seed;
      const rnd = () => ((s = (Math.imul(s, 1103515245) + 12345) >>> 0) / 4294967296);
      for (let i = 0; i < this.mat.length; i++) if (this.mat[i] === m && !this.fixed[i] && rnd() < rate) this.tone[i] = tone;
      return this;
    }
    // 描边：width 是内部像素；高清下默认 1 个细像素
    outline(color = 'auto', diagonal = false, width = 1) {
      const { w, h } = this, near = [];
      for (let dy = -width; dy <= width; dy++) for (let dx = -width; dx <= width; dx++) {
        if (!dx && !dy) continue;
        if (diagonal ? Math.max(Math.abs(dx), Math.abs(dy)) <= width : Math.abs(dx) + Math.abs(dy) <= width) near.push([dx, dy]);
      }
      near.sort((a, b) => Math.abs(a[0]) + Math.abs(a[1]) - Math.abs(b[0]) - Math.abs(b[1]));
      for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
        const i = y * w + x;
        if (this.mat[i] >= 0) continue;
        let found = -1;
        for (const [dx, dy] of near) { const m = this.getH(x + dx, y + dy); if (m >= 0) { found = m; break; } }
        if (found >= 0) this.extra.set(i, color === 'auto' ? adjust(this.mats[found][3], -0.12, -10) : color);
      }
      return this;
    }
    canvas() {
      const cv = document.createElement('canvas'); cv.width = this.w; cv.height = this.h; cv.ww = this.lw; cv.wh = this.lh;
      const ctx = cv.getContext('2d'), img = ctx.createImageData(this.w, this.h), d = img.data;
      const cache = new Map();
      const rgba = hex => { let v = cache.get(hex); if (!v) { v = parse(hex); cache.set(hex, v); } return v; };
      for (let i = 0; i < this.mat.length; i++) {
        let col = null;
        if (this.mat[i] >= 0) col = this.mats[this.mat[i]][this.tone[i]];
        else if (this.extra.has(i)) col = this.extra.get(i);
        if (!col) continue;
        const [r, g, b, a] = rgba(col);
        d[i * 4] = r; d[i * 4 + 1] = g; d[i * 4 + 2] = b; d[i * 4 + 3] = a;
      }
      ctx.putImageData(img, 0, 0);
      return cv;
    }
  }
  const finish = (p, outline = 'auto') => { p.shade(); if (outline) p.outline(outline); return p.canvas(); };

  /* ---------- 物品图标 24×24 ---------- */
  const ICON = {};
  const I = (id, fn) => { ICON[id] = fn; };
  const cube = (p, x, y, s, c) => { p.rect(x, y, s, s, c); p.rect(x, y, s, 1, c, 0); p.rect(x + s - 1, y + 1, 1, s - 1, c, 2); p.rect(x, y + s - 1, s, 1, c, 2); };
  const bottle = (p, x, y, w, h, glass, opts = {}) => {
    p.rect(x, y, w, h, glass);
    p.rect(x + 1, y - 1, w - 2, 1, glass);
    if (opts.neck) p.rect(x + (w - opts.neck) / 2, y - 1 - opts.neckH, opts.neck, opts.neckH, glass);
    if (opts.cap) p.rect(x + (w - (opts.capW || opts.neck || 4)) / 2, y - 1 - (opts.neckH || 0) - 2, opts.capW || opts.neck || 4, 2, opts.cap);
    if (opts.liquid) p.rect(x + 1, y + (opts.level || 3), w - 2, h - (opts.level || 3) - 1, opts.liquid);
    if (opts.label) p.rect(x, y + (opts.labelY || Math.floor(h / 3)), w, opts.labelH || Math.floor(h / 3), opts.label);
    p.rect(x + 1, y + 1, 1, h - 3, '#ffffffb0', 0);
  };

  I('salt', p => {
    p.ellipse(12, 18, 10.5, 3.6, '#7d8b99'); p.ellipse(12, 17.3, 9.5, 2.8, '#b8c5d1');
    const cs = [[5, 13], [8, 11], [11, 9], [14, 10], [17, 13], [7, 14], [10, 13], [13, 13], [15, 15], [10, 6], [12, 12]];
    cs.forEach(([x, y], i) => cube(p, x, y, 3, i % 2 ? '#f4f6f8' : '#dfe6ec'));
  });
  I('water', p => {
    bottle(p, 7, 7, 10, 15, '#d4ecf3', { neck: 4, neckH: 2, cap: '#3d7fd3', capW: 6, liquid: '#86c8e6', level: 4, label: '#f3f1e8', labelY: 8, labelH: 5 });
    p.rect(9, 10, 6, 1, '#3d7fd3', 1); p.rect(9, 12, 4, 1, '#3d7fd3', 2);
  });
  I('sugar', p => {
    const c = (x, y) => { p.rect(x, y, 7, 7, '#f6f3ea'); p.rect(x, y, 7, 2, '#ffffff', 0); p.rect(x + 5, y + 2, 2, 5, '#d9d2c2', 1); p.rect(x, y + 6, 5, 1, '#d9d2c2', 2); };
    c(4, 13); c(12, 13); c(8, 6);
    [[3, 21], [9, 21], [20, 20], [19, 11]].forEach(([x, y]) => p.px(x, y, '#ffffff', 0));
  });
  I('caffeine', p => {
    const bean = (cx, cy, flip) => {
      p.ellipse(cx, cy, 4.6, 3.4, '#6e4024'); p.round(cx, cy, 4.6, 3.4, '#6e4024');
      p.line(cx - 3, cy + (flip ? 1 : -1), cx + 3, cy + (flip ? -1 : 1), '#2e1a0e', 3);
    };
    bean(8, 8, 0); bean(16, 10, 1); bean(10, 16, 1);
    p.ellipse(18, 18, 3.4, 2.2, '#f4f4f0'); p.rect(18, 16, 1, 4, '#c8c8c0', 2);
  });
  I('copper', p => {
    for (const [rx, ry, c] of [[10, 6, '#c8703c'], [8.5, 5, '#e48a4e'], [7, 4, '#c8703c'], [5.5, 3, '#e48a4e']]) p.ellipse(12, 14, rx, ry, c);
    p.ellipse(12, 14, 4, 2.2, null);
    p.line(20, 13, 22, 4, '#e48a4e', null, 2); p.px(22, 3, '#ffd2a8', 0);
    p.round(12, 14, 10, 6);
  });
  I('zinc', p => {
    p.poly([[3, 11], [21, 11], [23, 19], [1, 19]], '#97a7b7');
    p.poly([[6, 5], [18, 5], [21, 11], [3, 11]], '#c6d3df');
    p.rect(8, 13, 8, 3, '#7a8a9a', 2); p.rect(9, 14, 2, 1, '#e2ecf4', 0); p.rect(13, 14, 2, 1, '#e2ecf4', 0);
  });
  I('lead', p => {
    p.line(5, 0, 7, 4, '#d8d8d0', 0); p.line(15, 0, 16, 7, '#d8d8d0', 0);
    const sinker = (cx, top, s) => {
      p.ellipse(cx, top + 1, 1.6, 1.6, '#6c7076'); p.px(cx - .5, top + 1, null);
      p.poly([[cx - .5, top + 2], [cx + 1, top + 2], [cx + 3.6 * s, top + 8 * s], [cx - 3.6 * s, top + 8 * s]], '#5f646b');
      p.ellipse(cx + .3, top + 9.5 * s, 4.2 * s, 4 * s, '#5f646b');
      p.round(cx, top + 8 * s, 4 * s, 6 * s, '#5f646b');
    };
    sinker(7, 4, 1); sinker(16, 7, 1.05);
  });
  I('magnesium', p => {
    let x = 3, y = 20;
    for (let i = 0; i < 6; i++) { const nx = x + 3, ny = y - (i % 2 ? 1 : 4); p.line(x, y, nx, ny, '#d9dfe6', null, 2); x = nx; y = ny; }
    p.rect(19, 3, 1, 7, '#fff6b0', 0); p.rect(16, 6, 7, 1, '#fff6b0', 0); p.rect(18, 5, 3, 3, '#ffffff', 0);
    p.px(17, 4, '#ffe070', 0); p.px(21, 8, '#ffe070', 0); p.px(21, 4, '#ffe070', 0); p.px(17, 8, '#ffe070', 0);
  });
  I('ln2', p => {
    p.rect(7, 9, 10, 13, '#c4ccd4'); p.ellipse(12, 9, 5, 2, '#e4e9ee'); p.rect(10, 5, 4, 4, '#8f98a2'); p.rect(9, 4, 6, 1, '#6c757e');
    p.rect(7, 14, 10, 3, '#3c70b2'); p.rect(8, 15, 2, 1, '#ffffff', 0);
    p.rect(8, 10, 1, 11, '#ffffff', 0);
    p.ellipse(9, 2.5, 3, 1.8, '#eef6fbd0', 0); p.ellipse(14.5, 1.8, 3, 1.6, '#eef6fbb0', 0); p.ellipse(18, 4, 2.4, 1.4, '#eef6fb90', 0);
  });
  I('ethanol', p => {
    bottle(p, 7, 9, 10, 13, '#d9f0f2', { neck: 4, neckH: 4, cap: '#d4483a', capW: 4, liquid: '#e9f8f6', level: 2, label: '#3e6ec2', labelY: 4, labelH: 6 });
    p.rect(11, 15, 2, 2, '#ffb040', 0); p.px(11, 14, '#ffe070', 0); p.px(12, 16, '#ff7030', 2);
  });
  I('bleach', p => {
    p.rect(5, 9, 13, 13, '#eef0f2'); p.rect(6, 8, 11, 1, '#eef0f2');
    p.rect(14, 4, 4, 5, '#eef0f2'); p.rect(15, 5, 2, 3, null);
    p.rect(6, 5, 5, 3, '#2f6fd0');
    p.rect(5, 14, 13, 4, '#e8c84a'); p.rect(8, 15, 2, 2, '#d04030', 2); p.rect(11, 15, 2, 2, '#d04030', 2);
  });
  I('vinegar', p => {
    bottle(p, 8, 9, 8, 13, '#e6f0ea', { neck: 4, neckH: 4, cap: '#c43c30', capW: 4, liquid: '#f2f6ee', level: 2, label: '#c94434', labelY: 5, labelH: 5 });
    p.rect(10, 7 + 0, 4, 1, '#ffffff', 0); p.rect(10, 15, 4, 1, '#f6e0c0', 0);
  });
  I('ammonia', p => {
    p.rect(8, 10, 9, 12, '#6cb6e6'); p.rect(9, 9, 7, 1, '#6cb6e6');
    p.rect(10, 6, 5, 3, '#f2f2f2'); p.rect(6, 3, 10, 4, '#3a4048'); p.rect(4, 4, 2, 2, '#3a4048'); p.rect(12, 7, 2, 3, '#3a4048');
    p.rect(8, 14, 9, 4, '#f2f2f2'); p.rect(10, 15, 5, 1, '#3a8ad0', 1);
    p.rect(9, 11, 1, 10, '#ffffff', 0);
  });
  I('hcl', p => {
    p.rect(7, 10, 11, 12, '#5aa2da'); p.rect(8, 9, 9, 1, '#5aa2da');
    p.poly([[9, 9], [13, 9], [8, 3], [5, 4]], '#5aa2da'); p.rect(4, 2, 3, 2, '#f0d040');
    p.rect(7, 14, 11, 4, '#f4f4f4'); p.rect(9, 15, 7, 1, '#d04040', 1);
    p.rect(8, 11, 1, 10, '#ffffff', 0);
  });
  I('aluminum', p => {
    p.poly([[5, 15], [19, 15], [22, 22], [8, 22]], '#e4e9ee'); p.line(9, 18, 19, 18, '#b8c0c8', 2); p.line(11, 20, 20, 20, '#c8d0d8', 2);
    p.rect(3, 8, 18, 7, '#cfd6dd'); p.ellipse(3, 11.5, 2, 3.5, '#a0a8b0'); p.ellipse(21, 11.5, 2, 3.5, '#dde3e8');
    p.ellipse(21, 11.5, 1, 1.6, '#7a838c'); p.rect(4, 9, 16, 1, '#ffffff', 0);
  });
  I('rust', p => {
    p.poly([[3, 8], [20, 5], [22, 17], [5, 21]], '#8c4a2a');
    p.noise('#8c4a2a', .35, 0, 11).noise('#8c4a2a', .25, 2, 5);
    [[7, 10], [15, 9], [11, 15], [17, 15], [8, 17]].forEach(([x, y]) => { p.rect(x, y, 2, 2, '#c8692e', 0); });
    p.ellipse(12, 12, 2.4, 2.4, '#6a4a3a'); p.px(12, 12, '#3a2a20', 3);
  });
  I('h2o2', p => {
    bottle(p, 7, 8, 10, 14, '#8a4a1a', { neck: 4, neckH: 2, cap: '#26262a', capW: 6, label: '#f4f2ea', labelY: 4, labelH: 6 });
    p.rect(9, 14, 6, 1, '#3a7fd0', 1); p.rect(9, 16, 4, 1, '#8a4a1a', 2);
  });
  I('mno2', p => {
    p.ellipse(12, 17, 10.5, 4, '#c8dce4'); p.ellipse(12, 16.3, 9.2, 3, '#e4f0f4');
    p.ellipse(12, 14.5, 6.5, 4.2, '#2c2c32'); p.noise('#2c2c32', .3, 0, 3);
    p.rect(3, 17, 18, 1, '#ffffff', 0);
  });
  I('carbon', p => {
    p.poly([[3, 14], [9, 9], [13, 12], [11, 20], [4, 19]], '#2f2d2b');
    p.poly([[11, 9], [17, 5], [21, 9], [20, 16], [13, 15]], '#3a3734');
    p.poly([[12, 17], [18, 15], [21, 20], [14, 22]], '#2a2826');
    p.noise('#2f2d2b', .2, 0, 9).noise('#3a3734', .2, 0, 4);
    p.line(14, 7, 18, 6, '#8a8682', 0); p.line(5, 12, 8, 10, '#76726e', 0);
  });
  I('epinephrine', p => {
    const amp = (x) => {
      p.rect(x, 9, 5, 12, '#e4f4f6'); p.ellipse(x + 2.5, 21, 2.5, 1.5, '#e4f4f6');
      p.rect(x + 1, 6, 3, 3, '#e4f4f6'); p.rect(x + 2, 5, 1, 1, '#e4f4f6'); p.ellipse(x + 2.5, 3.5, 1.6, 2, '#e4f4f6');
      p.rect(x, 13, 5, 3, '#e0882a'); p.rect(x + 1, 10, 1, 10, '#ffffff', 0);
      p.rect(x + 1, 17, 3, 3, '#f6f2e0', 1);
    };
    amp(6); amp(13);
  });
  I('aramid', p => {
    p.ellipse(6, 13, 3.6, 7, '#b8862a'); p.rect(6, 6, 13, 14, '#e0b040'); p.ellipse(19, 13, 3.6, 7, '#f0c858');
    p.ellipse(19, 13, 1.6, 3, '#8a6420');
    for (let y = 7; y < 20; y += 2) for (let x = 7 + (y % 4 ? 0 : 1); x < 18; x += 2) p.px(x, y, '#e0b040', 2);
    p.poly([[4, 18], [10, 18], [8, 23], [2, 23]], '#e0b040');
  });
  I('battery', p => {
    p.rect(8, 6, 8, 16, '#2c2c30'); p.rect(8, 6, 8, 5, '#d08a3a'); p.rect(10, 4, 4, 2, '#c0c8d0');
    p.rect(8, 21, 8, 1, '#9aa3ad'); p.rect(9, 7, 1, 14, '#ffffff', 0);
    p.rect(11, 14, 3, 1, '#e0e0e0', 1); p.rect(12, 13, 1, 3, '#e0e0e0', 1);
  });
  I('gold', p => {
    p.ellipse(12, 13, 9, 8, '#e8b830'); p.ellipse(12, 13, 6.5, 5.6, '#f4cc48');
    p.round(12, 13, 9, 8, '#e8b830'); p.round(12, 13, 6.5, 5.6, '#f4cc48');
    p.rect(11, 9, 2, 8, '#c89020', 2); p.rect(9, 12, 6, 2, '#c89020', 2);
    p.px(7, 8, '#fff8d0', 0); p.px(8, 7, '#fff8d0', 0); p.px(17, 5, '#ffffff', 0);
  });
  I('silver', p => {
    p.poly([[5, 4], [19, 4], [17, 11], [13, 13], [11, 13], [7, 11]], '#cdd4da');
    p.rect(11, 13, 2, 5, '#b8c0c8'); p.ellipse(12, 19.5, 5.5, 1.8, '#b8c0c8');
    p.ellipse(12, 4, 7, 1.4, '#8a939c'); p.round(12, 8, 7, 5, '#cdd4da');
    [[8, 8], [15, 6], [14, 10], [9, 19]].forEach(([x, y]) => p.rect(x, y, 2, 1, '#3e3c40', 3));
  });
  I('bronze', p => {
    p.ellipse(12, 12, 9, 9, '#a8743a'); p.round(12, 12, 9, 9, '#a8743a');
    p.rect(10, 10, 4, 4, null);
    p.rect(9, 9, 6, 1, '#7a5228', 3); p.rect(9, 14, 6, 1, '#7a5228', 3); p.rect(9, 9, 1, 6, '#7a5228', 3); p.rect(14, 9, 1, 6, '#7a5228', 3);
    [[6, 8, 3], [15, 15, 3], [7, 15, 2], [16, 6, 2], [11, 18, 2]].forEach(([x, y, s]) => p.rect(x, y, s, 2, '#5aa07a'));
  });
  const cartridge = (p, x, tip) => {
    p.rect(x, 10, 4, 11, '#d8a84a'); p.rect(x, 20, 4, 1, '#b08030', 2);
    p.rect(x, 6, 4, 4, tip); p.rect(x + 1, 4, 2, 2, tip); p.rect(x, 9, 4, 1, '#b08030', 2);
    p.rect(x, 11, 1, 8, '#fff0b0', 0);
  };
  I('ammo_normal', p => { cartridge(p, 4, '#c8703c'); cartridge(p, 10, '#c8703c'); cartridge(p, 16, '#c8703c'); });
  I('ammo_incendiary', p => {
    cartridge(p, 4, '#e2402a'); cartridge(p, 10, '#e2402a'); cartridge(p, 16, '#e2402a');
    p.rect(19, 1, 2, 2, '#ffd060', 0); p.px(20, 0, '#fff0a0', 0); p.px(18, 2, '#ff7030', 1);
  });
  I('ammo_freeze', p => {
    cartridge(p, 4, '#4ed4f0'); cartridge(p, 10, '#4ed4f0'); cartridge(p, 16, '#4ed4f0');
    p.rect(20, 0, 1, 5, '#e8fcff', 0); p.rect(18, 2, 5, 1, '#e8fcff', 0);
  });
  I('frag', p => {
    p.ellipse(12, 14, 6.5, 7.5, '#5f7a3a'); p.round(12, 14, 6.5, 7.5, '#5f7a3a');
    for (const y of [10, 14, 18]) p.rect(6, y, 13, 1, '#3e5226', 3);
    for (const x of [9, 12, 15]) p.rect(x, 8, 1, 13, '#3e5226', 3);
    p.rect(10, 4, 5, 3, '#8a9098'); p.rect(15, 4, 2, 8, '#8a9098');
    p.ellipse(7, 5, 2.6, 2.6, '#c8ccd0'); p.ellipse(7, 5, 1.3, 1.3, null);
  });
  I('smoke', p => {
    p.rect(8, 10, 8, 12, '#8a9098'); p.rect(8, 10, 8, 2, '#c8ccd0'); p.rect(8, 15, 8, 2, '#e0e4e8');
    p.ellipse(9, 6, 4, 3, '#eef0f0e0', 0); p.ellipse(15, 4.5, 4.5, 3.5, '#f4f6f6e0', 0); p.ellipse(19, 8, 3, 2.4, '#e8ececc0', 0);
  });
  I('molotov', p => {
    p.rect(8, 11, 8, 11, '#6b9a5c'); p.rect(9, 10, 6, 1, '#6b9a5c'); p.rect(10, 6, 4, 4, '#6b9a5c');
    p.rect(9, 14, 6, 7, '#c8a050'); p.rect(9, 11, 1, 10, '#c8f0c0', 0);
    p.rect(10, 4, 4, 3, '#e2d4b0'); p.line(13, 4, 16, 1, '#e2d4b0');
    p.ellipse(15, 3, 3, 3, '#ff8a2a', 1); p.ellipse(15, 3.4, 1.6, 1.8, '#ffe080', 0);
  });
  I('chlorine', p => {
    p.rect(7, 9, 10, 13, '#b4cc40'); p.rect(8, 8, 8, 1, '#b4cc40'); p.rect(10, 5, 4, 3, '#4a5040');
    p.rect(7, 13, 10, 5, '#2a2a28'); for (let x = 7; x < 17; x += 3) p.line(x, 17, x + 2, 13, '#f0d030');
    p.ellipse(18, 6, 4, 3, '#c8e070c0', 0); p.ellipse(15, 3, 3, 2, '#d0e888a0', 0);
  });
  I('freezeNade', p => {
    p.rect(7, 8, 10, 14, '#eaf4fa'); p.rect(8, 7, 8, 1, '#eaf4fa'); p.rect(7, 12, 10, 4, '#3a8ad0'); p.rect(10, 4, 4, 3, '#8a98a8');
    [[6, 9], [17, 11], [6, 18], [17, 19], [12, 21]].forEach(([x, y]) => p.px(x, y, '#ffffff', 0));
    p.rect(19, 2, 1, 5, '#c8f4ff', 0); p.rect(17, 4, 5, 1, '#c8f4ff', 0);
  });
  I('ammoniaNade', p => {
    p.rect(7, 9, 10, 13, '#eef2f4'); p.rect(8, 8, 8, 1, '#eef2f4'); p.rect(9, 5, 6, 3, '#3a6ad0');
    p.rect(7, 14, 10, 3, '#3a6ad0'); cube(p, 3, 18, 2, '#ffffff'); cube(p, 18, 19, 2, '#ffffff'); cube(p, 19, 15, 2, '#f4f8fa');
  });
  // 护甲维修包：黄色工具包，一排白色陶瓷片 + 金黄色芳纶补片 + 一管环氧胶
  I('flashbang', p => {   // 闪光震撼弹：灰色小铁罐、一圈小孔、白色色带、拉环和保险片
    p.rect(7, 7, 10, 15, '#8a9298'); p.rect(7, 7, 3, 15, '#a8b0b6', 0); p.rect(15, 7, 2, 15, '#5e666c', 2);
    p.rect(7, 12, 10, 2, '#f2f4f0'); for (const y of [16, 19]) for (let x = 8; x < 17; x += 2.5) p.rect(x, y, 1.2, 1.2, '#2a2e32', 3);
    p.rect(9, 4, 6, 3, '#5e666c'); p.rect(15, 5, 2, 9, '#c8ccd0'); p.ellipse(7, 4, 2.6, 2.6, '#e8c840'); p.ellipse(7, 4, 1.4, 1.4, null);
  });
  // 防弹盾牌：深绿色芳纶板、上面一个蓝色观察窗、中间白色反光条
  I('shield', p => {
    p.rect(5, 2, 14, 21, '#1c201c'); p.rect(6, 3, 12, 19, '#3c4a38'); p.rect(6, 3, 12, 1.5, '#5c6a54', 0); p.rect(16, 3, 2, 19, '#2c3628', 2);
    p.rect(8, 5, 8, 4.5, '#5aa8c8'); p.rect(8, 5, 8, 1, '#d8f4ff', 0); p.rect(8.5, 6, 2, 1, '#ffffff', 0);
    p.rect(6, 14, 12, 1.6, '#e8e2c8'); p.rect(3, 1, 4, 3, '#2a2a2a'); p.rect(3.6, 1.5, 2.8, 2, '#fff6c0');
  });
  // 战术匕首：黑色涂层的刀身（不反光），刃口一条细磨痕；黑色护手，刀柄缠着防滑绳
  I('knife', p => {
    p.poly([[10.9, 11.4], [13.1, 13.6], [6.6, 20.1], [4.4, 17.9]], '#3a3a36');                     // 刀柄
    for (let i = 0; i < 4; i++) { const cx = 12 - .707 * (1.4 + i * 1.6), cy = 12.5 + .707 * (1.4 + i * 1.6); p.poly([[cx - 1.1, cy - 1.1], [cx - .75, cy - 1.45], [cx + 1.45, cy + .75], [cx + 1.1, cy + 1.1]], '#1e1e1b'); }   // 防滑绳
    p.poly([[3.2, 18.6], [4.6, 17.2], [6.2, 18.8], [4.8, 20.2]], '#4a4c50');                          // 柄尾
    p.poly([[13.1, 9.1], [20.6, 2.4], [21.6, 3.4], [14.9, 10.9]], '#16181a');                         // 刀身
    p.poly([[14.9, 10.9], [21.6, 3.4], [21.1, 3.7], [14.4, 10.5]], '#565a60');                        // 刃口
    p.poly([[11.2, 8.2], [12, 7.4], [16.6, 12], [15.8, 12.8]], '#2a2c2e');                             // 护手
  });
  // 战术频闪灯：小方灯、铝箔反光碗、发光的 LED
  I('strobe', p => {
    p.rect(5, 7, 13, 11, '#2a2c2e'); p.rect(5, 7, 13, 1.5, '#4a4e52', 0); p.rect(16, 7, 2, 11, '#1a1c1e', 2);
    p.ellipse(11, 12.5, 4.6, 4.6, '#c8ccd0'); p.ellipse(11, 12.5, 3.2, 3.2, '#e8ecf0'); p.ellipse(11, 12.5, 1.6, 1.6, '#fff6b0');
    for (const [x, y] of [[3, 4], [19, 4], [3, 20], [19, 20], [11, 3]]) p.px(x, y, '#fff2a0', 0);
    p.rect(18, 10, 3, 5, '#c8a040'); p.rect(18, 10, 3, 1, '#e8c860', 0);
  });
  // 聚碳酸酯板：一块透明的淡蓝色硬板，四角有螺丝孔
  I('polycarb', p => {
    p.poly([[4, 6], [20, 4], [21, 19], [5, 21]], '#9ad0e0'); p.poly([[5, 7], [19, 5.2], [20, 18], [6, 20]], '#c8ecf6');
    p.poly([[6, 8], [11, 7.4], [8, 17]], '#eefaff'); p.rect(15, 14, 4, 1, '#ffffff', 0);
    for (const [x, y] of [[6.5, 8.5], [18, 6.6], [18.6, 17.2], [7.2, 19]]) p.px(x, y, '#4a7a8a');
  });
  // 观察窗修复包：透明袋里一块蓝色窗片、黑色密封条、一把小螺丝刀
  I('glasskit', p => {
    p.rect(3, 6, 18, 15, '#d8e4e8'); p.rect(3, 6, 18, 1.5, '#f4fafc', 0); p.rect(3, 4.5, 18, 2, '#7a8a90');
    p.rect(5, 9, 9, 7, '#5aa8c8'); p.rect(5, 9, 9, 1.2, '#d8f4ff', 0); p.rect(6, 10.5, 2, 1, '#ffffff', 0);
    p.rect(4.5, 17, 10, 2, '#1c1c1e'); p.rect(4.5, 17, 10, .6, '#4a4a4e', 0);
    p.rect(16, 8, 2, 7, '#d04444'); p.rect(16, 8, 2, 1, '#f07070', 0); p.rect(16.6, 15, .8, 4.5, '#c8ccd0');
  });
  I('armorkit', p => {
    p.rect(2, 8, 20, 13, '#d8a830'); p.rect(2, 8, 20, 2, '#f0c850', 0); p.rect(2, 19, 20, 2, '#9a7420', 2);
    p.rect(9, 5, 6, 3, '#5a4a30'); p.rect(10, 6, 4, 2, null);
    for (const [x, y] of [[4, 11], [7, 11], [4, 14.5], [7, 14.5]]) { p.rect(x, y, 2.6, 3, '#eef0ee'); p.rect(x, y, 2.6, .8, '#ffffff', 0); }
    p.rect(10.5, 11, 5, 6.5, '#c89a3a'); for (let k = 0; k < 3; k++) { p.rect(10.5, 11.5 + k * 2, 5, .6, '#e8c060', 0); p.rect(11 + k * 2, 11, .6, 6.5, '#a87a28', 2); }
    p.rect(17, 11, 3.5, 7, '#e8ecef'); p.rect(17, 11, 3.5, 1.8, '#3a6ad0'); p.rect(17.8, 9.6, 1.8, 1.4, '#5a5e64');
  });
  // 氧化铝陶瓷片：一摞白色六角瓷片
  I('ceramic', p => {
    const hex = (cx, cy, r, c) => { const pts = []; for (let k = 0; k < 6; k++) { const a = k / 6 * Math.PI * 2 + Math.PI / 6; pts.push([cx + Math.cos(a) * r, cy + Math.sin(a) * r * .8]); } p.poly(pts, c); };
    hex(8, 15, 6, '#c8ccc8'); hex(8, 14, 6, '#eef0ec'); hex(16, 12, 5.5, '#c8ccc8'); hex(16, 11, 5.5, '#f6f8f4'); hex(12, 18, 5, '#d8dcd8');
    p.line(6, 13, 10, 15, '#b0b4b0', 2); p.px(15, 9, '#ffffff', 0); p.px(7, 12, '#ffffff', 0);
  });
  // 电解质水：透明塑料瓶、橙色瓶盖、蓝色标签上一滴水
  I('electrolyte', p => {
    bottle(p, 7, 7, 10, 15, '#e6f4f8', { neck: 4, neckH: 2, cap: '#f08a2a', capW: 6, liquid: '#b8eae0', level: 3, label: '#2f8fd8', labelY: 9, labelH: 7 });
    p.ellipse(12, 13.4, 1.8, 1.9, '#ffffff', 0); p.poly([[10.9, 12.6], [13.1, 12.6], [12, 10.2]], '#ffffff', 0);
    p.rect(8, 17.5, 8, .8, '#8fd0c4', 2); p.px(9, 19, '#ffffff', 0); p.px(14, 18, '#ffffff', 0);
  });
  I('medkit', p => {
    p.rect(3, 8, 18, 13, '#f0f0ea'); p.rect(5, 6, 14, 2, '#c8c8c0'); p.rect(9, 4, 6, 2, '#8a8a84');
    p.rect(10, 10, 4, 9, '#2fa060'); p.rect(7, 13, 10, 3, '#2fa060');
  });
  I('energy', p => {
    p.rect(7, 4, 10, 18, '#c8d0d8'); p.ellipse(12, 4, 5, 1.6, '#e4e9ee'); p.rect(7, 8, 10, 10, '#2a56d0');
    p.poly([[13, 8], [9, 14], [12, 14], [10, 19], [15, 12], [12, 12]], '#ffd23a');
    p.rect(8, 5, 1, 16, '#ffffff', 0);
  });
  I('adrenaline', p => {
    p.poly([[4, 18], [16, 6], [20, 10], [8, 22]], '#f0c030');
    p.poly([[16, 6], [19, 3], [23, 7], [20, 10]], '#3a6ad0');
    p.poly([[4, 18], [8, 22], [5, 23], [2, 20]], '#e07a20');
    p.poly([[8, 15], [12, 11], [14, 13], [10, 17]], '#fff6d0', 0);
  });
  I('thermite', p => {
    p.rect(5, 10, 14, 12, '#8a9098'); p.ellipse(12, 10, 7, 2.4, '#b8bec4');
    p.ellipse(12, 10, 6, 1.6, '#9a6a52'); [[9, 10], [13, 9], [15, 10], [11, 11]].forEach(([x, y]) => p.px(x, y, '#c8ccd0', 0));
    p.rect(5, 15, 14, 2, '#d04030'); let x = 13, y = 9;
    for (let i = 0; i < 4; i++) { p.line(x, y, x + 2, y - 2, '#e0e6ea', 0); x += 2; y -= 2; }
    p.rect(20, 0, 2, 2, '#ffffff', 0); p.px(22, 2, '#ffe070', 0);
  });
  I('c4', p => {
    p.rect(3, 10, 17, 11, '#c8b078'); p.rect(3, 13, 17, 1, '#8a7a50', 2); p.rect(3, 17, 17, 1, '#8a7a50', 2);
    p.rect(8, 10, 1, 11, '#8a7a50', 2); p.rect(15, 10, 1, 11, '#8a7a50', 2);
    p.rect(16, 5, 6, 5, '#3a3f44'); p.rect(20, 6, 1, 1, '#ff3030', 0);
    p.line(16, 8, 11, 12, '#d04040'); p.line(18, 9, 12, 14, '#3a6ad0');
  });
  I('oxygen', p => {
    p.rect(8, 6, 8, 16, '#f0c020'); p.ellipse(12, 6, 4, 2, '#f0c020'); p.ellipse(12, 22, 4, 1.4, '#c8a010');
    p.rect(10, 2, 4, 3, '#2a2a2e'); p.rect(7, 2, 10, 1, '#2a2a2e'); p.ellipse(16, 3, 2, 2, '#e0e4e8'); p.px(16, 3, '#2a2a2e', 3);
    p.rect(8, 11, 8, 2, '#2a2a2e'); p.rect(9, 7, 1, 14, '#fff2a8', 0);
  });
  I('gasmask', p => {
    p.ellipse(12, 11, 8, 8, '#3a3f44'); p.round(12, 11, 8, 8, '#3a3f44');
    p.ellipse(8.5, 9, 2.8, 2.6, '#9ad0e0'); p.ellipse(15.5, 9, 2.8, 2.6, '#9ad0e0'); p.px(7, 8, '#ffffff', 0); p.px(14, 8, '#ffffff', 0);
    p.ellipse(12, 18, 4.4, 4.4, '#6a7078'); p.ellipse(12, 18, 2.4, 2.4, '#4a5058');
    for (const [x, y] of [[11, 17], [13, 19], [11, 19], [13, 17]]) p.px(x, y, '#2a2e32', 3);
  });
  I('plate', p => {
    p.poly([[4, 4], [20, 4], [21, 16], [12, 22], [3, 16]], '#4c5a3a');
    p.poly([[6, 6], [18, 6], [19, 15], [12, 20], [5, 15]], '#d8a83a');
    for (let y = 8; y < 18; y += 3) p.rect(6, y, 13, 1, '#b8882a', 2);
    for (let x = 8; x < 18; x += 3) p.rect(x, 6, 1, 12, '#b8882a', 2);
  });
  I('card_lab', p => {
    p.rect(2, 6, 20, 13, '#d04444'); p.rect(4, 9, 5, 4, '#e8c050'); p.rect(5, 10, 3, 2, '#b08a30', 2);
    p.rect(11, 9, 8, 1, '#ffffff', 0); p.rect(11, 12, 6, 1, '#f4c0c0', 0); p.rect(2, 15, 20, 2, '#2a2a2a', 3);
  });
  I('card_pump', p => {
    p.rect(2, 6, 20, 13, '#3a6ad0'); p.rect(4, 9, 5, 4, '#e8c050'); p.rect(5, 10, 3, 2, '#b08a30', 2);
    p.rect(11, 9, 8, 1, '#ffffff', 0); p.rect(11, 12, 6, 1, '#c0d4f4', 0); p.rect(2, 15, 20, 2, '#2a2a2a', 3);
  });

  I('blueprint', p => {
    p.rect(2, 5, 20, 15, '#2c2f36'); p.rect(2, 5, 20, 1, '#4a4e58', 0);
    p.rect(4, 8, 6, 5, '#e8c050'); p.rect(5, 9, 4, 3, '#b08a30', 2); p.rect(7, 8, 1, 5, '#b08a30', 2);
    p.rect(12, 8, 8, 1, '#8a9098', 1); p.rect(12, 10, 6, 1, '#8a9098', 1);
    p.ellipse(15.5, 15.5, 4.4, 3.4, '#c83a3a'); p.ellipse(15.5, 15.5, 3, 2, '#2c2f36'); p.rect(13, 15, 5, 1, '#c83a3a', 1);
    p.rect(4, 15, 6, 1, '#6a6e78', 2); p.rect(4, 17, 4, 1, '#6a6e78', 2);
  });
  I('lockpick', p => {
    p.ellipse(12, 15, 8, 7, '#d8b040'); p.round(12, 15, 8, 7, '#d8b040');
    p.ellipse(12, 7, 5.5, 5.5, '#a8aeb4'); p.ellipse(12, 7, 3.2, 3.6, null); p.rect(8, 7, 2, 4, '#a8aeb4'); p.rect(14, 7, 2, 4, '#a8aeb4');
    p.rect(11, 13, 2, 4, '#3a2a10', 3);
    p.line(2, 22, 11, 15, '#cfd6dd', 0); p.line(3, 23, 10, 17, '#7a828a', 2);
  });
  // 语音指令图标：跟我来（绿色箭头和脚印）、打我瞄的人（红色准星）、掩护我（一串曳光弹）
  I('v_follow', p => {
    p.poly([[3, 9], [13, 9], [13, 5], [21, 12], [13, 19], [13, 15], [3, 15]], '#6ac890'); p.rect(3, 9, 10, 1.5, '#a8f0c4', 0);
    p.ellipse(5, 20.5, 1.6, 1.1, '#c8b890'); p.ellipse(9, 21.5, 1.6, 1.1, '#c8b890');
  });
  I('v_attack', p => {
    p.ellipse(12, 12, 8, 8, '#e84a3a'); p.ellipse(12, 12, 6.4, 6.4, null);
    p.rect(11.2, 1.5, 1.6, 6, '#e84a3a'); p.rect(11.2, 16.5, 1.6, 6, '#e84a3a'); p.rect(1.5, 11.2, 6, 1.6, '#e84a3a'); p.rect(16.5, 11.2, 6, 1.6, '#e84a3a'); p.rect(11, 11, 2, 2, '#ffd0c8', 0);
  });
  I('v_cover', p => {
    p.rect(3, 6, 7, 13, '#3c4a38'); p.rect(4, 8, 5, 3, '#5aa8c8');
    for (const [y, x0] of [[8, 12], [12, 11], [16, 13]]) { p.rect(x0, y, 8, 1.2, '#ffd060', 0); p.rect(x0 + 8, y - .2, 2, 1.6, '#fff4c0', 0); }
  });
  I('breath', p => {
    for (const [x, y, r] of [[8, 16, 4], [15, 10, 3], [11, 5, 2], [18, 18, 2.4]]) { p.ellipse(x, y, r, r, '#bfe8f4'); p.ellipse(x, y, r - 1.2, r - 1.2, null); p.px(x - r * .5, y - r * .5, '#ffffff', 0); }
  });
  const iconCache = new Map(), urlCache = new Map();
  // s = 每个图标单位画几个屏幕像素：按显示尺寸直接画，图标永远 1:1 对齐屏幕像素，任何大小都锐利
  function icon(id, s = ART) {
    const key = id + '@' + s;
    if (iconCache.has(key)) return iconCache.get(key);
    const p = new Painter(24, 24, s);
    (ICON[id] || (q => { q.rect(6, 6, 12, 12, '#8a8f88'); q.rect(10, 9, 4, 6, '#f0f0e8'); }))(p);
    p.shade(); p.outline('auto', false, Math.max(1, Math.round(s / 2)));
    const cv = p.canvas();
    iconCache.set(key, cv);
    return cv;
  }
  function iconURL(id, s = ART) {
    const key = id + '@' + s;
    if (!urlCache.has(key)) urlCache.set(key, icon(id, s).toDataURL());
    return urlCache.get(key);
  }
  // 生成 <img>：size 是想要的 CSS 尺寸，ui 是外层 CSS 放大倍数
  function iconImg(id, size, cls = '', ui = 1) {
    const d = Math.min(3, window.devicePixelRatio || 1), s = Math.max(1, Math.round(size * ui * d / 24)), css = +(24 * s / (d * ui)).toFixed(3);
    return '<img class="px-icon ' + cls + '" src="' + iconURL(id, s) + '" width="' + css + '" height="' + css + '" alt="">';
  }
  const iconSize = s => s;

  /* ---------- 角色 ---------- */
  const LOOKS = {
    player: { skin: '#e2b48a', hat: 'helmet', hatC: '#6d7d4c', lens: '#ffd364', jacket: '#c9a262', vest: '#5d6c3d', pants: '#4b5140', boots: '#3b3129', pack: '#8b6a40', belt: '#3b3129' },
    ally: { skin: '#d9a47c', hat: 'beanie', hatC: '#3c8c6c', jacket: '#4b9c82', vest: '#3a5e52', pants: '#3b4b49', boots: '#2b2b29', pack: '#6c5b3b', belt: '#2b2b29' },
    rifle: { skin: '#d2a382', hat: 'helmet', hatC: '#4b525a', lens: '#2a3036', jacket: '#5b6572', vest: '#2f343a', pants: '#3f454e', boots: '#23262b', belt: '#23262b', band: '#c23232' },
    disruptor: { skin: '#d2a382', hat: 'gasmask', hatC: '#6b6b52', jacket: '#b47232', vest: '#5b4a2e', pants: '#4a4232', boots: '#2b2620', belt: '#2b2620', satchel: '#eceae2' },
    leader: { skin: '#cf9e7c', hat: 'beret', hatC: '#7c2a3c', jacket: '#4c5c4a', vest: '#2f343a', pants: '#3e463c', boots: '#23262b', belt: '#23262b', band: '#c23232', card: true },
    dummy: { dummy: true },
  };
  function drawPerson(p, o, frame, opts = {}) {
    const cx = 10, s = [0, 2, 0, -2][frame], lift = frame % 2;
    if (o.dummy) {
      p.rect(9, 18, 2, 8, '#6b4a2e');
      p.ellipse(10, 13, 5, 6, '#c9a95a'); p.round(10, 13, 5, 6, '#c9a95a');
      p.ellipse(10, 5, 3.4, 3.4, '#c9a95a');
      p.ellipse(10, 13, 3, 3, '#f2efe6', 1); p.ellipse(10, 13, 1.8, 1.8, '#d83a30', 1); p.px(10, 13, '#f2efe6', 0);
      p.rect(4, 10, 12, 2, '#a68848'); return;
    }
    const pantsBack = adjust(o.pants, -0.06, -6);
    const backUp = s > 0 ? lift : 0, frontUp = s < 0 ? lift : 0;
    p.rect(cx - 3 - s, 18, 3, 6 - backUp, pantsBack); p.rect(cx - 3 - s, 23 - backUp, 4, 2, o.boots);
    p.rect(cx + 0 + s, 18, 3, 6 - frontUp, o.pants); p.rect(cx + 0 + s, 23 - frontUp, 4, 2, o.boots);
    if (o.pack) { p.rect(cx - 7, 10, 4, 8, o.pack); p.rect(cx - 6, 9, 3, 1, o.pack); p.rect(cx - 7, 13, 4, 1, adjust(o.pack, -.12, -8), 2); }
    if (o.satchel) { p.rect(cx - 7, 12, 4, 6, o.satchel); p.rect(cx - 6, 13, 1, 3, '#3a6ad0', 1); p.rect(cx - 4, 13, 1, 3, '#3a6ad0', 1); }
    p.rect(cx - 4, 9, 8, 10, o.jacket);
    p.rect(cx - 5, 10, 1, 6, o.jacket);
    if (o.vest) { p.rect(cx - 3, 10, 6, 6, o.vest); p.rect(cx - 2, 12, 2, 2, adjust(o.vest, .08, 6), 0); }
    if (o.band) p.rect(cx - 4, 11, 1, 3, o.band, 1);
    if (o.card && opts.cardColor) { p.rect(cx + 1, 13, 2, 3, opts.cardColor, 0); }
    p.rect(cx - 4, 17, 8, 1, o.belt);
    p.ellipse(cx + .5, 5.6, 3.7, 3.7, o.skin);
    p.px(cx + 3, 5, '#2a2420', 1);
    if (o.hat === 'helmet') {
      p.ellipse(cx + .5, 4.2, 4.6, 3.4, o.hatC); p.rect(cx - 4, 4, 9, 2, o.hatC); p.rect(cx - 4, 6, 3, 1, o.hatC);
      p.rect(cx + 2, 5, 3, 2, o.lens, 0);
    } else if (o.hat === 'beanie') {
      p.ellipse(cx + .5, 3.6, 4.2, 3.2, o.hatC); p.rect(cx - 3, 4, 8, 2, adjust(o.hatC, -.06, -6)); p.px(cx, 0, o.hatC, 0);
      p.rect(cx - 3, 6, 2, 3, '#4a3428');
    } else if (o.hat === 'beret') {
      p.ellipse(cx, 3.2, 4.8, 2.4, o.hatC); p.rect(cx - 4, 4, 8, 1, adjust(o.hatC, -.08, -8)); p.px(cx + 3, 3, '#d8b040', 0);
      p.rect(cx - 3, 5, 2, 3, '#3a2a20');
    } else if (o.hat === 'gasmask') {
      p.ellipse(cx + .5, 4.6, 4.4, 4.2, o.hatC);
      p.rect(cx + 1, 4, 3, 2, '#9ad0e0', 0); p.ellipse(cx + 3.6, 7.6, 1.8, 1.8, '#4a5058');
    }
    if (p.s >= 2) personDetail(p, o, cx, s, lift);
  }
  // 高清细节：眼睛、嘴、拉链、口袋、皮带扣、背带、鞋带、护目镜反光……
  function personDetail(p, o, cx, s, lift) {
    const S = p.s, f = (x, y, c, t = 1) => p.fpx(Math.round(x * S), Math.round(y * S), c, t);
    const dark = '#1e1a18', skinD = adjust(o.skin, -.12, -8);
    if (o.hat === 'helmet') {
      for (let x = cx - 4; x < cx + 2; x += .5) f(x, 5, adjust(o.hatC, -.14, -10), 2);
      f(cx + 2.5, 5, '#ffffff', 0); f(cx + 3, 5, '#fff8d0', 0);
      f(cx + 3, 8, skinD, 2); f(cx + 3.5, 8, skinD, 2);
    } else if (o.hat === 'gasmask') {
      f(cx + 1.5, 4, '#ffffff', 0); f(cx + 2, 4, '#e8fbff', 0);
      f(cx + 3.5, 7.5, '#2a2e32', 3); f(cx + 4, 8, '#2a2e32', 3);
    } else {
      const ey = o.hat === 'beret' ? 6 : 5.5;
      f(cx + 2.5, ey, '#f4f0ea', 0); f(cx + 3, ey, dark, 3); f(cx + 2.5, ey - .5, '#3a2a20', 2); f(cx + 3, ey - .5, '#3a2a20', 2);
      f(cx + 3, ey + 2, skinD, 2); f(cx + 2.5, ey + 2, skinD, 2);
      f(cx + 4, ey + 1, skinD, 2);
    }
    // 拉链 / 战术背心口袋 / 皮带扣
    const zip = adjust(o.vest || o.jacket, -.12, -8);
    for (let y = 9.5; y < 17; y += .5) f(cx + .5, y, zip, 2);
    if (o.vest) { for (const px0 of [cx - 2.5, cx + 1.5]) { p.rect(px0, 13.5, 1.5, 1.5, adjust(o.vest, .06, 4)); f(px0, 13.5, adjust(o.vest, .16, 8), 0); } }
    f(cx, 17, '#d8b050', 0); f(cx + .5, 17, '#a88030', 1);
    // 背带
    if (o.pack) for (let k = 0; k < 6; k++) f(cx - 3.5 + k * .5, 9 + k * .5, adjust(o.pack, -.16, -10), 2);
    // 后手
    f(cx - 5, 16, o.skin, 1); f(cx - 4.5, 16, skinD, 2);
    // 鞋带
    f(cx + s + 1, 23 - (s < 0 ? lift : 0), '#c8c0b0', 0); f(cx + s + 2, 23 - (s < 0 ? lift : 0), '#c8c0b0', 0);
  }
  function personSprite(kind, frame, mode, opts = {}) {
    const p = new Painter(20, 28);
    drawPerson(p, LOOKS[kind] || LOOKS.rifle, frame, opts);
    p.shade(); p.outline('auto', false, p.s > 1 ? 2 : 1);
    if (mode === 'flash') { for (let i = 0; i < p.mat.length; i++) if (p.mat[i] >= 0 || p.extra.has(i)) { p.mat[i] = p.M('#ffffff'); p.tone[i] = 1; p.fixed[i] = 1; } }
    let cv = p.canvas();
    if (mode === 'frozen' || mode === 'char') {
      const c = cv.getContext('2d');
      c.globalCompositeOperation = 'source-atop';
      c.fillStyle = mode === 'frozen' ? 'rgba(150,225,255,.62)' : 'rgba(26,20,18,.82)';
      c.fillRect(0, 0, cv.width, cv.height);
    }
    return cv;
  }
  const spriteCache = new Map();
  function person(kind, frame = 0, mode = 'normal', cardColor) {
    const key = kind + frame + mode + (cardColor || '');
    if (!spriteCache.has(key)) spriteCache.set(key, personSprite(kind, frame, mode, { cardColor }));
    return spriteCache.get(key);
  }

  /* ---------- 树木与植物 ---------- */
  function rng(seed) { let s = seed >>> 0; return () => ((s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296); }
  const PINE_PALS = [['#2f5a3c', '#3d6a42'], ['#2b5446', '#386150'], ['#3f6234', '#4d7038'], ['#294a36', '#335a3e']];
  const LEAF_PALS = [['#4f7c3a', '#5e8a40'], ['#5c8640', '#6e9646'], ['#7a8c3a', '#8f9a40'], ['#486e3e', '#54803f'], ['#9a7a34', '#b08a3a']];
  function pineSprite(seed, size, palIndex) {
    const r = rng(seed), W = [28, 34, 40][size], H = [48, 58, 68][size];
    const p = new Painter(W, H), S = p.s, cx = W / 2, pal = PINE_PALS[palIndex % PINE_PALS.length];
    p.rect(cx - 2, H - 12, 4, 11, '#5e402a'); p.rect(cx - 2, H - 12, 1, 11, '#5e402a', 0);
    if (S > 1) for (let y = H - 11; y < H - 1; y += 1.5) p.fpx((cx - .5 + (r() - .5)) * S, y * S, '#5e402a', 2);
    const layers = 3 + size, top0 = 2, span = H - 15;
    for (let L = 0; L < layers; L++) {
      const top = top0 + L * span / layers * .82, bottom = top + span / layers * 1.75;
      const half = (W / 2 - 2) * (.42 + .58 * (L + 1) / layers);
      // 逐个高清行绘制：边缘是一根根针叶的锯齿
      for (let Y = Math.floor(top * S); Y < bottom * S; Y++) {
        const y = (Y + .5) / S, t = (y - top) / (bottom - top);
        const w = Math.max(1, half * Math.pow(t, .85) + (r() - .5) * 2.2);
        for (let X = Math.round((cx - w) * S); X < Math.round((cx + w) * S); X++) {
          const rel = ((X + .5) / S - cx) / Math.max(1, w);
          const edge = bottom - y < 2.2;
          const tone = edge && rel > -.3 ? 3 : rel < -.42 ? 0 : rel > .38 ? 2 : (r() < .08 ? 0 : r() < .05 ? 2 : 1);
          p.fpx(X, Y, pal[L % 2], tone);
        }
      }
      // 下垂的针叶束
      if (S > 1) for (let k = 0; k < 4 + L * 2; k++) {
        const x0 = cx + (r() - .5) * half * 1.4, y0 = top + (bottom - top) * (.35 + r() * .5);
        for (let j = 0; j < 3; j++) { const X = Math.round((x0 + j * .5 * Math.sign(x0 - cx)) * S), Yh = Math.round((y0 + j * .5) * S); if (p.getH(X, Yh) >= 0) p.fpx(X, Yh, pal[(L + 1) % 2], x0 < cx ? 0 : 2); }
      }
    }
    for (let i = 0; i < 14 * S; i++) { const x = cx - 8 + r() * 10, y = 6 + r() * (H - 22); if (p.get(x, y) >= 0) p.fpx(x * S, y * S, '#8fb060', 1); }
    p.outline();
    return p.canvas();
  }
  function leafSprite(seed, size, palIndex) {
    const r = rng(seed), W = [34, 40, 46][size], H = [40, 48, 54][size];
    const p = new Painter(W, H), cx = W / 2, cy = H * .38, R = W * .41, pal = LEAF_PALS[palIndex % LEAF_PALS.length];
    p.rect(cx - 2, cy + R * .4, 4, H - (cy + R * .4) - 1, '#5e432c'); p.rect(cx - 2, cy + R * .4, 1, H - (cy + R * .4) - 1, '#7e5a3a', 0);
    p.line(cx, cy + R * .6, cx + 5, cy + R * .2, '#5e432c', null, 2);
    const blobs = [];
    for (let i = 0; i < 8; i++) {
      const a = i / 8 * Math.PI * 2 + r() * .4, d = R * (.35 + r() * .22);
      blobs.push([cx + Math.cos(a) * d, cy + Math.sin(a) * d * .85, R * (.42 + r() * .16)]);
    }
    blobs.push([cx, cy, R * .62]);
    blobs.sort((a, b) => a[1] - b[1]);
    blobs.forEach(([x, y, rr], i) => p.ellipse(x, y, rr, rr * .9, pal[i % 2]));
    const S = p.s;
    for (let Y = 0; Y < p.h; Y++) for (let X = 0; X < p.w; X++) {
      const i = Y * p.w + X; if (p.mat[i] < 0 || p.fixed[i]) continue;
      const d = -(((X + .5) / S - cx) / R * .6 + ((Y + .5) / S - cy) / R * .8) + (r() - .5) * .25;
      p.tone[i] = d > .45 ? 0 : d < -.62 ? 3 : d < -.18 ? 2 : 1; p.fixed[i] = 1;
    }
    // 每团叶子左上的高光叶片（高清下是一小撮）
    for (const [x, y, rr] of blobs) for (let k = 0; k < 6 * S; k++) {
      const a = Math.PI * 1.1 + r() * .9, px = x + Math.cos(a) * rr * .72, py = y + Math.sin(a) * rr * .65;
      if (p.get(px, py) >= 0) { if (S > 1) { p.fpx(px * S, py * S, pal[0], 0); p.fpx(px * S + 1, py * S, pal[0], 0); } else p.px(px, py, pal[0], 0); }
    }
    // 叶团下沿的阴影弧
    if (S > 1) for (const [x, y, rr] of blobs) for (let a = .25; a < 2.9; a += .12) {
      const X = Math.round((x + Math.cos(a) * rr * .86) * S), Yh = Math.round((y + Math.sin(a) * rr * .8) * S);
      if (p.getH(X, Yh) >= 0 && p.getH(X, Yh + 2) >= 0) p.fpx(X, Yh, pal[1], 3);
    }
    p.outline();
    return p.canvas();
  }
  function burntSprite(kind, seed) {
    const r = rng(seed), W = 30, H = kind === 'pine' ? 54 : 44, p = new Painter(W, H), cx = W / 2;
    p.rect(cx - 2, kind === 'pine' ? 8 : 16, 4, H - (kind === 'pine' ? 9 : 17), '#2a2420');
    if (kind === 'pine') for (let y = 12; y < H - 14; y += 5) { const L = 3 + r() * 6; p.line(cx, y, cx - L, y + 3, '#2a2420'); p.line(cx, y + 2, cx + L, y + 5, '#2a2420'); }
    else { p.line(cx, 20, cx - 9, 8, '#2a2420', null, 2); p.line(cx, 24, cx + 10, 10, '#2a2420', null, 2); p.line(cx - 6, 12, cx - 10, 4, '#2a2420'); p.line(cx + 6, 15, cx + 12, 8, '#2a2420'); }
    for (let i = 0; i < 6; i++) { const y = 18 + r() * (H - 22); p.px(cx - 1 + r() * 2, y, '#e06a2a', 0); }
    p.shade(); p.outline('#120e0c');
    return p.canvas();
  }
  function bushSprite(seed, berries) {
    const r = rng(seed), p = new Painter(22, 15), pal = ['#4b7a3a', '#5a8a42'];
    for (let i = 0; i < 5; i++) p.ellipse(5 + i * 3 + r() * 2, 8 + r() * 2, 4 + r() * 2, 3.5 + r(), pal[i % 2]);
    p.round(11, 7, 9, 6);
    if (berries) for (let i = 0; i < 5; i++) { const x = 5 + r() * 12, y = 5 + r() * 6; if (p.get(x, y) >= 0) p.px(x, y, '#d84a4a', 0); }
    p.outline();
    return p.canvas();
  }
  function rockSprite(seed, w = 18, h = 12, moss = true) {
    const r = rng(seed), p = new Painter(w + 2, h + 2);
    p.ellipse(w / 2 + 1, h / 2 + 2, w / 2, h / 2, '#7d8079');
    p.ellipse(w / 2 - 2 + r() * 3, h / 2, w / 3, h / 3, '#8f928a');
    p.round(w / 2, h / 2, w / 2, h / 2);
    if (moss) for (let i = 0; i < w; i++) { const x = 2 + r() * (w - 4), y = 2 + r() * 3; if (p.get(x, y) >= 0) p.px(x, y, '#6a8a44', 1); }
    p.outline();
    return p.canvas();
  }

  /* ---------- 容器 ---------- */
  function containerSprite(kind, open) {
    let p;
    const box = (w, h, body, lid, trim) => {
      p = new Painter(w + 2, h + 2);
      p.rect(1, 4, w, h - 3, body);
      if (open) { p.rect(1, 1, w, 3, lid); p.rect(2, 4, w - 2, 3, '#1e1a16', 3); }
      else { p.rect(1, 1, w, 4, lid); p.rect(1, 1, w, 1, lid, 0); }
      if (trim) { p.rect(1, 4, w, 1, trim, 2); }
    };
    switch (kind) {
      case 'crate': case 'training':
        box(16, 13, '#9a7448', '#b08850', '#6e5232');
        for (const x of [1, 8, 16]) p.rect(x, 5, 1, 9, '#6e5232', 2);
        if (kind === 'training') p.rect(1, 9, 16, 2, '#e8c040');
        break;
      case 'ammo': box(16, 10, '#5a6a3a', '#6e7e46', '#3e4a28'); p.rect(4, 7, 9, 1, '#e8c840'); p.rect(4, 9, 6, 1, '#e8c840'); break;
      case 'footlocker': box(16, 10, '#4a5a3a', '#5a6c44', '#2e3a24'); p.rect(8, 6, 2, 2, '#c8b060'); break;
      case 'deathbox': box(14, 10, '#3e4a34', '#4c5a3e', '#2a3224'); p.rect(3, 7, 10, 2, '#e8c040'); p.rect(7, 4, 2, 2, '#c8ccd0'); break;
      case 'charcoal':
        p = new Painter(14, 9); p.ellipse(7, 6, 6, 3, '#2e2c2a'); p.ellipse(5, 4.5, 3, 2.2, '#3a3734'); p.ellipse(9.5, 4.5, 2.6, 2, '#2a2826');
        p.px(4, 3, '#7a7672', 0); p.px(9, 3, '#7a7672', 0); break;
      case 'cabinet':
        p = new Painter(20, 18); p.rect(1, 1, 18, 16, '#a88a62'); p.rect(1, 1, 18, 2, '#c8aa7a', 0);
        if (open) { p.rect(2, 4, 8, 12, '#2a221a', 3); p.rect(10, 4, 8, 12, '#8a6e4a'); }
        else { p.rect(9, 4, 1, 12, '#6e5638', 2); p.rect(7, 9, 1, 2, '#e0d0a0', 0); p.rect(11, 9, 1, 2, '#e0d0a0', 0); }
        break;
      case 'fridge':
        p = new Painter(16, 22); p.rect(1, 1, 14, 20, '#e8ece8'); p.rect(1, 8, 14, 1, '#b8bcb8', 2);
        if (open) p.rect(2, 9, 12, 11, '#c8e0e8', 2); else { p.rect(12, 3, 1, 4, '#8a8e8a', 2); p.rect(12, 11, 1, 6, '#8a8e8a', 2); }
        break;
      case 'reagent':
        p = new Painter(20, 22); p.rect(1, 1, 18, 20, '#e8eef2'); p.rect(2, 3, 16, 7, '#9ac8dc'); p.rect(2, 12, 16, 7, '#9ac8dc');
        [[3, 5, '#d04030'], [6, 4, '#3a8ad0'], [9, 5, '#e8c040'], [13, 4, '#5ab070'], [4, 14, '#8a4a1a'], [8, 14, '#e8eef2'], [12, 13, '#3a8ad0']].forEach(([x, y, c]) => p.rect(x, y, 2, open ? 2 : 4, c));
        if (open) p.rect(2, 3, 16, 2, '#2a2a2a', 3);
        break;
      case 'medfridge':
        p = new Painter(16, 22); p.rect(1, 1, 14, 20, '#f0f2f0'); p.rect(6, 5, 4, 10, '#2fa060'); p.rect(3, 8, 10, 4, '#2fa060');
        if (open) p.rect(2, 2, 12, 18, '#c8e0e8', 2);
        break;
      case 'metals': case 'parts':
        p = new Painter(20, 18); p.rect(1, 1, 18, 16, '#7a828a'); p.rect(1, 6, 18, 1, '#4a5258', 3); p.rect(1, 11, 18, 1, '#4a5258', 3);
        [[3, 3, '#c8703c'], [8, 3, '#c8d0d8'], [13, 3, '#9fb0c0'], [3, 8, '#2c2c30'], [9, 8, '#c8703c'], [14, 8, '#d9dfe6'], [5, 13, '#5f646b'], [11, 13, '#9fb0c0']].forEach(([x, y, c]) => p.rect(x, y, 3, open ? 1 : 3, c));
        break;
      case 'pipes': box(18, 11, '#6a5a4a', '#7a6a58', '#4a3e32'); p.rect(3, 2, 12, 2, '#8c4a2a'); break;
      case 'dewar':
        p = new Painter(12, 18); p.rect(2, 5, 8, 12, '#c4ccd4'); p.ellipse(6, 5, 4, 1.6, '#e4e9ee'); p.rect(4, 2, 4, 3, '#8f98a2');
        p.rect(2, 10, 8, 2, '#3c70b2'); if (!open) { p.ellipse(4, 0.8, 2, 1, '#eef6fb', 0); }
        break;
      case 'safe': case 'campLocked': case 'labLocked': case 'pumpLocked': case 'locked':
        p = new Painter(20, 17); p.rect(1, 3, 18, 13, '#4a5258'); p.rect(1, 1, 18, 3, '#5e686e'); p.rect(1, 1, 18, 1, '#7a858a', 0);
        p.rect(1, 3, 18, 1, '#2e3438', 3); for (const x of [1, 18]) p.rect(x, 1, 1, 15, '#3a4044', 2);
        if (open) p.rect(3, 4, 14, 3, '#141210', 3);
        break;
      case 'wreck':
        box(18, 13, '#7a5a38', '#8a6a42', '#5a4028'); p.rect(1, 9, 18, 1, '#a8a060'); p.px(4, 12, '#d8d0b0', 0); p.px(14, 6, '#d8d0b0', 0);
        break;
      case 'wreckLocked':
        box(18, 13, '#5e4a34', '#6e5a3e', '#3e3024'); for (const x of [3, 15]) p.rect(x, 1, 2, 13, '#4a4e52'); p.rect(1, 9, 18, 1, '#4a4e52');
        break;
      case 'oxygenRack':
        p = new Painter(22, 20); p.rect(1, 15, 20, 4, '#6a5a44'); p.rect(1, 2, 2, 17, '#6a5a44'); p.rect(19, 2, 2, 17, '#6a5a44'); p.rect(1, 2, 20, 2, '#7a6a52');
        if (!open) for (const x of [5, 12]) { p.rect(x, 5, 5, 11, '#f0c020'); p.rect(x + 1, 3, 3, 2, '#2a2a2e'); p.rect(x + 1, 6, 1, 8, '#fff2a8', 0); }
        else { p.rect(5, 5, 5, 11, '#f0c020'); p.rect(6, 3, 3, 2, '#2a2a2e'); }
        break;
      case 'tower': box(16, 11, '#7a6040', '#8a7048', '#5a4630'); break;
      default: box(16, 12, '#8a7a5a', '#9a8a68', '#6a5a40');
    }
    p.shade(); p.outline();
    return p.canvas();
  }
  const containerCache = new Map();
  function container(kind, open) {
    const key = kind + (open ? ':o' : '');
    if (!containerCache.has(key)) containerCache.set(key, containerSprite(kind, open));
    return containerCache.get(key);
  }

  if (ART > 1) document.documentElement.classList.add('hd');
  window.Pixel = { ART, iconSize, iconImg, Painter, tones, adjust, mix, parse, toHex, icon, iconURL, person, pineSprite, leafSprite, burntSprite, bushSprite, rockSprite, container, rng, finish };
})();
