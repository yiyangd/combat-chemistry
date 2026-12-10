/* 战地化学 Combat Chemistry · 高清像素精灵
   人物、枪械和主要箱子直接在“2 倍像素网格”上绘制：每个世界单位 = 2×2 个像素。
   一个人 40×56 像素，一把步枪 34×14 像素，比原来的每样东西多 4 倍的像素。 */
(() => {
  'use strict';
  const P = window.Pixel, { Painter, adjust, rng } = P;
  const S = 2;                                   // 每个世界单位的像素数
  const make = (w, h) => new Painter(w * S, h * S, 1);
  const out = (p, w, h) => { const cv = p.canvas(); cv.ww = w; cv.wh = h; return cv; };

  /* ================= 人物 ================= */
  const LOOK = {
    player: { skin: '#e2b48a', hair: '#4a3426', hat: 'helmet', hatC: '#6d7d4c', camo: true, lens: '#ffd364', jacket: '#c9a262', vest: '#5d6c3d', pants: '#4b5140', knee: '#3a4032', boots: '#3b3129', pack: '#8b6a40', belt: '#3b3129', glove: '#5a4630', gun: 'm4', furn: '#2c2f33' },
    ally: { skin: '#d9a47c', hair: '#2a1e18', hat: 'beanie', hatC: '#3c8c6c', jacket: '#4b9c82', vest: '#3a5e52', pants: '#3b4b49', knee: '#2c3a38', boots: '#2b2b29', pack: '#6c5b3b', belt: '#2b2b29', glove: '#3a3026', scarf: '#d8c070', gun: 'm4', furn: '#a88a5a' },
    rifle: { skin: '#d2a382', hair: '#2a2420', hat: 'helmet', hatC: '#4b525a', visor: true, mask: '#2a2e34', jacket: '#5b6572', vest: '#2f343a', pants: '#3f454e', knee: '#2a2e34', boots: '#23262b', belt: '#23262b', band: '#c23232', glove: '#1e2024', gun: 'ak' },
    disruptor: { skin: '#d2a382', hat: 'gasmask', hatC: '#3e4036', hood: '#8a5a28', jacket: '#b47232', vest: '#5b4a2e', pants: '#4a4232', knee: '#3a3424', boots: '#2b2620', belt: '#2b2620', satchel: '#eceae2', glove: '#3a3026', gun: 'pump' },
    leader: { skin: '#cf9e7c', hair: '#2a2018', hat: 'beret', hatC: '#7c2a3c', shades: true, jacket: '#4c5c4a', vest: '#2f343a', pants: '#3e463c', knee: '#2a3028', boots: '#23262b', belt: '#23262b', band: '#c23232', card: true, glove: '#1e2024', gun: 'carbine' },
    dummy: { dummy: true },
  };
  const look = kind => LOOK[kind] || LOOK.rifle;

  function dummy(p) {
    p.rect(18.5, 30, 3, 21, '#6b4a2e'); p.rect(18.5, 30, 1, 21, '#8a6440', 0);
    p.rect(13, 49, 14, 2, '#5a3e26');
    p.ellipse(20, 27, 9, 11, '#c9a95a'); p.round(20, 27, 9, 11, '#c9a95a');
    for (let y = 18; y < 37; y += 3) p.rect(13, y, 14, .6, '#a68848', 2);           // 稻草纹
    p.ellipse(20, 10, 6, 6, '#c9a95a'); p.round(20, 10, 6, 6, '#c9a95a');
    p.rect(14, 15, 12, 1.5, '#7a5a30', 3); p.rect(15, 35, 10, 1.5, '#7a5a30', 3);  // 绳子
    p.ellipse(20, 26, 6, 6, '#f2efe6', 1); p.ellipse(20, 26, 4.2, 4.2, '#d83a30', 1); p.ellipse(20, 26, 2.4, 2.4, '#f2efe6', 1); p.ellipse(20, 26, 1, 1, '#d83a30', 1);
    p.rect(8, 21, 24, 3, '#a68848'); p.rect(8, 21, 24, 1, '#c8aa6a', 0);
    p.rect(18, 8, 1.5, 1.5, '#3a2a18', 3); p.rect(22, 8, 1.5, 1.5, '#3a2a18', 3);
  }

  function leg(p, o, hip, foot, lift, col) {
    const by = 46 - lift;
    p.poly([[hip, 35], [hip + 6.5, 35], [foot + 6, by], [foot, by]], col);
    const kx = (hip + foot) / 2, ky = 41 - lift / 2;                                  // 护膝
    p.rect(kx + .5, ky - 1.5, 5.5, 3.5, o.knee); p.rect(kx + 1, ky - 1.5, 4.5, 1, adjust(o.knee, .14, 8), 0);
    p.rect(hip + 1, 36, 1, 4, adjust(col, -.12, -8), 2);                              // 裤缝
    boot(p, o, foot, by);
  }
  function boot(p, o, foot, by) {   // foot：鞋后跟的 x；by：鞋口的 y（鞋底在 by + 5）
    const B = o.boots;
    p.poly([[foot - .5, by], [foot + 6, by], [foot + 6.5, by + 1.5], [foot + 9, by + 2.5], [foot + 9, by + 4.5], [foot - .5, by + 4.5]], B);
    p.rect(foot - .5, by + 4, 9.5, 1, adjust(B, -.25, -12), 3);                       // 鞋底
    p.rect(foot, by, 5.5, 1, adjust(B, .18, 10), 0);
    p.px(foot + 5, by + 1, '#b8b0a0', 0); p.px(foot + 6, by + 2, '#b8b0a0', 0);       // 鞋带
  }
  // 蹲着的两条腿（上半身整个往下挪 7 像素，胯在 y = 42，地面在 y = 51）
  // kneel：单膝跪地——远侧腿膝盖着地、小腿平贴地面、脚尖撑地；近侧腿大腿平伸、小腿竖直踩地
  // duck0 / duck1：蹲着往前挪，两条腿都弯着，一前一后交替
  // tuck：跳在半空，两个膝盖往前收起来，脚离开地面
  // slide：滑铲——上身往后仰，前面那条腿伸直贴着地面往前滑，后面那条腿折在身子底下
  function crouchLegs(p, o, pose) {
    const far = adjust(o.pants, -.08, -8), near = o.pants, K = o.knee;
    const seg = (x0, y0, x1, y1, c, w) => { p.line(x0, y0, x1, y1, c, undefined, w); p.ellipse(x1, y1, w / 2, w / 2, c); };
    if (pose === 'kneel') {
      seg(17, 43, 16, 48, far, 6.5); seg(16, 48, 8, 48.5, far, 5);
      p.rect(13, 46.5, 6, 4, K); p.rect(13.5, 46.5, 5, 1, adjust(K, .14, 8), 0);                 // 护膝着地
      p.poly([[2.5, 44.5], [8, 45.5], [8.5, 51], [2, 51]], o.boots); p.rect(1.5, 45, 1.2, 6, adjust(o.boots, -.25, -12), 3);   // 脚尖撑地，鞋底朝后
      seg(23, 43.5, 30.5, 44, near, 6.5); seg(30.5, 44, 30, 47.5, near, 5.5);
      p.rect(28.5, 41.5, 5, 4, K); p.rect(29, 41.5, 4, 1, adjust(K, .14, 8), 0);
      boot(p, o, 27, 46.5);
    } else if (pose === 'tuck') {
      seg(17, 43.5, 23.5, 41.5, far, 6.5); seg(23.5, 41.5, 20.5, 45.5, far, 5.5);
      p.rect(21, 39.5, 5, 3.5, K); p.rect(21.5, 39.5, 4, 1, adjust(K, .14, 8), 0);
      boot(p, o, 17.5, 44.5);
      seg(23, 43.5, 30, 41, near, 6.5); seg(30, 41, 27, 45, near, 5.5);
      p.rect(27.5, 39, 5, 3.5, K); p.rect(28, 39, 4, 1, adjust(K, .14, 8), 0);
      boot(p, o, 24, 44);
    } else if (pose === 'slide') {
      seg(17, 44, 12, 48.5, far, 6.5); seg(12, 48.5, 19, 49.5, far, 5);
      p.rect(9.5, 46.5, 5, 4, K); p.rect(10, 46.5, 4, 1, adjust(K, .14, 8), 0);
      boot(p, o, 16, 46.5);
      seg(23, 44, 30.5, 46.5, near, 6.5); seg(30.5, 46.5, 33, 47.5, near, 5.5);
      p.rect(26.5, 42.5, 5, 3.5, K); p.rect(27, 42.5, 4, 1, adjust(K, .14, 8), 0);
      boot(p, o, 31, 45.5);
    } else if (pose.startsWith('sneak')) {   // 潜行：膝盖弯着、胯压低（比站着低 4 像素），一前一后小步往前挪
      const sw = pose === 'sneak1' ? -1 : pose === 'sneak0' ? 1 : 0;
      for (const [hx, col, dir] of [[16.5, far, sw ? -sw : -.7], [22.5, near, sw ? sw : .9]]) {
        const kx = hx + 5 + dir * 2.2, ky = 44, fx = hx - 1 + dir * 3.2;
        seg(hx, 40.5, kx, ky, col, 6.5); seg(kx, ky, fx + 3, 47.5, col, 5.5);
        p.rect(kx - 2.5, ky - 1.8, 5, 3.5, K); p.rect(kx - 2, ky - 1.8, 4, 1, adjust(K, .14, 8), 0);
        boot(p, o, fx, 46.5);
      }
    } else {
      const sw = pose === 'duck1' ? -1 : 1;
      for (const [hx, col, dir] of [[17, far, -sw], [23, near, sw]]) {
        const kx = hx + 6 + dir * 2.5, fx = hx - 1.5 + dir * 3.5;
        seg(hx, 43.5, kx, 44.5, col, 6.5); seg(kx, 44.5, fx + 3, 47.5, col, 5.5);
        p.rect(kx - 2.5, 42, 5, 3.5, K); p.rect(kx - 2, 42, 4, 1, adjust(K, .14, 8), 0);
        boot(p, o, fx, 46.5);
      }
    }
  }
  // 把所有坐标往下挪 dy 的画笔（画蹲着的上半身用）
  const shifted = (p, dy) => ({
    rect: (x, y, w, h, c, t) => p.rect(x, y + dy, w, h, c, t),
    ellipse: (x, y, rx, ry, c, t) => p.ellipse(x, y + dy, rx, ry, c, t),
    poly: (pts, c, t) => p.poly(pts.map(([x, y]) => [x, y + dy]), c, t),
    px: (x, y, c, t) => p.px(x, y + dy, c, t),
    line: (x0, y0, x1, y1, c, t, w) => p.line(x0, y0 + dy, x1, y1 + dy, c, t, w),
    round: (cx, cy, rx, ry, ...r) => p.round(cx, cy + dy, rx, ry, ...r),
  });

  // 把坐标换个地方画的画笔：f(x, y) → [x', y']（潜行弯腰、趴着画头都用它）。矩形变成四边形，椭圆只挪圆心
  const warped = (p, f) => ({
    rect: (x, y, w, h, c, t) => p.poly([f(x, y), f(x + w, y), f(x + w, y + h), f(x, y + h)], c, t),
    ellipse: (x, y, rx, ry, c, t) => { const [X, Y] = f(x, y); p.ellipse(X, Y, rx, ry, c, t); },
    poly: (pts, c, t) => p.poly(pts.map(([x, y]) => f(x, y)), c, t),
    px: (x, y, c, t) => { const [X, Y] = f(x, y); p.px(X, Y, c, t); },
    line: (x0, y0, x1, y1, c, t, w) => { const [a, b] = f(x0, y0), [d, e] = f(x1, y1); p.line(a, b, d, e, c, t, w); },
    round: (cx, cy, rx, ry, ...r) => { const [X, Y] = f(cx, cy); p.round(X, Y, rx, ry, ...r); },
  });
  // 潜行弯腰：胯以上往前探（越往上探得越多，头保持正着往前看），整个上半身往下压 4 像素
  const SNEAK_LEAN = .3, sneakAt = (x, y) => [x + (36 - Math.max(y, 17)) * SNEAK_LEAN, y + 4];

  function head(p, o, neck = true) {
    const skinD = adjust(o.skin, -.12, -10), hair = o.hair || '#3a2a20';
    if (neck) p.rect(18.5, 15.5, 5, 4.5, skinD);                                      // 脖子
    p.ellipse(21, 11, 6.6, 7, o.skin);
    if (o.hat !== 'gasmask') {
      p.ellipse(16.6, 9.5, 2.8, 5.6, hair);                                            // 后脑头发
      p.ellipse(18.3, 12, 1.5, 2.1, skinD); p.px(18, 12, adjust(o.skin, -.24, -14), 3); // 耳朵
      p.rect(24, 9.5, 2.2, 1.6, '#f6f2ea', 0); p.px(25, 10, '#1a1614', 3); p.px(25, 9.5, '#1a1614', 3);   // 眼睛
      p.rect(23.5, 8, 3, 1, adjust(hair, -.05, -4), 2);                                // 眉毛
      p.rect(27, 10.5, 1.4, 2.5, o.skin); p.px(27, 13, skinD, 2);                     // 鼻子
      p.rect(24.5, 15, 2.6, .8, adjust(o.skin, -.28, -8), 2);                          // 嘴
      if (neck) p.rect(19, 17, 5, 1, skinD, 2);
    }
    const H = o.hatC, Hd = adjust(H || '#555', -.14, -10), Hl = adjust(H || '#555', .12, 8);
    if (o.hat === 'helmet') {
      if (o.mask) { p.poly([[20, 12.5], [27.8, 12.5], [27.4, 16.5], [24, 18], [19.5, 17.5]], o.mask); p.rect(20, 12.5, 8, .8, adjust(o.mask, .16, 8), 0); }
      p.ellipse(20.5, 8.4, 8.2, 6.6, H); p.rect(12.3, 8, 17, 2.6, H);
      p.rect(12.3, 10.2, 17, 1, Hd, 3);                                               // 盔沿
      if (o.camo) { const r = rng(7); for (let i = 0; i < 10; i++) { const x = 14 + r() * 13, y = 3 + r() * 6; p.rect(x, y, 2.2, 1.4, r() < .5 ? Hd : Hl); } }
      p.rect(12.3, 6.6, 16.5, 1.3, '#26261f', 2);                                      // 护目镜带
      if (o.visor) { p.rect(21.5, 8.6, 7.4, 3, '#151a1f'); p.rect(22, 9, 3, .8, '#6a8ca8', 0); p.px(28, 9, '#a8c8e0', 0); }
      else { p.rect(23.6, 5.2, 5.4, 3.4, '#26261f'); p.rect(24.2, 5.8, 4.2, 2.2, o.lens, 0); p.px(24.6, 6, '#ffffff', 0); }
      p.line(16.5, 11, 19.5, 17, '#2a2622', 3);                                        // 下巴带
      p.px(15, 4.5, Hl, 0); p.px(16, 4, Hl, 0);
    } else if (o.hat === 'beanie') {
      p.ellipse(20.5, 7.4, 7.6, 5.6, H); p.rect(12.8, 8.6, 15.6, 3, adjust(H, -.06, -5));
      for (let x = 13.3; x < 28; x += 2) p.rect(x, 8.6, 1, 3, adjust(H, -.2, -10), 2);   // 罗纹
      p.ellipse(19.5, 1.8, 1.8, 1.4, Hl);
      p.rect(25.5, 11.4, 2, 1, hairOr(o), 2);
    } else if (o.hat === 'beret') {
      p.ellipse(19.4, 5.8, 8.4, 3.7, H); p.rect(13, 7, 14.4, 2, adjust(H, -.2, -10));
      p.ellipse(25.4, 5.6, 1.5, 1.5, '#d8b040'); p.px(25, 5, '#fff2b0', 0);           // 帽徽
      if (o.shades) { p.rect(22.6, 9.2, 5.6, 2.1, '#16161a'); p.rect(23.2, 9.6, 1.6, .8, '#7a9ab8', 0); p.rect(18.4, 9.8, 4.4, .8, '#16161a', 3); }
      p.rect(24.6, 13.8, 2.8, 1, hairOr(o), 3);                                        // 胡子
    } else if (o.hat === 'gasmask') {
      p.ellipse(20, 10, 7.4, 8, o.hood); p.rect(13, 10, 3, 1, adjust(o.hood, -.16, -8), 2);
      p.ellipse(24, 11.6, 4.8, 5.2, H);
      p.ellipse(25.6, 9.4, 2.4, 2.2, '#1a2226'); p.ellipse(25.6, 9.4, 1.7, 1.5, '#9ad0e0', 0); p.px(25, 8.8, '#ffffff', 0);
      p.rect(25.6, 14, 3.8, 4.8, '#4a5058'); for (const y of [15, 16.6]) p.rect(25.6, y, 3.8, .6, '#2a3036', 3); p.rect(25.6, 14, 1, 4.8, '#7a8288', 0);
      p.line(17.5, 9.5, 20.5, 8.5, '#2a2a28', 3);
    }
  }
  const hairOr = o => o.hair || '#3a2a20';

  function body(p, o, frame, opts, arms, noLegs) {
    const st = [0, 4, 0, -4][frame], up = [0, 2, 0, 2][frame];
    const backUp = st > 0 ? up : 0, frontUp = st < 0 ? up : 0, J = o.jacket, Jd = adjust(J, -.12, -8);
    if (o.pack) {
      const K = o.pack;
      p.rect(5, 20, 9, 15, K); p.rect(5, 19, 9, 4.5, adjust(K, .07, 6)); p.rect(5, 23, 9, .8, adjust(K, -.18, -10), 3);
      p.rect(3.8, 27, 2, 7, adjust(K, -.06, -4)); p.rect(9, 23.5, 1.4, 2, '#c8b070', 0);
      p.ellipse(9.5, 18.2, 5, 2.2, '#5e6650'); p.rect(7, 16.4, 1, 3.6, '#2e2e24', 3); p.rect(12, 16.4, 1, 3.6, '#2e2e24', 3);
    }
    if (o.satchel) { p.rect(4.5, 28, 9, 8, o.satchel); p.rect(4.5, 28, 9, 3, adjust(o.satchel, .05, 4)); p.rect(6.5, 32, 5, 2, '#3a6ad0', 1); p.px(7, 27.4, '#ffffff', 0); p.px(10, 27.4, '#ffffff', 0); }
    if (arms) { p.poly([[12, 22], [15, 22], [14.5, 31], [11.5, 31]], Jd); p.rect(11.3, 31, 3.2, 3, o.glove); }   // 远侧手臂
    if (!noLegs) { leg(p, o, 14, 14 - st, backUp, adjust(o.pants, -.08, -8)); leg(p, o, 20, 20 + st, frontUp, o.pants); }
    p.poly([[12.5, 23], [15, 19.5], [25.6, 19.5], [28.2, 23], [27.6, 36], [13, 36]], J);           // 上衣
    p.rect(18, 18, 6, 3, J); p.rect(20.6, 19.5, 1, 15, Jd, 2);                                     // 领子、拉链
    if (o.vest) {
      const V = o.vest, Vl = adjust(V, .1, 6), Vd = adjust(V, -.14, -8);
      p.rect(14, 21, 13, 13, V);
      for (const y of [23, 25]) for (let x = 14.5; x < 27; x += 2) p.px(x, y, Vd, 3);              // 织带
      for (const x of [15, 19, 23]) { p.rect(x, 27, 3.5, 6, Vl); p.rect(x, 27, 3.5, 1.4, adjust(V, .2, 10), 0); p.px(x + 1.5, 28.4, '#c8c0a0', 0); p.rect(x, 32.5, 3.5, .6, Vd, 3); }
      p.rect(16, 19.5, 2, 2, Vd); p.rect(23, 19.5, 2, 2, Vd);
    }
    if (o.band) p.rect(11.6, 23.5, 3.2, 2.4, o.band, 1);
    if (o.card && opts.cardColor) { p.line(22, 20, 22, 23, '#d8d8d8', 0); p.rect(20.6, 23, 3.4, 4.4, opts.cardColor, 1); p.rect(20.6, 23, 3.4, 1, '#ffffff', 0); }
    if (o.satchel) p.line(25.5, 20, 13.5, 31, '#6a4a2a', 1, 1.5);
    p.rect(13, 34, 15, 2.6, o.belt); p.rect(19.4, 34, 2.6, 2.6, '#c8a040', 0); p.px(20, 34.4, '#fff0b0', 0);
    p.rect(24, 33.4, 3.6, 4, adjust(o.belt, .1, 6)); p.rect(24, 33.4, 3.6, 1, adjust(o.belt, .22, 10), 0);
    if (o.scarf) { p.rect(17, 16.6, 8, 3.2, o.scarf); p.rect(17, 19.6, 2.2, 5, adjust(o.scarf, -.08, -6)); }
    if (arms) { p.poly([[22.5, 21], [26.5, 21], [27, 31], [23.5, 31]], J); p.rect(23.4, 31, 3.6, 3.2, o.glove); p.rect(23.4, 31, 3.6, 1, adjust(o.glove, .2, 8), 0); }   // 近侧手臂
    head(p, o);
  }

  function personSprite(kind, frame, mode, opts) {
    const o = look(kind), p = make(20, 28);
    if (o.dummy) dummy(p);
    else if (opts.pose && opts.pose.startsWith('sneak')) {   // 潜行：先画弯着的腿，再画往前探、往下压的上半身
      const q = warped(p, sneakAt);
      crouchLegs(p, o, opts.pose);
      body(q, o, frame, opts, opts.arms, true);
      if (opts.mask) maskOn(q);
      q.round(21, 11, 7, 7.5, o.skin, .45, -.25, -.8);
      q.round(20, 26, 9, 10, o.jacket, .4, -.3, -.85);
    } else if (opts.pose) {   // 蹲着：先画弯着的腿，再把上半身整个往下挪
      const q = shifted(p, 7);
      crouchLegs(p, o, opts.pose);
      body(q, o, frame, opts, opts.arms, true);
      if (opts.mask) maskOn(q);
      q.round(21, 11, 7, 7.5, o.skin, .45, -.25, -.8);
      q.round(20, 26, 9, 10, o.jacket, .4, -.3, -.85);
    } else {
      body(p, o, frame, opts, opts.arms);
      if (opts.mask) maskOn(p);
      p.round(21, 11, 7, 7.5, o.skin, .45, -.25, -.8);
      p.round(20, 26, 9, 10, o.jacket, .4, -.3, -.85);
    }
    p.shade(); p.outline('auto');
    if (mode === 'flash') for (let i = 0; i < p.mat.length; i++) if (p.mat[i] >= 0 || p.extra.has(i)) { p.mat[i] = p.M('#ffffff'); p.tone[i] = 1; p.fixed[i] = 1; }
    return tint(out(p, 20, 28), mode);
  }
  // 冻僵（蓝）/ 烧焦（黑）/ 结霜（身体表面一层偏白的冰，带着一粒粒冰晶）：只染人身上有颜色的像素
  function tint(cv, mode) {
    if (mode !== 'frozen' && mode !== 'char' && mode !== 'rime') return cv;
    const c = cv.getContext('2d'); c.globalCompositeOperation = 'source-atop';
    c.fillStyle = mode === 'frozen' ? 'rgba(150,225,255,.6)' : mode === 'char' ? 'rgba(26,20,18,.82)' : 'rgba(232,246,255,.8)'; c.fillRect(0, 0, cv.width, cv.height);
    if (mode === 'rime') {
      const r = rng(13);
      for (let i = 0; i < cv.width * cv.height / 14; i++) { c.fillStyle = r() < .55 ? 'rgba(150,212,240,.75)' : 'rgba(255,255,255,.95)'; c.fillRect(Math.floor(r() * cv.width), Math.floor(r() * cv.height), 1, 1); }
    }
    c.globalCompositeOperation = 'source-over';
    return cv;
  }
  // 戴在脸上的防毒面具：橡胶面罩、一只大镜片、活性炭滤罐、绑带
  function maskOn(p) {
    p.ellipse(23.8, 12.4, 4.8, 5, '#3e4036'); p.rect(17.5, 9.6, 4, 1, '#26261f', 3);
    p.ellipse(25.6, 10.4, 2.3, 2.1, '#1a2226'); p.ellipse(25.6, 10.4, 1.6, 1.4, '#9ad0e0', 0); p.px(25, 9.8, '#ffffff', 0);
    p.rect(25.6, 14.2, 3.8, 4.4, '#4a5058'); for (const y of [15.2, 16.8]) p.rect(25.6, y, 3.8, .6, '#2a3036', 3); p.rect(25.6, 14.2, 1, 4.4, '#7a8288', 0);
  }
  const people = new Map();
  // arms=true：手臂垂在身侧（倒地、翻滚、水下）；false：手臂由持枪动作实时画；mask：戴着防毒面具；pose：sneak / sneak0 / sneak1 潜行（蹲着），kneel / duck0 / duck1 蹲着，tuck 跳起来收腿，slide 滑铲
  // mode：normal / flash 中弹闪白 / frozen 冻僵 / char 烧焦 / rime 结霜
  function person(kind, frame = 0, mode = 'normal', cardColor, arms = true, mask = false, pose = null) {
    const key = kind + frame + mode + (cardColor || '') + (arms ? 'a' : '') + (mask ? 'm' : '') + (pose || '');
    if (!people.has(key)) people.set(key, personSprite(kind, frame, mode, { cardColor, arms, mask, pose }));
    return people.get(key);
  }
  // 趴在地上（横着的人，面朝右，肚子贴地、抬着头往前看）：30×14 世界单位，地面在 y = 13
  // frame 0–3：匍匐前进——两只胳膊轮流往前够、两条腿轮流收起来蹬地；arms=false：胳膊由端枪的动作画
  function proneSprite(kind, frame, mode, opts) {
    const o = look(kind), p = make(30, 14), ph = [1, 0, -1, 0][frame];
    const far = adjust(o.pants, -.08, -8), Jd = adjust(o.jacket, -.12, -8), K = o.knee;
    const seg = (x0, y0, x1, y1, c, w) => { p.line(x0, y0, x1, y1, c, undefined, w); p.ellipse(x1, y1, w / 2, w / 2, c); };
    const limb = (b, col) => {   // b = 1：这条腿收起来（膝盖往前顶）；-1：伸直往后蹬
      const kx = 14.5 + b * 2.5, ky = 23 + Math.max(0, b) * .8, ax = 7.5 + b * 3, ay = 22 - Math.max(0, b) * .5;
      seg(23, 21, kx, ky, col, 6); seg(kx, ky, ax, ay, col, 5);
      p.rect(kx - 2, ky - .2, 4, 3, K); p.rect(kx - 2, ky - .2, 4, .8, adjust(K, .14, 8), 0);   // 护膝贴着地
      p.rect(ax - 3.5, ay - 3.5, 4.5, 26 - (ay - 3.5), o.boots); p.rect(ax - 4, ay - 3.5, 1.2, 26 - (ay - 3.5), adjust(o.boots, -.25, -12), 3);   // 鞋尖朝下蹬着地，鞋底朝后
    };
    const arm = (r, col) => {   // r = 1：往前够；-1：收回来撑在胸口下面
      const ex = 44 + r * 3.5, ey = 23 - Math.max(0, r), hx = 49 + r * 5.5, hy = 24.5;
      seg(41, 18.5, ex, ey, col, 3.4); seg(ex, ey, hx, hy, col, 3);
      p.rect(hx - 1.6, hy - 1.6, 3.2, 3, o.glove || o.skin); p.rect(hx - 1.6, hy - 1.6, 3.2, .8, adjust(o.glove || o.skin, .2, 8), 0);
    };
    limb(-ph, far);
    if (opts.arms) arm(-ph, Jd);
    limb(ph, o.pants);
    p.poly([[21, 16.5], [41, 14], [45, 16.5], [45.5, 23.5], [41, 25.6], [21, 25.6]], o.jacket);   // 上身
    if (o.vest) { const V = o.vest, Vd = adjust(V, -.14, -8); p.rect(28, 15, 12.5, 10.6, V); for (let x = 28.5; x < 40.5; x += 2) p.px(x, 17, Vd, 3); for (const x of [29, 33, 37]) { p.rect(x, 20, 3, 4.5, adjust(V, .1, 6)); p.rect(x, 20, 3, 1, adjust(V, .2, 10), 0); } }
    if (o.pack) { const PK = o.pack; p.rect(24, 10, 15, 5.5, PK); p.rect(24, 10, 15, 1.4, adjust(PK, .07, 6)); p.rect(24, 13, 15, .8, adjust(PK, -.18, -10), 3); p.rect(37, 11, 2, 2, '#c8b070', 0); }
    if (o.satchel) { p.rect(25, 11, 9, 5, o.satchel); p.rect(27, 12.5, 4, 2, '#3a6ad0', 1); }
    if (o.band) p.rect(39, 15, 2.4, 3, o.band, 1);
    p.rect(21, 16, 2.6, 9.6, o.belt);                                              // 腰带
    if (o.scarf) p.rect(42, 14.5, 3.5, 4, o.scarf);
    const hq = warped(p, (x, y) => [x + 28, y + 5.5]);
    p.rect(43, 17.5, 5, 5, adjust(o.skin, -.12, -10));                             // 脖子（头抬着往前看）
    head(hq, o, false);
    if (opts.mask) maskOn(hq);
    hq.round(21, 11, 7, 7.5, o.skin, .45, -.25, -.8);
    if (opts.arms) arm(ph, o.jacket);
    p.round(33, 19, 13, 7, o.jacket, .4, -.3, -.85);
    p.shade(); p.outline('auto');
    if (mode === 'flash') for (let i = 0; i < p.mat.length; i++) if (p.mat[i] >= 0 || p.extra.has(i)) { p.mat[i] = p.M('#ffffff'); p.tone[i] = 1; p.fixed[i] = 1; }
    return tint(out(p, 30, 14), mode);
  }
  function prone(kind, frame = 0, mode = 'normal', arms = true, mask = false) {
    const key = 'prone' + kind + frame + mode + (arms ? 'a' : '') + (mask ? 'm' : '');
    if (!people.has(key)) people.set(key, proneSprite(kind, frame, mode, { arms, mask }));
    return people.get(key);
  }
  // 游泳的样子（横着的人，面朝右）：潜水镜、脚蹼，背氧气罐时多一个黄色气瓶和咬嘴；frame 0–3 是划水、打腿
  function swimSprite(kind, frame, tank) {
    const o = look(kind), p = make(30, 14);
    const kick = [-3, 0, 3, 0][frame], hipX = 24, hipY = 15;
    for (const [d, col] of [[1, adjust(o.pants, -.1, -8)], [-1, o.pants]]) {   // 两条腿上下交替打水
      const ax = 9, ay = hipY + d * kick * .8 + (d > 0 ? 1.5 : -1);
      p.line(hipX, hipY + (d > 0 ? 1 : -1), ax, ay, col, null, 3.4);
      p.poly([[ax + 1, ay - 1.6], [ax + 1, ay + 1.6], [ax - 8, ay + 3.6 + d * kick * .3], [ax - 8, ay - 3.6 + d * kick * .3]], '#1e3a5a');   // 脚蹼
      p.line(ax - 7.6, ay - 3.4 + d * kick * .3, ax - 7.6, ay + 3.4 + d * kick * .3, '#4a8ab8', 0);
    }
    if (tank) { p.rect(25, 4.5, 17, 5, '#f0c020'); p.rect(25, 4.5, 17, 1.2, '#fff2a8', 0); p.rect(42, 5, 2.2, 3.6, '#2a2a2e'); p.rect(25, 4.5, 1.5, 5, '#8a7010', 3); }
    p.poly([[23, 9.5], [44, 9], [45.5, 13.5], [44, 19], [23, 19.5]], o.jacket);   // 上身
    if (o.vest) p.rect(27, 10, 13, 8.5, o.vest);
    if (tank) { p.rect(30, 9, 1.4, 10.5, '#2a2a28', 3); p.rect(37, 9, 1.4, 10.5, '#2a2a28', 3); }
    p.rect(23, 16.5, 3, 3, o.belt);
    p.ellipse(49.5, 13.5, 5.4, 5, o.skin);                                     // 头
    p.ellipse(47.5, 11.4, 4.6, 3.2, o.hair || '#2a2018');
    p.rect(44.5, 11.2, 8.5, 1.2, '#1a1a1a', 3);                                // 潜水镜绑带
    p.rect(50.5, 10, 5, 3.8, '#1a1a1a'); p.rect(51.2, 10.6, 3.6, 2.6, '#6ac8e8', 0); p.px(51.6, 10.8, '#ffffff', 0);
    if (tank) { p.rect(53, 15.4, 2.4, 2, '#1a1a1a'); p.line(53, 16.4, 45, 8, '#2a2a2e', 3, 1); }   // 咬嘴和气管
    const arms = [[58, 11.5], [52, 21], [38, 19.5], [50, 5.5]][frame];        // 划水：向前伸 → 往下划 → 收到身侧 → 抬起来
    p.line(43, 12, arms[0], arms[1], o.jacket, null, 3);
    p.rect(arms[0] - 1.4, arms[1] - 1.4, 2.8, 2.8, o.glove || o.skin);
    p.shade(); p.outline('auto');
    return out(p, 30, 14);
  }
  function swim(kind, frame = 0, tank = false) {
    const key = 'swim' + kind + frame + (tank ? 't' : '');
    if (!people.has(key)) people.set(key, swimSprite(kind, frame, tank));
    return people.get(key);
  }

  /* ================= 枪械（枪口朝右，握把为旋转中心） ================= */
  const GUNS = {
    // M4 风格突击步枪：伸缩托、上机匣导轨、红点镜、弧形弹匣、散热护木
    m4(p, f, band, sight) {
      const M = '#3a3e44', Md = '#25282c', oy = 2;
      p.poly([[0, oy + 2], [6, oy + 2.5], [7, oy + 3], [7, oy + 6.5], [5, oy + 7.5], [0, oy + 8]], f); p.rect(0, oy + 2, 1.4, 6, '#141414', 3);
      p.rect(6.5, oy + 3, 3, 2, Md);
      p.rect(9, oy + 1, 10.5, 3, M); p.rect(9, oy + 1, 10.5, .7, '#6a7078', 0); p.rect(14, oy + 2, 3, 1, '#121417', 3);
      p.rect(9, oy + 4, 9, 2.6, Md);
      p.poly([[10, oy + 6.4], [12.8, oy + 6.4], [12, oy + 10.5], [9.2, oy + 10.5]], f);
      p.rect(12.6, oy + 6.6, 3.6, .7, Md); p.px(13.6, oy + 7.2, '#8a8e94', 0);
      p.rect(19.5, oy + 1.2, 8, 3.8, f); for (let x = 20.5; x < 27; x += 2) p.rect(x, oy + 2.6, 1, 1, '#121417', 3);
      p.rect(9, oy, 18, .9, Md); for (let x = 9.5; x < 27; x += 1.5) p.px(x, oy - .4, '#4a5058', 2);
      if (sight === 'iron') { p.rect(10.6, oy - 1.9, 2, 2.1, '#1e2124'); p.rect(11.2, oy - 1.4, .8, .8, '#5a6068', 0); }   // 机械瞄具：后面是觇孔照门（枪口那头的准星本来就有）
      else if (sight === 's3' || sight === 's6') {   // 3 倍 / 6 倍光学瞄准镜：两个镜环夹在导轨上，前面的物镜更粗；6 倍更长
        const L = sight === 's6' ? 12 : 8.5, x0 = 9.5, ty = oy - 3.2;
        p.rect(x0 + 1.5, oy - 1.2, 1.4, 1.4, '#1e2124'); p.rect(x0 + L - 3, oy - 1.2, 1.4, 1.4, '#1e2124');   // 镜环
        p.rect(x0, ty + .3, 2.2, 2.6, '#1a1c1f'); p.rect(x0 + 2, ty + .6, L - 5, 2, '#24272b'); p.rect(x0 + L - 3.2, ty - .1, 3.2, 3.4, '#1a1c1f');   // 目镜 · 镜身 · 物镜
        p.rect(x0 + 2, ty + .6, L - 5, .6, '#5a6068', 0); p.rect(x0 + L - .6, ty + .3, .6, 2.6, '#6ab0d8', 0); p.rect(x0 + L - .6, ty + .3, .6, .6, '#e8f6ff', 0);
        p.rect(x0 + (L - 1) / 2, ty - .5, 1.4, .8, '#1a1c1f');   // 调节旋钮
      }
      else { p.rect(11, oy - 2, 4.5, 2.2, '#1e2124'); p.rect(14.6, oy - 1.6, .8, 1.4, '#ff4040', 0); }   // 红点镜
      p.rect(27.5, oy + 2.2, 5, 1.6, Md); p.rect(32, oy + 1.6, 2, 2.8, '#16181a'); p.rect(26.6, oy - .6, .9, 1.8, Md);
    },
    m4i(p, f, band) { GUNS.m4(p, f, band, 'iron'); },   // 同一把 M16，换成机械瞄具
    // AK 风格步枪：木托、木护木、香蕉弹匣、导气管
    ak(p, f, band) {
      const W = '#8a5530', Wd = '#64391e', M = '#2e3034', oy = 2;
      p.poly([[0, oy + 2.4], [8, oy + 3.4], [8.6, oy + 4], [8.6, oy + 6.2], [1.5, oy + 8.6], [0, oy + 8.6]], W);
      p.line(1, oy + 4, 7, oy + 4.2, Wd, 2); p.line(1.5, oy + 6.5, 6.5, oy + 5.8, Wd, 2); p.rect(0, oy + 2.4, 1.2, 6.2, '#3a2416', 3);
      p.rect(8.4, oy + 2, 10, 4.4, M); p.rect(8.4, oy + 1.6, 10, 1, '#4a4e54', 0); p.rect(10.5, oy + 3.6, 5, .7, '#7a7e84', 0);
      p.poly([[10, oy + 6.2], [12.4, oy + 6.2], [11.6, oy + 10.4], [9, oy + 10.4]], '#4a2a1a');
      p.rect(18.4, oy + 2.6, 7, 3.4, W); p.line(18.8, oy + 4.2, 24.6, oy + 4.2, Wd, 2);
      p.rect(18.4, oy + 1.2, 8.6, 1.3, M);
      p.rect(25.4, oy + 3.2, 6.4, 1.5, M); p.rect(28.4, oy + .4, 1, 2.8, M); p.rect(31.4, oy + 2.6, 2.4, 2.6, '#1c1e20');
      p.rect(17.6, oy + .8, 1, 1, M);
    },
    // 短卡宾枪（小队长，连发）：折叠托、直弹匣、垂直握把、消音器
    carbine(p, f, band) {
      const M = '#2a2d31', oy = 2;
      p.rect(0, oy + 2.4, 6, 1, M); p.rect(0, oy + 6.4, 6, 1, M); p.rect(0, oy + 2.4, 1.2, 5, M);
      p.rect(6, oy + 1.6, 11, 4.6, '#363a40'); p.rect(6, oy + 1.6, 11, .8, '#62686e', 0); p.rect(10, oy + 2.8, 3, .8, '#121417', 3);
      p.poly([[7.6, oy + 6], [10, oy + 6], [9.4, oy + 10], [7, oy + 10]], M);
      p.rect(17, oy + 2, 4, 3.6, '#24272a'); p.rect(18.6, oy + 5.6, 1.8, 4, M);
      p.rect(21, oy + 2.2, 11, 3.2, '#1a1c1e'); for (let x = 23; x < 31; x += 2.5) p.rect(x, oy + 2.2, .6, 3.2, '#3a3e42', 2);
      p.rect(8, oy - .6, 4, 2.2, '#1e2124'); p.rect(11.2, oy - .2, .8, 1.2, '#40ff80', 0);
    },
    // 泵动霰弹枪（干扰兵）：木托、木制护木（泵）、管状弹仓
    pump(p, f, band) {
      const W = '#7a4a28', M = '#26282c', oy = 2;
      p.poly([[0, oy + 2.8], [8, oy + 3.4], [8.6, oy + 4], [8.6, oy + 6], [1.4, oy + 8.4], [0, oy + 8.4]], W); p.rect(0, oy + 2.8, 1.2, 5.6, '#2a1a10', 3);
      p.rect(8.4, oy + 2.2, 8, 4, M); p.rect(8.4, oy + 2.2, 8, .7, '#5a5e64', 0);
      p.poly([[10, oy + 6], [12.4, oy + 6], [11.6, oy + 9.6], [9, oy + 9.6]], W);
      p.rect(16.4, oy + 2.4, 15, 1.6, M); p.rect(16.4, oy + 4.2, 12, 1.4, '#34383c');
      p.rect(18, oy + 3.8, 6.5, 2.8, '#8a5a30'); for (let x = 18.6; x < 24.5; x += 1.3) p.rect(x, oy + 3.8, .5, 2.8, '#5a3618', 2);
      p.rect(30.6, oy + 1.8, .9, .9, '#d8c890', 0);
    },
  };
  // 弹匣（单独一层）：弹匣底部的色带是子弹种类的颜色；霰弹枪画的是塞进去的那排霰弹
  const MAGS = {
    m4(p, band) { const oy = 2; p.poly([[15.4, oy + 6.4], [18.4, oy + 6.4], [19.6, oy + 11.5], [16.6, oy + 11.5]], '#2e3236'); p.rect(16.6, oy + 10.8, 3.2, .9, band, 1); p.rect(15.6, oy + 6.6, 2.6, .6, '#c8a040', 0); },
    ak(p, band) { const oy = 2; p.poly([[14.6, oy + 6.2], [17.6, oy + 6.2], [20.4, oy + 11.8], [17.4, oy + 12.2]], '#8a4a22'); p.line(15.6, oy + 7.5, 18.4, oy + 11.6, '#a86030', 0); p.rect(17.6, oy + 11.2, 3, .9, band, 1); },
    carbine(p, band) { const oy = 2; p.rect(12, oy + 6, 3, 6.6, '#30343a'); p.rect(12, oy + 11.8, 3, .9, band, 1); },
    pump(p, band) { const oy = 2; p.rect(13, oy + 4, 3, 1.2, band, 1); },
  };
  // 握把（旋转中心）、护木（另一只手）、枪长、弹匣中心、拉机柄的位置，单位：世界单位
  const GRIP = { m4: [5.5, 6.2, 11, 4.4, 17, 8.8, 5.6, 5.2, 1.8], ak: [5.4, 6, 10.8, 4.5, 17, 8.8, 5.6, 8.6, 2.4], carbine: [4.3, 5.8, 9.6, 6.8, 16, 6.8, 5.8, 4.2, 1.8], pump: [5.4, 5.8, 10.4, 4.6, 16, 7.2, 3.3, 10.4, 4.6] };
  const gunCache = new Map();
  // model 可以带配件：'m4|s3|S|L' = M16 + 3 倍镜 + 消音器 + 镭射指示器（瞄具 iron / red1 / s3 / s6）
  const GUN_TOP = 1;   // 枪图顶上留的空白（世界单位）
  function gun(model, furn, band, withMag = true) {
    const key = model + furn + band + (withMag ? 'm' : '');
    if (gunCache.has(key)) return gunCache.get(key);
    const [base, ...mods] = String(model).split('|'), sup = mods.includes('S'), laser = mods.includes('L');
    const sight = mods.find(m => m === 'iron' || m === 'red1' || m === 's3' || m === 's6');
    const W = sup ? 22 : 17, p = make(W, 8 + GUN_TOP), q = shifted(p, GUN_TOP * S), oy = 2;   // 上面多留 1 个单位：3 倍 / 6 倍镜比导轨高出一截，别被画布顶边切掉
    (GUNS[base] || GUNS.m4)(q, furn || '#2c2f33', band || '#c8703c', sight);
    if (withMag) (MAGS[base] || MAGS.m4)(q, band || '#c8703c');
    if (laser) { q.rect(22, oy - 1.9, 4.2, 1.9, '#2a2d30'); q.rect(22, oy - 1.9, 4.2, .6, '#4a5056', 0); q.rect(25.5, oy - 1.5, 1, 1, '#ff2a2a', 0); }   // 镭射指示器：卡在前面的导轨上，红色的出光口朝前
    if (sup) { q.rect(33.5, oy + 1.1, 9.5, 3.8, '#1a1c1e'); q.rect(33.5, oy + 1.1, 9.5, .8, '#4a4e54', 0); for (const x of [35.5, 39.5]) q.rect(x, oy + 1.1, .6, 3.8, '#2e3236', 2); q.rect(42.4, oy + 2.4, .6, 1.2, '#0c0c0c', 3); }   // 消音器：拧在枪口上的粗圆筒
    p.shade(); p.outline('auto');
    const cv = out(p, W, 8 + GUN_TOP), g = GRIP[base] || GRIP.m4, T = GUN_TOP;
    cv.grip = { x: g[0], y: g[1] + T }; cv.fore = { x: g[2], y: g[3] + T }; cv.len = g[4] + (sup ? 4.5 : 0); cv.magC = { x: g[5], y: g[6] + T }; cv.chg = { x: g[7], y: g[8] + T };
    cv.sup = sup; cv.laser = laser ? { x: 13.2, y: .55 + T } : null; cv.top = T;
    gunCache.set(key, cv);
    return cv;
  }
  function magSprite(model, band) {
    const key = 'mag' + model + band;
    if (gunCache.has(key)) return gunCache.get(key);
    const p = make(17, 8 + GUN_TOP);   // 跟枪图一样上面留空，换弹时才对得上
    (MAGS[model] || MAGS.m4)(shifted(p, GUN_TOP * S), band || '#c8703c');
    p.shade(); p.outline('auto');
    const cv = out(p, 17, 8 + GUN_TOP);
    gunCache.set(key, cv);
    return cv;
  }

  /* ================= 箱子 ================= */
  function plankGrain(p, x, y, w, h, base, r) {
    for (let i = 0; i < w * h / 10; i++) { const gx = x + r() * w, gy = y + r() * h; p.rect(gx, gy, 2 + r() * 4, .5, adjust(base, -.08, -6), 2); }
  }
  function nail(p, x, y) { p.px(x, y, '#d8d0b8', 0); p.px(x + .5, y + .5, '#5a4a36', 3); }
  function rivet(p, x, y) { p.px(x, y, '#c8d0d8', 0); p.px(x + .5, y + .5, '#2a2e32', 3); }
  const BOX = {
    crate(p, open, training) {
      const W = '#9a7448', L = '#b08850', D = '#6e5232', r = rng(31);
      p.rect(2, 9, 32, 19, W); plankGrain(p, 2, 9, 32, 19, W, r);
      for (const y of [15, 21]) p.rect(2, y, 32, .8, D, 3);
      p.rect(2, 9, 3.5, 19, '#7e5c38'); p.rect(30.5, 9, 3.5, 19, '#7e5c38'); p.rect(2, 9, 1, 19, '#a88458', 0);
      p.line(5.5, 26, 30, 11.5, '#86643e', 1, 2.2);
      for (const [x, y] of [[2, 9], [30, 9], [2, 25], [30, 25]]) { p.rect(x, y, 4, 3, '#8a9096'); rivet(p, x + 1, y + 1); }
      for (const y of [12, 18, 24]) { nail(p, 4, y); nail(p, 31.5, y); }
      if (training) { for (let x = 6; x < 30; x += 4) { p.rect(x, 17, 2, 3, '#e8c040', 1); p.rect(x + 2, 17, 2, 3, '#2a2420', 1); } }
      else { p.rect(13, 16.6, 10, 1.2, '#2a2018', 1); p.rect(13, 18.6, 7, 1.2, '#2a2018', 1); p.rect(13, 12, 3, 3, '#2a2018', 1); }
      if (open) { p.rect(2, 0, 32, 4, L); p.rect(2, 0, 32, 1, '#d0a868', 0); p.rect(3, 4, 30, 5, '#1e1a16', 3); p.rect(8, 6, 4, 2, '#c8703c'); p.rect(15, 6, 5, 2, '#d8eef4'); p.rect(23, 6, 3, 2, '#5ab070'); }
      else { p.rect(2, 2, 32, 7.5, L); for (const x of [10, 18, 26]) p.rect(x, 2, .7, 7.5, D, 2); p.rect(2, 2, 32, 1, '#d0a868', 0); p.rect(2, 9, 32, 1, D, 3); for (const x of [4, 32]) nail(p, x, 4); }
    },
    ammo(p, open) {
      const G = '#5a6a3a', L = '#6e7e46', D = '#3e4a28';
      p.rect(2, 8, 32, 14, G); p.rect(2, 8, 32, 1, D, 3);
      for (const x of [2, 32]) p.rect(x, 8, 2, 14, D);
      p.rect(6, 12, 10, 1.6, '#e8c840', 1); p.rect(6, 15, 7, 1.6, '#e8c840', 1); p.rect(20, 12, 9, 5, '#e8c840', 1); p.rect(21, 13, 7, 3, G, 1);
      for (const x of [5, 31]) for (const y of [10, 20]) rivet(p, x, y);
      if (open) { p.rect(2, 1, 32, 4, L); p.rect(3, 5, 30, 3, '#1a1810', 3); for (let x = 5; x < 31; x += 2) p.rect(x, 5.5, 1.2, 2, '#c8a040', 0); }
      else { p.rect(2, 3, 32, 5.2, L); p.rect(2, 3, 32, 1, '#8a9a5a', 0); p.rect(12, 1, 12, 2, '#2a2e22'); p.rect(16, 6, 4, 4, '#8a9096'); rivet(p, 17.5, 7.5); }
    },
    footlocker(p, open) {
      const G = '#4a5a3a', L = '#5a6c44', D = '#2e3a24';
      p.rect(2, 8, 32, 14, G); p.rect(2, 13, 32, .8, D, 3);
      for (const [x, y] of [[2, 8], [31, 8], [2, 19], [31, 19]]) p.rect(x, y, 3, 3, '#c8a050', 1);
      if (open) { p.rect(2, 1, 32, 4, L); p.rect(3, 5, 30, 3, '#1a1810', 3); }
      else { p.rect(2, 3, 32, 5.2, L); p.rect(2, 3, 32, 1, '#7a8c5c', 0); p.rect(16, 6, 4, 5, '#c8b060', 1); p.px(17.5, 8.5, '#2a2010', 3); }
    },
    // 林子里的补给箱：军绿色、白底红十字面板、黄色提手，很好认
    supply(p, open) {
      const G = '#56663e', L = '#687a4a', D = '#3a4628';
      p.rect(2, 8, 32, 15, G); p.rect(2, 8, 32, 1, D, 3); for (const x of [2, 32]) p.rect(x, 8, 2, 15, D);
      p.rect(12, 11, 12, 9, '#ecebe2', 1); p.rect(16.5, 12, 3, 7, '#d23a30', 1); p.rect(14, 14.5, 8, 2.2, '#d23a30', 1);
      p.rect(5, 18, 5, 1.4, '#e8c840', 1); p.rect(26, 18, 5, 1.4, '#e8c840', 1);
      for (const x of [5, 31]) for (const y of [10, 21]) rivet(p, x, y);
      if (open) { p.rect(2, 1, 32, 4, L); p.rect(3, 5, 30, 3, '#141210', 3); p.rect(8, 5.5, 4, 2, '#eaf6ff'); p.rect(15, 5.5, 4, 2, '#ffd45c'); p.rect(22, 5.5, 3, 2, '#6f8a4a'); }
      else { p.rect(2, 3, 32, 5.2, L); p.rect(2, 3, 32, 1, '#8a9a64', 0); p.rect(14, 1.2, 8, 2, '#e8c840'); p.rect(15, 1.2, 6, .8, '#fff0a0', 0); }
    },
    deathbox(p, open) {
      const G = '#3e4a34', L = '#4c5a3e', D = '#2a3224';
      p.rect(2, 8, 26, 13, G); p.rect(2, 8, 26, 1, D, 3);
      for (const x of [6, 22]) p.rect(x, 3, 2, 18, '#5a5a4a');
      p.rect(10, 12, 10, 4, '#e8c040', 1); p.rect(11, 13, 2, 2, '#2a2420', 1); p.rect(14, 13, 5, .8, '#2a2420', 1); p.rect(14, 14.6, 3, .8, '#2a2420', 1);
      if (open) { p.rect(2, 1, 26, 4, L); p.rect(3, 5, 24, 3, '#1a1810', 3); }
      else { p.rect(2, 3, 26, 5.2, L); p.rect(2, 3, 26, 1, '#6a7a54', 0); p.rect(13.5, 4, 3, 3, '#c8ccd0'); }
    },
    safe(p, open, tint) {
      const M = tint.body, L = tint.lid, D = adjust(M, -.2, -10);
      p.rect(2, 7, 36, 25, M); for (let i = 0; i < 40; i++) p.px(2 + (i * 7.3) % 36, 8 + (i * 5.1) % 23, adjust(M, (i % 2 ? .05 : -.05), 0), 1);
      for (const x of [6, 31]) { p.rect(x, 2, 3, 30, D); for (let y = 9; y < 31; y += 4) rivet(p, x + 1, y); }
      if (tint.stripe) p.rect(9, 24, 22, 3, tint.stripe, 1);
      p.rect(16, 11, 8, 10, '#7a8288'); p.rect(16, 11, 8, 1, '#a8b0b6', 0); p.ellipse(20, 15, 2.2, 2.2, '#4a5258'); p.ellipse(20, 15, 1.3, 1.3, '#c8ccd0', 0); p.rect(19.5, 17.5, 1, 2.4, '#141414', 3);
      for (const x of [2, 36]) for (const y of [7, 29]) p.rect(x, y, 2, 3, '#2a2e32');
      if (open) { p.rect(2, 0, 36, 3, L); p.rect(4, 3, 32, 5, '#141210', 3); p.rect(10, 5, 5, 2, '#ffd060'); p.rect(20, 5, 4, 2, '#c8d0d8'); }
      else { p.rect(2, 2, 36, 5.4, L); p.rect(2, 2, 36, 1, adjust(L, .16, 8), 0); p.rect(2, 7, 36, .8, D, 3); for (const x of [12, 26]) { p.rect(x, 5.5, 3, 2.5, '#3a4044'); } }
    },
    wreck(p, open, locked) {
      const W = locked ? '#5e4a34' : '#7a5a38', L = locked ? '#6e5a3e' : '#8a6a42', I = '#4a4038', r = rng(locked ? 77 : 55);
      p.rect(2, 8, 36, 20, W); plankGrain(p, 2, 8, 36, 20, W, r);
      for (const y of [14, 21]) p.rect(2, y, 36, .8, adjust(W, -.2, -10), 3);
      for (const x of locked ? [6, 30] : [8]) p.rect(x, 3, 3.5, 25, I);
      p.rect(2, 18, 36, 2.4, I); for (let x = 4; x < 38; x += 5) p.px(x, 19, '#8a6a4a', 0);
      for (let i = 0; i < 14; i++) { const x = 3 + r() * 34, y = 9 + r() * 18; p.px(x, y, r() < .5 ? '#e8e4d8' : '#b8b4a8', r() < .5 ? 0 : 1); }
      p.line(36, 10, 39, 26, '#3e8a5a', 1, 1.4); p.line(38, 12, 37, 24, '#5a9a4a', 1, 1);
      if (locked) { p.rect(17, 11, 6, 7, '#6a7078'); p.rect(18, 8, 4, 4, null); p.line(18, 11, 18, 8.5, '#9aa0a8'); p.line(22, 11, 22, 8.5, '#9aa0a8'); p.rect(18, 8, 4.5, .8, '#9aa0a8'); p.rect(19.5, 13.5, 1, 2, '#141414', 3); }
      if (open) { p.rect(2, 1, 36, 4, L); p.rect(3, 5, 34, 3, '#141210', 3); p.rect(10, 5.5, 4, 2, '#ffd060'); }
      else { p.rect(2, 3, 36, 5.4, L); p.rect(2, 3, 36, 1, adjust(L, .16, 8), 0); p.rect(2, 8, 36, .8, adjust(W, -.25, -12), 3); }
    },
  };
  const SAFE = {
    safe: { body: '#4a5258', lid: '#5e686e' }, locked: { body: '#4a5258', lid: '#5e686e' },
    campLocked: { body: '#4e5a3a', lid: '#5e6c46', stripe: '#e8c040' }, labLocked: { body: '#8a9296', lid: '#a8b0b4', stripe: '#d04444' }, pumpLocked: { body: '#4a5a6a', lid: '#5a6c7c', stripe: '#3a6ad0' },
  };
  const SIZE = { supply: [18, 12], crate: [18, 15], training: [18, 15], ammo: [18, 12], footlocker: [18, 12], deathbox: [15, 11], safe: [20, 17], wreck: [20, 15], wreckLocked: [20, 15] };
  for (const k of Object.keys(SAFE)) SIZE[k] = [20, 17];
  const boxCache = new Map(), oldContainer = P.container;
  function container(kind, open) {
    const key = kind + (open ? ':o' : '');
    if (boxCache.has(key)) return boxCache.get(key);
    let cv;
    if (SIZE[kind]) {
      const [w, h] = SIZE[kind], p = make(w, h);
      if (kind === 'crate' || kind === 'training') BOX.crate(p, open, kind === 'training');
      else if (SAFE[kind]) BOX.safe(p, open, SAFE[kind]);
      else if (kind === 'wreck' || kind === 'wreckLocked') BOX.wreck(p, open, kind === 'wreckLocked');
      else BOX[kind](p, open);
      p.shade(); p.outline('auto');
      cv = out(p, w, h);
    } else cv = texturize(oldContainer(kind, open));
    boxCache.set(key, cv);
    return cv;
  }

  /* ================= 通用材质：木纹、金属拉丝、斜面高光 ================= */
  // 给用色块画的建筑、家具、道具补上纹理和立体边，像素更多、更好认
  function texturize(cv, x0 = 0, y0 = 0, w = cv.width, h = cv.height, border = true, k = 1) {
    if (!w || !h) return cv;
    const c = cv.getContext('2d'), img = c.getImageData(x0, y0, w, h), d = img.data, src = new Uint8ClampedArray(d);
    const diff = (i, j) => Math.abs(src[i] - src[j]) + Math.abs(src[i + 1] - src[j + 1]) + Math.abs(src[i + 2] - src[j + 2]);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4; if (src[i + 3] < 200) continue;
      const r = src[i], g = src[i + 1], b = src[i + 2], mx = Math.max(r, g, b), mn = Math.min(r, g, b), lum = (r + g + b) / 3;
      const X = x + x0, Y = y + y0;
      let hs = (Math.imul(X, 374761393) + Math.imul(Y, 668265263)) | 0; hs = Math.imul(hs ^ (hs >>> 13), 1274126177);
      const n = ((hs ^ (hs >>> 16)) >>> 0) / 4294967296 - .5;
      let f = 1 + n * .07 * k;
      if (r > b + 24 && r >= g && mx - mn > 28 && lum > 40 && lum < 215) f += Math.sin(Y * 1.7 + Math.sin(X * .19 + Y * .07) * 2.4 + (X >> 4) * 1.3) * .07 * k;   // 木纹
      else if (mx - mn < 22 && n > .44) f += .16 * k;                                                                                                       // 金属/水泥亮点
      const nb = (xx, yy) => (xx < 0 || yy < 0 || xx >= w || yy >= h) ? (border ? -1 : -2) : (yy * w + xx) * 4;
      const edge = j => j === -2 ? false : j < 0 || src[j + 3] < 200 || diff(i, j) > 60;
      if (edge(nb(x, y - 1)) || edge(nb(x - 1, y))) f += .11 * k;
      else if (edge(nb(x, y + 1)) || edge(nb(x + 1, y))) f -= .13 * k;
      d[i] = r * f; d[i + 1] = g * f; d[i + 2] = b * f;
    }
    c.putImageData(img, x0, y0);
    return cv;
  }

  Object.assign(P, { person, prone, swim, gun, magSprite, look, container, texturize, HD: S });
})();
