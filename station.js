/* 战地化学 Combat Chemistry · 据点：仓库（物资图鉴）、实验工作台（实验手册 + 例题 + 练习 + 合成）、
   防护与维修、出发配装、队友和行动记录。存档保存在浏览器本地。 */
(() => {
  'use strict';
  const D = window.GameData, P = window.Pixel;
  const STORAGE_KEY = 'creek.station.v2', OLD_KEY = 'creek.station.v1';
  const HIRE = 35, MASTERY = 3, AMAX = D.ARMOR_MAX, DUR = D.DUR, BASIC_AMMO = 60;
  const LIMIT = { thermite: 3, c4: 2, oxygen: 2, gasmask: 1, blueprint: 3 };
  const TABS = { loadout: '出发配装', armor: '防护与维修', workbench: '实验工作台', warehouse: '物资仓库', crew: '外勤队友', records: '行动记录' };
  const uid = () => (globalThis.crypto?.randomUUID?.() || (Date.now().toString(36) + Math.random().toString(36).slice(2)));
  const clone = v => JSON.parse(JSON.stringify(v));
  const own = (o, k) => Object.prototype.hasOwnProperty.call(o, k);
  const int = (v, d = 0, max = 1e8) => Number.isFinite(Number(v)) ? Math.max(0, Math.min(max, Math.floor(Number(v)))) : d;
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

  const initial = () => ({
    version: 2, credits: 60,
    stock: { salt: 2, water: 4, sugar: 1, caffeine: 1, copper: 2, zinc: 1, lead: 2, ethanol: 2, battery: 1, rust: 1, aluminum: 1,
      ammo_normal: 120, ammo_incendiary: 20, ammo_freeze: 0, electrolyte: 2, energy: 1, smoke: 1, molotov: 1, thermite: 1, c4: 1, oxygen: 1, glasskit: 1 },
    gear: { helmet: [AMAX.helmet], vest: [AMAX.vest], shield: [D.SHIELD.window] }, shieldBring: true, wear: { medkit: [], armorkit: [], glasskit: [] }, tankAir: 0,
    bring: { ammo_normal: 120, ammo_incendiary: 20, ammo_freeze: 20, smoke: 1, molotov: 1, frag: 1, chlorine: 1, freezeNade: 1, ammoniaNade: 1, electrolyte: 2, medkit: 1, energy: 1, adrenaline: 1, armorkit: 1, glasskit: 1, thermite: 1, c4: 1, oxygen: 1, gasmask: 1, blueprint: 1, card_lab: 1, card_pump: 1 },
    ammoType: 'normal',
    crew: { hired: true, assigned: true, gear: { helmet: [0], vest: [AMAX.vest] }, bring: { ammo_normal: 60, ammo_incendiary: 0, ammo_freeze: 0, electrolyte: 1, energy: 0, smoke: 0, frag: 0, molotov: 0, freezeNade: 0, chlorine: 0, medkit: 0, armorkit: 0 }, ammoType: 'normal' },
    mastery: {}, tutorialDone: false, manualSeen: false,
    runs: 0, wins: 0, history: [], active: null,
  });
  let state, hooks, activeTab = null, memoryOnly = false, initialized = false;
  const tabId = uid();
  const ui = { recipe: 'electrolyte', group: '医疗', exercise: {}, answer: {}, feedback: {}, unlocked: {}, showExample: {}, item: null, whCat: 'material', bringFor: 'player' };

  const have0 = (st, id) => st.stock[id] || 0;
  function normalize(raw) {
    const s = initial();
    if (!raw || raw.version !== 2) return s;
    // 旧存档：生理盐水改成了电解质水
    const ren = o => { if (o && typeof o === 'object' && Object.prototype.hasOwnProperty.call(o, 'saline')) { o.electrolyte = (o.electrolyte | 0) + (o.saline | 0); delete o.saline; } };
    ren(raw.stock); ren(raw.bring); ren(raw.crew?.bring);
    s.credits = int(raw.credits, s.credits);
    s.stock = {};
    for (const [k, v] of Object.entries(raw.stock || {})) if (own(D.ITEMS, k)) s.stock[k] = int(v);
    // 旧存档：备用插板（和仓库里的插板）换成护甲维修包
    const spare = (Array.isArray(raw.plates) ? raw.plates.filter(v => +v > 0).length : 0) + int(raw.stock?.plate);
    if (spare) s.stock.armorkit = (s.stock.armorkit || 0) + spare;
    for (const id of Object.keys(DUR)) s.wear[id] = (Array.isArray(raw.wear?.[id]) ? raw.wear[id] : []).map(v => Math.min(DUR[id], Math.max(0, +v || 0))).filter(v => v > 0 && v < DUR[id]).slice(0, have0(s, id));
    // 头盔、护甲各一件，记耐久；旧存档的插板按护甲值加起来
    const sum = a => (Array.isArray(a) ? a : []).reduce((t, v) => t + Math.max(0, +v || 0), 0);
    const gearOf = g => ({ helmet: [Math.min(AMAX.helmet, sum(g?.helmet))], vest: [Math.min(AMAX.vest, sum(g?.vest))] });
    s.gear = gearOf(raw.gear);
    // 防弹盾牌：盾身打不烂，只记观察窗的耐久；旧存档直接发一面新的（更早的 [盾身, 窗] 格式取后一个）
    const sh = Array.isArray(raw.gear?.shield) ? raw.gear.shield : [D.SHIELD.window];
    s.gear.shield = [Math.min(D.SHIELD.window, Math.max(0, +(sh.length >= 2 ? sh[1] : sh[0]) || 0))];
    if (!Array.isArray(raw.gear?.shield) || raw.gear.shield.length >= 2) s.stock.glasskit = (s.stock.glasskit || 0) + 1;   // 第一次拿到这面盾牌：顺便发一个观察窗修复包
    s.shieldBring = raw.shieldBring !== false;
    s.tankAir = Math.min(120, int(raw.tankAir));
    for (const k of Object.keys(s.bring)) if (raw.bring && own(raw.bring, k)) s.bring[k] = int(raw.bring[k]);
    if (D.AMMO[raw.ammoType]) s.ammoType = raw.ammoType;
    // 林栎不用再花钱招募：默认带他出发，可以随时选择带不带
    s.crew.hired = true;
    s.crew.assigned = raw.crew?.hired === true ? raw.crew?.assigned === true : true;
    s.crew.gear = gearOf(raw.crew?.gear || s.crew.gear);
    for (const k of Object.keys(s.crew.bring)) if (raw.crew?.bring && own(raw.crew.bring, k)) s.crew.bring[k] = int(raw.crew.bring[k]);
    if (D.AMMO[raw.crew?.ammoType]) s.crew.ammoType = raw.crew.ammoType;
    for (const [k, v] of Object.entries(raw.mastery || {})) if (D.RECIPE[k]) s.mastery[k] = int(v, 0, 999);
    s.tutorialDone = raw.tutorialDone === true; s.manualSeen = raw.manualSeen === true;
    s.runs = int(raw.runs); s.wins = int(raw.wins);
    s.history = Array.isArray(raw.history) ? raw.history.filter(h => h && typeof h.won === 'boolean').slice(0, 24) : [];
    s.active = raw.active && typeof raw.active.owner === 'string' && raw.active.runId ? raw.active : null;
    return s;
  }
  function migrateOld() {
    try {
      const raw = JSON.parse(localStorage.getItem(OLD_KEY) || 'null');
      if (!raw || raw.version !== 1) return null;
      const s = initial();
      s.stock.copper += int(raw.stock?.Cu); s.stock.carbon = int(raw.stock?.C); s.credits += int(raw.stock?.S) * 4 + int(raw.credits) - 45;
      s.runs = int(raw.runs); s.wins = int(raw.wins);
      s.crew.hired = raw.crew?.hired === true;
      return s;
    } catch { return null; }
  }
  function load() {
    if (memoryOnly) return state || initial();
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) return normalize(JSON.parse(raw));
      return migrateOld() || initial();
    } catch { return state || initial(); }
  }
  function save() {
    try { localStorage.setItem(STORAGE_KEY, JSON.stringify(state)); }
    catch { if (!memoryOnly) hooks?.notify?.('浏览器存储不可用，本次进度只保存在当前页面。'); memoryOnly = true; }
  }
  const have = id => state.stock[id] || 0;
  const add = (id, n) => { if (n > 0) state.stock[id] = have(id) + n; };
  const take = (id, n) => {
    if (have(id) < n) return false;
    state.stock[id] -= n; if (!state.stock[id]) delete state.stock[id];
    if (DUR[id]) { const w = state.wear[id]; w.sort((a, b) => a - b); while (w.length > have(id)) w.pop(); }   // 先拿走满的，残的留下
    return true;
  };
  // 有耐久的物品：取出 n 个（先拿残的），返回每个的耐久
  function takeKits(id, n) {
    n = Math.min(n, have(id)); if (n <= 0) return [];
    const w = state.wear[id]; w.sort((a, b) => a - b);
    const out = w.splice(0, Math.min(n, w.length));
    while (out.length < n) out.push(DUR[id]);
    state.stock[id] -= n; if (!state.stock[id]) delete state.stock[id];
    return out;
  }
  function addKits(id, pts) { for (const v of pts) { const x = Math.min(DUR[id], Math.max(0, +v || 0)); if (x <= 0) continue; add(id, 1); if (x < DUR[id]) state.wear[id].push(x); } }
  const kitTotal = id => (state.wear[id] || []).reduce((a, b) => a + b, 0) + (have(id) - (state.wear[id] || []).length) * DUR[id];
  function usePts(id, n) {   // 用掉 n 点耐久：先用残的
    const w = state.wear[id], full = have(id) - w.length;
    for (let k = 0; k < full; k++) w.push(DUR[id]);
    w.sort((a, b) => a - b);
    let left = n;
    while (left > 1e-6 && w.length) { const t = Math.min(w[0], left); w[0] -= t; left -= t; if (w[0] <= 1e-6) { w.shift(); state.stock[id]--; } }
    state.wear[id] = w.filter(v => v < DUR[id]);
    if (!state.stock[id]) delete state.stock[id];
    return n - left;
  }

  /* ---------- HTML 小件 ---------- */
  const icon = (id, size = 40, cls = '') => P.iconImg(id, size * 1.2, cls);
  const btn = (label, action, value = '', o = {}) => '<button type="button" class="panel-btn' + (o.primary ? ' primary' : '') + (o.small ? ' small' : '') + '" data-station="' + action + '" data-value="' + esc(value) + '"' + (o.disabled ? ' disabled' : '') + (o.title ? ' title="' + esc(o.title) + '"' : '') + '>' + label + '</button>';
  const card = (title, body, cls = '') => '<section class="panel-card ' + cls + '">' + (title ? '<h3>' + title + '</h3>' : '') + body + '</section>';
  const row = (l, v) => '<div class="panel-row"><span>' + l + '</span><strong>' + v + '</strong></div>';
  const note = t => '<p class="muted">' + t + '</p>';
  const grid = (...c) => '<div class="panel-grid">' + c.join('') + '</div>';
  const plateBar = (v, max) => '<span class="plate-bar"><i style="width:' + Math.round(v / max * 100) + '%"></i></span>';
  const armorText = (g, part) => '<b>' + Math.round(g[part][0] || 0) + '</b> / ' + AMAX[part];
  function itemLine(id, n, extra = '') {
    const it = D.ITEMS[id];
    return '<div class="item-line">' + icon(id, 36) + '<div><b>' + esc(it.name) + '</b> <span class="formula">' + esc(it.formula) + '</span>' + (extra ? '<small>' + extra + '</small>' : '') + '</div><span class="qty">' + (n == null ? '' : '× ' + n) + '</span></div>';
  }

  /* ---------- 出发配装 ---------- */
  // 胸挂：弹药每 30 发算 1 格，投掷物和药品每个 1 格。玩家不限格子；队友 20 格，按 弹药 → 药品 → 投掷物 的顺序装满为止
  const STACK = D.CAP.ammoStack;
  const RIG_ORDER = [...D.AMMO_ORDER.map(t => D.AMMO[t].item), ...D.MED_ORDER, ...D.THROW_ORDER];
  function rigPlan(cfg, basic, cap = D.CAP.rig) {
    let used = Math.ceil(basic / STACK);
    const alloc = {};
    for (const id of RIG_ORDER) {
      const want = Math.min(cfg[id] || 0, have(id));
      if (D.ITEMS[id].cat === 'ammo') {
        const base = id === 'ammo_normal' ? basic : 0, baseSlots = Math.ceil(base / STACK);
        const total = Math.min(base + want, (cap - used + baseSlots) * STACK);
        alloc[id] = Math.max(0, total - base);
        used += Math.ceil(total / STACK) - baseSlots;
      } else { alloc[id] = Math.max(0, Math.min(want, cap - used)); used += alloc[id]; }
    }
    return { used, alloc };
  }
  const basicFor = who => who === 'ally' ? 0 : BASIC_AMMO;
  const capFor = who => who === 'ally' ? D.CAP.allyRig : D.CAP.rig;
  function bringRow(id, who, step, max) {
    const cfg = who === 'ally' ? state.crew.bring : state.bring, stockN = have(id);
    let actual = Math.min(cfg[id] || 0, stockN), full = false;
    if (RIG_ORDER.includes(id)) {
      const plan = rigPlan(cfg, basicFor(who), capFor(who));
      actual = plan.alloc[id];
      full = rigPlan({ ...cfg, [id]: actual + step }, basicFor(who), capFor(who)).alloc[id] <= actual;
    }
    return '<div class="item-line">' + icon(id, 34) + '<div><b>' + D.ITEMS[id].name + '</b> <span class="formula">' + D.ITEMS[id].formula + '</span><small>' + esc(D.EFFECT[id] || D.ITEMS[id].life) + '</small></div>' +
      '<span class="stepper">' + btn('−', 'bring', who + ':' + id + ':' + (-step), { small: true, disabled: actual <= 0 }) + '<b>' + actual + '</b><small>/ 库存 ' + stockN + '</small>' + btn('+', 'bring', who + ':' + id + ':' + step, { small: true, disabled: actual >= max || actual >= stockN || full, title: full ? '胸挂满了' : '' }) + '</span></div>';
  }
  function bringBlock(who) {
    const cfg = who === 'ally' ? state.crew : state, plan = rigPlan(cfg.bring, basicFor(who), capFor(who));
    const cap = capFor(who), unlimited = cap === Infinity;
    const rigLine = '<div class="rig-meter"><span>胸挂 <b>' + plan.used + (unlimited ? '' : ' / ' + cap) + '</b> 格' + (unlimited ? '（不限格子，想带多少带多少）' : '') + '</span>' + (unlimited ? '<span></span>' : '<span class="plate-bar"><i style="width:' + Math.round(plan.used / cap * 100) + '%"></i></span>') + '<small>弹药每 30 发算 1 格，投掷物和药品每个 1 格' + (who === 'player' ? '；每次出发免费配发 ' + BASIC_AMMO + ' 发普通弹' : '') + '</small></div>';
    const ammo = D.AMMO_ORDER.map(t => bringRow(D.AMMO[t].item, who, 30, 600)).join('') +
      '<div class="panel-row"><span>开局装进弹匣</span><span>' + D.AMMO_ORDER.map(t => btn('<i class="ammo-dot" style="background:' + D.AMMO[t].color + '"></i>' + D.AMMO[t].short, who === 'ally' ? 'ally-ammo' : 'ammo-type', t, { small: true, primary: cfg.ammoType === t })).join(' ') + '</span></div>';
    const throws = D.THROW_ORDER.filter(t => have(t)).map(t => bringRow(t, who, 1, 99)).join('') || note('仓库里没有投掷物。去工作台合成，或从士兵身上缴获。');
    const meds = D.MED_ORDER.filter(m => have(m)).map(m => bringRow(m, who, 1, 99)).join('') || note('仓库里没有药品和补给。去工作台按实验手册配制。');
    const tools = who === 'player' ? ['thermite', 'c4', 'oxygen', 'gasmask', 'blueprint', 'card_lab', 'card_pump'].filter(t => have(t)).map(t => bringRow(t, who, 1, LIMIT[t] || 1)).join('') || note('还没有开锁工具。铝热剂可以在工作台合成；爆破炸药可以缴获，或用“爆炸配方”合成。') : '';
    return rigLine + card('弹药 · 30 发弹匣步枪（放胸挂）', (who === 'player' ? note('每次出发基地都会免费配发 ' + BASIC_AMMO + ' 发普通弹和 1 枚信号弹（撤离后交还），下面是从仓库额外携带的。') : '') + ammo) + card('投掷物（放胸挂）', throws) + card('医疗与兴奋剂（放胸挂）', meds) +
      (who === 'player' ? card('工具与门禁卡（工具放背包，背包不限格子）', tools + (state.tankAir > 0 ? note('有一只用过的氧气罐，还剩 ' + state.tankAir + ' 秒，会先用它。') : '')) : '');
  }
  function loadoutPage() {
    const gear = state.gear;
    const crew = state.crew.hired ? (state.crew.assigned ? '林栎随队 · ' + btn('让他留守', 'assign') : '林栎留守基地 · ' + btn('带他出发', 'assign', '', { primary: true })) : '还没有队友 · ' + btn('去招募', 'open', 'crew');
    return grid(
      card('防护', row('头盔耐久', armorText(gear, 'helmet')) + row('护甲耐久', armorText(gear, 'vest')) + row('盾牌', state.shieldBring ? '观察窗 <b>' + Math.round(gear.shield[0]) + '</b> / ' + D.SHIELD.window + (gear.shield[0] <= 0 ? '（碎了）' : '') + (have('strobe') ? ' · 有闪光灯' : '') : '这次不带') + btn('去维修', 'open', 'armor')),
      card('队友', '<div class="panel-row">' + crew + '</div>' + (state.crew.assigned ? btn('给林栎配装', 'open', 'crew') : ''))
    ) + bringBlock('player') + '<div class="dialog-actions">' + btn('开始行动', 'launch', '', { primary: true }) + '</div>';
  }

  /* ---------- 防护与维修 ---------- */
  function shieldCard() {
    const v = state.gear.shield[0], max = D.SHIELD.window, kits = kitTotal('glasskit');
    return card('防弹盾牌', '<div class="plate-slot">' + icon('shield', 30) + '<b>盾身</b><b>打不烂</b><span class="muted">芳纶板只会留下弹坑</span></div>' +
      '<div class="plate-slot">' + icon('glasskit', 30) + '<b>观察窗</b>' + plateBar(v, max) + '<b>' + Math.round(v) + ' / ' + max + (v <= 0 ? '（碎了）' : '') + '</b>' +
      btn(max - v > 0 ? (kits > 0 ? '换窗片（用 ' + Math.min(Math.ceil(max - v), Math.floor(kits)) + ' 点）' : '没有修复包') : '完好', 'repair-shield', 'window', { small: true, disabled: max - v <= 0 || kits <= 0 }) + '</div>' +
      '<div class="panel-row"><span>' + (have('glasskit') ? '观察窗修复包 × ' + have('glasskit') + ' · 一共 <b>' + Math.floor(kits) + '</b> 点（每个 25 点）' : '仓库里没有观察窗修复包') + '</span>' + btn('去工作台合成', 'recipe', 'glasskit', { small: true }) + '</div>' +
      '<div class="panel-row"><span>' + (state.shieldBring ? '这次<b>带上</b>盾牌' : '这次<b>不带</b>盾牌') + '</span>' + btn(state.shieldBring ? '不带了' : '带上', 'shield-bring', '', { small: true }) + '</div>' +
      '<div class="panel-row"><span>' + (have('strobe') ? '战术频闪灯：<b>已有，跟着盾牌带上</b>（行动中按 Y 装上或拆下；举盾时按 L 或右键）' : '还没有频闪灯') + '</span>' + (have('strobe') ? '' : btn('去工作台合成', 'recipe', 'strobe', { small: true })) + '</div>' +
      note('行动中按 4 在武器列表里选：只拿盾牌，或盾牌 + M16（选 M16 就背到背上）。盾身（芳纶板）子弹打不穿、也打不烂，只留弹坑；约五分之一的子弹打在观察窗（聚碳酸酯）上，窗碎了窗口就空了，打到那里的子弹会穿过来，但盾牌照样能用。举着盾按 Shift 跑，盾牌挎到左臂上护住左侧；背在背上护住正后方。行动中按 2 选“修观察窗”也能修。'));
  }
  function armorPage() {
    const kits = kitTotal('armorkit');
    const slot = (who, part) => {
      const g = who === 'ally' ? state.crew.gear : state.gear, v = Math.round(g[part][0] || 0), miss = AMAX[part] - v;
      return '<div class="plate-slot">' + icon('plate', 30) + '<b>' + (part === 'helmet' ? '头盔' : '护甲') + '</b>' + plateBar(v, AMAX[part]) + '<b>' + v + ' / ' + AMAX[part] + '</b>' +
        btn(miss > 0 ? '修好（用 ' + Math.min(miss, Math.floor(kits)) + ' 点）' : '完好', 'repair', who + ':' + part, { small: true, disabled: miss <= 0 || kits <= 0 }) + '</div>';
    };
    const kitLine = have('armorkit') ? '护甲维修包 × ' + have('armorkit') + ' · 一共还剩 <b>' + Math.floor(kits) + '</b> 点耐久（每个 50 点）' : '仓库里没有护甲维修包';
    return note('头盔和护甲没有等级，只有耐久：头盔最多 ' + AMAX.helmet + ' 点，护甲最多 ' + AMAX.vest + ' 点。有耐久时能挡下约 60% 的子弹、破片和爆炸伤害，挡伤害时耐久会下降，打空就不防弹了。用护甲维修包修：缺多少修多少，修多少点就用掉维修包多少点耐久。') +
      grid(card('我的防护', slot('player', 'helmet') + slot('player', 'vest')), shieldCard(), state.crew.hired ? card('林栎的防护', slot('ally', 'helmet') + slot('ally', 'vest')) : '', card('维修包', note(kitLine) + btn('去工作台合成护甲维修包', 'recipe', 'armorkit')));
  }

  /* ---------- 仓库 ---------- */
  function warehousePage() {
    const cats = Object.keys(D.CATS);
    const counts = c => Object.keys(state.stock).filter(k => D.ITEMS[k]?.cat === c && have(k) > 0).length;
    const tabs = '<div class="seg">' + cats.map(c => btn(D.CATS[c] + ' ' + counts(c), 'wh-cat', c, { small: true, primary: ui.whCat === c })).join('') + '</div>';
    let ids = Object.keys(D.ITEMS).filter(k => D.ITEMS[k].cat === ui.whCat && (have(k) > 0 || ui.whCat === 'material'));
    if (ui.whCat === 'material') ids.sort((a, b) => (have(b) > 0) - (have(a) > 0));
    const cells = ids.map(k => '<button type="button" class="wh-cell' + (have(k) ? '' : ' none') + (ui.item === k ? ' sel' : '') + '" data-station="wh-item" data-value="' + k + '">' + icon(k, 48) + '<b>' + D.ITEMS[k].name + '</b><small>' + D.ITEMS[k].formula + '</small><span>' + (D.ITEMS[k].perUnit ? have(k) + ' 发' : '× ' + have(k)) + '</span></button>').join('');
    const plates = ui.whCat === 'med' ? note('急救包每个 100 点耐久、护甲维修包每个 50 点、观察窗修复包每个 25 点：' + ['medkit', 'armorkit', 'glasskit'].filter(k => have(k)).map(k => D.ITEMS[k].name + '还剩 ' + Math.floor(kitTotal(k)) + ' 点').join('，') + (have('medkit') || have('armorkit') || have('glasskit') ? '。' : '仓库里还没有。')) : '';
    return '<div class="balance">据点余额 <b>' + state.credits + '</b> 券</div>' + tabs + (ui.item ? detail(ui.item) : '') + '<div class="wh-grid">' + (cells || note('这一类还没有东西。')) + '</div>' + plates;
  }
  function detail(id) {
    const it = D.ITEMS[id];
    if (!it) return '';
    const uses = D.usesOf(id);
    const recipe = D.RECIPES.find(r => r.out[id]);
    return '<div class="item-detail">' + icon(id, 96, 'big') + '<div><h3>' + it.name + ' <span class="formula">' + it.formula + '</span></h3>' +
      '<p><b>长什么样：</b>' + esc(it.look) + '</p><p><b>生活中：</b>' + esc(it.life) + '</p><p><b>在哪找：</b>' + esc(it.where) + '</p>' +
      (uses.length ? '<p><b>能做：</b>' + uses.join('、') + '</p>' : '') + (D.EFFECT[id] ? '<p><b>效果：</b>' + D.EFFECT[id] + '</p>' : '') +
      '<div class="dialog-actions">' + (it.value ? btn('出售 1 件 · +' + it.value + ' 券', 'sell', id, { disabled: !have(id) }) : '') + (recipe ? btn('查看配方', 'recipe', recipe.id) : '') + btn('收起', 'wh-item', '') + '</div></div></div>';
  }

  /* ---------- 实验工作台 ---------- */
  function exerciseFor(r) {
    if (!ui.exercise[r.id]) ui.exercise[r.id] = D.makeExercise(r);
    return ui.exercise[r.id];
  }
  const mastered = id => (state.mastery[id] || 0) >= MASTERY;
  function canCraft(r) {
    return Object.entries(r.inputs).every(([k, n]) => have(k) >= n) && Object.entries(r.catalyst || {}).every(([k, n]) => have(k) >= n);
  }
  function benchPage() {
    const list = D.RECIPE_GROUPS.map(g => '<div class="rc-group"><h4>' + g + '</h4>' + D.RECIPES.filter(r => r.group === g).map(r => {
      const out = Object.keys(r.out)[0], ok = canCraft(r);
      return '<button type="button" class="rc-item' + (ui.recipe === r.id ? ' sel' : '') + (ok ? ' ok' : '') + '" data-station="recipe" data-value="' + r.id + '">' + icon(r.id === 'battery' ? 'battery' : out, 28) + '<span>' + (r.id === 'battery' ? '拆解旧电池' : D.ITEMS[out].name) + '</span>' + (r.secret ? '<i class="star secret" title="加密配方">加密</i>' : mastered(r.id) ? '<i class="star" title="已掌握">★</i>' : '') + '</button>';
    }).join('') + '</div>').join('');
    const r = D.RECIPE[ui.recipe] || D.RECIPES[0];
    const intro = !state.manualSeen ? '<div class="manual-tip"><b>实验手册怎么用：</b>① 在左边选一个配方 → ② 看“原理”和“例题” → ③ 做“练习”（数字每次都不一样）→ ④ 答对了就能合成。同一个配方答对 ' + MASTERY + ' 次就算掌握，以后不用再做题。' + btn('知道了', 'manual-ok', '', { small: true }) + '</div>' : '';
    return intro + '<div class="bench-layout">' + '<nav class="rc-list">' + list + '</nav><div class="rc-detail">' + recipeDetail(r) + '</div></div>';
  }
  function recipeDetail(r) {
    const outs = Object.entries(r.out);
    const main = outs[0][0];
    const head = '<div class="rc-head">' + icon(r.id === 'battery' ? 'battery' : main, 72, 'big') + '<div><h3>' + (r.id === 'battery' ? '拆解旧电池' : D.ITEMS[main].name + ' × ' + outs[0][1]) + '</h3>' +
      '<p class="muted">' + (r.id === 'battery' ? '得到：' + outs.map(([k, n]) => D.ITEMS[k].name + ' × ' + n).join('、') : esc(D.EFFECT[main] || D.ITEMS[main].life)) + '</p></div></div>';
    const inputs = '<div class="rc-inputs">' + Object.entries(r.inputs).map(([k, n]) => '<div class="rc-in' + (have(k) >= n ? '' : ' short') + '">' + icon(k, 40) + '<b>' + D.ITEMS[k].name + '</b><small>' + D.ITEMS[k].formula + '</small><span>需要 ' + n + ' · 有 ' + have(k) + '</span></div>').join('') +
      Object.entries(r.catalyst || {}).map(([k, n]) => '<div class="rc-in cat' + (have(k) >= n ? '' : ' short') + '">' + icon(k, 40) + '<b>' + D.ITEMS[k].name + '</b><small>催化剂 · 不消耗</small><span>需要在场 · 有 ' + have(k) + '</span></div>').join('') + '</div>';
    if (r.secret) {
      return head + inputs + card('工艺保密', '<p>这是军方的加密配方卡。插进合成台（基地工作台，或行动中按 F 打开的背包便携合成台）就会自动生产，制作方法不公开，游戏里也不显示。</p>' +
        '<p class="muted">每张“爆炸配方”只能用一次，可以换 1 颗破片手雷或 1 块爆破炸药。它们藏在巡逻队长、军营保险箱和弹药箱里。</p>') +
        '<div class="dialog-actions">' + btn('生产 1 个', 'craft', r.id, { primary: true, disabled: !canCraft(r) }) + (!canCraft(r) ? '<span class="muted">没有爆炸配方。</span>' : '') + '</div>';
    }
    const science = card('原理', '<p>' + esc(r.principle) + '</p><div class="equation">' + esc(r.equation) + '</div>') +
      card('和生活的联系', '<p>' + esc(r.life) + '</p>') + (r.safety ? card('', '<p class="safety">' + esc(r.safety) + '</p>', 'warn') : '');
    if (r.noQuiz) {
      return head + inputs + science + '<div class="dialog-actions">' + btn('拆解 1 节', 'craft', r.id, { primary: true, disabled: !canCraft(r) }) + '</div>';
    }
    const ex = r.example;
    const exampleHtml = card('例题', '<p class="q">' + esc(ex.q) + '</p>' + (ui.showExample[r.id] ? '<ol class="steps">' + ex.steps.map(s => '<li>' + esc(s) + '</li>').join('') + '</ol><p><b>答案：</b>' + esc(ex.a) + '</p>' : btn('看解题步骤', 'show-example', r.id, { small: true })));
    const e = exerciseFor(r), fb = ui.feedback[r.id];
    let answer;
    if (e.choices) answer = '<div class="choices">' + e.choices.map((c, i) => btn(esc(c), 'answer', r.id + ':' + i, { small: true, primary: ui.answer[r.id] === i })).join('') + '</div>';
    else answer = '<div class="answer-row"><input type="number" step="any" inputmode="decimal" id="ans-' + r.id + '" placeholder="输入数字" value="' + esc(ui.answer[r.id] ?? '') + '"><span class="unit">' + esc(e.unit || '') + '</span>' + btn('提交', 'submit', r.id, { primary: true }) + '</div>';
    const feedback = fb ? '<div class="feedback ' + (fb.ok ? 'ok' : 'bad') + '">' + (fb.ok ? '✔ 答对了！' + (mastered(r.id) ? '这个配方你已经掌握了。' : '现在可以合成一次。') : '✘ 不对，再想想。') + (fb.steps ? '<ol class="steps">' + fb.steps.map(s => '<li>' + esc(s) + '</li>').join('') + '</ol>' : '') + '</div>' : '';
    const m = state.mastery[r.id] || 0;
    const exercise = card('练习 · 熟练度 ' + Math.min(m, MASTERY) + ' / ' + MASTERY + (mastered(r.id) ? ' ★ 已掌握' : ''), '<p class="q">' + esc(e.q) + '</p>' + answer + feedback + (fb && !fb.ok ? btn('换一道题', 'new-ex', r.id, { small: true }) : ''));
    const unlocked = ui.unlocked[r.id] || mastered(r.id);
    const craft = '<div class="dialog-actions">' + btn(unlocked ? '合成' : '先答对练习题才能合成', 'craft', r.id, { primary: true, disabled: !unlocked || !canCraft(r) }) +
      (!canCraft(r) ? '<span class="muted">材料不够：去溪谷里找吧。</span>' : '') + '</div>';
    return head + inputs + science + exampleHtml + exercise + craft;
  }
  function checkAnswer(r, value) {
    const e = exerciseFor(r);
    let ok;
    if (e.choices) ok = value === e.answer;
    else {
      const v = Number(String(value).replace(/[^\d.\-eE]/g, ''));
      const tol = e.tolerance ?? Math.max(.011 * Math.abs(e.answer), .006);
      ok = Number.isFinite(v) && String(value).trim() !== '' && Math.abs(v - e.answer) <= tol;
    }
    ui.feedback[r.id] = { ok, steps: ok ? e.steps : null };
    if (ok) {
      ui.unlocked[r.id] = true;
      state.mastery[r.id] = (state.mastery[r.id] || 0) + 1;
      if (state.mastery[r.id] === MASTERY) hooks?.notify?.('★ 掌握了「' + D.ITEMS[Object.keys(r.out)[0]].name + '」的配方，以后合成不用再做题');
      hooks?.sound?.('correct');
    } else { ui.feedback[r.id].steps = null; ui.wrong = (ui.wrong || 0) + 1; hooks?.sound?.('wrong'); if (ui.wrong >= 2) { ui.feedback[r.id].steps = e.steps; ui.wrong = 0; } }
  }

  /* ---------- 队友 ---------- */
  function crewPage() {
    const g = state.crew.gear;
    return card('林栎 · 溪谷外勤员', note('不用招募，每次出发前自己决定带不带他。他会跟着你行动；看到敌人第一时间报点，然后开火掩护；你倒地时会跑过来救你。') +
      '<div class="seg">' + btn('带他出发', state.crew.assigned ? 'noop' : 'assign', '', { small: true, primary: state.crew.assigned }) + btn('不带他，我一个人去', state.crew.assigned ? 'assign' : 'noop', '', { small: true, primary: !state.crew.assigned }) + '</div>' + row('头盔耐久', armorText(g, 'helmet')) + row('护甲耐久', armorText(g, 'vest')) + btn('去维修', 'open', 'armor') +
      note('行动中靠近林栎按 E（或 V）可以打开他的背包；按 T 让他跟随或原地待命（跟着你时你蹲他也蹲、你趴他也趴）。')) + bringBlock('ally') + note('队友带的东西从仓库里扣；成功一起撤离的话，剩下的会还回仓库。');
  }

  /* ---------- 记录 ---------- */
  function recordsPage() {
    const st = card('行动统计', row('出勤', state.runs + ' 局') + row('成功撤离', state.wins + ' 次') + row('撤离率', (state.runs ? Math.round(state.wins / state.runs * 100) : 0) + '%') + row('掌握的配方', Object.keys(state.mastery).filter(mastered).length + ' / ' + D.RECIPES.filter(r => !r.noQuiz).length) + row('新手训练', state.tutorialDone ? '已完成' : btn('开始训练', 'tutorial', '', { small: true })));
    if (!state.history.length) return st + card('最近记录', note('完成第一次行动后，这里会记录撤离方式、战利品和估值。'));
    return st + state.history.slice(0, 8).map(h => card(h.won ? '成功撤离' : '未能撤离', row('撤离方式', h.method === 'flare' ? '信号弹接应' : h.method === 'paid' ? '材料接应' : '—') + row('搜箱 / 击倒', int(h.opened) + ' / ' + int(h.kills)) + row('带出估值', int(h.value) + ' 券') +
      (h.reason ? row('结果', esc(h.reason)) : '') + '<div class="mini-items">' + Object.entries(h.bag || {}).filter(([k, n]) => n > 0 && D.ITEMS[k]).map(([k, n]) => icon(k, 24) + '×' + n).join(' ') + '</div>')).join('');
  }

  const RENDER = { loadout: loadoutPage, armor: armorPage, workbench: benchPage, warehouse: warehousePage, crew: crewPage, records: recordsPage };
  function show(tab) {
    if (!own(TABS, tab) || !hooks) return;
    state = load();
    activeTab = tab;
    hooks.openPanel(TABS[tab], RENDER[tab](), 'station', ['workbench', 'warehouse', 'loadout', 'crew', 'armor'].includes(tab));
  }

  /* ---------- 点击 ---------- */
  function onClick(ev) {
    const hit = ev.target.closest?.('[data-station]');
    if (!hit || hit.disabled || !hooks) return;
    const act = hit.dataset.station, val = hit.dataset.value;
    if (act === 'open') { show(val); return; }
    if (act === 'tutorial') { hooks.start?.('tutorial'); return; }
    if (act === 'launch') { hooks.start?.('raid'); return; }
    state = load();
    if (state.active) { hooks.notify('外勤行动进行中，不能调整据点物资。'); return; }
    let msg = '', keepScroll = true;
    switch (act) {
      case 'bring': {
        const [who, id, d] = val.split(':'), cfg = who === 'ally' ? state.crew.bring : state.bring;
        if (!D.ITEMS[id]) return;
        const inRig = RIG_ORDER.includes(id), basic = basicFor(who);
        const cur = inRig ? rigPlan(cfg, basic, capFor(who)).alloc[id] : Math.min(cfg[id] || 0, have(id));
        let next = Math.max(0, Math.min(have(id), cur + Number(d)));
        if (LIMIT[id]) next = Math.min(next, LIMIT[id]);
        cfg[id] = next;
        if (inRig) cfg[id] = rigPlan(cfg, basic, capFor(who)).alloc[id];
        break;
      }
      case 'ammo-type': if (D.AMMO[val]) state.ammoType = val; break;
      case 'ally-ammo': if (D.AMMO[val]) state.crew.ammoType = val; break;
      case 'assign': if (state.crew.hired) state.crew.assigned = !state.crew.assigned; break;
      case 'hire': if (state.crew.hired || state.credits < HIRE) return; state.credits -= HIRE; state.crew.hired = state.crew.assigned = true; msg = '林栎加入了外勤队'; break;
      case 'repair': {
        const [who, part] = val.split(':'), g = who === 'ally' ? state.crew.gear : state.gear;
        if (!AMAX[part]) return;
        const miss = AMAX[part] - (g[part][0] || 0); if (miss <= 0) return;
        const got = usePts('armorkit', miss); if (got <= 0) return;
        g[part][0] = Math.min(AMAX[part], (g[part][0] || 0) + got);
        msg = (part === 'helmet' ? '头盔' : '护甲') + '修好了 ' + Math.round(got) + ' 点 · 维修包还剩 ' + Math.floor(kitTotal('armorkit')) + ' 点'; hooks.sound?.('craft'); break;
      }
      case 'repair-shield': {
        const max = D.SHIELD.window, g = state.gear.shield;
        const miss = max - (g[0] || 0); if (miss <= 0) return;
        const got = usePts('glasskit', miss); if (got <= 0) return;
        g[0] = Math.min(max, (g[0] || 0) + got);
        msg = '换上了新的聚碳酸酯窗片，观察窗修好了 ' + Math.round(got) + ' 点 · 修复包还剩 ' + Math.floor(kitTotal('glasskit')) + ' 点'; hooks.sound?.('craft'); break;
      }
      case 'shield-bring': state.shieldBring = !state.shieldBring; msg = state.shieldBring ? '这次带上盾牌' : '这次不带盾牌'; break;
      case 'wh-cat': if (D.CATS[val]) { ui.whCat = val; ui.item = null; } break;
      case 'wh-item': ui.item = val || null; keepScroll = false; break;
      case 'sell': {
        const it = D.ITEMS[val]; if (!it || !it.value || !take(val, 1)) return;
        state.credits += it.value; msg = '卖出 1 件' + it.name + ' · +' + it.value + ' 券'; break;
      }
      case 'recipe': if (D.RECIPE[val]) { ui.recipe = val; if (activeTab !== 'workbench') { save(); show('workbench'); return; } } break;
      case 'manual-ok': state.manualSeen = true; break;
      case 'show-example': ui.showExample[val] = true; break;
      case 'new-ex': ui.exercise[val] = null; ui.feedback[val] = null; ui.answer[val] = undefined; break;
      case 'answer': {
        const [rid, i] = val.split(':'), r = D.RECIPE[rid]; if (!r) return;
        ui.answer[rid] = +i; checkAnswer(r, +i); break;
      }
      case 'submit': {
        const r = D.RECIPE[val]; if (!r) return;
        const input = document.getElementById('ans-' + val);
        ui.answer[val] = input ? input.value : '';
        checkAnswer(r, ui.answer[val]); break;
      }
      case 'craft': {
        const r = D.RECIPE[val]; if (!r || !canCraft(r)) return;
        if (!r.noQuiz && !ui.unlocked[val] && !mastered(val)) return;
        for (const [k, n] of Object.entries(r.inputs)) take(k, n);
        for (const [k, n] of Object.entries(r.out)) add(k, n);
        if (!r.noQuiz) { ui.unlocked[val] = false; ui.exercise[val] = null; ui.feedback[val] = null; ui.answer[val] = undefined; ui.showExample[val] = false; }
        msg = '合成完成：' + Object.entries(r.out).map(([k, n]) => D.ITEMS[k].name + ' × ' + n).join('、');
        hooks.sound?.('craft');
        break;
      }
      default: return;
    }
    save();
    hooks.refresh?.();
    if (activeTab) { const body = document.getElementById('panel-body'), top = body ? body.scrollTop : 0; show(activeTab); if (keepScroll && body) body.scrollTop = top; }
    if (msg) hooks.notify?.(msg);
  }

  /* ---------- 出发与结算 ---------- */
  function kitFrom(cfg, ammoType, gear, includeTools, basic = 0, cap = D.CAP.rig) {
    const pick = (id, max = 1e9) => { const n = Math.min(cfg[id] || 0, have(id), max); take(id, n); return n; };
    const kit = { ammo: {}, throws: {}, meds: {}, tools: {}, keys: {}, wear: {}, ammoType, armor: clone(gear) };
    const plan = rigPlan(cfg, basic, cap);
    const takeRig = id => { const n = plan.alloc[id] || 0; take(id, n); return n; };
    for (const t of D.AMMO_ORDER) kit.ammo[t] = takeRig(D.AMMO[t].item);
    for (const t of D.THROW_ORDER) kit.throws[t] = takeRig(t);
    for (const m of D.MED_ORDER) { if (DUR[m]) { kit.wear[m] = takeKits(m, plan.alloc[m] || 0); kit.meds[m] = kit.wear[m].length; } else kit.meds[m] = takeRig(m); }
    if (includeTools) {
      for (const t of ['thermite', 'c4', 'oxygen', 'gasmask', 'blueprint']) kit.tools[t] = pick(t, LIMIT[t]);
      for (const k of ['card_lab', 'card_pump']) kit.keys[k] = pick(k, 1) > 0;
      kit.tankAir = state.tankAir; state.tankAir = 0;
    }
    return kit;
  }
  function launch(mode = 'raid') {
    state = load();
    if (state.active && Date.now() - state.active.started > 32 * 60000) forfeit();
    if (state.active) { hooks?.notify?.('已经有一局外勤正在进行。'); return null; }
    const runId = uid();
    let kit;
    if (mode === 'tutorial') {
      // 训练：林栎当教官，每样道具发一份练习用
      kit = { runId, mode, mastery: clone(state.mastery),
        player: { ammo: { normal: 60, incendiary: 20, freeze: 20 }, ammoType: 'normal', throws: { frag: 1, smoke: 1, flashbang: 1, molotov: 1 }, meds: { electrolyte: 1, energy: 1, medkit: 1, adrenaline: 1, armorkit: 1, glasskit: 1 }, tools: { gasmask: 1, oxygen: 1 }, keys: {}, armor: { helmet: [AMAX.helmet], vest: [AMAX.vest] }, flare: 0, shield: { window: D.SHIELD.window, strobe: true } },
        ally: { name: '林栎', ammo: { normal: 60 }, ammoType: 'normal', throws: {}, meds: {}, tools: { gasmask: 1, oxygen: 1 }, keys: {}, armor: { helmet: [AMAX.helmet], vest: [AMAX.vest] } } };
    } else {
      const player = kitFrom(state.bring, state.ammoType, state.gear, true, BASIC_AMMO);
      player.flare = 1;
      // 盾牌：选了带、而且没被打烂才带；仓库里有频闪灯就装在盾牌上
      player.shield = state.shieldBring ? { window: state.gear.shield[0], strobe: have('strobe') > 0 } : null;   // 观察窗碎了也能带，只是窗口那里挡不住
      player.ammo.normal += BASIC_AMMO; player.basicAmmo = BASIC_AMMO;
      let ally = null;
      if (state.crew.hired && state.crew.assigned) { ally = kitFrom(state.crew.bring, state.crew.ammoType, state.crew.gear, false, 0, D.CAP.allyRig); ally.name = '林栎'; }
      kit = { runId, mode, player, ally, mastery: clone(state.mastery) };
    }
    state.active = { owner: tabId, started: Date.now(), runId, mode, kit: clone(kit) };
    activeTab = null;
    save(); hooks?.refresh?.();
    return kit;
  }
  function returnKit(k) {
    if (!k) return;
    for (const t of D.AMMO_ORDER) add(D.AMMO[t].item, int(k.ammo?.[t]));
    for (const t of D.THROW_ORDER) add(t, int(k.throws?.[t]));
    for (const m of D.MED_ORDER) { if (DUR[m]) addKits(m, Array.isArray(k.wear?.[m]) ? k.wear[m].slice(0, int(k.meds?.[m])) : Array(int(k.meds?.[m])).fill(DUR[m])); else add(m, int(k.meds?.[m])); }
    for (const t of ['thermite', 'c4', 'oxygen', 'gasmask', 'blueprint']) add(t, int(k.tools?.[t]));
    for (const [id, n] of Object.entries(k.bag || {})) if (D.ITEMS[id]) add(id, int(n));
    for (const c of ['card_lab', 'card_pump']) if (k.keys?.[c]) add(c, 1);
  }
  const gearBack = (target, armor) => { if (!armor) return; for (const part of ['helmet', 'vest']) target[part] = [Math.min(AMAX[part], Math.max(0, +(armor[part]?.[0]) || 0))]; };
  function finish(result) {
    state = load();
    const run = state.active;
    if (!run || run.owner !== tabId || (result.runId && result.runId !== run.runId)) return null;
    state.active = null;
    if (run.mode === 'tutorial') {
      const first = !state.tutorialDone;
      if (result.won) {
        state.tutorialDone = true;
        if (first) { for (const [k, n] of Object.entries({ salt: 2, water: 4, ethanol: 1, sugar: 1, caffeine: 1, electrolyte: 1, energy: 1 })) add(k, n); }
      }
      save(); hooks?.refresh?.();
      return { tutorial: true, won: result.won, first, reward: first && result.won };
    }
    const p = result.player || {}, a = result.ally;
    let value = 0;
    const bag = {};
    if (result.won) {
      if (p.ammo) p.ammo.normal = Math.max(0, int(p.ammo.normal) - int(run.kit?.player?.basicAmmo));
      returnKit(p);
      for (const [k, n] of Object.entries(p.bag || {})) bag[k] = (bag[k] || 0) + int(n);
      state.tankAir = Math.min(120, int(p.tankAir));
      if (a && a.extracted) { returnKit(a); for (const [k, n] of Object.entries(a.bag || {})) bag[k] = (bag[k] || 0) + int(n); }
      value = D.valueOf(bag);
      state.wins++;
    }
    gearBack(state.gear, p.armor);
    if (p.shield) state.gear.shield = [Math.min(D.SHIELD.window, Math.max(0, +p.shield.window || 0))];   // 观察窗的损耗保留
    if (a && state.crew.hired) gearBack(state.crew.gear, a.armor);
    state.runs++;
    const st = result.stats || {};
    const entry = { won: !!result.won, method: ['flare', 'paid'].includes(st.method) ? st.method : null, value, bag, opened: int(st.opened), kills: int(st.kills), elapsed: int(st.elapsed), reason: String(result.reason || '').slice(0, 40), allyOut: !!a?.extracted, at: Date.now() };
    state.history.unshift(entry); state.history = state.history.slice(0, 24);
    save(); hooks?.refresh?.();
    return clone(entry);
  }
  function forfeit() {
    if (state.active?.mode !== 'tutorial') {
      state.runs++;
      state.history.unshift({ won: false, method: null, value: 0, bag: {}, opened: 0, kills: 0, reason: '页面关闭，行动中断' });
      state.history = state.history.slice(0, 24);
    }
    state.active = null; save();
  }
  function init(cb) {
    hooks = cb;
    if (initialized) return;
    initialized = true;
    state = load();
    if (state.active && Date.now() - state.active.started > 32 * 60000) forfeit();
    window.addEventListener('pagehide', e => { if (e.persisted) return; state = load(); if (state.active?.owner === tabId) forfeit(); });
    document.addEventListener('click', onClick);
    document.addEventListener('keydown', e => { if (e.key === 'Enter' && e.target?.id?.startsWith('ans-')) { e.preventDefault(); const id = e.target.id.slice(4); onClick({ target: { closest: () => ({ dataset: { station: 'submit', value: id }, disabled: false }) } }); } });
    window.addEventListener('storage', e => { if (e.key === STORAGE_KEY) { state = load(); hooks.refresh?.(); } });
  }
  function summary() {
    if (!state) state = load();
    const mat = Object.entries(state.stock).filter(([k]) => D.ITEMS[k]?.cat === 'material').reduce((s, [, n]) => s + n, 0);
    return { runs: state.runs, wins: state.wins, credits: state.credits, materials: mat, crew: state.crew.assigned, hired: state.crew.hired, tutorialDone: state.tutorialDone, mastered: Object.keys(state.mastery).filter(mastered).length };
  }
  // 野外便携合成台答对练习题时调用：熟练度在行动中也会保存
  function recordMastery(id) {
    const r = D.RECIPE[id];
    if (!r || r.noQuiz) return;
    state = load();
    state.mastery[id] = (state.mastery[id] || 0) + 1;
    save();
    if (state.mastery[id] === MASTERY) hooks?.notify?.('★ 掌握了「' + D.ITEMS[Object.keys(r.out)[0]].name + '」的配方，以后合成不用再做题');
  }
  window.Station = { init, show, launch, finish, summary, recordMastery };
})();
