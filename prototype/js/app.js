
(function () {
  const App = {
    end: null,
    page: "hub",
    params: {},
    state: Store.load(),
    modal: null,
    timers: []
  };

  function persist() { Store.save(App.state); }

  function applyTheme() {
    const t = App.state.settings.theme || "star";
    document.documentElement.setAttribute("data-theme", t);
    document.body.classList.toggle("reduce-motion", !!App.state.settings.reduceMotion);
  }

  function parseHash() {
    const raw = (location.hash || "#/h5-pc/draw").replace(/^#/, "");
    const qIndex = raw.indexOf("?");
    const path = (qIndex >= 0 ? raw.slice(0, qIndex) : raw).replace(/^\//, "");
    const q = qIndex >= 0 ? raw.slice(qIndex + 1) : "";
    const parts = path.split("/").filter(Boolean);
    if (!parts.length) { App.end = null; App.page = "hub"; App.params = {}; return; }
    App.end = parts[0];
    App.page = parts[1] || "home";
    App.params = {};
    if (parts[2]) App.params.id = decodeURIComponent(parts[2]);
    if (q) q.split("&").forEach((kv) => {
      const [k, v] = kv.split("=");
      if (k) App.params[decodeURIComponent(k)] = decodeURIComponent(v || "");
    });
  }

  function go(end, page, params) {
    params = params || {};
    let hash = "#/";
    if (end) {
      hash = "#/" + end + "/" + (page || "home");
      if (params.id) hash += "/" + encodeURIComponent(params.id);
      const rest = Object.keys(params).filter((k) => k !== "id");
      if (rest.length) hash += "?" + rest.map((k) => encodeURIComponent(k) + "=" + encodeURIComponent(params[k])).join("&");
    }
    if (location.hash === hash) { parseHash(); render(); }
    else location.hash = hash;
  }

  function ctx() {
    const end = App.end;
    return {
      end, page: App.page, params: App.params, state: App.state,
      isPC: end === "h5-pc",
      isMobile: end === "h5-mobile",
      isMP: end === "mp",
      isApp: end === "app",
      iosMP: end === "mp" && App.state.mpOS === "ios"
    };
  }

  function clearTimers() {
    App.timers.forEach((t) => clearTimeout(t));
    App.timers = [];
  }
  function later(fn, ms) {
    const t = setTimeout(fn, ms);
    App.timers.push(t);
    return t;
  }

  function seedIfNeeded() {
    const s = App.state;
    if (s.seeded) return;
    s.seeded = true;
    // 少量开局收藏，避免图鉴完全空白
    [["c3_01", 2], ["c3_02", 1], ["c3_07", 1], ["c4_02", 1], ["c5_07", 1]].forEach(([id, n]) => {
      s.inventory[id] = { count: n, isNew: false };
    });
    const sampleItems = [
      { cardId: "c3_01", rarity: 3, flags: [], pityAt: 58, isNew: false, convertDiamond: 4, convertDust: 1 },
      { cardId: "c3_04", rarity: 3, flags: [], pityAt: 59, isNew: true, convertDiamond: 0, convertDust: 0 },
      { cardId: "c4_01", rarity: 4, flags: [], pityAt: 60, isNew: true, convertDiamond: 0, convertDust: 0 },
      { cardId: "c3_08", rarity: 3, flags: [], pityAt: 61, isNew: true, convertDiamond: 0, convertDust: 0 },
      { cardId: "c3_10", rarity: 3, flags: [], pityAt: 62, isNew: true, convertDiamond: 0, convertDust: 0 },
      { cardId: "c3_02", rarity: 3, flags: [], pityAt: 63, isNew: false, convertDiamond: 4, convertDust: 1 },
      { cardId: "c3_05", rarity: 3, flags: [], pityAt: 64, isNew: true, convertDiamond: 0, convertDust: 0 },
      { cardId: "c4_05", rarity: 4, flags: ["ten-pity"], pityAt: 65, isNew: true, convertDiamond: 0, convertDust: 0 },
      { cardId: "c3_03", rarity: 3, flags: [], pityAt: 66, isNew: true, convertDiamond: 0, convertDust: 0 },
      { cardId: "c5_08", rarity: 5, flags: ["off-banner"], pityAt: 67, isNew: true, convertDiamond: 0, convertDust: 0 }
    ];
    sampleItems.forEach((it) => {
      const inv = s.inventory[it.cardId] || { count: 0, isNew: false };
      if (it.isNew && inv.count === 0) s.inventory[it.cardId] = { count: 1, isNew: true };
    });
    const seedBatch = {
      id: "batch-seed",
      requestId: "req-seed-001",
      poolId: "pool_star",
      poolName: "黄金十二宫 · 射手座UP",
      time: "2026-11-12 21:18:06",
      payLabel: "钻石 1600",
      diamondSpent: 1600,
      items: sortItemsByRarity(sampleItems)
    };
    s.history.unshift(seedBatch);
    s.lastBatch = seedBatch;
    s.drawView = { phase: "omen", items: seedBatch.items, index: 0, maxRarity: 5, poolName: seedBatch.poolName };
    (s.ledger || (s.ledger = [])).push({ id: "lg-seed", time: "2026-11-12 21:18:06", reason: "十连 · 黄金十二宫 · 射手座UP", diamond: -1600, ticket: 0, dust: 2, sign: -1 });
    persist();
  }

  /* ===== 抽卡 ===== */
  function canUseDiamond(c) {
    return !(c.iosMP);
  }

  function openConfirm(poolId, count) {
    const pool = DATA.pool(poolId);
    if (!pool || pool.status !== "live") return UI.toast("当前卡池不可抽取");
    if (pool.totalLimit) {
      const used = App.state.pity[pool.pityGroup].used || 0;
      if (used + count > pool.totalLimit) return UI.toast("超过新手池剩余次数");
    }
    const c = ctx();
    const w = App.state.wallet;
    const useFree = count === 1 && pool.hasFree && w.freeToday > 0;
    const ios = c.iosMP;
    App.modal = { type: "confirm", poolId, count, pay: useFree ? "free" : (w.ticket >= count ? "ticket" : (ios ? "ticket" : "diamond")) };
    render();
  }

  function confirmHtml() {
    const m = App.modal;
    if (!m) return "";
    if (m.type === "reset-confirm") {
      return `<div class="modal-mask" data-action="close-modal">
        <div class="modal" role="dialog" aria-modal="true">
          <h3>确认重置模拟数据</h3>
          <p class="sub">将清除本机原型的抽卡记录、背包、流水和保底进度，恢复初始演示状态（12,800 钻石 / 12 抽卡券 / 1 次免费单抽）。</p>
          <div class="acts">
            <button class="btn" data-action="close-modal">取消</button>
            <button class="btn danger" data-action="do-reset">确认重置</button>
          </div>
        </div></div>`;
    }
    if (m.type === "consume-warn") {
      return `<div class="modal-mask" data-action="close-modal">
        <div class="modal" role="dialog" aria-modal="true" >
          <h3>理性消费提示</h3>
          <p class="sub">你在本次登录中已连续抽取 ${App.state.sessionPulls} 次。建议先查看近期消耗，再决定是否继续。</p>
          <div class="acts">
            <button class="btn" data-go="stats">查看统计</button>
            <button class="btn" data-action="close-modal">先休息</button>
            <button class="btn primary" data-action="warn-continue">继续抽取</button>
          </div>
        </div></div>`;
    }
    const pool = DATA.pool(m.poolId);
    const w = App.state.wallet;
    const ios = ctx().iosMP;
    const need = m.count * 160;
    const useFree = m.pay === "free";
    const costLine = useFree ? "免费单抽 ×1" : (m.pay === "ticket" ? `抽卡券 ×${m.count}` : `钻石 ×${need}`);
    const enough = useFree ? w.freeToday > 0
      : m.pay === "ticket" ? w.ticket >= m.count
      : w.diamond >= need;
    const payBtns = [];
    if (m.count === 1 && pool.hasFree && w.freeToday > 0) {
      payBtns.push(`<button class="btn sm ${m.pay==="free"?"primary":""}" data-action="pay" data-id="free">免费（剩 ${w.freeToday}）</button>`);
    }
    payBtns.push(`<button class="btn sm ${m.pay==="ticket"?"primary":""}" data-action="pay" data-id="ticket">抽卡券（${w.ticket}）</button>`);
    if (!ios) payBtns.push(`<button class="btn sm ${m.pay==="diamond"?"primary":""}" data-action="pay" data-id="diamond">钻石（${UI.fmt(w.diamond)}）</button>`);
    return `<div class="modal-mask" data-action="close-modal">
      <div class="modal" role="dialog" aria-modal="true" >
        <h3>确认抽取</h3>
        <p class="sub">${pool.name} · ${m.count === 10 ? "十连" : "单抽"}</p>
        ${ios ? `<div class="ios-banner" style="margin:8px 0">iOS 小程序仅可用免费次数或抽卡券。</div>` : ""}
        <div class="row"><span>支付方式</span><span class="pay-opts">${payBtns.join("")}</span></div>
        <div class="row"><span>将消耗</span><b>${costLine}</b></div>
        <div class="row"><span>当前余额</span><span>钻石 ${UI.fmt(w.diamond)} · 券 ${w.ticket}</span></div>
        ${!enough ? `<p class="sub" style="color:var(--danger);margin-top:8px">${m.pay==="ticket"?"抽卡券不足。":"钻石不足，请使用抽卡券。"}首版不提供充值。</p>` : ""}
        <div class="acts">
          <button class="btn" data-action="close-modal">取消 ${ctx().isPC ? "<span class='kbd'>Esc</span>":""}</button>
          <button class="btn primary ${enough?"":"disabled"}" data-action="do-draw">确认 ${ctx().isPC ? "<span class='kbd'>Enter</span>":""}</button>
        </div>
      </div></div>`;
  }

  async function doDraw() {
    const m = App.modal;
    if (!m || App._drawing) return;
    App._drawing = true;
    App.modal = null;
    render();
    try {
      const result = await Api.executeDraw({
        poolId: m.poolId,
        count: m.count,
        pay: m.pay,
        iosMP: ctx().iosMP
      });
      if (result.timeout) {
        go(App.end, "retry");
        return;
      }
      startReveal(result.batch);
    } catch (e) {
      UI.toast(e.message || "抽取失败");
      render();
    } finally {
      App._drawing = false;
    }
  }

  function markTaskDone(id) {
    if (!App.state.tasks[id] || App.state.tasks[id] === "todo") App.state.tasks[id] = "done";
  }

  function sortItemsByRarity(items) {
    if (!items || items.length <= 1) return (items || []).slice();
    return items.slice().sort(function (a, b) {
      if (b.rarity !== a.rarity) return b.rarity - a.rarity;
      const aUp = (a.flags || []).includes("up") ? 1 : 0;
      const bUp = (b.flags || []).includes("up") ? 1 : 0;
      return bUp - aUp;
    });
  }

  function startReveal(batch) {
    clearTimers();
    const reduce = App.state.settings.reduceMotion || App.state.settings.skipDefault;
    const sorted = sortItemsByRarity(batch.items);
    const maxRarity = sorted.reduce((m, i) => Math.max(m, i.rarity || 3), 3);
    App.state.lastBatch = Object.assign({}, batch, { items: sorted });
    App.state.drawView = {
      phase: "requesting",
      items: sorted,
      index: 0,
      maxRarity: maxRarity,
      poolName: batch.poolName || "黄金十二宫 · 射手座UP"
    };
    persist();
    go(App.end || "h5-pc", "draw");
    if (reduce) {
      later(() => finishReveal(App.state.lastBatch), 180);
      return;
    }
    later(() => {
      playOmenAudio(maxRarity);
      App.state.drawView = {
        phase: "omen",
        items: sorted,
        index: 0,
        maxRarity: maxRarity,
        poolName: batch.poolName || "黄金十二宫 · 射手座UP"
      };
      if (maxRarity === 5 && App.state.settings.vibration && navigator.vibrate) {
        navigator.vibrate([40, 50, 80]);
      }
      render();
      const stoneMs = maxRarity === 5 ? 1650 : (maxRarity === 4 ? 1400 : 1200);
      later(() => playReveal(App.state.lastBatch, 0), stoneMs);
    }, 420);
  }

  function playReveal(batch, index) {
    clearTimers();
    const reduce = App.state.settings.reduceMotion || App.state.settings.skipDefault;
    const sorted = sortItemsByRarity(batch.items);
    const maxRarity = sorted.reduce((m, i) => Math.max(m, i.rarity || 3), 3);
    if (reduce || index >= sorted.length) {
      finishReveal(Object.assign({}, batch, { items: sorted }));
      return;
    }
    const currentItem = sorted[index];
    App.state.drawView = {
      phase: "reveal",
      items: sorted,
      index: index,
      maxRarity: maxRarity,
      poolName: batch.poolName || "黄金十二宫 · 射手座UP"
    };
    playCardAudio(currentItem.rarity || 3);
    if (currentItem.rarity === 5 && App.state.settings.vibration && navigator.vibrate) {
      navigator.vibrate([35, 40, 70]);
    }
    render();
    const dur = currentItem.rarity === 5 ? 2600 : currentItem.rarity === 4 ? 1650 : 1050;
    later(() => playReveal(batch, index + 1), dur);
  }

  function jumpReveal(targetIdx) {
    const sess = App.state.drawView;
    const batch = App.state.lastBatch || (App.state.history && App.state.history[0]);
    if (!sess || !batch) return;
    const idx = Number(targetIdx);
    if (isNaN(idx) || idx < 0 || idx >= sess.items.length) return;
    playReveal(batch, idx);
  }

  function finishReveal(batch) {
    clearTimers();
    const sorted = sortItemsByRarity(batch.items);
    App.state.drawView = null;
    App.state.lastBatch = Object.assign({}, batch, { items: sorted });
    persist();
    go(App.end, "result");
    if (App.state.pendingConsumeWarn) {
      App.state.pendingConsumeWarn = false;
      later(() => { App.modal = { type: "consume-warn" }; render(); }, 400);
    }
  }

  function skipReveal() {
    if (!App.state.drawView || App.state.drawView.phase === "requesting") return;
    const batch = App.state.lastBatch || (App.state.history && App.state.history[0]);
    if (batch) finishReveal(batch);
  }

  async function retryRequest() {
    try {
      const res = await Api.resolveRequest(App.state.lastRequest && App.state.lastRequest.id);
      startReveal(res.batch);
    } catch (e) {
      UI.toast(e.message || "没有可回查的请求");
    }
  }

  function replayReveal() {
    const batch = App.state.lastBatch || (App.state.history && App.state.history[0]);
    if (!batch) return UI.toast("没有可回放的结果");
    startReveal(batch);
  }

  function advanceReveal() {
    const sess = App.state.drawView;
    const batch = App.state.lastBatch || (App.state.history && App.state.history[0]);
    if (!sess || !batch) return;
    if (sess.phase === "requesting") return;
    if (sess.phase === "omen") {
      playReveal(batch, 0);
      return;
    }
    if (sess.phase === "reveal") {
      playReveal(batch, (sess.index || 0) + 1);
    }
  }

  function getAC() {
    try {
      const Ctx = window.AudioContext || window.webkitAudioContext;
      if (!Ctx) return null;
      if (!App._ac) App._ac = new Ctx();
      if (App._ac.state === "suspended") App._ac.resume().catch(function () {});
      return App._ac;
    } catch (e) { return null; }
  }

  function playTone(ac, opts) {
    try {
      const o = ac.createOscillator();
      const g = ac.createGain();
      o.type = opts.type || "sine";
      o.frequency.setValueAtTime(opts.freq, opts.start);
      if (opts.endFreq && opts.endFreq !== opts.freq) {
        o.frequency.exponentialRampToValueAtTime(Math.max(20, opts.endFreq), opts.start + opts.dur);
      }
      if (opts.detune) o.detune.setValueAtTime(opts.detune, opts.start);
      g.gain.setValueAtTime(0.0001, opts.start);
      g.gain.linearRampToValueAtTime(opts.gain || 0.04, opts.start + 0.018);
      g.gain.exponentialRampToValueAtTime(0.0001, opts.start + opts.dur);
      o.connect(g);
      g.connect(ac.destination);
      o.start(opts.start);
      o.stop(opts.start + opts.dur + 0.02);
    } catch (e) {}
  }

  function playNoiseSweep(ac, opts) {
    try {
      const sr = ac.sampleRate;
      const len = Math.max(1, Math.floor(sr * opts.dur));
      const buf = ac.createBuffer(1, len, sr);
      const data = buf.getChannelData(0);
      for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
      const src = ac.createBufferSource();
      src.buffer = buf;
      const flt = ac.createBiquadFilter();
      flt.type = "bandpass";
      flt.Q.setValueAtTime(opts.q || 2.5, opts.start);
      flt.frequency.setValueAtTime(opts.startFreq || 300, opts.start);
      flt.frequency.exponentialRampToValueAtTime(Math.max(60, opts.endFreq || 2400), opts.start + opts.dur);
      const g = ac.createGain();
      g.gain.setValueAtTime(0.0001, opts.start);
      g.gain.linearRampToValueAtTime(opts.gain || 0.04, opts.start + opts.dur * 0.25);
      g.gain.exponentialRampToValueAtTime(0.0001, opts.start + opts.dur);
      src.connect(flt);
      flt.connect(g);
      g.connect(ac.destination);
      src.start(opts.start);
      src.stop(opts.start + opts.dur + 0.02);
    } catch (e) {}
  }

  function playOmenAudio(maxRarity) {
    if (!App.state.settings.sound) return;
    const ac = getAC();
    if (!ac) return;
    const now = ac.currentTime;
    playTone(ac, { freq: 68, endFreq: 48, type: "triangle", start: now, dur: 0.55, gain: 0.07 });
    playNoiseSweep(ac, { start: now, dur: 0.45, startFreq: 140, endFreq: 420, q: 2.2, gain: 0.045 });
    playNoiseSweep(ac, { start: now + 0.32, dur: 0.16, startFreq: 750, endFreq: 180, q: 3.0, gain: 0.055 });
    playNoiseSweep(ac, { start: now + 0.58, dur: 0.24, startFreq: 1400, endFreq: 260, q: 2.4, gain: 0.065 });
    if (maxRarity >= 5) {
      [587.33, 880, 1174.66, 1760].forEach(function (f, idx) {
        playTone(ac, { freq: f, type: "triangle", start: now + 0.65 + idx * 0.075, dur: 0.85, gain: 0.048 });
      });
    } else if (maxRarity === 4) {
      playTone(ac, { freq: 440, type: "triangle", start: now + 0.62, dur: 0.55, gain: 0.042 });
      playTone(ac, { freq: 659.25, type: "triangle", start: now + 0.72, dur: 0.6, gain: 0.042 });
    } else {
      playTone(ac, { freq: 392, type: "sine", start: now + 0.6, dur: 0.45, gain: 0.036 });
      playTone(ac, { freq: 523.25, type: "triangle", start: now + 0.68, dur: 0.48, gain: 0.036 });
    }
  }

  function playCardAudio(rarity) {
    if (!App.state.settings.sound) return;
    const ac = getAC();
    if (!ac) return;
    const now = ac.currentTime;
    playNoiseSweep(ac, { start: now, dur: 0.11, startFreq: 900, endFreq: 3200, q: 2.0, gain: 0.04 });
    if (rarity >= 5) {
      playTone(ac, { freq: 130.81, endFreq: 42, type: "sine", start: now, dur: 0.55, gain: 0.09 });
      playTone(ac, { freq: 523.25, type: "triangle", start: now + 0.02, dur: 1.45, gain: 0.065 });
      playTone(ac, { freq: 1046.5, type: "sine", start: now + 0.02, dur: 1.35, gain: 0.05, detune: 6 });
      [523.25, 587.33, 659.25, 739.99, 783.99, 987.77, 1046.5, 1318.51].forEach(function (f, idx) {
        const st = now + 0.05 + idx * 0.048;
        playTone(ac, { freq: f, type: "triangle", start: st, dur: 0.85, gain: 0.042 });
        playTone(ac, { freq: f * 2, type: "sine", start: st, dur: 0.55, gain: 0.018 });
      });
      [523.25, 659.25, 783.99, 1174.66].forEach(function (f) {
        playTone(ac, { freq: f, type: "sine", start: now + 0.36, dur: 1.4, gain: 0.032 });
      });
      return;
    }
    if (rarity === 4) {
      [440, 523.25, 659.25, 880].forEach(function (f, idx) {
        const st = now + idx * 0.055;
        playTone(ac, { freq: f, type: "triangle", start: st, dur: 0.55, gain: 0.045, detune: -5 });
        playTone(ac, { freq: f, type: "sine", start: st, dur: 0.6, gain: 0.035, detune: 5 });
      });
      return;
    }
    playTone(ac, { freq: 523.25, type: "triangle", start: now, dur: 0.22, gain: 0.035 });
    playTone(ac, { freq: 783.99, type: "sine", start: now + 0.05, dur: 0.28, gain: 0.03 });
  }

  function beep(freq, dur) {
    playCardAudio(freq > 1000 ? 5 : freq > 700 ? 4 : 3);
  }

  /* ===== 其他动作 ===== */
  async function setTheme(id) {
    try {
      await Api.setTheme(id);
      applyTheme();
      render();
    } catch (e) { UI.toast(e.message || "切换主题失败"); }
  }

  async function buy(id) {
    const item = DATA.SHOP.find((s) => s.id === id);
    if (item && item.type === "skin") {
      /* 涂装仍走同一兑换接口 */
    }
    try {
      const res = await Api.redeem(id);
      UI.toast(item && item.type === "skin" ? "已解锁涂装（示意）" : "兑换成功");
      render();
    } catch (e) { UI.toast(e.message || "兑换失败"); }
  }

  async function convertOne(id) {
    try {
      const res = await Api.convertCard(id);
      UI.toast("已转化：钻石 +" + res.convert.diamond + "，星尘 +" + res.convert.dust);
      render();
    } catch (e) { UI.toast(e.message || "转化失败"); }
  }

  async function doTask(id) {
    const t = DATA.TASKS.find((x) => x.id === id);
    if (!t) return;
    try {
      const res = await Api.claimTask(id);
      if (res && res.needGoto) {
        const map = { "goto-home": "home", "goto-odds": "odds", "goto-gallery": "gallery", "goto-history": "history" };
        if (t.action === "goto-odds") Api.markTaskDone("t3");
        if (t.action === "goto-history") Api.markTaskDone("t6");
        persist();
        go(App.end, map[t.action] || "home");
        return;
      }
      UI.toast("已领取 " + (res.reward || t.reward));
      render();
    } catch (e) { UI.toast(e.message || "无法领取"); }
  }

  async function login(kind) {
    try {
      await Api.login({ method: kind });
      go(App.end, "home");
      UI.toast("登录成功");
    } catch (e) { UI.toast(e.message || "登录失败"); }
  }

  /* ===== 渲染外壳 ===== */
  function pageTitle() {
    if (App.page === "pool") {
      const p = DATA.pool(App.params.id);
      return p ? p.name : "卡池详情";
    }
    return UI.TITLES[App.page] || "圣域";
  }

  function showTab(page) {
    return ["home", "gallery", "bag", "profile", "shop", "wallet", "tickets", "convert", "card", "pool"].includes(page);
  }

  function innerChrome(content) {
    const c = ctx();
    const backPages = !["home", "gallery", "bag", "profile", "splash", "login"].includes(App.page);
    const back = backPages ? `<button class="back" data-action="back" aria-label="返回">‹</button>` : `<span class="back"></span>`;
    let top = "";
    if (c.isPC) {
      if (App.page === "splash" || App.page === "login") {
        return `<div class="desk-screen end-h5-pc"><div class="screen-body"><div class="pc-canvas">${content}</div></div>${App.modal ? confirmHtml() : ""}</div>`;
      }
      return `<div class="desk-screen end-h5-pc">${UI.pcTop(App.page, App.state)}
        <div class="screen-body"><div class="pc-canvas">${content}</div></div>
        ${App.modal ? confirmHtml() : ""}</div>`;
    }

    // 移动三端外壳
    const os = c.isApp ? App.state.appOS : (c.isMP ? App.state.mpOS : "ios");
    if (c.isMobile) {
      top = `${UI.statusBar("ios")}<div class="safari-bar"><span>◁</span><div class="url">aicar.example.com</div><span>☆</span></div>`;
      if (App.page !== "splash" && App.page !== "login" && backPages) {
        top += `<div class="app-nav">${back}<div class="title">${pageTitle()}</div><div class="side"></div></div>`;
      }
    } else if (c.isMP) {
      top = `${UI.statusBar(os)}
        <div class="mp-nav">${back}<div class="title">${App.page === "home" && !backPages ? "圣域" : pageTitle()}</div>
          <div class="capsule" title="微信胶囊"><span>●●●</span><span>○</span></div>
        </div>`;
    } else if (c.isApp) {
      top = `${UI.statusBar(os)}<div class="app-nav">${back}<div class="title">${pageTitle()}</div><div class="side"></div></div>`;
    }

    const tabs = (c.isMobile || c.isMP || c.isApp) && showTab(App.page) && App.page !== "splash" && App.page !== "login" && App.page !== "draw"
      ? UI.tabbar(App.page) : "";

    const bodyClass = (App.page === "draw" || App.page === "splash") ? "" : "mob-canvas";
    return `${top}<div class="screen-body"><div class="${bodyClass}">${content}</div></div>${tabs}${App.modal ? confirmHtml() : ""}`;
  }

  function frame(inner) {
    const c = ctx();
    if (c.isPC) {
      return `<div class="desk-frame">
        <div class="desk-chrome"><div class="desk-dots"><i></i><i></i><i></i></div>
        <div class="desk-url">https://aicar.example.com/${App.page}</div>
        <span>⟳</span></div>
        ${inner}
      </div>`;
    }
    const os = c.isApp ? App.state.appOS : (c.isMP ? App.state.mpOS : "ios");
    return `<div class="phone-frame" data-os="${os}">
      ${os === "ios" ? `<div class="notch"></div>` : ""}
      <div class="phone-screen end-${c.end}">${inner}</div>
      ${os === "ios" ? `<div class="home-ind"></div>` : ""}
    </div>`;
  }

  function toolbar() {
    const endSel = DATA.ENDS.map((e) => `<option value="${e.id}" ${App.end===e.id?"selected":""}>${e.name}</option>`).join("");
    const pageSel = DATA.PAGES.map((p) => `<option value="${p.id}" ${App.page===p.id?"selected":""}>${p.name}</option>`).join("");
    const themeSel = DATA.THEMES.map((t) => `<option value="${t.id}" ${App.state.settings.theme===t.id?"selected":""}>${t.name}</option>`).join("");
    const osToggle = (App.end === "mp" || App.end === "app")
      ? `<select data-action="os">${(App.end==="mp"?["ios","android"]:["ios","android"]).map((o) => `<option value="${o}" ${(App.end==="mp"?App.state.mpOS:App.state.appOS)===o?"selected":""}>${o==="ios"?"iOS":"Android"}</option>`).join("")}</select>`
      : "";
    return `<div class="toolbar">
      <button class="tb-btn" data-action="to-hub">← 总览</button>
      <span class="brand">AICAR 原型</span>
      <select data-action="switch-end">${endSel}</select>
      <select data-action="switch-page">${pageSel}</select>
      ${osToggle}
      <select data-action="theme-sel">${themeSel}</select>
      <span class="spacer"></span>
      ${App.state.settings.weakNet ? `<span class="warn">弱网模拟已开</span>` : ""}
      ${App.end==="mp" && App.state.mpOS==="ios" ? `<span class="warn">iOS 小程序 · 仅免费/券</span>` : ""}
      <button class="tb-btn" style="border-color:var(--rarity-5);color:var(--rarity-5);font-weight:700" data-action="replay">✦ 演示十连破石</button><button class="tb-btn" data-action="demo-single">✦ 演示单抽破石</button><button class="tb-btn" data-action="reset">重置数据</button>
    </div>`;
  }

  function render() {
    applyTheme();
    const root = document.getElementById("app");
    if (!App.end) {
      root.innerHTML = Pages.hub(ctx()) + (App.modal ? confirmHtml() : "");
      return;
    }
    const c = ctx();
    let page = App.page;
    if (!c.state.loggedIn && page !== "login" && page !== "splash") {
      // 允许从总览跳页走查，自动视为已登录（除显式进入启动/登录）
      c.state.loggedIn = true;
    }
    if (page === "odds") markTaskDone("t3");
    if (page === "history" || page === "batch") markTaskDone("t6");
    if (page === "card" && c.params.id && c.state.inventory[c.params.id]) {
      c.state.inventory[c.params.id].isNew = false;
    }

    if (page === "draw" && !c.state.drawView) {
      const b = c.state.lastBatch || (c.state.history && c.state.history[0]);
      if (b) {
        const sorted = sortItemsByRarity(b.items);
        c.state.drawView = {
          phase: "omen",
          items: sorted,
          index: 0,
          maxRarity: sorted.reduce((m, i) => Math.max(m, i.rarity || 3), 3),
          poolName: b.poolName || "黄金十二宫 · 射手座UP"
        };
      }
    }
    const fn = Pages[page] || Pages.home;
    const content = fn(c);
    root.innerHTML = `<div class="stage-root">${toolbar()}<div class="stage-wrap">${frame(innerChrome(content))}</div></div>`;
    scaleDevice();
  }

  function scaleDevice() {
    const wrap = document.querySelector(".stage-wrap");
    const phone = document.querySelector(".phone-frame");
    if (!wrap || !phone) return;
    const availH = wrap.clientHeight - 8;
    const availW = wrap.clientWidth - 8;
    const s = Math.min(1, availH / 844, availW / 390);
    phone.style.transform = "scale(" + s + ")";
    phone.style.marginBottom = ((s - 1) * 844) + "px";
  }

  /* ===== 事件 ===== */
  function onClick(e) {
    const t = e.target.closest("[data-action],[data-go],[data-end]");
    if (!t) return;
    const action = t.getAttribute("data-action");
    const goPage = t.getAttribute("data-go");
    const end = t.getAttribute("data-end");
    const id = t.getAttribute("data-id");
    const count = t.getAttribute("data-count");

    if (action === "enter") {
      const page = t.getAttribute("data-page") || (App.state.loggedIn ? "home" : "splash");
      if (page === "splash") {
        go(end, "splash");
        later(() => { if (App.end === end && App.page === "splash") go(end, App.state.loggedIn ? "home" : "login"); }, 1400);
      } else go(end, page, { id });
      return;
    }
    if (action === "to-hub") { go(null); return; }
    if (action === "hub-note") { document.querySelector(".hub-note")?.scrollIntoView({behavior:"smooth"}); return; }
    if (action === "reset") {
      App.modal = { type: "reset-confirm" };
      render();
      return;
    }
    if (action === "do-reset") {
      App.modal = null;
      const theme = App.state.settings.theme;
      const end = App.end; const page = App.page;
      App.state = Store.reset();
      App.state.settings.theme = theme;
      seedIfNeeded();
      persist();
      UI.toast("已重置模拟数据");
      if (end) go(end, page === "draw" ? "home" : page, App.params);
      else render();
      return;
    }
    if (action === "theme") { setTheme(id); return; }
    if (action === "confirm") { openConfirm(id, Number(count || 1)); return; }
    if (action === "close-modal") {
      if (e.target.getAttribute("data-action") === "close-modal") { App.modal = null; render(); }
      return;
    }
    if (action === "pay") { App.modal.pay = id; render(); return; }
    if (action === "do-draw") { doDraw(); return; }
    if (action === "skip") { skipReveal(); return; }
    if (action === "reveal-next") { advanceReveal(); return; }
    if (action === "reveal-jump") { jumpReveal(id); return; }
    if (action === "replay") { replayReveal(); return; }
    if (action === "demo-single") {
      const singleBatch = {
        id: "demo-single-" + Date.now(),
        requestId: "req-single",
        poolId: "pool_star",
        poolName: "黄金十二宫 · 射手座UP",
        time: UI.nowStr(),
        payLabel: "免费单抽",
        diamondSpent: 0,
        items: [{ cardId: "c5_01", rarity: 5, flags: ["up"], pityAt: 78, isNew: true, convertDiamond: 0, convertDust: 0 }]
      };
      startReveal(singleBatch);
      return;
    }
    if (action === "test-ssr-sound") { App.state.settings.sound = true; playCardAudio(5); UI.toast("♪ 正在播放 5★ 黄金圣衣降临交响音效"); render(); return; }
    if (action === "retry") { retryRequest(); return; }
    if (action === "warn-continue") { App.modal = null; render(); return; }
    if (action === "login-tab") { App.state.loginTab = id || "wx"; render(); return; }
    if (action === "login-phone") { login("phone"); return; }
    if (action === "login-wx") { login("wx"); return; }
    if (action === "sms") { UI.toast("验证码已填入（原型）"); const el = document.getElementById("sms"); if (el) el.value = "128608"; return; }
    if (action === "logout") { Api.logout().then(function () { go(App.end, "login"); }); return; }
    if (action === "toggle") {
      App.state.settings[id] = !App.state.settings[id];
      persist(); applyTheme(); render(); return;
    }
    if (action === "buy") { buy(id); return; }
    if (action === "convert-one") { convertOne(id); return; }
    if (action === "task") { doTask(id); return; }
    if (action === "realname") {
      const underage = !!(document.getElementById("rn-child") && document.getElementById("rn-child").checked);
      Api.submitRealname({
        name: (document.getElementById("rn-name") || {}).value,
        idNo: (document.getElementById("rn-id") || {}).value,
        underage: underage
      }).then(function () {
        UI.toast("实名认证已保存（仅本机示意）");
        go(App.end, "compliance");
      }).catch(function (e) { UI.toast(e.message || "提交失败"); });
      return;
    }
    if (action === "fake-ticket") { UI.toast("工单号 CS-" + Gacha.uid("").slice(0, 8).toUpperCase()); return; }
    if (action === "share-sim") { UI.toast("已生成分享卡片（示意）"); return; }
    if (action === "copy-link") {
      const link = "https://aicar.example.com/share/" + (App.params.id || "pool");
      if (navigator.clipboard) navigator.clipboard.writeText(link).catch(function(){});
      UI.toast("已复制链接（示意）"); return;
    }
    if (action === "hist-rarity") {
      go(App.end, "history", { id: id || "", rarity: t.getAttribute("data-rarity") }); return;
    }
    if (action === "back") {
      history.back();
      return;
    }

    if (goPage) {
      const params = {};
      if (id) params.id = id;
      if (t.getAttribute("data-rarity")) params.rarity = t.getAttribute("data-rarity");
      if (t.getAttribute("data-series")) params.series = t.getAttribute("data-series");
      if (t.getAttribute("data-batch")) params.batch = t.getAttribute("data-batch");
      go(App.end || "h5-pc", goPage, params);
    }
  }

  function onChange(e) {
    const t = e.target;
    const action = t.getAttribute("data-action");
    if (action === "switch-end") go(t.value, App.page === "hub" ? "home" : App.page, App.params);
    if (action === "switch-page") go(App.end, t.value, App.params);
    if (action === "theme-sel") setTheme(t.value);
    if (action === "os") {
      if (App.end === "mp") App.state.mpOS = t.value;
      else App.state.appOS = t.value;
      persist(); render();
    }
  }

  function onKey(e) {
    if (!App.end) return;
    const tag = (e.target && e.target.tagName) || "";
    if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;
    if (App.modal && App.modal.type === "confirm") {
      if (e.key === "Escape") { App.modal = null; render(); }
      if (e.key === "Enter") { doDraw(); }
      return;
    } else if (App.modal && e.key === "Escape") { App.modal = null; render(); return; }
    if (App.page === "draw") {
      if (e.key === "Escape") { e.preventDefault(); skipReveal(); }
      else if (e.key === " " || e.key === "Enter") { e.preventDefault(); advanceReveal(); }
      return;
    }
    if (App.page === "result" && (e.key === "r" || e.key === "R")) { e.preventDefault(); replayReveal(); }
  }

  let _touchX = 0, _touchY = 0;
  function onTouchStart(e) {
    if (!e.changedTouches || !e.changedTouches[0]) return;
    _touchX = e.changedTouches[0].clientX;
    _touchY = e.changedTouches[0].clientY;
  }
  function onTouchEnd(e) {
    if (App.page !== "draw" || !e.changedTouches || !e.changedTouches[0]) return;
    const dx = e.changedTouches[0].clientX - _touchX;
    const dy = e.changedTouches[0].clientY - _touchY;
    if (Math.abs(dx) < 40 && Math.abs(dy) < 40) return;
    if (Math.abs(dx) > Math.abs(dy) && dx < -50) skipReveal();
    else if (dy < -50) advanceReveal();
  }

  window.addEventListener("hashchange", () => { parseHash(); if (App.page !== "draw") clearTimers(); render(); if (App.page === "splash") later(() => { if (App.page === "splash") go(App.end, App.state.loggedIn ? "home" : "login"); }, 1400); });
  window.addEventListener("resize", scaleDevice);
  document.addEventListener("click", onClick);
  document.addEventListener("change", onChange);
  document.addEventListener("keydown", onKey);
  document.addEventListener("touchstart", onTouchStart, { passive: true });
  document.addEventListener("touchend", onTouchEnd, { passive: true });

  applyTheme();
  seedIfNeeded();
  parseHash();
  render();
  if (App.page === "splash" && App.end) {
    later(() => { if (App.page === "splash") go(App.end, App.state.loggedIn ? "home" : "login"); }, 1400);
  }

  window.App = App;
})();
