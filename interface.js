/* 战地化学 Combat Chemistry · 界面：页面切换、面板、HUD、行动内菜单、地图、音效和结算。 */
(() => {
  'use strict';
  const D = window.GameData, P = window.Pixel;
  const $ = id => document.getElementById(id);
  const panel = $('panel');
  let mission = null, panelMode = '', toastTimer = 0, calloutTimer = 0, audio = null, soundOn = true, lastHud = null;
  try { soundOn = localStorage.getItem('creek.sound') !== 'off'; } catch {}
  const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
  const timeText = s => Math.floor(s / 60).toString().padStart(2, '0') + ':' + (s % 60).toString().padStart(2, '0');
  const icon = (id, size = 32) => P.iconImg(id, size * 1.2);
  // HUD 整体按 --ui 放大；HUD 里的图标先换算，放大后仍是整数倍像素
  const hudIcon = (id, size = 30) => P.iconImg(id, size * 1.1, '', window.UI_SCALE || 1);
  function uiScale() { const s = Math.min(innerWidth / 800, innerHeight / 560); return Math.round(Math.max(1.15, Math.min(1.6, s)) * 20) / 20; }
  function applyUi() {
    const s = uiScale(), changed = s !== window.UI_SCALE;
    window.UI_SCALE = s; document.documentElement.style.setProperty('--ui', String(s));
    const mm = $('minimap'), d = Math.min(2, window.devicePixelRatio || 1), mw = Math.round(200 * s * d), mh = Math.round(150 * s * d);
    if (mm && (mm.width !== mw || mm.height !== mh)) { mm.width = mw; mm.height = mh; }
    if (changed && mission) buildHotbar();
  }
  window.addEventListener('resize', applyUi);

  /* ---------- 音效（全部用 WebAudio 合成） ---------- */
  let noiseBuf = null;
  function ac() {
    if (!soundOn) return null;
    try {
      audio ??= new (window.AudioContext || window.webkitAudioContext)();
      if (audio.state !== 'running') audio.resume().catch(() => {});
      if (!noiseBuf) { noiseBuf = audio.createBuffer(1, audio.sampleRate, audio.sampleRate); const d = noiseBuf.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1; }
      return audio;
    } catch { return null; }
  }
  // 被闪光震撼弹震到：耳鸣，其他声音一下子变得很小，最后一秒慢慢恢复
  let deafUntil = 0;
  function deafK(a, delay = 0) {
    const left = deafUntil - (a.currentTime + delay);
    return left <= 0 ? 1 : left > 1.2 ? .1 : .1 + (1 - left / 1.2) * .9;
  }
  function deafen(sec) {
    const a = ac(); if (!a) return;
    const t = a.currentTime, o = a.createOscillator(), g = a.createGain();
    deafUntil = Math.max(deafUntil, t + sec);
    o.type = 'sine'; o.frequency.setValueAtTime(3800, t + .15); o.frequency.linearRampToValueAtTime(3500, t + sec);
    g.gain.setValueAtTime(.0001, t + .15); g.gain.exponentialRampToValueAtTime(.022, t + .3); g.gain.exponentialRampToValueAtTime(.0005, t + sec);
    o.connect(g); g.connect(a.destination); o.start(t + .15); o.stop(t + sec + .05);
  }
  function tone(f, dur = .08, type = 'triangle', gain = .035, delay = 0, slide = .65) {
    const a = ac(); if (!a) return;
    gain *= deafK(a, delay);
    const t = a.currentTime + delay, o = a.createOscillator(), g = a.createGain();
    o.type = type; o.frequency.setValueAtTime(f, t); o.frequency.exponentialRampToValueAtTime(Math.max(20, f * slide), t + dur);
    g.gain.setValueAtTime(gain, t); g.gain.exponentialRampToValueAtTime(.0005, t + dur);
    o.connect(g); g.connect(a.destination); o.start(t); o.stop(t + dur + .02);
  }
  function noise(dur = .1, freq = 1500, gain = .06, type = 'bandpass', delay = 0) {
    const a = ac(); if (!a) return;
    gain *= deafK(a, delay);
    const t = a.currentTime + delay, s = a.createBufferSource(), f = a.createBiquadFilter(), g = a.createGain();
    s.buffer = noiseBuf; f.type = type; f.frequency.value = freq; f.Q.value = .8;
    g.gain.setValueAtTime(gain, t); g.gain.exponentialRampToValueAtTime(.0005, t + dur);
    s.connect(f); f.connect(g); g.connect(a.destination); s.start(t, Math.random() * .5); s.stop(t + dur + .02);
  }
  const SFX = {
    shot: t => { noise(.07, t === 'freeze' ? 2600 : t === 'incendiary' ? 900 : 1500, .08); tone(t === 'freeze' ? 900 : t === 'incendiary' ? 150 : 110, .06, 'square', .025); },
    shotSup: () => { noise(.05, 3200, .035, 'highpass'); tone(170, .04, 'sine', .018); },   // 装了消音器：“噗”的一声
    stab: () => { noise(.06, 700, .06, 'lowpass'); tone(120, .06, 'sine', .045, 0, .7); },   // 匕首扎进去
    enemyShot: v => noise(.06, 1100, .05 * (.25 + (v || 0))),
    reload: () => { tone(520, .04, 'square', .025); tone(380, .05, 'square', .025, .14); tone(700, .04, 'square', .025, .3); },
    empty: () => tone(200, .05, 'square', .03),
    click: () => { tone(2600, .02, 'square', .06, 0, 1); noise(.02, 4000, .05); },
    pinset: () => { tone(880, .07, 'triangle', .05, 0, 1); tone(1320, .1, 'triangle', .05, .07, 1); },
    lockreset: () => { tone(220, .2, 'sawtooth', .05); noise(.15, 500, .06); },
    pickmiss: () => tone(320, .05, 'square', .03),
    pickstart: () => tone(600, .05, 'triangle', .03),
    unlock: () => { tone(660, .08, 'triangle', .05, 0, 1); tone(990, .08, 'triangle', .05, .08, 1); tone(1320, .14, 'triangle', .05, .16, 1); },
    shieldHit: w => { tone(w ? 2400 : 1500, .05, 'square', .03, 0, .8); noise(.06, w ? 5200 : 3000, .04, 'highpass'); },
    strobe: () => { for (let i = 0; i < 12; i++) tone(3000, .02, 'square', .018, i * .1, 1); },
    bang: n => { const k = .4 + (n || 0); noise(.18, 2600, .3 * k, 'bandpass'); noise(.7, 380, .2 * k, 'lowpass'); tone(95, .3, 'square', .07 * k, 0, .5); },
    explode: n => { noise(.8, 300, .22 * (.35 + (n || 0)), 'lowpass'); tone(70, .5, 'sine', .12 * (.3 + (n || 0))); },
    throw: () => noise(.1, 2400, .04), clink: () => tone(1900, .04, 'triangle', .03, 0, 1),
    glass: () => { noise(.25, 5200, .08, 'highpass'); tone(2400, .08, 'triangle', .02); },
    hiss: () => noise(.9, 3200, .035), freeze: () => { noise(.6, 5000, .05, 'highpass'); tone(1200, .4, 'sine', .03, 0, .3); },
    ignite: () => noise(.35, 700, .05), hurt: () => tone(95, .1, 'square', .04),
    heal: () => { tone(660, .1, 'sine', .04, 0, 1); tone(880, .12, 'sine', .04, .1, 1); }, drink: () => { noise(.25, 900, .04); tone(500, .1, 'sine', .03, .2, 1.4); },
    roll: () => noise(.15, 600, .05), pickup: () => tone(740, .05, 'triangle', .035, 0, 1.2), open: () => tone(300, .06, 'triangle', .03),
    rummage: () => { noise(.12, 1500, .035); noise(.12, 1100, .03, 'bandpass', .14); },
    door: () => tone(240, .35, 'sawtooth', .03, 0, 1.6), denied: () => { tone(170, .1, 'square', .035); tone(150, .12, 'square', .035, .1); },
    splash: () => noise(.5, 1800, .09), beep: () => tone(1600, .05, 'square', .035, 0, 1), fuse: () => noise(.3, 4500, .03, 'highpass'),
    thermite: () => noise(1.4, 3500, .05, 'highpass'), callout: () => { tone(988, .07, 'triangle', .05, 0, 1); tone(1318, .1, 'triangle', .05, .08, 1); },
    radio: () => { noise(.3, 2000, .03); tone(700, .1, 'square', .02, .3, 1); }, heli: () => { for (let i = 0; i < 6; i++) noise(.08, 200, .08, 'lowpass', i * .1); },
    step: () => { tone(660, .08, 'triangle', .04, 0, 1); tone(990, .1, 'triangle', .04, .08, 1); },
    correct: () => { tone(784, .08, 'triangle', .04, 0, 1); tone(1046, .12, 'triangle', .04, .09, 1); }, wrong: () => tone(220, .18, 'square', .03),
    craft: () => { noise(.12, 2500, .04); tone(523, .08, 'triangle', .04, .1, 1); tone(784, .12, 'triangle', .04, .2, 1); },
    down: () => tone(200, .5, 'sawtooth', .04, 0, .4), pant: () => { noise(.2, 900, .03); noise(.2, 900, .03, 'bandpass', .35); },
    unload: () => { for (let i = 0; i < 3; i++) tone(900 - i * 120, .03, 'square', .025, i * .06, 1); noise(.08, 3000, .02, 'bandpass', .2); },
    swing: () => noise(.08, 1600, .05, 'bandpass'), swish: () => noise(.05, 2600, .025, 'bandpass'), thump: () => { tone(85, .14, 'sine', .09, 0, .5); noise(.1, 380, .08, 'lowpass'); },
    voice: v => {   // 语音指令：用浏览器自带的朗读把这句话念出来（关掉音效就不念）
      if (!soundOn || !window.speechSynthesis || !v?.text) return;
      const u = new SpeechSynthesisUtterance(v.text); u.lang = 'zh-CN'; u.rate = 1.15; u.pitch = v.pitch ?? 1; u.volume = .9;
      speechSynthesis.speak(u);
    },
    shout: v => { const g = .25 + (v || 0); noise(.22, 700, .05 * g); tone(260, .16, 'sawtooth', .025 * g, 0, 1.25); tone(330, .14, 'sawtooth', .02 * g, .16, .9); },
  };
  const sound = (n, a) => { try { SFX[n]?.(a); } catch {} };
  function settings() {
    const easy = D.quizLevel() === 'easy';
    openPanel('设置', '<h3>合成前的练习题</h3><p>每个配方都要先答对一道练习题才能合成；同一个配方答对 3 次就算“掌握”，以后直接合成。<b>没有跳过做题的选项</b>——老师、开发者测试也一样要做题。</p>' +
      '<div class="dialog-actions"><button data-do="quiz:normal"' + (easy ? '' : ' class="primary"') + '>标准：自己算出数字填进去</button><button data-do="quiz:easy"' + (easy ? ' class="primary"' : '') + '>简单：三个答案选一个</button></div>' +
      '<p class="muted">当前：' + (easy ? '简单（三选一）' : '标准（自己算）') + '。切换后，新出的题按新难度出。</p><div class="dialog-actions"><button data-do="dismiss">关闭</button></div>', 'help', true);
  }
  function updateSound() { $('sound').textContent = soundOn ? '♫' : '♩'; $('sound').setAttribute('aria-pressed', String(soundOn)); $('sound').title = soundOn ? '关闭游戏音效' : '开启游戏音效'; }

  /* ---------- 面板与提示 ---------- */
  function notify(msg) {
    const t = $('toast'); (panel.open ? panel : document.body).append(t);
    t.textContent = msg; t.hidden = false;
    clearTimeout(toastTimer); toastTimer = setTimeout(() => t.hidden = true, 2800);
  }
  function callout(text) {
    const c = $('callout'); c.textContent = text; c.hidden = false;
    clearTimeout(calloutTimer); calloutTimer = setTimeout(() => c.hidden = true, 3200);
  }
  function closePanel(resume = true) {
    if (!panel.open) return;
    const mode = panelMode;
    panelMode = ''; panel.close(); document.body.append($('toast'));
    panel.classList.remove('wide');
    if (mission && resume) {
      if (mode === 'interaction') mission.menuClosed();
      else mission.setPaused(false);
      $('field').focus({ preventScroll: true });
    }
  }
  function openPanel(title, html, mode = 'station', wide = false) {
    panelMode = mode;
    if (mission && mode !== 'interaction') mission.setPaused(true);
    $('panel-title').textContent = title; $('panel-body').innerHTML = html;
    panel.classList.toggle('wide', !!wide);
    if (!panel.open) panel.showModal();
    if (mode !== 'interaction' || !panel.dataset.keep) $('panel-body').scrollTop = 0;
  }
  function refresh() {
    const s = Station.summary();
    $('save-status').textContent = s.runs ? '本机存档 · 已完成 ' + s.runs + ' 次行动 · 成功撤离 ' + s.wins + ' 次' : '本机存档';
    $('fac-store').textContent = s.materials ? '库存材料 ' + s.materials + ' 件 · 余额 ' + s.credits + ' 券' : '每件物资的样子和化学式';
    $('fac-bench').textContent = s.mastered ? '已掌握 ' + s.mastered + ' 个配方' : '按实验手册配药、做弹药';
    $('fac-crew').textContent = s.crew ? '这次带林栎出发（可以改）' : '这次一个人去（可以改）';
    $('tutorial-button').classList.toggle('pulse', !s.tutorialDone);
    $('tutorial-button').innerHTML = s.tutorialDone ? '新手教程 <span>↻</span>' : '新手教程 <span>★ 先玩这个</span>';
  }
  function showScreen(active) {
    $('home').hidden = active; $('mission').hidden = !active;
    document.body.classList.toggle('in-field', active);
    $('base-status').textContent = active ? '外勤行动中' : '基地在线';
    window.scrollTo(0, 0);
  }

  /* ---------- HUD ---------- */
  /* ---------- 物品小窗：点药品栏 / 投掷物 / 武器，单独弹出这个物品的界面 ---------- */
  let card = null, cardSig = '';
  function closeCard() { card = null; cardSig = ''; const el = $('item-card'); if (el) { el.hidden = true; el.innerHTML = ''; } }
  function toggleCard(c) { if (card && card.kind === c.kind && card.id === c.id) closeCard(); else { card = c; cardSig = ''; renderCard(); } }
  function renderCard() {
    const el = $('item-card'), s = lastHud;
    if (!el) return;
    if (!card || !s || !mission) { el.hidden = true; return; }
    el.hidden = false;
    let sig, html;
    if (card.kind === 'med') {
      const id = card.id, it = D.ITEMS[id], n = s.meds[id] || 0, band = id === 'medkit' && s.bandage, rep = (id === 'armorkit' && s.repair && s.repair !== 'window') || (id === 'glasskit' && s.repair === 'window');
      const wear = (s.wear && s.wear[id]) || [], pts = wear.reduce((a, b) => a + b, 0);
      sig = 'med' + id + n + !!band + rep + Math.floor(pts) + (id === 'armorkit' ? s.helmet + ':' + s.vest : '') + (id === 'glasskit' && s.shield ? 'w' + s.shield.window : '');
      html = '<div class="card-head">' + P.iconImg(id, 56) + '<div><b>' + esc(it.name) + '</b><small>' + esc(it.formula || '') + '</small><span class="card-n">× ' + n + '</span></div><button class="card-x" data-do="card:close" aria-label="关闭">×</button></div>' +
        '<p>' + esc(D.MEDS[id].effect) + '</p>' +
        (wear.length ? '<p class="muted">耐久：' + wear.map(v => v + ' / ' + (D.DUR[id] || 50)).join(' · ') + '（一共 ' + pts + ' 点）</p>' : '') +
        (id === 'armorkit' ? '<p>头盔 <b>' + s.helmet + '</b> / ' + s.armorMax.helmet + ' · 护甲 <b>' + s.vest + '</b> / ' + s.armorMax.vest + '</p>' : '') +
        (id === 'glasskit' ? '<p>' + (s.shield ? '盾牌观察窗 <b>' + s.shield.window + '</b> / ' + D.SHIELD.window + (s.shield.window <= 0 ? '（碎了）' : '') : '这次没带盾牌') + '</p>' : '') +
        (band ? '<div class="card-anim"><span class="bandage-roll"></span><span class="bandage-cross">+</span><div class="card-prog"><i id="card-prog"></i></div></div><p class="muted">正在包扎 · 每秒恢复 20 生命 · 开枪或翻滚会打断</p>' : '') +
        '<div class="card-btns">' + (band ? '<button class="primary" data-do="bandage:cancel">取消包扎</button>' : rep ? '<button class="primary" data-do="med:' + id + '">停止维修</button>' :
          id === 'armorkit' ? '<button data-do="repairpart:helmet"' + (n && s.helmet < s.armorMax.helmet ? '' : ' disabled') + '>修头盔</button><button data-do="repairpart:vest"' + (n && s.vest < s.armorMax.vest ? '' : ' disabled') + '>修护甲</button><button class="primary" data-do="med:armorkit"' + (n ? '' : ' disabled') + '>都修</button>' :
          '<button class="primary" data-do="med:' + id + '"' + (n ? '' : ' disabled') + '>' + (id === 'medkit' ? '开始包扎' : id === 'glasskit' ? '换窗片' : '使用') + '</button>') + '<button data-do="card:close">关闭</button></div>';
    } else if (card.kind === 'throw') {
      const list = D.THROW_ORDER.filter(t => s.throws[t] > 0);
      sig = 'throw' + list.map(t => t + s.throws[t]).join() + s.throwSel;
      html = '<div class="card-head"><div><b>投掷物</b><small>点一种投掷物 = 拉开拉环（燃烧瓶是点燃）→ 按住左键松开保险片，松开左键扔出；保险片没松开前按右键能把拉环插回去，下次还能用</small></div><button class="card-x" data-do="card:close" aria-label="关闭">×</button></div>' +
        (list.length ? '<div class="card-list">' + list.map(t => '<button class="card-item' + (t === s.throwSel ? ' on' : '') + '" data-do="throwmode:' + t + '">' + P.iconImg(t, 40) + '<span><b>' + esc(D.ITEMS[t].name) + ' × ' + s.throws[t] + '</b><small>' + esc(D.EFFECT[t] || '') + '</small></span></button>').join('') + '</div>' : '<p class="muted">没有投掷物了，可以在合成台合成。</p>');
    }
    if (sig !== cardSig) { cardSig = sig; el.innerHTML = html; }
    const pg = $('card-prog'); if (pg && s.bandage) pg.style.width = Math.round(s.bandage.t / s.bandage.dur * 100) + '%';
  }
  function buildHotbar() {
    $('hotbar').innerHTML = D.MED_ORDER.map(m => '<button class="slot" data-do="card:med:' + m + '" title="' + esc('点开' + D.ITEMS[m].name + '：' + D.MEDS[m].effect + '（按 2 打开列表也能用）') + '"><kbd>2</kbd>' + hudIcon(m, 30) + '<b id="med-' + m + '">0</b><small>' + D.ITEMS[m].name + '</small></button>').join('');
  }
  const STATUS = { mask: ['戴着防毒面具', '#9ad0e0'], burn: ['着火', '#ff7a3a'], frozen: ['冻僵', '#8ad8ff'], ammonia: ['氨气·跑不动', '#e8f0f6'], gas: ['氯气中毒', '#c8e070'], chill: ['冷冻减速', '#a8e8ff'], adrenaline: ['肾上腺素·体力不掉', '#ffcf5a'], energy: ['咖啡因·体力不掉', '#7ab8ff'], hydrate: ['补水中', '#6ad8e8'], tremor: ['手抖', '#ffb08a'], dazed: ['耳鸣·手抖', '#f4f0c8'], heal: ['包扎中', '#7ae08a'] };
  function hud(s) {
    lastHud = s;
    $('hp').textContent = s.hp; $('hp-bar').style.width = s.hp + '%';
    $('st').textContent = s.exhausted ? '跑不动' : s.stamina; $('st-bar').style.width = s.stamina + '%';
    $('st-bar').parentElement.classList.toggle('tired', s.exhausted);
    $('helmet').innerHTML = '头盔 <b>' + s.helmet + '</b>'; $('vest').innerHTML = '护甲 <b>' + s.vest + '</b>';
    const sh = $('shield'); sh.hidden = !s.shield;
    if (s.shield) { const S = s.shield; sh.classList.toggle('on', !!S.up || !!S.fixing); sh.innerHTML = '盾牌 · 窗 <b>' + S.window + '</b>' + (S.window <= 0 ? '（碎了）' : '') + (S.fixing ? ' · 换窗片中' : S.carry ? ' · 挎在左臂' : S.up ? (S.mode === 'shield' ? ' · 只拿盾牌' : ' · 盾牌 + M16') : ' · 背着 <kbd>4</kbd>') + (S.strobe && S.up && !S.carry ? ' · 闪光灯 ' + (S.cd > 0 ? S.cd + ' 秒' : S.mode === 'shield' ? '右键 / L' : 'L') : ''); }
    $('helmet').classList.toggle('empty', !s.helmet); $('vest').classList.toggle('empty', !s.vest);
    $('bag').textContent = '背包 ' + s.bagUsed + (s.bagCap === Infinity ? ' 件' : '/' + s.bagCap); $('rig').textContent = '胸挂 ' + s.rigUsed + (s.rigCap === Infinity ? ' 格' : '/' + s.rigCap);
    $('bag').classList.toggle('full', s.bagUsed >= s.bagCap); $('rig').classList.toggle('full', s.rigUsed >= s.rigCap);
    $('status').innerHTML = Object.entries(s.status).filter(([, v]) => v).map(([k]) => '<span style="border-color:' + STATUS[k][1] + ';color:' + STATUS[k][1] + '">' + STATUS[k][0] + '</span>').join('');
    $('clock').textContent = s.tutorial ? '新手训练' : timeText(s.seconds);
    $('clock').classList.toggle('low', !s.tutorial && s.seconds < 300);
    const eb = $('evac-banner'); eb.hidden = !s.evac;
    if (s.evac) eb.textContent = s.evac.arrived ? '直升机已到达 · 回接应区登机' : '直升机 ' + s.evac.remaining + ' 秒后到达';
    $('air').hidden = s.area !== 'water';
    if (s.area === 'water') { $('air-val').textContent = s.air + ' 秒'; $('air-bar').style.width = Math.max(0, s.air / s.airMax * 100) + '%'; $('air').classList.toggle('low', s.air < 10); }
    for (const m of D.MED_ORDER) { const el = $('med-' + m); if (el) { el.textContent = s.meds[m]; el.parentElement.classList.toggle('none', !s.meds[m]); } }
    const A = D.AMMO[s.magType];
    $('weapon').parentElement.classList.toggle('dim', !!s.quickOpen);   // 打开物品 / 武器 / 改装列表时，右下角的武器栏淡下去，别挡住列表
    $('weapon').innerHTML = '<div class="w-top"><span class="ammo-name" style="color:' + A.color + '"><i class="ammo-dot" style="background:' + A.color + '"></i>' + A.name + ((s.runs || []).length > 1 ? ' · 混装' : s.mag && s.ammoType !== s.magType ? ' → ' + D.AMMO[s.ammoType].short : '') + '</span><b class="mag" style="color:' + A.color + '">' + (s.reloading ? '换弹中' : s.mag + '<small> / ' + s.reserve + '</small>') + '</b></div>' +
      '<div class="mag-strip" title="弹匣：左边是最上面（先打出）">' + (s.runs || []).map(r => '<i style="flex:' + r.n + ';background:' + D.AMMO[r.t].color + '"></i>').join('') + (s.mag < 30 ? '<i class="empty" style="flex:' + (30 - s.mag) + '"></i>' : '') + '</div>' +
      '<div class="w-sight"><kbd>4</kbd> ' + (!s.weapon ? 'M16' : s.weapon.mod ? '改装中…' : s.weapon.mode === 'shield' ? '只拿盾牌 · 左键肘击' : s.weapon.mode === 'knife' ? '战术匕首 · 左键刺' : 'M16 · ' + s.weapon.sight + (s.weapon.sup ? ' · 消音' : '') + (s.weapon.laser ? ' · 镭射' : '') + (s.weapon.mode === 'gunShield' ? ' + 盾牌' : '') + (s.weapon.ads ? ' · 开镜中' : ' · 右键开镜')) + ' <kbd>Y</kbd>' + (s.weapon && s.weapon.stance === 'crouch' ? ' · 潜行' : s.weapon && s.weapon.stance === 'prone' ? ' · 趴着' : '') + '</div>' +
      '<div class="w-types">' + D.AMMO_ORDER.map(t => '<span class="' + (t === s.ammoType ? 'on' : '') + '" style="--c:' + D.AMMO[t].color + '">' + D.AMMO[t].short + ' ' + (s.ammo[t] + ((s.inMag || {})[t] || 0)) + '</span>').join('') + '<kbd>Tab</kbd></div>';
    $('throwable').innerHTML = s.throwTotal ? hudIcon(s.throwSel, 30) + '<div><b>' + D.ITEMS[s.throwSel].name + ' × ' + s.throwCount + '</b><small>' + (s.grenade ? (s.grenade.lever ? (s.grenade.t === 'frag' || s.grenade.t === 'flashbang' ? '保险片已松开！' + s.grenade.left.toFixed(1) + (s.grenade.t === 'frag' ? ' 秒后爆炸' : ' 秒后炸响') + ' · 松开左键扔' : '保险片已松开 · 松开左键扔') : (s.grenade.t === 'molotov' ? '已点燃 · 左键扔 · 右键掐灭' : '拉环已拉开 · 按住左键松保险片 · 右键插回')) : 'G 拉环 · 左键扔 · 3 选择（共 ' + s.throwTotal + '）') + '</small></div>' : '<div><b>没有投掷物</b><small>工作台可以合成</small></div>';
    renderCard();
    const al = $('ally-chip'); al.hidden = !s.ally;
    if (s.ally) al.innerHTML = s.ally.down ? s.ally.name + ' · 倒下' : s.ally.name + ' <b>' + s.ally.hp + '</b> · ' + (s.ally.air != null ? '水下 · ' + (s.ally.onTank ? '氧气' : '憋气') + ' ' + s.ally.air + ' 秒' : s.ally.follow ? '跟随' : '待命') + ' <i class="ammo-dot" style="background:' + D.AMMO[s.ally.magType].color + '"></i>';
    const tb = $('tut-box'); tb.hidden = !s.tut;
    if (s.tut) { $('tut-title').textContent = s.tut.title; $('tut-step').textContent = s.tut.i + ' / ' + s.tut.n; $('tut-text').textContent = s.tut.text; }
  }

  /* ---------- 行动内菜单（不暂停游戏） ---------- */
  function menu(spec) {
    let html = spec.intro ? '<p class="menu-intro">' + esc(spec.intro) + '</p>' : '';
    for (const sec of spec.sections || []) {
      if (!sec.rows || !sec.rows.length) continue;
      html += '<section class="menu-sec">' + (sec.title ? '<h4>' + esc(sec.title) + '</h4>' : '');
      for (const r of sec.rows) {
        const input = !r.input ? '' : r.input.type === 'range'
          ? '<span class="range-row"><input type="range" min="' + (r.input.min ?? 1) + '" max="' + (r.input.max ?? 1) + '" step="1" value="' + (r.input.value ?? r.input.max ?? 1) + '" data-field-input="' + esc(r.input.id) + '"><b class="range-val">' + (r.input.value ?? r.input.max ?? 1) + '</b><span class="unit">' + esc(r.input.unit || '') + '</span></span>'
          : '<span class="answer-row"><input type="text" inputmode="decimal" autocomplete="off" data-field-input="' + esc(r.input.id) + '" placeholder="输入数字"><span class="unit">' + esc(r.input.unit) + '</span></span>';
        html += '<div class="item-line">' + (r.icon ? icon(r.icon, 36) : '<span class="no-icon"></span>') + '<div><b>' + esc(r.name) + '</b>' + (r.sub ? '<small>' + esc(r.sub) + '</small>' : '') + '</div>' +
          (input || (r.count != null ? '<span class="qty">× ' + r.count + '</span>' : '<span class="qty"></span>')) +
          '<span class="btns">' + (r.buttons || []).map(b => '<button class="panel-btn small' + (b.primary ? ' primary' : '') + '" data-field="' + esc(b.id) + '"' + (b.withInput ? ' data-with-input="' + esc(b.withInput) + '"' : '') + (b.disabled ? ' disabled' : '') + '>' + esc(b.label) + '</button>').join('') + '</span></div>';
      }
      html += '</section>';
    }
    html += '<div class="dialog-actions">' + (spec.footer || []).map(b => '<button class="panel-btn' + (b.primary ? ' primary' : '') + '" data-field="' + esc(b.id) + '"' + (b.withInput ? ' data-with-input="' + esc(b.withInput) + '"' : '') + (b.disabled ? ' disabled' : '') + '>' + esc(b.label) + '</button>').join('') + '</div>';
    const keep = panel.open && panelMode === 'interaction' && $('panel-title').textContent === spec.title;
    const top = $('panel-body').scrollTop;
    openPanel(spec.title, html, 'interaction', true);
    if (keep) $('panel-body').scrollTop = top;
    const field = $('panel-body').querySelector('[data-field-input]');
    if (field && field.type !== 'range') field.focus();
  }
  function closeMenu() { if (panel.open && panelMode === 'interaction') { panelMode = ''; panel.close(); panel.classList.remove('wide'); document.body.append($('toast')); $('field').focus({ preventScroll: true }); } }

  /* ---------- 开始与结束 ---------- */
  function start(mode = 'raid') {
    if (mission) return;
    if (!window.World || !window.FieldPlay || !window.Station) { notify('游戏文件没有加载完整，请从完整的项目文件夹打开。'); return; }
    closePanel(false);
    const loading = $('loading'); loading.hidden = false;
    setTimeout(() => {
      try { World.build(); } catch (e) { loading.hidden = true; notify('地图生成失败：' + e.message); console.error(e); return; }
      const kit = Station.launch(mode);
      if (!kit) { loading.hidden = true; return; }
      showScreen(true); buildHotbar();
      try {
        mission = FieldPlay.start($('field'), kit, { hud, menu, closeMenu, notice: notify, callout, end, sound, deafen, minimap: $('minimap'), answered: id => Station.recordMastery(id) });
      } catch (e) {
        console.error(e); Station.finish({ won: false, runId: kit.runId, player: {}, stats: { reason: '地图加载失败' } }); showScreen(false);
        notify('地图加载失败：' + e.message);
      }
      loading.hidden = true;
      $('field').focus({ preventScroll: true });
      sound('step');
    }, 40);
  }
  function end(result) {
    closePanel(false); mission = null; closeCard(); showScreen(false);
    const rec = Station.finish(result);
    if (result.mode === 'tutorial') {
      openPanel(result.won ? '训练完成！' : '训练结束', '<p>' + (result.won ? '你已经学会了移动、冲刺与体力、搜箱、喝能量饮料、射击、三种子弹、投掷、翻滚、跳跃翻越、滑铲、飞扑、撬锁、野外合成和治疗。' : '可以随时从行动中心重新开始训练。') + '</p>' +
        (rec?.reward ? '<div class="panel-card"><h3>训练奖励</h3><div class="mini-items">' + ['salt', 'water', 'ethanol', 'sugar', 'caffeine', 'electrolyte', 'energy'].map(k => icon(k, 28)).join(' ') + '</div><p class="muted">食盐 ×2、蒸馏水 ×4、酒精、白砂糖、咖啡因、电解质水和能量饮料已经放进仓库。</p></div>' : '') +
        '<div class="panel-card"><h3>下一步：自己配一瓶电解质水</h3><p>到实验工作台选“电解质水”，先看原理和例题，再做练习题。答对后就能用食盐、白砂糖和蒸馏水合成。</p></div>' +
        '<div class="dialog-actions"><button class="primary" data-station="recipe" data-value="electrolyte">去工作台</button><button data-do="dismiss">回到基地</button></div>', 'results');
      sound(result.won ? 'unlock' : 'down');
      return;
    }
    const st = result.stats || {}, bag = rec?.bag || {};
    const items = Object.entries(bag).filter(([k, n]) => n > 0 && D.ITEMS[k]);
    openPanel(result.won ? '安全撤离' : '行动失败',
      '<p>' + esc(result.won ? '直升机已经返回据点，带出的物资都进了仓库。' : (result.reason || '这次没有撤离出来。') + ' 本局带进去和搜到的东西都丢了，头盔和护甲的损耗保留。') + '</p>' +
      '<div class="panel-card"><div class="panel-row"><span>行动用时</span><strong>' + timeText(Math.floor(st.elapsed || 0)) + '</strong></div><div class="panel-row"><span>搜箱 / 击倒</span><strong>' + (st.opened || 0) + ' / ' + (st.kills || 0) + '</strong></div>' +
      '<div class="panel-row"><span>带出估值</span><strong>' + (rec?.value || 0) + ' 券</strong></div>' + (result.ally ? '<div class="panel-row"><span>林栎</span><strong>' + (result.ally.extracted ? '一起撤离' : result.ally.down ? '倒下了（物资丢失）' : '没赶上直升机') + '</strong></div>' : '') +
      (items.length ? '<div class="mini-items">' + items.map(([k, n]) => icon(k, 28) + '<span>' + D.ITEMS[k].name + ' ×' + n + '</span>').join('') + '</div>' : '') + '</div>' +
      '<div class="dialog-actions"><button class="primary" data-do="dismiss">回到基地</button><button data-tab="workbench">去工作台</button><button data-tab="warehouse">看仓库</button></div>', 'results');
    sound(result.won ? 'unlock' : 'down');
  }

  /* ---------- 地图、帮助、暂停 ---------- */
  function map() {
    const W = World.build();
    const info = mission ? mission.bigMap() : { area: 'land', A: W.land, player: W.land.points.spawn, exits: W.land.points.exits, doors: W.land.doors, enemies: [] };
    openPanel(info.area === 'water' ? '湖底地图' : '行动地图', '<canvas class="map-canvas" id="map-preview"></canvas><div class="legend"><span><i style="background:#ffe070"></i>你</span><span><i style="background:#6ae0a0"></i>林栎</span><span><i style="background:#9be0d0"></i>信号弹撤离</span><span><i style="background:#ffc070"></i>材料撤离</span><span><i style="background:#ff5a5a"></i>门禁（红卡 / 蓝卡）</span><span><i style="background:#ff4a3a"></i>队友报点的敌人</span></div>' +
      '<p class="muted">实验室危险品储藏室和泵站控制室的门禁卡，在附近巡逻队长身上。码头可以下潜到湖底沉船。</p>', mission ? 'map' : 'station', true);
    const A = info.A, cv = $('map-preview'), scale = 1 / 3;
    cv.width = Math.round(A.W * scale); cv.height = Math.round(A.H * scale);
    const c = cv.getContext('2d');
    c.imageSmoothingEnabled = true; c.drawImage(A.ground, 0, 0, cv.width, cv.height);
    for (const t of A.trees || []) { c.fillStyle = t.kind === 'pine' ? '#25452e' : '#3c6a34'; c.fillRect(t.x * scale - 2, t.y * scale - 4, 4, 5); }
    for (const b of A.buildings || []) { c.globalAlpha = .9; c.drawImage(b.roofArt, b.x * scale, (b.y - b.lift) * scale, b.w * scale, (b.h + b.lift) * scale); c.globalAlpha = 1; }
    const dot = (x, y, col, r = 5) => { c.fillStyle = '#10140f'; c.beginPath(); c.arc(x * scale, y * scale, r + 2, 0, 6.3); c.fill(); c.fillStyle = col; c.beginPath(); c.arc(x * scale, y * scale, r, 0, 6.3); c.fill(); };
    c.font = 'bold 13px "Microsoft YaHei",sans-serif'; c.textAlign = 'center';
    for (const l of A.labels || []) { const w = c.measureText(l.t).width; c.fillStyle = 'rgba(16,26,20,.82)'; c.fillRect(l.x * scale - w / 2 - 4, l.y * scale - 13, w + 8, 18); c.fillStyle = '#ffe9b0'; c.fillText(l.t, l.x * scale, l.y * scale); }
    if (info.area === 'land') {
      for (const x of info.exits) dot(x.x, x.y, x.kind === 'paid' ? '#ffc070' : '#9be0d0', 6);
      for (const d of info.doors) dot(d.x + d.w / 2, d.y + d.h / 2, d.open ? '#6a7a6a' : d.card === 'card_lab' ? '#ff5a5a' : '#5a8aff', 4);
      dot(W.land.points.dive.x, W.land.points.dive.y, '#6ac8ff', 4);
    } else dot(W.water.points.ascend.x, W.water.points.ascend.y, '#9ce8ff', 6);
    for (const e of info.enemies) dot(e.x, e.y, '#ff4a3a', 4);
    if (info.ally) dot(info.ally.x, info.ally.y, '#6ae0a0', 5);
    if (mission) dot(info.player.x, info.player.y, '#ffe070', 6);
  }
  function help() {
    const rows = [['WASD / 方向键', '移动；按住 Shift 冲刺（消耗体力，跑多了会跑不动）'], ['空格', '蹲着、趴着时按空格站起来；站着时跳一下；贴着矮的东西按空格就翻过去，翻不同的东西动作不一样：石头、花槽收腿跳过去，木栅栏、油桶一只手撑着侧身翻，桌子、台面侧身滑过去，沙袋墙、木箱堆、柴堆先爬上去再跳下来。举着盾牌翻不过去'], ['Ctrl + 空格', '翻滚躲避（消耗体力）；身上着火时滚一滚可能把火压灭'], ['Alt', '飞扑：往前一扑，直接趴在地上（躲手雷最快），再按 Z 爬起来；只拿盾牌时不能飞扑'], ['Ctrl + C（冲刺中按 C 也行）', '滑铲：跑着滑出去两三米（走着滑得短一些），滑的时候也能开枪（稍微散一点），盾牌挎在胳膊上、挡不了正面；滑完是蹲着的，一直按着 Shift 就直接爬起来接着跑'], ['C', '蹲下 / 站起来：蹲着就是潜行，弯着腰、端着枪小步往前挪，走得慢、几乎没有脚步声（站着走有脚步声，近处的敌人听得到；冲刺声音更大）；敌人要离得更近才看得见你，从背后摸过去他发现不了，远处打来的子弹有的从头顶飞过去，开枪更稳；举着盾牌蹲下，盾牌护住的地方更多'], ['Z', '趴下 / 爬起来（各要半秒）：脸朝下趴在地上，只能用胳膊和腿往前匍匐，爬的时候 M16 背在背上、腾不出手开枪；敌人很难发现你，远处的子弹和手雷破片大多从头顶飞过去，趴着开枪最稳，投掷物扔不远；趴下时盾牌背到背上；只拿盾牌时不能趴下（可以蹲下）。蹲着、趴着按 Shift 会直接站起来跑'], ['防弹盾牌（按 4 选）', '盾身（芳纶板）打不穿也打不烂，只留弹坑；观察窗 25 点耐久，打碎后窗口空了，打到那里的子弹会穿过来，盾牌照样能用。举起时挡正面，走得慢、不能翻滚，开枪稍微散一点；举着盾按住 Shift 跑，盾牌挎到左臂上护住左侧；背在背上护住正后方；正对着爆炸能挡住大部分冲击和破片，躲在别人的盾牌后面也能少受伤。开镜把准星压在敌人盾牌的观察窗上打：窗打碎后，下一发从窗口打进去就能一枪放倒他'], ['2 → 修头盔 / 修护甲 / 修观察窗', '按 2 打开列表，鼠标中键选要修哪一件，左键开始修：护甲维修包修头盔或护甲，观察窗修复包给盾牌换窗片（盾牌立在身前，开枪、翻滚、换武器或趴下会打断）'], ['L（只拿盾牌时也可以按右键）', '举着盾牌时打开盾牌上的战术频闪灯（要先在工作台合成，按 Y 装上或拆下）：正前方的敌人被晃得看不清，开枪乱打、还可能打到自己人；冷却 6 秒'], ['鼠标左键', '射击（按住连射）；只拿盾牌时是肘击：贴近敌人一撞，被撞中的人倒地 2 秒，倒地时开不了枪、用不了东西（对方也举着盾就只能顶退一步），撞 5 下放倒一个人；拿着匕首时往前刺，5 刀放倒一个人'],
      ['战术匕首（按 4 选）', '黑色战术匕首：贴近了左键往前刺（够得着大约一步远），刺中一刀掉他满血的五分之一，5 刀放倒；挥刀几乎没有声音；对着举盾的正面刺会扎在盾牌上。拿着匕首开不了枪、开不了镜，M16 挎在背上'],
      ['F（敌人背后）', '背后处决：敌人没发现你（没在跟你们打）、你蹲着潜行摸到他正后方贴近了，头上出现“[F] 处决”就按 F —— 捂住他的嘴、连刺三刀，4 秒后他倒下、直接变成盒子，旁边的人听不见。拿什么武器都行（自动拔出匕首）。这 4 秒你站在原地动不了，也不是无敌的：被别人打照样掉血，倒地、被撞倒或被冻住就中断，他会马上反击'],
      ['按住鼠标右键', '开镜：镜框大小不变，镜里的画面按瞄具的倍率放大 —— 机械瞄具（正方形小窗、中间一圈黑色照门）和红点 1×（十字形红点）不放大；3 倍镜放大 3 倍（中间一个小红点），6 倍镜放大 6 倍（十字上一排密位点），镜头也往准星那边探得更远，子弹打得更远。瞄得越远越模糊，倍率越高远处越清楚。开镜时走得慢、不能冲刺，但打得准得多'],
      ['Y', '改装（拿着 M16 或盾牌时都能按）：换瞄具（机械瞄具 / 红点 1× / 3 倍镜 / 6 倍镜），装上或拆下消音器（枪声小得多，远处的敌人听不见）、镭射指示器（一道红光打到准星的位置，不开镜也准一些；照到敌人身上他可能会发现），给盾牌装上或拆下战术频闪灯。每样要花 1 秒左右，走路可以，开枪、翻滚、冲刺会打断'],
      ['4', '武器列表：M16（双手拿枪）、防弹盾牌（只拿盾牌，M16 挎在背上）、战术匕首。只拿盾牌时再点一下盾牌（或点 M16）= 左手盾牌、右手 M16；在盾牌那张卡上点右键也行。盾牌 + M16 开镜或开枪时，盾牌会往左斜，身子护得住，头不一定'],
      ['5', '语音指令：告诉林栎跟上 / 原地待命、打你瞄的敌人、掩护你、往你瞄的地方扔手雷 / 闪光弹 / 烟雾弹、举盾 / 背盾、戴 / 摘面具、换子弹、包扎、修护甲。他会回“收到”（开着音效时会念出来）'], ['R', '一键换弹：拔下旧弹匣 → 插上新弹匣 → 拉栓，用当前选中的子弹补满'], ['Tab', '弹匣面板：看弹匣里子弹的顺序；把子弹拆分出想要的数量装进弹匣（可以混装几种子弹，最后装的最先打出）；从最上面退出子弹'],
      ['长按 R / X', '换子弹种类：长按 R 弹出轮盘，移到想要的子弹上松开，换一个新弹匣，旧弹匣的子弹回到胸挂；X 直接换下一种 · 普通（金黄）· 燃烧（橙红）· 冰冻（青蓝）'],
      ['F（靠近倒地的林栎）', '救人：站着别动 4 秒，把他拉起来（生命 50）'], ['H', '拖着倒地的林栎走（走得慢、不能开枪），再按一次放下'], ['倒地时按住 F', '自救 8 秒（生命 50）；林栎没倒的话会跑过来救你；60 秒内没救起来就失败'], ['G', '拉开投掷物的拉环（燃烧瓶是点燃；按 3 选用哪一种）。拉开后按住左键松开保险片、松开左键扔出；手雷松开保险片 3 秒后爆炸（攥着不扔也会炸）；烟雾弹扔出去就冒烟；保险片没松开时按右键或 G 把拉环插回去'], ['E', '搜箱、开锁、刷门禁卡、下潜 / 上浮、呼叫直升机、看队友背包'], ['F（身上着火时）', '用手使劲拍打身上的火苗，0.9 秒拍灭（拍的时候还在烧、走得慢、开不了枪）'], ['F', '背包里的便携合成台：用身上的材料现场合成（没掌握的配方要先答题；“爆炸配方”直接出手雷或炸药）'], ['1 / 2 / 3', '打开物品列表：1 子弹、2 饮品和药品（电解质水、急救包、能量饮料、肾上腺素、护甲维修包）、3 投掷物。列表里用鼠标中键点选，左键使用，右键取消'], ['鼠标中键', '打开物品列表（上次用的那一类）；列表打开时，中键点选物品'], ['投掷物', '列表里左键拉开拉环（燃烧瓶是点燃），再点一下左键松开保险片、扔到你点的地方（左键连点两下 = 直接扔）；右键把拉环插回去'], ['B / V', '我的背包 / 林栎的背包（在“装备”里能把防毒面具、盾牌交给他，他会马上用上）'], ['T', '喊林栎跟上 / 原地待命（跟着你时你蹲他也蹲、你趴他也趴）'], ['M / Esc', '地图 / 暂停']];
    openPanel('操作指南', '<div class="panel-card">' + rows.map(([k, v]) => '<div class="panel-row"><b>' + k + '</b><span>' + v + '</span></div>').join('') + '</div>' +
      '<p class="muted">背包专门装物品（材料、贵重物品、开锁工具），胸挂装弹药、投掷物和药品，两个都不限格子，搜到的东西都能带走。每个士兵的盒子里有 10 件合成材料，小队长有 20 件。鼠标滚轮可以拉近、拉远镜头。士兵听到枪声会转头看，看得到你就开火，看不到就提高警惕过来查看；发现你会大喊叫人。</p>' +
      '<p class="muted">小队长（戴贝雷帽）血量是普通士兵的 2 倍、会连发，还带更多手雷和燃烧瓶。小队听到动静时，小队长会派一名侦察兵（头上蓝色问号）过去查看，其他人原地警戒；侦察兵一旦看到你，整个小队都会朝你开火。干掉侦察兵，小队长会带全队过来；干掉小队长，队员就没人指挥了。普通士兵每次只打一两发。敌人子弹无限，但盒子里只掉 40–60 发。</p>' +
      '<p class="muted">双锁箱有三种开法：撬锁小游戏（安静）、铝热剂熔锁（约 5 秒）、爆破炸药（4 秒引信，巨响，会炸到自己）。门禁卡在巡逻队长身上。不带氧气罐只能在水下待 30 秒，带上能待 120 秒。木信号弹撤离 20 秒到机，林缘材料撤离要上交估值 30 的材料、30 秒到机。</p>' +
      (mission ? '' : '<div class="dialog-actions"><button class="primary" data-do="tutorial">开始新手教程</button></div>'), 'help', true);
  }
  function pause() {
    if (!mission) return;
    const s = mission.getState();
    openPanel('行动暂停', '<p>' + (s.tutorial ? '新手训练暂停中。' : '本局剩余 ' + timeText(s.seconds)) + '</p><div class="dialog-actions"><button class="primary" data-do="dismiss">继续</button><button data-do="map">地图</button><button data-do="help">操作指南</button><button data-do="leave">' + (s.tutorial ? '退出训练' : '放弃并回基地') + '</button></div>', 'pause');
  }
  function command(id) {
    if (id === 'start') start('raid');
    else if (id === 'tutorial') start('tutorial');
    else if (id === 'dismiss') closePanel();
    else if (id === 'help') help();
    else if (id === 'map') map();
    else if (id === 'pause' || (id === 'home' && mission)) pause();
    else if (id === 'home') { closePanel(); showScreen(false); }
    else if (id === 'settings') settings();
    else if (id.startsWith('quiz:')) { try { localStorage.setItem('creek.quiz', id.slice(5) === 'easy' ? 'easy' : 'normal'); } catch {} settings(); notify('题目难度：' + (id.slice(5) === 'easy' ? '简单（三选一）' : '标准（自己算）') + ' · 新出的题按这个难度'); }
    else if (id === 'fullscreen') {
      if (document.fullscreenElement) document.exitFullscreen?.();
      else { const p = document.documentElement.requestFullscreen?.(); if (p && p.then) p.then(() => navigator.keyboard?.lock?.(['KeyW', 'KeyA', 'KeyS', 'KeyD', 'Space', 'KeyC', 'KeyZ'])?.catch?.(() => {}), () => notify('浏览器没有允许全屏，可以按 F11')); else if (!p) notify('可以按 F11 全屏'); }
    }
    else if (id === 'sound') { soundOn = !soundOn; updateSound(); try { localStorage.setItem('creek.sound', soundOn ? 'on' : 'off'); } catch {} if (soundOn) tone(440); }
    else if (id === 'leave') openPanel('放弃这次行动？', '<p>' + (mission?.getState().tutorial ? '训练进度不会保存。' : '本局带进去和新搜到的物资都会丢失。仓库里的物资不受影响。') + '</p><div class="dialog-actions"><button data-do="dismiss" class="primary">继续行动</button><button data-do="retire">确认返回基地</button></div>', 'pause');
    else if (id === 'retire') { closePanel(false); mission?.setPaused(false); mission?.action('retire'); }
    else if (id.startsWith('card:')) { const r = id.slice(5); if (r === 'close') closeCard(); else if (r.startsWith('med:')) toggleCard({ kind: 'med', id: r.slice(4) }); else if (r === 'throw') toggleCard({ kind: 'throw' }); }
    else if (id.startsWith('throwmode:')) { mission?.action(id); closeCard(); }
    else if (mission) mission.action(id);
  }

  /* ---------- 事件 ---------- */
  document.addEventListener('click', e => {
    const b = e.target.closest('button'); if (!b) return;
    if (b.id === 'panel-close') { closePanel(); return; }
    if (b.dataset.tab) { if (mission) return; Station.show(b.dataset.tab); }
    else if (b.dataset.field) {
      if (b.dataset.withInput) { const f = $('panel-body').querySelector('[data-field-input="' + b.dataset.withInput + '"]'); mission?.action(b.dataset.field + ':' + (f ? f.value.trim() : '')); }
      else mission?.action(b.dataset.field);
    }
    else if (b.dataset.do) command(b.dataset.do);
  });
  panel.addEventListener('cancel', e => { e.preventDefault(); closePanel(); });
  panel.addEventListener('input', e => {
    const f = e.target.closest?.('input[type=range][data-field-input]');
    if (f) { const v = f.parentElement.querySelector('.range-val'); if (v) v.textContent = f.value; }
  });
  panel.addEventListener('wheel', e => {
    const f = $('panel-body').querySelector('input[type=range][data-field-input]');
    if (!f || !e.target.closest?.('.range-row')) return;
    e.preventDefault();
    f.value = String(Math.max(+f.min, Math.min(+f.max, +f.value + (e.deltaY < 0 ? 1 : -1))));
    f.dispatchEvent(new Event('input', { bubbles: true }));
  }, { passive: false });
  panel.addEventListener('keydown', e => {
    const f = e.target.closest?.('[data-field-input]');
    if (!f || e.key !== 'Enter') return;
    e.preventDefault();
    $('panel-body').querySelector('[data-with-input="' + f.dataset.fieldInput + '"]')?.click();
  });
  document.addEventListener('keydown', e => {
    if (!mission || e.repeat) return;
    if (panel.open) { if (e.code === 'KeyM' && panelMode === 'map') { e.preventDefault(); closePanel(); } return; }
    if (e.code === 'Escape') { if (mission.isBusy()) return; e.preventDefault(); pause(); }
    if (e.code === 'KeyM') { e.preventDefault(); map(); }
  });
  document.querySelectorAll('[data-move]').forEach(b => {
    b.addEventListener('pointerdown', e => { e.preventDefault(); b.setPointerCapture(e.pointerId); mission?.input(...b.dataset.move.split(',').map(Number)); });
    b.addEventListener('lostpointercapture', () => mission?.input(0, 0));
  });
  updateSound(); applyUi();
  document.addEventListener('fullscreenchange', () => { const on = !!document.fullscreenElement; document.querySelectorAll('[data-do=fullscreen]').forEach(b => { b.textContent = b.classList.contains('icon-button') ? (on ? '⤡' : '⛶') : (on ? '退出全屏' : '全屏'); }); setTimeout(applyUi, 60); });
  window.__creek = { get mission() { return mission; } };
  $('fac-plate').src = P.iconURL('plate', 3);
  Station.init({ openPanel, closePanel, notify, refresh, sound, start });
  refresh();
})();
