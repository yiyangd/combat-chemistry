/* 战地化学 Combat Chemistry · 外勤玩法引擎：移动与体力、三种子弹、投掷物、火焰与烟雾、士兵 AI、
   队友报点、开锁（撬锁小游戏 / 铝热剂 / 爆破）、潜水、撤离和新手教程。 */
(() => {
  'use strict';
  const D = window.GameData, P = window.Pixel, WD = window.World;
  const ART = P.ART || 1;
  const { F, CELL } = WD;
  const TAU = Math.PI * 2;
  const clamp = (v, a, b) => v < a ? a : v > b ? b : v;
  const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
  const rand = (a, b) => a + Math.random() * (b - a);
  const chance = p => Math.random() < p;
  const lerp = (a, b, t) => a + (b - a) * t;
  const angleDiff = (a, b) => { let d = (b - a) % TAU; if (d > Math.PI) d -= TAU; if (d < -Math.PI) d += TAU; return d; };
  const LIMIT = 30 * 60, MAG = 30, FEE = 30;
  const SPEED = { walk: 58, sprint: 96, tired: 44, swim: 46, swimFast: 68, roll: 175, enemy: 30, enemyRun: 56, ally: 62, allyRun: 94 };
  const HP = { rifle: 70, disruptor: 60, leader: 140, dummy: 1e9 };   // 小队长血量是普通士兵的 2 倍
  const DIRS = ['东', '东南', '南', '西南', '西', '西北', '北', '东北'];
  const dirName = (from, to) => DIRS[Math.round((Math.atan2(to.y - from.y, to.x - from.x) + TAU) % TAU / (TAU / 8)) % 8];
  const KIND_NAME = { rifle: '步枪兵', disruptor: '干扰兵', leader: '小队长' };
  const CARD_NAME = { card_lab: '实验室门禁卡', card_pump: '泵站控制室卡' };

  function start(canvas, kit, hooks) {
    const world = WD.build();
    const mode = kit.mode || 'raid', tutorial = mode === 'tutorial';
    const ctx = canvas.getContext('2d');
    const sound = (n, a) => hooks.sound && hooks.sound(n, a);
    const notice = t => hooks.notice && hooks.notice(t);

    /* ================= 本局状态 ================= */
    const runArea = A => ({ A, id: A.id, grid: A.grid.slice(), trees: A.trees.map(t => ({ ...t, state: 0, burn: 0 })), doors: A.doors.map(d => ({ ...d, openT: 0 })), nav: null });
    const run = { land: runArea(world.land), water: runArea(world.water) };
    const RAof = a => run[a.area || 'land'];
    function gridMark(RA, x, y, w, h, f, on = true) {
      const A = RA.A;
      for (let cy = Math.max(0, Math.floor(y / CELL)); cy <= Math.min(A.rows - 1, Math.ceil((y + h) / CELL) - 1); cy++)
        for (let cx = Math.max(0, Math.floor(x / CELL)); cx <= Math.min(A.cols - 1, Math.ceil((x + w) / CELL) - 1); cx++)
          if (on) RA.grid[cy * A.cols + cx] |= f; else RA.grid[cy * A.cols + cx] &= ~f;
      RA.nav = null;
    }
    if (tutorial) {
      const b = { x: 88, y: 1264, w: 912, h: 512 };   // 训练场：营地、靶场，一直到潜水小屋和码头（东边是湖）
      gridMark(run.land, b.x, b.y, b.w, 8, F.MOVE); gridMark(run.land, b.x, b.y + b.h, b.w, 8, F.MOVE);
      gridMark(run.land, b.x, b.y, 8, b.h, F.MOVE); gridMark(run.land, b.x + b.w, b.y, 8, b.h + 8, F.MOVE);
    }
    const flagAt = (RA, x, y) => {
      const A = RA.A, cx = Math.floor(x / CELL), cy = Math.floor(y / CELL);
      if (cx < 0 || cy < 0 || cx >= A.cols || cy >= A.rows) return F.MOVE | F.SHOT | F.SIGHT;
      return RA.grid[cy * A.cols + cx];
    };
    function blocked(RA, x, y, r) {
      const A = RA.A;
      const x0 = Math.floor((x - r) / CELL), x1 = Math.floor((x + r - .001) / CELL), y0 = Math.floor((y - r) / CELL), y1 = Math.floor((y + r - .001) / CELL);
      if (x0 < 0 || y0 < 0 || x1 >= A.cols || y1 >= A.rows) return true;
      for (let cy = y0; cy <= y1; cy++) for (let cx = x0; cx <= x1; cx++) if (RA.grid[cy * A.cols + cx] & F.MOVE) return true;
      return false;
    }
    function rayClear(RA, ax, ay, bx, by, mask) {
      const d = Math.hypot(bx - ax, by - ay), n = Math.max(1, Math.ceil(d / 4));
      for (let i = 1; i < n; i++) { const t = i / n; if (flagAt(RA, ax + (bx - ax) * t, ay + (by - ay) * t) & mask) return false; }
      return true;
    }

    // 容器
    let cid = 0;
    const containers = [];
    function makeContainer(c, items) {
      const box = { id: cid++, ...c, items: items || (c.fixed ? { ...c.fixed } : D.rollLoot(c.loot)), opened: false, searched: false, locked: !!c.locked, lock: c.locked ? 'locked' : 'none', job: null, search: null };
      containers.push(box);
      return box;
    }
    for (const key of ['land', 'water']) for (const c of world[key].containers) if (!c.tutorial || tutorial) makeContainer(c);
    if (tutorial) makeContainer({ kind: 'wreck', name: '训练沉箱', x: 600, y: 404, area: 'water', tutorial: true, fixed: { magnesium: 1, copper: 1 } });   // 教程：潜到水下搜一个箱子
    const hasItems = c => Object.values(c.items).some(n => n > 0);

    // 角色
    function makeActor(kind, x, y, area = 'land') {
      return { kind, x, y, r: 5, area, hp: 100, maxHp: 100, aim: 0, face: 1, moving: false, walkT: 0, hit: 0, roll: null, fireT: 0, reloadT: 0, sprinting: false,
        status: { burn: 0, chill: 0, chillN: 0, frozen: 0, ammonia: 0, adrenaline: 0, energy: 0, heals: [], rollT: 0, rollCd: 0, gasT: 0 } };
    }
    function makeInv(K, bagCap, rigCap) {
      const inv = {
        ammo: { normal: K.ammo?.normal | 0, incendiary: K.ammo?.incendiary | 0, freeze: K.ammo?.freeze | 0 },
        mag: 0, magType: K.ammoType || 'normal', ammoType: K.ammoType || 'normal',
        throws: Object.fromEntries(D.THROW_ORDER.map(t => [t, K.throws?.[t] | 0])), throwSel: 'smoke',
        meds: Object.fromEntries(D.MED_ORDER.map(m => [m, K.meds?.[m] | 0])),
        tools: { thermite: K.tools?.thermite | 0, c4: K.tools?.c4 | 0, oxygen: K.tools?.oxygen | 0, gasmask: K.tools?.gasmask | 0, blueprint: K.tools?.blueprint | 0 },
        tankAir: K.tankAir | 0, keys: { card_lab: !!K.keys?.card_lab, card_pump: !!K.keys?.card_pump },
        bag: {}, bagCap, rigCap, flare: K.flare ?? (tutorial ? 0 : 1), wear: {},
      };
      // 有耐久的物品：每个一个数组元素，记着剩下的耐久点数
      for (const id of Object.keys(D.DUR)) {
        const n = inv.meds[id] | 0, w = (K.wear?.[id] || []).slice(0, n).map(v => clamp(+v || 0, 0, D.DUR[id])).filter(v => v > 0);
        while (w.length < n) w.push(D.DUR[id]);
        inv.wear[id] = w; inv.meds[id] = w.length;
      }
      if (!inv.ammo[inv.ammoType]) inv.ammoType = D.AMMO_ORDER.find(t => inv.ammo[t] > 0) || 'normal';
      inv.rounds = []; inv.swap = false;
      loadRounds(inv, inv.ammoType, MAG);
      inv.throwSel = D.THROW_ORDER.find(t => inv.throws[t] > 0) || 'smoke';
      return inv;
    }
    const kitPts = (inv, id) => (inv.wear[id] || []).reduce((a, b) => a + b, 0);
    function useKit(inv, id, n) {   // 用掉 n 点耐久：先用残的，用完的扔掉
      const w = inv.wear[id]; let left = n;
      w.sort((a, b) => a - b);
      while (left > 1e-6 && w.length) { const t = Math.min(w[0], left); w[0] -= t; left -= t; if (w[0] < .05) w.shift(); }
      inv.meds[id] = w.length; return n - left;
    }
    function addKit(inv, id, pts) { inv.wear[id].push(pts ?? D.DUR[id]); inv.meds[id] = inv.wear[id].length; }
    function popKit(inv, id) { const w = inv.wear[id]; if (!w || !w.length) return null; w.sort((a, b) => a - b); const v = w.pop(); inv.meds[id] = w.length; return v; }
    const spawnAt = tutorial ? { x: 250, y: 1690 } : world.land.points.spawn;
    const player = makeActor('player', spawnAt.x, spawnAt.y);
    const K = kit.player || {};
    player.inv = makeInv(K, D.CAP.bag, D.CAP.rig);
    const armorOf = A => ({ helmet: [clamp(+(A?.helmet?.[0]) || 0, 0, D.ARMOR_MAX.helmet)], vest: [clamp(+(A?.vest?.[0]) || 0, 0, D.ARMOR_MAX.vest)] });
    player.armor = armorOf(K.armor);
    // 防弹盾牌：盾身（几十层芳纶板）打不穿也打不烂，只留弹坑；上面的观察窗（聚碳酸酯防弹玻璃）25 点耐久；可以装战术频闪灯
    const shieldOf = S => S ? { window: clamp(+S.window || 0, 0, D.SHIELD.window), strobe: !!S.strobe, up: false, mode: 'gunShield', flashT: 0, cd: 0, holes: [] } : null;
    player.shield = shieldOf(K.shield);
    // 改装（Y）：M16 上的瞄具（机械瞄具 / 红点 1× / 3 倍镜 / 6 倍镜）、消音器、镭射指示器；盾牌上的战术频闪灯（仓库里有才能装）
    // 枪上的配件是基地配发的，随时能装能拆，选择记在本地；新手训练里不记，每次都从红点镜开始
    // mag：开镜放大几倍；clear：多远以内看得清（越远越模糊，倍率越高、远处越清楚）
    const MOD_SIGHTS = { iron: { name: '机械瞄具', mag: 1, clear: 70 }, red1: { name: '红点 1×', mag: 1, clear: 100 }, s3: { name: '3 倍镜', mag: 3, clear: 190 }, s6: { name: '6 倍镜', mag: 6, clear: 300 } };
    player.mods = (() => {
      const m = { sight: 'red1', sup: false, laser: false, strobe: true };
      if (tutorial) return m;
      try {
        const v = JSON.parse(localStorage.getItem('creek.mods') || 'null');
        if (v && typeof v === 'object') { if (MOD_SIGHTS[v.sight]) m.sight = v.sight; m.sup = !!v.sup; m.laser = !!v.laser; m.strobe = v.strobe !== false; }
        else if (localStorage.getItem('creek.sight') === 'iron') m.sight = 'iron';   // 老存档：以前只能在红点镜和机械瞄具之间换
      } catch {}
      return m;
    })();
    if (player.shield) { player.shield.owned = player.shield.strobe; player.shield.strobe = player.shield.owned && (tutorial || player.mods.strobe); }   // 仓库里有频闪灯：按上次的选择装上或拆下
    const saveMods = () => { if (!tutorial) try { localStorage.setItem('creek.mods', JSON.stringify(player.mods)); } catch {} };
    player.stamina = 100; player.exhausted = false; player.air = 30; player.airMax = 30; player.onTank = false;
    let ally = null;
    if (kit.ally) {
      ally = makeActor('ally', spawnAt.x + 16, spawnAt.y + 4);
      ally.name = kit.ally.name || '林栎';
      ally.inv = makeInv(kit.ally, D.CAP.allyBag, D.CAP.allyRig);
      ally.armor = armorOf(kit.ally.armor);
      Object.assign(ally, { follow: true, hold: null, path: [], pathT: 0, senseT: 0, target: null, burst: 0, shotT: 0, throwCd: 4, healCd: 0, seen: new Map(), bubble: null, down: false, repairCd: 0, lastFoeT: -99 });
      ally.maskOn = !!ally.inv.tools.gasmask;   // 带着防毒面具就戴在脸上
    }

    // 敌人
    const enemies = [];
    // 每个士兵随机带几样投掷物；小队长带得更多
    function rollGear(kind) {
      const g = {}, add = (k, p, n = 1) => { if (chance(p)) g[k] = (g[k] || 0) + n; };
      if (kind === 'leader') { g.frag = 2; g.smoke = 1; add('molotov', .7); add('chlorine', .45); add('freezeNade', .35); add('flashbang', .5); }
      else if (kind === 'rifle') { add('frag', .35); add('smoke', .35); add('molotov', .25); add('chlorine', .18); add('freezeNade', .12); add('flashbang', .15); }
      return g;
    }
    function makeEnemy(kind, pos, g) {
      const e = makeActor(kind, pos.x, pos.y);
      Object.assign(e, { hp: HP[kind], maxHp: HP[kind], state: 'patrol', group: g.id, anchor: { x: g.x ?? pos.x, y: g.y ?? pos.y, r: g.r ?? 60 },
        senseT: Math.random() * .3, react: 0, target: null, lastSeen: null, lostT: 0, path: [], pathT: 0, wanderT: rand(0, 3), wander: null,
        burst: 0, shotT: 0, cd: rand(.6, 1.6), throwCd: rand(3, 7), strafe: chance(.5) ? 1 : -1, strafeT: rand(1, 2), markT: 0, alert: 0, question: 0,
        dead: false, deadT: 0, deathKind: null, boxed: false, loot: kind === 'disruptor' ? 'disruptor' : kind === 'leader' ? 'leader' : 'soldier', card: null, aim: Math.random() * TAU,
        alertT: 0, burnPhase: null, helpTarget: null, helpCheckT: rand(0, .4), rushing: false,
        boss: null, scout: null, hold: false, scoutWait: 0,
        gear: rollGear(kind), morale: null, fleeT: 0, fleeTo: null, smoked: false });
      // 有的士兵带防弹盾牌：六成左手盾牌右手枪（两只手都占着，不带手雷和闪光弹），四成只拿盾牌顶上来撞人（空着一只手，还能扔东西）
      if (!tutorial && kind === 'rifle' && chance(.12)) {
        const gs = chance(.6);
        e.shield = { window: D.SHIELD.window, strobe: false, up: false, mode: gs ? 'gunShield' : 'shield', flashT: 0, cd: 0, holes: [] };
        if (gs) { delete e.gear.frag; delete e.gear.flashbang; }
      }
      enemies.push(e);
      return e;
    }
    function randomFree(RA, x, y, r) {
      for (let i = 0; i < 40; i++) {
        const a = Math.random() * TAU, d = Math.random() * r, px = x + Math.cos(a) * d, py = y + Math.sin(a) * d;
        if (!blocked(RA, px, py, 7)) return { x: px, y: py };
      }
      // 一圈圈往外找最近的空地，绝不把人放进墙里或箱子里
      for (let rr = 4; rr <= 120; rr += 4) for (let k = 0; k < 16; k++) {
        const a = k / 16 * TAU, px = x + Math.cos(a) * rr, py = y + Math.sin(a) * rr;
        if (!blocked(RA, px, py, 7)) return { x: px, y: py };
      }
      return { x, y };
    }
    if (!tutorial) {
      for (const g of world.land.groups) {
        const n = g.count[0] + Math.floor(Math.random() * (g.count[1] - g.count[0] + 1));
        let leader = null, boss = null;
        const squad = [];
        for (let i = 0; i < n; i++) {
          const kind = g.types[i % g.types.length];
          let pos;
          if (g.route) pos = randomFree(run.land, g.route[0][0] - i * 12, g.route[0][1] + (i % 2 ? 10 : -6), 6);
          else if (g.inside && i === 0) pos = { ...g.inside };
          else pos = randomFree(run.land, g.x, g.y, g.r);
          const e = makeEnemy(kind, pos, g);
          if (g.route) {
            e.route = g.route; e.routeI = 1;
            if (i === 0) leader = e; else { e.leader = leader; e.offset = { x: -14 * i, y: (i % 2 ? 12 : -12) }; }
          }
          if (g.card && kind === 'leader') e.card = g.card;
          if (kind === 'leader' && !boss) boss = e;
          squad.push(e);
        }
        // 小队：小队长指挥其余队员
        if (boss) for (const e of squad) if (e !== boss) e.boss = boss;
      }
    } else {
      for (const d of world.land.points.dummies) { const e = makeEnemy('dummy', d, { id: 'dummy' }); e.state = 'dummy'; e.aim = Math.PI; }
    }

    const bullets = [], grenades = [], clouds = [], fires = [], frosts = [], scorches = [], particles = [], burningTrees = [];
    const fish = [];
    for (let s = 0; s < 7; s++) {
      const cx = rand(150, 1250), cy = rand(150, 780), col = ['#c8d8a0', '#e0b060', '#a8c8e0'][s % 3];
      for (let k = 0; k < 5; k++) fish.push({ s, x: cx + rand(-20, 20), y: cy + rand(-14, 14), vx: 0, vy: 0, ph: rand(0, 6), col });
    }
    const schools = Array.from({ length: 7 }, () => ({ x: rand(150, 1250), y: rand(150, 780), tx: rand(150, 1250), ty: rand(150, 780) }));
    const exits = world.land.points.exits.map(e => ({ ...e }));
    const stats = { opened: 0, kills: 0, shots: 0, crafted: 0, elapsed: 0, method: null, reason: '', allyExtracted: false };
    // 便携合成台：和基地共用实验手册；没掌握的配方要先答题，加密配方（爆炸物）不展示做法
    const MASTER = 3, CRAFT_TIME = 2;
    const mastery = { ...(kit.mastery || {}) }, fieldEx = {}, fieldWrong = {};
    let running = true, paused = false, raf = 0, last = performance.now(), acc = 0, time = 0, elapsed = 0, hudT = 0, miniT = 0;
    let evac = null, menu = null, lockpick = null, wheel = null, quick = null, lastQuick = 'ammo', rHold = null, shake = 0, hurtFlash = 0, flashT = 0, charcoalCount = 0, noticeCd = 0;
    const keys = new Set();
    const mouse = { sx: 0, sy: 0, wx: 0, wy: 0, down: false, inside: false };
    let touch = { x: 0, y: 0 };
    const cam = { x: player.x - 320, y: player.y - 180, zoom: 2, vw: 640, vh: 360, step: (() => { try { return clamp(+localStorage.getItem('creek.zoom2') || 0, -3, 3); } catch { return 0; } })() };
    const events = [];

    /* ================= 寻路 ================= */
    function navOf(RA) {
      if (RA.nav) return RA.nav;
      const A = RA.A, NC = Math.ceil(A.W / 16), NR = Math.ceil(A.H / 16), cells = new Uint8Array(NC * NR);
      for (let j = 0; j < NR; j++) for (let i = 0; i < NC; i++) {
        let ok = 1;
        for (let dy = 0; dy < 2 && ok; dy++) for (let dx = 0; dx < 2; dx++) {
          const cx = i * 2 + dx, cy = j * 2 + dy;
          if (cx >= A.cols || cy >= A.rows || (RA.grid[cy * A.cols + cx] & F.MOVE)) { ok = 0; break; }
        }
        cells[j * NC + i] = ok;
      }
      RA.nav = { NC, NR, cells };
      return RA.nav;
    }
    function nearestNav(N, x, y) {
      const ci = clamp(Math.floor(x / 16), 0, N.NC - 1), cj = clamp(Math.floor(y / 16), 0, N.NR - 1);
      let best = -1, bd = 1e9;
      for (let r = 0; r <= 3 && best < 0; r++)
        for (let j = cj - r; j <= cj + r; j++) for (let i = ci - r; i <= ci + r; i++) {
          if (i < 0 || j < 0 || i >= N.NC || j >= N.NR || !N.cells[j * N.NC + i]) continue;
          const d = Math.hypot((i + .5) * 16 - x, (j + .5) * 16 - y);
          if (d < bd) { bd = d; best = j * N.NC + i; }
        }
      return best;
    }
    function findPath(RA, sx, sy, tx, ty, limit = 3500) {
      const N = navOf(RA), s = nearestNav(N, sx, sy), g = nearestNav(N, tx, ty);
      if (s < 0 || g < 0) return [];
      if (s === g) return [{ x: tx, y: ty }];
      const NC = N.NC, gx = g % NC, gy = (g / NC) | 0;
      const gScore = new Map([[s, 0]]), came = new Map(), closed = new Set();
      const heap = [[0, s]];
      const push = (f, n) => { heap.push([f, n]); let i = heap.length - 1; while (i > 0) { const p = (i - 1) >> 1; if (heap[p][0] <= heap[i][0]) break; [heap[p], heap[i]] = [heap[i], heap[p]]; i = p; } };
      const pop = () => { const top = heap[0], end = heap.pop(); if (heap.length) { heap[0] = end; let i = 0; for (;;) { const l = i * 2 + 1, r = l + 1; let m = i; if (l < heap.length && heap[l][0] < heap[m][0]) m = l; if (r < heap.length && heap[r][0] < heap[m][0]) m = r; if (m === i) break; [heap[m], heap[i]] = [heap[i], heap[m]]; i = m; } } return top; };
      let found = false, count = 0;
      while (heap.length && count++ < limit) {
        const [, cur] = pop();
        if (cur === g) { found = true; break; }
        if (closed.has(cur)) continue;
        closed.add(cur);
        const cx = cur % NC, cy = (cur / NC) | 0, base = gScore.get(cur);
        for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
          if (!dx && !dy) continue;
          const nx = cx + dx, ny = cy + dy;
          if (nx < 0 || ny < 0 || nx >= NC || ny >= N.NR) continue;
          const n = ny * NC + nx;
          if (!N.cells[n] || closed.has(n)) continue;
          if (dx && dy && (!N.cells[cy * NC + nx] || !N.cells[ny * NC + cx])) continue;
          const cost = base + (dx && dy ? 1.414 : 1);
          if (cost < (gScore.get(n) ?? 1e9)) { gScore.set(n, cost); came.set(n, cur); push(cost + Math.hypot(nx - gx, ny - gy), n); }
        }
      }
      if (!found) return [];
      const out = [];
      for (let c = g; c !== s; c = came.get(c)) out.push({ x: (c % NC + .5) * 16, y: (((c / NC) | 0) + .5) * 16 });
      out.reverse();
      if (out.length) out[out.length - 1] = { x: tx, y: ty };
      return out;
    }
    function moveActor(a, dx, dy) {
      const RA = RAof(a);
      if (!blocked(RA, a.x + dx, a.y, a.r)) a.x += dx;
      if (!blocked(RA, a.x, a.y + dy, a.r)) a.y += dy;
    }
    // 追踪：看得见就直走，否则按路径
    function steer(a, tx, ty, speed, dt) {
      const RA = RAof(a);
      a.pathT = (a.pathT || 0) - dt;
      let goal = { x: tx, y: ty };
      // 走廊检测：中线加上左右各偏一个身位的两条线，避免抄近路时卡在门框和墙角
      const corridor = (bx, by) => {
        const dx = bx - a.x, dy = by - a.y, L = Math.hypot(dx, dy) || 1, ox = -dy / L * (a.r + 1), oy = dx / L * (a.r + 1);
        return rayClear(RA, a.x, a.y, bx, by, F.MOVE) && rayClear(RA, a.x + ox, a.y + oy, bx + ox, by + oy, F.MOVE) && rayClear(RA, a.x - ox, a.y - oy, bx - ox, by - oy, F.MOVE);
      };
      const direct = Math.hypot(tx - a.x, ty - a.y) < 260 && corridor(tx, ty);
      if (!direct) {
        if (a.pathT <= 0 || !a.path || !a.path.length || Math.hypot(a.pathGoal?.x - tx, a.pathGoal?.y - ty) > 40) {
          a.path = findPath(RA, a.x, a.y, tx, ty); a.pathGoal = { x: tx, y: ty }; a.pathT = rand(.7, 1.1);
        }
        while (a.path.length > 1 && (Math.hypot(a.path[0].x - a.x, a.path[0].y - a.y) < 7 || corridor(a.path[1].x, a.path[1].y))) a.path.shift();
        if (a.path.length) goal = a.path[0];   // 找不到路（比如密林里）就直接朝目标走，靠贴墙滑动绕开树干
      } else a.path = [];
      // 卡住了就往侧面让一步
      if (a.sidestep && a.sidestep.t > 0) { a.sidestep.t -= dt; moveActor(a, a.sidestep.x * speed * dt, a.sidestep.y * speed * dt); a.moving = true; a.walkT += dt * speed / 12; return true; }
      const dx = goal.x - a.x, dy = goal.y - a.y, d = Math.hypot(dx, dy);
      if (d < 1) { a.moving = false; return true; }
      const s = Math.min(d, speed * dt);
      const ox = a.x, oy = a.y;
      moveActor(a, dx / d * s, dy / d * s);
      a.moving = Math.hypot(a.x - ox, a.y - oy) > .05;
      if (!a.moving && d > 4) {
        a.stuckT = (a.stuckT || 0) + dt;
        if (a.stuckT > .5) {
          a.stuckT = 0; a.pathT = 0; a.path = [];
          const side = (chance(.5) ? 1 : -1) * Math.PI / 2 + rand(-.4, .4), ang = Math.atan2(dy, dx) + side;
          a.sidestep = { x: Math.cos(ang), y: Math.sin(ang), t: rand(.25, .45) };
          if (a.wander) a.wanderT = Math.min(a.wanderT, .6);
        }
      } else a.stuckT = 0;
      a.walkT += dt * speed / 12;
      return a.moving;
    }

    /* ================= 视线、噪声 ================= */
    function smokeBetween(area, ax, ay, bx, by) {
      for (const c of clouds) {
        if (c.kind !== 'smoke' || c.area !== area || c.r < 12 || c.fade > .6) continue;
        const dx = bx - ax, dy = by - ay, L = dx * dx + dy * dy || 1, t = clamp(((c.x - ax) * dx + (c.y - ay) * dy) / L, 0, 1);
        if (Math.hypot(ax + dx * t - c.x, ay + dy * t - c.y) < c.r * .82) return true;
      }
      return false;
    }
    const SMOKE_SIGHT = 42;
    function canSee(a, b, range) {
      if (a.area !== b.area) return false;
      const d = dist(a, b);
      if (d > range) return false;
      const RA = RAof(a);
      if (!rayClear(RA, a.x, a.y - 8, b.x, b.y - 8, F.SIGHT)) return false;
      if (d > SMOKE_SIGHT && smokeBetween(a.area, a.x, a.y, b.x, b.y)) return false;   // 烟里能看清身边一小段距离
      return true;
    }
    const pick = list => list[Math.floor(Math.random() * list.length)];
    const busyEnemy = o => o.dead || o.kind === 'dummy' || o.state === 'burning' || o.state === 'helping' || o.status.frozen > 0 || !!o.prone || !!o.heldBy;   // heldBy：正在被背后处决
    // 声音：附近的士兵会转头看。看得到开枪的人就开火，看不到就进入“警惕”，端着枪过去查看
    function noise(x, y, radius, area = 'land', src = null) {
      const who = src && (src === player || src === ally) && !src.down && src.hp > 0 ? src : null;
      const bosses = new Set();
      for (const e of enemies) {
        if (busyEnemy(e) || e.area !== area || Math.hypot(e.x - x, e.y - y) > radius || e.status.dazed > 0) continue;   // 被震撼弹震得耳鸣，听不见
        if (e.state === 'combat' && e.sees) continue;
        e.aim = Math.atan2(y - e.y, x - e.x);
        if (who && canSee(e, who, 280 * stealthK(who, e)) && !inCloud(e, 'smoke') && !inCloud(who, 'smoke')) { spot(e, who, rand(.25, .4)); continue; }
        if (e.state === 'combat') { e.lastSeen = { x, y }; continue; }
        // 有小队长的小队：动静报给小队长，由他派侦察兵
        const boss = e.kind === 'leader' ? e : e.boss && !e.boss.dead && !busyEnemy(e.boss) ? e.boss : null;
        if (boss && boss.state !== 'combat') { bosses.add(boss); continue; }
        if (e.state === 'scout') { e.lastSeen = { x, y }; continue; }
        goAlert(e, x, y);
      }
      for (const b of bosses) dispatchScout(b, x, y);
    }
    function goAlert(e, x, y, hold = false) {
      if (e.state !== 'alert') { e.question = 1.8; if (!e.bubble && chance(.6)) e.bubble = { text: pick(['什么声音？', '有枪声！', '小心，附近有人！']), t: 1.4 }; }
      e.state = 'alert'; e.alertT = 12; e.lostT = 0; e.hold = hold;
      e.lastSeen = { x: x + rand(-24, 24), y: y + rand(-24, 24) };
    }
    const squadOf = e => { const b = e.kind === 'leader' ? e : e.boss; return b ? enemies.filter(o => !o.dead && (o === b || o.boss === b)) : [e]; };
    // 小队长听到动静：派最近的一名队员去侦察，其余人原地警戒
    function dispatchScout(b, x, y) {
      const sc = b.scout;
      if (sc && !sc.dead && sc.state === 'scout') { sc.lastSeen = { x: x + rand(-20, 20), y: y + rand(-20, 20) }; sc.alertT = 14; sc.scoutWait = 0; return; }
      const team = squadOf(b).filter(o => o !== b && !busyEnemy(o) && o.state !== 'combat');
      b.aim = Math.atan2(y - b.y, x - b.x);
      if (!team.length) { goAlert(b, x, y); return; }
      const s = team.sort((p, q) => Math.hypot(p.x - x, p.y - y) - Math.hypot(q.x - x, q.y - y))[0];
      b.scout = s;
      Object.assign(s, { state: 'scout', alertT: 14, scoutWait: 0, lostT: 0, hold: false, lastSeen: { x: x + rand(-20, 20), y: y + rand(-20, 20) } });
      s.bubble = { text: pick(['收到，我去看看。', '明白，马上过去。']), t: 1.6 };
      b.bubble = { text: pick(['去看看怎么回事！', '侦察兵，过去查看！', '你去那边看看，其他人原地警戒！']), t: 1.8 };
      if (b.state !== 'combat') { b.state = 'alert'; b.hold = true; b.alertT = 16; b.lastSeen = { x, y }; }
      for (const o of team) if (o !== s) { o.state = 'alert'; o.hold = true; o.alertT = 16; o.lastSeen = { x, y }; }
    }
    // 侦察兵没发现什么：回去报告，小队恢复巡逻
    function endScout(e) {
      e.state = 'patrol'; e.scoutWait = 0; e.lastSeen = null;
      e.bubble = { text: '没发现什么，可能是风。', t: 1.6 };
      const b = e.boss;
      if (!b || b.dead || b.scout !== e) return;
      b.scout = null;
      for (const o of squadOf(b)) if (o.state === 'alert' && o.hold) { o.state = 'patrol'; o.hold = false; o.lastSeen = null; }
      if (!b.bubble) b.bubble = { text: '收到，继续巡逻。', t: 1.4 };
    }
    // 发现敌人：大喊大叫，把附近的士兵和整个小队都叫过来
    const SHOUTS = ['发现敌人！', '有人来了！', '有入侵者！', '赶紧开火！'];
    function spot(e, t, react) {
      const fresh = e.state !== 'combat';
      if (e.state === 'scout' && e.boss && e.boss.scout === e) e.boss.scout = null;
      e.state = 'combat'; e.target = t; e.lastSeen = { x: t.x, y: t.y }; e.lostT = 0; e.sees = true; e.rushing = false; e.hold = false;
      if (fresh) { e.react = react ?? rand(.45, .7); e.alert = 1.4; shout(e, t); }
    }
    function shout(e, t) {
      if (time - (e.shoutT ?? -99) < 6) return;
      e.shoutT = time;
      e.bubble = { text: pick(SHOUTS), t: 1.8 };
      sound('shout', Math.max(0, 1 - dist(e, player) / 420));
      const squad = squadOf(e);
      let replied = false;
      for (const o of enemies) {
        if (o === e || busyEnemy(o) || o.area !== e.area) continue;
        const mate = squad.includes(o);
        if (!mate && Math.hypot(o.x - e.x, o.y - e.y) > 300) continue;
        if (o.state === 'combat' && o.sees) continue;
        const sees = canSee(o, t, 280);
        if (o.state === 'scout' && o.boss && o.boss.scout === o) o.boss.scout = null;
        o.state = 'combat'; o.target = t; o.lastSeen = { x: t.x, y: t.y }; o.lostT = 0; o.sees = sees; o.rushing = !sees; o.hold = false;
        o.react = rand(.25, .55); o.alert = 1.2; o.shoutT = time;
        if (o.kind === 'leader' && mate) o.bubble = { text: pick(['全体开火！', '全队，打他！', '包抄过去，开火！']), t: 1.8 };
        else if (!replied && chance(.75)) { o.bubble = { text: pick(['收到，马上过去！', '来了！', '在哪？我来帮你！', '包抄他！']), t: 1.6 }; replied = true; }
      }
    }
    function inCloud(a, kind) { return clouds.find(c => c.area === a.area && c.kind === kind && c.fade < .8 && Math.hypot(a.x - c.x, a.y - c.y) < c.r * .9); }

    /* ================= 伤害 ================= */
    function damage(t, amount, src = {}) {
      if (!t || amount <= 0 || t.dead || t.hp <= 0) return;
      const friendly = t === player || t === ally;
      if (friendly) {
        if (t.roll && t.roll.iframe > 0 && (src.kind === 'bullet' || src.kind === 'shrapnel')) return;
        if (t.status.adrenaline > 0) amount *= .8;   // 肾上腺素让人没那么觉得疼
        if (src.kind === 'bullet' || src.kind === 'blast' || src.kind === 'shrapnel') {
          if (src.part === 'face') amount *= 2.2;   // 子弹从观察窗钻进来打在脸上：头盔、护甲都护不住
          else {
            let part = src.part || (chance(.3) ? 'helmet' : 'vest');
            const other = part === 'helmet' ? 'vest' : 'helmet';
            if (!src.part && !t.armor[part].some(v => v > 0) && t.armor[other].some(v => v > 0) && chance(.35)) part = other;
            const plates = t.armor[part], i = plates.findIndex(v => v > 0);
            if (i >= 0) { absorb(t, plates, i, amount, part); amount *= .4; }
          }
        }
        t.hp = Math.max(0, t.hp - amount); if (src.kind !== 'dot' && src.kind !== 'fire') t.hit = .18;
        if (t === player) {
          hurtFlash = Math.min(.6, hurtFlash + amount / 40);
          if (lockpick && (src.kind === 'bullet' || src.kind === 'blast')) { lockpick = null; notice('受到攻击 · 撬锁被打断'); }
          if (src.kind !== 'drown' && src.kind !== 'gas' && src.kind !== 'fire' && src.kind !== 'dot') sound('hurt');
          const why = src.why || { bullet: '被士兵击倒', blast: '被爆炸击倒', fire: '被烧伤倒下', dot: '伤势太重倒下', shrapnel: '被手雷破片击倒', gas: '吸入氯气倒下', drown: '水下缺氧', melee: '被盾牌撞得起不来', knife: '被匕首刺伤倒下' }[src.kind] || '外勤人员失去行动能力';
          if (t.hp <= 0) { if (src.kind === 'drown' || t.area === 'water') finish(false, why); else goDown(why); }
        } else if (t.hp <= 0) allyDown();
      } else {
        if (t.kind === 'dummy') { dummyHit(t, src); return; }
        if (t.status.frozen > 0) amount *= 1.2;
        if (src.part === 'face') { amount = Math.max(amount, t.hp + 1); if (src.owner === player) notice('子弹穿过打碎的观察窗 · 一枪放倒'); }   // 观察窗碎了：从窗口打进去正中面部
        t.hp -= amount; if (src.kind !== 'dot' && src.kind !== 'fire') t.hit = .15;
        if (src.owner && (src.owner === player || src.owner === ally) && t.state !== 'combat' && t.state !== 'burning' && t.hp > 0 && !t.heldBy) { t.helpTarget = null; spot(t, src.owner, .25); }   // 被捂住嘴的人喊不出来
        if (t.hp <= 0) killEnemy(t, src);
      }
    }
    function absorb(t, plates, i, amount, part) {
      const take = Math.min(plates[i], amount * .6);
      plates[i] = Math.max(0, Math.round((plates[i] - take * 1.15) * 10) / 10);
      for (let k = 0; k < 4; k++) spark(t.x, t.y - 12, '#e8d080', t.area);
      if (plates[i] <= 0 && t === player) notice((part === 'helmet' ? '头盔' : '护甲') + '被打坏了 · 用护甲维修包修一下（按 2 打开列表）');
    }
    function killEnemy(e, src) {
      e.dead = true; e.hp = 0; e.deadT = 0; e.moving = false;
      e.deathKind = src.kind === 'takedown' ? 'takedown' : src.kind === 'blast' ? 'blast' : src.kind === 'fire' || e.status.burn > 0 ? 'fire' : e.status.frozen > 0 ? 'frozen' : 'shot';
      e.knock = src.dir ?? Math.random() * TAU;
      stats.kills++;
      if (src.kind === 'takedown') {   // 背后处决：没出声，小队里的人不知道他已经没了（侦察兵就当还在外面查看）
        if (e.boss && e.boss.scout === e) e.boss.scout = null;
        if (e.kind === 'leader') for (const o of enemies) if (o.boss === e) o.boss = null;
        return;
      }
      // 侦察兵没回来：小队长带全队过去看；小队长倒下：队员失去指挥
      if (e.boss && e.boss.scout === e && !e.boss.dead) {
        const b = e.boss; b.scout = null;
        b.bubble = { text: '侦察兵没回应！全队过去看看！', t: 1.8 };
        for (const o of squadOf(b)) if (o !== e && !busyEnemy(o) && o.state !== 'combat') goAlert(o, e.x, e.y);
      }
      if (e.kind === 'leader') {
        const team = enemies.filter(o => o.boss === e && !o.dead);
        team.forEach((o, i) => { o.boss = null; if (o.hold) { o.hold = false; goAlert(o, e.x, e.y); } if (i === 0 && !o.bubble) o.bubble = { text: '队长倒下了！', t: 1.6 }; else if (o.state === 'combat') decideMorale(o); });
      }
      if (e.deathKind === 'frozen') for (let i = 0; i < 18; i++) particle(e.x, e.y - 10, { vx: rand(-60, 60), vy: rand(-70, 20), life: .7, size: 2, color: chance(.5) ? '#d8f8ff' : '#8ad8f0', g: 160, area: e.area });
    }
    function boxEnemy(e) {
      e.boxed = true;
      const items = D.enemyLoot(e.kind);
      if (e.card) items[e.card] = 1;
      for (const t of D.THROW_ORDER) if (e.gear && e.gear[t] > 0) items[t] = (items[t] || 0) + e.gear[t];
      makeContainer({ kind: 'deathbox', x: Math.round(e.x), y: Math.round(e.y + 2), area: e.area, name: KIND_NAME[e.kind] + '的盒子', leader: e.kind === 'leader' }, items);   // 小队长的盒子上画着他的贝雷帽
      for (let i = 0; i < 14; i++) particle(e.x + rand(-6, 6), e.y - rand(0, 12), { vx: rand(-25, 25), vy: rand(-30, -5), life: rand(.4, .8), size: rand(2, 4), color: chance(.5) ? '#d8d4c8' : '#a8a498', area: e.area, soft: true });
      if (e.card) notice(KIND_NAME[e.kind] + '倒下了 · 他身上有' + CARD_NAME[e.card] + '，去搜他的盒子');
    }
    const RESCUE_LINES = ['放心，我会带你回家。', '有我在，别害怕。', '你还好吗，老兄？'];
    const BLEED = { ally: 90, player: 60 }, RESCUE_TIME = 4, SELF_TIME = 8, REVIVE_HP = 50;
    function allyDown() {
      if (!ally || ally.down) return;
      ally.down = true; ally.hp = 0; ally.bleed = BLEED.ally; ally.reviveT = 0; ally.moving = false; endMoves(ally);
      if (ally.takedown) endTakedown(ally, false);
      ally.bubble = { text: '我中弹了！快来拉我一把！', t: 2.4 };
      notice('林栎倒地了！走到他身边按 F 救他，按 H 拖着他走（他还能撑 ' + BLEED.ally + ' 秒）');
      sound('down');
    }
    function allyDie() {
      if (!ally || ally.dead) return;
      ally.dead = true; ally.down = true; ally.hp = 0; player.dragging = false;
      if (player.rescue) player.rescue = null;
      const items = { ...ally.inv.bag };
      if (Object.keys(items).length) makeContainer({ kind: 'deathbox', x: Math.round(ally.x), y: Math.round(ally.y + 2), area: ally.area, name: '林栎掉落的背包' }, items);
      ally.inv.bag = {};
      notice('林栎没能撑住…… 他背包里的战利品掉在原地');
      sound('down');
    }
    function goDown(why) {
      const p = player; if (p.downed) return;
      p.hp = 0; p.downed = { bleed: BLEED.player, self: 0, why }; endMoves(p);
      if (p.shield) { p.shield.up = false; p.shield.flashT = 0; }
      p.bandage = null; p.repair = null; p.rescue = null; p.dragging = false; p.roll = null; p.modJob = null; p.knife = false; p.status.heals = p.status.heals.filter(h => !h.bandage);
      if (p.takedown) endTakedown(p, false);
      if (lockpick) lockpick = null; if (menu) closeMenu(); mouse.down = false; wheel = null; quick = null; p.useAnim = null; if (p.grenade) dropHeld();
      const help = ally && !ally.down && !ally.dead && ally.area === p.area;
      notice('你倒地了！按住 F 自救（' + SELF_TIME + ' 秒）' + (help ? ' · 林栎正赶过来救你' : '') + ' · ' + BLEED.player + ' 秒内没救起来就会失血过多');
      sound('down');
    }
    function revive(a, msg) {
      if (a === player) { if (a.downed?.demo) tut.selfRevived = true; a.downed = null; a.hp = Math.max(a.hp, REVIVE_HP); a.stamina = Math.max(a.stamina, 30); a.exhausted = false; a.hit = .2; }
      else { if (a.demo) tut.revivedAlly = true; a.demo = false; a.down = false; a.hp = Math.max(a.hp, REVIVE_HP); a.bleed = 0; a.reviveT = 0; a.bubble = { text: '谢了，兄弟！我还能打。', t: 1.8 }; }
      if (msg) notice(msg);
      sound('heal');
    }
    const nearDownedAlly = () => ally && ally.down && !ally.dead && ally.area === player.area && dist(ally, player) < 26;
    function startRescue() {
      const p = player;
      if (p.downed || p.rescue) return;
      if (!nearDownedAlly()) { notice('走到倒地的林栎身边再按 F'); return; }
      p.dragging = false; p.bandage = null; p.repair = null;
      p.rescue = { t: 0, said: 1 }; p.bubble = { text: pick(RESCUE_LINES), t: 2.2 };
      notice('正在救林栎 · 站着别动 ' + RESCUE_TIME + ' 秒（移动或开枪会中断）');
    }
    function toggleDrag() {
      const p = player;
      if (p.downed) return;
      if (p.dragging) { p.dragging = false; notice('放下林栎 · 按 F 救他'); return; }
      if (!nearDownedAlly()) { notice(ally && ally.down && !ally.dead ? '离林栎太远了' : '附近没有需要拖走的队友'); return; }
      p.rescue = null; p.dragging = true; p.bubble = { text: pick(RESCUE_LINES), t: 2.2 };
      notice('拖着林栎走（走得慢、不能开枪）· 再按 H 放下 · 按 F 放下并救他');
    }
    function fKey() {
      if (player.downed) return;   // 自救要按住 F，在 updatePlayer 里处理
      if (player.status.burn > 0) { startPat(); return; }   // 着火了：先拍灭身上的火
      if (player.dragging || nearDownedAlly()) { player.dragging = false; startRescue(); return; }
      const td = takedownTarget(player); if (td) { startTakedown(player, td); return; }   // 摸到没发现你的敌人背后：处决
      craftMenu();
    }
    // 背后处决（F）：敌人没发现你（没在跟你打）、你在他背后贴得很近 → 捂住他的嘴、连刺三刀，4 秒后他倒下、变成盒子
    // 动画期间你站在原地动不了，不是无敌的：被别人打照样掉血，倒地、被撞倒、被冻住就中断（他挣脱了马上反击）
    // 用什么武器都行：自动拔出匕首，处决完收回去；训练场里可以对着稻草靶练（靶子正面朝西，背后是东边）
    const TAKEDOWN = 4, TAKEDOWN_STABS = [1, 1.8, 2.6];
    function takedownTarget(a) {
      if (a.downed || a.down || a.knocked || a.takedown || a.status.frozen > 0 || moveBusy(a) || a.jump || a.area !== 'land' || stanceOf(a) === 'prone' || a.dragging || a.grenade || a.useAnim || a.pat) return null;
      let best = null, bd = 20;
      for (const e of enemies) {
        if (e.dead || e.hp <= 0 || e.area !== a.area || e.heldBy || e.knocked || e.prone || e.state === 'burning' || e.status.frozen > 0) continue;
        if (e.kind === 'dummy' ? !tutorial : e.state === 'combat') continue;   // 已经在跟你们打了
        const d = dist(a, e); if (d > bd) continue;
        if (!rayClear(RAof(a), a.x, a.y, e.x, e.y, F.MOVE)) continue;   // 隔着墙、栅栏够不着
        if (Math.abs(angleDiff(e.aim, Math.atan2(a.y - e.y, a.x - e.x))) < 1.9) continue;   // 不在他背后（他眼角看得到你）
        best = e; bd = d;
      }
      return best;
    }
    function startTakedown(a, e) {
      endMoves(a); a.moving = false; a.sprinting = false; a.ads = false; a.repair = null; a.useAnim = null; a.modJob = null; a.bashT = 0; a.stabT = 0;
      if (a.stance && a.stance !== 'stand') { a.stanceFrom = null; a.stance = 'stand'; a.stanceK = 1; }   // 从蹲着潜行直接起身扑上去
      const f = Math.cos(e.aim) < 0 ? -1 : 1;   // 他面朝哪边，你就贴在他身后同一个朝向
      a.takedown = { e, t: 0, stab: 0, f, sh: !!a.shield?.up };
      if (a.shield) { a.shield.up = false; a.shield.flashT = 0; }   // 两只手都要用：盾牌先挎到胳膊上，挡不了子弹
      e.heldBy = a; e.moving = false; e.bubble = null; e.alert = 0; e.question = 0; e.burst = 0; e.face = f;
      if (e.windup) { e.windup = null; e.grenade = null; }
      if (e.shield) { e.shield.up = false; e.shield.flashT = 0; }
      a.face = f; a.aim = f > 0 ? 0 : Math.PI;
      if (a === player) { if (a.bandage) cancelBandage(); a.rescue = null; mouse.down = false; quick = null; wheel = null; rHold = null; notice('背后处决：捂住嘴、连刺三刀（' + TAKEDOWN + ' 秒，这段时间动不了，挨打照样掉血）'); }
      sound('thump');
    }
    function tickTakedown(a, dt) {
      const T = a.takedown, e = T.e;
      if (e.dead || e.hp <= 0 || e.area !== a.area) { endTakedown(a, false); return; }   // 被别人打死了
      T.t += dt; a.moving = false; a.face = T.f; a.aim = T.f > 0 ? 0 : Math.PI;
      if (T.t < .4) { const tx = e.x - T.f * 6, ty = e.y - 1.5, k = Math.min(1, dt * 14); moveActor(a, (tx - a.x) * k, (ty - a.y) * k); }   // 一步贴到他身后
      while (T.stab < TAKEDOWN_STABS.length && T.t >= TAKEDOWN_STABS[T.stab]) {
        T.stab++; e.hit = .12; sound('stab');
        if (e.kind === 'dummy') { e.wobble = .6; for (let i = 0; i < 3; i++) particle(e.x - T.f * 2, e.y - 13, { vx: rand(-20, 20), vy: rand(-30, -8), life: .4, size: 1.5, color: '#c9a95a', g: 200, area: e.area }); }   // 稻草飞出来
        else bleed(e, T.f > 0 ? 0 : Math.PI, 3);
      }
      if (T.t >= TAKEDOWN) endTakedown(a, true);
    }
    function endTakedown(a, done) {
      const T = a.takedown; if (!T) return;
      a.takedown = null; a.fireT = Math.max(a.fireT || 0, .3);
      if (T.sh && a.shield && !a.down && !a.downed && !a.knocked && a.hp > 0 && stanceOf(a) !== 'prone') a.shield.up = true;   // 处决前举着盾牌：再举起来
      const e = T.e; if (e.heldBy === a) e.heldBy = null;
      if (done && !e.dead) {
        if (e.kind === 'dummy') { e.wobble = 1.2; if (a === player) tut.flags.takedown = true; else tut.allyTakedown = true; if (a === player) notice('处决完成 · 实战里他会直接倒下、变成盒子'); }
        else { killEnemy(e, { kind: 'takedown', owner: a, dir: T.f > 0 ? 0 : Math.PI }); if (a === player) notice('处决完成 · 他没来得及出声'); }
        sound('thump');
      } else if (!e.dead && e.kind !== 'dummy' && e.hp > 0) {   // 处决被打断：他挣脱了，马上反击
        e.bubble = { text: pick(['你——！', '有人偷袭！']), t: 1.4 }; e.alert = 1.4;
        if (!a.down && !a.downed && a.hp > 0) spot(e, a, .2);
      }
    }
    // 血：几滴暗红色往外溅（刀刺、处决）
    function bleed(t, ang, n = 4) {
      for (let i = 0; i < n; i++) particle(t.x + rand(-2, 2), t.y - rand(11, 16), { vx: Math.cos(ang) * rand(15, 45) + rand(-12, 12), vy: rand(-40, -8), life: rand(.3, .55), size: rand(1, 1.8), color: chance(.5) ? '#7a1610' : '#a8231a', g: 240, area: t.area });
    }
    // 战术匕首：左键往前一刺（够得着 18），每刀是对方满血的五分之一，5 刀放倒一个人；声音很小，挥空了没人听得见
    function stab(a) {
      if (a.stabCd > 0 || a.area === 'water' || a.down || a.downed || a.knocked || a.takedown || a.roll || a.slide || a.vault || a.dive || a.status.frozen > 0) return false;
      if (stanceOf(a) === 'prone') { if (a === player) notice('趴着刺不了 · 先按 Z 或空格爬起来'); return false; }
      if (a.pat || a.grenade || a.windup || a.dragging || time - (a.throwAt ?? -9) < .45) return false;   // 拍火、拿着投掷物、拖着林栎：腾不出手
      if (a === player) {
        if (a.useAnim) { a.useAnim = null; notice('出刀了 · 没用完，东西还在'); return false; }
        if (a.modJob) { a.modJob = null; notice('出刀了 · 改装中断，配件还在'); return false; }
        if (a.rescue) { a.rescue = null; notice('出刀了 · 救人中断'); }
        if (a.repair) { a.repair = null; notice('出刀了 · 维修中断'); }
        if (a.bandage) cancelBandage('出刀了 · 包扎中断');
      }
      a.stabCd = .5; a.stabT = .22; sound('swish');
      let best = null, bd = 18;
      for (const t of enemies) {
        if (t.dead || t.hp <= 0 || t.heldBy || t.area !== a.area) continue;
        const d = dist(a, t); if (d > bd) continue;
        if (!rayClear(RAof(a), a.x, a.y, t.x, t.y, F.MOVE)) continue;   // 隔着墙、栅栏刺不到
        if (Math.abs(angleDiff(a.aim, Math.atan2(t.y - a.y, t.x - a.x))) > .9) continue;
        best = t; bd = d;
      }
      if (!best) return true;
      const ang = Math.atan2(best.y - a.y, best.x - a.x);
      if (best.kind === 'dummy') { best.wobble = .8; best.hit = .2; sound('stab'); if (a === player) { tut.stabs = (tut.stabs || 0) + 1; tut.flags.stabbed = true; } return true; }
      const sg = shieldGuard(best);
      if (sg && sg.mode !== 'back' && Math.abs(angleDiff(sg.c, ang + Math.PI)) < sg.w) { sound('shieldHit'); spark(best.x - Math.cos(ang) * 6, best.y - 14, '#e8e8e0', best.area); if (a === player) notice('刀扎在盾牌上 · 绕到侧面或背后'); return true; }
      bleed(best, ang);
      damage(best, best.maxHp / 5 + 1e-6, { kind: 'knife', owner: a, dir: ang });
      sound('stab');
      return true;
    }
    const tut = { step: 0, flags: {}, dummyHits: 0, specialHit: false, done: false };
    function dummyHit(t, src) {
      t.hit = .15; t.wobble = .5;
      if (src.owner === player) { tut.dummyHits++; if (src.ammo && src.ammo !== 'normal') tut.specialHit = true; if (player.ads) { tut.adsHits = (tut.adsHits || 0) + 1; if (wmode(player) === 'gunShield') tut.flags.gunShieldAds = true; } }
      if (src.ammo === 'incendiary') for (let i = 0; i < 6; i++) particle(t.x, t.y - 12, { vx: rand(-30, 30), vy: rand(-50, -10), life: .5, size: 2, color: '#ff8a3a', glow: true, area: t.area });
      if (src.ammo === 'freeze') for (let i = 0; i < 6; i++) particle(t.x, t.y - 12, { vx: rand(-30, 30), vy: rand(-30, 10), life: .6, size: 2, color: '#c8f4ff', area: t.area });
    }
    function ignite(a, seconds = 6) {
      if (a.dead || a.hp <= 0 || a.kind === 'dummy') return;
      if (a.area === 'water') return;
      const RA = RAof(a);
      if (flagAt(RA, a.x, a.y) & (F.SHALLOW | F.DEEP)) return;
      const fresh = a.status.burn <= 0;
      a.status.burn = Math.max(a.status.burn, seconds);
      if (a !== player && a !== ally && fresh) {
        a.state = 'burning'; a.burnPhase = 'panic'; a.panicT = rand(.4, .7); a.panic = Math.random() * TAU; a.downT = 0; a.tryT = 1;
        a.bubble = { text: pick(['着火了！', '啊——好烫！', '快灭火！']), t: 1.2 };
      }
      if (a === player && fresh) notice('身上着火了！按 F 用手拍灭，或按 Ctrl + 空格就地翻滚（可能压灭），或者跳进浅水里');
    }

    /* ================= 特效 ================= */
    function particle(x, y, o) {
      if (particles.length > 900) particles.shift();
      particles.push({ x, y, z: o.z || 0, vx: o.vx || 0, vy: o.vy || 0, vz: o.vz || 0, life: o.life || .5, max: o.life || .5, size: o.size || 2, color: o.color || '#fff', glow: !!o.glow, g: o.g || 0, area: o.area || 'land', soft: !!o.soft, grow: o.grow || 0, drip: !!o.drip });
    }
    function spark(x, y, color, area) { particle(x, y, { vx: rand(-70, 70), vy: rand(-70, 40), life: rand(.15, .35), size: 1.5, color, glow: true, area }); }
    // 爆炸：近处吃冲击波；手雷还会向四周飞出破片（远一点的人只会被破片打中）
    function explosion(x, y, r, dmg, area, owner, opts = {}) {
      const RA = run[area], blastR = opts.shrapnel ? r * .6 : r;
      for (const t of [player, ally, ...enemies]) {
        if (!t || t.area !== area || t.dead || t.hp <= 0 || t.down) continue;
        const d = Math.hypot(t.x - x, t.y - y);
        if (d > blastR) continue;
        if (!rayClear(RA, x, y - 4, t.x, t.y - 6, F.SHOT)) continue;
        const f = Math.pow(1 - d / blastR, .75), low = (t.prone && t.prone.phase !== 'dive') || t.knocked || proneNow(t) ? .5 : t.stance === 'crouch' ? .85 : 1;   // 趴在 / 倒在地上：冲击波伤害减半
        const cover = blastCover(t, x, y, d);   // 自己的盾牌正对着爆炸，或者躲在别人举着的盾牌后面
        if (cover < 1) for (let k = 0; k < 5; k++) spark(t.x + Math.cos(Math.atan2(y - t.y, x - t.x)) * 8, t.y - 14, '#f0d890', t.area);
        damage(t, (dmg * f + 6) * low * cover, { kind: 'blast', owner, dir: Math.atan2(t.y - y, t.x - x) });
        if (t.kind !== 'dummy') moveActor(t, (t.x - x) / (d || 1) * 10 * f * cover, (t.y - y) / (d || 1) * 10 * f * cover);
      }
      if (opts.shrapnel) for (let i = 0; i < 32; i++) {
        const a = i / 32 * TAU + rand(-.08, .08), sp = rand(300, 360);
        bullets.push({ x: x + Math.cos(a) * 3, y: y + Math.sin(a) * 3, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, owner, team: 'x', kind: 'shrapnel', ammo: 'shrapnel', dmg: 13, life: rand(.32, .46), color: chance(.5) ? '#ffcf8a' : '#d8c8a8', area, px: x, py: y });
      }
      for (let i = 0; i < 26; i++) { const a = Math.random() * TAU, s = rand(30, 150); particle(x, y - 4, { vx: Math.cos(a) * s, vy: Math.sin(a) * s * .6 - 20, life: rand(.25, .55), size: rand(2, 5), color: chance(.5) ? '#ffcf5a' : '#ff7a2a', glow: true, area }); }
      for (let i = 0; i < 22; i++) { const a = Math.random() * TAU, s = rand(10, 60); particle(x, y - 6, { vx: Math.cos(a) * s, vy: Math.sin(a) * s * .5 - 18, life: rand(.8, 1.6), size: rand(4, 9), color: chance(.5) ? '#5a5650' : '#7a766e', area, soft: true, grow: 6 }); }
      for (let i = 0; i < 12; i++) particle(x, y - 4, { vx: rand(-90, 90), vy: rand(-140, -40), life: rand(.5, .9), size: 2, color: '#4a3a2a', g: 320, area });
      particle(x, y - 4, { life: .18, size: r * 1.1, color: '#fff4c0', glow: true, area, soft: true });
      scorches.push({ x, y, r: r * .45, area });
      if (scorches.length > 60) scorches.shift();
      const near = Math.max(0, 1 - Math.hypot(player.x - x, player.y - y) / 420);
      if (player.area === area) shake = Math.max(shake, 9 * near + 2);
      noise(x, y, 360, area);
      sound('explode', near);
    }

    // 爆炸时盾牌挡得住多少：自己的盾牌正对着爆炸点 → 只吃两成；躲在别人举着的盾牌正后方 → 只吃三成五
    function blastCover(t, x, y, d) {
      const g = shieldGuard(t);
      if (g && Math.abs(angleDiff(g.c, Math.atan2(y - t.y, x - t.x))) < g.w) return .2;
      for (const s of [player, ally, ...enemies]) {
        if (!s || s === t || s.dead || s.hp <= 0 || s.area !== t.area) continue;
        const sg = shieldGuard(s); if (!sg || sg.mode === 'back') continue;
        const sd = Math.hypot(s.x - x, s.y - y); if (sd >= d || sd < 2) continue;
        if (Math.abs(angleDiff(sg.c, Math.atan2(y - s.y, x - s.x))) > sg.w) continue;
        const ux = (s.x - x) / sd, uy = (s.y - y) / sd, along = (t.x - x) * ux + (t.y - y) * uy, perp = Math.abs((t.x - x) * uy - (t.y - y) * ux);
        if (along > sd && perp < 8 + (along - sd) * .3) return .35;
      }
      return 1;
    }
    /* ================= 子弹与射击 ================= */
    function fireBullet(a, angle, o) {
      a.recoilT = .07;
      bullets.push({ x: a.x + Math.cos(angle) * 9, y: a.y + Math.sin(angle) * 9, vx: Math.cos(angle) * o.speed, vy: Math.sin(angle) * o.speed, owner: a, team: o.team || (a === player || a === ally ? 'f' : 'e'), aimWin: o.aimWin || null, ads: !!o.ads, ammo: o.ammo, dmg: o.dmg, life: o.life || .75, color: o.color, area: a.area, px: a.x, py: a.y });
      const mz = o.sup ? 16 : 12;   // 枪口火光（装了消音器：火光小得多，从消音器前面出来）
      for (let i = 0; i < (o.sup ? 1 : 3); i++) particle(a.x + Math.cos(angle) * mz, a.y - 12 + Math.sin(angle) * mz, { vx: Math.cos(angle) * 40 + rand(-20, 20), vy: Math.sin(angle) * 40 + rand(-20, 20), life: .07, size: o.sup ? 1.2 : 2.5, color: o.flash || '#fff2a0', glow: true, area: a.area });
    }
    function tryFire(a, angle) {
      if (wmode(a) === 'shield' || wmode(a) === 'knife' || a.knocked || a.takedown) return false;   // 只拿盾牌、拿着匕首时手里没有枪；被撞倒在地上开不了枪；正在处决
      if (a.windup || time - (a.throwAt ?? -9) < .45) return false;   // 手里拿着投掷物、刚扔出去：腾不出手开枪
      if ((a.stance === 'prone' && (!proneNow(a) || a.moving)) || (a.stanceFrom === 'prone' && (a.stanceK ?? 1) < 1)) {   // 正在趴下 / 爬起来，或者趴着往前爬：两只手撑着地
        if (a === player && a.moving && noticeCd <= 0) { notice('爬的时候腾不出手开枪 · 停下来再打'); noticeCd = 2.5; }
        return false;
      }
      if (a === player && (a.downed || a.dragging || a.grenade)) return false;
      if (a === player && a.useAnim) { a.useAnim = null; notice('开枪了 · 没用完，东西还在'); return false; }
      if (a === player && a.modJob) { a.modJob = null; notice('开枪了 · 改装中断，配件还在'); return false; }
      if (a === player && a.rescue) { a.rescue = null; notice('开枪了 · 救人中断'); }
      if (a === player && a.repair) { a.repair = null; notice('开枪了 · 维修中断'); }
      if (a === player && a.bandage) cancelBandage('开枪了 · 包扎中断');
      const inv = a.inv;
      if (a.area === 'water' || a.reloadT > 0 || a.fireT > 0 || a.status.frozen > 0 || a.roll || a.vault || a.dive || a.pat) return false;   // 翻越、飞扑、拍火时两只手都占着（滑铲、跳起来时能开枪）
      if (inv.mag <= 0) { startReload(a); return false; }
      const spec = D.AMMO[inv.magType];
      const spread = ((a === player ? (a.moving ? .05 : .025) + (a.sprinting ? .06 : 0) + (a.status.tremor > 0 ? .07 : 0) : .07) + (a.status.dazed > 0 ? .14 : 0) + (wmode(a) === 'gunShield' ? .04 : 0)) * (a.ads ? .45 : 1) * (a.stance === 'crouch' ? .8 : a.stance === 'prone' ? .6 : 1) * (a.slide ? 1.6 : a.jump ? 2 : 1) * (a === player && a.mods.laser && !a.ads ? .7 : 1);   // 蹲着、趴着更稳；滑铲、跳在半空时散一些；被震懵了手抖；举着盾单手开枪稍微散一点；开镜瞄准准得多；装了镭射不开镜也准一些
      const win = a === player ? windowUnderCursor() : null;   // 准星压在敌人盾牌的观察窗上：子弹朝他打，专打窗口
      const base = win ? Math.atan2(win.y - a.y, win.x - a.x) : angle ?? a.aim;
      const sup = a === player && a.mods.sup, mag = a === player && a.ads ? MOD_SIGHTS[a.mods.sight].mag : 1;   // 开着 3 倍 / 6 倍镜：瞄得到更远的地方，子弹也打得更远
      fireBullet(a, base + rand(-spread, spread), { speed: 430, dmg: spec.damage, ammo: inv.magType, color: spec.color, flash: spec.glow, aimWin: win, ads: !!a.ads, sup, life: mag >= 6 ? 1.25 : mag >= 3 ? .95 : 0 });
      inv.rounds.pop(); syncMag(inv); a.fireT = a === player ? .12 : .2; a.shotAt = time; stats.shots += a === player ? 1 : 0;
      noise(a.x, a.y, sup ? 110 : 260, a.area, a);   // 消音器：枪声小得多（还是有“噗”的一声，近处的人听得见）
      sound(sup ? 'shotSup' : 'shot', inv.magType);
      if (inv.mag === 0) startReload(a);
      return true;
    }
    /* 弹匣：rounds 是弹匣里的子弹，数组末尾是最上面那发（最后装进去、最先打出去） */
    const inMag = (inv, t) => { let n = 0; for (const r of inv.rounds) if (r === t) n++; return n; };
    function syncMag(inv) { inv.mag = inv.rounds.length; inv.magType = inv.mag ? inv.rounds[inv.mag - 1] : inv.ammoType; }
    function magRuns(inv) { const runs = []; for (let i = inv.rounds.length - 1; i >= 0; i--) { const t = inv.rounds[i], last = runs[runs.length - 1]; if (last && last.t === t) last.n++; else runs.push({ t, n: 1 }); } return runs; }
    function loadRounds(inv, t, n) { n = Math.max(0, Math.min(Math.floor(n), MAG - inv.rounds.length, inv.ammo[t] | 0)); for (let i = 0; i < n; i++) inv.rounds.push(t); inv.ammo[t] -= n; syncMag(inv); return n; }
    function unloadRounds(inv, n) { n = Math.max(0, Math.min(Math.floor(n), inv.rounds.length)); const got = {}; for (let i = 0; i < n; i++) { const t = inv.rounds.pop(); inv.ammo[t]++; got[t] = (got[t] || 0) + 1; } syncMag(inv); return got; }
    // 换子弹种类 = 换一个新弹匣：旧弹匣里的子弹全部回到胸挂
    function switchAmmo(a, t) { const inv = a.inv; inv.ammoType = t; syncMag(inv); if (inv.rounds.some(r => r !== t)) { inv.swap = true; a.reloadT = 0; startReload(a); return true; } return false; }
    function startReload(a) {
      const inv = a.inv;
      if (a.reloadT > 0 || a.area === 'water' || a.useAnim || a.grenade) return;
      if (inv.swap && (inv.ammo[inv.ammoType] > 0 || inMag(inv, inv.ammoType) > 0)) { a.reloadT = 1.5; sound('reload'); if (a === player) tut.flags.reloaded = true; return; }
      inv.swap = false;
      if (inv.mag >= MAG) return;
      if (inv.ammo[inv.magType] <= 0) {
        const alt = D.AMMO_ORDER.find(t => inv.ammo[t] > 0);
        if (!alt) { if (a === player && noticeCd <= 0) { notice('没有备用弹药了'); noticeCd = 2; sound('empty'); } return; }
        inv.ammoType = alt;
      }
      a.reloadT = 1.5; sound('reload');
      if (a === player) tut.flags.reloaded = true;
    }
    function finishReload(a) {
      const inv = a.inv;
      if (inv.swap) { for (const t of inv.rounds) inv.ammo[t]++; inv.rounds.length = 0; inv.swap = false; }
      loadRounds(inv, inv.ammoType, MAG);   // 一键换弹：用当前选中的子弹把弹匣补满（压在最上面）
    }
    function cycleAmmo() {
      const inv = player.inv, order = D.AMMO_ORDER;
      let i = order.indexOf(inv.ammoType);
      for (let k = 1; k <= 3; k++) {
        const t = order[(i + k) % 3];
        if (inv.ammo[t] > 0 || inMag(inv, t) > 0) { inv.ammoType = t; break; }
      }
      if (switchAmmo(player, inv.ammoType)) notice('换成 ' + D.AMMO[inv.ammoType].name + ' 弹匣 · 旧子弹回到胸挂');
      else notice('当前弹种：' + D.AMMO[inv.ammoType].name);
    }
    function updateBullets(dt) {
      for (let i = bullets.length - 1; i >= 0; i--) {
        const b = bullets[i], RA = run[b.area];
        b.px = b.x; b.py = b.y;
        const steps = Math.max(1, Math.ceil(Math.hypot(b.vx, b.vy) * dt / 4));
        let dead = false;
        for (let s = 0; s < steps && !dead; s++) {
          b.x += b.vx * dt / steps; b.y += b.vy * dt / steps;
          if (flagAt(RA, b.x, b.y) & F.SHOT) { impact(b, null); dead = true; break; }
          const targets = b.team === 'e' ? [player, ally] : b.team === 'x' || b.team === 'b' ? [player, ally, ...enemies] : enemies;
          for (const t of targets) {
            if (!t || t.dead || t.hp <= 0 || t.down || t.area !== b.area) continue;
            if (b.team === 'b' && t === b.owner) continue;
            if (Math.hypot(t.x - b.x, t.y - b.y) < (t.kind === 'dummy' ? 9 : 7)) {
              if (b.kind === 'shrapnel' && ((t.prone && t.prone.phase !== 'dive') || proneNow(t)) && (b.seed ??= Math.random()) < .7) continue;   // 趴在地上：大部分破片从头顶飞过去
              if (b.kind !== 'shrapnel' && t.stance && t.stance !== 'stand' && b.owner && b.owner !== t) {   // 蹲着、趴着人矮了：远处打来的子弹有的从头顶飞过去
                const far = Math.hypot(b.owner.x - t.x, b.owner.y - t.y), miss = proneNow(t) ? (far > 70 ? .4 : .15) : t.stance === 'crouch' && far > 110 ? .15 : 0;
                if (miss && (b.seedS ??= Math.random()) < miss) continue;
              }
              if (shieldBlock(t, b)) { dead = true; break; }
              impact(b, t); dead = true; break;
            }
          }
        }
        b.life -= dt;
        if (dead || b.life <= 0) bullets.splice(i, 1);
      }
    }
    // 盾牌现在护着哪个方向（c 是朝向，w 是两侧各多大角度）：
    // 举起 = 正面；举着盾跑起来 = 挎在左臂上护住身体左侧；背在背上 = 正后方；修观察窗时立在身前
    // 拿武器的方式：gun = 双手拿 M16（盾牌背在背上）；shield = 只拿盾牌（左键肘击）；gunShield = 左手盾牌、右手 M16
    const wmode = a => a.knife ? 'knife' : a.shield?.up ? (a.shield.mode || 'gunShield') : 'gun';   // knife = 拿着战术匕首（M16 挎在背上、盾牌背在背上）
    // 盾 + 枪：开镜或刚开过枪时，要把枪架到盾牌边上瞄，盾牌往左斜，护得住身子，头不一定护得住
    const tilted = a => wmode(a) === 'gunShield' && !a.sprinting && (!!a.ads || time - (a.shotAt ?? -9) < .6);
    const lookKey = a => a === player ? 'player' : a === ally ? 'ally' : a.kind;
    const gunModel = (a, o) => a === player ? 'm4|' + a.mods.sight + (a.mods.sup ? '|S' : '') + (a.mods.laser ? '|L' : '') : o.gun;   // 你的 M16 带着装上的配件
    // 姿势：stand 站着 / crouch 蹲着（C）/ prone 趴着（Z）。stanceK：换姿势动画的进度 0 → 1（趴下、爬起来各 0.5 秒，蹲下 0.18 秒）
    const stanceOf = a => a.stance || 'stand';
    const proneNow = a => a.stance === 'prone' && (a.stanceK ?? 1) >= .95;
    const ease = k => k * k * (3 - 2 * k);
    function proneFall(a) {   // 身体趴到地上的程度 0 → 1
      const k = ease(clamp(a.stanceK ?? 1, 0, 1));
      return a.stance === 'prone' ? k : a.stanceFrom === 'prone' && (a.stanceK ?? 1) < 1 ? 1 - k : 0;
    }
    function crouchK(a) {   // 蹲下去的程度 0 → 1
      const k = clamp(a.stanceK ?? 1, 0, 1);
      if (a.stance === 'crouch') return a.stanceFrom === 'prone' ? 1 : k;
      return a.stanceFrom === 'crouch' && k < 1 && a.stance !== 'prone' ? 1 - k : 0;
    }
    // 敌人看见你的距离要乘的系数：蹲着、趴着更难被发现；已经盯上你的敌人没那么好甩掉；在动比不动容易被看到
    function stealthK(t, e) {
      const st = stanceOf(t); if (st === 'stand') return 1;
      const locked = !!e && e.state === 'combat' && e.target === t;
      return (st === 'prone' ? (locked ? .75 : .45) : (locked ? .9 : .7)) + (t.moving ? .08 : 0);
    }
    function tickStance(a, dt) {
      if (a.area === 'water' || a.down || a.downed || a.dead) { a.stance = 'stand'; a.stanceFrom = null; a.stanceK = 1; return; }
      if ((a.stanceK ?? 1) < 1) a.stanceK = Math.min(1, (a.stanceK || 0) + dt / (a.stance === 'prone' || a.stanceFrom === 'prone' ? .5 : .18));
      if (a.stance === 'prone' && a.shield?.up) { a.shield.up = false; a.shield.flashT = 0; }   // 趴下时盾牌背到背上
    }
    // 盾牌上观察窗的中心（盾牌上部，约 5×4 大小）
    const moveBusy = a => !!(a.roll || a.slide || a.dive || a.vault);   // 翻滚、滑铲、飞扑、翻越：身子在动作里，别的都做不了
    const MOVE_CODES = ['KeyW', 'KeyA', 'KeyS', 'KeyD', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'];
    const anyMoveKey = () => MOVE_CODES.some(k => keys.has(k)) || Math.hypot(touch.x, touch.y) > .1;
    const throwMax = a => a.stance === 'prone' ? 110 : a.stance === 'crouch' ? 150 : 175;   // 趴着、蹲着扔不远
    const onIce = a => a.area === 'land' ? frosts.find(f => f.area === a.area && f.t < f.dur && Math.hypot(a.x - f.x, (a.y - f.y) / .62) < f.r) : null;
    const shieldWindowAt = (a, g) => ({ x: a.x + Math.cos(a.aim) * (g.mode === 'tilt' ? 6.5 : 8), y: a.y - 20 + Math.max(0, Math.sin(a.aim)) * 4 + (g.mode === 'tilt' ? 3 : 0) + crouchK(a) * 2 });
    // 准星（鼠标）压在哪个敌人盾牌的观察窗上
    function windowUnderCursor() {
      if (!mouse.inside) return null;
      for (const e of enemies) {
        if (e.dead || e.hp <= 0 || e.area !== player.area || !e.shield?.up) continue;
        const g = shieldGuard(e); if (!g || (g.mode !== 'front' && g.mode !== 'tilt')) continue;
        const w = shieldWindowAt(e, g);
        if (Math.abs(mouse.wx - w.x) < 4 && Math.abs(mouse.wy - w.y) < 3.5) return e;
      }
      return null;
    }
    function shieldGuard(t) {
      const s = t.shield;
      if (!s || t.dead || t.down || t.downed || t.knocked || t.prone || t.stance === 'prone' || t.state === 'burning' || t.area === 'water') return null;
      if (t.repair?.part === 'window') return { c: t.aim, w: .9, mode: 'plant' };
      if (s.up && (t.sprinting || t.slide)) return { c: (t.face < 0 ? 1 : -1) * Math.PI / 2, w: 1, mode: 'carry' };   // 跑起来、滑铲时盾牌挎在左臂上，挡不了正面   // 朝右跑时左手在北边（画面上方），朝左跑时在南边
      if (s.up && (s.mode || 'gunShield') === 'shield') return { c: t.aim, w: 1.3, mode: 'front' };   // 只拿盾牌：两只手都在盾牌后面，挡得更宽
      if (s.up) return tilted(t) ? { c: t.aim, w: 1.1, mode: 'tilt' } : { c: t.aim, w: 1.15, mode: 'front' };
      return { c: t.aim + Math.PI, w: .6, mode: 'back' };
    }
    // 子弹打在盾牌上：盾身（芳纶板）打不穿，只留下弹坑；约五分之一打在观察窗上，窗碎了（或正在换窗片）那里就挡不住
    function shieldBlock(t, b) {
      const s = t.shield, g = shieldGuard(t);
      if (!g || b.owner === t) return false;
      if (Math.abs(angleDiff(g.c, Math.atan2(-b.vy, -b.vx))) > g.w) return false;
      if (g.mode === 'tilt' && (b.seedH ??= Math.random()) < (t.stance === 'crouch' ? .15 : .3)) { b.part = 'helmet'; return false; }   // 盾牌斜着：有的子弹从盾牌上沿擦过去，打在头上（蹲在盾牌后面头低一些）
      const hx = t.x + Math.cos(g.c) * 8, hy = t.y - 14;
      if (b.seedW === undefined) b.seedW = Math.random();
      if (b.seedW < (b.aimWin === t ? (b.ads ? .9 : .45) : .2)) {   // 开镜把准星压在观察窗上打，大多打在窗上
        if (s.window <= 0 || g.mode === 'plant') { if (t === player && noticeCd <= 0) { notice(g.mode === 'plant' ? '窗片还没装好，子弹从窗口钻了进来！' : '子弹从打碎的观察窗钻了进来！'); noticeCd = 2; } b.part = 'face'; return false; }
        s.window = Math.max(0, s.window - b.dmg);
        for (let k = 0; k < 4; k++) spark(hx, hy - 6, '#d8f4ff', t.area);
        if (s.window <= 0) { if (t === player) notice('观察窗被打碎了！窗口空了，打到那里的子弹会直接穿过来 · 盾牌照样能用'); sound('glass'); for (let k = 0; k < 10; k++) particle(hx, hy - 6, { vx: rand(-40, 40), vy: rand(-50, 0), life: .5, size: 1.5, color: '#cfeef8', g: 260, area: t.area }); }
        else sound('shieldHit', 1);
      } else {
        (s.holes ||= []).push({ u: rand(.1, .9), v: chance(.25) ? rand(.04, .14) : rand(.42, .96) });   // 弹坑：避开观察窗
        if (s.holes.length > 16) s.holes.shift();
        for (let k = 0; k < 4; k++) spark(hx, hy, '#f0d890', t.area);
        sound('shieldHit');
      }
      if (t === player) { tut.shieldBlocks = (tut.shieldBlocks || 0) + 1; shake = Math.max(shake, 1.5); }
      return true;
    }
    function impact(b, t) {
      const ang = Math.atan2(b.vy, b.vx);
      if (b.team === 'b' && t && t !== player && t !== ally && t.kind !== 'dummy' && !t.dead) {
        t.bubble = { text: pick(['别开枪！是自己人！', '你打到我了！']), t: 1.4 };
        if (t.status.blind > 0 && t.status.dazed > 0 && b.owner && b.owner !== t && !b.owner.dead) { t.infight = b.owner; t.bubble = { text: pick(['谁打我？！我还手了！', '打我？！吃我一梭子！']), t: 1.4 }; }   // 内讧
      }
      if (t) {
        damage(t, b.dmg, { kind: b.kind || 'bullet', owner: b.owner, ammo: b.ammo, dir: ang, part: b.part });
        if (b.ammo === 'incendiary' && t.kind !== 'dummy' && !t.dead) { t.status.scorch = 3; t.status.scorchBy = b.owner; }
        if (b.ammo === 'freeze' && t.kind !== 'dummy' && !t.dead) { t.status.chill = 3; t.status.frost = 3; t.status.frostBy = b.owner; }
        for (let i = 0; i < 3; i++) spark(b.x, b.y - 12, t.kind === 'dummy' ? '#e8d8a0' : b.team === 'e' ? '#ffd0b0' : '#fff', b.area);
      } else {
        for (let i = 0; i < 4; i++) spark(b.x - Math.cos(ang) * 2, b.y - 10, b.ammo === 'freeze' ? '#c8f4ff' : b.ammo === 'incendiary' ? '#ffa040' : '#f8e8b0', b.area);
        if (b.ammo === 'incendiary' && b.area === 'land') {
          const tr = treeNear(b.x, b.y, 9);
          if (tr && chance(.3)) igniteTree(tr);
        }
      }
    }

    /* ================= 投掷物 ================= */
    function throwItem(a, type, tx, ty) {
      const inv = a.inv;
      if (!type || inv.throws[type] <= 0 || a.area === 'water' || a.status.frozen > 0) return false;
      if (a.windup) return false;
      inv.throws[type]--;
      if (a === player) launch(a, type, tx, ty); else windup(a, type, tx, ty);
      if (a === player) { tut.flags['threw_' + type] = true; }
      return true;
    }
    // 林栎和敌人扔投掷物：先攥在手里拔掉拉环（约 0.4 秒，这时腾不出手开枪），再甩出去
    function windup(a, type, tx, ty) {
      a.windup = { type, tx, ty, t: .4 }; a.grenade = { t: type, lever: false, leverT: 0 };
      a.aim = Math.atan2(ty - a.y, tx - a.x); a.face = Math.cos(a.aim) < 0 ? -1 : 1; a.burst = 0; a.moving = false;
    }
    function tickWindup(a, dt) {
      const w = a.windup; if (!w) return false;
      if (a.dead || a.down || a.knocked || a.hp <= 0) { a.windup = null; a.grenade = null; return false; }
      w.t -= dt; a.moving = false;
      a.aim = lerp(a.aim, a.aim + angleDiff(a.aim, Math.atan2(w.ty - a.y, w.tx - a.x)), Math.min(1, dt * 10)); a.face = Math.cos(a.aim) < 0 ? -1 : 1;
      if (w.t <= 0) { a.windup = null; a.grenade = null; launch(a, w.type, w.tx, w.ty); }
      return true;
    }
    const FUSE = t => D.THROWS[t]?.fuse || 0;   // 有引信的：手雷 3 秒，闪光震撼弹 1.5 秒
    function launch(a, type, tx, ty, fuse) {
      const shaky = a.status?.dazed > 0 && Math.hypot(tx - a.x, ty - a.y) > 6 ? Math.min(1, a.status.dazed / 3) : 0;   // 被震懵了手抖，扔不准
      if (shaky) { const r = rand(.4, 1) * 48 * shaky, q = Math.random() * TAU; tx += Math.cos(q) * r; ty += Math.sin(q) * r; }
      const dx = tx - a.x, dy = ty - a.y, d = Math.hypot(dx, dy) || 1, L = Math.min(d, throwMax(a));
      const ex = a.x + dx / d * L, ey = a.y + dy / d * L;
      const T = .42 + L / 520, g = 520, z0 = 14;
      a.throwAt = time; a.throwAng = Math.atan2(dy, dx);
      grenades.push({ type, owner: a, tx: ex, ty: ey, x: a.x, y: a.y, z: z0, vx: (ex - a.x) / T, vy: (ey - a.y) / T, vz: g * T / 2 - z0 / T, g, t: 0, fuse: FUSE(type) ? (fuse ?? FUSE(type)) : 0, landed: false, area: a.area, spin: 0 });
      sound('throw');
    }
    function updateGrenades(dt) {
      for (let i = grenades.length - 1; i >= 0; i--) {
        const gr = grenades[i], RA = run[gr.area];
        gr.t += dt; gr.spin += dt * (gr.landed ? 2 : 14);
        if (gr.type === 'smoke' && chance(dt * 30)) particle(gr.x, gr.y - gr.z - 2, { vx: rand(-8, 8), vy: rand(-14, -4), life: rand(.6, 1.2), size: rand(2, 4), color: '#e2e6e0', area: gr.area, soft: true, grow: 4 });   // 扔出去就一路冒烟
        const nx = gr.x + gr.vx * dt, ny = gr.y + gr.vy * dt;
        if (flagAt(RA, nx, gr.y) & F.SHOT) gr.vx *= -.35; else gr.x = nx;
        if (flagAt(RA, gr.x, ny) & F.SHOT) gr.vy *= -.35; else gr.y = ny;
        gr.vz -= gr.g * dt; gr.z += gr.vz * dt;
        if (gr.z <= 0) {
          gr.z = 0;
          if (flagAt(RA, gr.x, gr.y) & F.DEEP && !FUSE(gr.type)) { for (let k = 0; k < 8; k++) particle(gr.x, gr.y, { vx: rand(-30, 30), vy: rand(-50, -10), life: .4, size: 2, color: '#cfe8ec', area: gr.area }); grenades.splice(i, 1); if (gr.owner === player) notice('投掷物掉进水里了'); continue; }
          if (!gr.landed) {
            gr.landed = true;
            const hostile = gr.owner !== player && gr.owner !== ally;
            if (hostile && gr.area === player.area && Math.hypot(gr.x - player.x, gr.y - player.y) < 110) {
              const warn = { frag: '⚠ 手雷！快跑开！', flashbang: '⚠ 闪光震撼弹！快躲到墙后面！', molotov: '⚠ 燃烧瓶！别站在火里！', chlorine: '⚠ 氯气弹！戴上面具，或者赶紧跑出来！', freezeNade: '⚠ 液氮冰冻弹！快躲开！', ammoniaNade: '⚠ 氨气弹！捂住口鼻跑出来！' }[gr.type];
              if (warn) notice(warn);
              if (warn && ally && !ally.down && ally.area === gr.area) ally.bubble = { text: gr.type === 'frag' ? '手雷！快躲开！' : gr.type === 'flashbang' ? '震撼弹！捂耳朵！' : '小心脚下！', t: 1.4 };
            }
            if (!FUSE(gr.type)) { land(gr); grenades.splice(i, 1); continue; }
            sound('clink');
          }
          if (Math.abs(gr.vz) > 50) gr.vz = -gr.vz * .3; else gr.vz = 0;
          gr.vx *= Math.pow(.02, dt); gr.vy *= Math.pow(.02, dt);
        }
        if (FUSE(gr.type) && gr.t >= gr.fuse) {
          if (gr.type === 'frag') explosion(gr.x, gr.y, D.THROWS.frag.radius, D.THROWS.frag.damage, gr.area, gr.owner, { shrapnel: true });
          else flashBang(gr.x, gr.y, gr.area, gr.owner);
          grenades.splice(i, 1);
        }
      }
    }
    // 闪光震撼弹：镁粉在密闭的小铁罐里一瞬间烧完，罐里的空气被急剧加热、猛烈膨胀，从小孔冲出去——“砰”的一声巨响，光不算强。
    // 范围内的人耳鸣、短暂听不见、手抖（开枪和投掷不稳）、用东西变慢；隔着墙会轻很多；状态过了就好。没有破片，不伤血。
    function flashBang(x, y, area, owner) {
      const T = D.THROWS.flashbang, RA = run[area];
      const near = player.area === area ? Math.max(0, 1 - Math.hypot(player.x - x, player.y - y) / 420) : 0;
      sound('bang', near);
      for (const t of [player, ally, ...enemies]) {
        if (!t || t.area !== area || t.dead || t.hp <= 0 || t.kind === 'dummy') continue;
        const d = Math.hypot(t.x - x, t.y - y);
        if (d > T.radius) continue;
        const open = rayClear(RA, x, y - 4, t.x, t.y - 6, F.SHOT);
        if (!open && d > T.radius * .5) continue;
        const dur = T.daze * (1 - d / T.radius * .6) * (open ? 1 : .4);
        t.status.dazed = Math.max(t.status.dazed || 0, dur);
        if (t === player) {
          flashT = Math.max(flashT, open ? .34 * (1 - d / T.radius) + .08 : .04);
          hooks.deafen && hooks.deafen(dur);
          notice('耳鸣…暂时听不见了 · 手在抖：开枪和投掷不稳，用东西变慢（约 ' + Math.ceil(dur) + ' 秒）');
        } else if (t === ally) { if (!t.down) t.bubble = { text: pick(['耳朵嗡嗡的…', '什么？我听不见！']), t: 1.6 }; }
        else {
          t.status.flinch = Math.min(1.4, dur * .3);
          if (open) t.status.blind = Math.max(t.status.blind || 0, dur * .7);   // 看得见它的人眼前一白
          t.bubble = { text: pick(['啊！我的耳朵！', '什么都听不见了！', '眼前一白…']), t: 1.4 };
          if (owner && !t.target && (owner === player || owner === ally)) { t.target = owner; t.lastSeen = { x, y }; }
        }
      }
      particle(x, y - 4, { life: .14, size: 40, color: '#ffffff', glow: true, area, soft: true });
      for (let i = 0; i < 16; i++) { const a = Math.random() * TAU, sp = rand(40, 140); particle(x, y - 4, { vx: Math.cos(a) * sp, vy: Math.sin(a) * sp * .6 - 10, life: rand(.15, .35), size: rand(1.5, 3), color: chance(.5) ? '#ffffff' : '#fff6d0', glow: true, area }); }
      for (let i = 0; i < 12; i++) { const a = Math.random() * TAU, sp = rand(8, 40); particle(x, y - 5, { vx: Math.cos(a) * sp, vy: Math.sin(a) * sp * .5 - 14, life: rand(.8, 1.5), size: rand(3, 7), color: '#d0d2ce', area, soft: true, grow: 5 }); }   // 一小团白烟：氧化镁
      if (player.area === area) shake = Math.max(shake, 5 * near + 1);
      noise(x, y, 380, area);
    }
    function land(gr) {
      const { x, y, area } = gr;
      if (gr.type === 'smoke') { clouds.push(cloud('smoke', x, y, D.THROWS.smoke.radius, D.THROWS.smoke.duration, area)); sound('hiss'); }
      else if (gr.type === 'chlorine') { clouds.push(cloud('chlorine', x, y, D.THROWS.chlorine.radius, D.THROWS.chlorine.duration, area)); sound('hiss'); }
      else if (gr.type === 'ammoniaNade') { clouds.push(cloud('ammonia', x, y, D.THROWS.ammoniaNade.radius, D.THROWS.ammoniaNade.duration, area)); sound('hiss'); }
      else if (gr.type === 'molotov') {
        fires.push({ x, y, r: 4, maxR: D.THROWS.molotov.radius, t: 0, dur: D.THROWS.molotov.duration, area });
        for (let k = 0; k < 14; k++) particle(x, y - 2, { vx: rand(-60, 60), vy: rand(-80, -10), life: .5, size: 1.5, color: '#b8e0c8', g: 260, area });
        sound('glass'); noise(x, y, 160, area);
      } else if (gr.type === 'freezeNade') {
        // 液氮（−196 °C）泼到地上：一下子气化吸热，把地面冻成一片冰面（约 10 秒）。范围里的人冷得一激灵、僵住一下；
        // 站在冰面上持续冻伤掉血，生命掉到 50 就被冻住 5 秒（冻住时还在冰面上就接着掉血）；你按住方向键能挣开得快一些，敌人只能等冰化开
        const T = D.THROWS.freezeNade, r = T.radius;
        for (const t of [player, ally, ...enemies]) {
          if (!t || t.area !== area || t.dead || t.hp <= 0 || t.kind === 'dummy') continue;
          const d = Math.hypot(t.x - x, t.y - y);
          if (d > r || !rayClear(run[area], x, y - 4, t.x, t.y - 6, F.SHOT)) continue;
          const friendly = t === player || t === ally;
          if (!(t.status.frozen > T.shock)) { t.status.frozen = T.shock; t.status.iceLock = false; }
          if (t.status.burn > 0) { t.status.burn = 0; if (!friendly) { t.state = 'combat'; t.burnPhase = null; } }
          if (!friendly && gr.owner && !t.target) { t.target = gr.owner; t.lastSeen = { x: gr.owner.x, y: gr.owner.y }; }
        }
        frosts.push({ x, y, r, t: 0, dur: T.duration, area, owner: gr.owner });
        for (const f of fires) if (f.area === area && Math.hypot(f.x - x, f.y - y) < r + f.r) f.t = Math.max(f.t, f.dur - .3);
        for (let k = 0; k < 40; k++) { const a = Math.random() * TAU, s = rand(20, 120); particle(x, y - 4, { vx: Math.cos(a) * s, vy: Math.sin(a) * s * .6, life: rand(.4, 1), size: rand(2, 4), color: chance(.5) ? '#ffffff' : '#a8f0ff', area, soft: true }); }
        sound('freeze');
      }
    }
    function cloud(kind, x, y, maxR, dur, area) {
      const puffs = Array.from({ length: kind === 'smoke' ? 26 : 18 }, () => ({ a: Math.random() * TAU, d: Math.sqrt(Math.random()), s: rand(.45, .8), ph: rand(0, 6) }));
      return { kind, x, y, r: 6, maxR, t: 0, dur, area, puffs, fade: 0, vx: rand(-3, 3), vy: rand(-3, 3) };
    }
    function updateClouds(dt) {
      for (let i = clouds.length - 1; i >= 0; i--) {
        const c = clouds[i];
        c.t += dt; c.r = Math.min(c.maxR, c.r + c.maxR * dt / 1.6);
        c.x += c.vx * dt; c.y += c.vy * dt;
        if (c.t > c.dur) c.fade = Math.min(1, (c.t - c.dur) / 2);
        if (c.fade >= 1) clouds.splice(i, 1);
      }
    }

    /* ================= 火焰与树 ================= */
    const treesLand = run.land.trees;
    function treeNear(x, y, r) { let best = null, bd = r; for (const t of treesLand) { if (Math.abs(t.x - x) > r || Math.abs(t.y - y) > r) continue; const d = Math.hypot(t.x - x, t.y - y); if (d < bd) { bd = d; best = t; } } return best; }
    function igniteTree(t, gen = 0) { if (t.state !== 0 || burningTrees.length >= 24) return; t.state = 1; t.burn = 0; t.spreadT = 1; t.gen = gen; burningTrees.push(t); sound('ignite'); }
    function updateFires(dt) {
      for (let i = fires.length - 1; i >= 0; i--) {
        const f = fires[i];
        f.t += dt; f.r = Math.min(f.maxR, f.r + f.maxR * dt / .35);
        const live = f.t < f.dur;
        if (live) {
          const n = Math.ceil(f.r * f.r / 260 * dt * 30);
          for (let k = 0; k < n; k++) { const a = Math.random() * TAU, d = Math.sqrt(Math.random()) * f.r; flame(f.x + Math.cos(a) * d, f.y + Math.sin(a) * d * .7, f.area, 1); }
          for (const t of [player, ally, ...enemies]) {
            if (!t || t.area !== f.area || t.dead || t.hp <= 0 || t.kind === 'dummy') continue;
            if (Math.hypot((t.x - f.x), (t.y - f.y) / .7) < f.r) { ignite(t, t === player || t === ally ? 3 : 6); damage(t, 9 * dt, { kind: 'fire' }); }
          }
          if (f.area === 'land' && !f.lit) { f.lit = true; for (const tr of treesLand) if (tr.state === 0 && Math.abs(tr.x - f.x) < f.maxR && Math.abs(tr.y - f.y) < f.maxR && Math.hypot(tr.x - f.x, tr.y - f.y) < f.maxR * .65) igniteTree(tr, 0); }
        }
        if (f.t > f.dur + .6) { scorches.push({ x: f.x, y: f.y, r: f.maxR * .8, area: f.area }); if (scorches.length > 60) scorches.shift(); fires.splice(i, 1); }
      }
      for (let i = frosts.length - 1; i >= 0; i--) {
        const f = frosts[i]; f.t += dt;
        if (f.t < f.dur - 1 && chance(dt * 5)) { const q = Math.random() * TAU, rr = Math.sqrt(Math.random()) * f.r * .85; particle(f.x + Math.cos(q) * rr, f.y + Math.sin(q) * rr * .62, { vx: rand(-4, 4), vy: rand(-7, -2), life: rand(.9, 1.5), size: rand(3, 6), color: '#eef9ff', area: f.area, soft: true, grow: 4 }); }   // 冰面上冒着冷气
        if (f.t > f.dur) frosts.splice(i, 1);
      }
      for (let i = burningTrees.length - 1; i >= 0; i--) {
        const t = burningTrees[i];
        t.burn += dt; t.spreadT -= dt;
        const h = t.spr.wh, w = t.spr.ww;
        const k = t.burn < 8 ? 2 : 1;
        for (let n = 0; n < k; n++) flame(t.x + rand(-w * .32, w * .32), t.y - rand(6, h * (t.burn < 7 ? .8 : .35)), 'land', 1.3);
        if (chance(dt * 6)) particle(t.x + rand(-8, 8), t.y - h * .7, { vx: rand(-8, 8), vy: rand(-26, -12), life: rand(1, 2), size: rand(4, 8), color: '#4a4642', area: 'land', soft: true, grow: 5 });
        for (const a of [player, ally, ...enemies]) if (a && a.area === 'land' && !a.dead && a.hp > 0 && a.kind !== 'dummy' && Math.hypot(a.x - t.x, a.y - t.y) < 14) ignite(a, a === player || a === ally ? 3 : 6);
        if (t.spreadT <= 0 && t.burn < 6) {
          t.spreadT = 1;
          const p = .07 * Math.pow(.5, t.gen || 0);
          for (const o of treesLand) if (o.state === 0 && Math.abs(o.x - t.x) < 36 && Math.abs(o.y - t.y) < 36 && Math.hypot(o.x - t.x, o.y - t.y) < 36 && chance(p)) igniteTree(o, (t.gen || 0) + 1);
        }
        if (t.burn >= 10) {
          t.state = 2; burningTrees.splice(i, 1);
          if (charcoalCount < 14 && chance(.5)) { charcoalCount++; makeContainer({ kind: 'charcoal', x: Math.round(t.x + rand(-6, 6)), y: Math.round(t.y + 8), area: 'land', name: '木炭' }, { carbon: 1 + (chance(.3) ? 1 : 0) }); }
        }
      }
    }
    function flame(x, y, area, s = 1) {
      particle(x, y, { vx: rand(-8, 8), vy: rand(-46, -22) * s, life: rand(.25, .55), size: rand(2, 3.5) * s, color: chance(.35) ? '#ffe070' : chance(.5) ? '#ff9a30' : '#ff5a20', glow: true, area });
    }

    /* ================= 状态 ================= */
    const staminaLocked = a => a.status.energy > 0 || a.status.adrenaline > 0;
    function speedMod(a) {
      const st = a.status, RA = RAof(a);
      let m = 1;
      if (st.ammonia > 0) m *= a === player || a === ally ? .65 : .6;
      if (st.frost > 0) m *= .55; else if (st.chill > 0) m *= .75;
      if (st.adrenaline > 0) m *= 1.15;
      if (a !== player && a.shield?.up) m *= wmode(a) === 'shield' ? .8 : .72;
      if (a.stance === 'crouch') m *= .55;
      else if (a.stance === 'prone') m *= (a.stanceK ?? 1) >= 1 ? .3 : 0;
      else if (a.stanceFrom === 'prone' && (a.stanceK ?? 1) < 1) m = 0;
      if (a.area === 'land' && (flagAt(RA, a.x, a.y) & F.SHALLOW)) m *= .72;
      if (onIce(a)) m *= .55;
      if (st.rime > 0) m *= 1 - .35 * st.rime;   // 身上结了霜：越来越僵、走不动
      return m;
    }
    function tickStatus(a, dt) {
      const st = a.status;
      const wasLocked = !!st.iceLock;   // 使劲挣的时候 frozen 可能在上一帧就减到 0 以下了：只看冰壳还在不在
      for (const k of ['chill', 'frozen', 'ammonia', 'adrenaline', 'energy', 'hydrate', 'tremor', 'rollCd', 'dazed', 'flinch', 'blind', 'thawGrace']) if (st[k] > 0) st[k] -= dt;
      if (wasLocked && !(st.frozen > 0)) {   // 冰壳化开了：2.5 秒内不会再被冻住，赶紧走出冰面
        st.iceLock = false; st.thawGrace = 2.5; st.rime = .35;
        for (let k = 0; k < 14; k++) particle(a.x + rand(-7, 7), a.y - rand(2, 26), { vx: rand(-45, 45), vy: rand(-50, 0), life: rand(.35, .7), size: rand(1.5, 2.5), color: chance(.5) ? '#ffffff' : '#a8e8ff', g: 220, area: a.area });
        if (a === player) { notice('冰壳碎了！快走出冰面'); sound('glass'); } else if (a === ally) a.bubble = { text: '化开了…冻死我了', t: 1.4 };
      }
      if (st.smoulder > 0) { st.smoulder -= dt; if (chance(dt * 14)) particle(a.x + rand(-5, 5), a.y - rand(6, 20), { vx: rand(-4, 4), vy: rand(-22, -10), life: .9, size: rand(2, 3.5), color: '#9a968e', area: a.area, soft: true, grow: 3 }); }   // 火灭了，身上还冒着烟
      if (st.chill <= 0) st.chillN = 0;
      if (st.scorch > 0) {
        st.scorch -= dt; damage(a, 6 * dt, { kind: 'dot', owner: st.scorchBy, ammo: 'incendiary' });
        if (chance(dt * 16)) particle(a.x + rand(-4, 4), a.y - rand(6, 20), { vx: rand(-6, 6), vy: rand(-32, -14), life: .4, size: 1.5, color: chance(.5) ? '#ff9a30' : '#ffd060', glow: true, area: a.area });
      }
      if (st.frost > 0) {
        st.frost -= dt; damage(a, 4 * dt, { kind: 'dot', owner: st.frostBy, ammo: 'freeze' });
        if (chance(dt * 12)) particle(a.x + rand(-5, 5), a.y - rand(4, 22), { vx: rand(-4, 4), vy: rand(4, 14), life: .6, size: 1.5, color: chance(.5) ? '#d8f8ff' : '#8ad8f0', area: a.area });
      }
      if (st.burn > 0) {
        st.burn -= dt;
        const RA = RAof(a);
        if (flagAt(RA, a.x, a.y) & (F.SHALLOW | F.DEEP)) { st.burn = 0; for (let k = 0; k < 8; k++) particle(a.x, a.y - 10, { vx: rand(-10, 10), vy: rand(-30, -10), life: .8, size: 4, color: '#e8eef0', area: a.area, soft: true }); if (a === player) notice('火被水扑灭了'); }
        else {
          damage(a, (a === player || a === ally ? 6 : 7) * dt, { kind: 'fire' });
          const flat = (a.state === 'burning' && a.burnPhase === 'down') || a.downed || a.down;   // 躺在地上时火苗贴着地面、沿身体铺开
          if (chance(dt * 30 * (a.pat ? 1 - .8 * a.pat.t / a.pat.dur : 1))) flame(a.x + rand(flat ? -11 : -4, flat ? 11 : 4), a.y - rand(flat ? 1 : 4, flat ? 8 : 20), a.area, a.pat ? .7 : .9);   // 拍火的时候火苗一点点变小
          if (chance(dt * 2.5)) a.hit = Math.max(a.hit, .1);   // 偶尔烫得一抖（不再一直闪白）
        }
        if (st.burn <= 0 && a.state === 'burning' && a.burnPhase !== 'getup') { a.getupT = a.burnPhase === 'down' ? .45 : .05; a.burnPhase = 'getup'; }
      }
      const ice = a.kind !== 'dummy' && !(a.jump || a.vault || a.dive) && onIce(a);   // 跳在半空、翻越、飞扑时脚不沾冰
      if (ice) {
        const T = D.THROWS.freezeNade;
        st.iceT = (st.iceT || 0) + dt;
        if (st.burn > 0) { st.burn = 0; if (a.state === 'burning' && a.burnPhase !== 'getup') { a.getupT = .45; a.burnPhase = 'getup'; } }
        if (a === player && !ice.told) { ice.told = true; notice('踩在液氮冻成的冰面上！一直冻伤掉血，生命掉到 ' + T.freezeAt + ' 会被冻住 · 快走出去（也可以跳过去）'); }
        damage(a, T.dps * dt, { kind: 'dot', owner: ice.owner, ammo: 'freeze', why: '被冻伤倒下' });
        if (chance(dt * 10)) particle(a.x + rand(-5, 5), a.y - rand(2, 16), { vx: rand(-4, 4), vy: rand(-10, 4), life: .6, size: 1.5, color: chance(.5) ? '#e8fbff' : '#9adcf0', area: a.area });
        // 结霜：身体表面从脚往上慢慢结一层偏白的冰，冻伤越重结得越高（生命还在 50 以上时最多结到九成；掉到 50 就结满全身、冻住）
        if (!(st.frozen > 0 && st.iceLock)) {
          const tgt = a.hp <= T.freezeAt ? 1 : Math.min(.9, .1 + (1 - (a.hp - T.freezeAt) / Math.max(1, (a.maxHp || 100) - T.freezeAt)) * .8);
          if ((st.rime || 0) < tgt) st.rime = Math.min(tgt, (st.rime || 0) + dt * (a.hp <= T.freezeAt ? 1.4 : .5));
        }
        if (a.hp > 0 && !a.dead && !a.down && !a.downed && st.rime >= 1 && !(st.frozen > 0) && st.iceT >= .6 && !(st.thawGrace > 0)) freezeSolid(a);
      } else { st.iceT = 0; if (st.rime > 0 && !(st.frozen > 0 && st.iceLock)) st.rime = Math.max(0, st.rime - dt * .35); }   // 走出冰面：霜慢慢化掉
      if (st.heals.length) {
        for (const h of st.heals) { a.hp = Math.min(a.maxHp, a.hp + h.rate * dt); h.t -= dt; }
        st.heals = st.heals.filter(h => h.t > 0);
      }
      const gas = inCloud(a, 'chlorine');
      if (gas) {
        const mask = wearsMask(a) ? .05 : 1;
        damage(a, D.THROWS.chlorine.dps * dt * mask, { kind: 'gas' });
        st.gasT = .6;
        if (a === player && noticeCd <= 0) { notice(mask < 1 ? '防毒面具挡住了氯气' : a.inv.tools.gasmask ? '吸入氯气！按 Q 戴上防毒面具，或者快离开黄绿色的烟' : '吸入氯气！快离开黄绿色的烟'); noticeCd = 3; }
        if (chance(dt * 3)) a.bubble = a === player ? null : { text: '咳咳…', t: .8 };
      } else st.gasT = Math.max(0, st.gasT - dt);
      if (inCloud(a, 'ammonia')) {
        if (st.ammonia <= 0 && a.stamina != null && !staminaLocked(a)) a.stamina = Math.max(0, a.stamina - (wearsMask(a) ? 2 : 20));
        st.ammonia = Math.max(st.ammonia, 1.5);
        if (a === player && noticeCd <= 0) { notice(wearsMask(a) ? '防毒面具过滤了氨气' : (a.inv.tools.gasmask ? '氨气呛人 · 按 Q 戴上防毒面具！' : '氨气呛人 · 体力在下降，跑不快了')); noticeCd = 3; }
      }
    }
    function nearestFriendly(e) {
      const list = [player, ally].filter(t => t && !t.down && t.hp > 0 && t.area === e.area);
      list.sort((a, b) => dist(a, e) - dist(b, e));
      return list[0] || null;
    }

    /* ================= 玩家 ================= */
    function cancelBandage(msg) {
      const p = player; if (!p.bandage) return;
      p.status.heals = p.status.heals.filter(h => !h.bandage); p.bandage = null;
      if (msg) notice(msg);
    }
    // 护甲维修：每 1 点护甲耐久用掉维修包 1 点耐久，每秒修 25 点
    const armorMissing = (a, part) => { const m = D.ARMOR_MAX[part] - (a.armor[part][0] || 0); return m < .05 ? 0 : m; };
    function startRepair(part) {
      const p = player, inv = p.inv;
      if (p.area === 'water') { notice('水下修不了护甲'); return false; }
      if (!kitPts(inv, 'armorkit')) { notice('没有护甲维修包 · 可以在工作台用芳纶纤维合成'); sound('denied'); return false; }
      const parts = part === 'all' ? ['vest', 'helmet'] : [part];
      if (!parts.some(q => armorMissing(p, q) > 0)) { notice(part === 'helmet' ? '头盔是满的' : part === 'vest' ? '护甲是满的' : '头盔和护甲都是满的'); return false; }
      p.bandage = null; p.repair = { part, t: 0 };
      notice('开始维修' + (part === 'helmet' ? '头盔' : part === 'vest' ? '护甲' : '护甲和头盔') + ' · 开枪或翻滚会中断');
      sound('craft');
      return true;
    }
    // 修观察窗：把盾牌立在身前，拧开窗框、换上新的聚碳酸酯窗片，每秒 10 点
    function startGlassRepair() {
      const p = player, s = p.shield;
      if (!s) { notice('这次没带盾牌，用不上观察窗修复包'); sound('denied'); return false; }
      if (p.area === 'water') { notice('水下修不了观察窗'); return false; }
      if (!kitPts(p.inv, 'glasskit')) { notice('没有观察窗修复包 · 可以在工作台用聚碳酸酯板合成'); sound('denied'); return false; }
      if (D.SHIELD.window - s.window < .05) { notice('观察窗是好的，不用修'); return false; }
      if (p.bandage) cancelBandage();
      p.repair = { part: 'window', t: 0 }; s.up = false; s.flashT = 0;
      notice('把盾牌立在身前，拧开窗框换窗片 · 开枪、翻滚、换武器或趴下会中断'); sound('clink');
      return true;
    }
    // 使用动画：电解质水拧开瓶盖喝、能量饮料拉开拉环喝、急救包打开后先打一针、肾上腺素拔帽对准大腿按 3 秒
    const USE_TIME = { electrolyte: 1.8, energy: 1.6, medkit: 1.4, adrenaline: 4.2 };
    const slowK = a => a.status.dazed > 0 ? 1.6 : 1;   // 被震懵了：手抖，用东西要多花六成时间
    const USE_TEXT = { electrolyte: '拧开瓶盖喝电解质水', energy: '拉开拉环喝能量饮料', medkit: '打开急救包，先打一针', adrenaline: '拔掉安全帽，对准大腿按住 3 秒' };
    function finishUse(u) {
      const p = player;
      if (u.id === 'gasmask') { p.maskOn = u.on; notice(u.on ? '防毒面具戴好了 · 活性炭滤罐会吸附毒气（再按 Q 摘下）' : '摘下了防毒面具'); sound('clink'); }
      else if (u.id === 'diveTank' || u.id === 'diveBreath') doDive(u.id === 'diveTank');
      else useMed(p, u.id, true);
    }
    const wearsMask = a => a === player || a === ally ? !!a.maskOn : !!a.inv?.tools?.gasmask;
    function toggleMask() {
      const p = player;
      if (p.downed || p.grenade || p.useAnim || menu || lockpick) return;
      if (!p.inv.tools.gasmask) { notice('没有防毒面具 · 可以在工作台用活性炭（木炭）合成'); sound('denied'); return; }
      if (p.area === 'water') { notice('水下戴不了防毒面具'); return; }
      if (p.reloadT > 0) { notice('先把弹换完'); return; }
      p.useAnim = { id: 'gasmask', t: 0, dur: 1.2 * slowK(p), on: !p.maskOn, step: 0 };
      notice(p.maskOn ? '摘下防毒面具…' : '把防毒面具扣到脸上、绑带拉到脑后…');
    }
    function useMed(a, id, now = false) {
      const inv = a.inv;
      if (a === player && !now) {
        if (a.useAnim) { if (a.useAnim.id === id) { a.useAnim = null; notice('收起来了，没用掉'); } return false; }
        if (a.grenade) { notice('先把手里的投掷物扔出去，或者把拉环插回去'); return false; }
      }
      if (a === player && id === 'medkit' && a.bandage) { cancelBandage('取消包扎'); return false; }
      if (a === player && id === 'armorkit' && a.repair && a.repair.part !== 'window') { a.repair = null; notice('停止维修'); return false; }
      if (a === player && id === 'glasskit' && a.repair?.part === 'window') { a.repair = null; notice('停止修观察窗'); return false; }
      if (a === player && (a.downed || a.rescue || a.dragging)) return false;
      if (a === player && id === 'medkit' && a.hp >= a.maxHp) { notice('生命是满的，不用包扎'); sound('denied'); return false; }
      if (a === player && id === 'armorkit') return startRepair('all');
      if (a === player && id === 'glasskit') return startGlassRepair();
      if (a === player && !now && USE_TIME[id]) {
        if (!inv.meds[id]) { notice('没有' + D.ITEMS[id].name + ' · 可以在工作台合成'); sound('denied'); return false; }
        if (a.reloadT > 0) { notice('先把弹换完'); return false; }
        if (a.area === 'water' && id !== 'adrenaline') { notice('水下没法喝东西'); return false; }
        a.useAnim = { id, t: 0, dur: USE_TIME[id] * slowK(a), step: 0 };
        notice(USE_TEXT[id] + (slowK(a) > 1 ? ' · 手在抖，慢一点' : '') + ' · 开枪会中断');
        return true;
      }
      if (!inv.meds[id]) { if (a === player) { notice('没有' + D.ITEMS[id].name + ' · 可以在工作台合成'); sound('denied'); } return false; }
      if (!D.DUR[id]) inv.meds[id]--;   // 有耐久的东西用多少扣多少
      const st = a.status;
      if (id === 'electrolyte') st.hydrate = 20;
      if (id === 'medkit') {
        const need = a.maxHp - a.hp;
        if (a === player) a.bandage = { t: 0, dur: Math.max(.5, Math.min(need, kitPts(inv, 'medkit')) / 20) };
        else { const got = useKit(inv, 'medkit', Math.min(need, kitPts(inv, 'medkit'))); if (got > 0) st.heals.push({ rate: 20, t: got / 20 }); }
      }
      if (id === 'energy') { st.energy = 30; a.energyOn = true; }
      if (id === 'adrenaline') { if (a.stamina != null) { a.stamina = Math.min(100, a.stamina + 50); if (a.stamina >= 35) a.exhausted = false; } st.adrenaline = 12; a.adrenOn = true; }
      if (a === player) { notice('使用了 ' + D.ITEMS[id].name + ' · ' + D.MEDS[id].effect); tut.flags['used_' + id] = true; }
      sound(id === 'energy' ? 'drink' : 'heal');
      return true;
    }
    // 换武器（4 号武器列表）：gun = 双手拿 M16；shield = 只拿盾牌；gunShield = 左手盾牌、右手 M16；knife = 战术匕首（M16 挎在背上）
    function setWeapon(mode) {
      const p = player, s = p.shield, needShield = mode === 'shield' || mode === 'gunShield';
      if (p.downed || p.knocked || p.dragging || p.takedown || moveBusy(p)) return false;
      if (p.grenade) { notice('先把手里的投掷物扔出去，或者把拉环插回去'); return false; }
      if (needShield && !s) { notice('这次没带盾牌 · 在基地“防护与维修”里可以选择带上'); sound('denied'); return false; }
      if (mode !== 'gun' && p.area === 'water') { notice(mode === 'knife' ? '水下用不了匕首' : '水下用不了盾牌'); return false; }
      if (needShield && (p.stance === 'prone' || p.stanceFrom === 'prone' && (p.stanceK ?? 1) < 1)) { notice('趴着举不起盾牌 · 先按 Z 爬起来'); sound('denied'); return false; }
      if (p.repair?.part === 'window') { p.repair = null; notice('停止修观察窗'); }
      if (p.modJob) { p.modJob = null; notice('改装中断'); }
      const was = wmode(p);
      p.knife = mode === 'knife';
      if (s) { if (!needShield) { s.up = false; s.flashT = 0; } else { s.up = true; s.mode = mode; } }
      if (mode === 'shield' || mode === 'knife') p.ads = false;
      if (needShield) tut.flags.shieldUp = true;
      if (mode === 'shield') tut.flags.shieldOnly = true;
      if (mode === 'gunShield') tut.flags.gunShield = true;
      if (mode === 'knife') tut.flags.knife = true;
      if (wmode(p) === was) { notice('手里已经是这个了'); return true; }
      p.fireT = Math.max(p.fireT, .35); sound('clink');
      const SIGHT = MOD_SIGHTS[p.mods.sight].name + (p.mods.sup ? ' · 消音器' : '') + (p.mods.laser ? ' · 镭射' : '');
      if (mode === 'gun') notice('双手拿 M16（' + SIGHT + '）· 按住右键开镜 · 按 Y 改装' + (s ? ' · 盾牌背在背上，护住正后方' : ''));
      else if (mode === 'knife') notice('拿出战术匕首：左键往前刺，5 刀放倒一个人，声音很小 · 敌人没发现你时，蹲着摸到他背后按 F 处决');
      else if (mode === 'shield') notice('只拿盾牌：挡得更宽 · 左键肘击，撞倒 2 秒，5 下就能放倒一个人' + (s.strobe ? ' · 右键或 L 开频闪灯' : '') + ' · 再点一下盾牌 = 盾牌 + M16' + (s.window <= 0 ? ' · 观察窗碎了，窗口那里挡不住' : ''));
      else notice('左手盾牌、右手 M16（' + SIGHT + '）· 开镜或开枪时盾牌往左斜，头可能露出来 · 按住 Shift 跑，盾牌挎到左臂上' + (s.strobe ? ' · L 开频闪灯' : ''));
      return true;
    }
    // 开镜（按住右键）：机械瞄具、红点镜不放大，3 倍镜、6 倍镜放大 3 倍、6 倍；开镜时走得慢、不能冲刺，子弹准得多
    function startAds() {
      const p = player;
      if (p.area === 'water' || p.downed || p.knocked || p.roll || p.vault || p.dive || p.pat || p.takedown || wheel || wmode(p) === 'shield' || wmode(p) === 'knife') return;
      if (p.useAnim || p.grenade || p.repair || p.bandage || p.dragging || p.modJob) { notice('手里正忙着，开不了镜'); return; }
      p.ads = true; tut.flags.ads = true;
      if (MOD_SIGHTS[p.mods.sight].mag > 1) tut.flags.adsMag = true;
    }
    // 改装（Y 列表里选）：拿着配件往导轨上卡、往枪口上拧，要花一点时间；走路可以（慢一些），开枪、翻滚、冲刺会打断
    function startMod(key) {
      const p = player, m = p.mods, s = p.shield;
      if (p.downed || p.knocked || p.takedown || moveBusy(p) || p.jump || p.status.frozen > 0) return;
      if (p.area === 'water') { notice('水下改不了装备'); return; }
      if (p.grenade) { notice('先把手里的投掷物扔出去，或者把拉环插回去'); return; }
      if (p.useAnim || p.bandage || p.repair || p.rescue || p.dragging || p.pat || p.reloadT > 0) { notice('手里正忙着，等一下再改装'); return; }
      if (p.modJob && (p.modJob.key === key || p.modJob.val === key)) { notice('正在装，别急'); return; }
      let job;
      if (MOD_SIGHTS[key]) {
        if (m.sight === key) { notice('枪上装的就是' + MOD_SIGHTS[key].name); return; }
        job = { key: 'sight', val: key, dur: key === 'iron' ? .9 : key === 'red1' ? 1.1 : 1.4, label: key === 'iron' ? '拆下光学瞄具，立起机械瞄具' : '把' + (/^\d/.test(MOD_SIGHTS[key].name) ? ' ' : '') + MOD_SIGHTS[key].name + '卡到导轨上、拧紧' };
      } else if (key === 'sup') job = { key, val: !m.sup, dur: 1.2, label: m.sup ? '拧下消音器' : '把消音器拧到枪口上' };
      else if (key === 'laser') job = { key, val: !m.laser, dur: .8, label: m.laser ? '拆下镭射指示器' : '把镭射指示器卡到前面的导轨上' };
      else if (key === 'strobe') {
        if (!s) { notice('这次没带盾牌'); sound('denied'); return; }
        if (!s.owned) { notice('还没有战术频闪灯 · 回基地在工作台合成'); sound('denied'); return; }
        job = { key, val: !s.strobe, dur: 1, label: s.strobe ? '把频闪灯从盾牌上拆下来' : '把频闪灯装到盾牌左上角' };
      } else return;
      p.ads = false; p.modJob = { ...job, t: 0 };
      notice(job.label + '…（' + job.dur.toFixed(1) + ' 秒 · 开枪、翻滚、冲刺会打断）'); sound('clink');
    }
    function finishMod(J) {
      const p = player, m = p.mods;
      if (J.key === 'sight') m.sight = J.val; else if (J.key === 'sup') m.sup = J.val; else if (J.key === 'laser') m.laser = J.val;
      else if (J.key === 'strobe' && p.shield) { p.shield.strobe = J.val; m.strobe = J.val; if (!J.val) p.shield.flashT = 0; }
      saveMods(); sound('pickup'); tut.flags.modDone = true;
      if (J.key === 'sight' && MOD_SIGHTS[J.val].mag > 1) tut.flags.modMag = true;
      notice(J.key === 'sight' ? '换上了' + MOD_SIGHTS[J.val].name + (MOD_SIGHTS[J.val].mag > 1 ? ' · 按住右键开镜，镜里的东西放大 ' + MOD_SIGHTS[J.val].mag + ' 倍，镜头往前探得更远' : '') :
        J.key === 'sup' ? (J.val ? '消音器装好了 · 枪声小得多，远处的敌人听不见' : '消音器拆下来了') :
        J.key === 'laser' ? (J.val ? '镭射装好了 · 红光打到准星的位置，不开镜也打得准一些（离得近的敌人可能看到红点）' : '镭射拆下来了') :
        J.val ? '频闪灯装好了 · 举盾时按 L 或右键' : '频闪灯拆下来了，放回背包');
    }
    // C：蹲下 / 站起来；Z：趴下 / 站起来。蹲着、趴着敌人更难发现你，开枪更稳；趴着只能慢慢爬，爬的时候腾不出手开枪
    function setStance(want) {
      const p = player;
      if (p.downed || p.knocked || p.takedown || moveBusy(p) || p.jump || p.dragging || lockpick) return;
      if (p.area === 'water') { notice('水里没法' + (want === 'prone' ? '趴下' : '蹲下')); return; }
      const was = stanceOf(p); if (want === was) want = 'stand';
      if (want === 'prone' && wmode(p) === 'shield') { notice('只拿着盾牌没法趴下（盾牌太沉，趴下就举不起来了）· 可以按 C 蹲在盾牌后面，或者按 4 换成 M16'); sound('denied'); return; }
      if (want === 'prone' && p.repair?.part === 'window') { p.repair = null; notice('停止修观察窗'); }
      if (want === 'prone' && p.shield?.up) { p.shield.up = false; p.shield.flashT = 0; }
      p.stanceFrom = was; p.stance = want; p.stanceK = 0; sound('step');
      if (want === 'crouch') tut.flags.crouched = true;
      if (want === 'prone') tut.flags.proned = true;
      const first = !(p.stanceTold ||= {})[want]; p.stanceTold[want] = true;
      notice(want === 'crouch' ? (first ? '蹲下：走得慢，敌人更难发现你，开枪更稳 · 再按 C 或空格站起来' : '蹲下')
        : want === 'prone' ? (first ? '趴下：只能慢慢爬（爬的时候不能开枪），敌人很难发现你，趴着开枪最稳 · 盾牌背到背上 · 再按 Z 或空格爬起来' : '趴下')
        : was === 'prone' ? '爬起来' : '站起来');
    }
    function strobeKey() {   // L：盾牌上的频闪灯
      const s = player.shield;
      if (!s) { notice('这次没带盾牌'); sound('denied'); return; }
      if (!s.strobe) { notice(s.owned ? '频闪灯拆下来了 · 按 Y 装回盾牌上' : '盾牌上没装频闪灯 · 可以在工作台合成'); sound('denied'); return; }
      if (!s.up) { notice('先举起盾牌（按 4 在武器列表里选）'); sound('denied'); return; }
      strobe(player);
    }
    // 战术频闪灯：一闪一闪的强光照在正前方，被照到的敌人看不清，开枪乱打，还可能打到自己人
    function strobe(a) {
      const s = a.shield; if (!s || !s.up || !s.strobe) return false;
      if (a.sprinting) { if (a === player) { notice('跑动时盾牌挎在左臂上，频闪灯照不到前面'); sound('denied'); } return false; }
      if (s.cd > 0) { if (a === player) { notice('频闪灯还在冷却（' + Math.ceil(s.cd) + ' 秒）'); sound('denied'); } return false; }
      s.flashT = 1.2; s.cd = D.SHIELD.strobeCd; sound('strobe');
      if (a === player) tut.flags.strobe = true;
      return true;
    }
    function tickShield(a, dt) {
      const s = a.shield; if (!s) return;
      if (s.cd > 0) s.cd -= dt;
      if (!(s.flashT > 0)) return;
      s.flashT -= dt;
      if (!s.up || a.sprinting || a.area === 'water' || a.down || a.downed) { s.flashT = 0; return; }
      for (const e of enemies) {
        if (e.dead || e.hp <= 0 || e.kind === 'dummy' || e.area !== a.area) continue;
        const d = dist(a, e); if (d > 190) continue;
        if (Math.abs(angleDiff(a.aim, Math.atan2(e.y - a.y, e.x - a.x))) > .5) continue;
        if (inCloud(e, 'smoke') || !rayClear(RAof(a), a.x, a.y - 12, e.x, e.y - 12, F.SIGHT)) continue;
        const fresh = !(e.status.blind > 0);
        e.status.blind = Math.max(e.status.blind || 0, 2 + (1 - d / 190) * 2.5);
        if (fresh) {
          e.bubble = { text: pick(['好刺眼！', '我的眼睛！', '什么都看不见！']), t: 1.4 };
          if (e.state !== 'combat' && e.state !== 'burning') { e.state = 'alert'; e.alertT = 8; e.lastSeen = { x: a.x, y: a.y }; }
        }
      }
    }
    // 肘击：只拿盾牌时左键，左臂顶着盾牌、右胳膊肘往前一撞；撞中的人倒地 2 秒（再花 0.4 秒爬起来），倒在地上开不了枪、用不了东西
    function bash(a) {
      if (a.bashCd > 0 || a.area === 'water' || a.down || a.downed || a.knocked || a.roll || a.sprinting || a.slide || a.vault || a.dive) return false;
      a.bashCd = .75; a.bashT = .3; sound('swing');
      const mine = a === player || a === ally, foes = mine ? enemies : [player, ally];
      let best = null, bd = 22;
      for (const t of foes) {
        if (!t || t.dead || t.down || t.downed || t.hp <= 0 || (t.knocked && !mine) || t.heldBy || t.area !== a.area) continue;   // 你们撞倒在地上的敌人还能接着撞
        const d = dist(a, t); if (d > bd) continue;
        if (Math.abs(angleDiff(a.aim, Math.atan2(t.y - a.y, t.x - a.x))) > 1) continue;
        best = t; bd = d;
      }
      if (!best) return true;
      const ang = Math.atan2(best.y - a.y, best.x - a.x);
      if (best.kind === 'dummy') { best.wobble = 1.2; best.hit = .2; sound('thump'); if (a === player) tut.flags.bashed = true; return true; }
      const sg = shieldGuard(best), blocked = !!sg && sg.mode !== 'back' && Math.abs(angleDiff(sg.c, ang + Math.PI)) < sg.w;
      moveActor(best, Math.cos(ang) * (blocked ? 4 : 9), Math.sin(ang) * (blocked ? 4 : 9));
      sound(blocked ? 'shieldHit' : 'thump');
      if (blocked) { a.bubble = { text: pick(['盾对盾！', '撞不动！']), t: 1 }; return true; }   // 对方也举着盾：只能把他顶退一步
      damage(best, mine ? best.maxHp / 5 + 1e-6 : 8, { kind: 'melee', owner: a, dir: ang });   // 你和林栎撞敌人：每下是他满血的五分之一，5 下放倒
      if (!best.dead && best.hp > 0 && !best.down && !best.downed) knockDown(best, a, best === player ? 1.2 : best === ally ? 1.5 : 2);
      if (a === player) { tut.flags.bashed = true; shake = Math.max(shake, 2); }
      return true;
    }
    function knockDown(t, by, dur) {
      if (t.takedown) endTakedown(t, false);
      const was = t.knocked; endMoves(t); t.knocked = { phase: 'down', t: dur, dur: was ? dur + .18 : dur, by }; t.stance = 'stand'; t.stanceFrom = null; t.stanceK = 1; t.modJob = null;   // 已经倒在地上又挨了一下：接着躺着，别先弹起来再倒一次
      if (t.windup) { t.windup = null; t.grenade = null; }   // 被撞倒：攥着的投掷物没扔出去，拉环插回去了
      t.moving = false; t.sprinting = false; t.burst = 0; t.ads = false; t.useAnim = null; t.repair = null; t.retreatT = 0;
      if (t.shield) t.shield.flashT = 0;
      if (t === player) {
        if (t.grenade) { if (t.grenade.lever) dropHeld(); else stowGrenade(true); }
        if (t.bandage) cancelBandage(); t.rescue = null; mouse.down = false;
        notice('被盾牌撞倒了！要躺 ' + dur.toFixed(1) + ' 秒才能爬起来'); hurtFlash = Math.min(.6, hurtFlash + .25);
      } else t.bubble = { text: pick(['哎哟！', '呃啊——', '我倒了！']), t: 1.2 };
      for (let k = 0; k < 6; k++) particle(t.x + rand(-8, 8), t.y, { vx: rand(-20, 20), vy: rand(-14, -4), life: .5, size: 2, color: '#8a7a5a', area: t.area, soft: true });
    }
    function updateKnocked(a, dt) {
      const K = a.knocked; K.t -= dt; a.moving = false;
      if (K.t > 0) return;
      if (K.phase === 'down') { K.phase = 'up'; K.t = .4; return; }
      a.knocked = null;
      if (a === player || a === ally) return;
      const o = K.by;   // 爬起来接着打撞他的人
      if (o && (o === player || o === ally) && !o.down && !o.downed && o.hp > 0 && o.area === a.area) { a.state = 'combat'; a.target = o; a.lastSeen = { x: o.x, y: o.y }; a.sees = false; a.lostT = 0; a.react = 0; }
      a.bubble = { text: pick(['你给我等着！', '起来了，干他！', '敢撞我？！']), t: 1.4 };
    }
    const tickBash = (a, dt) => { if (a.bashCd > 0) a.bashCd -= dt; if (a.bashT > 0) a.bashT -= dt; if (a.stabCd > 0) a.stabCd -= dt; if (a.stabT > 0) a.stabT -= dt; };
    function startRoll() {
      const p = player;
      if (moveBusy(p) || p.takedown || p.jump || p.knocked || p.status.frozen > 0 || lockpick || menu) return;
      if (p.area === 'water') { notice('水下不能翻滚'); return; }
      if (p.shield?.up) { notice('举着盾牌没法翻滚 · 先按 4 换成双手拿 M16（盾牌背到背上）'); return; }
      if (p.stance === 'prone' || (p.stanceFrom === 'prone' && (p.stanceK ?? 1) < 1)) { notice('趴着没法翻滚 · 按 Z 爬起来'); return; }
      if (p.stamina < 18 || p.exhausted) { notice('体力不够，翻不动了'); sound('denied'); return; }
      let dx = (keys.has('KeyD') || keys.has('ArrowRight') ? 1 : 0) - (keys.has('KeyA') || keys.has('ArrowLeft') ? 1 : 0) + touch.x;
      let dy = (keys.has('KeyS') || keys.has('ArrowDown') ? 1 : 0) - (keys.has('KeyW') || keys.has('ArrowUp') ? 1 : 0) + touch.y;
      if (!dx && !dy) { dx = Math.cos(p.aim); dy = Math.sin(p.aim); }
      const L = Math.hypot(dx, dy);
      if (p.downed || p.dragging || p.grenade) return;
      if (p.useAnim) { p.useAnim = null; notice('翻滚 · 没用完，东西还在'); }
      if (p.bandage) cancelBandage('翻滚 · 包扎中断');
      if (p.repair) { p.repair = null; notice('翻滚 · 维修中断'); }
      if (p.rescue) { p.rescue = null; notice('翻滚 · 救人中断'); }
      p.roll = { t: .34, max: .34, dx: dx / L, dy: dy / L, iframe: .22 };
      if (!staminaLocked(p)) p.stamina -= 22;
      p.pat = null;
      if (p.status.burn > 0) { if (chance(.6)) putOut(p, '就地翻滚，火被压灭了（停、躺、滚）'); else notice('滚了一圈，火还没压灭 · 再滚一次，或者按 F 用手拍'); }
      tut.flags.rolled = true; p.stance = 'stand'; p.stanceFrom = null; p.stanceK = 1;   // 蹲着翻滚：滚完是站着的
      sound('roll');
    }
    // 方向：按着方向键就朝那边，没按就朝准星（林栎朝他瞄着的方向）
    function moveDir(a) {
      let dx = 0, dy = 0;
      if (a === player) {
        dx = (keys.has('KeyD') || keys.has('ArrowRight') ? 1 : 0) - (keys.has('KeyA') || keys.has('ArrowLeft') ? 1 : 0) + touch.x;
        dy = (keys.has('KeyS') || keys.has('ArrowDown') ? 1 : 0) - (keys.has('KeyW') || keys.has('ArrowUp') ? 1 : 0) + touch.y;
      }
      if (Math.hypot(dx, dy) < .1) { dx = Math.cos(a.aim); dy = Math.sin(a.aim); }
      const L = Math.hypot(dx, dy) || 1; return { x: dx / L, y: dy / L };
    }
    function interruptForMove(p, what) {
      if (p.useAnim) { p.useAnim = null; notice(what + ' · 没用完，东西还在'); }
      if (p.bandage) cancelBandage(what + ' · 包扎中断');
      if (p.repair) { p.repair = null; notice(what + ' · 维修中断'); }
      if (p.rescue) { p.rescue = null; notice(what + ' · 救人中断'); }
      p.pat = null;
    }
    // 动作被打断（倒地、被撞倒）：翻到一半的直接落到对面，免得卡在东西里面
    function endMoves(a) {
      if (a.vault) { a.x = a.vault.x1; a.y = a.vault.y1; a.vault = null; }
      a.slide = null; a.dive = null; a.jump = null; a.pat = null;
    }
    function landDust(a, n = 4) { for (let k = 0; k < n; k++) particle(a.x + rand(-6, 6), a.y, { vx: rand(-18, 18), vy: rand(-12, -3), life: .45, size: rand(1.5, 2.5), color: '#8a7a5a', area: a.area, soft: true }); }

    // 空格：跳一下；正前方贴着矮东西（木栅栏、石头、沙袋墙、桌子……）就翻过去。翻不同的东西动作不一样：
    // hop 收腿跳过去（石头、花槽）；rail 一只手撑着侧身翻过去（木栅栏、油桶）；slide 侧身从台面上滑过去（桌子、台面）；mantle 先爬上去、再跳下来（沙袋墙、木箱堆、柴堆）
    const VAULT = { hop: { dur: .4, cost: 8, lift: 7 }, rail: { dur: .5, cost: 10, lift: 6 }, slide: { dur: .5, cost: 10, lift: 6 }, mantle: { dur: .8, cost: 14, lift: 10 } };
    function spaceKey() {
      const p = player;
      if (p.downed || p.knocked || p.takedown || p.dragging || moveBusy(p) || p.jump || p.status.frozen > 0 || p.pat) return;
      if (p.area === 'water') { notice('水下跳不起来'); return; }
      const st = stanceOf(p);
      if (st === 'prone' || st === 'crouch') { setStance('stand'); return; }   // 趴着、蹲着按空格：直接站起来（飞扑落地趴着也一样）
      if (p.stanceFrom === 'prone' && (p.stanceK ?? 1) < 1) return;   // 正在爬起来
      if (p.grenade) { notice('手里攥着投掷物 · 先扔出去，或者按 G 把拉环插回去'); return; }
      const v = findVault(p, moveDir(p));
      if (v && p.shield?.up) { notice('举着盾牌翻不过' + v.name + ' · 先按 4 换成双手拿 M16（盾牌背到背上）'); sound('denied'); return; }
      const cost = v ? VAULT[v.kind].cost : 6;
      if (p.stamina < cost || (v && p.exhausted)) { notice(v ? '体力不够，翻不过去' : '体力不够，跳不动了'); sound('denied'); return; }
      interruptForMove(p, v ? '翻越' : '跳起来');
      if (!staminaLocked(p)) p.stamina -= cost;
      if (v) startVault(p, v); else startJump(p);
    }
    function startJump(a) {
      a.jump = { t: 0, dur: .42 }; a.stance = 'stand'; a.stanceFrom = null; a.stanceK = 1;
      if (a === player) tut.flags.jumped = true;
      sound('step');
    }
    function findVault(a, u) {
      const RA = RAof(a), list = RA.A.vaults; if (!list || a.area !== 'land') return null;
      let best = null;
      const slab = (o, d, lo, hi) => { if (Math.abs(d) < 1e-6) return o >= lo && o <= hi ? [-1e9, 1e9] : null; const t0 = (lo - o) / d, t1 = (hi - o) / d; return t0 < t1 ? [t0, t1] : [t1, t0]; };
      for (const v of list) {
        if (v.x > a.x + 60 || v.x + v.w < a.x - 60 || v.y > a.y + 60 || v.y + v.h < a.y - 60) continue;
        let ux = u.x, uy = u.y;   // 细长的东西（栅栏、沙袋墙、长桌）：正对着它垂直翻过去
        if (v.w >= v.h * 2.2 && Math.abs(uy) > .3) { ux = 0; uy = Math.sign(uy); }
        else if (v.h >= v.w * 2.2 && Math.abs(ux) > .3) { ux = Math.sign(ux); uy = 0; }
        const sx = slab(a.x, ux, v.x, v.x + v.w), sy = slab(a.y, uy, v.y, v.y + v.h);
        if (!sx || !sy) continue;
        const tE = Math.max(sx[0], sy[0]), tX = Math.min(sx[1], sy[1]);
        if (tE > tX || tX <= 0 || tE > a.r + 11 || tE < -a.r) continue;   // 要贴着它
        if (tX - tE > 40) continue;   // 太宽，翻不过去
        let land = null;
        for (const extra of [2, 6, 10]) { const L = tX + a.r + extra, lx = a.x + ux * L, ly = a.y + uy * L; if (!blocked(RA, lx, ly, a.r) && !(flagAt(RA, lx, ly) & F.DEEP)) { land = { x: lx, y: ly }; break; } }
        if (!land || !rayClear(RA, a.x, a.y - 8, land.x, land.y - 8, F.SIGHT)) continue;   // 对面落不了脚，或者隔着墙
        if (!best || tE < best.tE) best = { kind: v.kind, name: v.name, bottom: v.y + v.h, tE, ux, uy, land, top: { x: a.x + ux * (tE + tX) / 2, y: a.y + uy * (tE + tX) / 2 } };
      }
      return best;
    }
    function startVault(a, v) {
      a.vault = { kind: v.kind, name: v.name, x0: a.x, y0: a.y, x1: v.land.x, y1: v.land.y, top: v.top, depth: v.bottom + 3, t: 0, dur: VAULT[v.kind].dur };   // depth：翻的时候画在那个东西前面
      if (Math.abs(v.ux) > .2) a.face = v.ux < 0 ? -1 : 1;
      a.stance = 'stand'; a.stanceFrom = null; a.stanceK = 1; a.sprinting = false; a.ads = false; a.jump = null;
      if (a.shield) a.shield.flashT = 0;
      if (a === player) { tut.flags.jumped = true; tut.flags.vaulted = true; notice('翻过' + v.name); }
      sound('step');
    }
    const vaultPos = (kind, k) => kind === 'mantle' ? (k < .4 ? .45 * ease(k / .4) : k < .6 ? .45 + .15 * (k - .4) / .2 : .6 + .4 * ease((k - .6) / .4)) : ease(k);
    function vaultLift(V) {
      const k = Math.min(1, V.t / V.dur), L = VAULT[V.kind].lift;
      if (V.kind === 'mantle') return k < .4 ? L * ease(k / .4) : k < .6 ? L : L * (1 - ease((k - .6) / .4)) + Math.sin((k - .6) / .4 * Math.PI) * 2;
      if (V.kind === 'slide') return L * Math.min(1, k / .22, (1 - k) / .22);
      return Math.sin(k * Math.PI) * L;
    }
    function vaultPose(V) {
      const k = V.t / V.dur;
      if (V.kind === 'hop') return k > .12 && k < .88 ? 'tuck' : null;
      if (V.kind === 'mantle') return k < .4 ? 'tuck' : k < .6 ? 'duck0' : null;   // 爬上去收着腿 → 蹲在上面 → 跳下来
      return null;
    }
    function tickVault(a, dt) {
      const V = a.vault; V.t += dt;
      const k = Math.min(1, V.t / V.dur), m = vaultPos(V.kind, k);
      a.x = V.x0 + (V.x1 - V.x0) * m; a.y = V.y0 + (V.y1 - V.y0) * m;
      a.moving = true; a.sprinting = false; a.walkT += dt * 3;
      if (k >= 1) { a.vault = null; a.x = V.x1; a.y = V.y1; a.moving = false; landDust(a); sound('step'); noise(a.x, a.y, 70, a.area, a); }
    }
    // 冲刺时按 C：滑铲。滑的时候也能开枪（稍微散一点），盾牌只能挎在胳膊上、挡不了正面；滑完是蹲着的
    function cKey(slideKey) {   // C：蹲下；冲刺中按 C 或者走着按 Ctrl + C：滑铲
      const p = player;
      if ((p.sprinting || slideKey) && p.moving && !moveBusy(p) && !p.jump && p.area === 'land' && stanceOf(p) === 'stand' && p.stamina >= 10) { startSlide(p); return; }
      setStance('crouch');
    }
    function startSlide(a) {
      if (a === player) {
        interruptForMove(a, '滑铲');
        if (!staminaLocked(a)) a.stamina -= 10;
        tut.flags.slid = true;
        notice(a.slideTold ? '滑铲' : '滑铲：滑的时候也能开枪，盾牌用不了 · 滑完是蹲着的（再按 C 站起来；一直按着 Shift 就直接爬起来接着跑）'); a.slideTold = true;
      }
      const d = moveDir(a);
      a.slide = { t: 0, dur: .62, dx: d.x, dy: d.y, pow: a === player && !a.sprinting ? .75 : 1 };   // 没跑起来就滑：冲劲小，滑得近一些
      a.stance = 'crouch'; a.stanceFrom = 'stand'; a.stanceK = 1; a.sprinting = false; a.jump = null;
      if (a.shield) a.shield.flashT = 0;
      if (Math.abs(d.x) > .2) a.face = d.x < 0 ? -1 : 1;
      sound('roll'); noise(a.x, a.y, 80, a.area, a);
    }
    function tickSlide(a, dt) {
      const S = a.slide; S.t += dt;
      const k = Math.min(1, S.t / S.dur), v = SPEED.sprint * 1.35 * (S.pow ?? 1) * Math.pow(1 - k, 1.3) + 8;
      const ox = a.x, oy = a.y;
      moveActor(a, S.dx * v * dt, S.dy * v * dt);
      a.moving = Math.hypot(a.x - ox, a.y - oy) > .01;
      if (chance(dt * 30)) particle(a.x - S.dx * 4 + rand(-3, 3), a.y + rand(-1, 1), { vx: -S.dx * rand(10, 30) + rand(-8, 8), vy: rand(-14, -4), life: .45, size: rand(1.5, 3), color: '#9a8a68', area: a.area, soft: true });
      if (k >= 1 || (!a.moving && S.t > .12)) { a.slide = null; a.moving = false; }
    }
    // Alt：飞扑——往前一扑，直接趴在地上（躲手雷最快）。只拿盾牌的时候扑不了
    function leapDive(a = player) {
      if (a.downed || a.down || a.knocked || a.takedown || a.dragging || moveBusy(a) || a.status.frozen > 0) return false;
      if (a === player) {
        if (lockpick || menu) return false;
        if (a.area === 'water') { notice('水下没法飞扑'); return false; }
        if (wmode(a) === 'shield') { notice('只拿着盾牌没法飞扑（扑下去就趴着了，盾牌太沉举不起来）· 按 4 换成 M16'); sound('denied'); return false; }
        if (stanceOf(a) === 'prone' || (a.stanceFrom === 'prone' && (a.stanceK ?? 1) < 1)) { notice('已经趴着了'); return false; }
        if (a.grenade) { notice('手里攥着投掷物 · 先扔出去，或者按 G 把拉环插回去'); return false; }
        if (a.stamina < 15 || a.exhausted) { notice('体力不够，扑不动了'); sound('denied'); return false; }
        interruptForMove(a, '飞扑');
        if (!staminaLocked(a)) a.stamina -= 15;
        tut.flags.dived = true;
      }
      const d = moveDir(a);
      if (a.shield?.up) { a.shield.up = false; a.shield.flashT = 0; }   // 扑下去：盾牌甩到背上
      a.dive = { t: 0, dur: .36, dx: d.x, dy: d.y };
      if (Math.abs(d.x) > .2) a.face = d.x < 0 ? -1 : 1;
      a.stance = 'stand'; a.stanceFrom = null; a.stanceK = 1; a.sprinting = false; a.ads = false; a.jump = null;
      sound('roll');
      return true;
    }
    function tickDive(a, dt) {
      const Dv = a.dive; Dv.t += dt; a.moving = false;
      if (Dv.t < Dv.dur) moveActor(a, Dv.dx * 150 * dt, Dv.dy * 150 * dt);
      else {
        a.dive = null; a.stance = 'prone'; a.stanceFrom = 'stand'; a.stanceK = 1;
        landDust(a, 7); sound('thump'); noise(a.x, a.y, 90, a.area, a);
        if (a === player) { tut.flags.proned = true; notice('扑倒在地 · 按 Z 爬起来'); }
      }
    }
    // F：着火时用手拍打身上的火苗，0.9 秒拍灭（拍的时候还在烧、走得慢、开不了枪）
    function startPat() {
      const p = player;
      if (p.pat || moveBusy(p) || p.knocked || p.downed || p.status.frozen > 0) return;
      if (p.grenade) { notice('手里攥着投掷物，腾不出手拍火 · 先扔出去'); return; }
      interruptForMove(p, '拍火');
      p.pat = { t: 0, dur: .9 }; p.ads = false;
      notice('用手使劲拍打身上的火苗……'); sound('thump');
    }
    // 火灭了：火苗一缩、冒一股白烟，最后蹦几点火星；身上还会冒一会儿烟
    function putOut(a, msg) {
      a.status.burn = 0; a.status.smoulder = 1.6; a.pat = null;
      for (let k = 0; k < 12; k++) particle(a.x + rand(-6, 6), a.y - rand(4, 22), { vx: rand(-10, 10), vy: rand(-32, -12), life: rand(.6, 1.1), size: rand(2.5, 4.5), color: chance(.5) ? '#8a8680' : '#c4c0b8', area: a.area, soft: true, grow: 4 });
      for (let k = 0; k < 6; k++) particle(a.x + rand(-5, 5), a.y - rand(6, 18), { vx: rand(-22, 22), vy: rand(-42, -12), life: rand(.2, .45), size: 1.2, color: '#ffb050', glow: true, area: a.area });
      if (a === player && msg) notice(msg);
      sound('hiss');
    }
    // 在冰面上全身结满白霜：你、林栎、小队长冻僵 5 秒（你按住方向键能挣开得快一些）；普通士兵直接冻死，变成盒子
    function freezeSolid(a) {
      const st = a.status;
      if (a.takedown) endTakedown(a, false);
      st.frozen = D.THROWS.freezeNade.lock; st.iceLock = true; st.rime = 1;
      endMoves(a); a.moving = false; a.sprinting = false; a.burst = 0; a.ads = false; a.repair = null; a.useAnim = null; a.modJob = null;
      if (a !== player && a !== ally && a.kind !== 'leader' && a.kind !== 'dummy') {   // 普通士兵：全身冻透，倒下就没了
        const f = onIce(a);
        damage(a, a.hp + 1, { kind: 'dot', owner: f ? f.owner : null, ammo: 'freeze' });
        sound('freeze'); return;
      }
      if (a.windup) { a.windup = null; a.grenade = null; }
      for (let k = 0; k < 16; k++) particle(a.x + rand(-7, 7), a.y - rand(2, 26), { vx: rand(-20, 20), vy: rand(-20, 6), life: rand(.4, .8), size: rand(1.5, 2.5), color: chance(.5) ? '#ffffff' : '#a8e8ff', area: a.area });
      if (a === player) {
        if (a.grenade) { if (a.grenade.lever) dropHeld(); else stowGrenade(true); }
        if (a.bandage) cancelBandage(); a.rescue = null; mouse.down = false;
        notice('被冻住了！按住方向键使劲挣开冰壳（不按也会在 5 秒后化开）'); hurtFlash = Math.min(.6, hurtFlash + .2);
      } else a.bubble = { text: a === ally ? pick(['好冷…动不了了！', '我被冻住了！']) : pick(['冻住了…动不了！', '好冷——！']), t: 1.5 };
      sound('freeze');
    }
    // 镭射：从枪口顺着准星打一道红光，碰到墙、箱子或者人就停，最远打到准星那里
    function laserTrace(p) {
      const RA = run[p.area], c = Math.cos(p.aim), s = Math.sin(p.aim), L = Math.min(430, Math.hypot(mouse.wx - p.x, mouse.wy + 12 - p.y));
      let x = p.x + c * 10, y = p.y + s * 10, hit = null;
      for (let d = 10; d <= L; d += 3) {
        x = p.x + c * d; y = p.y + s * d;
        if (flagAt(RA, x, y) & F.SHOT) break;
        hit = enemies.find(e => !e.dead && e.hp > 0 && e.area === p.area && Math.hypot(e.x - x, e.y - y) < 6) || null;
        if (hit) break;
      }
      return { x, y, hit };
    }
    function updatePlayer(dt) {
      const p = player, inv = p.inv, st = p.status;
      p.hit = Math.max(0, p.hit - dt); p.recoilT = Math.max(0, (p.recoilT || 0) - dt);
      tickStatus(p, dt); tickStance(p, dt);
      if (p.downed) {
        const dn = p.downed;
        if (!dn.demo) dn.bleed -= dt;
        if (keys.has('KeyF')) { dn.self += dt; if (dn.self >= SELF_TIME) { revive(p, '自救成功 · 生命 ' + REVIVE_HP); return; } } else dn.self = Math.max(0, dn.self - dt * 2);
        const cx = (keys.has('KeyD') || keys.has('ArrowRight') ? 1 : 0) - (keys.has('KeyA') || keys.has('ArrowLeft') ? 1 : 0), cy = (keys.has('KeyS') || keys.has('ArrowDown') ? 1 : 0) - (keys.has('KeyW') || keys.has('ArrowUp') ? 1 : 0), cl = Math.hypot(cx, cy);
        if (cl > .1 && !keys.has('KeyF')) moveActor(p, cx / cl * 12 * dt, cy / cl * 12 * dt);   // 只能慢慢往掩体爬
        if (p.bubble) { p.bubble.t -= dt; if (p.bubble.t <= 0) p.bubble = null; }
        if (dn.bleed <= 0) finish(false, (dn.why || '倒地') + ' · 失血过多');
        return;
      }
      if (!running || p.hp <= 0) return;
      tickBash(p, dt);
      if (p.knocked) {   // 被撞倒：躺在地上，爬起来之前什么都做不了
        p.sprinting = false; p.ads = false; mouse.down = false;
        if (p.bubble) { p.bubble.t -= dt; if (p.bubble.t <= 0) p.bubble = null; }
        updateKnocked(p, dt); return;
      }
      if (p.takedown) {   // 背后处决：站在原地动不了，挨打照样掉血
        p.sprinting = false; p.ads = false; mouse.down = false; p.laserPt = null;
        if (p.bubble) { p.bubble.t -= dt; if (p.bubble.t <= 0) p.bubble = null; }
        tickTakedown(p, dt); return;
      }
      if (st.frozen > 0 && st.iceLock) {   // 冻在冰里：按住方向键使劲挣，冰壳化得快一些（大约 1.7 秒）
        p.iceStruggle = anyMoveKey();
        if (p.iceStruggle) {
          st.frozen -= dt * 2;
          if (chance(dt * 10)) particle(p.x + rand(-7, 7), p.y - rand(4, 24), { vx: rand(-30, 30), vy: rand(-30, 0), life: .4, size: 1.5, color: chance(.5) ? '#ffffff' : '#a8e8ff', g: 200, area: p.area });
          if (Math.floor((time - dt) * 5) !== Math.floor(time * 5)) sound('clink');
        }
      } else p.iceStruggle = false;
      const busy = !!lockpick || !!menu || st.frozen > 0;
      let mx = 0, my = 0;
      if (!busy) {
        mx = (keys.has('KeyD') || keys.has('ArrowRight') ? 1 : 0) - (keys.has('KeyA') || keys.has('ArrowLeft') ? 1 : 0) + touch.x;
        my = (keys.has('KeyS') || keys.has('ArrowDown') ? 1 : 0) - (keys.has('KeyW') || keys.has('ArrowUp') ? 1 : 0) + touch.y;
      }
      const len = Math.hypot(mx, my), water = p.area === 'water';
      if (p.jump) { p.jump.t += dt; if (p.jump.t >= p.jump.dur) { p.jump = null; landDust(p, 3); noise(p.x, p.y, 50, p.area, p); } }
      if (p.vault) tickVault(p, dt);
      else if (p.dive) tickDive(p, dt);
      else if (p.slide) tickSlide(p, dt);
      else if (p.roll) {
        p.roll.t -= dt; p.roll.iframe -= dt;
        moveActor(p, p.roll.dx * SPEED.roll * dt, p.roll.dy * SPEED.roll * dt);
        if (p.roll.t <= 0) p.roll = null;
        p.moving = true;
      } else {
        const wantSprint = (keys.has('ShiftLeft') || keys.has('ShiftRight')) && len > .1;
        if (wantSprint && stanceOf(p) !== 'stand' && !p.ads && !p.exhausted) setStance('stand');   // 蹲着、趴着按 Shift：先站起来再跑
        const sprint = wantSprint && !p.exhausted && p.stamina > 0 && !p.ads && stanceOf(p) === 'stand' && (p.stanceK ?? 1) >= 1;   // 举着盾跑起来：盾牌挎到左臂上；开镜时不能冲刺
        let speed = water ? (sprint ? SPEED.swimFast : SPEED.swim) : sprint ? SPEED.sprint : p.exhausted ? SPEED.tired : SPEED.walk;
        speed *= speedMod(p) * (p.bandage || p.repair || p.useAnim || p.modJob ? .55 : 1) * (p.pat ? .35 : 1) * (p.dragging ? .5 : 1) * (p.shield?.up ? (sprint ? .88 : wmode(p) === 'shield' ? .72 : .65) : 1) * (p.ads ? .6 : 1);
        if (p.rescue && len > .1) { p.rescue = null; notice('救人被打断 · 站着别动'); }
        if (len > .1) {
          const ox = p.x, oy = p.y;
          moveActor(p, mx / len * speed * dt, my / len * speed * dt);
          p.moving = Math.hypot(p.x - ox, p.y - oy) > .01;
          p.walkT += dt * speed / 12;
        } else p.moving = false;
        p.sprinting = sprint && p.moving;
        if (wantSprint && p.exhausted && noticeCd <= 0) { notice('跑不动了 · 体力恢复到三分之一才能再冲刺'); noticeCd = 3; }
      }
      if (p.sprinting) {
        if (!staminaLocked(p)) p.stamina -= 20 * dt * (p.shield?.up ? 1.15 : 1);   // 挎着盾跑更累
        tut.flags.sprinted = true; if (p.shield?.up) tut.flags.shieldRun = true;
        if (p.stamina <= 0) { p.stamina = 0; p.exhausted = true; notice('体力耗尽 · 跑不动了，歇一会儿或喝电解质水慢慢补回来'); sound('pant'); }
      } else if (!moveBusy(p) && st.ammonia <= 0) {
        const regen = p.moving ? 8 : 14;
        p.stamina = Math.min(100, p.stamina + regen * dt);
        if (p.exhausted && p.stamina >= 35) p.exhausted = false;
      }
      if (st.ammonia > 0 && !staminaLocked(p)) p.stamina = Math.max(0, p.stamina - 14 * dt * (wearsMask(p) ? .1 : 1));
      if (st.hydrate > 0) { p.stamina = Math.min(100, p.stamina + 4 * dt); if (p.exhausted && p.stamina >= 35) p.exhausted = false; }   // 电解质水：慢慢补回来，跑动时也在补
      if (p.energyOn && st.energy <= 0) { p.energyOn = false; if (p.stamina > 20) p.stamina = 20; notice('能量饮料的劲儿过了 · 疲劳一下子回来，体力掉到 20'); sound('pant'); }
      if (p.adrenOn && st.adrenaline <= 0) { p.adrenOn = false; st.tremor = 6; notice('肾上腺素药效过了 · 心跳还很快，手在发抖（6 秒内射击变散）'); }
      if (p.useAnim) {
        const u = p.useAnim; u.t += dt;
        const k = u.t / u.dur, f = p.face < 0 ? -1 : 1;
        if (u.id === 'electrolyte' && u.step < 1 && k >= .3) { u.step = 1; particle(p.x + f * 5, p.y - 19, { vx: f * 25, vy: -40, life: .5, size: 1.5, color: '#f08a2a', g: 200, area: p.area }); sound('clink'); }
        if (u.id === 'energy' && u.step < 1 && k >= .22) { u.step = 1; for (let i = 0; i < 4; i++) particle(p.x + f * 5, p.y - 18, { vx: rand(-15, 15), vy: rand(-30, -10), life: .3, size: 1, color: '#e8f4ff', area: p.area }); sound('hiss'); }
        if (u.id === 'adrenaline' && u.step < 1 && k >= .095) { u.step = 1; particle(p.x + f * 5, p.y - 14, { vx: f * 20, vy: -35, life: .5, size: 1.5, color: '#3a6ad0', g: 200, area: p.area }); sound('clink'); }
        if ((u.id === 'electrolyte' || u.id === 'energy') && k > .5 && chance(dt * 6)) sound('step');
        if (u.id === 'diveTank' && u.step < 3) { const ph = k < .33 ? 0 : k < .66 ? 1 : 2; if (ph > u.step - 1 && u.step < ph + 1) { u.step = ph + 1; notice(['戴上潜水镜…', '背上氧气瓶…', '穿上脚蹼…'][ph]); sound('clink'); } }
        if (u.t >= u.dur) { p.useAnim = null; finishUse(u); }
      }
      if (p.modJob) {   // 改装：拿着配件往导轨上卡、往枪口上拧
        const J = p.modJob; J.t += dt;
        if (p.sprinting || moveBusy(p) || p.jump || water || st.frozen > 0 || p.useAnim || p.grenade || p.bandage || p.repair || p.rescue || p.dragging || p.pat || p.reloadT > 0 || p.bashT > 0 || p.stabT > 0 || (J.key === 'strobe' && !p.shield)) { p.modJob = null; notice('改装被打断了 · 配件还在，再按 Y 重新装'); }   // 手上又去干别的了（扔东西、喝水、换弹、拍火、拖人、肘击、出刀……）
        else if (J.t >= J.dur) { p.modJob = null; finishMod(J); }
        else if (Math.floor((J.t - dt) * 3) !== Math.floor(J.t * 3)) sound('clink');
      }
      if (p.pat) {   // 拍火
        p.pat.t += dt;
        if (st.burn <= 0) p.pat = null;
        else { if (Math.floor((p.pat.t - dt) * 7) !== Math.floor(p.pat.t * 7)) sound('step'); if (p.pat.t >= p.pat.dur) putOut(p, '把身上的火拍灭了'); }
      }
      if (p.grenade && p.grenade.lever) {
        p.grenade.leverT += dt;
        if (p.grenade.leverT >= (FUSE(p.grenade.t) || 3)) cookOff();
      }
      if (p.repair && p.repair.part === 'window') {
        p.repair.t += dt;
        const s = p.shield, pts = kitPts(inv, 'glasskit'), miss = s ? D.SHIELD.window - s.window : 0;
        if (!s || miss < .05 || pts < .05) {
          if (s && miss < .05) { s.window = D.SHIELD.window; tut.flags.glassFixed = true; }
          notice(!s ? '停止维修' : miss < .05 ? '观察窗换好了 · 按 4 选盾牌举起来' : '观察窗修复包用完了'); p.repair = null; sound('heal');
        } else {
          const got = useKit(inv, 'glasskit', Math.min(10 / slowK(p) * dt, miss, pts)); s.window = Math.min(D.SHIELD.window, s.window + got);
          if (Math.floor((p.repair.t - dt) * 2.5) !== Math.floor(p.repair.t * 2.5)) sound('clink');
        }
      } else if (p.repair) {
        p.repair.t += dt;
        const parts = p.repair.part === 'all' ? ['vest', 'helmet'] : [p.repair.part], q = parts.find(k => armorMissing(p, k) > 0);
        const pts = kitPts(inv, 'armorkit');
        if (!q || pts < .05) { notice(!q ? '维修完成' : '维修包用完了'); p.repair = null; sound('heal'); for (const k of ['helmet', 'vest']) if (!armorMissing(p, k)) p.armor[k][0] = D.ARMOR_MAX[k]; }
        else { const got = useKit(inv, 'armorkit', Math.min(25 / slowK(p) * dt, armorMissing(p, q), pts)); p.armor[q][0] = Math.min(D.ARMOR_MAX[q], (p.armor[q][0] || 0) + got); }
      }
      if (p.rescue) {
        if (!nearDownedAlly()) p.rescue = null;
        else {
          p.rescue.t += dt;
          if (p.rescue.t > 2 && p.rescue.said < 2) { p.rescue.said = 2; p.bubble = { text: pick(RESCUE_LINES), t: 2 }; }
          if (p.rescue.t >= RESCUE_TIME) { p.rescue = null; revive(ally, '把林栎救起来了 · 他的生命 ' + REVIVE_HP); }
        }
      }
      if (p.bubble) { p.bubble.t -= dt; if (p.bubble.t <= 0) p.bubble = null; }
      if (p.bandage) {
        p.bandage.t += dt;
        const need = p.maxHp - p.hp, pts = kitPts(inv, 'medkit');
        if (need > 0 && pts > 0) { const got = useKit(inv, 'medkit', Math.min(20 / slowK(p) * dt, need, pts)); p.hp = Math.min(p.maxHp, p.hp + got); }
        if (p.maxHp - p.hp < .05) p.hp = p.maxHp;
        if (p.hp >= p.maxHp || kitPts(inv, 'medkit') < .05) { const empty = p.hp < p.maxHp; cancelBandage(); notice(empty ? '急救包用完了' : '包扎完成'); sound('heal'); }
        else if (Math.floor((p.bandage.t - dt) * 2) !== Math.floor(p.bandage.t * 2)) particle(p.x + rand(-6, 6), p.y - 20, { vx: 0, vy: -18, life: .6, size: 2, color: '#7affa8', glow: true, area: p.area });
      }
      if (mouse.inside && !busy && !wheel) p.aim = Math.atan2(mouse.wy + 12 - p.y, mouse.wx - p.x);
      p.laserPt = p.mods.laser && (wmode(p) === 'gun' || wmode(p) === 'gunShield') && !water && !p.modJob && !(p.reloadT > 0) && !moveBusy(p) && !p.grenade && !p.useAnim && !p.pat && time - (p.throwAt ?? -9) >= .45 && !(proneFall(p) > 0 && !proneNow(p)) && !(proneNow(p) && p.moving) ? laserTrace(p) : null;   // 枪放下了（喝水、拍火、刚扔完东西）就没有红点
      if (p.laserPt?.hit) {   // 红点照到没发现你的敌人身上：他可能会顺着红光看过来
        const e = p.laserPt.hit;
        if (e.kind !== 'dummy' && e.state !== 'combat' && !busyEnemy(e) && chance(dt * 1.2)) { e.aim = Math.atan2(p.y - e.y, p.x - e.x); e.question = 1.2; if (!e.bubble) e.bubble = { text: pick(['什么红点？', '身上有红光！']), t: 1.2 }; }
      }
      if (!p.dive && !p.vault) p.face = Math.cos(p.aim) < 0 ? -1 : 1;   // 飞扑、翻越时身子朝着动作的方向
      p.fireT -= dt; tickShield(p, dt);
      if (p.reloadT > 0) { p.reloadT -= dt; if (p.reloadT <= 0) finishReload(p); }
      if (rHold && !wheel && !busy && !water && time - rHold.t0 >= .35) { wheel = { x: mouse.inside ? mouse.sx : canvas.width / 2, y: mouse.inside ? mouse.sy : canvas.height / 2, t0: time, sel: null, byKey: true }; mouse.down = false; }
      if (p.ads && (water || busy || p.roll || p.vault || p.dive || p.pat || p.useAnim || p.grenade || p.repair || p.bandage || p.dragging || p.modJob || wmode(p) === 'shield' || wmode(p) === 'knife')) p.ads = false;
      if (mouse.down && !busy && !water && !wheel && !quick && !p.grenade) tryFire(p);
      if (water) {
        const rate = (p.sprinting ? 1.5 : 1) * (lockpick ? 1.5 : 1);
        p.air -= rate * dt;
        if (p.onTank) inv.tankAir = Math.max(0, p.air);
        if (p.air <= 0) { p.air = 0; damage(p, 12 * dt, { kind: 'drown' }); if (noticeCd <= 0) { notice('氧气耗尽！快回上浮绳'); noticeCd = 2.5; } }
        else if (p.air < 10 && noticeCd <= 0) { notice('氧气不多了 · 还剩 ' + Math.ceil(p.air) + ' 秒'); noticeCd = 4; sound('beep'); }
        if (chance(dt * 2.2)) particle(p.x + p.face * 4, p.y - 22, { vy: -22, vx: rand(-4, 4), life: 1.6, size: rand(1.5, 2.5), color: '#d8f4ff', area: 'water', bubble: true });
      }
      if (p.moving && !water && !moveBusy(p) && !p.jump) {   // 脚步声：冲刺 70、站着走 45；蹲着潜行、趴着爬几乎没声音
        const r = p.sprinting ? 70 : stanceOf(p) === 'stand' ? 45 : 0;
        p.stepT = (p.stepT || 0) - dt;
        if (r && p.stepT <= 0) { noise(p.x, p.y, r, 'land', p); p.stepT = p.sprinting ? .5 : .55; }
      }
      for (const c of containers) if (c.search && c.area === p.area) {
        if (dist(p, c) > 30) { c.search = null; notice('离开太远，搜索中断'); continue; }
        c.search.t += dt;
        if (c.search.t >= c.search.dur) { c.search = null; c.searched = true; stats.opened++; sound('open'); lootMenu(c); }
      }
      if (p.craft) {
        if (p.moving || p.roll || water) { p.craft = null; notice('一动就中断了，合成要站着不动'); }
        else {
          p.craft.t += dt;
          if (chance(dt * 10)) particle(p.x + rand(-6, 6), p.y - 16, { vy: rand(-18, -8), vx: rand(-6, 6), life: .5, size: 1.5, color: p.craft.r.secret ? '#ff9a6a' : '#9ae8c8', glow: true, area: p.area });
          if (p.craft.t >= p.craft.dur) finishCraft();
        }
      }
    }

    /* ================= 便携合成台 ================= */
    function invHas(a, id) {
      const inv = a.inv, it = D.ITEMS[id];
      if (!it) return 0;
      if (it.cat === 'med') return inv.meds[id] || 0;
      if (it.cat === 'tool') return inv.tools[id] || 0;
      if (it.cat === 'throwable') return inv.throws[id] || 0;
      if (it.cat === 'ammo') return inv.ammo[id.replace('ammo_', '')] || 0;
      if (it.cat === 'key') return inv.keys[id] ? 1 : 0;
      return inv.bag[id] || 0;
    }
    function invTake(a, id, n) {
      const inv = a.inv, it = D.ITEMS[id];
      if (!it || invHas(a, id) < n) return false;
      if (it.cat === 'med') { if (D.DUR[id]) for (let k = 0; k < n; k++) popKit(inv, id); else inv.meds[id] -= n; }
      else if (it.cat === 'tool') inv.tools[id] -= n;
      else if (it.cat === 'throwable') inv.throws[id] -= n;
      else if (it.cat === 'ammo') inv.ammo[id.replace('ammo_', '')] -= n;
      else { inv.bag[id] -= n; if (!inv.bag[id]) delete inv.bag[id]; }
      return true;
    }
    const recipeName = r => r.id === 'battery' ? '拆解旧电池' : D.ITEMS[Object.keys(r.out)[0]].name;
    const recipeReady = r => Object.entries(r.inputs).every(([k, n]) => invHas(player, k) >= n) && Object.entries(r.catalyst || {}).every(([k, n]) => invHas(player, k) >= n);
    const isMastered = id => (mastery[id] || 0) >= MASTER;
    const needsQuiz = r => !r.noQuiz && !isMastered(r.id);
    function craftMenu() {
      if (lockpick) return;
      if (player.area === 'water') { notice('水下不能合成，先上浮'); sound('denied'); return; }
      const rows = [];
      for (const r of D.RECIPES) {
        const ins = Object.entries(r.inputs), cat = Object.entries(r.catalyst || {});
        if (!ins.some(([k]) => invHas(player, k) > 0)) continue;
        const ok = recipeReady(r), out = Object.entries(r.out), main = out[0][0];
        const need = ins.map(([k, n]) => D.ITEMS[k].name + ' ' + invHas(player, k) + '/' + n).join(' + ') + cat.map(([k, n]) => ' · 催化剂' + D.ITEMS[k].name + ' ' + invHas(player, k) + '/' + n).join('');
        const tag = r.secret ? '加密配方 · 工艺不显示' : r.noQuiz ? '' : isMastered(r.id) ? '★ 已掌握，直接合成' : '先答对一道题（熟练度 ' + (mastery[r.id] || 0) + '/' + MASTER + '）';
        rows.push({ icon: r.id === 'battery' ? 'battery' : main, name: recipeName(r) + ' × ' + out[0][1], sub: '需要：' + need + (tag ? ' · ' + tag : ''),
          buttons: [{ id: 'craft:' + r.id, label: !ok ? '材料不够' : needsQuiz(r) ? '答题后合成' : '合成', disabled: !ok, primary: ok }] });
      }
      openMenu({ kind: 'craft' }, {
        title: '便携合成台',
        intro: '⏸ 打开合成台和做题时游戏暂停，敌人不会动。用背包里的材料现场合成，答完题后要站着不动 ' + CRAFT_TIME + ' 秒（这 2 秒敌人不会等你）。没掌握的配方要先答对一道实验手册的练习题；“爆炸配方”插进来就能直接生产爆炸物，制作工艺保密、不显示。',
        sections: [{ title: '手上的材料能做的配方', rows: rows.length ? rows : [{ name: '背包里还没有能用的材料', sub: '搜到化学材料后再来。基地工作台的实验手册里有全部配方。' }] }],
        footer: [{ id: 'pack', label: '打开背包' }, { id: 'close', label: '关闭', primary: true }],
      });
    }
    function craftQuiz(r, feedback = '', showSteps = false) {
      if (!fieldEx[r.id]) fieldEx[r.id] = D.makeExercise(r);
      const e = fieldEx[r.id];
      const rows = e.choices
        ? e.choices.map((c, i) => ({ name: c, buttons: [{ id: 'ans:' + r.id + ':' + i, label: '选这个' }] }))
        : [{ name: '你的答案', input: { id: 'ans', unit: e.unit || '' }, buttons: [{ id: 'ans:' + r.id, label: '提交', primary: true, withInput: 'ans' }] }];
      const sections = [{ title: '题目：' + e.q, rows }, { title: '实验手册', rows: [{ name: r.equation, sub: r.principle }] }];
      if (showSteps && e.steps) sections.push({ title: '解题步骤', rows: e.steps.map(s => ({ name: s })) });
      openMenu({ kind: 'craftq', r }, {
        title: '现场配制：' + recipeName(r), intro: feedback + '⏸ 做题时游戏暂停，敌人不会动。答对就开始合成（' + CRAFT_TIME + ' 秒）。答对 ' + MASTER + ' 次就算掌握，以后不用再做题。',
        sections, footer: [{ id: 'newq', label: '换一道题' }, { id: 'craftmenu', label: '返回合成台' }, { id: 'close', label: '关闭' }],
      });
    }
    function checkFieldAnswer(r, val) {
      const e = fieldEx[r.id];
      if (!e) return false;
      if (e.choices) return Number(val) === e.answer;
      const v = Number(String(val).replace(/[^\d.\-eE]/g, ''));
      const tol = e.tolerance ?? Math.max(.011 * Math.abs(e.answer), .006);
      return String(val).trim() !== '' && Number.isFinite(v) && Math.abs(v - e.answer) <= tol;
    }
    function startCraft(r) {
      closeMenu();
      player.craft = { r, t: 0, dur: CRAFT_TIME };
      notice((r.secret ? '加密配方生产中：' : '合成中：') + recipeName(r) + ' · 站着别动');
      sound('rummage');
    }
    function finishCraft() {
      const r = player.craft.r;
      player.craft = null;
      if (!recipeReady(r)) { notice('材料不够了，合成失败'); sound('denied'); return; }
      for (const [k, n] of Object.entries(r.inputs)) invTake(player, k, n);
      const got = [];
      for (const [k, n] of Object.entries(r.out)) {
        const g = giveItem(player, k, n);
        for (let i = g; i < n; i++) dropToGround(k);
        got.push(D.ITEMS[k].name + ' × ' + n);
      }
      stats.crafted++;
      tut.flags.crafted = true;
      if (r.id === 'electrolyte') tut.flags.craftedSaline = true;
      notice('合成完成：' + got.join('、'));
      sound('craft');
    }

    /* ================= 队友 ================= */
    function updateAlly(dt) {
      const a = ally;
      if (a.dead) return;
      if (a.bubble) { a.bubble.t -= dt; if (a.bubble.t <= 0) a.bubble = null; }
      if (a.useAnim) { a.useAnim.t += dt; if (a.useAnim.t >= a.useAnim.dur) { if (a.useAnim.id === 'gasmask') a.maskOn = a.useAnim.on; a.useAnim = null; } }
      tickShield(a, dt);
      if (a.down) {
        if (!a.demo) a.bleed -= dt;
        if (player.dragging && a.area === player.area) {
          const d = dist(a, player), back = 13;
          if (d > back) { const k = (d - back) / d, ox = a.x, oy = a.y; moveActor(a, (player.x - a.x) * k, (player.y - a.y) * k); tut.dragDist = (tut.dragDist || 0) + Math.hypot(a.x - ox, a.y - oy); }
        }
        if (a.bleed <= 0 && !a.demo) allyDie();
        return;
      }
      // 玩家倒地：先去救人（教程里的自救演示除外）
      if (player.downed && player.area === a.area && !player.downed.demo) {
        const d = dist(a, player);
        if (d > 13) { steer(a, player.x + 8, player.y + 2, SPEED.allyRun * speedMod(a), dt); a.reviveT = 0; a.walkT += dt * 6; if (!a.bubble) a.bubble = { text: '坚持住！我来了！', t: 1.6 }; }
        else {
          a.moving = false; a.aim = Math.atan2(player.y - a.y, player.x - a.x); a.face = Math.cos(a.aim) < 0 ? -1 : 1;
          if (a.reviveT <= 0) a.bubble = { text: pick(RESCUE_LINES), t: 2 };
          a.reviveT += dt;
          if (a.reviveT > 2 && a.reviveT - dt <= 2) a.bubble = { text: pick(RESCUE_LINES), t: 2 };
          if (a.reviveT >= RESCUE_TIME) { a.reviveT = 0; revive(player, '林栎把你拉起来了 · 生命 ' + REVIVE_HP); }
        }
        return;
      }
      a.hit = Math.max(0, a.hit - dt); a.recoilT = Math.max(0, (a.recoilT || 0) - dt);
      tickStatus(a, dt);
      {   // 跟着你的时候学你的姿势：你蹲他也蹲、你趴他也趴（拿着盾牌打的时候蹲在盾牌后面）
        let want = a.stanceDemo || (a.follow && player.area === a.area && !player.downed ? stanceOf(player) : 'stand');
        if (want === 'prone' && a.shield && a.target && !a.target.dead) want = 'crouch';
        if (want !== stanceOf(a)) { a.stanceFrom = stanceOf(a); a.stance = want; a.stanceK = 0; }
        tickStance(a, dt);
      }
      if (a.dive) { tickDive(a, dt); return; }
      if (a.vault) { tickVault(a, dt); return; }
      if (a.slide) { tickSlide(a, dt); return; }
      if (a.jump) { a.jump.t += dt; if (a.jump.t >= a.jump.dur) { a.jump = null; landDust(a, 3); } }
      if (tickWindup(a, dt)) return;
      if (a.hp <= 0 || a.down) return;
      if (a.area === 'water') { allySwim(a, dt); return; }   // 水下：跟着你游，不开枪
      a.fireT -= dt; a.throwCd -= dt; a.healCd -= dt; a.senseT -= dt; tickBash(a, dt);
      if (a.knocked) { updateKnocked(a, dt); return; }
      if (a.takedown) { tickTakedown(a, dt); return; }   // 林栎在处决（训练场演示）
      if (a.reloadT > 0) { a.reloadT -= dt; if (a.reloadT <= 0) finishReload(a); }
      if (a.status.frozen > 0) { a.moving = false; return; }
      if (a.hp < 45 && a.healCd <= 0 && !a.status.heals.length && !a.useAnim) {
        if (a.inv.meds.medkit) { useMed(a, 'medkit'); a.useAnim = { id: 'medkit', t: 0, dur: USE_TIME.medkit, step: 0 }; a.healCd = 6; a.bubble = { text: '我包扎一下', t: 1.5 }; }   // 只有急救包能处理伤口
      }
      if (a.hp < 35 && a.target && a.inv.meds.adrenaline > 0 && !(a.status.adrenaline > 0) && a.healCd <= 0 && !a.useAnim) {   // 伤得重还在打：给自己来一针肾上腺素
        useMed(a, 'adrenaline'); a.useAnim = { id: 'adrenaline', t: 0, dur: 1.6, step: 0 }; a.healCd = 3; a.bubble = { text: '给自己来一针肾上腺素！', t: 1.6 };
      }
      if (a.status.ammonia > 0 && a.inv.meds.energy && chance(dt * .5)) useMed(a, 'energy');
      // 闻到毒气：有面具就马上戴上
      if (a.inv.tools.gasmask && !a.maskOn && !a.useAnim && a.maskOrder !== 'off') {
        const gas = clouds.find(c => c.area === a.area && (c.kind === 'chlorine' || c.kind === 'ammonia') && c.fade < .8 && Math.hypot(a.x - c.x, a.y - c.y) < c.r + 70);
        if (gas) allyMask(true);
      }
      a.coverT = Math.max(0, (a.coverT || 0) - dt); a.shieldOrderT = Math.max(0, (a.shieldOrderT || 0) - dt);
      // 发现敌人与报点
      if (a.senseT <= 0) {
        a.senseT = .2;
        const visible = enemies.filter(e => !e.dead && e.kind !== 'dummy' && e.area === a.area && canSee(a, e, 235));
        if (visible.length) a.lastFoeT = time;
        a.seenN = visible.length;
        const fresh = visible.filter(e => !a.seen.has(e) || time - a.seen.get(e) > 9);
        for (const e of visible) a.seen.set(e, time);
        if (fresh.length) {
          for (const e of visible) e.markT = 7;
          const lead = fresh[0];
          const where = dirName(player, lead), n = visible.length, dis = visible.some(e => e.kind === 'disruptor');
          const text = '发现敌人！' + where + '方向' + (n > 1 ? ' · ' + n + ' 个' : '') + (dis ? ' · 有干扰兵，小心氨气弹' : '') + (fresh.some(e => e.kind === 'leader') ? ' · 有小队长，血厚还会连发' : '') + (fresh.some(e => e.card) ? ' · 他身上带着门禁卡' : '') + (fresh.some(e => e.shield) ? ' · 有盾牌兵，绕到侧面打' : '');
          a.bubble = { text: '⚠ ' + text, t: 2.6 };
          hooks.callout && hooks.callout(a.name + '：' + text);
          sound('callout');
        }
        const f = a.focus;   // 你用语音指令指定的敌人：看得到就先打他
        if (f && (f.dead || f.area !== a.area)) a.focus = null;
        a.target = (a.focus && !a.focus.heldBy && visible.includes(a.focus) ? a.focus : null) || visible.filter(e => !e.heldBy && dist(a, e) < 215).sort((p, q) => dist(a, p) - dist(a, q))[0] || null;
        // 子弹：有燃烧弹 / 冰冻弹就先打这些（你指定过就听你的）
        if (!tutorial && !a.ammoPick && a.reloadT <= 0) {
          const inv = a.inv, have = k => inv.ammo[k] + inMag(inv, k) > 0, best = ['incendiary', 'freeze', 'normal'].find(have);
          if (best && best !== inv.ammoType) { if (!a.target && !inv.rounds.length) inv.ammoType = best; else if (!a.target) { switchAmmo(a, best); a.bubble = { text: '先换上' + D.AMMO[best].name + '，打完再用普通弹', t: 1.6 }; } else inv.ammoType = best; }
        }
      }
      // 修护甲 / 换观察窗：附近没有敌人时自己修，站着不动
      if (a.repair && !a.repair.demo) { if (allyRepair(a, dt)) { a.moving = false; a.face = Math.cos(a.aim) < 0 ? -1 : 1; return; } }
      else if (!tutorial && !a.repair && !a.useAnim) { a.repairCd -= dt; if (a.repairCd <= 0) { a.repairCd = 1; allyMaybeRepair(a); } }
      // 盾牌：打起来举盾（盾 + 枪），敌人贴脸就只拿盾牌、用胳膊肘撞开；追着你跑远了背回去；语音指令说了算（20 秒）
      if (a.shield && !tutorial && !(a.repair?.part === 'window')) {
        const T = a.target && !a.target.dead ? a.target : null, close = !!T && dist(a, T) < 20;
        let up = !!T || a.coverT > 0;
        if (!T && a.moving && dist(a, player) > 90) up = false;
        if (a.shieldOrderT > 0) up = a.shieldOrder === 'up';
        a.shield.up = up && stanceOf(a) !== 'prone';
        if (a.shield.up) {
          a.shield.mode = close ? 'shield' : 'gunShield';
          if (close && a.bashCd <= 0 && Math.abs(angleDiff(a.aim, Math.atan2(T.y - a.y, T.x - a.x))) < .6) bash(a);
          if (T && a.shield.strobe && a.shield.cd <= 0 && dist(a, T) < 150 && !(T.status.blind > 0) && Math.abs(angleDiff(a.aim, Math.atan2(T.y - a.y, T.x - a.x))) < .3 && chance(dt * .4) && strobe(a)) a.bubble = { text: '开闪光灯！', t: 1.2 };
        } else a.shield.flashT = 0;
      }
      // 躲开危险的地方：毒气、火、冰面、要炸的手雷，还有你攥着投掷物瞄着的落点——不站在那儿等，也不往墙角里钻（挑一块走得过去的空地）
      const H = allyHazards(a), bad = H.find(h => Math.hypot(a.x - h.x, a.y - h.y) < h.r);
      let moved = false;
      if (bad) {
        if (bad.aim && a.aimSaid !== player.grenade) { a.aimSaid = player.grenade; a.bubble = { text: pick(['你扔吧，我让开！', '等等，我先让开！']), t: 1.3 }; }
        const s = allySafe(a, H, a.follow && player.area === a.area && !player.downed ? player : a);
        if (s) moved = steer(a, s.x, s.y, SPEED.allyRun * speedMod(a), dt);
        else { const d = Math.hypot(a.x - bad.x, a.y - bad.y) || 1; moved = steer(a, a.x + (a.x - bad.x) / d * 60, a.y + (a.y - bad.y) / d * 60, SPEED.allyRun * speedMod(a), dt); }
      } else if (player.area !== a.area || !a.follow) {
        let hold = a.hold || (player.area !== a.area ? { x: world.land.points.dive.x - 50, y: world.land.points.dive.y - 6 } : { x: a.x, y: a.y });
        if (H.some(h => Math.hypot(hold.x - h.x, hold.y - h.y) < h.r)) hold = allySafe(a, H, hold) || { x: a.x, y: a.y };   // 守的那个点现在危险：先在旁边等着
        if (dist(a, hold) > 10) moved = steer(a, hold.x, hold.y, SPEED.ally * speedMod(a), dt); else a.moving = false;
      } else {
        const d = dist(a, player);
        let gx = player.x - Math.cos(player.aim) * 20, gy = player.y - Math.sin(player.aim) * 14;
        if (d > 34 && H.some(h => Math.hypot(gx - h.x, gy - h.y) < h.r)) { const s = allySafe(a, H, player); if (s) { gx = s.x; gy = s.y; } }
        if (d > 34) moved = steer(a, gx, gy, (d > 90 ? SPEED.allyRun : SPEED.ally) * speedMod(a), dt);
        else a.moving = false;
        if (evac && evac.remaining <= 8) { const z = exits.find(x => x.kind === evac.kind); if (z && dist(player, z) < 60 && dist(a, z) > 20) moved = steer(a, z.x + 10, z.y + 6, SPEED.allyRun, dt); }
      }
      if (!moved && !bad) a.moving = false;
      // 射击和投掷
      const t = a.target;
      if (t && !t.dead) {
        const ang = Math.atan2(t.y - a.y, t.x - a.x);
        a.aim = lerp(a.aim, a.aim + angleDiff(a.aim, ang), Math.min(1, dt * 10));
        if (a.throwCd <= 0 && wmode(a) !== 'gunShield') {   // 一手盾一手枪的时候腾不出手扔
          // 敌人扎堆或者看到三个以上：往人堆里扔投掷物（离得近用闪光弹，远一点用手雷 / 燃烧瓶；没戴面具不往近处扔氯气）
          const group = enemies.filter(e => !e.dead && e.area === a.area && Math.hypot(e.x - t.x, e.y - t.y) < 50), d = dist(a, t), has = k => a.inv.throws[k] > 0;
          const many = group.length >= 2 || a.seenN >= 3;
          const nade = many && d > 85 && d < 175 ? (d < 120 && has('flashbang') ? 'flashbang' : ['frag', 'molotov', 'freezeNade', 'flashbang', 'chlorine'].find(k => has(k) && (k !== 'chlorine' || wearsMask(a) || d > 130))) : null;
          if (nade) { const cx = group.reduce((q, e) => q + e.x, 0) / group.length, cy = group.reduce((q, e) => q + e.y, 0) / group.length; throwItem(a, nade, cx, cy); a.throwCd = 10; a.bubble = { text: THROW_CALL[nade] || '扔' + D.THROWS[nade].name + '！', t: 1.4 }; }
          else if (a.hp < 40 && a.inv.throws.smoke > 0 && d < 160) { throwItem(a, 'smoke', a.x + Math.cos(ang) * 30, a.y + Math.sin(ang) * 30); a.throwCd = 14; a.bubble = { text: '放烟掩护！', t: 1.4 }; }
          else a.throwCd = 2;
        }
        if (!a.useAnim && Math.abs(angleDiff(a.aim, ang)) < .25 && rayClear(RAof(a), a.x, a.y, t.x, t.y, F.SHOT)) {
          if (a.burst <= 0 && a.shotT <= 0) { a.burst = 3 + Math.floor(Math.random() * 2); }
          if (a.burst > 0 && a.fireT <= 0) { if (tryFire(a, a.aim)) a.burst--; if (a.burst <= 0) a.shotT = rand(.5, .9); }
        }
        a.shotT -= dt;
      } else if (a.coverT > 0 && a.coverAt) {   // 掩护：往你指的方向点射压制
        const ang = Math.atan2(a.coverAt.y - a.y, a.coverAt.x - a.x);
        a.aim = lerp(a.aim, a.aim + angleDiff(a.aim, ang), Math.min(1, dt * 8));
        if (!a.useAnim && Math.abs(angleDiff(a.aim, ang)) < .25) {
          if (a.burst <= 0 && a.shotT <= 0) a.burst = 2 + Math.floor(Math.random() * 2);
          if (a.burst > 0 && a.fireT <= 0) { if (tryFire(a, a.aim)) a.burst--; if (a.burst <= 0) a.shotT = rand(.4, .7); }
        }
        a.shotT -= dt;
      } else if (a.moving) a.aim = lerp(a.aim, a.aim + angleDiff(a.aim, Math.atan2(player.y - a.y, player.x - a.x)), Math.min(1, dt * 4));
      if (a.inv.mag <= 6 && !t && !(a.coverT > 0) && a.reloadT <= 0) startReload(a);
      a.face = Math.cos(a.aim) < 0 ? -1 : 1;
    }

    // 林栎眼里的危险区：毒气、火、冰面、手雷（落地的和正在飞的），还有你攥着投掷物瞄着的落点
    const throwR = t => ({ frag: D.THROWS.frag.radius * .8, flashbang: D.THROWS.flashbang.radius * .45, molotov: D.THROWS.molotov.radius + 10, chlorine: D.THROWS.chlorine.radius + 8, ammoniaNade: D.THROWS.ammoniaNade.radius + 8, freezeNade: D.THROWS.freezeNade.radius + 8 })[t] || 0;
    function allyHazards(a) {
      const H = [];
      for (const c of clouds) if (c.area === a.area && c.kind !== 'smoke' && c.fade < .8) H.push({ x: c.x, y: c.y, r: Math.max(c.r, c.maxR * .8) + 8 });
      for (const f of fires) if (f.area === a.area && f.t < f.dur) H.push({ x: f.x, y: f.y, r: f.maxR + 10 });
      for (const f of frosts) if (f.area === a.area && f.t < f.dur - .5) H.push({ x: f.x, y: f.y, r: f.r + 6 });
      for (const g of grenades) { const r = g.area === a.area && throwR(g.type); if (r) H.push(g.landed || g.tx == null ? { x: g.x, y: g.y, r } : { x: g.tx, y: g.ty, r }); }
      const p = player, g = p.grenade;
      if (g && p.area === a.area && !p.downed && throwR(g.t)) {
        const tx = mouse.wx, ty = mouse.wy + 12, dx = tx - p.x, dy = ty - p.y, d = Math.hypot(dx, dy) || 1, L = Math.min(d, throwMax(p));
        H.push({ x: p.x + dx / d * L, y: p.y + dy / d * L, r: throwR(g.t), aim: true });
      }
      return H;
    }
    // 在 near 附近找一块安全、站得住、走得过去的空地（结果留 0.7 秒，免得来回晃）
    function allySafe(a, H, near) {
      const c = a.safe;
      if (c && time < c.t && Math.hypot(c.nx - near.x, c.ny - near.y) < 20 && !H.some(h => Math.hypot(c.x - h.x, c.y - h.y) < h.r + 2)) return c;
      const RA = RAof(a); let best = null, bs = 1e9;
      for (const R of [0, 24, 40, 58, 80, 106]) for (let i = 0; i < (R ? 12 : 1); i++) {
        const an = i / 12 * TAU + R * .01, x = near.x + Math.cos(an) * R, y = near.y + Math.sin(an) * R * .8;
        if (blocked(RA, x, y, a.r + 1) || (flagAt(RA, x, y) & F.DEEP)) continue;
        if (H.some(h => Math.hypot(x - h.x, y - h.y) < h.r + 4)) continue;
        const da = Math.hypot(x - a.x, y - a.y); if (da > 240) continue;
        const s = da + R * .6 + (rayClear(RA, a.x, a.y, x, y, F.MOVE) ? 0 : 80);
        if (s < bs) { bs = s; best = { x, y }; }
      }
      a.safe = best ? { ...best, t: time + .7, nx: near.x, ny: near.y } : null;
      return best;
    }
    const THROW_CALL = { flashbang: '闪光弹，投出！', frag: '手雷！注意隐蔽！', smoke: '烟雾弹！', molotov: '燃烧瓶！', freezeNade: '冷冻弹！', chlorine: '氯气弹！' };
    function allyMask(on) {
      const a = ally; if (!a || a.down || a.area === 'water') return false;
      if (on && !a.inv.tools.gasmask) return false;
      a.useAnim = { id: 'gasmask', t: 0, dur: 1.2, step: 0, on }; a.bubble = { text: on ? '我把面具戴上' : '面具先摘了', t: 1.4 };
      return true;
    }
    function allyMaybeRepair(a) {   // 安全的时候自己修：观察窗缺 5 点以上、护甲缺 8 点以上
      if (time - a.lastFoeT < 4 || a.target || a.area !== 'land' || dist(a, player) > 100 || a.status.frozen > 0) return;
      if (a.shield && D.SHIELD.window - a.shield.window >= 5 && kitPts(a.inv, 'glasskit') > .05) { a.repair = { part: 'window', t: 0 }; a.shield.up = false; a.bubble = { text: '趁现在换块观察窗', t: 1.6 }; return; }
      if ((armorMissing(a, 'vest') >= 8 || armorMissing(a, 'helmet') >= 8) && kitPts(a.inv, 'armorkit') > .05) { a.repair = { part: armorMissing(a, 'vest') >= armorMissing(a, 'helmet') ? 'vest' : 'helmet', t: 0 }; a.bubble = { text: '我修一下护甲', t: 1.6 }; }
    }
    function allyRepair(a, dt) {   // 返回 true = 还在修
      const r = a.repair;
      if (a.target || a.area !== 'land' || dist(a, player) > 140 || a.status.frozen > 0) { a.repair = null; return false; }
      r.t += dt;
      if (r.part === 'window') {
        const sh = a.shield, pts = kitPts(a.inv, 'glasskit'), miss = sh ? D.SHIELD.window - sh.window : 0;
        if (!sh || miss < .05 || pts < .05) { if (sh && miss < .05) sh.window = D.SHIELD.window; a.repair = null; a.bubble = { text: miss < .05 ? '观察窗换好了' : '观察窗修复包用完了', t: 1.4 }; sound('heal'); return false; }
        sh.up = false; sh.window = Math.min(D.SHIELD.window, sh.window + useKit(a.inv, 'glasskit', Math.min(10 * dt, miss, pts)));
        return true;
      }
      const parts = r.part === 'all' ? ['vest', 'helmet'] : [r.part], q = parts.find(k => armorMissing(a, k) > 0), pts = kitPts(a.inv, 'armorkit');
      if (!q || pts < .05) { a.repair = null; a.bubble = { text: !q ? '护甲修好了' : '维修包用完了', t: 1.4 }; sound('heal'); return false; }
      a.armor[q][0] = Math.min(D.ARMOR_MAX[q], (a.armor[q][0] || 0) + useKit(a.inv, 'armorkit', Math.min(25 * dt, armorMissing(a, q), pts)));
      return true;
    }
    /* ================= 语音指令（5 号列表）：告诉林栎干什么、装备什么 ================= */
    const aimPt = () => ({ x: mouse.wx, y: mouse.wy + 12 });
    const VOICE = [
      { key: 'follow', icon: 'v_follow', name: () => ally.follow ? '原地待命' : '跟我来', tip: '让林栎跟着你 / 在这里守着' },
      { key: 'attack', icon: 'v_attack', name: '打我瞄的人', tip: '把鼠标指着的敌人标给林栎，他看得到就先打这个' },
      { key: 'cover', icon: 'v_cover', name: '掩护我', tip: '林栎对着你瞄的方向点射压制 5 秒' },
      ...['frag', 'flashbang', 'smoke'].map(k => ({ key: 'throw:' + k, icon: k, name: { frag: '扔手雷', flashbang: '扔闪光弹', smoke: '扔烟雾弹' }[k], need: () => ally.inv.throws[k] > 0, line: () => '他还有 ' + ally.inv.throws[k], tip: '让林栎往你瞄的地方扔' + D.ITEMS[k].name })),
      { key: 'shield', icon: 'shield', name: () => ally.shield.up ? '背盾' : '举盾', need: () => !!ally.shield, line: () => '窗 ' + Math.floor(ally.shield.window), tip: '让林栎举起 / 背上盾牌（20 秒内听你的）' },
      { key: 'mask', icon: 'gasmask', name: () => ally.maskOn ? '摘面具' : '戴面具', need: () => ally.inv.tools.gasmask > 0, tip: '让林栎戴上 / 摘下防毒面具' },
      { key: 'ammo', icon: () => D.AMMO[nextAllyAmmo()].item, name: () => '换' + D.AMMO[nextAllyAmmo()].name, need: () => nextAllyAmmo() !== ally.inv.ammoType, line: () => '他：' + (ally.inv.ammo[nextAllyAmmo()] + inMag(ally.inv, nextAllyAmmo())) + ' 发', tip: '让林栎换一种子弹（以后就听你的，不再自己挑）' },
      { key: 'heal', icon: 'medkit', name: '包扎', need: () => ally.hp < 100 && kitPts(ally.inv, 'medkit') > .05, line: () => '生命 ' + Math.ceil(ally.hp), tip: '让林栎用他的急救包包扎' },
      { key: 'fix', icon: 'armorkit', name: '修护甲', need: () => (armorMissing(ally, 'vest') > 0 || armorMissing(ally, 'helmet') > 0) && kitPts(ally.inv, 'armorkit') > .05, line: () => armorSum(ally, 'helmet') + '/' + armorSum(ally, 'vest'), tip: '让林栎用他的维修包修护甲（有敌人时会停下）' },
    ];
    function nextAllyAmmo() {
      const inv = ally.inv, order = D.AMMO_ORDER, i = order.indexOf(inv.ammoType);
      for (let k = 1; k <= order.length; k++) { const t = order[(i + k) % order.length]; if (inv.ammo[t] + inMag(inv, t) > 0) return t; }
      return inv.ammoType;
    }
    function voiceCmd(key, byKey) {   // byKey：按 T 直接喊“跟上 / 原地待命”（不算教程里的“用语音指令列表”）
      const a = ally; if (!a || a.down || a.dead) { if (byKey) { notice(ally ? '林栎倒下了，先把他救起来' : '这次没有队友'); sound('denied'); } return; }
      const v = VOICE.find(x => x.key === key); if (!v) return;
      const said = typeof v.name === 'function' ? v.name() : v.name;
      let reply = '收到！';
      if (key === 'follow') { a.follow = !a.follow; a.hold = a.follow ? null : { x: a.x, y: a.y }; reply = a.follow ? '收到，跟上你！' : '收到，我在这里守着！'; }
      else if (key === 'attack') {
        const p = aimPt(), e = enemies.filter(o => !o.dead && o.kind !== 'dummy' && o.area === a.area && Math.hypot(o.x - p.x, o.y - p.y) < 40).sort((m, n) => Math.hypot(m.x - p.x, m.y - p.y) - Math.hypot(n.x - p.x, n.y - p.y))[0];
        if (e) { a.focus = e; e.markT = 7; reply = '收到，打他！'; } else reply = '你指的地方没看到敌人';
      }
      else if (key === 'cover') { a.coverT = 5; a.coverAt = aimPt(); reply = '掩护你！'; }
      else if (key.startsWith('throw:')) {
        const k = key.slice(6), p = aimPt(), danger = k !== 'smoke' && [player, a].some(o => Math.hypot(o.x - p.x, o.y - p.y) < (k === 'frag' ? 70 : 60));
        if (a.area !== 'land') reply = '水下扔不了';
        else if (danger) reply = '太近了，会伤到我们自己！';
        else if (throwItem(a, k, p.x, p.y)) { a.throwCd = Math.max(a.throwCd, 5); a.aim = Math.atan2(p.y - a.y, p.x - a.x); reply = THROW_CALL[k]; }
        else reply = '我没有' + D.ITEMS[k].name + '了';
      }
      else if (key === 'shield') { if (a.shield) { a.shieldOrder = a.shield.up ? 'down' : 'up'; a.shieldOrderT = 20; a.shield.up = a.shieldOrder === 'up'; if (a.shield.up) a.shield.mode = 'gunShield'; else a.shield.flashT = 0; if (a.repair?.part === 'window') a.repair = null; reply = a.shield.up ? '盾牌举起来了！' : '盾牌背上了'; } }
      else if (key === 'mask') { const on = !a.maskOn; a.maskOrder = on ? 'on' : 'off'; reply = allyMask(on) ? (on ? '戴上面具！' : '面具摘了') : '现在戴不了'; }
      else if (key === 'ammo') { const t = nextAllyAmmo(); a.ammoPick = true; switchAmmo(a, t); reply = '换' + D.AMMO[t].name + '！'; }
      else if (key === 'heal') { if (useMed(a, 'medkit')) { a.useAnim = { id: 'medkit', t: 0, dur: USE_TIME.medkit, step: 0 }; a.healCd = 6; reply = '我包扎一下'; } else reply = '没有急救包了'; }
      else if (key === 'fix') { a.repair = { part: 'all', t: 0 }; reply = a.target ? '有敌人，打完再修！' : '我修一下护甲'; }
      player.bubble = { text: said, t: 1.6 };
      sound('radio'); sound('voice', { text: said, pitch: 1 }); sound('voice', { text: reply, pitch: .75 });
      a.bubble = { text: reply, t: 1.8 };
      hooks.callout && hooks.callout('你：' + said + ' · ' + a.name + '：' + reply);
      if (!byKey) { tut.flags.voice = true; tut.flags['voice_' + key.split(':')[0]] = true; }
    }

    /* ================= 敌人 ================= */
    function updateEnemy(e, dt) {
      if (e.dead) {
        e.deadT += dt;
        if (!e.boxed && e.deadT >= (e.deathKind === 'takedown' ? 0 : e.deathKind === 'frozen' ? .15 : e.deathKind === 'fire' ? .75 : .6)) boxEnemy(e);   // 被处决的：动画一结束就变成盒子
        return;
      }
      if (e.kind === 'dummy') { e.hit = Math.max(0, e.hit - dt); e.wobble = Math.max(0, (e.wobble || 0) - dt); return; }
      e.hit = Math.max(0, e.hit - dt); e.recoilT = Math.max(0, (e.recoilT || 0) - dt); e.markT = Math.max(0, e.markT - dt); e.alert = Math.max(0, e.alert - dt); e.question = Math.max(0, e.question - dt);
      if (e.bubble) { e.bubble.t -= dt; if (e.bubble.t <= 0) e.bubble = null; }
      tickStatus(e, dt);
      if (e.dead || e.hp <= 0) return;
      const st = e.status;
      if (st.frozen > 0) { e.moving = false; return; }
      if (e.heldBy) { e.moving = false; if (!e.heldBy.takedown || e.heldBy.takedown.e !== e) e.heldBy = null; return; }   // 被人从背后捂住嘴：动不了、喊不出来
      e.fireT -= dt; e.cd -= dt; e.throwCd -= dt; e.senseT -= dt; tickBash(e, dt);
      const sp = speedMod(e);
      if (e.knocked) { updateKnocked(e, dt); return; }   // 被撞倒在地上：开不了枪、扔不了东西
      if (tickWindup(e, dt)) return;   // 攥着投掷物、拔拉环：马上要扔出去了
      if (e.shield) e.shield.up = !e.prone && (e.state === 'combat' || e.state === 'alert' || e.state === 'scout' || !!e.block);   // 巡逻时盾牌背在背上
      // 看到你们扔过来的闪光弹：第一个看到的人喊一声
      if (!(st.blind > 0) && e.state !== 'burning') {
        const fb = grenades.find(g => g.type === 'flashbang' && !g.warned && (g.owner === player || g.owner === ally) && g.area === e.area && g.t > .1 && Math.hypot(g.x - e.x, g.y - e.y) < 120);
        if (fb && rayClear(RAof(e), e.x, e.y - 12, fb.x, fb.y - 3, F.SIGHT)) { fb.warned = true; e.bubble = { text: pick(['闪光弹！', '闪光弹！别看！']), t: 1.3 }; sound('shout', e.area === player.area ? Math.max(0, 1 - dist(e, player) / 400) : 0); }
      }
      // 看到脚边的手雷：喊一声，往远离手雷的方向飞扑、趴下（破片大多从头顶飞过去），炸完再爬起来
      if (e.prone) { updateProne(e, dt); return; }
      // 有盾牌的士兵：看到你们扔过来的手雷，可能冲过去，用盾牌挡在手雷和队友中间
      if (e.block) { if (updateBlock(e, dt)) return; }
      else if (e.shield && e.state !== 'burning' && !(st.blind > 0)) {
        const g = grenades.find(g => g.type === 'frag' && (g.owner === player || g.owner === ally) && g.area === e.area && g.t > .15 && (g.landed || g.z < 6) && !g.blocker && !(g.judged && g.judged.has(e)) && Math.hypot(g.x - e.x, g.y - e.y) < 110);
        if (g && !inCloud(e, 'smoke') && rayClear(RAof(e), e.x, e.y - 12, g.x, g.y - 3, F.SIGHT)) { (g.judged ||= new Set()).add(e); if (chance(.7) && startBlock(e, g)) return; }
      }
      if (e.state !== 'burning') {
        const g = grenades.find(g => g.type === 'frag' && g.area === e.area && g.t > .15 && (g.landed || g.z < 6) && Math.hypot(g.x - e.x, g.y - e.y) < 100);
        if (g && !inCloud(e, 'smoke') && !(st.blind > 0) && rayClear(RAof(e), e.x, e.y - 12, g.x, g.y - 3, F.SIGHT)) { startDive(e, g); return; }
      }
      // 毒气：逃出去
      const gas = clouds.find(c => c.area === e.area && (c.kind === 'chlorine' || c.kind === 'ammonia') && c.fade < .8 && Math.hypot(e.x - c.x, e.y - c.y) < c.r + 4);
      if (gas && e.state !== 'burning' && gas.kind === 'chlorine') {
        const d = Math.hypot(e.x - gas.x, e.y - gas.y) || 1;
        steer(e, e.x + (e.x - gas.x) / d * 50, e.y + (e.y - gas.y) / d * 50, SPEED.enemyRun * sp, dt);
        if (!e.bubble && chance(dt)) e.bubble = { text: '咳…毒气！', t: 1 };
        e.walkT += dt * 5;
        return;
      }
      const hot = e.state !== 'burning' && fires.find(f => f.area === e.area && f.t < f.dur && Math.hypot(e.x - f.x, (e.y - f.y) / .7) < f.r + 8);
      if (hot) {
        const d = Math.hypot(e.x - hot.x, e.y - hot.y) || 1;
        steer(e, e.x + (e.x - hot.x) / d * 40, e.y + (e.y - hot.y) / d * 40, SPEED.enemyRun * sp, dt);
        e.walkT += dt * 5;
        return;
      }
      // 踩在冰面上：愣一下（约 0.8 秒）才反应过来往外走（冰上走得慢，站在中间的人可能还没走出去就被冻住）
      const ice = e.state !== 'burning' && (st.iceT || 0) > .8 && onIce(e);
      if (ice) {
        const d = Math.hypot(e.x - ice.x, e.y - ice.y) || 1;
        steer(e, e.x + (e.x - ice.x) / d * 40, e.y + (e.y - ice.y) / d * 40, SPEED.enemyRun * sp, dt);
        if (!e.bubble && chance(dt * .8)) e.bubble = { text: pick(['脚下好冰！快出去！', '冻死了…快走！']), t: 1.1 };
        e.walkT += dt * 5;
        return;
      }
      // 着火：先慌乱跑两步，然后倒在地上打滚扑火；有同伴来帮忙时更容易扑灭
      if (e.state === 'burning') {
        e.moving = false;
        if (e.burnPhase === 'panic') {
          e.panicT -= dt;
          const ox = e.x, oy = e.y;
          moveActor(e, Math.cos(e.panic) * SPEED.enemyRun * dt, Math.sin(e.panic) * SPEED.enemyRun * dt);
          if (Math.hypot(e.x - ox, e.y - oy) < .2) e.panic += Math.PI / 2;
          e.moving = true; e.walkT += dt * 5; e.aim = e.panic; e.face = Math.cos(e.aim) < 0 ? -1 : 1;
          if (e.panicT <= 0) { e.burnPhase = 'down'; e.downT = 0; e.tryT = rand(.8, 1.1); e.bubble = { text: pick(['倒地扑火！', '快帮我灭火！']), t: 1.2 }; }
          return;
        }
        if (e.burnPhase === 'down') {
          e.downT += dt;
          if (e.downT > .3) { const dir = Math.sin((e.downT - .3) * 2.4) >= 0 ? 1 : -1; moveActor(e, dir * 16 * dt, 0); e.rollPh = (e.rollPh || 0) + dir * dt * 9; }   // 在地上来回翻滚，把火压灭
          const helper = enemies.find(h => h.helpTarget === e && h.state === 'helping' && !h.dead && Math.hypot(h.x - e.x, h.y - e.y) < 18);
          e.tryT -= dt * (helper ? 1.6 : 1);
          if (e.tryT <= 0) { e.tryT = rand(.8, 1.1); if (chance(helper ? .45 : .25)) extinguishEnemy(e, helper); else if (!e.bubble && chance(.45)) e.bubble = { text: pick(['还在烧！', '灭不掉！', '好烫好烫！']), t: 1 }; }
          return;
        }
        if (e.burnPhase === 'getup') {
          e.getupT -= dt;
          if (e.getupT <= 0) {
            e.burnPhase = null;
            const t = nearestFriendly(e);
            if (t && canSee(e, t, 260)) spot(e, t, .3);
            else if (t && dist(e, t) < 420) { e.state = 'combat'; e.target = t; e.lastSeen = { x: t.x + rand(-30, 30), y: t.y + rand(-30, 30) }; e.sees = false; e.lostT = 0; e.rushing = true; }   // 火灭了，接着找你算账
            else { e.state = 'alert'; e.alertT = 12; e.lastSeen = t ? { x: t.x + rand(-40, 40), y: t.y + rand(-40, 40) } : e.lastSeen; }
          }
          return;
        }
      }
      // 又被闪瞎又耳鸣：分不清谁是谁，到处乱开枪，会打到自己人；被自己人打到会还手（内讧）；缓过来以后一起集火打你们
      if (st.blind > 0 && st.dazed > 0) { panicFire(e, dt); return; }
      if (e.wasConfused) {
        e.wasConfused = false; e.infight = null; e.burst = 0; e.panicAim = null;
        const o = nearestFriendly(e);
        if (o) { e.state = 'combat'; e.target = o; e.lastSeen = { x: o.x, y: o.y }; e.sees = false; e.lostT = 0; e.rushing = true; e.react = 0; e.helpTarget = null; }
        e.bubble = { text: pick(['看清了！集火！', '别打了，是自己人！先打他们！', '能看见了，打他们！']), t: 1.6 };
      }
      // 帮着火的同伴扑火
      e.helpCheckT = (e.helpCheckT ?? 0) - dt;
      if (e.state === 'helping') {
        const b = e.helpTarget;
        if (!b || b.dead || b.state !== 'burning') { e.helpTarget = null; e.state = 'alert'; e.alertT = 10; if (!e.lastSeen && b) e.lastSeen = { x: b.x, y: b.y }; }
        else {
          const d = Math.hypot(b.x - e.x, b.y - e.y);
          if (d > 14) steer(e, b.x + (e.x < b.x ? -9 : 9), b.y + 2, SPEED.enemyRun * sp, dt);
          else { e.moving = false; if (chance(dt * 10)) particle(b.x + rand(-7, 7), b.y - rand(2, 8), { vx: rand(-12, 12), vy: rand(-22, -8), life: .7, size: rand(2, 4), color: '#b8b4ac', area: b.area, soft: true, grow: 3 }); }
          e.aim = Math.atan2(b.y - e.y, b.x - e.x);
          if (!e.bubble && d < 60) e.bubble = { text: pick(['坚持住，我来帮你扑火！', '别动，我帮你拍灭！']), t: 1.6 };
        }
        e.face = Math.cos(e.aim) < 0 ? -1 : 1;
        return;
      }
      if (e.helpCheckT <= 0) {
        e.helpCheckT = rand(.3, .5);
        const busyFighting = e.state === 'combat' && e.sees && e.target && dist(e, e.target) < 170;
        if (!busyFighting) {
          const b = enemies.find(o => o !== e && !o.dead && o.state === 'burning' && o.area === e.area && Math.hypot(o.x - e.x, o.y - e.y) < 150 && !enemies.some(h => h.helpTarget === o && h.state === 'helping'));
          if (b) { e.state = 'helping'; e.helpTarget = b; e.react = 0; e.path = []; return; }
        }
      }
      // 感知：警惕时视野更大
      if (e.senseT <= 0 && !(st.blind > 0)) {   // 被频闪灯晃得看不清时认不出人
        e.senseT = rand(.16, .24);
        const blind = inCloud(e, 'smoke');
        let seen = null;
        for (const t of [player, ally]) {
          if (!t || t.down || t.hp <= 0 || t.area !== e.area) continue;
          const d = dist(e, t), off = Math.abs(angleDiff(e.aim, Math.atan2(t.y - e.y, t.x - e.x)));
          const wary = e.state === 'alert' || e.state === 'scout';
          const sneakBehind = !wary && off > 1.9 && stanceOf(t) !== 'stand';   // 蹲着潜行摸到背后：余光扫不到（站着走有脚步声，会被听到）
          const sk = stealthK(t, e), fov = e.state === 'combat' || (d < 60 * sk && !sneakBehind) || (wary ? (d < 150 * sk || off < 1.5) : off < 1.2);   // 蹲着、趴着：离得很近才会被余光扫到
          if (!fov) continue;
          if (blind && d > 22) continue;
          if (inCloud(t, 'smoke') && d > 22) continue;
          if (canSee(e, t, (e.state === 'combat' ? 260 : wary ? 245 : 215) * sk)) { if (!seen || d < dist(e, seen)) seen = t; }
        }
        if (seen) spot(e, seen, e.state === 'alert' || e.state === 'scout' ? rand(.25, .4) : rand(.45, .7));
        else e.sees = false;
      }
      if (e.react > 0) { e.react -= dt; if (e.target) e.aim = lerp(e.aim, e.aim + angleDiff(e.aim, Math.atan2(e.target.y - e.y, e.target.x - e.x)), Math.min(1, dt * 6)); e.moving = false; return; }
      switch (e.state) {
        case 'patrol': patrol(e, dt, sp); break;
        case 'scout': {
          // 侦察兵：小心地往动静那边摸过去，看到人就喊全队开火；没发现就回去报告
          e.alertT -= dt;
          if (e.lastSeen && Math.hypot(e.x - e.lastSeen.x, e.y - e.lastSeen.y) > 14) {
            steer(e, e.lastSeen.x, e.lastSeen.y, SPEED.enemy * 1.1 * sp, dt);
            const look = Math.atan2(e.lastSeen.y - e.y, e.lastSeen.x - e.x) + Math.sin(time * 2.6 + e.x) * .6;
            e.aim = lerp(e.aim, e.aim + angleDiff(e.aim, look), Math.min(1, dt * 4));
          } else { e.moving = false; e.aim += Math.sin(time * 1.6 + e.y) * dt * 2.8; e.scoutWait += dt; if (e.scoutWait > 3) endScout(e); }
          if (e.state === 'scout' && e.alertT <= 0) endScout(e);
          break;
        }
        case 'alert': {
          // 警惕：端着枪往声音的方向走，左右扫视，一段时间没发现就回去巡逻；被小队长命令原地警戒的就站着看
          e.alertT -= dt;
          if (e.hold) {
            e.moving = false;
            if (e.lastSeen) { const look = Math.atan2(e.lastSeen.y - e.y, e.lastSeen.x - e.x) + Math.sin(time * 1.4 + e.x) * .5; e.aim = lerp(e.aim, e.aim + angleDiff(e.aim, look), Math.min(1, dt * 3)); }
            const b = e.kind === 'leader' ? e : e.boss;
            if (e.alertT <= 0 || (b && !b.dead && !b.scout && b !== e && b.state === 'patrol')) { e.state = 'patrol'; e.hold = false; e.lastSeen = null; }
            if (e.state === 'alert' && e.kind === 'leader' && e.alertT <= 0) { e.state = 'patrol'; e.hold = false; }
            break;
          }
          if (e.lastSeen && Math.hypot(e.x - e.lastSeen.x, e.y - e.lastSeen.y) > 16) {
            steer(e, e.lastSeen.x, e.lastSeen.y, SPEED.enemy * 1.25 * sp, dt);
            const look = Math.atan2(e.lastSeen.y - e.y, e.lastSeen.x - e.x) + Math.sin(time * 2.2 + e.x) * .5;
            e.aim = lerp(e.aim, e.aim + angleDiff(e.aim, look), Math.min(1, dt * 4));
          } else { e.moving = false; e.aim += Math.sin(time * 1.3 + e.y) * dt * 2.4; }
          if (e.alertT <= 0) { e.state = 'patrol'; e.lastSeen = null; }
          break;
        }
        case 'combat': combat(e, dt, sp); break;
      }
      e.face = Math.cos(e.aim) < 0 ? -1 : 1;
    }
    function panicFire(e, dt) {
      e.wasConfused = true; e.moving = false;
      if (e.state === 'helping') { e.helpTarget = null; e.state = 'alert'; e.alertT = 10; }
      const t = e.infight && !e.infight.dead && e.infight.hp > 0 && e.infight.area === e.area ? e.infight : null;
      e.panicT = (e.panicT ?? 0) - dt;
      if (t) e.panicAim = Math.atan2(t.y - e.y, t.x - e.x);
      else if (e.panicT <= 0 || e.panicAim == null) {   // 隔一会儿换个方向：大多朝着附近模模糊糊的人影，不管是谁
        e.panicT = rand(.5, 1.1); e.burst = 2 + Math.floor(Math.random() * 3);
        const near = [player, ally, ...enemies].filter(o => o && o !== e && !o.dead && !o.down && o.hp > 0 && o.area === e.area && o.kind !== 'dummy' && dist(o, e) < 200);
        const o = near.length && chance(.75) ? pick(near) : null;
        e.panicAim = o ? Math.atan2(o.y - e.y, o.x - e.x) + rand(-.3, .3) : e.aim + rand(-1.5, 1.5);
        if (!e.bubble && chance(.45)) e.bubble = { text: pick(['看不见！看不见！', '谁？！谁在那？！', '我什么都听不见！', '在哪？！']), t: 1.1 };
      }
      e.aim = lerp(e.aim, e.aim + angleDiff(e.aim, e.panicAim), Math.min(1, dt * 5));
      e.face = Math.cos(e.aim) < 0 ? -1 : 1;
      if (wmode(e) === 'shield' || e.status.flinch > 0 || e.fireT > 0 || (!t && e.burst <= 0)) return;
      fireBullet(e, e.aim + rand(-.3, .3), { speed: 290, dmg: 6, ammo: 'enemy', color: '#ff9a6a', flash: '#ffd0a0', life: 1, team: 'b' });
      e.shotAt = time; e.fireT = t ? .22 : .12; if (!t) e.burst--;
      sound('enemyShot', e.area === player.area ? Math.max(0, 1 - dist(e, player) / 400) : 0);
      noise(e.x, e.y, 200, e.area);
    }
    // 盾牌兵挡手雷：跑到手雷和队友中间，盾牌正对着手雷（来不及跑过去就原地转身挡住自己）
    function startBlock(e, g) {
      const mates = enemies.filter(o => o !== e && !o.dead && o.hp > 0 && o.kind !== 'dummy' && o.area === e.area && Math.hypot(o.x - g.x, o.y - g.y) < 120);
      const cx = mates.length ? mates.reduce((q, o) => q + o.x, 0) / mates.length : e.x, cy = mates.length ? mates.reduce((q, o) => q + o.y, 0) / mates.length : e.y;
      const gd = Math.hypot(cx - g.x, cy - g.y) || 1, gap = Math.min(20, gd * .6), left = (g.fuse || 3) - g.t;
      let bx = g.x + (cx - g.x) / gd * gap, by = g.y + (cy - g.y) / gd * gap;
      const need = Math.hypot(bx - e.x, by - e.y) / (SPEED.enemyRun * .75);
      if (need > left - .3 || blocked(RAof(e), bx, by, 4)) { bx = e.x; by = e.y; }
      e.block = { g, x: bx, y: by }; g.blocker = e; g.shouted = true;
      e.burst = 0; e.retreatT = 0; e.helpTarget = null; if (e.state === 'helping') { e.state = 'alert'; e.alertT = 10; }
      if (e.shield) e.shield.up = true;
      e.bubble = { text: pick(['手雷！躲在我身后！', '我来挡！都躲到我后面！', '我来保护你们！']), t: 1.8 };
      sound('shout', e.area === player.area ? Math.max(0, 1 - dist(e, player) / 400) : 0);
      return true;
    }
    function updateBlock(e, dt) {
      const B = e.block, g = B.g;
      if (!grenades.includes(g) || e.state === 'burning') {   // 炸完了：喊一声，接着找扔手雷的人
        e.block = null;
        e.bubble = { text: pick(['都没事吧？', '挡住了！接着打！']), t: 1.4 };
        const o = g.owner;
        if (e.state !== 'combat' && e.state !== 'burning' && o && (o === player || o === ally) && !o.down && !o.downed && o.hp > 0 && o.area === e.area) { e.state = 'combat'; e.target = o; e.lastSeen = { x: o.x + rand(-30, 30), y: o.y + rand(-30, 30) }; e.sees = false; e.lostT = 0; }
        return false;
      }
      if (Math.hypot(B.x - e.x, B.y - e.y) > 3) steer(e, B.x, B.y, SPEED.enemyRun * speedMod(e), dt); else e.moving = false;
      const ang = Math.atan2(g.y - e.y, g.x - e.x);
      e.aim = lerp(e.aim, e.aim + angleDiff(e.aim, ang), Math.min(1, dt * 12)); e.face = Math.cos(e.aim) < 0 ? -1 : 1;
      return true;
    }
    // 盾牌兵护着队友：挑一个离得近的队友（优先小队长、伤得重的），站到他和你之间，盾牌对着你
    function guardWard(e, t, d, dt) {
      e.wardT = (e.wardT ?? 0) - dt;
      let w = e.ward;
      if (w && (w.dead || w.hp <= 0 || w.area !== e.area || w.state !== 'combat' || dist(w, e) > 160)) { if (w.guardedBy === e) w.guardedBy = null; w = e.ward = null; }
      if (e.wardT <= 0) {
        e.wardT = rand(1.2, 1.8);
        let best = null, bs = 1e9;
        for (const o of enemies) {
          if (o === e || o.dead || o.hp <= 0 || o.kind === 'dummy' || o.area !== e.area || o.shield || o.state !== 'combat' || busyEnemy(o) || o.knocked) continue;
          if (o.guardedBy && o.guardedBy !== e && !o.guardedBy.dead && o.guardedBy.ward === o) continue;   // 已经有别的盾牌兵护着了
          const od = dist(o, e); if (od > 140) continue;
          const sc = od - (o.kind === 'leader' ? 50 : 0) - (1 - o.hp / o.maxHp) * 40;
          if (sc < bs) { bs = sc; best = o; }
        }
        if (best !== w) {
          if (w && w.guardedBy === e) w.guardedBy = null;
          e.ward = w = best;
          if (w) {
            w.guardedBy = e;
            if (time - (e.guardSaid ?? -99) > 8) { e.guardSaid = time; e.bubble = { text: pick(['我来保护你！', '躲在我身后！', '我来掩护你！']), t: 1.7 }; if (chance(.5)) w.bubble = { text: pick(['好，靠你了！', '收到，跟着你！']), t: 1.4 }; }
          }
        }
      }
      if (!w || d < 26) return false;   // 你冲到跟前了：先对付你
      const wd = dist(w, t) || 1, gap = Math.min(18, wd * .45);
      const gx = w.x + (t.x - w.x) / wd * gap, gy = w.y + (t.y - w.y) / wd * gap;
      if (Math.hypot(e.x - gx, e.y - gy) > 4) steer(e, gx, gy, SPEED.enemyRun * .85 * speedMod(e), dt); else e.moving = false;
      return true;
    }
    const wardHeld = e => !!e.guardedBy && e.guardedBy.ward === e && !e.guardedBy.dead && e.guardedBy.hp > 0 && dist(e, e.guardedBy) < 34;   // 有盾牌兵挡在前面：站着别乱跑
    // 第一个看到手雷的人喊“手榴弹，小心！注意躲避！”，其他人喊“卧倒！”
    function startDive(e, g) {
      const away = Math.atan2(e.y - g.y, e.x - g.x) + rand(-.35, .35);
      e.prone = { phase: 'dive', t: 0, ang: away, g };
      e.aim = away; e.face = Math.cos(away) < 0 ? -1 : 1; e.moving = false; e.burst = 0; e.retreatT = 0;
      if (e.state === 'helping') { e.helpTarget = null; e.state = 'alert'; e.alertT = 10; }
      if (!g.shouted) { g.shouted = true; e.bubble = { text: '手榴弹，小心！注意躲避！', t: 1.8 }; sound('shout', e.area === player.area ? Math.max(0, 1 - dist(e, player) / 400) : 0); }
      else e.bubble = { text: pick(['卧倒！', '趴下！']), t: 1.1 };
    }
    function updateProne(e, dt) {
      const P = e.prone; P.t += dt; e.moving = false;
      if (P.phase === 'dive') {
        moveActor(e, Math.cos(P.ang) * 135 * dt, Math.sin(P.ang) * 135 * dt);
        if (P.t >= .32) { P.phase = 'down'; P.t = 0; for (let k = 0; k < 6; k++) particle(e.x + rand(-8, 8), e.y, { vx: rand(-20, 20), vy: rand(-14, -4), life: .5, size: 2, color: '#8a7a5a', area: e.area, soft: true }); }
      } else if (P.phase === 'down') {
        if (!grenades.includes(P.g)) { P.wait = (P.wait ?? rand(.4, .8)) - dt; if (P.wait <= 0) { P.phase = 'up'; P.t = 0; } }
        else if (P.t > 5) { P.phase = 'up'; P.t = 0; }
      } else if (P.t >= .4) {
        e.prone = null;
        const o = P.g.owner;
        if (e.state !== 'combat' && o && (o === player || o === ally) && !o.down && !o.downed && o.hp > 0) { e.state = 'combat'; e.target = o; e.lastSeen = { x: o.x + rand(-30, 30), y: o.y + rand(-30, 30) }; e.sees = false; e.lostT = 0; }
        if (!e.bubble) e.bubble = { text: pick(['没事吧？接着打！', '起来，干他！']), t: 1.2 };
      }
    }
    function extinguishEnemy(e, helper) {
      e.status.burn = 0; e.burnPhase = 'getup'; e.getupT = .45;
      for (let k = 0; k < 10; k++) particle(e.x + rand(-6, 6), e.y - 4, { vx: rand(-20, 20), vy: rand(-24, -6), life: .9, size: 4, color: '#8a8680', area: e.area, soft: true, grow: 4 });
      e.bubble = { text: helper ? '谢了兄弟！' : '火灭了…找到你了！', t: 1.6 };
      if (helper) { helper.bubble = { text: '没事了，起来打！', t: 1.4 }; helper.helpTarget = null; helper.state = 'alert'; helper.alertT = 10; helper.lastSeen = e.lastSeen || helper.lastSeen; }
    }
    function patrol(e, dt, sp) {
      if (e.route) {
        if (e.leader && !e.leader.dead && e.leader.state === 'patrol') {
          const L = e.leader, ang = L.aim;
          const tx = L.x + Math.cos(ang) * e.offset.x - Math.sin(ang) * e.offset.y, ty = L.y + Math.sin(ang) * e.offset.x + Math.cos(ang) * e.offset.y;
          if (Math.hypot(tx - e.x, ty - e.y) > 6) steer(e, tx, ty, SPEED.enemy * 1.25 * sp, dt); else e.moving = false;
          e.aim = lerp(e.aim, e.aim + angleDiff(e.aim, L.aim), Math.min(1, dt * 3));
          return;
        }
        const wp = e.route[e.routeI % e.route.length];
        if (Math.hypot(wp[0] - e.x, wp[1] - e.y) < 10) e.routeI = (e.routeI + 1) % e.route.length;
        steer(e, wp[0], wp[1], SPEED.enemy * sp, dt);
        e.aim = lerp(e.aim, e.aim + angleDiff(e.aim, Math.atan2(wp[1] - e.y, wp[0] - e.x)), Math.min(1, dt * 3));
        return;
      }
      e.wanderT -= dt;
      if (!e.wander || e.wanderT <= 0) { e.wander = randomFree(RAof(e), e.anchor.x, e.anchor.y, e.anchor.r); e.wanderT = rand(3, 7); }
      if (Math.hypot(e.wander.x - e.x, e.wander.y - e.y) > 6) {
        steer(e, e.wander.x, e.wander.y, SPEED.enemy * .8 * sp, dt);
        e.aim = lerp(e.aim, e.aim + angleDiff(e.aim, Math.atan2(e.wander.y - e.y, e.wander.x - e.x)), Math.min(1, dt * 3));
      } else { e.moving = false; e.aim += Math.sin(time * .7 + e.x) * dt * .8; }
    }
    // 敌人投掷物和喊话
    const TAUNT = { frag: ['给你吃个小甜瓜！'], flashbang: ['闪光弹，投出！', '闪光弹，投出！', '闭上眼睛！', '听个响！'], molotov: ['来尝点热乎的！', '变成烧烤吧！', '我看看你到底有多耐热！'], chlorine: ['这个可不好闻！'], freezeNade: ['给你降降温！'], smoke: ['来点烟雾！', '来点掩护！'], ammoniaNade: ['尝尝氨气弹！'] };
    function enemyThrow(e, tx, ty, want) {
      if (e.windup) return false;
      const g = e.gear || {};
      let type = want && g[want] > 0 ? want : null;
      if (!type && !want) { const opts = ['frag', 'flashbang', 'molotov', 'chlorine', 'freezeNade'].filter(k => g[k] > 0); if (e.kind === 'disruptor') opts.push('ammoniaNade'); if (!opts.length) return false; type = pick(opts); }
      if (!type) return false;
      if (type !== 'smoke' && enemies.some(o => o !== e && !o.dead && o.area === e.area && Math.hypot(o.x - tx, o.y - ty) < 50)) return false;
      if (type !== 'ammoniaNade') g[type]--;
      windup(e, type, tx, ty);
      e.throwCd = type === 'smoke' ? rand(4, 6) : e.kind === 'leader' ? rand(7, 11) : rand(10, 15);
      e.bubble = { text: pick(TAUNT[type]), t: 1.6 };
      return true;
    }
    // 没有小队长指挥的士兵：要么逃跑（边跑边放烟），要么拼命冲上来打
    function decideMorale(e) {
      if (e.morale || e.boss || e.kind === 'leader' || e.kind === 'dummy') return;
      e.morale = chance(.45) ? 'flee' : 'charge';
      e.bubble = { text: e.morale === 'flee' ? pick(['撤！快撤！', '顶不住了，跑！', '我先撤了！']) : pick(['跟你拼了！', '冲上去！', '谁怕谁！']), t: 1.6 };
    }
    function flee(e, dt, sp) {
      const t = e.target;
      if (!e.fleeTo) {
        const a = Math.atan2(e.y - t.y, e.x - t.x) + rand(-.5, .5);
        e.fleeTo = randomFree(RAof(e), e.x + Math.cos(a) * 170, e.y + Math.sin(a) * 170, 50); e.fleeT = rand(6, 9);
        if (e.gear?.smoke > 0) enemyThrow(e, e.x + Math.cos(a + Math.PI) * 22, e.y + Math.sin(a + Math.PI) * 22, 'smoke');
      }
      e.fleeT -= dt;
      steer(e, e.fleeTo.x, e.fleeTo.y, SPEED.enemyRun * 1.1 * sp, dt);
      if (e.fleeT <= 0 || Math.hypot(e.x - e.fleeTo.x, e.y - e.fleeTo.y) < 14) { e.morale = 'shaken'; e.fleeTo = null; e.state = 'alert'; e.alertT = 12; e.target = null; }
    }
    function combat(e, dt, sp) {
      const t = e.target;
      if (!t || t.down || t.hp <= 0 || t.area !== e.area) { e.state = 'alert'; e.alertT = 10; e.target = null; return; }
      decideMorale(e);
      if (e.morale === 'flee') { flee(e, dt, sp); return; }
      // 受伤了：往自己和敌人之间丢烟雾弹做掩护
      if (e.sees && !e.smoked && e.gear?.smoke > 0 && e.hp < e.maxHp * .5) { e.smoked = true; const a0 = Math.atan2(t.y - e.y, t.x - e.x); if (enemyThrow(e, e.x + Math.cos(a0) * 34, e.y + Math.sin(a0) * 34, 'smoke')) return; }
      if (!e.sees) {
        e.lostT += dt;
        // 正在后撤时被自己的烟挡住了视线：接着往后退，退完再找你，不会一头扎回烟里
        if (e.retreatT > 0 && e.lastSeen) {
          e.retreatT -= dt;
          const a0 = Math.atan2(e.lastSeen.y - e.y, e.lastSeen.x - e.x), ox = e.x, oy = e.y;
          moveActor(e, -Math.cos(a0) * SPEED.enemy * 1.15 * sp * dt, -Math.sin(a0) * SPEED.enemy * 1.15 * sp * dt);
          e.moving = Math.hypot(e.x - ox, e.y - oy) > .02; if (!e.moving) e.retreatT = 0;
          e.walkT += dt * 3; e.aim = lerp(e.aim, e.aim + angleDiff(e.aim, a0), Math.min(1, dt * 6));
          if (e.retreatT <= 0) e.lostT = Math.min(e.lostT, 1.2);   // 退到位了，等一会儿再摸回来
          return;
        }
        // 看不见了：往你最后出现的地方扔一个，把你逼出来
        if (e.lostT > .8 && e.lostT < 4 && e.throwCd <= 0 && e.lastSeen) {
          const d = Math.hypot(e.lastSeen.x - e.x, e.lastSeen.y - e.y);
          if (d > 60 && d < 190 && rayClear(RAof(e), e.x, e.y - 6, e.lastSeen.x, e.lastSeen.y - 6, F.SHOT) && chance(dt * 1.5)) { if (enemyThrow(e, e.lastSeen.x, e.lastSeen.y)) return; }
        }
        if (e.lastSeen) {
          if (Math.hypot(e.x - e.lastSeen.x, e.y - e.lastSeen.y) > 12) steer(e, e.lastSeen.x, e.lastSeen.y, SPEED.enemyRun * (e.rushing ? 1 : .8) * sp, dt);
          else { e.moving = false; e.aim += dt * 1.6; }
        }
        if (e.lostT > 7) { e.state = 'alert'; e.alertT = 12; e.lostT = 0; e.rushing = false; }
        return;
      }
      e.rushing = false;
      // 被频闪灯晃得看不清：只能朝刚才看到人的地方乱打
      const blindNow = e.status.blind > 0, aimPt = blindNow && e.lastSeen ? e.lastSeen : t;
      const d = dist(e, t), ang = Math.atan2(aimPt.y - e.y, aimPt.x - e.x);
      e.aim = lerp(e.aim, e.aim + angleDiff(e.aim, ang), Math.min(1, dt * (blindNow ? 3 : 7)));
      const RA = RAof(e);
      const canShoot = rayClear(RA, e.x, e.y, aimPt.x, aimPt.y, F.SHOT);
      const ideal = e.morale === 'charge' ? 50 : e.kind === 'disruptor' ? 140 : 115;
      // 你举着盾牌对着他：喊一声，绕到侧面打、多扔投掷物
      const sg = shieldGuard(t), shielded = !!sg && sg.mode !== 'back' && Math.abs(angleDiff(sg.c, Math.atan2(e.y - t.y, e.x - t.x))) < sg.w;
      const guarding = !!e.shield && !blindNow && guardWard(e, t, d, dt);   // 有盾牌：挡在队友前面
      if (guarding && wmode(e) === 'shield') { if (e.throwCd <= 0 && d > 70 && d < 180 && canShoot && chance(dt * .4)) enemyThrow(e, t.x, t.y); return; }
      if (wmode(e) === 'shield') {   // 只拿盾牌的士兵：举着盾顶上来，贴身就用胳膊肘撞；空着的手还能扔东西
        if (!e.saidRush && !blindNow) { e.saidRush = true; e.bubble = { text: pick(['举盾，顶上去！', '撞倒他！']), t: 1.4 }; }
        if (blindNow) { e.moving = false; return; }
        if (d > 16) steer(e, t.x, t.y, SPEED.enemy * 1.1 * sp, dt);
        else { e.moving = false; if (e.bashCd <= 0 && Math.abs(angleDiff(e.aim, ang)) < .6) bash(e); }
        if (e.throwCd <= 0 && d > 70 && d < 180 && canShoot && chance(dt * .6)) enemyThrow(e, t.x, t.y);
        return;
      }
      if (shielded && !e.saidShield && !blindNow) { e.saidShield = true; e.bubble = { text: pick(['他有盾牌！绕过去打！', '打他盾牌上的窗户！', '扔雷！别跟盾牌硬拼！']), t: 1.6 }; }
      e.strafeT -= dt;
      if (e.strafeT <= 0) { e.strafe = -e.strafe; e.strafeT = rand(.8, 1.8); }
      // 边打边退：拉开距离，先丢个烟雾弹掩护；没有烟雾弹就丢别的投掷物
      e.retreatCd = (e.retreatCd ?? rand(5, 10)) - dt;
      if (!guarding && !wardHeld(e) && !(e.retreatT > 0) && e.retreatCd <= 0 && e.morale !== 'charge' && canShoot && !blindNow && d < 180 && chance(dt * (e.hp < e.maxHp * .7 ? .6 : .2))) {
        e.retreatT = rand(2, 3.2); e.retreatCd = rand(9, 16);
        let threw = false;
        if (e.gear?.smoke > 0) threw = enemyThrow(e, e.x + Math.cos(ang) * 30, e.y + Math.sin(ang) * 30, 'smoke');
        else if (e.throwCd <= 0 && d > 60) threw = enemyThrow(e, t.x, t.y);
        if (!threw) e.bubble = { text: pick(['我后撤，掩护我！', '先退一下！', '拉开距离！']), t: 1.4 };
      }
      let mx = 0, my = 0;
      if (guarding) { /* 正往队友前面挪，或者已经站好了 */ }
      else if (e.retreatT > 0) {
        e.retreatT -= dt;
        const bx = -Math.cos(ang) - Math.sin(ang) * e.strafe * .35, by = -Math.sin(ang) + Math.cos(ang) * e.strafe * .35, L = Math.hypot(bx, by) || 1, ox = e.x, oy = e.y;
        moveActor(e, bx / L * SPEED.enemy * 1.15 * sp * dt, by / L * SPEED.enemy * 1.15 * sp * dt);
        e.moving = Math.hypot(e.x - ox, e.y - oy) > .02;
        if (!e.moving) e.retreatT = 0;   // 背后是墙，退不动了
        e.walkT += dt * 3;
      } else if (!canShoot || d > ideal + 50) { if (blindNow) e.moving = false; else steer(e, t.x, t.y, SPEED.enemyRun * sp, dt); }
      else if (wardHeld(e)) e.moving = false;   // 躲在盾牌兵身后打
      else {
        if (d < ideal - 40) { mx -= Math.cos(ang); my -= Math.sin(ang); }
        mx += -Math.sin(ang) * e.strafe * (shielded ? 1.3 : .7); my += Math.cos(ang) * e.strafe * (shielded ? 1.3 : .7);
        const L = Math.hypot(mx, my) || 1, ox = e.x, oy = e.y;
        moveActor(e, mx / L * SPEED.enemy * sp * dt, my / L * SPEED.enemy * sp * dt);
        e.moving = Math.hypot(e.x - ox, e.y - oy) > .02;
        if (!e.moving) e.strafe = -e.strafe;
        e.walkT += dt * 3;
      }
      if (!canShoot || Math.abs(angleDiff(e.aim, ang)) > .3) return;
      if (e.throwCd <= 0 && !(e.status.flinch > 0) && !blindNow && d > 60 && d < 195 && (e.kind === 'disruptor' || chance((e.kind === 'leader' ? .5 : .35) * (shielded ? 1.8 : 1)))) {
        const lead = t.moving ? 18 : 0;
        if (enemyThrow(e, t.x + Math.cos(t.aim) * lead, t.y + Math.sin(t.aim) * lead)) return;
        e.throwCd = rand(2, 4);
      }
      // 普通士兵每次只打 1–2 发（点射），盾牌 + 枪的打 2–3 发；小队长连发。敌人子弹无限，不用换弹
      if (e.burst <= 0 && e.cd <= 0) { e.burst = e.kind === 'leader' ? 5 + Math.floor(Math.random() * 3) : wmode(e) === 'gunShield' ? 2 + (chance(.5) ? 1 : 0) : 1 + (chance(.5) ? 1 : 0); e.burstN = 0; }
      if (e.burst > 0 && e.fireT <= 0 && !(e.status.flinch > 0)) {   // 刚被震到的一下会捂耳朵、缩一下
        const recoil = e.kind === 'leader' ? (e.burstN || 0) * .012 : 0;
        const spread = (e.kind === 'leader' ? .08 : e.kind === 'disruptor' ? .11 : .09) + recoil + (t.moving ? .05 : 0) + (t.sprinting ? .05 : 0) + (e.status.ammonia > 0 ? .16 : 0) + (e.status.dazed > 0 ? .25 : 0) + (blindNow ? .4 : 0) + (wmode(e) === 'gunShield' ? .04 : 0) + d / 2600;
        fireBullet(e, ang + rand(-spread, spread), { speed: 290, dmg: e.kind === 'disruptor' ? 5 : e.kind === 'leader' ? 7 : 6, ammo: 'enemy', color: '#ff9a6a', flash: '#ffd0a0', life: 1, team: blindNow ? 'b' : null });
        sound('enemyShot', Math.max(0, 1 - d / 400));
        noise(e.x, e.y, 200, e.area); e.shotAt = time;
        e.burst--; e.burstN = (e.burstN || 0) + 1;
        e.fireT = e.kind === 'leader' ? .1 : e.kind === 'disruptor' ? .32 : .2;
        if (e.burst <= 0) e.cd = e.kind === 'leader' ? rand(1.1, 1.6) : rand(1.2, 2);
      }
    }
    function separate() {
      const list = [player, ally, ...enemies].filter(a => a && !a.dead && !a.down && a.hp > 0 && !a.takedown && !a.heldBy);   // 处决时两个人贴在一起，别推开
      for (let i = 0; i < list.length; i++) for (let j = i + 1; j < list.length; j++) {
        const a = list[i], b = list[j];
        if (a.area !== b.area) continue;
        const dx = b.x - a.x, dy = b.y - a.y, d = Math.hypot(dx, dy);
        if (d > 0 && d < 9) {
          const push = (9 - d) / 2, nx = dx / d * push, ny = dy / d * push;
          if (a.kind !== 'dummy') moveActor(a, -nx, -ny);
          if (b.kind !== 'dummy') moveActor(b, nx, ny);
        }
      }
    }

    /* ================= 容器、锁、门 ================= */
    const SEARCH = { supply: .8, cabinet: .9, fridge: .7, reagent: 1.1, medfridge: .9, metals: 1, parts: 1, pipes: .8, dewar: .8, deathbox: 1, footlocker: .8, ammo: .7, crate: .8, wreck: 1, wreckLocked: .9, safe: .7, campLocked: .7, labLocked: .7, pumpLocked: .7, locked: .5, oxygenRack: .4, charcoal: .3, training: .4 };
    const LABEL = { cabinet: '搜索柜子', fridge: '打开冰箱', reagent: '搜索试剂柜', medfridge: '打开药品冷柜', metals: '搜索金属材料柜', parts: '搜索零件架', pipes: '翻找旧管道', dewar: '打开液氮杜瓦瓶',
      deathbox: '搜索盒子', supply: '打开补给箱', footlocker: '打开储物箱', ammo: '打开弹药箱', crate: '搜索木箱', wreck: '搜索沉船木箱', wreckLocked: '处理沉船铁箱', oxygenRack: '取氧气罐', charcoal: '捡木炭', training: '搜索训练物资箱' };
    function containerLabel(c) {
      if (c.job) return c.job.kind === 'thermite' ? '铝热剂正在熔锁…' : '炸药引信燃烧中 · 快跑！';
      if (c.search) return '正在搜索…';
      if (c.locked) return '处理双锁箱（' + (c.name || '保险箱') + '）';
      return c.name ? '搜索' + c.name : LABEL[c.kind] || '搜索';
    }
    function interactables() {
      const p = player, out = [];
      for (const c of containers) {
        if (c.area !== p.area || c.gone || (c.opened && !hasItems(c))) continue;
        const d = Math.hypot(p.x - c.x, p.y - c.y);
        if (d < 26 && rayClear(RAof(p), p.x, p.y - 4, c.x, c.y - 4, F.SIGHT)) out.push({ type: 'container', o: c, d, label: containerLabel(c) });
      }
      if (p.area === 'land') {
        for (const dr of run.land.doors) if (!dr.open) {
          const d = Math.hypot(p.x - (dr.x + dr.w / 2), p.y - (dr.y + dr.h / 2));
          if (d < 26) out.push({ type: 'door', o: dr, d, label: (p.inv.keys[dr.card] ? '刷卡打开' : '门禁 · 需要') + CARD_NAME[dr.card] });
        }
        const dv = world.land.points.dive;
        if (dist(p, dv) < 26 && (!tutorial || TUT[tut.step]?.title === '潜水准备')) out.push({ type: 'dive', o: dv, d: dist(p, dv), label: '下潜到湖底沉船' });
        if (!tutorial) for (const x of exits) if (dist(p, x) < 36) out.push({ type: 'exit', o: x, d: dist(p, x), label: evac && evac.kind === x.kind ? '直升机接应中' : x.kind === 'paid' ? '上交材料呼叫直升机' : '发射信号弹呼叫直升机' });
        if (ally && !ally.down && ally.area === 'land' && dist(p, ally) < 24) out.push({ type: 'ally', o: ally, d: dist(p, ally) + 6, label: '查看' + ally.name + '的背包' });
      } else {
        const a = world.water.points.ascend;
        if (dist(p, a) < 30) out.push({ type: 'ascend', o: a, d: dist(p, a), label: '抓住绳子上浮' });
      }
      out.sort((a, b) => a.d - b.d);
      return out[0] || null;
    }
    function interact() {
      if (!running || paused || lockpick) return;
      if (menu) { closeMenu(); return; }
      const n = interactables();
      if (!n) { notice('附近没有可以互动的东西'); return; }
      if (n.type === 'container') openContainer(n.o);
      else if (n.type === 'door') openDoor(n.o);
      else if (n.type === 'dive') diveMenu();
      else if (n.type === 'ascend') surface();
      else if (n.type === 'exit') exitMenu(n.o);
      else if (n.type === 'ally') allyMenu();
    }
    function openContainer(c) {
      if (c.job) { notice(c.job.kind === 'thermite' ? '铝热剂正在熔锁，等它烧完' : '引信在烧！快离开！'); return; }
      if (c.search) return;
      if (c.locked) { lockMenu(c); return; }
      if (!c.searched) {
        c.search = { t: 0, dur: SEARCH[c.kind] || .8 };
        if (c.area === 'water') { player.air -= 3; notice('在水下开箱会消耗氧气（−3 秒）'); }
        sound('rummage');
        return;
      }
      lootMenu(c);
    }
    function openDoor(dr) {
      const has = player.inv.keys[dr.card] || (ally && !ally.down && ally.inv.keys[dr.card] && dist(ally, player) < 60);
      if (!has) { notice(CARD_NAME[dr.card] + '在' + (dr.card === 'card_lab' ? '实验室' : '泵站') + '巡逻队长身上 · 干掉他、搜他的盒子'); sound('denied'); return; }
      dr.open = true; dr.openT = 0;
      gridMark(run.land, dr.x, dr.y, dr.w, dr.h, F.MOVE | F.SHOT | F.SIGHT, false);
      notice(dr.name + '已解锁');
      sound('door');
    }
    function lockMenu(c) {
      const inv = player.inv, water = c.area === 'water';
      openMenu({ kind: 'lock', c }, {
        title: c.name || '双锁箱', intro: '这个箱子有两道锁。选一种开法：',
        sections: [{ rows: [
          { icon: 'lockpick', name: '撬锁', sub: '小游戏：左右移动撬棍，听到“咔哒”时撬动。两道锁都对才能打开，第二道错了会复原。安静，但要花时间。', buttons: [{ id: 'pick', label: '开始撬锁', primary: true }] },
          { icon: 'thermite', name: '铝热剂 × ' + inv.tools.thermite, sub: '把铝热剂放在锁上，锁会慢慢熔穿（约 5 秒）。声音小，水下也能用。', buttons: [{ id: 'thermite', label: '放铝热剂', disabled: !inv.tools.thermite }] },
          { icon: 'c4', name: '爆破炸药 × ' + inv.tools.c4, sub: water ? '水下点不着引信。' : '放在锁旁点燃引信，4 秒后爆炸，箱子会被炸出一个洞。巨响会引来敌人，快跑开！', buttons: [{ id: 'c4', label: '放炸药', disabled: !inv.tools.c4 || water }] },
        ] }],
        footer: [{ id: 'close', label: '离开' }],
      });
    }
    function lootMenu(c) {
      const entries = Object.entries(c.items).filter(([, n]) => n > 0);
      if (!entries.length) { c.opened = true; if (c.kind === 'charcoal') c.gone = true; closeMenu(); return; }
      const inv = player.inv;
      openMenu({ kind: 'loot', c }, {
        title: c.name || (LABEL[c.kind] || '物资').replace(/^(搜索|打开|翻找|处理|取|捡)/, ''),
        intro: '背包 ' + capText(bagUsed(inv), inv.bagCap, '件') + '（材料、贵重物品、工具）· 胸挂 ' + capText(rigUsed(inv), inv.rigCap) + '（弹药、投掷物、药品）· 背包和胸挂都不限格子，看到就能拿',
        sections: [{ rows: entries.map(([id, n]) => {
          const it = D.ITEMS[id] || { name: id, formula: '', cat: 'material' };
          const room = roomFor(player, id);
          const where = D.inRig(id) ? '胸挂' : D.bagged(id) ? '背包' : '';
          return { icon: id, name: it.name + (it.formula ? '  ' + it.formula : ''), sub: (where ? '放进' + where + ' · ' : '') + it.look, count: n, buttons: [{ id: 'take:' + id, label: room <= 0 ? where + '满了' : room < n ? '拿走 ' + room : '拿走', disabled: room <= 0 }] };
        }) }],
        footer: [{ id: 'takeall', label: '全部拿走', primary: true }, { id: 'pack', label: '整理背包' }, { id: 'close', label: '离开' }],
      });
    }
    // 背包 = 物品（材料、贵重物品、开锁工具、配方卡、氧气罐）；胸挂 = 弹药（30 发一格）、投掷物、药品
    const STACK = D.CAP.ammoStack;
    const bagUsed = inv => Object.values(inv.bag).reduce((a, b) => a + b, 0) + inv.tools.thermite + inv.tools.c4 + inv.tools.blueprint + inv.tools.oxygen;
    const rigUsed = inv => D.AMMO_ORDER.reduce((s, t) => s + Math.ceil(inv.ammo[t] / STACK), 0) + Object.values(inv.throws).reduce((a, b) => a + b, 0) + Object.values(inv.meds).reduce((a, b) => a + b, 0);
    const capText = (used, cap, unit = '格') => cap === Infinity ? used + ' ' + unit : used + ' / ' + cap + ' ' + unit;
    const bagFree = inv => Math.max(0, inv.bagCap - bagUsed(inv));
    const rigFree = inv => Math.max(0, inv.rigCap - rigUsed(inv));
    function roomFor(a, id) {
      const inv = a.inv, it = D.ITEMS[id];
      if (!it) return 0;
      if (it.cat === 'ammo') { const t = id.replace('ammo_', ''), part = (STACK - inv.ammo[t] % STACK) % STACK; return rigFree(inv) * STACK + part; }
      if (it.cat === 'throwable' || it.cat === 'med') return rigFree(inv);
      if (it.cat === 'key' || id === 'gasmask') return 99;

      return bagFree(inv);
    }

    function giveItem(a, id, n) {
      const inv = a.inv, it = D.ITEMS[id];
      if (!it) return 0;
      if (it.cat === 'key') { inv.keys[id] = true; if (a === player) notice('拿到了' + it.name + '！' + (id === 'card_lab' ? '去实验室的危险品储藏室' : '去泵站控制室')); return n; }
      if (id === 'gasmask') { inv.tools.gasmask += n; return n; }
      const take = Math.min(n, roomFor(a, id));
      if (take <= 0) return 0;
      if (it.cat === 'ammo') { inv.ammo[id.replace('ammo_', '')] += take; return take; }
      if (it.cat === 'throwable') { inv.throws[id] += take; if (!inv.throws[inv.throwSel]) inv.throwSel = id; return take; }
      if (it.cat === 'med') { if (D.DUR[id]) for (let k = 0; k < take; k++) addKit(inv, id); else inv.meds[id] += take; return take; }
      if (it.cat === 'tool') { inv.tools[id] += take; return take; }
      let got = 0;
      for (let k = 0; k < take; k++) {
        if (bagFree(inv) <= 0) break;
        inv.bag[id] = (inv.bag[id] || 0) + 1;
        got++;
      }
      return got;
    }
    function takeFrom(c, id, all) {
      const n = c.items[id] || 0;
      if (!n) return 0;
      const got = giveItem(player, id, n);
      c.items[id] -= got;
      if (c.items[id] <= 0) delete c.items[id];
      if (got && c.tutorial) tut.flags.looted = true;
      if (got && c.area === 'water') tut.flags.lootedWater = true;
      if (got) sound('pickup');
      if (got < n && !all) notice((D.inRig(id) ? '胸挂' : '背包') + '满了 · 按 B 整理，或者先撤离');
      return got;
    }
    function startLockpick(c) {
      lockpick = { c, pin: 0, pos: .5, targets: [rand(.12, .88), rand(.12, .88)], set: [false, false], inZone: false, clicked: false, shake: 0, flash: 0, msg: '', msgT: 0, openT: -1, resetT: 0 };
      sound('pickstart');
    }
    function lockpickSet() {
      const L = lockpick;
      if (!L || L.openT >= 0 || L.resetT > 0) return;
      if (Math.abs(L.pos - L.targets[L.pin]) < .05) {
        L.set[L.pin] = true; L.flash = .4; sound('pinset');
        if (L.pin === 0) { L.pin = 1; L.msg = '第一道锁撬开了！继续找第二道'; L.msgT = 1.6; L.targets[1] = rand(.12, .88); L.clicked = false; }
        else { L.openT = 0; L.msg = '两道锁都开了！'; L.msgT = 1.4; sound('unlock'); }
      } else if (L.pin === 1) {
        L.set = [false, false]; L.pin = 0; L.resetT = .6; L.shake = .5; L.targets = [rand(.12, .88), rand(.12, .88)]; L.clicked = false;
        L.msg = '第二道没撬对，锁复原了！从第一道重来'; L.msgT = 2; sound('lockreset');
      } else { L.shake = .3; L.msg = '位置不对，没撬动'; L.msgT = 1.2; sound('pickmiss'); }
    }
    function updateLockpick(dt) {
      const L = lockpick, c = L.c;
      if (dist(player, c) > 32) { lockpick = null; notice('撬锁中断'); return; }
      L.shake = Math.max(0, L.shake - dt); L.flash = Math.max(0, L.flash - dt); L.msgT -= dt; L.resetT = Math.max(0, L.resetT - dt);
      if (L.openT >= 0) {
        L.openT += dt;
        if (L.openT > .7) { lockpick = null; c.locked = false; c.lock = 'picked'; if (c.tutorial) tut.flags.picked = true; notice('箱子打开了 · 按 E 搜索'); }
        return;
      }
      const dir = (keys.has('KeyD') || keys.has('ArrowRight') ? 1 : 0) - (keys.has('KeyA') || keys.has('ArrowLeft') ? 1 : 0);
      if (dir) L.pos = clamp(L.pos + dir * dt * .42, 0, 1);
      const inZone = Math.abs(L.pos - L.targets[L.pin]) < .05;
      if (inZone && !L.inZone) { sound('click'); L.clicked = true; L.flash = .2; }
      L.inZone = inZone;
    }
    function useThermite(c) {
      const inv = player.inv;
      if (!inv.tools.thermite) return;
      inv.tools.thermite--;
      c.job = { kind: 'thermite', t: 0, dur: 5 };
      noise(c.x, c.y, 90, c.area);
      notice('铝热剂点燃了：2Al + Fe₂O₃ → 2Fe + Al₂O₃，锁正在熔化…');
      sound('thermite');
    }
    function useC4(c) {
      const inv = player.inv;
      if (!inv.tools.c4 || c.area === 'water') return;
      inv.tools.c4--;
      c.job = { kind: 'c4', t: 0, dur: 4, beep: 0 };
      notice('引信点燃！4 秒后爆炸，快跑开！');
      sound('fuse');
    }
    function updateJobs(dt) {
      for (const c of containers) {
        const j = c.job;
        if (!j) continue;
        j.t += dt;
        const lx = c.x, ly = c.y - 8;
        if (j.kind === 'thermite') {
          const k = j.t / j.dur;
          for (let n = 0; n < 4; n++) particle(lx + rand(-2, 2), ly, { vx: rand(-90, 90), vy: rand(-110, -10), life: rand(.15, .4), size: 1.5, color: chance(.5) ? '#ffffff' : '#ffe070', glow: true, g: 220, area: c.area });
          if (k > .3 && chance(dt * 8)) particle(lx + rand(-3, 3), ly + 3, { vy: 10, life: .9, size: 2, color: '#ff8a20', glow: true, g: 120, area: c.area, drip: true });
          if (c.area === 'water' && chance(dt * 10)) particle(lx, ly - 4, { vy: -26, vx: rand(-6, 6), life: 1.2, size: 2, color: '#e8f8ff', area: 'water', bubble: true });
          if (j.t >= j.dur) { c.job = null; c.locked = false; c.lock = 'melted'; scorches.push({ x: c.x, y: c.y + 2, r: 7, area: c.area }); notice('锁被熔穿了 · 按 E 搜索'); sound('unlock'); }
        } else if (j.kind === 'c4') {
          j.beep -= dt;
          if (j.beep <= 0) { j.beep = Math.max(.12, .6 * (1 - j.t / j.dur)); sound('beep'); }
          if (chance(dt * 30)) particle(lx + 8, ly - 2, { vx: rand(-30, 30), vy: rand(-40, -5), life: .2, size: 1.5, color: '#ffd060', glow: true, area: c.area });
          if (j.t >= j.dur) {
            c.job = null; c.locked = false; c.lock = 'blasted';
            explosion(c.x, c.y - 2, 58, 85, c.area, player);
            for (let n = 0; n < 16; n++) particle(c.x, c.y - 8, { vx: rand(-110, 110), vy: rand(-150, -40), life: rand(.5, 1), size: 2, color: chance(.5) ? '#8a6440' : '#5a4028', g: 340, area: c.area });
            notice('箱子被炸开一个洞 · 东西还在里面，按 E 拿');
          }
        }
      }
    }
    function updateDoors(dt) { for (const d of run.land.doors) if (d.open) d.openT = Math.min(1, d.openT + dt * 2); }

    /* ================= 菜单 ================= */
    function openMenu(state, spec) { menu = state; wheel = null; quick = null; keys.clear(); mouse.down = false; touch = { x: 0, y: 0 }; hooks.menu && hooks.menu(spec); }
    // 子弹轮盘（按住右键）
    const WHEEL = [{ t: 'normal', a: -Math.PI / 2 }, { t: 'incendiary', a: Math.PI / 6 }, { t: 'freeze', a: Math.PI * 5 / 6 }];
    function wheelUpdate() {
      const dx = mouse.sx - wheel.x, dy = mouse.sy - wheel.y;
      if (Math.hypot(dx, dy) < 16 * (cam.ui || 1)) { wheel.sel = null; return; }
      const ang = Math.atan2(dy, dx);
      wheel.sel = WHEEL.slice().sort((p, q) => Math.abs(angleDiff(ang, p.a)) - Math.abs(angleDiff(ang, q.a)))[0].t;
    }
    function wheelClose() {
      const w = wheel, inv = player.inv;
      wheel = null;
      if (!w || menu) return;
      if (!w.sel) { if (time - w.t0 < .3) cycleAmmo(); return; }
      if (inv.ammo[w.sel] <= 0 && !inMag(inv, w.sel)) { notice('没有' + D.AMMO[w.sel].name + '了'); sound('denied'); return; }
      if (switchAmmo(player, w.sel)) notice('换成 ' + D.AMMO[w.sel].name + ' 弹匣 · 旧子弹回到胸挂');
      else notice('当前弹种：' + D.AMMO[w.sel].name + '（R 一键换弹会补满这种子弹）');
    }
    // 弹匣面板（Tab / 中键+左键）：查看弹匣顺序、拆分子弹装填混装弹匣、退出子弹
    function unloadMenu() { magMenu(); }
    function magMenu() {
      if (lockpick) return;
      if (player.area === 'water') { notice('水下不能整理弹匣'); return; }
      const inv = player.inv, space = MAG - inv.rounds.length;
      let pos = 1;
      const magRows = magRuns(inv).map(r => { const row = { icon: D.AMMO[r.t].item, name: '第 ' + pos + (r.n > 1 ? '–' + (pos + r.n - 1) : '') + ' 发 · ' + D.AMMO[r.t].name, sub: pos === 1 ? '最上面：下一枪先打出这一段' : '', count: r.n }; pos += r.n; return row; });
      if (space > 0) magRows.push({ name: '空位 ' + space + ' 发', sub: '在下面把子弹拆分出来装进去', count: space });
      const loadRows = D.AMMO_ORDER.filter(t => inv.ammo[t] > 0).map(t => {
        const max = Math.min(space, inv.ammo[t]);
        return { icon: D.AMMO[t].item, name: D.AMMO[t].name + ' · 胸挂里 ' + inv.ammo[t] + ' 发', sub: max ? '拖动滑条拆分出要装的数量，压到弹匣最上面' : '弹匣满了，先退出一些',
          input: max ? { id: 'ld_' + t, type: 'range', min: 1, max, value: Math.min(max, 10), unit: '发' } : null, buttons: [{ id: 'mag:load:' + t, label: '拆分装填', primary: true, withInput: 'ld_' + t, disabled: !max }] };
      });
      const secs = [
        { title: '弹匣 ' + inv.rounds.length + ' / ' + MAG + '（从上往下）', rows: magRows.length ? magRows : [{ name: '弹匣是空的' }] },
        { title: '拆分子弹并装进弹匣', rows: loadRows.length ? loadRows : [{ name: '胸挂里没有备用子弹' }] },
      ];
      if (inv.rounds.length) secs.push({ title: '退出子弹（从最上面开始退，回到胸挂）', rows: [{ icon: D.AMMO[inv.magType].item, name: '退出多少发', input: { id: 'ul_n', type: 'range', min: 1, max: inv.rounds.length, value: Math.min(10, inv.rounds.length), unit: '发' }, buttons: [{ id: 'mag:unload', label: '退出', withInput: 'ul_n' }, { id: 'mag:unloadall', label: '全部退出' }] }] });
      openMenu({ kind: 'mag' }, {
        title: '弹匣（Tab）',
        intro: '子弹一发一发压进弹匣：最后装进去的最先打出去。想混装，就先把一种子弹拆分出想要的数量装进去，再装另一种。R 一键换弹：用当前选中的子弹把弹匣补满。长按 R 或右键：换子弹种类（换一个新弹匣，旧弹匣的子弹回到胸挂）。',
        sections: secs,
        footer: [{ id: 'close', label: '完成', primary: true }],
      });
    }
    function drawWheel() {
      const d = cam.ui || 1, R = 64 * d, inv = player.inv;
      ctx.fillStyle = 'rgba(8,14,10,.72)'; ctx.beginPath(); ctx.arc(wheel.x, wheel.y, R + 30 * d, 0, TAU); ctx.fill();
      ctx.strokeStyle = 'rgba(200,210,180,.35)'; ctx.lineWidth = 1.5 * d; ctx.beginPath(); ctx.arc(wheel.x, wheel.y, 16 * d, 0, TAU); ctx.stroke();
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      for (const o of WHEEL) {
        const A = D.AMMO[o.t], x = wheel.x + Math.cos(o.a) * R, y = wheel.y + Math.sin(o.a) * R, on = wheel.sel === o.t;
        const n = inv.ammo[o.t] + inMag(inv, o.t);
        ctx.globalAlpha = n ? 1 : .45;
        ctx.fillStyle = on ? A.color : 'rgba(20,28,22,.95)'; ctx.beginPath(); ctx.arc(x, y, (on ? 30 : 26) * d, 0, TAU); ctx.fill();
        ctx.strokeStyle = A.color; ctx.lineWidth = (on ? 3 : 2) * d; ctx.stroke();
        ctx.fillStyle = on ? '#141210' : A.color; ctx.font = '700 ' + 13 * d + 'px "Microsoft YaHei",sans-serif'; ctx.fillText(A.name, x, y - 6 * d);
        ctx.font = '700 ' + 12 * d + 'px "Courier New",monospace'; ctx.fillText(n + ' 发', x, y + 9 * d);
        ctx.globalAlpha = 1;
      }
      ctx.fillStyle = '#d8dcc8'; ctx.font = 11 * d + 'px "Microsoft YaHei",sans-serif'; ctx.fillText(wheel.byKey ? '移到子弹上松开 R（换整个弹匣）' : '移到子弹上松开右键（换整个弹匣）', wheel.x, wheel.y + R + 22 * d);
      ctx.textAlign = 'left'; ctx.textBaseline = 'alphabetic';
    }
    function closeMenu() { menu = null; keys.clear(); mouse.down = false; hooks.closeMenu && hooks.closeMenu(); }
    function packMenu() {
      const inv = player.inv;
      const rows = Object.entries(inv.bag).filter(([, n]) => n > 0).map(([id, n]) => ({ icon: id, name: D.ITEMS[id].name + '  ' + D.ITEMS[id].formula, sub: '估值 ' + D.ITEMS[id].value + ' / 件', count: n, buttons: [{ id: 'drop:' + id, label: '放下 1 件' }] }));
      for (const k of ['thermite', 'c4', 'blueprint', 'oxygen']) if (inv.tools[k]) rows.push({ icon: k, name: D.ITEMS[k].name, sub: D.EFFECT[k], count: inv.tools[k], buttons: [{ id: 'droptool:' + k, label: '放下 1 件' }] });

      const armorRow = part => ({ icon: 'plate', name: (part === 'helmet' ? '头盔' : '护甲') + ' · 耐久 ' + armorSum(player, part) + ' / ' + D.ARMOR_MAX[part], sub: armorMissing(player, part) ? '缺 ' + Math.ceil(armorMissing(player, part)) + ' 点 · 维修包还剩 ' + Math.floor(kitPts(inv, 'armorkit')) + ' 点' : '完好', count: '', buttons: [{ id: 'repair:' + part, label: '用维修包修', disabled: !armorMissing(player, part) || !kitPts(inv, 'armorkit') }] });
      const rig = [
        ...D.AMMO_ORDER.filter(t => inv.ammo[t] || t === inv.magType).map(t => ({ icon: D.AMMO[t].item, name: D.AMMO[t].name, sub: (t === inv.magType ? '枪里弹匣 ' + inv.mag + ' 发（不占格）· ' : '') + '胸挂里 ' + inv.ammo[t] + ' 发，占 ' + Math.ceil(inv.ammo[t] / STACK) + ' 格', count: inv.ammo[t], buttons: inv.ammo[t] ? [{ id: 'droprig:ammo_' + t, label: '放下 30 发' }] : [] })),
        ...D.THROW_ORDER.filter(t => inv.throws[t]).map(t => ({ icon: t, name: D.ITEMS[t].name, sub: D.EFFECT[t], count: inv.throws[t], buttons: [{ id: 'droprig:' + t, label: '放下 1 个' }] })),
        ...D.MED_ORDER.filter(m => inv.meds[m]).map(m => ({ icon: m, name: D.ITEMS[m].name + '（按 2 打开列表）', sub: (D.DUR[m] ? '耐久 ' + inv.wear[m].map(v => Math.floor(v)).join(' / ') + '（每个 ' + D.DUR[m] + ' 点）· ' : '') + D.MEDS[m].effect, count: inv.meds[m], buttons: [{ id: 'droprig:' + m, label: '放下 1 个' }] })),
      ];
      const worn = [
        ...(inv.tools.gasmask ? [{ icon: 'gasmask', name: '防毒面具（' + (player.maskOn ? '戴在脸上' : '挂在腰上') + '，不占格）', sub: D.EFFECT.gasmask, count: inv.tools.gasmask, buttons: [{ id: 'mask', label: player.maskOn ? '摘下（Q）' : '戴上（Q）' }] }] : []),
        ...Object.entries(inv.keys).filter(([, v]) => v).map(([k]) => ({ icon: k, name: D.ITEMS[k].name + '（口袋，不占格）', sub: D.ITEMS[k].life, count: 1 })),
      ];
      openMenu({ kind: 'pack' }, {
        title: '我的背包', intro: '背包 ' + capText(bagUsed(inv), inv.bagCap, '件') + '（专门装物品）· 胸挂 ' + capText(rigUsed(inv), inv.rigCap) + '（弹药、投掷物、药品）· 都不限格子 · 放下的东西会留在地上的盒子里',
        sections: [{ title: '背包 · ' + capText(bagUsed(inv), inv.bagCap, '件'), rows: rows.length ? rows : [{ name: '背包是空的', sub: '去搜箱子、打倒士兵吧' }] }, { title: '胸挂 · ' + capText(rigUsed(inv), inv.rigCap), rows: rig }, { title: '防护', rows: [armorRow('helmet'), armorRow('vest')] }, { title: '身上', rows: worn }],
        footer: [{ id: 'craftmenu', label: '便携合成台（F）' }, { id: 'close', label: '完成', primary: true }],
      });
    }
    function allyMenu() {
      if (!ally || ally.down) return;
      const a = ally, ai = a.inv, pi = player.inv;
      const give = (label, id, n, has) => ({ id, label, disabled: !has });
      openMenu({ kind: 'ally' }, {
        title: a.name + '的背包', intro: '生命 ' + Math.ceil(a.hp) + ' / 100 · ' + (a.follow ? '跟随中' : '原地待命') + ' · 头盔 ' + armorSum(a, 'helmet') + '/' + D.ARMOR_MAX.helmet + ' · 护甲 ' + armorSum(a, 'vest') + '/' + D.ARMOR_MAX.vest + ' · 他的背包 ' + bagUsed(ai) + '/' + ai.bagCap + ' · 胸挂 ' + rigUsed(ai) + '/' + ai.rigCap,
        sections: [
          { title: '弹药（点“让他用”可以指定他打哪种子弹）', rows: D.AMMO_ORDER.map(t => ({ icon: D.AMMO[t].item, name: D.AMMO[t].name + (ai.ammoType === t ? '（正在用）' : ''), sub: '他：' + (ai.ammo[t] + inMag(ai, t)) + ' 发 · 你：' + pi.ammo[t] + ' 发备用',
            buttons: [give('给他 30 发', 'give:ammo:' + t, 30, pi.ammo[t] > 0 && roomFor(a, D.AMMO[t].item) > 0), { id: 'use:' + t, label: '让他用', disabled: ai.ammoType === t || (ai.ammo[t] <= 0 && !inMag(ai, t)) }] })) },
          { title: '投掷物', rows: D.THROW_ORDER.filter(t => ai.throws[t] || pi.throws[t]).map(t => ({ icon: t, name: D.ITEMS[t].name, sub: '他：' + ai.throws[t] + ' · 你：' + pi.throws[t], buttons: [give('给他 1 个', 'give:throw:' + t, 1, pi.throws[t] > 0 && rigFree(ai) > 0)] })) },
          { title: '医疗与补给', rows: D.MED_ORDER.filter(m => ai.meds[m] || pi.meds[m]).map(m => ({ icon: m, name: D.ITEMS[m].name, sub: '他：' + ai.meds[m] + ' · 你：' + pi.meds[m], buttons: [give('给他 1 个', 'give:med:' + m, 1, pi.meds[m] > 0 && rigFree(ai) > 0)] })) },
          { title: '装备（给他就马上用上）', rows: [
            ...(pi.tools.gasmask || ai.tools.gasmask ? [{ icon: 'gasmask', name: '防毒面具' + (a.maskOn ? '（他戴着）' : ai.tools.gasmask ? '（他带着）' : ''), sub: '他：' + (ai.tools.gasmask || 0) + ' · 你：' + (pi.tools.gasmask || 0),
              buttons: [give('给他（马上戴上）', 'give:mask', 1, pi.tools.gasmask > 0 && !ai.tools.gasmask), { id: 'takemask', label: '拿回来', disabled: !ai.tools.gasmask || pi.tools.gasmask > 0 }] }] : []),
            ...(player.shield || a.shield ? [{ icon: 'shield', name: '防弹盾牌' + (a.shield ? '（在他手上 · 窗 ' + Math.floor(a.shield.window) + '/' + D.SHIELD.window + '）' : '（在你手上）'), sub: '给他后：打起来他会举盾，敌人贴脸会用盾牌撞开；没敌人时自己换窗片',
              buttons: [give('把盾牌给他', 'give:shield', 1, !!player.shield && !a.shield), { id: 'takeshield', label: '拿回盾牌', disabled: !a.shield || !!player.shield }] }] : []) ] },
          { title: '护甲', rows: ['helmet', 'vest'].map(part => ({ icon: 'plate', name: (part === 'helmet' ? '头盔' : '护甲') + ' ' + armorSum(a, part) + ' / ' + D.ARMOR_MAX[part], sub: '你的维修包还剩 ' + Math.floor(kitPts(pi, 'armorkit')) + ' 点', buttons: [give('用你的维修包帮他修', 'fixally:' + part, 1, armorMissing(a, part) > 0 && kitPts(pi, 'armorkit') > 0)] })) },
          { title: '他背着的战利品', rows: Object.entries(ai.bag).filter(([, n]) => n).map(([id, n]) => ({ icon: id, name: D.ITEMS[id].name + '  ' + D.ITEMS[id].formula, count: n, buttons: [{ id: 'takeback:' + id, label: '拿回 1 件', disabled: bagFree(pi) <= 0 }] })).concat(Object.keys(ai.bag).length ? [] : [{ name: '还没有战利品', sub: '你背包满了时，可以把东西交给他背' }]) },
          { title: '让他帮你背东西', rows: Object.entries(pi.bag).filter(([, n]) => n).map(([id, n]) => ({ icon: id, name: D.ITEMS[id].name, count: n, buttons: [{ id: 'handover:' + id, label: '交给他 1 件', disabled: bagFree(ai) <= 0 }] })) },
        ],
        footer: [{ id: 'allyfollow', label: a.follow ? '让他原地待命' : '让他跟随' }, { id: 'close', label: '完成', primary: true }],
      });
    }
    const armorSum = (a, part) => Math.round(a.armor[part].reduce((s, v) => s + v, 0));
    function exitMenu(x) {
      if (evac) { notice(evac.remaining > 0 ? '直升机接应中 · ' + Math.ceil(evac.remaining) + ' 秒后到达' : '直升机到了 · 进入接应区登机'); return; }
      if (x.kind === 'flare') {
        openMenu({ kind: 'flare' }, { title: '信号弹撤离点', intro: '发射 1 枚信号弹，直升机 20 秒后到达。信号弹很显眼，会引来附近的敌人。', sections: [], footer: [{ id: 'flare', label: '发射信号弹 · 剩 ' + player.inv.flare, disabled: player.inv.flare < 1 || LIMIT - elapsed < 20, primary: true }, { id: 'close', label: '离开' }] });
      } else paymentMenu({});
    }
    function paymentMenu(sel) {
      const bag = combinedBag(), v = D.valueOf(sel);
      openMenu({ kind: 'pay', sel }, {
        title: '材料撤离点', intro: '上交估值 ≥ ' + FEE + ' 的材料，直升机 30 秒后到达。已选估值：' + v + ' / ' + FEE,
        sections: [{ rows: Object.entries(bag).filter(([, n]) => n > 0).map(([id, n]) => ({ icon: id, name: D.ITEMS[id].name + '  单价 ' + D.ITEMS[id].value, sub: '已选 ' + (sel[id] || 0) + ' / ' + n, count: n, buttons: [{ id: 'pay:' + id, label: '加 1 件', disabled: (sel[id] || 0) >= n }] })) }],
        footer: [{ id: 'paygo', label: '上交并呼叫 · 30 秒', disabled: v < FEE || LIMIT - elapsed < 30, primary: true }, { id: 'payreset', label: '清空选择' }, { id: 'close', label: '离开' }],
      });
    }
    function combinedBag() {
      const out = { ...player.inv.bag };
      if (ally && !ally.down && dist(ally, player) < 60) for (const [k, n] of Object.entries(ally.inv.bag)) out[k] = (out[k] || 0) + n;
      return out;
    }
    function diveMenu() {
      const inv = player.inv;
      const tank = inv.tankAir > 0 ? Math.ceil(inv.tankAir) : inv.tools.oxygen > 0 ? 120 : 0;
      openMenu({ kind: 'dive' }, {
        title: '码头 · 下潜点', intro: '湖底有一艘沉船，箱子里可能有金币和稀有药品。水下没有敌人，但开箱会消耗氧气。' + (ally && !ally.down ? ' 林栎会在码头等你。' : ''),
        sections: [{ rows: [
          { icon: 'oxygen', name: '背氧气罐下潜', sub: tank ? '可以待 ' + tank + ' 秒（氧气罐 × ' + inv.tools.oxygen + (inv.tankAir > 0 ? '，当前气瓶剩 ' + Math.ceil(inv.tankAir) + ' 秒' : '') + '）' : '没有氧气罐：去潜水小屋的架子上拿，或在工作台用双氧水充氧', buttons: [{ id: 'dive:tank', label: '下潜', disabled: !tank, primary: true }] },
          { icon: 'breath', name: '憋气下潜', sub: '不带氧气罐也能下水，但只能待 30 秒左右。', buttons: [{ id: 'dive:breath', label: '憋一口气下去' }] },
        ] }],
        footer: [{ id: 'close', label: '离开' }],
      });
    }
    function dive(withTank) {
      const p = player;
      if (p.useAnim || p.grenade || p.downed) return;
      if (withTank && p.inv.tankAir <= 0 && !p.inv.tools.oxygen) { notice('没有氧气罐'); return; }
      if (p.maskOn) { p.maskOn = false; notice('先摘下防毒面具'); }
      p.useAnim = withTank ? { id: 'diveTank', t: 0, dur: 2.4 * slowK(p), step: 0 } : { id: 'diveBreath', t: 0, dur: 1 * slowK(p), step: 0 };
      notice(withTank ? '戴上潜水镜、背上氧气瓶、穿上脚蹼…' : '戴上潜水镜，深吸一口气…');
    }
    function doDive(withTank) {
      const inv = player.inv;
      if (withTank) {
        if (inv.tankAir <= 0) { if (!inv.tools.oxygen) return; inv.tools.oxygen--; inv.tankAir = 120; }
        player.air = inv.tankAir; player.airMax = 120; player.onTank = true;
      } else { player.air = 30; player.airMax = 30; player.onTank = false; }
      player.area = 'water';
      if (player.shield) { player.shield.up = false; player.shield.flashT = 0; }
      const s = world.water.points.spawn;
      player.x = s.x; player.y = s.y; player.roll = null; player.status.burn = 0;
      for (const b of bullets.slice()) if (b.owner === player) bullets.splice(bullets.indexOf(b), 1);
      cam.snap = true;
      notice(withTank ? '背着氧气罐下潜 · 可以待 ' + Math.ceil(player.air) + ' 秒' : '憋气下潜 · 只有 30 秒，抓紧！');
      sound('splash');
      allyDive();
    }
    // 林栎跟着下水：有氧气罐就背上（他自己的，或者你多带的一个），没有就憋一口气陪你下去一会儿；氧气不够了先上浮，你上浮时他也一起上来
    function allyDive() {
      const a = ally;
      if (!a || a.dead || a.down || a.area !== 'land' || !a.follow) return;
      if (dist(a, world.land.points.dive) > 170) return;
      const inv = a.inv; let gave = false;
      if (inv.tankAir <= 0 && inv.tools.oxygen > 0) { inv.tools.oxygen--; inv.tankAir = 120; }
      if (inv.tankAir <= 0 && player.inv.tools.oxygen > 0) { player.inv.tools.oxygen--; inv.tankAir = 120; gave = true; }
      a.onTank = inv.tankAir > 0; a.air = a.onTank ? inv.tankAir : 30; a.airMax = a.onTank ? 120 : 30; a.airWarned = false;
      const s = world.water.points.spawn, pos = randomFree(run.water, s.x + 18, s.y + 6, 10);
      a.area = 'water'; a.x = pos.x; a.y = pos.y; a.path = []; a.moving = false; a.sprinting = false;
      a.target = null; a.useAnim = null; a.grenade = null; a.windup = null; a.maskOn = false; a.status.burn = 0; a.reloadT = 0;
      a.bubble = { text: gave ? '谢了，我背上你多带的那个氧气罐！' : a.onTank ? '我也背上氧气罐，跟你一起下去。' : '我没带氧气罐，憋口气陪你下去一会儿！', t: 2.8 };
      if (gave) notice('把一个备用氧气罐给了林栎');
    }
    function allySurface(early) {
      const a = ally; if (!a || a.area !== 'water') return;
      if (a.onTank) a.inv.tankAir = Math.max(0, a.air);
      const d = world.land.points.dive, pos = randomFree(run.land, d.x - 30, d.y - 4, 12);
      a.area = 'land'; a.x = pos.x; a.y = pos.y; a.onTank = false; a.path = []; a.moving = false; a.sprinting = false;
      if (early) { a.bubble = { text: '我气不够了，先上去，在岸上等你！', t: 2.8 }; if (player.area === 'water') notice('林栎的氧气不够了，先上浮了'); }
    }
    function allySwim(a, dt) {
      a.air -= (a.sprinting ? 1.5 : 1) * dt;
      if (a.onTank) a.inv.tankAir = Math.max(0, a.air);
      if (chance(dt * 2.2)) particle(a.x + a.face * 4, a.y - 22, { vy: -22, vx: rand(-4, 4), life: 1.6, size: rand(1.5, 2.5), color: '#d8f4ff', area: 'water', bubble: true });
      if (player.area !== 'water') { allySurface(false); return; }
      if (a.air <= 6) { allySurface(true); return; }
      if (a.air <= 15 && !a.airWarned) { a.airWarned = true; a.bubble = { text: a.onTank ? '我的氧气只剩 ' + Math.ceil(a.air) + ' 秒了！' : '我快憋不住了，最多再撑 ' + Math.ceil(a.air) + ' 秒！', t: 2.2 }; }
      const d = dist(a, player);
      a.sprinting = d > 80;
      if (d > 30) steer(a, player.x - Math.cos(player.aim) * 18, player.y - Math.sin(player.aim) * 12, (a.sprinting ? SPEED.swimFast : SPEED.swim) * 1.05, dt);
      else a.moving = false;
      a.aim = a.moving ? Math.atan2(player.y - a.y, player.x - a.x) : player.aim;
      a.face = Math.cos(a.aim) < 0 ? -1 : 1;
    }
    function surface() {
      allySurface(false);
      player.area = 'land';
      const d = world.land.points.dive;
      player.x = d.x - 14; player.y = d.y; cam.snap = true;
      if (player.onTank) player.inv.tankAir = Math.max(0, player.air);
      tut.flags.surfaced = true;
      player.onTank = false;
      notice(player.inv.tankAir > 0 ? '上浮了 · 气瓶还剩 ' + Math.ceil(player.inv.tankAir) + ' 秒' : '上浮了 · 呼——');
      sound('splash');
    }
    function callEvac(kind, sel) {
      const zone = exits.find(e => e.kind === kind), wait = kind === 'paid' ? 30 : 20;
      if (evac || !zone || dist(player, zone) > 40 || LIMIT - elapsed < wait) { notice('现在无法呼叫接应'); return; }
      if (kind === 'flare') { if (!player.inv.flare) return; player.inv.flare--; noise(zone.x, zone.y, 300); for (let i = 0; i < 30; i++) particle(zone.x - 20, zone.y - 20, { vx: rand(-20, 20), vy: rand(-160, -60), life: 1.4, size: 3, color: '#ff5a5a', glow: true, area: 'land', g: 40 }); }
      else {
        const bag = combinedBag();
        if (D.valueOf(sel) < FEE || Object.entries(sel).some(([k, n]) => n > (bag[k] || 0))) return;
        for (const [k, n] of Object.entries(sel)) {
          const own = Math.min(player.inv.bag[k] || 0, n);
          player.inv.bag[k] -= own; if (!player.inv.bag[k]) delete player.inv.bag[k];
          if (n - own > 0 && ally) { ally.inv.bag[k] -= n - own; if (!ally.inv.bag[k]) delete ally.inv.bag[k]; }
        }
      }
      evac = { kind, remaining: wait, readyAt: elapsed + wait, arrived: false };
      closeMenu();
      notice('直升机已出发 · ' + wait + ' 秒后到达');
      sound('radio');
    }
    function updateEvac() {
      if (!evac) return;
      evac.remaining = Math.max(0, evac.readyAt - elapsed);
      const zone = exits.find(x => x.kind === evac.kind);
      if (evac.remaining === 0 && !evac.arrived) { evac.arrived = true; notice('直升机到了 · 回到接应区登机'); sound('heli'); }
      if (evac.arrived && player.area === 'land' && dist(player, zone) <= 36) finish(true, '直升机撤离成功');
    }

    /* ================= 动作入口 ================= */
    function action(id) {
      if (!running) return;
      if (id === 'retire') { finish(false, tutorial ? '退出训练' : '主动返回基地'); return; }
      if (id === 'close') { closeMenu(); return; }
      if (paused) return;
      if (player.takedown) return;   // 正在处决：两只手都占着，什么都干不了（触屏按钮也一样）
      if (id === 'interact') { interact(); return; }
      if (id === 'fire') { const t = enemies.filter(e => !e.dead && e.area === player.area && canSee(player, e, 220)).sort((a, b) => dist(a, player) - dist(b, player))[0]; if (t) player.aim = Math.atan2(t.y - player.y, t.x - player.x); tryFire(player); return; }
      if (id === 'reload') { startReload(player); return; }
      if (id === 'ammo') { cycleAmmo(); return; }
      if (id === 'throw') { doThrow(); return; }
      if (id === 'cyclethrow') { cycleThrow(); return; }
      if (id === 'roll') { startRoll(); return; }
      if (id === 'jump') { spaceKey(); return; }
      if (id === 'dive') { leapDive(); return; }
      if (id === 'pack') { packMenu(); return; }
      if (id === 'ally') { if (ally && !ally.down && dist(ally, player) < 60 && ally.area === player.area) allyMenu(); else notice(ally ? (ally.down ? '林栎已经倒下了' : '离林栎太远了') : '这次没有带队友'); return; }
      if (id === 'allyfollow') { if (ally && !ally.down) { ally.follow = !ally.follow; ally.hold = ally.follow ? null : { x: ally.x, y: ally.y }; notice(ally.follow ? '林栎：跟上你了' : '林栎：我在这里守着'); if (menu && menu.kind === 'ally') allyMenu(); } return; }
      if (id.startsWith('med:')) { useMed(player, id.slice(4)); return; }
      if (id === 'bandage:cancel') { cancelBandage('取消包扎'); return; }
      if (id.startsWith('repairpart:')) { startRepair(id.slice(11)); return; }
      if (id.startsWith('throwmode:')) { startThrowMode(id.slice(10)); return; }
      if (id === 'throwmode:cancel') { stowGrenade(); return; }
      if (id === 'craftmenu') { craftMenu(); return; }
      if (id === 'unload') { unloadMenu(); return; }
      const m = menu;
      if (!m) return;
      if (m.kind === 'mag') {
        const inv = player.inv;
        if (id.startsWith('mag:load:')) {
          const [, , t, v] = id.split(':'), n = D.AMMO[t] ? loadRounds(inv, t, Number(v) || 0) : 0;
          if (n) { player.reloadT = 0; inv.swap = false; sound('reload'); notice('拆分出 ' + n + ' 发' + D.AMMO[t].name + '，压进弹匣最上面'); }
        } else if (id.startsWith('mag:unload')) {
          const got = unloadRounds(inv, id === 'mag:unloadall' ? 1e9 : Number(id.split(':')[2]) || 0), txt = Object.entries(got).map(([t, n]) => n + ' 发' + D.AMMO[t].name).join('、');
          if (txt) { player.reloadT = 0; inv.swap = false; sound('unload'); notice('退出 ' + txt + '，放回胸挂'); }
        } else return;
        magMenu();
        return;
      }
      if (m.kind === 'craft') {
        if (!id.startsWith('craft:')) return;
        const r = D.RECIPE[id.slice(6)];
        if (!r) return;
        if (!recipeReady(r)) { craftMenu(); return; }
        if (needsQuiz(r)) { fieldWrong[r.id] = 0; craftQuiz(r); } else startCraft(r);
        return;
      }
      if (m.kind === 'craftq') {
        const r = m.r;
        if (id === 'newq') { fieldEx[r.id] = null; fieldWrong[r.id] = 0; craftQuiz(r); return; }
        if (!id.startsWith('ans:' + r.id)) return;
        const val = id.slice(('ans:' + r.id + ':').length);
        if (checkFieldAnswer(r, val)) {
          mastery[r.id] = (mastery[r.id] || 0) + 1;
          hooks.answered && hooks.answered(r.id);
          fieldEx[r.id] = null; fieldWrong[r.id] = 0;
          sound('correct');
          if (!recipeReady(r)) { notice('答对了！但材料已经不够了'); closeMenu(); return; }
          startCraft(r);
        } else {
          fieldWrong[r.id] = (fieldWrong[r.id] || 0) + 1;
          sound('wrong');
          craftQuiz(r, '✘ 不对，再想想。' + (fieldWrong[r.id] >= 2 ? '下面给出了解题步骤。' : '') + ' ', fieldWrong[r.id] >= 2);
        }
        return;
      }
      if (m.kind === 'lock') {
        const c = m.c;
        closeMenu();
        if (dist(player, c) > 34) return;
        if (id === 'pick') startLockpick(c);
        else if (id === 'thermite') useThermite(c);
        else if (id === 'c4') useC4(c);
        return;
      }
      if (m.kind === 'loot') {
        const c = m.c;
        if (dist(player, c) > 34) { closeMenu(); return; }
        if (id === 'takeall') { for (const k of Object.keys(c.items)) takeFrom(c, k, true); if (hasItems(c)) notice('背包或胸挂满了，有些东西没拿走 · 按 B 整理'); }
        else if (id.startsWith('take:')) takeFrom(c, id.slice(5));
        else if (id === 'pack') { packMenu(); return; }
        if (!hasItems(c)) { c.opened = true; if (c.kind === 'charcoal') c.gone = true; closeMenu(); notice('箱子搜空了'); }
        else lootMenu(c);
        return;
      }
      if (m.kind === 'pack') {
        const inv = player.inv;
        if (id.startsWith('drop:')) {
          const k = id.slice(5);
          if (inv.bag[k] > 0) { inv.bag[k]--; if (!inv.bag[k]) delete inv.bag[k]; dropToGround(k); }
        } else if (id.startsWith('repair:')) { closeMenu(); startRepair(id.slice(7)); return; }
        else if (id === 'mask') { closeMenu(); toggleMask(); return; }
        else if (id.startsWith('droptool:')) { const k = id.slice(9); if (inv.tools[k] > 0) { inv.tools[k]--; dropToGround(k); } }
        else if (id.startsWith('droprig:')) {
          const k = id.slice(8), it = D.ITEMS[k];
          if (it?.cat === 'ammo') { const t = k.replace('ammo_', ''), n = Math.min(STACK, inv.ammo[t]); if (n > 0) { inv.ammo[t] -= n; dropToGround(k, n); } }
          else if (it?.cat === 'throwable' && inv.throws[k] > 0) { inv.throws[k]--; dropToGround(k); }
          else if (it?.cat === 'med' && inv.meds[k] > 0) { if (D.DUR[k]) popKit(inv, k); else inv.meds[k]--; dropToGround(k); }
        }
        packMenu();
        return;
      }
      if (m.kind === 'ally') {
        const ai = ally.inv, pi = player.inv;
        if (id.startsWith('give:ammo:')) { const t = id.split(':')[2], n = Math.min(30, pi.ammo[t], roomFor(ally, D.AMMO[t].item)); if (n > 0) { pi.ammo[t] -= n; ai.ammo[t] += n; ally.bubble = { text: '谢了，' + D.AMMO[t].name + '收到', t: 1.4 }; } else notice('林栎的胸挂满了'); }
        else if (id.startsWith('give:throw:')) { const t = id.split(':')[2]; if (pi.throws[t] > 0 && rigFree(ai) > 0) { pi.throws[t]--; ai.throws[t]++; ally.bubble = { text: D.ITEMS[t].name + '收到', t: 1.4 }; } }
        else if (id.startsWith('give:med:')) { const t = id.split(':')[2]; if (pi.meds[t] > 0 && rigFree(ai) > 0) { if (D.DUR[t]) addKit(ai, t, popKit(pi, t)); else { pi.meds[t]--; ai.meds[t]++; } } }
        else if (id.startsWith('fixally:')) { const part = id.slice(8), got = useKit(pi, 'armorkit', Math.min(armorMissing(ally, part), kitPts(pi, 'armorkit'))); if (got > 0) { ally.armor[part][0] += got; ally.bubble = { text: '护甲修好了，谢啦', t: 1.4 }; sound('craft'); } }
        else if (id.startsWith('use:')) { switchAmmo(ally, id.slice(4)); ally.ammoPick = true; ally.bubble = { text: '换' + D.AMMO[ai.ammoType].name + '！', t: 1.4 }; }
        else if (id === 'give:mask') { if (pi.tools.gasmask > 0 && !ai.tools.gasmask) { pi.tools.gasmask--; ai.tools.gasmask = 1; if (player.maskOn && !pi.tools.gasmask) { player.maskOn = false; notice('把脸上的防毒面具摘下来给了林栎'); } ally.maskOrder = null; allyMask(true); } }
        else if (id === 'takemask') { if (ai.tools.gasmask && !pi.tools.gasmask) { ai.tools.gasmask--; pi.tools.gasmask = 1; ally.maskOn = false; ally.useAnim = null; ally.bubble = { text: '面具还你', t: 1.4 }; } }
        else if (id === 'give:shield') { if (player.shield && !ally.shield) { if (player.repair?.part === 'window') player.repair = null; ally.shield = player.shield; Object.assign(ally.shield, { up: false, flashT: 0, mode: 'gunShield', lent: true }); player.shield = null; player.ads = false; ally.shieldOrderT = 0; ally.bubble = { text: '盾牌收到！打起来我举着', t: 1.6 }; sound('clink'); } }
        else if (id === 'takeshield') { if (ally.shield && !player.shield) { if (ally.repair?.part === 'window') ally.repair = null; player.shield = ally.shield; Object.assign(player.shield, { up: false, flashT: 0 }); delete player.shield.lent; ally.shield = null; ally.bubble = { text: '盾牌还你', t: 1.4 }; sound('clink'); } }
        else if (id.startsWith('takeback:')) { const k = id.slice(9); if (ai.bag[k] > 0 && bagFree(pi) > 0) { ai.bag[k]--; if (!ai.bag[k]) delete ai.bag[k]; pi.bag[k] = (pi.bag[k] || 0) + 1; } }
        else if (id.startsWith('handover:')) { const k = id.slice(9); if (pi.bag[k] > 0 && bagFree(ai) > 0) { pi.bag[k]--; if (!pi.bag[k]) delete pi.bag[k]; ai.bag[k] = (ai.bag[k] || 0) + 1; } }
        allyMenu();
        return;
      }
      if (m.kind === 'flare' && id === 'flare') { callEvac('flare'); return; }
      if (m.kind === 'pay') {
        if (id === 'paygo') { callEvac('paid', m.sel); return; }
        if (id === 'payreset') { paymentMenu({}); return; }
        if (id.startsWith('pay:')) { const k = id.slice(4), sel = { ...m.sel }; sel[k] = Math.min(combinedBag()[k] || 0, (sel[k] || 0) + 1); paymentMenu(sel); }
        return;
      }
      if (m.kind === 'dive') { closeMenu(); if (id === 'dive:tank') dive(true); if (id === 'dive:breath') dive(false); }
    }
    function dropToGround(id, n = 1) {
      let pile = containers.find(c => c.dropped && c.area === player.area && !c.gone && dist(c, player) < 14);
      if (!pile) pile = makeContainer({ kind: 'deathbox', x: Math.round(player.x), y: Math.round(player.y + 3), area: player.area, name: '放下的物资', dropped: true }, {});
      pile.items[id] = (pile.items[id] || 0) + n; pile.searched = true; pile.opened = false;
      notice('放下了 ' + D.ITEMS[id].name + (n > 1 ? ' × ' + n : ''));
    }
    // 手里的投掷物：拉开拉环（燃烧瓶是点燃）→ 按住左键松开保险片 → 松开左键扔出；保险片没松开时可以把拉环插回去
    const PIN = t => t !== 'molotov';
    function readyGrenade(t) {
      const p = player, inv = p.inv;
      if (menu || lockpick || p.downed || p.rescue || p.dragging) return;
      if (p.area === 'water') { notice('水下不能投掷'); return; }
      if (p.grenade) { if (p.grenade.lever) { notice('保险片已经松开了，赶紧扔出去！'); return; } stowGrenade(true); }
      if (!D.THROWS[t] || !inv.throws[t]) { notice('没有' + (D.ITEMS[t]?.name || '投掷物')); sound('denied'); return; }
      if (p.reloadT > 0) { notice('先把弹换完'); return; }
      p.useAnim = null; if (p.bandage) cancelBandage(); p.repair = null;
      inv.throwSel = t; p.grenade = { t, lever: false, leverT: 0, armed: false };
      notice(PIN(t) ? '拉开了' + D.ITEMS[t].name + '的拉环 · 按住左键松开保险片' + (t === 'frag' ? '（3 秒后爆炸，攥着不扔也会炸）' : t === 'flashbang' ? '（1.5 秒就响，攥着也会响）' : t === 'smoke' ? '（扔出去就冒烟）' : '') + '，松开左键扔出 · 右键或 G 把拉环插回去'
        : '点燃了燃烧瓶 · 左键扔出 · 右键或 G 把火掐灭收起来');
      sound('clink');
    }
    function stowGrenade(quiet) {
      const g = player.grenade; if (!g || g.lever) return;
      player.grenade = null;
      if (!quiet) notice(PIN(g.t) ? '拉环插回去了 · ' + D.ITEMS[g.t].name + '安全了，下次还能用' : '把燃烧瓶的火掐灭了，收起来');
      sound('clink');
    }
    function releaseLever() {
      const p = player, g = p.grenade; if (!g || g.lever) return;
      g.lever = true; g.leverT = 0;
      if (PIN(g.t)) { const f = p.face < 0 ? -1 : 1; particle(p.x + f * 5, p.y - 20, { vx: -f * 40, vy: -60, life: .6, size: 1.5, color: '#a8aeb4', g: 260, area: p.area }); sound('clink'); }
      if (g.t === 'frag') notice('保险片弹开了！3 秒内扔出去');
      else if (g.t === 'flashbang') notice('保险片弹开了！1.5 秒就响，快扔！');
    }
    function throwHeld() {
      const p = player, g = p.grenade; if (!g) return;
      if (!g.lever) releaseLever();
      p.grenade = null;
      if (p.inv.throws[g.t] <= 0) return;
      p.inv.throws[g.t]--;
      launch(p, g.t, mouse.wx, mouse.wy + 12, FUSE(g.t) ? Math.max(.05, FUSE(g.t) - g.leverT) : undefined);
      if (g.t === 'flashbang') p.bubble = { text: '闪光弹，投出！', t: 1.4 };
      tut.flags['threw_' + g.t] = true;
      notice('扔出 ' + D.ITEMS[g.t].name);
    }
    function dropHeld() {   // 倒地时手里的东西掉在脚下（拉环已经拉开，保险片会弹开）
      const p = player, g = p.grenade; if (!g) return;
      p.grenade = null;
      if (p.inv.throws[g.t] <= 0) return;
      p.inv.throws[g.t]--;
      launch(p, g.t, p.x + 1, p.y + 1, FUSE(g.t) ? Math.max(.05, FUSE(g.t) - g.leverT) : undefined);
    }
    function cookOff() {   // 保险片松开 3 秒还攥在手里
      const p = player, g = p.grenade; if (!g) return;
      p.grenade = null;
      if (p.inv.throws[g.t] <= 0) return;
      p.inv.throws[g.t]--;
      if (g.t === 'frag') { notice('手雷在手里炸了！'); explosion(p.x, p.y - 2, D.THROWS.frag.radius, D.THROWS.frag.damage, p.area, p, { shrapnel: true }); }
      else if (g.t === 'flashbang') { notice('闪光震撼弹在手里响了！'); flashBang(p.x, p.y - 2, p.area, p); }
      else { notice(D.ITEMS[g.t].name + '在手里生效了！'); land({ type: g.t, x: p.x, y: p.y + 2, area: p.area, owner: p }); }
    }
    function doThrow() {   // G：拉环（或点燃）/ 再按一次插回去
      const p = player, inv = p.inv;
      if (p.grenade) { if (p.grenade.lever) notice('保险片已经松开了，赶紧扔出去！'); else stowGrenade(); return; }
      if (!inv.throws[inv.throwSel]) { const next = D.THROW_ORDER.find(t => inv.throws[t] > 0); if (!next) { notice('没有投掷物了'); sound('denied'); return; } inv.throwSel = next; }
      readyGrenade(inv.throwSel);
    }
    function startThrowMode(t) { readyGrenade(t); }
    const QUICK = { ammo: '1 · 子弹', med: '2 · 饮品和药品', throw: '3 · 投掷物', weapon: '4 · 武器', voice: '5 · 语音指令（给林栎）', mod: 'Y · 改装（M16 / 盾牌）' };
    function quickItems(cat) {
      const inv = player.inv;
      if (cat === 'weapon') {   // M16 / 防弹盾牌 / 战术匕首：只拿盾牌时再点一下盾牌（或点 M16）= 盾牌 + M16
        const m = wmode(player), s = player.shield, S = MOD_SIGHTS[player.mods.sight].name;
        const list = [{ id: 'm16', gun: gunModel(player), key: 'gun', n: 1, name: 'M16', on: m === 'gun' || m === 'gunShield',
          line: m === 'gun' ? '正在用' : m === 'gunShield' ? '用着 + 盾牌' : m === 'shield' ? '点一下 = 加上 M16' : '挎在背上',
          tip: m === 'shield' ? '再拿上 M16：左手盾牌、右手 M16（' + S + '）' : '双手拿 M16（' + S + '）· 按住右键开镜 · 按 Y 改装' }];
        if (s) list.push({ id: 'shield', key: 'shield', n: 1, name: '防弹盾牌', on: m === 'shield' || m === 'gunShield',
          line: m === 'shield' ? '只拿盾牌 · 再点加 M16' : m === 'gunShield' ? '盾牌 + M16' : '窗 ' + Math.floor(s.window) + '/' + D.SHIELD.window,
          tip: m === 'shield' ? '再拿上 M16：左手盾牌、右手 M16' : m === 'gunShield' ? '只拿盾牌（M16 挎到背上），左键肘击' : '只拿盾牌，左键肘击 · 再点一次（或点 M16）= 盾牌 + M16' });
        list.push({ id: 'knife', key: 'knife', n: 1, name: '战术匕首', on: m === 'knife', line: m === 'knife' ? '正在用' : '5 刀放倒',
          tip: '拿出黑色战术匕首：左键刺，声音很小 · 敌人没发现你时，蹲着摸到他背后按 F 处决' });
        return list;
      }
      if (cat === 'mod') {   // Y：改装。M16 上的瞄具、消音器、镭射；盾牌上的频闪灯（装着的再点一下就拆下来）
        const M = player.mods, s = player.shield, J = player.modJob;
        const busy = k => J && (J.key === k || J.val === k);
        const TIP = { iron: '机械瞄具：开镜是方框里一圈照门，不放大，近处好用', red1: '红点镜：1 倍，中间一个十字红点，近中距离都顺手', s3: '3 倍镜：开镜放大 3 倍，远处看得更清楚，镜头往前探得更远；视野窄', s6: '6 倍镜：开镜放大 6 倍，很远的地方都看得清；视野很窄，贴脸别用' };
        const list = Object.entries(MOD_SIGHTS).map(([k, S]) => ({ id: 'm16', gun: 'm4|' + k, key: k, n: 1, name: S.name, on: M.sight === k, line: busy(k) ? '安装中…' : M.sight === k ? '装着' : '换上', tip: TIP[k] }));
        list.push({ id: 'm16', gun: 'm4|' + M.sight + '|S', key: 'sup', n: 1, name: '消音器', on: M.sup, line: busy('sup') ? '安装中…' : M.sup ? '装着 · 点了拆下' : '装上',
          tip: M.sup ? '拧下消音器' : '消音器：枪声小得多，远处的敌人听不见你开枪（枪口火光也小）' });
        list.push({ id: 'm16', gun: 'm4|' + M.sight + '|L', key: 'laser', n: 1, name: '镭射指示器', on: M.laser, line: busy('laser') ? '安装中…' : M.laser ? '装着 · 点了拆下' : '装上',
          tip: M.laser ? '拆下镭射指示器' : '镭射：一道红光打到准星的位置，不开镜也打得准一些；红点照到敌人身上，他可能会发现' });
        if (s) list.push({ id: 'strobe', key: 'strobe', n: s.owned ? 1 : 0, name: '盾牌频闪灯', on: !!s.strobe, line: !s.owned ? '工作台合成' : busy('strobe') ? '安装中…' : s.strobe ? '装着 · 点了拆下' : '装上',
          tip: !s.owned ? '还没有战术频闪灯 · 回基地在工作台合成' : s.strobe ? '把频闪灯从盾牌上拆下来' : '把频闪灯装到盾牌左上角（举盾时按 L 或右键闪）' });
        return list;
      }
      if (cat === 'voice') return VOICE.filter(v => !v.need || v.need()).map(v => ({ id: typeof v.icon === 'function' ? v.icon() : v.icon, key: v.key, n: 1, name: typeof v.name === 'function' ? v.name() : v.name, line: v.line ? v.line() : '', tip: v.tip }));
      if (cat === 'ammo') return D.AMMO_ORDER.map(t => ({ id: D.AMMO[t].item, key: t, n: inv.ammo[t] + inMag(inv, t), on: inv.ammoType === t, sub: inv.ammoType === t ? '正在用' : D.AMMO[t].short }));
      if (cat === 'med') return D.MED_ORDER.flatMap(m => {
        const n = inv.meds[m] || 0, pts = D.DUR[m] && inv.wear[m].length ? Math.floor(kitPts(inv, m)) : 0;
        if (m === 'armorkit') return ['helmet', 'vest'].map(part => ({ id: m, key: m, part, n, name: part === 'helmet' ? '修头盔' : '修护甲', sub: armorSum(player, part) + '/' + D.ARMOR_MAX[part], on: player.repair?.part === part,
          tip: '用护甲维修包修' + (part === 'helmet' ? '头盔' : '护甲') + '（维修包还剩 ' + pts + ' 点）' }));
        if (m === 'glasskit') return player.shield ? [{ id: m, key: m, n, name: '修观察窗', sub: Math.floor(player.shield.window) + '/' + D.SHIELD.window, on: player.repair?.part === 'window', tip: '用观察窗修复包换窗片（还剩 ' + pts + ' 点）' }] : [];
        return [{ id: m, key: m, n, sub: pts ? pts + ' 点' : '' }];
      });
      return D.THROW_ORDER.filter(t => inv.throws[t] > 0 || t === inv.throwSel).map(t => ({ id: t, key: t, n: inv.throws[t] || 0, on: inv.throwSel === t, sub: t === 'molotov' ? '点燃' : '拉环' }));
    }
    function openQuick(cat) {
      if (menu || lockpick || player.downed || player.knocked) return;
      if (cat === 'voice' && (!ally || ally.down || ally.dead)) { notice(ally ? '林栎倒下了，先把他救起来' : '这次没有队友'); sound('denied'); return; }
      if (cat === 'mod' && player.area === 'water') { notice('水下改不了装备'); sound('denied'); return; }
      if (player.takedown) return;
      if (quick && quick.cat === cat) { quick = null; return; }
      if (player.grenade && !player.grenade.lever) stowGrenade(true);
      wheel = null; mouse.down = false; lastQuick = cat;
      const items = quickItems(cat);
      quick = { cat, sel: null, hover: null, rects: [], t0: time };
      if (!items.length) { quick = null; notice(cat === 'throw' ? '没有投掷物' : '没有东西'); sound('denied'); return; }
      sound('click');
    }
    function useQuick(i) {
      const q = quick; if (!q) return;
      const it = quickItems(q.cat)[i]; if (!it) return;
      quick = null;
      if (q.cat === 'weapon') {   // 只拿盾牌时再点盾牌或 M16：盾牌 + M16；盾牌 + M16 时点盾牌：只拿盾牌，点 M16：只拿 M16
        const m = wmode(player);
        if (it.key === 'shield') setWeapon(m === 'shield' ? 'gunShield' : 'shield');
        else if (it.key === 'knife') setWeapon('knife');
        else setWeapon(m === 'shield' ? 'gunShield' : 'gun');
        return;
      }
      if (q.cat === 'mod') { if (!it.n) { notice(it.tip); sound('denied'); return; } startMod(it.key); return; }
      if (q.cat === 'voice') { voiceCmd(it.key); return; }
      if (!it.n) { notice('没有' + D.ITEMS[it.id].name + '了'); sound('denied'); return; }
      if (q.cat === 'ammo') { if (switchAmmo(player, it.key)) notice('换成 ' + D.AMMO[it.key].name + ' 弹匣'); else { notice('补满 ' + D.AMMO[it.key].name); startReload(player); } }
      else if (q.cat === 'med') { if (it.part) repairPart(it.part); else useMed(player, it.key); }
      else { readyGrenade(it.key); }
    }
    function repairPart(part) {   // 2 号列表里选了“修头盔 / 修护甲”
      const p = player;
      if (p.repair && p.repair.part === part) { p.repair = null; notice('停止维修'); return; }
      if (p.grenade) { notice('先把手里的投掷物扔出去，或者把拉环插回去'); return; }
      if (p.useAnim || p.downed || p.rescue || p.dragging) return;
      startRepair(part);
    }
    function quickHit(x, y) { const q = quick; if (!q) return null; const i = q.rects.findIndex(r => x >= r.x && x <= r.x + r.w && y >= r.y && y <= r.y + r.h); return i < 0 ? null : i; }
    function drawQuick(W, H) {
      const q = quick, items = quickItems(q.cat), d = cam.ui || 1, gap = 10 * d, cw = Math.min(84 * d, (W - 40 * d) / Math.max(1, items.length) - gap), ch = 100 * d;
      const total = items.length * cw + (items.length - 1) * gap, x0 = (W - total) / 2, y0 = H * .58;
      q.rects = items.map((_, i) => ({ x: x0 + i * (cw + gap), y: y0, w: cw, h: ch }));
      ctx.fillStyle = 'rgba(8,14,10,.82)'; ctx.fillRect(x0 - 14 * d, y0 - 36 * d, total + 28 * d, ch + 66 * d);
      ctx.strokeStyle = 'rgba(200,210,180,.4)'; ctx.lineWidth = d; ctx.strokeRect(x0 - 14 * d, y0 - 36 * d, total + 28 * d, ch + 66 * d);
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillStyle = '#ffe8a0'; ctx.font = '700 ' + 15 * d + 'px "Microsoft YaHei",sans-serif'; ctx.fillText(QUICK[q.cat], W / 2, y0 - 19 * d);
      const isz = Math.max(1, Math.round(48 * d / 24));
      items.forEach((it, i) => {
        const r = q.rects[i], sel = q.sel === i, hov = q.hover === i;
        ctx.globalAlpha = it.n ? 1 : .45;
        ctx.fillStyle = sel ? 'rgba(90,70,20,.95)' : hov ? 'rgba(40,52,40,.95)' : 'rgba(22,30,24,.95)'; ctx.fillRect(r.x, r.y, r.w, r.h);
        ctx.strokeStyle = sel ? '#ffd070' : it.on ? '#9be0b8' : hov ? '#c8d0b8' : '#3e4a3b'; ctx.lineWidth = (sel ? 3 : 1.5) * d; ctx.strokeRect(r.x, r.y, r.w, r.h);
        ctx.imageSmoothingEnabled = false;
        if (it.gun) { const g = P.gun(it.gun, P.look('player').furn, D.AMMO[player.inv.magType].color, true), gw = 70 * d, gh = gw * g.wh / g.ww; ctx.drawImage(g, Math.round(r.x + (r.w - gw) / 2), Math.round(r.y + 30 * d - gh / 2), gw, gh); }
        else { const ic = P.icon(it.id, isz); ctx.drawImage(ic, Math.round(r.x + (r.w - ic.width) / 2), Math.round(r.y + 6 * d)); }
        ctx.fillStyle = '#eef0e6'; ctx.font = '700 ' + 12 * d + 'px "Microsoft YaHei",sans-serif'; ctx.fillText(it.name || D.ITEMS[it.id].name, r.x + r.w / 2, r.y + 64 * d);
        ctx.fillStyle = '#f1d399'; ctx.font = '700 ' + 12 * d + 'px "Courier New",monospace'; ctx.fillText(it.line != null ? it.line : (D.ITEMS[it.id].perUnit ? it.n + ' 发' : '× ' + it.n) + (it.sub ? ' · ' + it.sub : ''), r.x + r.w / 2, r.y + 82 * d);
        ctx.globalAlpha = 1;
      });
      ctx.fillStyle = '#c8d4c0'; ctx.font = 12 * d + 'px "Microsoft YaHei",sans-serif';
      const HINT = { weapon: '左键选择 · 只拿盾牌时再点一下盾牌（或 M16）= 盾牌 + M16 · 在盾牌卡上点右键也行 · 在别处点右键取消', voice: '左键说给林栎听 · 鼠标中键点选 · 右键取消', mod: '左键装上（装着的点一下拆下）· 要花一点时间，开枪、翻滚会打断 · 右键取消' };
      ctx.fillText(q.sel == null ? HINT[q.cat] || '鼠标中键点选物品 · 左键使用 · 右键取消' : '左键：' + (items[q.sel].tip || '使用「' + D.ITEMS[items[q.sel].id].name + '」') + (q.cat === 'weapon' ? '' : ' · 右键取消'), W / 2, y0 + ch + 16 * d);
      ctx.textAlign = 'left'; ctx.textBaseline = 'alphabetic';
    }
    function cycleThrow() {
      const inv = player.inv, order = D.THROW_ORDER;
      const i = order.indexOf(inv.throwSel);
      for (let k = 1; k <= order.length; k++) { const t = order[(i + k) % order.length]; if (inv.throws[t] > 0) { inv.throwSel = t; notice('投掷物：' + D.ITEMS[t].name + ' × ' + inv.throws[t] + ' · ' + D.EFFECT[t]); return; } }
      notice('没有投掷物');
    }

    /* ================= 教程 ================= */
    const TG = world.land.points.training;
    // 新手教程：林栎当教官，把每一样道具在合适的场景里教一遍
    const DOCK = world.land.points.dive, WRECK_MARK = { x: 640, y: 400, area: 'water' }, ROPE = { x: world.water.points.ascend.x, y: world.water.points.ascend.y + 14, area: 'water' };
    const allyStand = (x, y) => { if (!ally) return; ally.follow = false; ally.hold = { x, y }; };
    const allyFollow = () => { if (!ally) return; ally.follow = true; ally.hold = null; };
    // 示范：林栎先做一遍，玩家再做
    const near2 = () => allyStand(player.x + 22, player.y + 4);
    const giveAllyShield = () => { if (ally && !ally.shield) ally.shield = { window: D.SHIELD.window, strobe: true, up: false, mode: 'gunShield', flashT: 0, cd: 0, holes: [] }; };
    const say = t => { if (ally) ally.bubble = { text: t, t: 3.2 }; };
    const me = t => { player.bubble = { text: t, t: 3.2 }; };
    const allyUse = id => { if (!ally) return; ally.useAnim = { id, t: 0, dur: USE_TIME[id] || 1.2, step: 0, on: true }; };
    const allyShoot = (idx, ammo) => () => { const target = enemies[idx]; if (!ally || !target) return; if (ammo && ally.inv.ammo[ammo] <= 0) ally.inv.ammo[ammo] = 30; if (ammo) switchAmmo(ally, ammo); ally.reloadT = 0; ally.fireT = 0; const ang = Math.atan2(target.y - ally.y, target.x - ally.x); ally.aim = ang; ally.face = Math.cos(ang) < 0 ? -1 : 1; tryFire(ally, ang); };
    const allyMove = kind => () => {   // 示范：飞扑 / 跳 / 滑铲（都往右边做，不撞到你）
      const a = ally; if (!a || a.down || moveBusy(a)) return;
      a.aim = 0; a.face = 1;
      if (kind === 'dive') { a.stanceDemo = 'prone'; leapDive(a); }
      else if (kind === 'jump') startJump(a);
      else if (kind === 'slide') { a.stanceDemo = 'crouch'; startSlide(a); }
    };
    const allyThrow = (type, dx, dy) => () => { if (!ally) return; const tx = ally.x + dx, ty = ally.y + dy; ally.aim = Math.atan2(ty - ally.y, tx - ally.x); ally.face = Math.cos(ally.aim) < 0 ? -1 : 1; launch(ally, type, tx, ty); };
    const TUT = [
      { title: '跟我来', say: '我是林栎，这次训练我来教你。先跟上我！', text: '用 W A S D 走到闪烁的 ★。', marker: { x: 300, y: 1640 }, check: () => near({ x: 300, y: 1640 }, 16) },
      { title: '冲刺与体力', say: '按住 Shift 冲刺。看左上角黄色的体力条，跑多了会跑不动。', text: '按住 Shift 冲刺到下一个 ★。', marker: { x: 420, y: 1600 }, check: () => near({ x: 420, y: 1600 }, 18) && tut.flags.sprinted },
      { title: '蹲下潜行和趴下', say: '敌人是看个头、听脚步找人的：站着走有脚步声，蹲下潜行就几乎没声音，他也得离你更近才看得见。看我：先弯腰端着枪潜行，再脸朝下趴到地上。', text: '按 C 蹲下潜行（弯着腰小步走，几乎没有脚步声，敌人更难发现你，开枪更稳），再按 Z 趴下（脸朝下，用胳膊和腿匍匐往前爬，爬的时候 M16 背在背上；趴着开枪最稳，敌人很难发现你），最后按空格站起来（再按 Z 也行）。蹲着、趴着按 Shift 会直接站起来跑。',
        onEnter: () => { tut.flags.crouched = false; tut.flags.proned = false; near2(); },
        demo: [[.8, () => { if (ally) ally.stanceDemo = 'crouch'; }], [2.4, () => { if (ally) ally.stanceDemo = 'prone'; say('趴下要半秒，爬起来也要半秒。'); }], [4.4, () => { if (ally) ally.stanceDemo = null; say('该你了：按 C 蹲下潜行，再按 Z 趴下，然后按空格站起来。'); }]],
        onLeave: () => { if (ally) ally.stanceDemo = null; }, check: () => tut.flags.crouched && tut.flags.proned && stanceOf(player) === 'stand' && (player.stanceK ?? 1) >= 1 },
      { title: '搜索物资', say: '那个黄条木箱里是训练物资，按 E 搜，全拿走。', text: '材料放进背包，弹药、投掷物、药品放进胸挂，都不限格子。每件物资都画出了生活中的样子和化学式。', target: () => containers.find(c => c.kind === 'training'), check: () => tut.flags.looted },
      { title: '电解质水', say: '先看我：拧开瓶盖，对着嘴喝。跑累了喝它，体力会慢慢回来。', text: '按 2 打开“饮品和药品”列表（鼠标中键也能打开列表），鼠标中键点“电解质水”，左键使用；右键取消。它补水，治不了伤。',
        onEnter: near2, demo: [[.6, () => allyUse('electrolyte')], [2.6, () => say('该你了：按 2，中键点电解质水，左键喝。')]], onLeave: allyFollow, check: () => tut.flags.used_electrolyte },
      { title: '能量饮料', say: '能量饮料拉开拉环就喝。30 秒体力不往下掉，劲儿过了会一下子掉到 20。', text: '按 2，鼠标中键点“能量饮料”，左键使用（咖啡因只是让人暂时不觉得累）。',
        onEnter: near2, demo: [[.6, () => allyUse('energy')], [2.4, () => say('看，就这样。你也来一罐。')]], onLeave: allyFollow, check: () => tut.flags.used_energy },
      { title: '射击', say: '看我打靶：瞄准，开枪。', text: '移动鼠标瞄准，按住左键射击稻草靶，命中 3 次。',
        onEnter: near2, demo: [[.8, allyShoot(0)], [1.1, allyShoot(0)], [1.6, allyShoot(0)], [2.4, () => say('就这样。你打三枪。')]], onLeave: allyFollow, target: () => enemies[0], check: () => tut.dummyHits >= 3 },
      { title: '开镜瞄准', say: '按住右键开镜。我们这把 M16 现在装的是红点镜（1 倍）：镜里的东西不放大，中间是十字形的红点。瞄得越远越模糊，近处看得清。', text: '按住鼠标右键开镜，对准稻草靶，左键打中 2 次（开镜时走得慢、不能冲刺，但打得准得多）。',
        onEnter: () => { tut.adsHits = 0; }, target: () => enemies[0], check: () => tut.adsHits >= 2 },
      { title: '武器改装（Y）', say: '拿着 M16 或盾牌都能按 Y 改装：换瞄具（机械瞄具、红点 1×、3 倍镜、6 倍镜），装上消音器、镭射。3 倍镜开镜后，镜里的东西放大 3 倍，远处看得更清楚，镜头也往准星那边探得更远。', text: '按 Y 打开改装列表，左键点“3 倍镜”（或“6 倍镜”），等它装好（一秒多，开枪会打断），再按住右键开镜看看远处的靶子。消音器让远处的敌人听不见你开枪，镭射让你不开镜也打得准一些。想换回红点镜，再按 Y 选回来就行。',
        target: () => enemies[0], check: () => !!tut.flags.modMag && !!player.ads && MOD_SIGHTS[player.mods.sight].mag >= 3 },
      { title: '子弹种类', say: '我换上燃烧弹——打中以后会持续灼伤。冰冻弹是持续冻伤还减速。', text: '按 1 打开子弹列表，鼠标中键点一种特殊子弹，左键换上（长按 R 也行），再打中靶子。',
        onEnter: near2, demo: [[.6, () => { if (ally) { ally.inv.ammo.incendiary = Math.max(ally.inv.ammo.incendiary, 30); switchAmmo(ally, 'incendiary'); } }], [2.4, allyShoot(1)], [2.8, allyShoot(1)], [3.6, () => say('该你了：按 1 选一种特殊子弹。')]], onLeave: allyFollow, target: () => enemies[1], check: () => tut.specialHit },
      { title: '换弹', say: '看我换弹：先拔下旧弹匣，插上新的，再拉一下枪栓。', text: '按 R 换一次弹，看清这三个动作。按 Tab 可以看弹匣里子弹的顺序，还能拆分子弹混装。',
        onEnter: near2, demo: [[.6, () => { if (ally) { ally.inv.ammo.normal = Math.max(ally.inv.ammo.normal, 60); unloadRounds(ally.inv, 12); ally.reloadT = 0; startReload(ally); } }], [2.6, () => say('拉完栓才能开枪。你按 R 试试。')]], onLeave: allyFollow, check: () => tut.flags.reloaded },
      { title: '手雷', say: '手雷是这么用的——看好了，我先把拉环拔出来！', text: '按 3 打开投掷物列表，鼠标中键点“破片手雷”，左键拉开拉环；再点一下左键就松开保险片、扔到你点的地方（左键连点两下 = 直接扔）。拉环拉开以后按右键能插回去。保险片一松，3 秒就炸！',
        onEnter: () => { if (!ally) return; allyStand(player.x + 14, player.y + 2); },
        demo: [[.8, () => { if (!ally) return; ally.aim = Math.atan2(player.y - ally.y, player.x - ally.x); ally.face = Math.cos(ally.aim) < 0 ? -1 : 1; ally.grenade = { t: 'frag', lever: false, leverT: 0 }; sound('clink'); say('拉环拔掉了！'); }],
          [2, () => me('老兄你别吓我，如果它炸了，我们就完了。')],
          [4.4, () => say('放心，不会的。你看这铁皮没松开呢。')],
          [7.2, () => { if (!ally) return; ally.grenade = null; sound('clink'); say('拉环插回去，安全了。只要保险片压着，它就不会炸。现在轮到你：按 3 选手雷，扔向靶子那边。'); }]],
        onLeave: () => { if (ally) ally.grenade = null; allyFollow(); }, target: () => enemies[2], check: () => tut.flags.threw_frag },
      { title: '烟雾弹', say: '烟雾弹也是拉环、松保险片、扔出去——扔出去就冒烟，不会炸。看我扔。', text: '按 3，鼠标中键点“烟雾弹”，左键拉环，再点左键扔出去。烟里只能看清身边一小段。',
        onEnter: near2, demo: [[1, allyThrow('smoke', 70, -50)], [2.8, () => say('该你了。')]], onLeave: allyFollow, check: () => tut.flags.threw_smoke },
      { title: '燃烧瓶', say: '燃烧瓶是先点燃布条，再扔出去。它能烧树，可别往我身上扔！看我的。', text: '按 3，鼠标中键点“燃烧瓶”，左键点燃，再点左键扔到远处的空地上（右键能把火掐灭收起来）。',
        onEnter: near2, demo: [[1, allyThrow('molotov', 80, 40)], [2.8, () => say('就这样，扔到空地上。')]], onLeave: allyFollow, check: () => tut.flags.threw_molotov },
      { title: '闪光震撼弹', say: '这是闪光震撼弹，里面装的就是燃烧弹用的镁粉。我扔一个到旁边，你听听——一声巨响，再闪一道白光。打仗时扔之前要喊“闪光弹，投出！”，提醒队友别看。', text: '按 3，鼠标中键点“闪光震撼弹”，左键拉环，再点左键扔向靶子那边（离自己远一点）。保险片松开 1.5 秒就响。被震到会耳鸣、暂时听不见，开枪和投掷不稳，用东西变慢，几秒后就好。敌人被白光晃到会抬手挡眼睛（挡不住）；又看不见又听不见时会乱开枪，还会打到自己人。',
        onEnter: near2,
        demo: [[1.6, () => { allyThrow('flashbang', 20, -30)(); if (ally) ally.bubble = { text: '闪光弹，投出！', t: 1.4 }; }], [4, () => { if (player.status.dazed > 0) me('耳朵嗡嗡的……什么都听不清了！'); }],
          [6, () => say('镁粉在密闭的小铁罐里一下子烧完，罐里的空气被急剧加热、猛地膨胀，从小孔冲出来，就是这一声巨响。')],
          [10.5, () => say('耳鸣几秒就好。该你了：扔到靶子那边，离自己远一点。')]],
        onLeave: allyFollow, target: () => enemies[2], check: () => tut.flags.threw_flashbang },
      { title: '防毒面具', say: '看我戴防毒面具：扣到脸上，再把绑带拉到脑后。只有戴在头上才有用。', text: '按 Q 戴上防毒面具。',
        onEnter: () => allyStand(player.x - 95, player.y + 10), demo: [[.4, () => allyUse('gasmask')], [2, () => say('你也戴上，按 Q。')]], check: () => !!player.maskOn },
      { title: '毒气测试', say: '别动！我扔个氯气弹，试试你的面具。', text: '戴着面具在黄绿色的氯气里站 3 秒。（面具没戴好就赶紧跑出来！）',
        onEnter: () => { tut.gasT = 0; tut.gasThrown = false; tut.gasSaid = false; allyStand(player.x - 95, player.y + 10); },
        tick: dt => {
          if (!tut.gasThrown && tut.stepT > 1.2 && ally) { tut.gasThrown = true; ally.aim = Math.atan2(player.y - ally.y, player.x - ally.x); launch(ally, 'chlorine', player.x, player.y); ally.bubble = { text: '接着！', t: 1.2 }; player.bubble = { text: '你在干什么？万一这玩意没用呢？', t: 3 }; }
          if (inCloud(player, 'chlorine') && player.maskOn) tut.gasT += dt;
          if (tut.gasT > 1.6 && !tut.gasSaid && ally) { tut.gasSaid = true; ally.bubble = { text: '放心，活性炭会把氯气吸住。你看，一点事都没有。', t: 3.4 }; }
        }, check: () => tut.gasT >= 3, onLeave: allyFollow },
      { title: '翻滚和飞扑', say: '看我：按 Alt 往前一扑，直接趴在地上——看到手雷，这样躲最快。按住 Ctrl 再按空格是就地翻滚，能躲子弹；身上着火时滚一滚可能把火压灭，按 F 用手拍最稳。', text: '按 Ctrl + 空格 翻滚一次，再按 Alt 飞扑一次（扑完按 Z 爬起来）。都会消耗体力；只拿盾牌的时候不能飞扑。按 Q 可以摘下面具。',
        onEnter: () => { tut.flags.rolled = false; tut.flags.dived = false; near2(); },
        demo: [[.9, allyMove('dive')], [2.6, () => { if (ally) ally.stanceDemo = null; say('扑下去就是趴着的，再按 Z 爬起来。该你了：先 Ctrl + 空格翻滚，再按 Alt 飞扑。'); }]],
        onLeave: () => { if (ally) ally.stanceDemo = null; allyFollow(); }, check: () => tut.flags.rolled && tut.flags.dived },
      { title: '跳跃、翻越和滑铲', say: '空格是跳。贴着矮的东西——木栅栏、石头、沙袋墙、桌子——按空格就翻过去，翻不同的东西动作不一样。Ctrl + C 是滑铲（冲刺的时候直接按 C 也行）：滑的时候也能开枪，但盾牌用不了。', text: '按 空格 跳一下（贴着训练场的木栅栏按空格会翻过去）；再按住 Shift 冲刺，按 Ctrl + C 滑铲一次（走着也能滑，滑得短一些；滑完是蹲着的，再按 C 站起来；一直按着 Shift 会直接爬起来接着跑）。',
        onEnter: () => { tut.flags.jumped = false; tut.flags.slid = false; near2(); },
        demo: [[.8, allyMove('jump')], [2, allyMove('slide')], [3.4, () => { if (ally) ally.stanceDemo = null; say('该你了：空格跳一下，冲刺的时候按 Ctrl + C 滑铲。'); }]],
        onLeave: () => { if (ally) ally.stanceDemo = null; allyFollow(); }, check: () => tut.flags.jumped && tut.flags.slid },
      { title: '急救包', say: '训练弹刚才蹭到你了。看我：打开急救包，先在胳膊上打一针，再包扎。', text: '按 2，鼠标中键点“急救包”，左键使用，把生命补满。急救包有 100 点耐久，回多少血就用掉多少。',
        onEnter: () => { player.hp = Math.min(player.hp, 55); player.hit = .2; near2(); }, demo: [[.6, () => allyUse('medkit')], [2.4, () => say('该你了：按 2 选急救包。')]], onLeave: allyFollow, check: () => tut.flags.used_medkit && player.hp >= player.maxHp - .5 },
      { title: '护甲维修', say: '你的头盔和护甲也被打坏了。用护甲维修包：先选修哪一件，再换上新的陶瓷片、补一层芳纶。', text: '按 2 打开列表，鼠标中键点“修头盔”，左键开始修；修完再中键点“修护甲”，左键修。两件都要修满。维修包有 50 点耐久，修多少用多少。',
        onEnter: () => { player.armor.helmet[0] = Math.min(player.armor.helmet[0], 35); player.armor.vest[0] = Math.min(player.armor.vest[0], 30); }, check: () => player.armor.helmet[0] >= D.ARMOR_MAX.helmet - .5 && player.armor.vest[0] >= D.ARMOR_MAX.vest - .5 },
      { title: '防弹盾牌', say: '看我：把盾牌举到身前。盾身是几十层芳纶压成的板，子弹打不穿、也打不烂，只会留下弹坑；上面的观察窗是聚碳酸酯防弹玻璃，只有 25 点，打碎了窗口就空了，那里挡不住。', text: '按 4 打开武器列表，在“防弹盾牌”那张卡上点右键（左手盾牌、右手 M16），把盾牌对着林栎，挡住他打来的 3 发训练弹（从侧面来的挡不住）。举盾时走得慢、不能翻滚、不能趴下，但还能开枪；按住 Shift 跑起来，盾牌会挎到左臂上，护住身体左侧。',
        onEnter: () => { if (!ally) return; giveAllyShield(); allyStand(player.x + 80, player.y + 4); tut.shieldBlocks = 0; tut.fireT = 0; },
        demo: [[1.4, () => { if (!ally?.shield) return; ally.aim = Math.atan2(player.y - ally.y, player.x - ally.x); ally.face = Math.cos(ally.aim) < 0 ? -1 : 1; ally.shield.up = true; say('盾牌举起来是这样的，正面的子弹都能挡住。'); }],
          [4.2, () => { if (ally?.shield) ally.shield.up = false; say('该你了：按 4，在盾牌卡上点右键举起盾牌，对着我。我用训练弹打你的盾牌。'); }]],
        tick: dt => {
          if (!ally || tut.stepT < 4.6 || !player.shield?.up) return;
          tut.fireT -= dt;
          if (tut.fireT <= 0) { tut.fireT = 1; const ang = Math.atan2(player.y - ally.y, player.x - ally.x); ally.aim = ang; ally.face = Math.cos(ang) < 0 ? -1 : 1; ally.fireT = .2; fireBullet(ally, ang + rand(-.03, .03), { speed: 290, dmg: 3, ammo: 'enemy', color: '#ffe08a', flash: '#fff0b0', life: 1, team: 'e' }); sound('enemyShot', .6); }
        },
        target: () => ally, check: () => tut.shieldBlocks >= 3 },
      { title: '修观察窗', say: '看我修观察窗：把盾牌立在身前，拧开窗框，抠掉打裂的旧窗片，压进一块新的聚碳酸酯窗片，再按紧密封条。', text: '你的观察窗也被打裂了。按 2 打开列表，鼠标中键点“修观察窗”，左键开始修，修满 25 点。修的时候开枪、翻滚、换武器或趴下会打断。',
        onEnter: () => { if (player.shield) { player.shield.window = Math.min(player.shield.window, 9); player.shield.up = false; player.shield.flashT = 0; } giveAllyShield(); if (ally?.shield) { ally.shield.window = 5; ally.shield.up = false; } near2(); },
        demo: [[1, () => { if (ally?.shield) ally.repair = { part: 'window', t: 0, demo: true }; }]],
        tick: dt => {
          if (!ally?.repair || ally.repair.part !== 'window' || !ally.shield) return;
          ally.shield.window = Math.min(D.SHIELD.window, ally.shield.window + 10 * dt);
          if (ally.shield.window >= D.SHIELD.window) { ally.repair = null; say('换好了，跟新的一样。该你了：按 2，中键点“修观察窗”，左键开始修。'); }
        },
        onLeave: () => { if (ally) ally.repair = null; }, check: () => !!player.shield && player.shield.window >= D.SHIELD.window - .05 && !player.repair },
      { title: '只拿盾牌 · 肘击', say: '盾牌还能单独拿：M16 挎到背上，两只手都在盾牌后面，挡得更宽。贴近敌人按左键，左臂顶着盾牌、右胳膊肘往前一撞——被撞中的人会倒在地上 2 秒，倒地时开不了枪、也用不了东西，撞 5 下就能放倒一个人。看我撞这个靶子。', text: '按 4 打开武器列表，左键点“防弹盾牌”（只拿盾牌），走到稻草靶跟前按左键，肘击一次。',
        onEnter: () => { tut.bashDemo = false; giveAllyShield(); const d1 = enemies[1]; if (ally?.shield && d1) { ally.shield.mode = 'shield'; ally.shield.up = true; allyStand(d1.x - 12, d1.y + 2); } },
        tick: () => {   // 林栎走到靶子跟前再撞一下
          const d1 = enemies[1];
          if (tut.bashDemo) { if (tut.bashDemo !== 'said' && tut.stepT > tut.bashDemo) { tut.bashDemo = 'said'; say('该你了：按 4 选盾牌，走到靶子跟前按左键。'); } return; }
          if (!ally || !d1 || tut.stepT < 1 || Math.hypot(ally.x - d1.x, ally.y - d1.y) > 21.5) return;
          tut.bashDemo = tut.stepT + .9; ally.aim = Math.atan2(d1.y - ally.y, d1.x - ally.x); ally.face = Math.cos(ally.aim) < 0 ? -1 : 1; ally.bashCd = 0; bash(ally);
        },
        onLeave: () => { if (ally?.shield) { ally.shield.up = false; ally.shield.mode = 'gunShield'; } allyFollow(); }, target: () => enemies[1], check: () => tut.flags.bashed },
      { title: '盾牌加枪', say: '盾牌和枪也能一起拿：左手盾牌、右手 M16。开镜或开枪的时候，得把枪架到盾牌边上，盾牌会往左斜——身子还护得住，头就不一定了。', text: '按 4 打开武器列表：只拿盾牌时再点一下盾牌（或点 M16），或者在盾牌卡上点鼠标右键，都是盾牌 + M16；再按住右键开镜，打中靶子一次。',
        target: () => enemies[0], check: () => !!tut.flags.gunShieldAds },
      { title: '盾牌频闪灯', say: '盾牌左上角装着战术频闪灯。看我举盾对着靶子打开它——一闪一闪的强光，敌人会被晃得看不清，开枪乱打，甚至打到自己人。', text: '举着盾牌对着稻草靶按 L 打开频闪灯（只拿盾牌时按右键也行，冷却 6 秒）。频闪灯可以按 Y 装上或拆下。',
        onEnter: () => { giveAllyShield(); near2(); },
        demo: [[1.2, () => { const d0 = enemies[1]; if (!ally?.shield || !d0) return; ally.aim = Math.atan2(d0.y - ally.y, d0.x - ally.x); ally.face = Math.cos(ally.aim) < 0 ? -1 : 1; ally.shield.up = true; }],
          [1.8, () => { if (ally) strobe(ally); }], [4, () => { if (ally?.shield) ally.shield.up = false; say('该你了：举盾，对着靶子按 L。'); }]],
        onLeave: () => { if (ally) ally.shield = null; allyFollow(); }, target: () => enemies[1], check: () => tut.flags.strobe },
      { title: '战术匕首和背后处决', say: '再教你用匕首。按 4 拿出黑色战术匕首：贴近了左键刺，5 刀放倒一个人，声音很小。敌人没发现你的时候，蹲下潜行摸到他正后方按 F——捂住嘴、连刺三刀，4 秒他就倒了。看我拿那个靶子演示（靶子面朝西，背后是东边）。', text: '按 4 左键点“战术匕首”，走到稻草靶跟前左键刺一下；再按 C 蹲下，绕到靶子背后（★），头上出现“[F] 处决”时按 F。处决的 4 秒里你站着动不了，被打照样掉血，不是无敌的。',
        onEnter: () => { tut.flags.stabbed = false; tut.flags.takedown = false; tut.tdDemo = 0; const d2 = enemies[2]; if (ally && d2) allyStand(d2.x + 14, d2.y + 16); },   // 先绕到靶子东南边，再贴到它背后（别从正面撞上去；林栎走到离目标 10 以内就停）
        tick: () => {   // 林栎先对着第三个靶子演示一遍处决
          const d2 = enemies[2];
          if (!ally || !d2 || tut.tdDemo === 2) return;
          const toSay = () => { tut.tdDemo = 2; allyFollow(); say('就这样。该你了：按 4 拿匕首，先刺靶子一下，再蹲着绕到靶子背后（★）按 F。'); };
          if (tut.tdDemo === 0 && Math.hypot(ally.x - d2.x - 14, ally.y - d2.y - 16) < 12) { tut.tdDemo = .5; allyStand(d2.x + 12, d2.y - 1); }
          else if (tut.tdDemo === .5 && Math.hypot(ally.x - d2.x - 12, ally.y - d2.y + 1) < 12 && !d2.heldBy && !ally.down) { tut.tdDemo = 1; startTakedown(ally, d2); say('看好了：从背后捂住嘴，连刺三刀。'); }
          else if (tut.tdDemo === 1 && !ally.takedown) toSay();
          else if (tut.tdDemo < 1 && tut.stepT > 14) toSay();   // 林栎被什么挡住了过不去：不等演示了
        },
        onLeave: () => { if (ally?.takedown) endTakedown(ally, false); allyFollow(); },
        get marker() { const d = enemies[0]; return d && tut.flags.stabbed ? { x: d.x + 13, y: d.y } : null; },
        target: () => enemies[0], check: () => tut.flags.stabbed && tut.flags.takedown },
      { title: '肾上腺素', say: '看我打肾上腺素：拔掉蓝色安全帽，对准大腿，按住 3 秒。药效过了会手抖。', text: '按 2，鼠标中键点“肾上腺素笔”，左键使用。',
        onEnter: near2, demo: [[.6, () => allyUse('adrenaline')], [5, () => say('该你了。')]], onLeave: allyFollow, check: () => tut.flags.used_adrenaline },
      { title: '语音指令', say: '打起来可以直接喊我。按 5 打开语音指令：叫我跟上或原地守着、打你瞄的那个人、往你瞄的地方扔手雷或闪光弹、掩护你、举盾、戴面具、换子弹……我听到就回“收到”。', text: '按 5 打开语音指令列表，左键点一条（比如“掩护我”）说给林栎听。按 T 可以直接喊他跟上或原地待命。另外按 V 打开他的背包，在“装备”里能把防毒面具、盾牌交给他，他会马上用上。',
        onLeave: allyFollow, check: () => !!tut.flags.voice },
      { title: '撬锁', say: '那个双锁箱要撬。听到“咔哒”、锁芯发光时按空格。', text: '对着双锁箱按 E 选“撬锁”，A/D 移动撬棍。两道锁都对才会开，第二道错了会复原。打开后把东西拿走。', target: () => containers.find(c => c.tutorial && c.kind === 'locked'), check: () => tut.flags.picked },
      { title: '野外合成', say: '按 F 打开合成台——游戏会暂停，慢慢做题。用食盐、白砂糖和蒸馏水配一瓶电解质水。', text: '先答对实验手册的练习题，再站着不动 2 秒。双锁箱里的“爆炸配方”也能在这里直接做手雷（工艺保密）。', check: () => tut.flags.craftedSaline },
      { title: '救队友', say: '假设我中弹倒下了——走过来按 F 救我，站着别动 4 秒。', text: '走到倒地的林栎身边按 F，站着不动救他起来。',
        onEnter: () => { if (!ally) return; allyFollow(); ally.down = true; ally.hp = 0; ally.bleed = BLEED.ally; ally.demo = true; tut.revivedAlly = false; }, target: () => ally, check: () => tut.revivedAlly },
      { title: '拖人', say: '要是我倒在枪口下，先按 H 把我拖到安全的地方（★），再按 F 救我。', text: '按 H 拖着林栎走到 ★，再按 F 救他。',
        onEnter: () => { if (!ally) return; ally.down = true; ally.hp = 0; ally.bleed = BLEED.ally; ally.demo = true; tut.revivedAlly = false; tut.dragDist = 0; }, marker: { x: 430, y: 1615 },
        tick: () => { if (ally && !ally.down && !(tut.dragDist > 25 && Math.hypot(ally.x - 430, ally.y - 1615) < 40)) { ally.down = true; ally.hp = 0; ally.bleed = BLEED.ally; ally.demo = true; tut.revivedAlly = false; ally.bubble = { text: '先按 H 把我拖到 ★，再救我！', t: 2.5 }; } },
        check: () => tut.revivedAlly && tut.dragDist > 25 && Math.hypot(ally.x - 430, ally.y - 1615) < 40 },
      { title: '自救', say: '这回换你倒下了。按住 F 8 秒，自己爬起来。平时你倒下，我会过去拉你。', text: '按住 F 8 秒自救。',
        onEnter: () => { goDown('训练'); if (player.downed) player.downed.demo = true; tut.selfRevived = false; }, check: () => tut.selfRevived },
      { title: '潜水准备', say: '最后去码头。按 E 选“背氧气罐下潜”：戴上潜水镜、背上氧气瓶、穿上脚蹼。我也背一个，跟你一起下去。', text: '沿着小路往东走到码头的 ★，按 E，选背氧气罐下潜。码头北边的潜水小屋里还有氧气罐。', onEnter: allyFollow, marker: { x: DOCK.x - 8, y: DOCK.y }, check: () => player.area === 'water' },
      { title: '游泳', say: '用 W A S D 游，按住 Shift 快速游。留意左上角的氧气，我就跟在你旁边。', text: '游到沉船旁的 ★。林栎背着氧气罐跟着你游。', marker: WRECK_MARK, check: () => nearW(WRECK_MARK, 22) },
      { title: '水下搜索', say: '沉船边上有个训练箱。游过去按 E 搜，把东西拿走——水下开箱会多耗 3 秒氧气。', text: '游到 ★ 旁的训练沉箱，按 E 搜索，拿走里面的东西（镁条可以拿回去做闪光震撼弹）。', marker: { x: 600, y: 410, area: 'water' }, check: () => tut.flags.lootedWater },
      { title: '上浮', say: '拿到了！回到绳子那里按 E 上浮，我跟你一起上去。', text: '游回上浮绳旁的 ★，按 E 上浮。', marker: ROPE, check: () => player.area === 'land' && tut.flags.surfaced },
      { title: '完成训练', say: '干得漂亮！所有道具你都会用了。回营地吧。', text: '走到营地的 ★ 结束训练。回基地后到工作台，按“实验手册”自己配一瓶电解质水。', marker: { x: 200, y: 1700 }, check: () => near({ x: 200, y: 1700 }, 16) },
    ];
    const nearW = (pt, r) => player.area === 'water' && Math.hypot(player.x - pt.x, player.y - pt.y) < r;
    const near = (pt, r) => player.area === 'land' && Math.hypot(player.x - pt.x, player.y - pt.y) < r;
    function updateTutorial(dt = 0) {
      if (!tutorial || tut.done) return;
      const s = TUT[tut.step];
      if (s && tut.entered !== tut.step) {
        tut.entered = tut.step; tut.stepT = 0;
        if (s.onEnter) s.onEnter();
        if (ally && s.say) ally.bubble = { text: s.say.split(/(?<=[。！？])/)[0], t: 5 };
      }
      tut.stepT = (tut.stepT || 0) + dt;
      if (s && s.demo) { tut.demoI = tut.entered === tut.demoStep ? tut.demoI : 0; tut.demoStep = tut.entered; while (tut.demoI < s.demo.length && s.demo[tut.demoI][0] <= tut.stepT) { s.demo[tut.demoI][1](); tut.demoI++; } }
      if (s && s.tick) s.tick(dt);
      if (s && s.check()) {
        if (s.onLeave) s.onLeave();
        tut.step++;
        sound('step');
        if (tut.step >= TUT.length) { tut.done = true; notice('训练完成！'); setTimeout(() => finish(true, '训练完成'), 700); }
        else notice('完成！下一步：' + TUT[tut.step].title);
      }
    }
    function tutorialTarget() {
      if (!tutorial || tut.done) return null;
      const s = TUT[tut.step];
      if (!s) return null;
      if (s.marker) return s.marker;
      const t = s.target && s.target();
      return t ? { x: t.x, y: t.y } : null;
    }

    /* ================= 主循环 ================= */
    function update(dt) {
      if (menu && (menu.kind === 'craft' || menu.kind === 'craftq')) return;   // 打开合成台、做题时游戏暂停：倒计时停、敌人不动
      time += dt;
      if (!tutorial) elapsed += dt;
      noticeCd -= dt;
      updatePlayer(dt);
      if (!running) return;
      if (ally) updateAlly(dt);
      for (const e of enemies) updateEnemy(e, dt);
      for (let i = enemies.length - 1; i >= 0; i--) if (enemies[i].boxed && enemies[i].deadT > 1) enemies.splice(i, 1);
      separate();
      updateBullets(dt);
      updateGrenades(dt);
      updateClouds(dt);
      updateFires(dt);
      updateJobs(dt);
      updateDoors(dt);
      if (lockpick) updateLockpick(dt);
      for (let i = particles.length - 1; i >= 0; i--) {
        const q = particles[i];
        q.life -= dt;
        if (q.life <= 0) { particles.splice(i, 1); continue; }
        q.x += q.vx * dt; q.y += q.vy * dt; q.vy += q.g * dt; q.size += q.grow * dt;
        if (q.bubble) q.x += Math.sin(time * 6 + q.y) * .2;
      }
      for (const f of fish) {
        const S = schools[f.s];
        f.vx += (S.x - f.x) * dt * .8 + rand(-6, 6) * dt; f.vy += (S.y - f.y) * dt * .8 + rand(-6, 6) * dt;
        const pd = player.area === 'water' ? Math.hypot(f.x - player.x, f.y - player.y) : 999;
        if (pd < 50) { f.vx += (f.x - player.x) / pd * 60 * dt; f.vy += (f.y - player.y) / pd * 60 * dt; }
        const sp = Math.hypot(f.vx, f.vy), max = pd < 50 ? 60 : 24;
        if (sp > max) { f.vx *= max / sp; f.vy *= max / sp; }
        f.x += f.vx * dt; f.y += f.vy * dt;
      }
      for (const S of schools) { if (Math.hypot(S.tx - S.x, S.ty - S.y) < 20) { S.tx = rand(150, 1250); S.ty = rand(150, 780); } S.x += (S.tx - S.x) * dt * .15; S.y += (S.ty - S.y) * dt * .15; }
      updateEvac();
      updateTutorial(dt);
      if (!tutorial && elapsed >= LIMIT) finish(false, '30 分钟行动窗口已结束');
      shake = Math.max(0, shake - dt * 24); hurtFlash = Math.max(0, hurtFlash - dt); flashT = Math.max(0, flashT - dt * 1.4);
    }
    function frame(now) {
      if (!running) return;
      const dt = Math.min(.1, Math.max(0, (now - last) / 1000)); last = now;
      if (!paused) {
        acc += dt;
        let n = 0;
        while (acc >= 1 / 60 && n < 6) { update(1 / 60); acc -= 1 / 60; n++; if (!running) return; }
        if (n >= 6) acc = 0;
      }
      render(dt);
      hudT -= dt; if (hudT <= 0) { hudT = .1; hud(); }
      miniT -= dt; if (miniT <= 0) { miniT = .2; drawMinimap(); }
      raf = requestAnimationFrame(frame);
    }

    /* ================= 绘制 ================= */
    function resize() {
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      const w = Math.max(320, Math.round(canvas.clientWidth * dpr)), h = Math.max(200, Math.round(canvas.clientHeight * dpr));
      if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
      // 只用整数倍缩放：每个美术像素在屏幕上都是 N×N 的锐利方块，永远不做平滑（不会糊）
      const base = Math.max(1, Math.min(w / 520, h / 320)) * 1.25;   // 比“刚好放下”再近一些，人物、物品更大
      let bi = 0; for (let i = 0; i < ZOOMS.length; i++) if (Math.abs(ZOOMS[i] - base) <= Math.abs(ZOOMS[bi] - base)) bi = i;
      cam.bi = bi; cam.zoom = ZOOMS[clamp(bi + cam.step, 0, ZOOMS.length - 1)];
      cam.smooth = false;
      cam.vw = w / cam.zoom; cam.vh = h / cam.zoom; cam.dpr = dpr; cam.ui = dpr * (window.UI_SCALE || 1);
    }
    const ZOOMS = ART > 1 ? [2, 4, 6, 8] : [1, 2, 3, 4, 5, 6];
    function zoomBy(d) {
      const old = cam.step;
      const bi = cam.bi || 0;
      cam.step = clamp(clamp(bi + cam.step, 0, ZOOMS.length - 1) + d, 0, ZOOMS.length - 1) - bi;
      if (cam.step === old || ZOOMS[bi + cam.step] === cam.zoom) { notice(d > 0 ? '已经是最近的镜头了' : '已经是最远的镜头了'); return; }
      try { localStorage.setItem('creek.zoom2', String(cam.step)); } catch {}
      const ox = cam.x + cam.vw / 2, oy = cam.y + cam.vh / 2;
      resize(); cam.x = ox - cam.vw / 2; cam.y = oy - cam.vh / 2;
      notice('镜头' + (d > 0 ? '拉近' : '拉远') + ' · 像素放大 ' + (cam.zoom / ART) + ' 倍');
    }
    function updateCamera(dt) {
      const A = world[player.area];
      let tx = player.x - cam.vw / 2, ty = player.y - 14 - cam.vh / 2;
      if (mouse.inside && !menu && !lockpick) {   // 镜头往准星那边探一点；开着 3 倍 / 6 倍镜时探得远得多（按准星离屏幕中心多远算，不会越探越远）
        const mag = player.ads ? MOD_SIGHTS[player.mods.sight].mag : 1, L = mag >= 6 ? [.85, 230, 130] : mag >= 3 ? [.6, 140, 80] : [.25, 50, 36];
        const ox = mouse.sx / cam.zoom - cam.vw / 2, oy = mouse.sy / cam.zoom - cam.vh / 2;
        const mx = Math.min(L[1], Math.max(0, cam.vw / 2 - 28)), my = Math.min(L[2], Math.max(0, cam.vh / 2 - 36));   // 你自己始终留在画面里
        tx += clamp(ox * L[0], -mx, mx); ty += clamp(oy * L[0], -my, my);
      }
      if (cam.snap) { cam.x = tx; cam.y = ty; cam.snap = false; }
      cam.x += (tx - cam.x) * Math.min(1, dt * 7); cam.y += (ty - cam.y) * Math.min(1, dt * 7);
      cam.x = A.W <= cam.vw ? (A.W - cam.vw) / 2 : clamp(cam.x, 0, A.W - cam.vw);
      cam.y = A.H <= cam.vh ? (A.H - cam.vh) / 2 : clamp(cam.y, 0, A.H - cam.vh);
    }
    const IN = (x, y, m = 40) => x > cam.x - m && x < cam.x + cam.vw + m && y > cam.y - m && y < cam.y + cam.vh + m * 2;
    function px(x, y, w, h, c) { ctx.fillStyle = c; ctx.fillRect(Math.round(x), Math.round(y), w, h); }
    // 方块像素的椭圆 / 圆环：逐行填充，边缘是锐利的台阶，不做抗锯齿
    function pxEllipse(cx, cy, rx, ry, c) {
      ctx.fillStyle = c; const st = 1 / ART;
      for (let Y = Math.floor((cy - ry) * ART); Y <= Math.ceil((cy + ry) * ART); Y++) {
        const y = Y / ART, t = (y + st / 2 - cy) / ry; if (t <= -1 || t >= 1) continue;
        const half = rx * Math.sqrt(1 - t * t), x0 = Math.round((cx - half) * ART) / ART, x1 = Math.round((cx + half) * ART) / ART;
        if (x1 > x0) ctx.fillRect(x0, y, x1 - x0, st);
      }
    }
    function pxRing(cx, cy, rx, ry, c) {
      ctx.fillStyle = c; const n = Math.ceil((rx + ry) * 3.2);
      for (let i = 0; i < n; i++) { const a = i / n * TAU; ctx.fillRect(Math.round(cx + Math.cos(a) * rx), Math.round(cy + Math.sin(a) * ry), 1, 1); }
    }
    // 高清精灵：内部是 ART 倍像素，按“美术像素”尺寸画；位置对齐到高清像素
    function blit(spr, x, y) { ctx.drawImage(spr, Math.round(x * ART) / ART, Math.round(y * ART) / ART, spr.ww || spr.width, spr.wh || spr.height); }
    function pixLine(x0, y0, x1, y1, c, w = 1) {
      const n = Math.max(1, Math.ceil(Math.hypot(x1 - x0, y1 - y0)));
      ctx.fillStyle = c;
      for (let i = 0; i <= n; i++) ctx.fillRect(Math.round(x0 + (x1 - x0) * i / n), Math.round(y0 + (y1 - y0) * i / n), w, w);
    }
    function render(dt) {
      resize();
      updateCamera(dt);
      if (mouse.inside && !mouse.pinned) { mouse.wx = cam.x + mouse.sx / cam.zoom; mouse.wy = cam.y + mouse.sy / cam.zoom; }   // 镜头在动、鼠标没动：准星对着的地方也跟着变
      const A = world[player.area], RA = run[player.area], area = player.area, Z = cam.zoom;
      const sx = shake ? rand(-shake, shake) * .5 : 0, sy = shake ? rand(-shake, shake) * .5 : 0;
      const cx = Math.round((cam.x + sx) * Z) / Z, cy = Math.round((cam.y + sy) * Z) / Z;
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.imageSmoothingEnabled = false;
      ctx.fillStyle = area === 'water' ? '#10282e' : '#1a2a1c';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.setTransform(Z, 0, 0, Z, -cx * Z, -cy * Z);
      ctx.imageSmoothingEnabled = !!cam.smooth;
      const gx = Math.max(0, Math.floor(cx)), gy = Math.max(0, Math.floor(cy));
      const gw = Math.min(A.W - gx, Math.ceil(cam.vw) + 2), gh = Math.min(A.H - gy, Math.ceil(cam.vh) + 2);
      if (gw > 0 && gh > 0) ctx.drawImage(A.ground, gx * ART, gy * ART, gw * ART, gh * ART, gx, gy, gw, gh);
      if (area === 'land') {
        for (const s of A.sparkles) {
          if (!IN(s.x, s.y, 10)) continue;
          const ph = Math.sin(time * 1.6 + s.ph);
          if (ph < .1) continue;
          const yy = s.river ? s.y + ((time * 16 + s.ph * 10) % 24) - 12 : s.y;
          ctx.globalAlpha = ph * .55; px(s.x + (s.river ? 0 : Math.sin(time + s.ph) * 2), yy, s.len, 1, '#b8e4e0');
        }
        ctx.globalAlpha = 1;
      }
      // 地面贴花：焦痕、冰面、火池
      for (const s of scorches) if (s.area === area && IN(s.x, s.y)) { ctx.globalAlpha = .45; pxEllipse(s.x, s.y, s.r, s.r * .6, '#1e1a16'); }
      ctx.globalAlpha = 1;
      for (const f of frosts) if (f.area === area && IN(f.x, f.y)) {   // 液氮冻成的冰面：淡蓝的冰、白霜的边、几道反光
        const al = Math.min(1, (f.dur - f.t) / 1.5, f.t / .2);
        ctx.globalAlpha = .5 * al; pxEllipse(f.x, f.y, f.r, f.r * .62, '#cdeeff');
        ctx.globalAlpha = .45 * al; pxEllipse(f.x, f.y, f.r * .82, f.r * .62 * .82, '#e6f9ff');
        ctx.globalAlpha = .8 * al; for (let i = 0; i < 7; i++) { const q = i * 2.1 + f.x * .013; px(f.x + Math.cos(q) * f.r * .55 - 3, f.y + Math.sin(q) * f.r * .34, 6 + (i % 3) * 2, .5, '#ffffff'); }
        ctx.globalAlpha = 1;
      }
      for (const f of fires) if (f.area === area && IN(f.x, f.y)) {
        const a = f.t < f.dur ? 1 : Math.max(0, 1 - (f.t - f.dur) / .6);
        ctx.globalAlpha = .55 * a; pxEllipse(f.x, f.y, f.r, f.r * .7, '#c84a1a');
        ctx.globalAlpha = .5 * a; pxEllipse(f.x, f.y, f.r * .6, f.r * .42, '#ffb040'); ctx.globalAlpha = 1;
      }
      // 撤离点与教程标记
      if (area === 'land') {
        if (evac) { const z = exits.find(x => x.kind === evac.kind); ctx.globalAlpha = .55 + Math.sin(time * 6) * .3; pxRing(z.x, z.y, 36, 24, evac.arrived ? '#9cff7a' : '#ffd070'); ctx.globalAlpha = 1; }
      }
      { const tt = tutorialTarget(); if (tt && TUT[tut.step].marker && (tt.area || 'land') === area) { const s = 1 + Math.sin(time * 5) * .15; pxRing(tt.x, tt.y, 12 * s, 8 * s, '#ffe070'); star(tt.x, tt.y - 18 - Math.sin(time * 4) * 2); } }
      // Y 排序
      const q = [];
      const add = (y, fn) => q.push({ y, fn });
      if (area === 'land') {
        for (const t of RA.trees) {
          if (!IN(t.x, t.y, 40)) continue;
          add(t.y, () => drawTree(t));
        }
        for (const d of RA.doors) if (IN(d.x, d.y)) add(d.y + d.h, () => drawDoor(d));
      } else for (const w of A.weeds) if (IN(w.x, w.y, 30)) add(w.y, () => drawWeed(w));
      for (const pr of A.props) if (IN(pr.x, pr.y, 60)) add(pr.y, () => { blit(pr.spr, pr.x - pr.ox, pr.y - pr.oy); if (pr.fire && chance(.5)) flame(pr.x + rand(-4, 4), pr.y - 6, 'land', .8); });
      for (const c of containers) if (c.area === area && !c.gone && IN(c.x, c.y)) add(c.y, () => drawContainer(c));
      const depthY = a => a.vault && a.vault.t / a.vault.dur < .8 ? Math.max(a.y, a.vault.depth) : a.y;   // 正在翻的人画在东西前面
      for (const e of enemies) if (e.area === area && IN(e.x, e.y)) add(e.y, () => drawActor(e));
      if (ally && ally.area === area && IN(ally.x, ally.y)) add(depthY(ally), () => drawActor(ally));
      add(depthY(player), () => drawActor(player));
      for (const g of grenades) if (g.area === area && IN(g.x, g.y)) add(g.y, () => drawGrenade(g));
      if (area === 'water') for (const f of fish) if (IN(f.x, f.y)) add(f.y, () => drawFish(f));
      for (const b of A.buildings) {
        if (!IN(b.x + b.w / 2, b.y + b.h / 2, Math.max(b.w, b.h))) continue;
        const inside = player.area === 'land' && player.x > b.x - 2 && player.x < b.x + b.w + 2 && player.y > b.y - 2 && player.y < b.y + b.h + 2;
        b.fadeNow = lerp(b.fadeNow ?? 1, inside ? .08 : b.outsideAlpha, Math.min(1, dt * 8));
        add(b.y + b.h, () => { ctx.globalAlpha = b.fadeNow; blit(b.roofArt, b.x, b.y - b.lift); ctx.globalAlpha = 1; });
      }
      q.sort((a, b) => a.y - b.y);
      for (const o of q) o.fn();
      if (player.laserPt && player.laserFrom && area === player.area) {   // 镭射：一道淡淡的红光，照到的地方一个亮红点
        const [x0, y0] = player.laserFrom, x1 = player.laserPt.x, y1 = player.laserPt.y - 12;
        ctx.save(); ctx.globalCompositeOperation = 'lighter';
        ctx.strokeStyle = 'rgba(255,40,30,.3)'; ctx.lineWidth = .5; ctx.beginPath(); ctx.moveTo(x0, y0); ctx.lineTo(x1, y1); ctx.stroke();
        ctx.fillStyle = 'rgba(255,60,40,.4)'; ctx.fillRect(x1 - 1.5, y1 - 1.5, 3, 3); ctx.fillStyle = '#ff5040'; ctx.fillRect(x1 - .5, y1 - .5, 1, 1);
        ctx.restore();
      }
      player.laserFrom = null;
      // 投掷瞄准：抛物线虚线 + 落点圈
      if (player.grenade && area === 'land') {
        const tx = mouse.wx, ty = mouse.wy + 12, sx = player.x, sy = player.y;
        const dd = Math.hypot(tx - sx, ty - sy), hgt = Math.min(40, dd * .25);
        for (let i = 1; i < 20; i++) { const t = i / 20; if (i % 2) continue; px(sx + (tx - sx) * t, sy + (ty - sy) * t - 14 * (1 - t) - Math.sin(t * Math.PI) * hgt, 1, 1, '#ffe8a0'); }
        const gt = player.grenade.t, r = (D.THROWS[gt] && D.THROWS[gt].radius) || 30;
        ctx.globalAlpha = .7; pxRing(tx, ty, r, r * .62, D.THROWS[gt]?.color || '#ffe070'); ctx.globalAlpha = 1;
      }
      // 子弹
      for (const b of bullets) if (b.area === area) {
        const L = .03, x0 = b.x - b.vx * L, y0 = b.y - b.vy * L;
        ctx.globalAlpha = .55; pixLine(x0, y0 - 12, b.x, b.y - 12, b.color, 1);
        ctx.globalAlpha = 1; pixLine(b.x - (b.x - x0) * .4, b.y - 12 - (b.y - y0) * .4, b.x, b.y - 12, b.color, 1);
      }
      // 云：烟、毒气、氨气
      for (const c of clouds) if (c.area === area && IN(c.x, c.y, c.r + 20)) drawCloud(c);
      // 粒子
      for (const p of particles) {
        if (p.area !== area || !IN(p.x, p.y, 20)) continue;
        const a = clamp(p.life / p.max, 0, 1);
        if (p.glow) { ctx.globalCompositeOperation = 'lighter'; ctx.globalAlpha = a; }
        else ctx.globalAlpha = p.soft ? a * .7 : Math.min(1, a * 1.6);
        ctx.fillStyle = p.color;
        if (p.soft) pxEllipse(p.x, p.y - p.z, p.size, p.size, p.color);
        else if (p.bubble) { ctx.strokeStyle = p.color; ctx.lineWidth = .7; ctx.beginPath(); ctx.arc(p.x, p.y, p.size, 0, TAU); ctx.stroke(); }
        else { const sz = Math.max(1, Math.round(p.size)); ctx.fillRect(Math.round(p.x - sz / 2), Math.round(p.y - p.z - sz / 2), sz, sz); }
        ctx.globalAlpha = 1; ctx.globalCompositeOperation = 'source-over';
      }
      // 直升机
      if (evac && area === 'land' && evac.remaining < 7) { const z = exits.find(x => x.kind === evac.kind); drawHeli(z.x, z.y, evac.remaining); }
      // 火光与照明
      ctx.globalCompositeOperation = 'lighter';
      for (const f of fires) if (f.area === area && f.t < f.dur && IN(f.x, f.y)) glow(f.x, f.y - 6, f.r * 1.8, 'rgba(255,140,50,.22)');
      for (const t of burningTrees) if (area === 'land' && IN(t.x, t.y)) glow(t.x, t.y - 20, 50, 'rgba(255,130,40,.2)');
      for (const c of containers) if (c.job && c.area === area && c.job.kind === 'thermite') glow(c.x, c.y - 8, 34 + Math.random() * 6, 'rgba(255,240,200,.35)');
      ctx.globalCompositeOperation = 'source-over';
      // 屏幕空间
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.imageSmoothingEnabled = false;
      const W = canvas.width, H = canvas.height;
      if (area === 'water') drawUnderwaterOverlay(W, H);
      if (flashT > 0) { ctx.fillStyle = 'rgba(255,255,246,' + Math.min(.42, flashT).toFixed(3) + ')'; ctx.fillRect(0, 0, W, H); }   // 闪光：白一下，不刺眼
      drawWorldLabels();
      if (hurtFlash > 0 || player.hp < 30) {
        const a = Math.max(hurtFlash, player.hp < 30 ? (30 - player.hp) / 60 * (.6 + Math.sin(time * 5) * .4) : 0);
        const g = ctx.createRadialGradient(W / 2, H / 2, Math.min(W, H) * .3, W / 2, H / 2, Math.max(W, H) * .7);
        g.addColorStop(0, 'rgba(160,20,10,0)'); g.addColorStop(1, 'rgba(160,20,10,' + Math.min(.6, a) + ')');
        ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
      }
      if (player.status.burn > 0) { ctx.fillStyle = 'rgba(255,110,30,' + (.12 + Math.sin(time * 14) * .05) + ')'; ctx.fillRect(0, 0, W, H); }
      if (inCloud(player, 'smoke')) {
        const s = toScreen(player.x, player.y - 12), r0 = SMOKE_SIGHT * cam.zoom * .55, r1 = SMOKE_SIGHT * cam.zoom * 1.25;
        const g = ctx.createRadialGradient(s.x, s.y, r0, s.x, s.y, r1); g.addColorStop(0, 'rgba(214,218,212,.12)'); g.addColorStop(1, 'rgba(214,218,212,.9)');
        ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
      }
      if (inCloud(player, 'chlorine')) { ctx.fillStyle = 'rgba(190,220,80,.25)'; ctx.fillRect(0, 0, W, H); }
      if (player.status.frozen > 0) { ctx.fillStyle = 'rgba(180,235,255,.28)'; ctx.fillRect(0, 0, W, H); }
      drawOffscreen(W, H);
      if (lockpick) drawLockpick(W, H);
      else if (mouse.inside && !menu) { if (player.ads && !wheel && !quick) drawScope(); else drawCrosshair(); }
      if (wheel && !lockpick) drawWheel();
      if (quick && !lockpick && !menu) drawQuick(W, H);
    }
    function star(x, y) { const c = '#ffe070'; px(x - 1, y - 4, 3, 9, c); px(x - 4, y - 1, 9, 3, c); px(x - 2, y - 2, 5, 5, '#fff6c0'); }
    function glow(x, y, r, col) { const g = ctx.createRadialGradient(x, y, 0, x, y, r); g.addColorStop(0, col); g.addColorStop(1, 'rgba(0,0,0,0)'); ctx.fillStyle = g; ctx.fillRect(x - r, y - r, r * 2, r * 2); }
    function drawTree(t) {
      const behind = player.area === 'land' && player.y < t.y && player.y > t.y - t.spr.wh + 10 && Math.abs(player.x - t.x) < t.spr.ww / 2;
      if (t.state === 2) { blit(t.burnt, t.x - t.burnt.ww / 2, t.y - t.burnt.wh + 2); return; }
      if (behind) ctx.globalAlpha = .45;
      if (t.state === 1 && t.burn > 6) {
        ctx.globalAlpha = Math.max(.2, 1 - (t.burn - 6) / 3) * (behind ? .45 : 1);
        blit(t.spr, t.x - t.ox, t.y - t.oy);
        ctx.globalAlpha = 1 - ctx.globalAlpha;
        blit(t.burnt, t.x - t.burnt.ww / 2, t.y - t.burnt.wh + 2);
      } else blit(t.spr, t.x - t.ox, t.y - t.oy);
      ctx.globalAlpha = 1;
    }
    function drawWeed(w) {
      const n = Math.ceil(w.h / 4);
      if (!w.c2) w.c2 = P.adjust(w.c, .08, 6);
      for (let i = 0; i < n; i++) {
        const t = i / n, x = w.x + Math.sin(time * 1.6 + w.ph + t * 2) * t * 4, y = w.y - i * 4;
        px(x, y - 4, 2, 5, i % 2 ? w.c : w.c2);
      }
    }
    function drawFish(f) {
      const ang = Math.atan2(f.vy, f.vx), cx = Math.cos(ang), sy = Math.sin(ang), wig = Math.sin(time * 14 + f.ph);
      if (!f.c2) f.c2 = P.adjust(f.col, -.12, -8);
      px(f.x - 2, f.y - 1, 4, 2, f.col); px(f.x - cx * 3 - 1, f.y - sy * 3 - 1 + wig * .7, 2, 2, f.c2); px(f.x + cx * 2, f.y - 1, 1, 1, '#1a1a1a');
    }
    function drawDoor(d) {
      const k = d.openT || 0, col = d.card === 'card_lab' ? '#d04444' : '#3a6ad0';
      if (d.w > d.h) {
        const w = Math.round(d.w * (1 - k * .9));
        px(d.x, d.y - 6, w, d.h + 6, '#5a6068'); px(d.x, d.y - 6, w, 2, '#8a9098'); px(d.x + 2, d.y - 2, Math.max(0, w - 4), 2, col);
        if (!d.open) px(d.x + d.w + 1, d.y - 8, 3, 4, Math.sin(time * 4) > 0 ? col : '#2a2a2a');
      } else {
        const h = Math.round(d.h * (1 - k * .9));
        px(d.x - 1, d.y, d.w + 2, h, '#5a6068'); px(d.x - 1, d.y, 2, h, '#8a9098'); px(d.x + 3, d.y + 2, 2, Math.max(0, h - 4), col);
        if (!d.open) px(d.x - 4, d.y - 4, 3, 4, Math.sin(time * 4) > 0 ? col : '#2a2a2a');
      }
    }
    function drawContainer(c) {
      const spr = P.container(c.kind, c.opened || (c.searched && !c.locked && c.kind !== 'deathbox' && c.kind !== 'charcoal'));
      const x = Math.round(c.x - spr.ww / 2), y = Math.round(c.y - spr.wh + 1);
      blit(spr, x, y);
      if (c.leader) {   // 小队长的盒子：上面放着他那顶暗红色贝雷帽，帽徽是金色的
        const q = v => Math.round(v * ART) / ART, bx = c.x + 2, by = y + 1;
        const R = (x, yy, w, h, col) => { ctx.fillStyle = col; ctx.fillRect(q(x), q(yy), w, h); };
        R(bx - 5, by - 1, 10, 1.5, '#4a1622'); R(bx - 4.5, by - 2.5, 9, 2, '#7c2a3c'); R(bx - 3.5, by - 3.5, 6.5, 1, '#9a3a50'); R(bx - 4.5, by - .5, 9, .5, '#2a0c14');
        R(bx + 1.5, by - 2.5, 2, 2, '#d8b040'); R(bx + 1.5, by - 2.5, 1, 1, '#fff2b0');
      }
      if (c.kind === 'deathbox' && hasItems(c)) { ctx.globalAlpha = .5 + Math.sin(time * 4 + c.id) * .3; px(c.x - 1, y - 5, 2, 2, '#ffe070'); ctx.globalAlpha = 1; }
      const lx = c.x, ly = c.y - 8;
      if (c.lock === 'locked' || c.lock === 'picked' || (c.job && c.job.kind === 'c4')) {
        for (const o of [-5, 4]) {
          const open = c.lock === 'picked';
          px(lx + o - 1, ly - (open ? 5 : 3), 4, 1, '#9aa0a8'); px(lx + o - 1, ly - (open ? 5 : 3), 1, open ? 3 : 2, '#9aa0a8'); px(lx + o + 2, ly - (open ? 5 : 3), 1, open ? 1 : 2, '#9aa0a8');
          px(lx + o - 2, ly - 1, 6, 5, open ? '#a08a40' : '#d8b040'); px(lx + o, ly + 1, 1, 2, '#3a2a10');
        }
      }
      if (c.job && c.job.kind === 'thermite') {
        const k = c.job.t / c.job.dur;
        const col = k < .3 ? P.mix('#9aa0a8', '#d83020', k / .3) : k < .65 ? P.mix('#d83020', '#ffa020', (k - .3) / .35) : P.mix('#ffa020', '#fff8d0', (k - .65) / .35);
        const h = Math.max(1, Math.round(6 * (1 - k * .8)));
        for (const o of [-5, 4]) { px(lx + o - 2, ly - 1 + (6 - h), 6, h, col); px(lx + o - 1, ly + 4, 4, 1 + Math.round(k * 3), '#ff8a20'); }
        px(lx - 4, ly + 4, 9, 1, '#ffd060');
      }
      if (c.lock === 'melted') { px(lx - 7, ly + 2, 15, 3, '#2a2420'); px(lx - 5, ly + 3, 3, 1, '#6a3a20'); px(lx + 3, ly + 3, 3, 1, '#6a3a20'); }
      if (c.lock === 'blasted') { px(lx - 6, ly - 2, 12, 7, '#141210'); px(lx - 4, ly - 3, 8, 1, '#141210'); px(lx - 8, ly + 1, 2, 2, '#3a2a1a'); px(lx + 6, ly - 1, 2, 3, '#3a2a1a'); px(lx - 3, ly - 1, 2, 1, '#8a6440'); }
      if (c.job && c.job.kind === 'c4') { px(lx + 4, ly - 1, 8, 5, '#c8b078'); px(lx + 4, ly + 1, 8, 1, '#8a7a50'); px(lx + 10, ly - 2, 2, 2, Math.sin(time * 18) > 0 ? '#ff3030' : '#5a1010'); }
      const prog = c.search ? c.search.t / c.search.dur : c.job ? c.job.t / c.job.dur : -1;
      if (prog >= 0) { px(c.x - 10, y - 6, 20, 3, '#14201a'); px(c.x - 10, y - 6, Math.round(20 * prog), 3, c.job?.kind === 'c4' ? '#ff5a3a' : '#ffd060'); }
    }
    function drawGrenade(g) {
      ctx.globalAlpha = .35; px(g.x - 2, g.y - 1, 5, 2, '#000'); ctx.globalAlpha = 1;
      const col = D.THROWS[g.type].color, y = g.y - g.z - 3;
      px(g.x - 2, y - 2, 4, 4, col); px(g.x - 1, y - 3, 2, 1, '#e0e0e0');
      if (g.type === 'molotov') { px(g.x + Math.cos(g.spin) * 2, y - 4 + Math.sin(g.spin), 2, 2, '#ff9a30'); }
      if (g.type === 'frag' && g.landed && Math.sin(time * 20) > 0) px(g.x - 1, y - 4, 2, 2, '#ff4030');
    }
    function drawCloud(c) {
      const base = { smoke: [222, 226, 220], chlorine: [196, 222, 96], ammonia: [236, 242, 246] }[c.kind];
      const inside = c.kind === 'smoke' && player.area === c.area && Math.hypot(player.x - c.x, player.y - c.y) < c.r * .9;
      const dens = c.kind === 'smoke' ? (inside ? .3 : .82) : c.kind === 'chlorine' ? .42 : .32;
      const a = (1 - c.fade) * dens;
      for (const p of c.puffs) {
        const rr = c.r * p.s * (1 + Math.sin(time * .8 + p.ph) * .08);
        const x = c.x + Math.cos(p.a + time * .05) * p.d * c.r * .75, y = c.y + Math.sin(p.a + time * .05) * p.d * c.r * .5 - 6;
        pxEllipse(x, y, rr, rr, 'rgba(' + base.join(',') + ',' + (a * (.55 + p.d * .2)).toFixed(3) + ')');
      }
    }
    function drawActor(a) {
      const isP = a === player, st = a.status;
      if (a.down || (a === player && a.downed)) {
        ctx.globalAlpha = .3; pxEllipse(a.x, a.y, 12, 3, '#000'); ctx.globalAlpha = 1;
        ctx.save(); ctx.translate(Math.round(a.x), Math.round(a.y - 6)); ctx.rotate(Math.PI / 2); ctx.globalAlpha = a.dead ? .55 : 1; ctx.drawImage(P.person(a === player ? 'player' : 'ally', 0, a.dead ? 'char' : 'normal', null, true), -10, -20, 20, 28); ctx.restore(); ctx.globalAlpha = 1;
        if (!a.dead) {
          const left = a === player ? a.downed.bleed / BLEED.player : a.bleed / BLEED.ally, pul = Math.sin(time * 8) > 0;
          px(a.x - 1, a.y - 25, 3, 7, pul ? '#ff4a3a' : '#a82a20'); px(a.x - 3, a.y - 23, 7, 3, pul ? '#ff4a3a' : '#a82a20');
          px(a.x - 10, a.y - 17, 20, 2, '#2a1a18'); px(a.x - 10, a.y - 17, Math.max(0, Math.round(20 * left)), 2, '#ff6a4a');
          const prog = a === player ? (a.downed.self / SELF_TIME || (ally && ally.reviveT ? ally.reviveT / RESCUE_TIME : 0)) : (player.rescue ? player.rescue.t / RESCUE_TIME : 0);
          if (prog > 0) { px(a.x - 10, a.y - 14, 20, 2, '#14201a'); px(a.x - 10, a.y - 14, Math.round(20 * Math.min(1, prog)), 2, '#7affa8'); }
        }
        return;
      }
      const kind = isP ? 'player' : a === ally ? 'ally' : a.kind;
      let frame = a.moving ? Math.floor(a.walkT) % 4 : 0;
      let mode = a.hit > .08 ? 'flash' : st.frozen > 0 && !st.iceLock ? 'frozen' : 'normal';   // 冰冻弹刚炸开：浑身一激灵（发蓝）；冻在冰面上是一层白霜（后面单独画）
      if (a.dead && a.deathKind === 'fire') mode = 'char';
      if (a.dead && a.deathKind === 'frozen') mode = 'rime';   // 冻死的：全身一层白霜
      const pr = a.dead || a.area === 'water' ? 0 : proneFall(a), cr = pr > 0 || a.dead || a.area === 'water' ? 0 : crouchK(a);   // 趴下 / 蹲下的程度
      const tk = a.takedown, held = a.heldBy?.takedown || null, slump = held && a.kind !== 'dummy' ? clamp((held.t - 3.2) / .6, 0, 1) : 0;   // 正在处决别人 / 被处决（最后 0.8 秒软倒在地上）
      const burnLie = a.state === 'burning' && (a.burnPhase === 'down' || a.burnPhase === 'getup');
      const rolling = isP && a.roll, lying = burnLie || !!a.prone || !!a.knocked || !!a.dive || pr > 0 || slump > 0;
      const proneArmed = pr >= .95 && !burnLie && !a.prone && !a.knocked && !a.dive;   // 趴好了：端着枪趴在地上
      const flat = proneArmed && (isP || a === ally);   // 趴好了：换成横着画的趴姿（肚子贴地、抬着头往前看）
      const crawl = flat && a.moving;   // 往前爬：两只胳膊、两条腿轮流往前挪，M16 背在背上
      const armed = !a.dead && a.kind !== 'dummy' && !rolling && !a.vault && !a.pat && (!lying || proneArmed) && a.area !== 'water';   // 翻越、拍火：两只手都占着
      const wm = wmode(a), gunOut = armed && wm !== 'shield' && wm !== 'knife' && !crawl && !tk && !held, knifeOut = armed && wm === 'knife' && !flat && !tk;
      const slung = (armed && !gunOut) || (!!a.pat && !a.dead);   // 只拿盾牌、拿着匕首、处决、拍火时 M16 挎在背上
      if ((isP || a === ally) && a.area === 'water' && !a.dead && !a.down) {   // 水下：游泳动画，冲刺就是快速游（林栎也一样）
        const fr = a.moving ? Math.floor(a.walkT * 1.1) % 4 : Math.floor(time * 2.2) % 4, swim = P.swim(isP ? 'player' : 'ally', fr, a.onTank);
        if (a.moving && chance(a.sprinting ? .5 : .15)) particle(a.x + (a.face < 0 ? 12 : -12), a.y - 8, { vx: rand(-6, 6), vy: rand(-26, -12), life: .8, size: 1.5, color: '#cfeef8', area: a.area, bubble: true });
        ctx.save(); ctx.translate(Math.round((a.x - 15 * (a.face < 0 ? -1 : 1)) * ART) / ART, Math.round((a.y - 14 + Math.sin(time * 3) * .8) * ART) / ART); if (a.face < 0) ctx.scale(-1, 1);
        ctx.drawImage(swim, 0, 0, 30, 14); ctx.restore();
        return;
      }
      // 姿势：滑铲 / 翻越（收腿、蹲在上面）/ 跳起来收腿 / 蹲着单膝跪地、蹲着往前挪
      const pose = a.slide && !lying ? 'slide' : a.vault ? vaultPose(a.vault) : a.jump && a.jump.t > .05 && a.jump.t < a.jump.dur - .05 ? 'tuck' : cr > .5 && !lying && !rolling ? (a.moving ? 'sneak' + (Math.floor(a.walkT) % 2) : 'sneak') : null;   // 蹲着 = 潜行：弯着腰、端着枪小步往前挪
      const sneak = !!pose && pose.startsWith('sneak'), fs = a.face < 0 ? -1 : 1;
      const lift = a.vault ? vaultLift(a.vault) : a.jump ? Math.sin(Math.min(1, a.jump.t / a.jump.dur) * Math.PI) * 6 : 0;   // 离开地面的高度（影子留在地上）
      const card = a.card ? (a.card === 'card_pump' ? '#3a6ad0' : '#d04444') : null, armsIn = !gunOut && !a.pat && !knifeOut && !(tk && tk.t <= 3.3), flatArms = crawl || !gunOut;
      const crawlFrame = crawl ? Math.floor(a.walkT * .9) % 4 : 0;
      const spr = flat ? P.prone(kind, crawlFrame, mode, flatArms, !!a.maskOn) : P.person(kind, frame, mode, card, armsIn, !!a.maskOn, pose);
      ctx.globalAlpha = .3; pxEllipse(a.x, a.y, Math.max(4, 7 - lift * .3), Math.max(1.6, 2.6 - lift * .1), '#000'); ctx.globalAlpha = 1;
      if (a.dead) {
        const t = a.deadT;
        ctx.save();
        if (a.deathKind === 'blast') { const k = Math.min(1, t / .6), lift = Math.sin(k * Math.PI) * 18; ctx.translate(a.x + Math.cos(a.knock) * k * 14, a.y - lift - 10); ctx.rotate(k * 5 * (Math.cos(a.knock) > 0 ? 1 : -1)); }
        else if (a.deathKind === 'fire') { const k = Math.min(1, t / .75); ctx.translate(a.x, a.y); ctx.scale(1, 1 - k * .7); ctx.translate(0, -10); }
        else if (a.deathKind === 'takedown') { ctx.translate(a.x, a.y - 4); if (a.face < 0) ctx.scale(-1, 1); ctx.rotate(Math.PI / 2); ctx.translate(0, -6); }   // 被处决：已经趴在地上了
        else { const k = Math.min(1, t / .25); ctx.translate(a.x, a.y - 4); ctx.rotate(k * Math.PI / 2 * (Math.cos(a.knock) > 0 ? 1 : -1)); ctx.translate(0, -6); }
        ctx.globalAlpha = a.deathKind === 'takedown' ? Math.max(0, 1 - t / .3) : Math.max(0, 1 - Math.max(0, t - .45) / .25);
        ctx.drawImage(spr, -10, -16, 20, 28);
        ctx.restore(); ctx.globalAlpha = 1;
        return;
      }
      const sg = !a.dead && !lying ? shieldGuard(a) : null;
      const shieldBack = !!sg && (sg.mode === 'back' || ((sg.mode === 'front' || sg.mode === 'tilt') && Math.sin(a.aim) < -.35) || (sg.mode === 'carry' && a.face > 0));   // 朝右跑时左臂在身体后面
      const dy = (sneak ? 2 : pose ? 3.5 : cr * 2) - lift;   // 蹲着（潜行）：枪、盾牌、手跟着上半身一起往下；跳起来：一起往上
      const lx0 = sneak ? fs * 1.2 : 0;   // 潜行弯着腰：背上的东西跟着往前
      a.y += dy; a.x += lx0; if (shieldBack) drawShield(a, sg); if (slung && !flat) drawSlung(a); a.x -= lx0; a.y -= dy;
      ctx.save();
      let bob = 0;
      // 着火倒地打滚 / 起身
      if (flat) {   // 趴着：横着画（地面在精灵的 y = 13），爬的时候身子一拱一拱
        const jig = crawl ? Math.abs(Math.sin(a.walkT * Math.PI * .9)) * -.4 : 0;
        ctx.translate(Math.round((a.x - 15 * fs) * ART) / ART, Math.round((a.y - 13 + jig) * ART) / ART); if (fs < 0) ctx.scale(-1, 1);
      } else if (rolling) {
        const k = 1 - a.roll.t / a.roll.max;
        ctx.translate(Math.round(a.x), Math.round(a.y - 8)); ctx.rotate(k * TAU * (a.face || 1)); ctx.translate(-10, -16);
      } else if (lying) {
        let fall, roll = 1, hop = 0;
        if (a.dive) { const k = Math.min(1, a.dive.t / a.dive.dur); fall = Math.min(1, a.dive.t / .2); hop = Math.sin(k * Math.PI) * 6; }   // 你 / 林栎飞扑：腾空往前扑倒，落地就是趴着
        else if (a.prone) { const P = a.prone; fall = P.phase === 'dive' ? Math.min(1, P.t / .25) : P.phase === 'down' ? 1 : clamp(1 - P.t / .4, 0, 1); if (P.phase === 'dive') hop = Math.sin(Math.min(1, P.t / .32) * Math.PI) * 5; }   // 飞扑：腾空往前扑倒
        else if (a.knocked) { const K = a.knocked; fall = K.phase === 'down' ? Math.min(1, (K.dur - K.t) / .18) : clamp(K.t / .4, 0, 1); }   // 被撞倒：往后仰倒
        else if (!burnLie) fall = slump || pr;   // 自己趴下 / 爬起来；被处决：往前软倒
        else { fall = a.burnPhase === 'down' ? Math.min(1, a.downT / .25) : clamp(a.getupT / .45, 0, 1); if (a.burnPhase === 'down' && a.downT > .3) roll = Math.cos(a.rollPh || 0); }   // 着火：身体在地上一圈圈翻过去
        const sx = a.dive ? -(a.face || 1) * 6 * Math.min(1, a.dive.t / a.dive.dur) : !a.prone && !a.knocked && !burnLie ? -(a.face || 1) * 6 * pr : 0;   // 趴着：身子往后挪一点，头和枪在前面
        ctx.translate(Math.round(a.x + sx), Math.round(a.y - 5 - hop)); if (a.face < 0) ctx.scale(-1, 1); ctx.rotate(Math.PI / 2 * fall * (a.knocked ? -1 : 1));   // 先照朝向镜像再转：朝左趴下也是脸朝地（以前朝左会四脚朝天）
        if (roll !== 1) ctx.scale(Math.abs(roll) < .08 ? (roll < 0 ? -.08 : .08) : roll, 1);
        ctx.translate(-10, -21);
      } else if (a.vault && (a.vault.kind === 'rail' || a.vault.kind === 'slide')) {   // 单手撑着侧身翻（腿先甩过去）/ 侧躺着从台面上滑过去
        const V = a.vault, k = Math.min(1, V.t / V.dur), f = a.face || 1;
        const rot = V.kind === 'rail' ? -f * 1.15 * Math.sin(k * Math.PI) : -f * 1.35 * Math.min(1, k / .22, (1 - k) / .22);
        ctx.translate(Math.round(a.x * ART) / ART, Math.round((V.kind === 'slide' ? a.y - 8 - lift * .5 : a.y - 14 - lift) * ART) / ART); ctx.rotate(rot);   // 从台面上滑过去：身子贴着台面
        if (a.face < 0) ctx.scale(-1, 1);
        ctx.translate(-10, -14);
      } else {
        const helping = a.state === 'helping' && !a.moving;
        bob = a.moving && Math.floor(a.walkT) % 2 ? -1 : helping ? (Math.sin(time * 16) > 0 ? 2 : 0) : 0;
        const wob = (a.kind === 'dummy' && a.wobble ? Math.sin(time * 30) * a.wobble * 3 : 0) + (st.iceLock && st.frozen > 0 && a.iceStruggle ? Math.sin(time * 40) * .5 : 0) + (held && a.hit > 0 ? Math.sin(time * 70) * .6 : 0);   // 稻草靶晃；冻住了使劲挣时一抖一抖；被刺中时一颤
        const lean = a.slide ? -.22 : a.vault && a.vault.kind === 'mantle' && a.vault.t / a.vault.dur > .6 ? .18 : a.jump || a.vault ? .1 : held && a.kind !== 'dummy' ? -.14 : 0;   // 滑铲时上身往后仰；跳下来时往前倾；被从后面捂住嘴往后仰
        ctx.translate(Math.round((a.x - 10 + wob) * ART) / ART, Math.round((a.y - 26 + bob - lift) * ART) / ART);
        if (lean) { const hy = a.slide ? 22 : 26; ctx.translate(10, hy); ctx.rotate(lean * (a.face || 1)); ctx.translate(-10, -hy); }
        if (a.face < 0) { ctx.translate(20, 0); ctx.scale(-1, 1); }
      }
      const SW = flat ? 30 : 20, SH = flat ? 14 : 28;
      ctx.drawImage(spr, 0, 0, SW, SH);
      const rime = st.frozen > 0 && st.iceLock ? 1 : st.rime || 0;
      if (rime > .02) {   // 结霜：偏白的一层冰从脚往上一点点长满全身（趴着就从脚往头长）
        const rs = flat ? P.prone(kind, crawlFrame, 'rime', flatArms, !!a.maskOn) : P.person(kind, frame, 'rime', card, armsIn, !!a.maskOn, pose), k = rs.width / SW;
        if (flat) { const w = Math.max(1, Math.round(rs.width * rime)); ctx.drawImage(rs, 0, 0, w, rs.height, 0, 0, w / k, SH); }
        else { const h = Math.max(1, Math.round(rs.height * rime)); ctx.drawImage(rs, 0, rs.height - h, rs.width, h, 0, SH - h / k, SW, h / k); }
      }
      ctx.restore();
      if (flat && armed && !gunOut) drawBackGun(a);   // 往前爬：M16 平背在背上
      if (a.vault && a.vault.kind !== 'hop') {   // 手撑在东西上面（爬沙袋墙、木箱是两只手）
        const V = a.vault, k = V.t / V.dur, g = P.look(kind).glove, hy = V.top.y - VAULT[V.kind].lift - 1;
        if (V.kind === 'mantle' ? k < .55 : k > .1 && k < .7) { hand(V.top.x, hy, g); if (V.kind === 'mantle') hand(V.top.x + (a.face || 1) * 3, hy + .5, g); }
      }
      if (a.pat && !a.dead) drawPat(a);
      if (pr >= .95 && a.shield && !a.prone && !a.knocked) { const x0 = a.x - 5 + fs * (flat ? -2 : 1), y0 = flat ? a.y - 9.5 : a.y - 14.5; px(x0, y0, 10, 2.2, '#1c201c'); px(x0 + .5, y0 + .5, 9, 1.2, '#3c4a38'); }   // 趴着：盾牌平放在背上
      const ox = flat ? fs * 5.5 : proneArmed ? fs * 5 : a.slide ? -fs * 1.6 : sneak ? fs * 2.2 : 0, oy = flat ? 12.2 : proneArmed ? 10 : sneak ? dy + .2 : dy;   // 横着趴：枪托抵在肩上，枪身贴着地面、从下巴底下往前伸   // 趴着：两只手端着枪撑在头前面；滑铲：上身往后仰，枪跟着往后一点；潜行：弯着腰，枪、手跟着往前往下
      a.x += ox; a.y += oy;
      const iced = st.frozen > 0 && st.iceLock; if (iced) ctx.filter = 'saturate(.2) brightness(1.75)';   // 冻住了：手和枪上也结满白霜
      if (gunOut || (knifeOut && (a.useAnim || a.grenade))) drawGun(a, proneArmed ? 0 : bob); else if (knifeOut) drawKnife(a, bob); else if (slung) drawElbow(a, bob);   // 拿着匕首去喝水、拉手雷：匕首先插回去，画手里的东西
      if (iced) ctx.filter = 'none';
      if (sg && !shieldBack) drawShield(a, sg);
      if (!isP && a !== ally && armed && (st.blind > 0 || st.flinch > 0)) drawCover(a, st.blind > 0 ? 'eyes' : 'ears');
      a.x -= ox; a.y -= oy;
      if (a.knocked && a.knocked.phase === 'down') { const hx = a.x - (a.face || 1) * 15, hy = a.y - 9; for (let i = 0; i < 3; i++) { const an = time * 5 + i * TAU / 3; px(hx + Math.cos(an) * 4 - .5, hy + Math.sin(an) * 1.5, 1.5, 1.5, '#ffe060'); } }   // 被撞得眼冒金星（星星绕着头转）
      if (a.shield?.flashT > 0 && a.shield.up && !a.sprinting) { const sx = sneak ? fs * 2.2 : 0, sy = sneak ? dy + .2 : dy; a.x += sx; a.y += sy; drawStrobe(a); a.x -= sx; a.y -= sy; }   // 跟盾牌挪得一样多
      if (held && held.t <= 3.3) drawHoldArms(a, a.heldBy, held);   // 背后处决：处决的人的两只手画在被处决的人身上
      if (st.frozen > 0 && st.iceLock) {   // 冻在冰面上（全身结满白霜）：使劲挣的时候霜壳上的裂纹越来越多，你头顶有化开的进度条
        const k = clamp(1 - st.frozen / D.THROWS.freezeNade.lock, 0, 1), n = flat ? 0 : Math.floor(k * 6), x0 = a.x - 5;   // 趴着冻住：不画裂纹，进度条画低一点
        for (let i = 0; i < n; i++) { const cx = x0 + 1 + (i * 5.3) % 8, cy = a.y - 22 + (i * 7.7) % 18; px(cx, cy, 2.5, .5, '#ffffff'); px(cx + 1.5, cy, .5, 2, '#ffffff'); }
        if (isP) { const by = flat ? a.y - 20 : a.y - 33; px(a.x - 10, by, 20, 2, '#14202a'); px(a.x - 10, by, Math.round(20 * k), 2, '#bff4ff'); }
      }
      if (!isP && a !== ally && a.kind !== 'dummy') {
        if (a.hp < a.maxHp) { px(a.x - 8, a.y - 33, 16, 2, '#2a2a22'); px(a.x - 8, a.y - 33, Math.round(16 * a.hp / a.maxHp), 2, a.state === 'burning' ? '#ff8a3a' : '#e05a4a'); }
        if (a.markT > 0) { const y = a.y - 40 + Math.sin(time * 6) * 1.5; px(a.x - 3, y, 7, 2, '#ff4a3a'); px(a.x - 2, y + 2, 5, 1, '#ff4a3a'); px(a.x - 1, y + 3, 3, 1, '#ff4a3a'); px(a.x, y + 4, 1, 1, '#ff4a3a'); }
        if (a.alert > 0) { px(a.x - 1, a.y - 46, 2, 5, '#ff3a2a'); px(a.x - 1, a.y - 40, 2, 2, '#ff3a2a'); }
        else if (a.question > 0) { px(a.x - 2, a.y - 46, 4, 1, '#ffd060'); px(a.x + 1, a.y - 45, 1, 2, '#ffd060'); px(a.x, a.y - 43, 1, 1, '#ffd060'); px(a.x, a.y - 41, 1, 1, '#ffd060'); }
        else if (a.state === 'alert') { ctx.globalAlpha = .6 + Math.sin(time * 5) * .3; px(a.x - 1, a.y - 45, 2, 4, '#ffc040'); px(a.x - 1, a.y - 40, 2, 1, '#ffc040'); ctx.globalAlpha = 1; }
        else if (a.state === 'scout') { const c = '#7ad8ff'; px(a.x - 2, a.y - 46, 4, 1, c); px(a.x + 1, a.y - 45, 1, 2, c); px(a.x, a.y - 43, 1, 1, c); px(a.x, a.y - 41, 1, 1, c); }
      }
      if (a === ally) { px(a.x - 2, a.y - 33, 5, 1, '#9be0b8'); if (a.hp < 100) { px(a.x - 8, a.y - 36, 16, 2, '#2a2a22'); px(a.x - 8, a.y - 36, Math.round(16 * a.hp / 100), 2, '#6ad0a0'); } }
      if (isP && a.bandage) {
        const k = a.bandage.t / a.bandage.dur, n = 24, cx = a.x, cy = a.y - 14;
        for (let i = 0; i < n; i++) { const an = -Math.PI / 2 + i / n * TAU; ctx.fillStyle = i / n < k ? '#7affa8' : 'rgba(20,40,28,.7)'; ctx.fillRect(Math.round((cx + Math.cos(an) * 13) * ART) / ART, Math.round((cy + Math.sin(an) * 15) * ART) / ART, 1, 1); }
        const sp = time * 7, bx = a.x + Math.cos(sp) * 4, by = a.y - 15 + Math.sin(sp) * 2;   // 绕着手臂缠的绷带卷
        px(bx - 1, by - 1, 3, 2, '#f4f2ea'); px(bx - 1, by - 1, 3, 1, '#ffffff');
        const pul = Math.sin(time * 8) > 0 ? '#7affa8' : '#3ac878';
        px(a.x - 1, a.y - 37, 3, 7, pul); px(a.x - 3, a.y - 35, 7, 3, pul);
      }
      if (a.repair && !a.dead) {
        const r = a.repair, f = a.face < 0 ? -1 : 1, win = r.part === 'window';
        let k = 1;
        if (win) k = a.shield ? a.shield.window / D.SHIELD.window : 1;
        else { const parts = r.part === 'all' ? ['helmet', 'vest'] : [r.part]; k = parts.reduce((t, q) => t + (a.armor[q][0] || 0), 0) / parts.reduce((t, q) => t + D.ARMOR_MAX[q], 0); }
        const n = 24, cx = a.x, cy = a.y - 14;
        for (let i = 0; i < n; i++) { const an = -Math.PI / 2 + i / n * TAU; ctx.fillStyle = i / n < k ? (win ? '#9ad8f0' : '#ffd070') : 'rgba(20,40,28,.7)'; ctx.fillRect(Math.round((cx + Math.cos(an) * 13) * ART) / ART, Math.round((cy + Math.sin(an) * 15) * ART) / ART, 1, 1); }
        if (!win) {   // 拿着一片白色陶瓷片往头盔 / 护甲上按，一下一下压紧
          const q = r.part === 'all' ? (armorMissing(a, 'vest') > 0 ? 'vest' : 'helmet') : r.part, tap = Math.sin(time * 12) > 0;
          const hx = a.x + f * (tap ? 3.5 : 5), hy = q === 'helmet' ? a.y - 25 : a.y - 15;
          px(hx - 1.5, hy - 1.5, 3, 3, '#eef0ee'); px(hx - 1.5, hy - 1.5, 3, .8, '#ffffff'); px(hx - 1.5, hy + 1, 3, .5, '#c89a3a');
          hand(hx + f * 1.5, hy + .5, P.look(isP ? 'player' : 'ally').glove);
          if (tap && chance(.06)) spark(hx - f, hy, '#f0e8c8', a.area);
        }
      }
      if (isP && a.modJob) {   // 改装：一圈黄色的进度
        const k = a.modJob.t / a.modJob.dur, n = 24, cx = a.x, cy = a.y - 14;
        for (let i = 0; i < n; i++) { const an = -Math.PI / 2 + i / n * TAU; ctx.fillStyle = i / n < k ? '#ffd070' : 'rgba(20,40,28,.7)'; ctx.fillRect(Math.round((cx + Math.cos(an) * 13) * ART) / ART, Math.round((cy + Math.sin(an) * 15) * ART) / ART, 1, 1); }
      }
      if (isP && a.takedown) {   // 处决：一圈红色的进度
        const k = Math.min(1, a.takedown.t / TAKEDOWN), n = 24, cx = a.x, cy = a.y - 14;
        for (let i = 0; i < n; i++) { const an = -Math.PI / 2 + i / n * TAU; ctx.fillStyle = i / n < k ? '#ff7a5a' : 'rgba(40,16,12,.7)'; ctx.fillRect(Math.round((cx + Math.cos(an) * 13) * ART) / ART, Math.round((cy + Math.sin(an) * 15) * ART) / ART, 1, 1); }
      }
      if (isP && a.craft) { px(a.x - 11, a.y - 38, 22, 4, '#14201a'); px(a.x - 10, a.y - 37, Math.round(20 * a.craft.t / a.craft.dur), 2, a.craft.r.secret ? '#ff9a6a' : '#7ae0a8'); }
    }
    // 持枪：远侧手臂 → 枪（随瞄准旋转，朝左时上下翻转，枪托始终在下）→ 近侧手臂 → 两只手
    function fline(x0, y0, x1, y1, c, w) {
      const n = Math.max(1, Math.ceil(Math.hypot(x1 - x0, y1 - y0) * ART * 1.5)), q = Math.max(1, Math.round(w * ART)) / ART;
      ctx.fillStyle = c;
      for (let i = 0; i <= n; i++) { const x = x0 + (x1 - x0) * i / n, y = y0 + (y1 - y0) * i / n; ctx.fillRect(Math.round((x - q / 2) * ART) / ART, Math.round((y - q / 2) * ART) / ART, q, q); }
    }
    function arm(sx, sy, hx, hy, col, band) {
      const mx = (sx + hx) / 2, my = (sy + hy) / 2 + 1.2, dk = P.adjust(col, -.32, -12);
      fline(sx, sy, mx, my, dk, 2.5); fline(mx, my, hx, hy, dk, 2);
      fline(sx, sy, mx, my, col, 1.5); fline(mx, my, hx, hy, col, 1);
      if (band) fline(sx + (mx - sx) * .2, sy + (my - sy) * .2, sx + (mx - sx) * .55, sy + (my - sy) * .55, band, 1.5);
    }
    // 盾牌：深绿色芳纶板、蓝色观察窗、白色反光条；挨过的子弹留下一个个弹坑；观察窗打碎了窗口就空了（能看到后面）；左上角是频闪灯
    // 只拿盾牌：M16 用枪带挎在背上，枪口朝上
    function drawSlung(a) {
      const o = P.look(lookKey(a)), f = a.face < 0 ? -1 : 1, bob = a.moving && Math.floor(a.walkT) % 2 ? -1 : 0;
      const g = P.gun(gunModel(a, o), o.furn, a.inv ? D.AMMO[a.inv.magType].color : '#c8703c', true);
      ctx.save(); ctx.translate(a.x - f * 3, a.y - 11 + bob); ctx.rotate(-Math.PI / 2 - f * .5); if (f < 0) ctx.scale(1, -1);
      ctx.drawImage(g, -g.ww * .45, -(g.wh + (g.top || 0)) / 2, g.ww, g.wh); ctx.restore();   // g.top：枪图上面留给瞄准镜的空白
    }
    // 往前爬：M16 平背在背上（枪口朝前）
    function drawBackGun(a) {
      const o = P.look(lookKey(a)), f = a.face < 0 ? -1 : 1, g = P.gun(gunModel(a, o), o.furn, a.inv ? D.AMMO[a.inv.magType].color : '#c8703c', true);
      ctx.save(); ctx.translate(a.x - f * 4, a.y - (a.shield ? 7.6 : 6.2)); ctx.scale(f, 1); ctx.rotate(-.05); ctx.drawImage(g, -g.grip.x, -g.grip.y, g.ww, g.wh); ctx.restore();   // 压在背包上（背着盾牌时压在盾牌上）
    }
    // 战术匕首：右手正握，黑色刀身朝着准星；左键时往前一刺；左手护在胸前
    function drawKnife(a, bob) {
      const o = P.look(lookKey(a)), f = a.face < 0 ? -1 : 1, shy = a.y - 15.5 + bob, J = o.jacket, Jd = P.adjust(J, -.12, -8);
      const k = a.stabT > 0 ? Math.sin(Math.min(1, 1 - a.stabT / .22) * Math.PI) : 0, c = Math.cos(a.aim), s = Math.sin(a.aim);
      const lx = a.x + f * 3.5, ly = shy + 4.5;
      arm(a.x - f * 3.25, shy, lx, ly, Jd); hand(lx, ly, o.glove);
      const hx = a.x + f * 1.5 + c * (3.5 + k * 5.5), hy = shy + 3.5 + s * (2.5 + k * 3);
      arm(a.x + f * 2.25, shy, hx, hy, J, o.band);
      fline(hx - c * 1.6, hy - s * 1.6, hx + c * .4, hy + s * .4, '#2c2c2a', 1.2);              // 刀柄（缠着防滑绳）
      fline(hx + c * .9, hy + s * .9, hx + c * 5.4, hy + s * 5.4, '#121314', 1);                // 刀身：黑色涂层，不反光
      fline(hx + c * 1.2, hy + s * 1.2 - .25, hx + c * 4.8, hy + s * 4.8 - .25, '#4a4e54', .5);  // 刃口一条细细的磨痕
      hand(hx, hy, o.glove);
    }
    // 背后处决：处决的人左手从后面捂住嘴，右手拿匕首往他腰上连刺三下（画在被处决的人身上）
    function drawHoldArms(v, A, T) {
      const o = P.look(lookKey(A)), f = T.f, J = o.jacket, Jd = P.adjust(J, -.12, -8), shy = A.y - 15.5;
      const grab = Math.min(1, T.t / .35), sink = clamp((T.t - 3.2) / .6, 0, 1) * 8;
      const L = v.kind === 'dummy' ? 0 : -.14 * f, cL = Math.cos(L), sL = Math.sin(L), rot = (x, y) => [v.x + x * cL - y * sL, v.y + x * sL + y * cL];   // 他被往后拽着仰（绕脚转），手也跟着
      const [mx, my0] = rot(f * 4, -19.5), my = my0 + sink;   // 捂嘴的手
      arm(A.x + f * .5, shy, A.x + f * .5 + (mx - A.x - f * .5) * grab, shy + (my - shy) * grab, Jd); hand(A.x + f * .5 + (mx - A.x - f * .5) * grab, shy + (my - shy) * grab, o.glove);
      const pk = Math.max(0, ...[1, 1.8, 2.6].map(q => 1 - Math.abs(T.t - q) / .22));   // 三下：拉回来 → 刺进去
      const [tx, ty0] = rot(f * 1.5, -13), ty = ty0 + sink, rx = A.x + f * 3.5, ry = A.y - 11.5, hx = rx + (tx - rx) * pk, hy = ry + (ty - ry) * pk;
      arm(A.x + f * 2.25, shy, hx, hy, J, o.band);
      fline(hx - f * 1.6, hy + .4, hx + f * .4, hy, '#2c2c2a', 1.2);
      fline(hx + f * .9, hy - .1, hx + f * (5.4 - pk * 3), hy - .6, '#121314', 1);   // 刺进去的那截看不见
      hand(hx, hy, o.glove);
    }
    // 被闪到：抬起胳膊挡眼睛（其实挡不住）；被震到：捂耳朵
    function drawCover(a, what) {
      const o = P.look(lookKey(a)), f = a.face < 0 ? -1 : 1, bob = a.moving && Math.floor(a.walkT) % 2 ? -1 : 0, J = o.jacket, dk = P.adjust(J, -.32, -12);
      const sx = a.x + f * 2.25, shy = a.y - 15.5 + bob, jit = Math.sin(time * 28) * .35;
      const eyes = what === 'eyes', hx = a.x + f * (eyes ? 3 : 0), hy = a.y - (eyes ? 21.5 : 20.5) + bob + jit, ex = a.x + f * (eyes ? 6 : 4), ey = a.y - 17.5 + bob;
      fline(sx, shy, ex, ey, dk, 2.5); fline(ex, ey, hx, hy, dk, 2.2); fline(sx, shy, ex, ey, J, 1.5); fline(ex, ey, hx, hy, J, 1.2);
      hand(hx, hy, o.glove);
    }
    // 拍火：两只手轮流往身上拍，火苗一点点变小
    function drawPat(a) {
      const o = P.look(lookKey(a)), f = a.face < 0 ? -1 : 1, J = o.jacket, dk = P.adjust(J, -.32, -12), ph = Math.floor(a.pat.t * 7) % 2, shy = a.y - 15.5;
      const sets = [[a.x - f * 3.25, ph ? [a.x + f * 5, a.y - 18] : [a.x + f * 1.5, a.y - 9]], [a.x + f * 2.25, ph ? [a.x + f * 3.5, a.y - 11] : [a.x + f * 6, a.y - 19]]];
      for (const [sx, [hx, hy]] of sets) { const ex = (sx + hx) / 2 + f * 2, ey = (shy + hy) / 2 + 1; fline(sx, shy, ex, ey, dk, 2.5); fline(ex, ey, hx, hy, dk, 2.2); fline(sx, shy, ex, ey, J, 1.5); fline(ex, ey, hx, hy, J, 1.2); hand(hx, hy, o.glove); }
      if (Math.floor(a.pat.t * 7) !== Math.floor((a.pat.t - .02) * 7)) particle(a.x + f * 4, a.y - rand(10, 18), { vx: rand(-10, 10), vy: rand(-20, -8), life: .5, size: 2.5, color: '#a8a49c', area: a.area, soft: true, grow: 3 });
    }
    // 肘击：右臂抬起来，胳膊肘往前顶
    function drawElbow(a, bob) {
      if (!(a.bashT > 0)) return;
      const o = P.look(lookKey(a)), f = a.face < 0 ? -1 : 1, k = Math.sin(Math.min(1, 1 - a.bashT / .3) * Math.PI), shy = a.y - 15.5 + bob, sx = a.x + f * 2.25;
      const ex = a.x + f * (4 + k * 6), ey = shy + 1.5, hx = a.x + f * (1 + k * 2), hy = shy - 1, J = o.jacket, dk = P.adjust(J, -.32, -12);
      fline(sx, shy, ex, ey, dk, 2.5); fline(ex, ey, hx, hy, dk, 2.2); fline(sx, shy, ex, ey, J, 1.5); fline(ex, ey, hx, hy, J, 1.2);
      hand(hx, hy, o.glove);
    }
    function drawShield(a, g) {
      const s = a.shield, f = a.face < 0 ? -1 : 1, glove = P.look(lookKey(a)).glove;
      const bob = a.moving && Math.floor(a.walkT) % 2 ? -1 : 0;
      if (g.mode === 'back') { const bx = a.x - f * 6; px(bx - 1.5, a.y - 24 + bob, 3, 16, '#1c201c'); px(bx - 1, a.y - 23 + bob, 2, 14, '#3c4a38'); return; }   // 背在背上
      if (g.mode === 'carry') {   // 跑动：盾牌挎在左臂上，跟着步子一甩一甩
        const sw = Math.sin(a.walkT * Math.PI), w = 9, h = 22, x0 = a.x - w / 2 + f * (a.face > 0 ? 3 : 1) + sw * f * .8, top = a.y - 26 + bob + Math.abs(sw) * .8;   // 左臂向前护着身子，盾牌从胸前露出来
        ctx.save(); ctx.translate(x0 + w / 2, top + h / 2); ctx.rotate(f * (.1 + sw * .06)); ctx.translate(-(x0 + w / 2), -(top + h / 2));
        if (f > 0) {   // 朝右跑：左臂在远侧，看到的是盾牌背面（把手和臂带），中间被身体挡住
          px(x0, top, w, h, '#1c201c'); px(x0 + 1, top + 1, w - 2, h - 2, '#2a3226'); px(x0 + 1, top + 1, w - 2, 1, '#3a4436');
          px(x0 + 2, top + 7, w - 4, 1.5, '#6a5a3a'); px(x0 + 2, top + 13, w - 4, 1.5, '#6a5a3a');
          if (s.window <= 0) px(x0 + 2, top + 4, w - 4, 4, '#0c1010');
        } else { shieldFace(s, x0, top, w, h, f, false); hand(x0 + w / 2 + 1, top + 11, glove); }
        ctx.restore();
        return;
      }
      if (g.mode === 'plant') {   // 修观察窗：盾牌立在身前的地上，手里拿着新窗片往窗框里压
        const w = 9, h = 22, x0 = a.x + f * 8 - w / 2, top = a.y - 22;
        shieldFace(s, x0, top, w, h, f, true);
        const k = s.window / D.SHIELD.window, py = top + 4 - (1 - k) * 6, tap = Math.sin(time * 12) > 0;
        ctx.globalAlpha = .8; px(x0 + 2, py, w - 4, 4, '#8ad0e8'); px(x0 + 2, py, w - 4, 1, '#eafaff'); ctx.globalAlpha = 1;   // 新窗片一点点压进去
        hand(x0 + w / 2 - f * 2, py + 2 + (tap ? .5 : 0), glove);
        px(x0 + (f > 0 ? -1.5 : w + .5), top + 6 + (tap ? 0 : 1), 1, 3, '#d04444'); px(x0 + (f > 0 ? -1.5 : w + .5), top + 9 + (tap ? 0 : 1), 1, 1.5, '#c8ccd0');   // 螺丝刀
        if (tap && chance(.08)) spark(x0 + w / 2, top + 6, '#eafaff', a.area);
        return;
      }
      const tilt = g.mode === 'tilt', push = a.bashT > 0 ? Math.sin(Math.min(1, 1 - a.bashT / .3) * Math.PI) * 4 : 0;   // 肘击时盾牌跟着往前顶
      const cx = a.x + Math.cos(a.aim) * (tilt ? 6.5 : 8 + push), top = a.y - 26 + Math.max(0, Math.sin(a.aim)) * 4 + bob * .5 + (tilt ? 3 : 0), w = 9, h = 23, x0 = cx - w / 2;
      if (tilt) { ctx.save(); ctx.translate(cx, top + h / 2); ctx.rotate(-f * .35); ctx.translate(-cx, -(top + h / 2)); }   // 盾 + 枪开镜：盾牌往左斜，让出右手架枪的位置
      shieldFace(s, x0, top, w, h, f, false);
      hand(cx - f * 3, top + 12, glove);
      if (tilt) ctx.restore();
    }
    function shieldFace(s, x0, top, w, h, f, fixing) {
      const wx = x0 + 2, wy = top + 4, ww = w - 4, wh = 4, open = s.window <= 0 || fixing;
      if (open) {   // 窗口是空的：只画窗口四周，中间什么都没有
        const ring = (c, i) => { const L = x0 + i, T = top + i, R = x0 + w - i, B = top + h - i; px(L, T, R - L, wy - T, c); px(L, wy + wh, R - L, B - wy - wh, c); px(L, wy, wx - L, wh, c); px(wx + ww, wy, R - wx - ww, wh, c); };
        ring('#1c201c', 0); ring('#3c4a38', 1);
        px(wx - 1, wy - 1, ww + 2, 1, '#262c22'); px(wx - 1, wy + wh, ww + 2, 1, '#262c22');
      } else { px(x0, top, w, h, '#1c201c'); px(x0 + 1, top + 1, w - 2, h - 2, '#3c4a38'); }
      px(x0 + 1, top + 1, w - 2, 1, '#5c6a54');
      px(x0 + 1, top + 14, w - 2, 1, '#e8e2c8');
      if (!open) {
        const k = s.window / D.SHIELD.window;
        px(wx, wy, ww, wh, k < .35 ? '#7ab4c8' : '#5aa8c8'); px(wx, wy, 2, 1, '#d8f4ff');
        if (k < .7) { px(wx + 2, wy + 1, 1, 2, '#eaf8ff'); px(wx + 3, wy + 2, 1, 1, '#eaf8ff'); }   // 裂纹
        if (k < .4) { px(wx + 1, wy + 2.5, 1, 1, '#eaf8ff'); px(wx + 3.5, wy + .5, 1, 1, '#eaf8ff'); px(wx + 4, wy + 3, 1, 1, '#c8e4ee'); }
      }
      for (const o of s.holes || []) {   // 弹坑：一个黑点，旁边一圈被撞起来的芳纶
        const hx = x0 + 1 + o.u * (w - 3), hy = top + 1 + o.v * (h - 3);
        px(hx, hy, 1, 1, '#121610'); px(hx + .5, hy - .5, .5, .5, '#7a8a68');
      }
      if (s.strobe) { const lx = f > 0 ? x0 + w - 3 : x0; px(lx, top - 2, 3, 2.5, '#2a2a2a'); px(lx + .5, top - 1.5, 2, 1.5, s.flashT > 0 && Math.sin(time * 70) > 0 ? '#ffffff' : '#c8c8a0'); }
    }
    function drawStrobe(a) {
      if (Math.sin(time * 70) < 0) return;   // 频闪：一亮一灭
      const f = a.face < 0 ? -1 : 1, lx = a.x + Math.cos(a.aim) * 8 + f * 3, ly = a.y - 27, R = 190, hw = .5;
      ctx.save(); ctx.globalCompositeOperation = 'lighter';
      const g = ctx.createRadialGradient(lx, ly, 2, lx, ly, R); g.addColorStop(0, 'rgba(255,250,220,.5)'); g.addColorStop(1, 'rgba(255,250,220,0)');
      ctx.fillStyle = g; ctx.beginPath(); ctx.moveTo(lx, ly); ctx.arc(lx, ly, R, a.aim - hw, a.aim + hw); ctx.closePath(); ctx.fill();
      ctx.fillStyle = '#ffffff'; ctx.fillRect(lx - 1.5, ly - 1.5, 3, 3);
      ctx.restore();
    }
    function hand(x, y, col) {
      const q = v => Math.round(v * ART) / ART;
      ctx.fillStyle = P.adjust(col, -.35, -12); ctx.fillRect(q(x - 1.25), q(y - 1.25), 2.5, 2.5);
      ctx.fillStyle = col; ctx.fillRect(q(x - .75), q(y - .75), 1.5, 1.5);
      ctx.fillStyle = P.adjust(col, .25, 10); ctx.fillRect(q(x - .75), q(y - .75), .5, .5);
    }
    // 换弹动画：拔下旧弹匣（往下掉）→ 从胸前弹匣包拿新弹匣插上 → 拉一下拉机柄，之后才能开枪
    const RELOAD = 1.5;
    function drawGun(a, bob = 0) {
      if (a.area === 'water') return;
      const o = P.look(a === player ? 'player' : a === ally ? 'ally' : a.kind);
      const f = a.face < 0 ? -1 : 1, shy = a.y - 15.5 + bob, nsx = a.x + f * 2.25, fsx = a.x - f * 3.25;
      const J = o.jacket, Jd = P.adjust(J, -.12, -8);
      if (a.useAnim) { drawUse(a, o, f, shy, nsx, fsx, J, Jd, bob); return; }
      if (a.grenade) { drawHold(a, o, f, shy, nsx, fsx, J, Jd, bob); return; }
      const R = a.reloadT > 0 ? 1 - a.reloadT / RELOAD : -1;
      const thr = R < 0 && time - (a.throwAt ?? -9) < .45 ? (time - a.throwAt) / .45 : -1;   // 刚扔出投掷物：右手往前甩出去，枪口朝下
      const ang = R >= 0 || thr >= 0 || a.modJob ? (f > 0 ? .45 : Math.PI - .45) : a.aim, c = Math.cos(ang), s = Math.sin(ang), flip = c < 0 ? -1 : 1;   // 换弹、刚扔完东西、改装：枪口朝下
      const oldBand = a.inv ? D.AMMO[a.inv.magType].color : '#c8703c', newBand = a.inv ? D.AMMO[a.inv.ammoType].color : oldBand;
      const magIn = R < 0 || R >= .6, band = R >= .25 ? newBand : oldBand;
      const g = P.gun(gunModel(a, o), o.furn, band, magIn);
      const recoil = a.recoilT > 0 ? a.recoilT * 6 : 0;
      const gx = a.x + f * .8 + c * (2.6 - recoil), gy = a.y - 12.6 + bob + s * (2.6 - recoil);
      const T = (lx, ly) => [gx + lx * c - ly * flip * s, gy + lx * s + ly * flip * c];
      let [fx, fy] = T(g.fore.x - g.grip.x, g.fore.y - g.grip.y), hx = gx, hy = gy;
      let magDraw = null;
      if (R >= 0 && R < .6) {
        let dx, dy, alpha = 1;
        if (R < .25) { const k = R / .25; dx = -k * .5; dy = k * 9; alpha = 1 - Math.max(0, (k - .7) / .3); }   // 旧弹匣拔下来掉在地上
        else { const k = (R - .25) / .35; dx = -(1 - k) * 5; dy = (1 - k) * 8; }                                // 新弹匣从弹匣包里拿出来、插进弹匣井
        magDraw = { mg: P.magSprite(o.gun, R < .25 ? oldBand : newBand), dx, dy, alpha };
        if (R >= .25) [fx, fy] = T(g.magC.x - g.grip.x + dx, g.magC.y - g.grip.y + dy + .6);
      }
      if (R >= .75) { const k = (R - .75) / .25, back = Math.sin(k * Math.PI) * 3; [hx, hy] = T(g.chg.x - g.grip.x - back, g.chg.y - g.grip.y); }   // 拉栓
      if (thr >= 0) { const ta = a.throwAng ?? a.aim, sw = Math.sin(Math.min(1, thr * 1.8) * Math.PI / 2) * (1 - thr * .5); hx = nsx + Math.cos(ta) * (2 + 6 * sw); hy = shy - 4 * sw + Math.sin(ta) * 3 * sw + thr * 4; }
      arm(fsx, shy, fx, fy, Jd);
      ctx.save(); ctx.translate(gx, gy); ctx.rotate(ang); ctx.scale(1, flip); ctx.drawImage(g, -g.grip.x, -g.grip.y, g.ww, g.wh);
      if (magDraw) { ctx.globalAlpha = magDraw.alpha; ctx.drawImage(magDraw.mg, -g.grip.x + magDraw.dx, -g.grip.y + magDraw.dy, magDraw.mg.ww, magDraw.mg.wh); ctx.globalAlpha = 1; }
      ctx.restore();
      arm(nsx, shy, hx, hy, J, o.band);
      hand(hx, hy, o.glove); hand(fx, fy, o.glove);
      if (a === player && g.laser && a.laserPt && R < 0 && thr < 0 && !a.modJob) a.laserFrom = T(g.laser.x - g.grip.x, g.laser.y - g.grip.y);   // 镭射的出光口（光束在所有人画完以后再画）
    }
    // 拿在手里的物品图标：24×24 像素画成 12×12 世界单位，一个图标像素正好一个画面像素
    function drawItemIcon(id, x, y, rot, f, sc = 1) { const icv = P.icon(id, 1); ctx.save(); ctx.translate(x, y); ctx.rotate(rot); ctx.scale(f * sc, sc); ctx.drawImage(icv, -6, -6, 12, 12); ctx.restore(); }
    function syringe(x, y, dir, press) {   // dir：针头朝向（-1 左 / 1 右）
      fline(x, y, x - dir * 1.8, y, '#c8ccd0', .5);                          // 针头
      fline(x, y, x + dir * 3.6, y, '#dfe6ea', 1.5);                          // 针筒
      fline(x + dir * .3, y, x + dir * (.3 + 3 * (1 - press)), y, '#5ad890', .5);   // 药液
      fline(x + dir * (3.6 - press * 2.6), y, x + dir * (4.6 - press * 2.6), y, '#5a5e64', 1);   // 推杆
    }
    function epipen(x, y, ang, cap) {   // 肾上腺素笔：尖端朝 ang 方向，橙色是针头端，蓝色是安全帽
      const dx = Math.cos(ang), dy = Math.sin(ang);
      fline(x, y, x - dx * 5.5, y - dy * 5.5, '#f0c030', 1.5);
      fline(x, y, x - dx * .8, y - dy * .8, '#e07a20', 1.5);
      if (cap) fline(x - dx * 5.5, y - dy * 5.5, x - dx * 7, y - dy * 7, '#3a6ad0', 1.5);
    }
    function goggles(x, y) { fline(x - 2.5, y, x + 2.5, y, '#1a1a1a', 1); px(x + .5, y - .9, 2.4, 1.8, '#1a1a1a'); px(x + .9, y - .5, 1.6, 1, '#6ac8e8'); }
    function fins(x, y, sc) { fline(x - 3, y, x - 3 - 3 * sc, y + 1, '#1e3a5a', 2 * sc + .5); fline(x + 2, y, x + 2 + 3 * sc, y + 1, '#1e3a5a', 2 * sc + .5); }
    function drawUse(a, o, f, shy, nsx, fsx, J, Jd, bob) {
      const u = a.useAnim, k = u.t / u.dur, id = u.id, gl = o.glove;
      let hx, hy, fx, fy, draw;
      if (id === 'gasmask') {   // 把面具扣到脸上，再把绑带拉到脑后
        const q = u.on ? Math.min(1, k / .55) : 1 - Math.min(1, k / .55), x = lerp(a.x + f * 5, a.x + f * 3, q), y = lerp(a.y - 12 + bob, a.y - 21 + bob, q);
        hx = x + f * 1; hy = y - 1; fx = u.on && k > .55 ? a.x - f * 3 : x - f * 1.5; fy = u.on && k > .55 ? a.y - 23 + bob : y - 1;
        draw = () => drawItemIcon('gasmask', x, y, 0, f, .7);
      } else if (id === 'diveTank' || id === 'diveBreath') {   // 潜水镜 → 氧气瓶 → 脚蹼
        const ph = id === 'diveBreath' ? 0 : k < .33 ? 0 : k < .66 ? 1 : 2, q = id === 'diveBreath' ? k : ph === 0 ? k / .33 : ph === 1 ? (k - .33) / .33 : (k - .66) / .34;
        if (ph === 0) { const y = lerp(a.y - 12 + bob, a.y - 21.5 + bob, Math.min(1, q * 1.5)); hx = a.x + f * 3.5; hy = y; fx = a.x - f * 1; fy = y; draw = () => goggles(a.x + f * 1.5, y); }
        else if (ph === 1) { const x = lerp(a.x + f * 7, a.x - f * 4, q); hx = x; hy = a.y - 18 + bob; fx = a.x + f * 1; fy = a.y - 19 + bob; draw = () => { goggles(a.x + f * 1.5, a.y - 21.5 + bob); px(x - 1.5, a.y - 20 + bob, 3, 9, '#f0c020'); px(x - 1.5, a.y - 20 + bob, 3, 1, '#2a2a2e'); }; }
        else { hx = a.x + f * 3; hy = a.y - 3; fx = a.x - f * 2; fy = a.y - 3; draw = () => { goggles(a.x + f * 1.5, a.y - 21.5 + bob); px(a.x - f * 4 - 1.5, a.y - 20 + bob, 3, 9, '#f0c020'); fins(a.x, a.y, Math.min(1, q * 1.4)); }; }
      }
      if (id === 'electrolyte' || id === 'energy') {
        const open = id === 'energy' ? .22 : .3;
        if (k < open) {
          hx = a.x + f * 5; hy = a.y - 12 + bob; fx = hx - f * .3; fy = hy - 5.5;   // 另一只手拧盖 / 抠拉环
          draw = () => { drawItemIcon(id, hx, hy, 0, f); if (id === 'electrolyte') px(hx - 1 + Math.sin(u.t * 30) * .6, hy - 6.6, 2, 1.4, '#f08a2a'); else px(hx - .5 + (k / open) * 1.5, hy - 5.8, 1.5, .5, '#d8dce0'); };
        } else {
          const q = Math.min(1, (k - open) / .18);
          hx = a.x + f * (5 - q * 1.6); hy = a.y - 12 - q * 6.5 + bob; fx = hx - f * 1; fy = hy + 3;   // 举到嘴边仰头喝
          draw = () => drawItemIcon(id, hx, hy, -f * q * 2.1, f);
        }
      } else if (id === 'medkit') {
        hx = a.x + f * 4.5; hy = a.y - 10 + bob;
        if (k < .3) { fx = hx; fy = hy - 4; draw = () => { drawItemIcon('medkit', hx, hy, 0, f, .85); fline(hx - 3.5, hy - 3.6, hx + 3.5, hy - 3.6 - (k / .3) * 3, '#e8ecef', 1); }; }   // 打开盒盖
        else {
          const q = Math.min(1, (k - .3) / .25), press = clamp((k - .58) / .37, 0, 1);
          const tx = a.x - f * .5, ty = a.y - 16 + bob;   // 针头扎在上臂
          fx = lerp(hx, tx + f * 3.5, q); fy = lerp(hy - 3, ty, q);
          draw = () => { drawItemIcon('medkit', hx, hy, 0, f, .85); syringe(fx - f * 1.5, fy, -f, press); };
          hx = hx - f * 1; hy = hy + 1;
        }
      } else if (id === 'adrenaline') {
        const tx = a.x + f * 2.2, ty = a.y - 6.5 + bob;   // 大腿外侧
        if (k < .095) { hx = a.x + f * 5; hy = a.y - 12 + bob; fx = hx - f * 3.5; fy = hy - 1; draw = () => epipen(hx + f * 1.5, hy + 3, -Math.PI / 2, k < .08); }     // 拔安全帽
        else if (k < .19) { const q = (k - .095) / .095; hx = lerp(a.x + f * 5, tx + f * 1, q); hy = lerp(a.y - 12 + bob, ty - 4, q); fx = fsx; fy = shy + 8; draw = () => epipen(hx, hy + 3 * (1 - q) + q * 3.5, Math.PI / 2 * q - Math.PI / 2 * (1 - q), false); }
        else if (k < .905) { const sh = Math.sin(u.t * 40) * .25; hx = tx + f * 1 + sh; hy = ty - 4; fx = fsx; fy = shy + 8; draw = () => { epipen(tx + sh, ty, Math.PI / 2, false); const q = (k - .19) / .715; px(a.x - 8, a.y - 33, 16, 2, '#14201a'); px(a.x - 8, a.y - 33, Math.round(16 * q), 2, '#ffcf5a'); }; }   // 按住 3 秒
        else { const q = (k - .905) / .095; hx = tx + f * 1; hy = ty - 4 - q * 4; fx = fsx; fy = shy + 8; draw = () => epipen(tx, ty - q * 4, Math.PI / 2, false); }
      }
      arm(fsx, shy, fx, fy, Jd); arm(nsx, shy, hx, hy + 2.5, J, o.band);
      draw && draw();
      hand(hx, hy + 2.5, gl); hand(fx, fy, gl);
    }
    // 拿着投掷物：一只手举着，另一只手捏着拉环（燃烧瓶的布条在烧）
    function drawHold(a, o, f, shy, nsx, fsx, J, Jd, bob) {
      const g = a.grenade, ang = a === player ? Math.atan2(mouse.wy + 12 - a.y, mouse.wx - a.x) : a.aim;
      const hx = a.x + f * 4, hy = a.y - 19 + bob, fx = a.x + Math.cos(ang) * 6, fy = a.y - 14 + Math.sin(ang) * 3 + bob;
      arm(fsx, shy, fx, fy, Jd); arm(nsx, shy, hx, hy + 3, J, o.band);
      drawItemIcon(g.t, hx, hy, 0, f, .8);
      if (PIN(g.t) && !g.lever) { ctx.globalAlpha = 1; pxRing(fx, fy - 1.5, 1.3, 1.3, '#e8c840'); }
      if (g.t === 'molotov' && chance(.6)) flame(hx + rand(-1, 1), hy - 5, a.area, .6);
      if (g.lever && FUSE(g.t)) { const FT = FUSE(g.t), left = Math.max(0, FT - g.leverT); if (Math.sin(time * (8 + (FT - left) * 10)) > 0) px(hx - .5, hy - 5, 1.5, 1.5, '#ff3020'); px(a.x - 8, a.y - 33, 16, 2, '#2a1a18'); px(a.x - 8, a.y - 33, Math.round(16 * left / FT), 2, '#ff5030'); }
      hand(hx, hy + 3, o.glove); hand(fx, fy, o.glove);
    }
    function drawHeli(x, y, remaining) {
      const k = clamp(remaining / 6, 0, 1), hx = x + k * 140, hy = y - 10 - k * 120;
      ctx.globalAlpha = .3; pxEllipse(x + k * 60, y + 2, 30, 9, '#000'); ctx.globalAlpha = 1;
      px(hx - 34, hy - 3, 26, 4, '#3e544e'); px(hx - 38, hy - 9, 6, 10, '#5e726a');
      pxEllipse(hx, hy, 17, 10, '#34483f');
      pxEllipse(hx + 1, hy - 2, 15, 8, '#8e9c86');
      px(hx + 5, hy - 6, 9, 6, '#4a7c80'); px(hx - 10, hy + 8, 24, 2, '#2e3a34');
      const r = Math.cos(time * 40) * 34; pixLine(hx - r, hy - 12, hx + r, hy - 12, '#2a3430', 1); pixLine(hx - r * .3, hy - 12 - 3, hx + r * .3, hy - 12 + 3, '#2a3430', 1);
    }
    function drawUnderwaterOverlay(W, H) {
      ctx.globalCompositeOperation = 'source-over';
      ctx.fillStyle = 'rgba(16,72,92,.26)'; ctx.fillRect(0, 0, W, H);
      ctx.globalCompositeOperation = 'lighter';
      for (let i = 0; i < 6; i++) {
        const x = ((i * 280 + time * 18) % (W + 400)) - 200;
        const g = ctx.createLinearGradient(x, 0, x + 160, H);
        g.addColorStop(0, 'rgba(120,210,220,.10)'); g.addColorStop(1, 'rgba(120,210,220,0)');
        ctx.fillStyle = g; ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x + 60, 0); ctx.lineTo(x + 220, H); ctx.lineTo(x + 140, H); ctx.fill();
      }
      ctx.globalCompositeOperation = 'source-over';
      const v = ctx.createRadialGradient(W / 2, H / 2, Math.min(W, H) * .25, W / 2, H / 2, Math.max(W, H) * .72);
      v.addColorStop(0, 'rgba(4,20,30,0)'); v.addColorStop(1, 'rgba(4,20,30,.65)');
      ctx.fillStyle = v; ctx.fillRect(0, 0, W, H);
      const low = player.air / player.airMax;
      if (low < .3) { ctx.fillStyle = 'rgba(10,0,20,' + ((.3 - low) * 1.4 * (.7 + Math.sin(time * 6) * .3)).toFixed(3) + ')'; ctx.fillRect(0, 0, W, H); }
    }
    const toScreen = (x, y) => ({ x: (x - cam.x) * cam.zoom, y: (y - cam.y) * cam.zoom });
    function bubbleAt(x, y, text, color = '#fff6d8', bg = 'rgba(20,32,24,.88)') {
      const s = toScreen(x, y), dpr = cam.ui || 1, fs = Math.round(12 * dpr);
      ctx.font = '600 ' + fs + 'px "Microsoft YaHei","PingFang SC",sans-serif';
      const w = ctx.measureText(text).width + 12 * dpr, h = fs + 10 * dpr;
      const bx = clamp(s.x - w / 2, 4, canvas.width - w - 4), by = s.y - h;
      ctx.fillStyle = bg; ctx.fillRect(bx, by, w, h);
      ctx.fillStyle = color; ctx.textBaseline = 'middle'; ctx.fillText(text, bx + 6 * dpr, by + h / 2 + 1);
    }
    function drawWorldLabels() {
      const crowd = ally && ally.bubble && player.bubble && ally.area === player.area && Math.abs(ally.x - player.x) < 70 && Math.abs(ally.y - player.y) < 30;   // 两人挨着说话时，玩家的气泡往上挪
      for (const a of [player, ally, ...enemies]) if (a && a.bubble && a.area === player.area && IN(a.x, a.y)) bubbleAt(a.x, a.y - ((a.down || a.downed) ? 30 : 44) - (a === player && crowd ? 13 : 0), a.bubble.text, a === player ? '#fff6c8' : a === ally ? '#c8ffd8' : '#ffd8c8');
      if (nearDownedAlly() && !player.rescue && !player.downed) bubbleAt(ally.x, ally.y + 16, (player.dragging ? '拖着走中 · ' : '') + 'F 救援 · H ' + (player.dragging ? '放下' : '拖走') + ' · 还能撑 ' + Math.ceil(ally.bleed) + ' 秒', '#ffe8a0', 'rgba(60,20,16,.9)');
      if (player.downed) { const dn = player.downed; bubbleAt(player.x, player.y + 18, '倒地 · 失血 ' + Math.ceil(dn.bleed) + ' 秒 · 按住 F 自救 ' + Math.floor(dn.self / SELF_TIME * 100) + '%', '#ffe0d0', 'rgba(90,16,12,.92)'); }
      if (lockpick || menu) return;
      if (!player.takedown && !player.downed && !(player.status.burn > 0) && !player.dragging && !nearDownedAlly()) { const td = takedownTarget(player); if (td) bubbleAt(td.x, td.y - 44, '[F] 处决', '#ffe0d0', 'rgba(80,18,14,.92)'); }   // 摸到没发现你的敌人背后
      const n = interactables();
      if (n) bubbleAt(n.o.x + (n.o.w ? n.o.w / 2 : 0), (n.o.y || 0) - 26, '[E] ' + n.label, '#fff0c0', 'rgba(16,26,20,.9)');
    }
    function drawOffscreen(W, H) {
      const pts = [];
      for (const e of enemies) if (!e.dead && e.markT > 0 && e.area === player.area) pts.push({ x: e.x, y: e.y - 12, c: '#ff5040' });
      const tt = tutorialTarget();
      if (tt && (tt.area || 'land') === player.area) pts.push({ x: tt.x, y: tt.y, c: '#ffe070' });
      if (evac && player.area === 'land') { const z = exits.find(x => x.kind === evac.kind); pts.push({ x: z.x, y: z.y, c: '#9cff7a' }); }
      if (player.area === 'water') { const a = world.water.points.ascend; pts.push({ x: a.x, y: a.y, c: '#9ce8ff' }); }
      for (const p of pts) {
        const s = toScreen(p.x, p.y);
        if (s.x > 20 && s.y > 20 && s.x < W - 20 && s.y < H - 20) continue;
        const ang = Math.atan2(s.y - H / 2, s.x - W / 2), m = 26 * (cam.ui || 1);
        const x = clamp(W / 2 + Math.cos(ang) * W, m, W - m), y = clamp(H / 2 + Math.sin(ang) * H, m, H - m);
        ctx.save(); ctx.translate(x, y); ctx.rotate(ang); ctx.fillStyle = p.c;
        const k = 8 * (cam.ui || 1); ctx.beginPath(); ctx.moveTo(k, 0); ctx.lineTo(-k * .7, -k * .7); ctx.lineTo(-k * .7, k * .7); ctx.fill(); ctx.restore();
      }
    }
    function drawCrosshair() {
      const x = mouse.sx, y = mouse.sy, d = cam.ui || 1, col = D.AMMO[player.inv.magType].color;
      const gap = (player.moving ? 6 : 4) * d, len = 5 * d;
      ctx.fillStyle = 'rgba(0,0,0,.6)';
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) ctx.fillRect(x + dx * gap - (dy ? d : 0) - (dx < 0 ? len : 0) - d * .5, y + dy * gap - (dx ? d : 0) - (dy < 0 ? len : 0) - d * .5, dx ? len + d : 3 * d, dy ? len + d : 3 * d);
      ctx.fillStyle = col;
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) ctx.fillRect(x + dx * gap - (dy ? d / 2 : 0) - (dx < 0 ? len : 0), y + dy * gap - (dx ? d / 2 : 0) - (dy < 0 ? len : 0), dx ? len : d, dy ? len : d);
      ctx.fillRect(x - d / 2, y - d / 2, d, d);
      if (player.reloadT > 0) { ctx.strokeStyle = col; ctx.lineWidth = 2 * d; ctx.beginPath(); ctx.arc(x, y, 12 * d, -Math.PI / 2, -Math.PI / 2 + TAU * (1 - player.reloadT / 1.5)); ctx.stroke(); }
    }
    // 开镜：镜框大小固定，镜里是准星那一块画面，按瞄具的倍率放大（机械瞄具、红点 1× 不放大，3 倍镜、6 倍镜放大 3 倍、6 倍）
    // 瞄得越远越模糊；倍率越高，远处越清楚（机械瞄具 70 以内看得清，红点 100，3 倍镜 190，6 倍镜 300）
    const SCOPE_R = 58, scopeBuf = document.createElement('canvas'), scopeCtx = scopeBuf.getContext('2d');
    function drawScope() {
      const p = player, d = cam.ui || 1, x = mouse.sx, y = mouse.sy, S = MOD_SIGHTS[p.mods.sight], iron = p.mods.sight === 'iron', optic = S.mag > 1;
      const R = Math.round(SCOPE_R * d * (iron ? .9 : 1)), src = R / S.mag, size = R * 2;
      if (scopeBuf.width !== size) { scopeBuf.width = size; scopeBuf.height = size; }
      const far = Math.hypot(mouse.wx - p.x, mouse.wy + 12 - p.y), blur = clamp((far - S.clear) / 55, 0, 2.6) * d;
      scopeCtx.clearRect(0, 0, size, size);
      scopeCtx.filter = blur > .25 ? 'blur(' + blur.toFixed(2) + 'px)' : 'none';
      scopeCtx.imageSmoothingEnabled = false;
      scopeCtx.drawImage(ctx.canvas, x - src, y - src, src * 2, src * 2, 0, 0, size, size);
      scopeCtx.filter = 'none';
      ctx.save(); ctx.beginPath();
      if (iron) ctx.rect(x - R, y - R, size, size); else ctx.arc(x, y, R, 0, TAU);
      ctx.clip(); ctx.fillStyle = '#0c1210'; ctx.fillRect(x - R, y - R, size, size); ctx.drawImage(scopeBuf, x - R, y - R);
      if (!iron) {   // 镜片：一层淡淡的蓝绿色镀膜和左上角的反光；光学镜的边缘一圈暗影
        const g = ctx.createRadialGradient(x - R * .35, y - R * .4, R * .05, x, y, R);
        g.addColorStop(0, 'rgba(255,255,255,.12)'); g.addColorStop(optic ? .7 : .55, 'rgba(120,180,200,.05)'); g.addColorStop(1, optic ? 'rgba(4,8,12,.8)' : 'rgba(8,16,24,.4)');
        ctx.fillStyle = g; ctx.fillRect(x - R, y - R, size, size);
      }
      ctx.restore();
      ctx.save();
      if (iron) {
        ctx.strokeStyle = '#141618'; ctx.lineWidth = 6 * d; ctx.strokeRect(x - R - 3 * d, y - R - 3 * d, size + 6 * d, size + 6 * d);   // 正方形的边框
        ctx.strokeStyle = 'rgba(220,226,210,.3)'; ctx.lineWidth = d; ctx.strokeRect(x - R, y - R, size, size);
        const rr = R * .3, ring = R * .26;   // 照门（觇孔）：一圈黑的，中间是透明的
        ctx.strokeStyle = 'rgba(8,10,12,.94)'; ctx.lineWidth = ring; ctx.beginPath(); ctx.arc(x, y, rr + ring / 2, 0, TAU); ctx.stroke();
        ctx.fillStyle = 'rgba(8,10,12,.96)'; ctx.fillRect(x - 1.5 * d, y, 3 * d, rr + 1);   // 准星：细细一根柱子，尖头对准圆圈正中间
        ctx.fillRect(x - 4 * d, y + rr * .7, 8 * d, rr * .3 + 1);
      } else if (!optic) {
        ctx.strokeStyle = '#141618'; ctx.lineWidth = 7 * d; ctx.beginPath(); ctx.arc(x, y, R + 3 * d, 0, TAU); ctx.stroke();   // 镜筒
        ctx.strokeStyle = '#4a4e54'; ctx.lineWidth = 1.5 * d; ctx.beginPath(); ctx.arc(x, y, R + 6.5 * d, 0, TAU); ctx.stroke();
        ctx.fillStyle = '#141618'; ctx.fillRect(x + R + 5 * d, y - 6 * d, 5 * d, 12 * d);   // 亮度旋钮
        ctx.shadowColor = '#ff3030'; ctx.shadowBlur = 6 * d; ctx.fillStyle = '#ff3a2a';   // 十字形的红点
        const a = Math.max(1, 1.3 * d), L = 4.5 * d, gap = 2.2 * d;
        ctx.fillRect(x - a / 2, y - a / 2, a, a);
        ctx.fillRect(x - gap - L, y - a / 2, L, a); ctx.fillRect(x + gap, y - a / 2, L, a); ctx.fillRect(x - a / 2, y - gap - L, a, L); ctx.fillRect(x - a / 2, y + gap, a, L);
      } else {   // 3 倍 / 6 倍镜：粗镜筒、十字分划（外段粗、中间细）；3 倍镜中间一个小红点，6 倍镜十字上一排密位点
        ctx.strokeStyle = '#0e1012'; ctx.lineWidth = 9 * d; ctx.beginPath(); ctx.arc(x, y, R + 4 * d, 0, TAU); ctx.stroke();
        ctx.strokeStyle = '#3a3e44'; ctx.lineWidth = 1.5 * d; ctx.beginPath(); ctx.arc(x, y, R + 8.5 * d, 0, TAU); ctx.stroke();
        ctx.fillStyle = '#0e1012'; ctx.fillRect(x - 6 * d, y - R - 14 * d, 12 * d, 6 * d); ctx.fillRect(x + R + 8 * d, y - 6 * d, 6 * d, 12 * d);   // 上面、右边的调节旋钮
        ctx.fillStyle = 'rgba(6,8,10,.95)';
        const th = Math.max(1, d), thick = Math.max(2, 3 * d), inner = R * .45;
        ctx.fillRect(x - R, y - thick / 2, R - inner, thick); ctx.fillRect(x + inner, y - thick / 2, R - inner, thick);
        ctx.fillRect(x - thick / 2, y - R, thick, R - inner); ctx.fillRect(x - thick / 2, y + inner, thick, R - inner);
        ctx.fillRect(x - inner, y - th / 2, inner * 2, th); ctx.fillRect(x - th / 2, y - inner, th, inner * 2);
        if (S.mag >= 6) { const s2 = 1.8 * d; for (let i = 1; i <= 4; i++) { const o = inner * i / 5; for (const [u, v] of [[o, 0], [-o, 0], [0, o], [0, -o]]) ctx.fillRect(x + u - s2 / 2, y + v - s2 / 2, s2, s2); } }
        else { ctx.shadowColor = '#ff3030'; ctx.shadowBlur = 5 * d; ctx.fillStyle = '#ff3a2a'; const a = Math.max(1.5, 2 * d); ctx.fillRect(x - a / 2, y - a / 2, a, a); ctx.shadowBlur = 0; }
        ctx.fillStyle = 'rgba(230,236,220,.85)'; ctx.font = '700 ' + 11 * d + 'px "Courier New",monospace'; ctx.textAlign = 'center'; ctx.fillText(S.mag + '×', x, y + R + 24 * d); ctx.textAlign = 'left';
      }
      ctx.restore();
      if (p.reloadT > 0) { ctx.strokeStyle = D.AMMO[p.inv.magType].color; ctx.lineWidth = 2 * d; ctx.beginPath(); ctx.arc(x, y, R + 10 * d, -Math.PI / 2, -Math.PI / 2 + TAU * (1 - p.reloadT / 1.5)); ctx.stroke(); }
    }
    function drawLockpick(W, H) {
      const L = lockpick, d = cam.ui || 1, pw = Math.min(W - 16 * d, 480 * d), ph = 330 * d, x0 = (W - pw) / 2, y0 = Math.max(8 * d, (H - ph) / 2) + (L.shake ? rand(-4, 4) * d : 0);
      const bw = 160 * d, bh = 104 * d, bx = x0 + pw / 2 - bw / 2, by = y0 + 132 * d;
      const tx = bx - 40 * d, tw = bw + 80 * d, ty = by + bh + 22 * d;
      L.box = { x0, y0, pw, ph, tx, tw };
      ctx.fillStyle = 'rgba(8,14,10,.92)'; ctx.fillRect(x0, y0, pw, ph);
      ctx.strokeStyle = '#8a9a70'; ctx.lineWidth = 2 * d; ctx.strokeRect(x0, y0, pw, ph);
      ctx.fillStyle = '#ffe8b0'; ctx.font = '700 ' + 16 * d + 'px "Microsoft YaHei",sans-serif'; ctx.textBaseline = 'top';
      ctx.fillText('撬锁 · 第 ' + (L.pin + 1) + ' 道 / 共 2 道', x0 + 16 * d, y0 + 12 * d);
      // 锁梁
      const lift = L.openT >= 0 ? Math.min(1, L.openT / .4) * 22 * d : 0, sr = bw / 2 - 36 * d;
      ctx.strokeStyle = '#a8aeb4'; ctx.lineWidth = 12 * d; ctx.beginPath(); ctx.moveTo(bx + 36 * d, by - lift); ctx.lineTo(bx + 36 * d, by - 26 * d - lift); ctx.arc(bx + bw / 2, by - 26 * d - lift, sr, Math.PI, 0); ctx.lineTo(bx + bw - 36 * d, by - (L.openT >= 0 ? lift * .3 : 0)); ctx.stroke();
      // 锁体
      const grd = ctx.createLinearGradient(bx, by, bx + bw, by + bh); grd.addColorStop(0, '#e8c050'); grd.addColorStop(1, '#a07a20');
      ctx.fillStyle = grd; ctx.fillRect(bx, by, bw, bh);
      ctx.fillStyle = '#7a5a18'; ctx.fillRect(bx, by + bh - 6 * d, bw, 6 * d);
      // 锁芯与弹子
      const cyx = bx + 20 * d, cyw = bw - 40 * d, cyy = by + 26 * d;
      ctx.fillStyle = '#3a2a10'; ctx.fillRect(cyx, cyy, cyw, 40 * d);
      for (let i = 0; i < 2; i++) {
        const pxp = cyx + cyw * (i === 0 ? .3 : .7) - 9 * d, active = i === L.pin && L.openT < 0;
        const up = L.set[i] ? 16 * d : (active && L.inZone ? 6 * d + Math.sin(time * 40) * 2 * d : 0);
        ctx.fillStyle = L.set[i] ? '#7ae08a' : active && L.inZone ? '#ffe070' : '#c8ccd0';
        ctx.fillRect(pxp, cyy + 6 * d - up, 18 * d, 28 * d);
        ctx.fillStyle = 'rgba(0,0,0,.35)'; ctx.fillRect(pxp, cyy + 30 * d - up, 18 * d, 4 * d);
        if (active && L.inZone) { ctx.fillStyle = '#ffffff'; ctx.font = '700 ' + 14 * d + 'px "Microsoft YaHei",sans-serif'; ctx.fillText('咔哒', pxp - 6 * d, cyy - 22 * d); }
      }
      // 轨道和撬棍
      ctx.fillStyle = '#26302a'; ctx.fillRect(tx, ty, tw, 8 * d);
      for (let i = 0; i <= 20; i++) { ctx.fillStyle = '#4a5a4e'; ctx.fillRect(tx + tw * i / 20 - d / 2, ty - 3 * d, d, 3 * d); }
      const pxk = tx + tw * L.pos;
      ctx.strokeStyle = L.inZone ? '#ffe070' : '#d8dcd8'; ctx.lineWidth = 3 * d; ctx.beginPath(); ctx.moveTo(pxk, ty + 4 * d); ctx.lineTo(pxk + (L.inZone ? Math.sin(time * 50) * 2 * d : 0), by + bh - 10 * d); ctx.stroke();
      ctx.fillStyle = '#6a4a2a'; ctx.fillRect(pxk - 6 * d, ty + 8 * d, 12 * d, 10 * d);
      ctx.fillStyle = '#c8d4c0'; ctx.font = 12 * d + 'px "Microsoft YaHei",sans-serif';
      ctx.fillText('A / D（或鼠标）左右移动撬棍 · 听到“咔哒”、锁芯发光时按 空格 · Esc 放弃', x0 + 16 * d, y0 + ph - 26 * d);
      if (L.msgT > 0) { ctx.fillStyle = L.msg.includes('复原') || L.msg.includes('不对') ? '#ff9a7a' : '#a8ffb8'; ctx.font = '700 ' + 14 * d + 'px "Microsoft YaHei",sans-serif'; ctx.fillText(L.msg, x0 + 16 * d, y0 + 38 * d); }
      if (player.area === 'water') { ctx.fillStyle = '#9ce8ff'; ctx.fillText('水下撬锁会更快消耗氧气', x0 + pw - 190 * d, y0 + 14 * d); }
    }
    function drawMinimap() {
      const mc = hooks.minimap;
      if (!mc) return;
      const A = world[player.area], c = mc.getContext('2d');
      const w = mc.width, h = mc.height, span = 520, s = w / span, k = w / 200;
      const ox = clamp(player.x - span / 2, 0, Math.max(0, A.W - span)), oy = clamp(player.y - span * h / w / 2, 0, Math.max(0, A.H - span * h / w));
      c.imageSmoothingEnabled = true;
      c.fillStyle = '#0c1410'; c.fillRect(0, 0, w, h);
      const sh = span * h / w;
      c.drawImage(A.ground, ox * ART, oy * ART, Math.min(span, A.W - ox) * ART, Math.min(sh, A.H - oy) * ART, 0, 0, Math.min(span, A.W - ox) * s, Math.min(sh, A.H - oy) * s);
      for (const t of A.trees) { if (t.x < ox - 10 || t.x > ox + span + 10 || t.y < oy - 10 || t.y > oy + sh + 20) continue; c.fillStyle = t.kind === 'pine' ? '#25452e' : '#3e6c34'; c.fillRect((t.x - ox) * s - 2 * k, (t.y - oy) * s - 4 * k, 4 * k, 4 * k); }
      for (const b of A.buildings) { if (b.x > ox + span || b.x + b.w < ox || b.y > oy + sh || b.y + b.h < oy) continue; c.globalAlpha = player.area === 'land' && player.x > b.x && player.x < b.x + b.w && player.y > b.y && player.y < b.y + b.h ? .25 : .9; c.drawImage(b.roofArt, (b.x - ox) * s, (b.y - b.lift - oy) * s, b.w * s, (b.h + b.lift) * s); c.globalAlpha = 1; }
      const dot = (x, y, col, r = 3) => { c.fillStyle = col; c.beginPath(); c.arc((x - ox) * s, (y - oy) * s, r * k, 0, TAU); c.fill(); };
      if (player.area === 'land') {
        for (const x of exits) dot(x.x, x.y, evac && evac.kind === x.kind ? '#9cff7a' : x.kind === 'paid' ? '#ffc070' : '#9be0d0', 5);
        const dv = world.land.points.dive; dot(dv.x, dv.y, '#6ac8ff', 3);
        for (const dr of run.land.doors) dot(dr.x + dr.w / 2, dr.y + dr.h / 2, dr.open ? '#6a7a6a' : dr.card === 'card_lab' ? '#ff5a5a' : '#5a8aff', 3);
        const tt = tutorialTarget(); if (tt) dot(tt.x, tt.y, '#ffe070', 4);
      } else dot(world.water.points.ascend.x, world.water.points.ascend.y, '#9ce8ff', 5);
      for (const e of enemies) if (!e.dead && e.area === player.area && e.kind !== 'dummy' && (e.markT > 0 || (canSee(player, e, 200) && IN(e.x, e.y, 0)))) dot(e.x, e.y, '#ff4a3a', 3);
      if (ally && !ally.down && ally.area === player.area) dot(ally.x, ally.y, '#6ae0a0', 3);
      const px0 = (player.x - ox) * s, py0 = (player.y - oy) * s;
      c.save(); c.translate(px0, py0); c.rotate(player.aim); c.scale(k, k); c.fillStyle = '#ffe070'; c.beginPath(); c.moveTo(7, 0); c.lineTo(-4, -4); c.lineTo(-2, 0); c.lineTo(-4, 4); c.fill(); c.restore();
      c.strokeStyle = 'rgba(255,255,255,.35)'; c.lineWidth = k; c.strokeRect((cam.x - ox) * s, (cam.y - oy) * s, cam.vw * s, cam.vh * s);
    }

    /* ================= HUD ================= */
    function hud() {
      if (!hooks.hud) return;
      const p = player, inv = p.inv, n = !menu && !lockpick ? interactables() : null;
      hooks.hud({
        tutorial, hp: Math.ceil(p.hp), stamina: Math.round(p.stamina), exhausted: p.exhausted, seconds: Math.max(0, Math.ceil(LIMIT - elapsed)),
        helmet: armorSum(p, 'helmet'), vest: armorSum(p, 'vest'), helmetPlates: p.armor.helmet.length, vestPlates: p.armor.vest.length,
        mag: inv.mag, magType: inv.magType, ammoType: inv.ammoType, reserve: inv.ammo[inv.ammoType], ammo: { ...inv.ammo }, inMag: Object.fromEntries(D.AMMO_ORDER.map(t => [t, inMag(inv, t)])), runs: magRuns(inv), swap: inv.swap, reloading: p.reloadT > 0,
        throwSel: inv.throwSel, throwCount: inv.throws[inv.throwSel] || 0, throwTotal: Object.values(inv.throws).reduce((a, b) => a + b, 0),
        meds: { ...inv.meds }, tools: { ...inv.tools }, keys: { ...inv.keys }, bagUsed: bagUsed(inv), bagCap: inv.bagCap, rigUsed: rigUsed(inv), rigCap: inv.rigCap,
        area: p.area, air: Math.ceil(p.air), airMax: p.airMax, onTank: p.onTank,
        quickOpen: !!quick, bandage: p.bandage ? { t: p.bandage.t, dur: p.bandage.dur } : null, repair: p.repair ? p.repair.part : null, using: p.useAnim ? p.useAnim.id : null, grenade: p.grenade ? { t: p.grenade.t, lever: p.grenade.lever, left: Math.max(0, (FUSE(p.grenade.t) || 3) - p.grenade.leverT) } : null, wear: { medkit: (inv.wear.medkit || []).map(Math.floor), armorkit: (inv.wear.armorkit || []).map(Math.floor), glasskit: (inv.wear.glasskit || []).map(Math.floor) }, armorMax: D.ARMOR_MAX, weapon: { mode: wmode(p), sight: MOD_SIGHTS[p.mods.sight].name, sup: p.mods.sup, laser: p.mods.laser, ads: !!p.ads, stance: stanceOf(p), mod: p.modJob ? p.modJob.label : '' }, shield: p.shield ? { window: Math.ceil(p.shield.window), up: p.shield.up, mode: p.shield.mode, carry: p.shield.up && p.sprinting, fixing: p.repair?.part === 'window', strobe: p.shield.strobe, cd: Math.ceil(Math.max(0, p.shield.cd)) } : null, downed: p.downed ? Math.ceil(p.downed.bleed) : 0, throws: { ...inv.throws },
        status: { mask: !!p.maskOn, burn: p.status.burn > 0, frozen: p.status.frozen > 0, ammonia: p.status.ammonia > 0, gas: p.status.gasT > 0, adrenaline: p.status.adrenaline > 0, energy: p.status.energy > 0, hydrate: p.status.hydrate > 0, tremor: p.status.tremor > 0, dazed: p.status.dazed > 0, heal: p.status.heals.length > 0, chill: p.status.chill > 0 },
        evac: evac ? { kind: evac.kind, remaining: Math.ceil(evac.remaining), arrived: evac.arrived } : null,
        near: n ? n.label : '',
        ally: ally ? { name: ally.name, hp: Math.ceil(ally.hp), down: ally.down, follow: ally.follow, mag: ally.inv.mag, magType: ally.inv.magType, air: ally.area === 'water' ? Math.ceil(ally.air) : null, onTank: !!ally.onTank } : null,
        tut: tutorial && !tut.done && TUT[tut.step] ? { i: tut.step + 1, n: TUT.length, title: TUT[tut.step].title, text: (TUT[tut.step].say ? '林栎：「' + TUT[tut.step].say + '」 ' : '') + TUT[tut.step].text } : null,
      });
    }

    /* ================= 结束 ================= */
    function snapshot(a) {
      const inv = a.inv;
      const ammo = { ...inv.ammo };
      for (const t of inv.rounds) ammo[t] = (ammo[t] || 0) + 1;
      return { bag: { ...inv.bag }, wear: JSON.parse(JSON.stringify(inv.wear)), ammo, throws: { ...inv.throws }, meds: { ...inv.meds }, tools: { ...inv.tools }, keys: { ...inv.keys }, armor: { helmet: a.armor.helmet.slice(), vest: a.armor.vest.slice() }, tankAir: Math.round(inv.tankAir), flare: inv.flare, shield: (sh => sh ? { window: Math.round(sh.window * 10) / 10 } : null)(a === player ? a.shield || (ally?.shield?.lent ? ally.shield : null) : a.shield?.lent ? null : a.shield) };
    }
    function finish(won, reason) {
      if (!running) return;
      const zone = evac ? exits.find(e => e.kind === evac.kind) : null;
      const allyOut = !!(won && ally && !ally.dead && zone && ally.area === 'land' && dist(ally, zone) < 60);
      Object.assign(stats, { elapsed: Math.floor(elapsed), reason, method: won && evac ? evac.kind : null, allyExtracted: allyOut });
      stop();
      if (hooks.end) hooks.end({ won, mode, runId: kit.runId, reason, stats: { ...stats }, player: snapshot(player), ally: ally ? { ...snapshot(ally), extracted: allyOut, down: ally.down } : null });
    }
    function stop() { running = false; cancelAnimationFrame(raf); events.splice(0).forEach(f => f()); keys.clear(); mouse.down = false; }

    /* ================= 输入 ================= */
    const listen = (t, n, f, o) => { t.addEventListener(n, f, o); events.push(() => t.removeEventListener(n, f, o)); };
    const GAME_KEYS = new Set(['Tab', 'KeyH', 'KeyQ', 'Digit5', 'KeyW', 'KeyA', 'KeyS', 'KeyD', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'ShiftLeft', 'ShiftRight', 'KeyE', 'KeyR', 'KeyX', 'KeyG', 'KeyT', 'KeyB', 'KeyV', 'KeyC', 'KeyF', 'Space', 'Digit1', 'Digit2', 'Digit3', 'Digit4', 'KeyZ', 'KeyL', 'KeyY', 'Escape']);
    listen(window, 'keydown', e => {
      const typing = !!(e.target && ['INPUT', 'TEXTAREA', 'SELECT'].includes(e.target.tagName));
      if (running && !paused && e.ctrlKey && e.code === 'KeyC' && !e.altKey && !e.metaKey && !menu && !lockpick && !typing) {   // Ctrl + C：滑铲（走着、跑着都能滑；站着不动就是蹲下）
        e.preventDefault(); if (!e.repeat && !player.downed && !player.knocked) cKey(true); return;
      }
      if (running && !paused && !typing && (e.code === 'AltLeft' || e.code === 'AltRight')) {   // Alt：飞扑（顺便拦下浏览器的菜单键）
        e.preventDefault(); if (!e.repeat && !menu && !lockpick && !player.downed && !player.knocked) leapDive(); return;
      }
      if (running && !paused && !typing && e.ctrlKey && !e.altKey && !e.metaKey && e.code === 'Space') {   // Ctrl + 空格：翻滚
        e.preventDefault(); if (!e.repeat && !menu && !lockpick && !player.downed && !player.knocked) startRoll(); return;
      }
      if (running && !paused && !typing && (e.ctrlKey || e.altKey) && !e.metaKey && MOVE_CODES.includes(e.code)) { e.preventDefault(); keys.add(e.code); return; }   // 按着 Ctrl / Alt 时方向键照样能走
      if (!running || paused || e.ctrlKey || e.altKey || e.metaKey || !GAME_KEYS.has(e.code)) return;
      if (e.target && ['INPUT', 'TEXTAREA', 'SELECT'].includes(e.target.tagName)) return;
      if (lockpick) {
        e.preventDefault();
        if (e.code === 'Escape') { lockpick = null; notice('放弃撬锁'); return; }
        if (!e.repeat && (e.code === 'Space' || e.code === 'KeyE')) lockpickSet();
        keys.add(e.code);
        return;
      }
      if (menu) {
        if (e.code === 'Escape' || (e.code === 'KeyE' && !e.repeat) || (e.code === 'Tab' && menu.kind === 'mag')) { e.preventDefault(); closeMenu(); }
        else if (e.code === 'Tab') e.preventDefault();
        return;
      }
      if (e.code === 'Escape') { if (quick) quick = null; else if (player.grenade && !player.grenade.lever) stowGrenade(); else if (player.useAnim) { player.useAnim = null; notice('收起来了'); } else if (player.bandage) cancelBandage('取消包扎'); return; }
      e.preventDefault();
      keys.add(e.code);
      if (e.repeat) return;
      if (player.downed || player.knocked || player.takedown) return;   // 倒地时只能爬（WASD）和按住 F 自救；被撞倒、正在处决时什么都做不了
      if (e.code === 'KeyR') { rHold = { t0: time }; return; }
      const map = { Tab: magMenu, KeyE: interact, KeyX: cycleAmmo, KeyG: doThrow, KeyT: () => voiceCmd('follow', true), KeyB: packMenu, KeyF: fKey, KeyH: toggleDrag, KeyQ: toggleMask, KeyV: () => action('ally'), KeyC: cKey, Space: spaceKey, KeyZ: () => setStance('prone'),
        Digit1: () => openQuick('ammo'), Digit2: () => openQuick('med'), Digit3: () => openQuick('throw'), Digit4: () => openQuick('weapon'), Digit5: () => openQuick('voice'), KeyL: strobeKey, KeyY: () => openQuick('mod') };
      if (map[e.code]) map[e.code]();
    });
    listen(window, 'keyup', e => {
      keys.delete(e.code);
      if (running && (e.code === 'AltLeft' || e.code === 'AltRight')) e.preventDefault();   // 松开 Alt 时别让浏览器去选菜单
      if (e.code === 'KeyR' && rHold) {
        const h = rHold; rHold = null;
        if (wheel && wheel.byKey) wheelClose();
        else if (!menu && !paused && running && !player.takedown && !player.knocked && !player.downed && time - h.t0 < .35) startReload(player);
      }
    });
    listen(window, 'beforeunload', e => { if (running) { e.preventDefault(); e.returnValue = ''; } });   // 打着仗不小心按到 Ctrl + W / 刷新：先问一句
    listen(window, 'blur', () => { keys.clear(); mouse.down = false; player.ads = false; touch = { x: 0, y: 0 }; });
    const updateMouse = e => {
      const r = canvas.getBoundingClientRect();
      if (!r.width) return;
      mouse.sx = (e.clientX - r.left) * canvas.width / r.width; mouse.sy = (e.clientY - r.top) * canvas.height / r.height;
      mouse.wx = cam.x + mouse.sx / cam.zoom; mouse.wy = cam.y + mouse.sy / cam.zoom;
      mouse.inside = true; mouse.pinned = false;
      if (lockpick && lockpick.box && e.type === 'pointermove' && lockpick.openT < 0) {
        const b = lockpick.box;
        if (mouse.sy > b.y0 && mouse.sy < b.y0 + b.ph && mouse.sx > b.x0 && mouse.sx < b.x0 + b.pw) lockpick.pos = clamp((mouse.sx - b.tx) / b.tw, 0, 1);
      }
      if (wheel) wheelUpdate();
      if (quick) quick.hover = quickHit(mouse.sx, mouse.sy);
    };
    listen(canvas, 'pointermove', updateMouse);
    listen(canvas, 'pointerleave', () => { mouse.inside = false; });
    // 鼠标：左键射击（只拿盾牌时肘击）；按住右键开镜（只拿盾牌时开频闪灯）；中键打开物品列表（列表里中键点选、左键使用、右键取消）
    listen(canvas, 'mousedown', e => {
      updateMouse(e);
      canvas.focus({ preventScroll: true });
      e.preventDefault();
      if (paused || menu) return;
      if (lockpick) { if (e.button === 0) lockpickSet(); return; }
      // 物品列表打开时：中键点选、左键使用、右键取消
      if (quick) {
        const hit = quickHit(mouse.sx, mouse.sy);
        if (e.button === 1) { if (hit != null) { quick.sel = hit; sound('click'); } return; }
        if (e.button === 0) { const i = hit ?? quick.sel; if (i != null) useQuick(i); return; }
        if (e.button === 2) {
          if (quick.cat === 'weapon' && hit != null && quickItems('weapon')[hit]?.key === 'shield') { quick = null; setWeapon('gunShield'); return; }   // 在盾牌上点右键：盾牌 + M16
          quick = null; notice('收起列表'); return;
        }
      }
      if (e.button === 1) { openQuick(lastQuick); return; }   // 中键：打开物品列表
      if (player.knocked || player.downed || player.takedown) return;
      if (e.button === 0 && player.grenade) { releaseLever(); player.grenade.armed = true; return; }   // 按住左键：松开保险片
      if (e.button === 2 && player.grenade) { if (!player.grenade.lever) stowGrenade(); return; }      // 右键：把拉环插回去
      if (wmode(player) === 'knife') {   // 拿着匕首：左键刺；右键没有用
        if (e.button === 0) stab(player);
        else if (e.button === 2) notice('拿着匕首开不了镜 · 按 4 换回 M16');
        return;
      }
      if (wmode(player) === 'shield') {   // 只拿盾牌：左键肘击，右键开频闪灯
        if (e.button === 0) bash(player);
        else if (e.button === 2) { if (player.shield.strobe) strobe(player); else { notice(player.shield.owned ? '频闪灯拆下来了 · 按 Y 装回盾牌上' : '盾牌上没装频闪灯 · 可以在工作台合成'); sound('denied'); } }
        return;
      }
      if (e.button === 0) { mouse.down = true; if (!wheel) tryFire(player); }
      else if (e.button === 2) startAds();
    });
    listen(window, 'mouseup', e => {
      if (e.button === 0) mouse.down = false;
      if (e.button === 0 && player.grenade && player.grenade.armed && !paused && running) throwHeld();   // 松开左键：扔出
      if (e.button === 2) player.ads = false;
    });
    listen(canvas, 'auxclick', e => e.preventDefault());
    // 滚轮：拉近 / 拉远镜头
    listen(canvas, 'wheel', e => {
      e.preventDefault();
      if (paused || menu || lockpick || wheel || !running) return;
      const now = performance.now(); if (now - (cam.wheelT || 0) < 120) return; cam.wheelT = now;
      zoomBy(e.deltaY < 0 ? 1 : -1);
    }, { passive: false });
    // 触屏点画面 = 射击
    listen(canvas, 'pointerdown', e => {
      if (e.pointerType === 'mouse') return;
      updateMouse(e);
      if (paused || menu) return;
      if (lockpick) { lockpickSet(); e.preventDefault(); return; }
      mouse.down = true; tryFire(player); e.preventDefault();
    });
    listen(window, 'pointerup', e => { if (e.pointerType !== 'mouse') mouse.down = false; });
    listen(canvas, 'contextmenu', e => e.preventDefault());
    listen(window, 'resize', () => resize());

    resize(); cam.snap = true; updateCamera(0); hud(); drawMinimap();
    raf = requestAnimationFrame(frame);
    if (tutorial) notice('新手训练：跟着左上角的提示一步步来');

    return {
      stop,
      setPaused(v) { paused = !!v; last = performance.now(); keys.clear(); mouse.down = false; player.ads = false; touch = { x: 0, y: 0 }; },
      action, interact,
      input(x, y) { touch = { x: clamp(+x || 0, -1, 1), y: clamp(+y || 0, -1, 1) }; },
      fireHold(v) { mouse.down = !!v; },
      zoom(d) { zoomBy(d); },
      menuClosed() { menu = null; keys.clear(); mouse.down = false; },
      isBusy() { return !!lockpick; },
      getState() { return { seconds: Math.max(0, Math.ceil(LIMIT - elapsed)), tutorial }; },
      bigMap() { return { area: player.area, A: world[player.area], player: { x: player.x, y: player.y }, ally: ally && !ally.down && ally.area === player.area ? { x: ally.x, y: ally.y } : null, exits, doors: run.land.doors, evac, enemies: enemies.filter(e => !e.dead && e.markT > 0 && e.area === player.area).map(e => ({ x: e.x, y: e.y })) }; },
      debug: {
        player, enemies, containers, world, run, clouds, fires, grenades, get ally() { return ally; }, get lockpick() { return lockpick; }, get menu() { return menu; }, get evac() { return evac; }, tut,
        step(frames = 60) { for (let i = 0; i < frames && running; i++) update(1 / 60); if (running) { render(1 / 60); hud(); drawMinimap(); } },
        key(code, on) { if (on) keys.add(code); else keys.delete(code); },
        aimAt(x, y) { mouse.wx = x; mouse.wy = y - 12; mouse.inside = true; mouse.pinned = true; mouse.sx = (x - cam.x) * cam.zoom; mouse.sy = (y - 12 - cam.y) * cam.zoom; },
        fire(on) { mouse.down = !!on; },
        ads(on) { if (on) startAds(); else player.ads = false; }, bash: () => bash(player), stab: () => stab(player), weapon: m => setWeapon(m), mod: k => startMod(k), fKey, takedownTarget: () => takedownTarget(player), knockDown, wmode, shieldGuard,
        get quick() { return quick; }, openQuick, useQuick, quickItems,
        lockSet: () => lockpickSet(),
        zoom: d => zoomBy(d), cam, frag: (x, y) => explosion(x, y, D.THROWS.frag.radius, D.THROWS.frag.damage, player.area, player, { shrapnel: true }), bullets,
      },
    };
  }
  window.FieldPlay = { start };
})();
