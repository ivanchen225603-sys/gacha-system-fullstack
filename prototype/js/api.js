/* AICar 用户端数据访问层（原型 Mock）
 *
 * 所有页面与交互只通过本文件的异步方法读写数据。
 * 接口清单与替换真实后端的步骤见仓库根目录 API.md。
 * 正式环境应由服务端权威结算抽卡、钱包与保底，本 Mock 仅供前端走查。
 */
(function (global) {
  const LATENCY = 160;

  function wait(ms) {
    return new Promise(function (resolve) {
      setTimeout(resolve, ms == null ? LATENCY : ms);
    });
  }

  function state() {
    return App.state;
  }

  function persist() {
    Store.save(App.state);
  }

  function err(code, message) {
    const e = new Error(message || code);
    e.code = code;
    return e;
  }

  function todayStamp() {
    return Store.today();
  }

  function ensureCoupons(s) {
    if (!Array.isArray(s.coupons) || !s.coupons.length) {
      s.coupons = defaultCoupons(s.wallet.ticket);
    }
  }

  function defaultCoupons(count) {
    const list = [];
    const n = Math.max(0, count || 0);
    for (let i = 0; i < n; i++) {
      const soon = i < 2;
      list.push({
        id: "cp-init-" + (i + 1),
        name: soon ? "即将到期的抽卡券" : "活动抽卡券",
        source: soon ? "登录活动" : (i < 6 ? "内测发放" : "任务奖励"),
        expire: soon ? "2026-11-20 23:59" : "2026-12-31 23:59",
        status: soon ? "soon" : "ok"
      });
    }
    return list;
  }

  function consumeCoupons(s, n) {
    ensureCoupons(s);
    s.coupons.sort(function (a, b) {
      return (a.status === "soon" ? 0 : 1) - (b.status === "soon" ? 0 : 1);
    });
    s.coupons.splice(0, n);
  }

  function grantCoupons(s, n, source) {
    ensureCoupons(s);
    for (let i = 0; i < n; i++) {
      s.coupons.push({
        id: Gacha.uid("cp"),
        name: "抽卡券",
        source: source || "奖励",
        expire: "2026-12-31 23:59",
        status: "ok"
      });
    }
  }

  /* ========== 启动 / 账户 ========== */

  async function getBootstrap() {
    await wait();
    const s = state();
    return {
      themes: DATA.THEMES,
      defaultTheme: s.settings.theme || "goldcloth",
      announcements: DATA.ANNOUNCEMENTS,
      activePools: DATA.POOLS.filter(function (p) { return p.status === "live"; }),
      rule: DATA.RULE,
      convert: DATA.CONVERT
    };
  }

  async function login(payload) {
    await wait(220);
    const s = state();
    s.loggedIn = true;
    if (payload && payload.method === "wx") s.user.name = "微信旅人";
    if (payload && payload.method === "os") s.user.name = "本机旅人";
    persist();
    return { user: s.user, wallet: s.wallet };
  }

  async function logout() {
    await wait(80);
    state().loggedIn = false;
    persist();
    return { ok: true };
  }

  async function getProfile() {
    await wait(80);
    const s = state();
    return { user: s.user, wallet: s.wallet, settings: s.settings };
  }

  async function updateSettings(patch) {
    await wait(80);
    Object.assign(state().settings, patch || {});
    persist();
    return { settings: state().settings };
  }

  async function submitRealname(payload) {
    await wait(240);
    const s = state();
    s.user.realname = true;
    s.user.underage = !!(payload && payload.underage);
    persist();
    return { user: s.user };
  }

  /* ========== 卡池 / 抽卡 ========== */

  async function getPools() {
    await wait();
    return {
      active: DATA.POOLS.filter(function (p) { return p.status === "live"; }),
      upcoming: DATA.POOLS.filter(function (p) { return p.status === "upcoming"; }),
      ended: DATA.POOLS.filter(function (p) { return p.status === "ended"; })
    };
  }

  async function getPool(poolId) {
    await wait();
    const pool = DATA.pool(poolId);
    if (!pool) throw err("NOT_FOUND", "卡池不存在");
    const s = state();
    return { pool: pool, pity: s.pity[pool.pityGroup], wallet: s.wallet };
  }

  async function getOdds(poolId) {
    await wait();
    return { pool: DATA.pool(poolId) || DATA.POOLS[0], rule: DATA.RULE };
  }

  /**
   * 执行一次抽取。服务端权威结算的占位实现。
   * @param {{poolId:string, count:1|10, pay:"free"|"ticket"|"diamond", iosMP?:boolean}} input
   * @returns {Promise<{batch:object, timeout?:boolean}>}
   */
  async function executeDraw(input) {
    await wait(state().settings.weakNet ? 480 : 200);
    const s = state();
    const pool = DATA.pool(input.poolId);
    if (!pool || pool.status !== "live") throw err("POOL_CLOSED", "当前卡池不可抽取");
    if (pool.totalLimit) {
      const used = (s.pity[pool.pityGroup] && s.pity[pool.pityGroup].used) || 0;
      if (used + input.count > pool.totalLimit) throw err("LIMIT", "超过新手池剩余次数");
    }
    const w = s.wallet;
    const need = input.count * (pool.cost || 160);
    const pay = input.pay;
    if (pay === "free") {
      if (w.freeToday <= 0) throw err("NO_FREE", "没有免费次数");
    } else if (pay === "ticket") {
      if (w.ticket < input.count) throw err("NO_TICKET", "抽卡券不足");
    } else if (pay === "diamond") {
      if (input.iosMP) throw err("PAY_BLOCKED", "当前端不可使用钻石抽取");
      if (w.diamond < need) throw err("NO_DIAMOND", "钻石不足，请使用抽卡券");
    } else {
      throw err("BAD_PAY", "未知支付方式");
    }

    let payLabel = "";
    if (pay === "free") {
      w.freeToday -= 1;
      payLabel = "免费单抽";
    } else if (pay === "ticket") {
      w.ticket -= input.count;
      consumeCoupons(s, input.count);
      payLabel = "抽卡券 ×" + input.count;
    } else {
      w.diamond -= need;
      payLabel = "钻石 " + need;
    }

    const pity = s.pity[pool.pityGroup];
    const rolled = input.count === 10
      ? Gacha.rollTen(pool, pity)
      : (function () {
          const one = Gacha.rollOne(pool, pity, pity.since4);
          return { items: [one], pity: one.pity };
        })();

    const items = rolled.items.map(function (it) {
      const card = DATA.card(it.cardId);
      const owned = s.inventory[it.cardId] && s.inventory[it.cardId].count > 0;
      const conv = Gacha.convertOf(card, owned);
      if (owned) s.inventory[it.cardId].count += 1;
      else s.inventory[it.cardId] = { count: 1, isNew: true };
      if (!conv.isNew) {
        w.diamond += conv.diamond;
        w.dust += conv.dust;
      }
      return Object.assign({}, it, {
        isNew: conv.isNew,
        convertDiamond: conv.diamond,
        convertDust: conv.dust
      });
    });

    s.pity[pool.pityGroup] = rolled.pity;
    if (pool.pityGroup === "beginner") {
      s.pity.beginner.used = (s.pity.beginner.used || 0) + input.count;
    }

    const requestId = Gacha.uid("req");
    const batch = {
      id: Gacha.uid("batch"),
      requestId: requestId,
      poolId: pool.id,
      poolName: pool.name,
      time: UI.nowStr(),
      payLabel: payLabel,
      diamondSpent: pay === "diamond" ? need : 0,
      items: items
    };

    const dustGain = items.reduce(function (a, i) { return a + (i.convertDust || 0); }, 0);
    const diaGain = items.reduce(function (a, i) { return a + (i.convertDiamond || 0); }, 0);
    (s.ledger || (s.ledger = [])).push({
      id: Gacha.uid("lg"),
      time: batch.time,
      reason: (input.count === 10 ? "十连" : "单抽") + " · " + pool.name,
      diamond: (pay === "diamond" ? -need : 0) + diaGain,
      ticket: pay === "ticket" ? -input.count : 0,
      dust: dustGain
    });

    s.lastRequest = { id: requestId, poolName: pool.name, count: input.count, payLabel: payLabel, batch: batch, status: "pending" };
    s.lastBatch = batch;
    s.sessionPulls += input.count;
    if (s.sessionPulls === 50 || s.sessionPulls === 100) s.pendingConsumeWarn = true;
    if (input.count === 10) markTaskDone("t4");
    if (Object.keys(s.inventory).length >= 10) markTaskDone("t5");

    if (s.settings.weakNet) {
      s.lastRequest.status = "failed";
      persist();
      return { batch: batch, timeout: true };
    }

    s.history.unshift(batch);
    s.lastRequest.status = "done";
    persist();
    return { batch: batch, timeout: false };
  }

  async function resolveRequest(requestId) {
    await wait(220);
    const s = state();
    const req = s.lastRequest;
    if (!req || (requestId && req.id !== requestId) || !req.batch) {
      throw err("NO_REQUEST", "没有可回查的请求");
    }
    if (req.status !== "done") {
      s.history.unshift(req.batch);
      req.status = "done";
    }
    s.lastBatch = req.batch;
    persist();
    return { batch: req.batch };
  }

  async function getHistory(filters) {
    await wait();
    const s = state();
    const f = filters || {};
    let list = s.history.slice();
    if (f.poolId) list = list.filter(function (b) { return b.poolId === f.poolId; });
    return { batches: list };
  }

  async function getBatch(batchId) {
    await wait();
    const s = state();
    const b = s.history.find(function (x) { return x.id === batchId; }) || s.lastBatch;
    if (!b) throw err("NOT_FOUND", "找不到该批次");
    return { batch: b };
  }

  async function getStats() {
    await wait();
    const s = state();
    const items = [];
    s.history.forEach(function (b) { b.items.forEach(function (i) { items.push(i); }); });
    return { items: items, history: s.history, inventory: s.inventory };
  }

  /* ========== 收集 ========== */

  async function getGallery() {
    await wait();
    return { cards: DATA.CARDS, inventory: state().inventory };
  }

  async function getCard(cardId) {
    await wait();
    const card = DATA.card(cardId);
    if (!card) throw err("NOT_FOUND", "卡牌不存在");
    return { card: card, inventory: state().inventory[cardId] || null, convert: DATA.CONVERT[card.rarity] };
  }

  async function getBag() {
    await wait();
    const s = state();
    const items = Object.keys(s.inventory).map(function (id) {
      return Object.assign({ card: DATA.card(id) }, s.inventory[id]);
    }).filter(function (x) { return x.card; });
    return { items: items, wallet: s.wallet };
  }

  async function convertCard(cardId) {
    await wait(180);
    const s = state();
    const inv = s.inventory[cardId];
    if (!inv || inv.count <= 1) throw err("NO_DUP", "没有可转化的重复");
    const card = DATA.card(cardId);
    const table = DATA.CONVERT[card.rarity] || { diamond: 5, dust: 1 };
    inv.count -= 1;
    s.wallet.diamond += table.diamond;
    s.wallet.dust += table.dust;
    s.ledger.push({
      id: Gacha.uid("lg"),
      time: UI.nowStr(),
      reason: "重复转化 · " + card.name,
      diamond: table.diamond,
      ticket: 0,
      dust: table.dust
    });
    persist();
    return { convert: table, inventory: inv, wallet: s.wallet };
  }

  /* ========== 资源 ========== */

  async function getWallet() {
    await wait(80);
    return { wallet: state().wallet };
  }

  async function getLedger() {
    await wait();
    return { ledger: (state().ledger || []).slice().reverse() };
  }

  async function getShop() {
    await wait();
    return { items: DATA.SHOP, wallet: state().wallet };
  }

  async function redeem(itemId) {
    await wait(200);
    const s = state();
    const item = DATA.SHOP.find(function (x) { return x.id === itemId; });
    if (!item || !item.enabled) throw err("UNAVAILABLE", "该商品未开放");
    if (s.wallet.dust < item.price) throw err("NO_DUST", "星尘不足");
    s.wallet.dust -= item.price;
    if (item.type === "ticket") {
      s.wallet.ticket += item.amount;
      grantCoupons(s, item.amount, "商店兑换");
    }
    if (item.type === "badge") s.user.badge = "限定纪念铭牌";
    s.ledger.push({
      id: Gacha.uid("lg"),
      time: UI.nowStr(),
      reason: "兑换 · " + item.name,
      diamond: 0,
      ticket: item.type === "ticket" ? item.amount : 0,
      dust: -item.price
    });
    persist();
    return { wallet: s.wallet, item: item };
  }

  async function getTasks() {
    await wait();
    return { tasks: DATA.TASKS, progress: state().tasks };
  }

  async function claimTask(taskId) {
    await wait(160);
    const s = state();
    const t = DATA.TASKS.find(function (x) { return x.id === taskId; });
    if (!t) throw err("NOT_FOUND", "任务不存在");
    const st = s.tasks[taskId] || "todo";
    if (st === "claimed") throw err("CLAIMED", "已领取");
    if (!(t.action === "claim" || st === "done")) {
      return { needGoto: t.action, progress: s.tasks };
    }
    if (t.type === "ticket") {
      s.wallet.ticket += t.amount;
      grantCoupons(s, t.amount, "任务 · " + t.name);
    }
    if (t.type === "diamond") s.wallet.diamond += t.amount;
    if (t.type === "dust") s.wallet.dust += t.amount;
    s.tasks[taskId] = "claimed";
    s.ledger.push({
      id: Gacha.uid("lg"),
      time: UI.nowStr(),
      reason: "任务 · " + t.name,
      diamond: t.type === "diamond" ? t.amount : 0,
      ticket: t.type === "ticket" ? t.amount : 0,
      dust: t.type === "dust" ? t.amount : 0
    });
    persist();
    return { reward: t.reward, wallet: s.wallet };
  }

  async function getTickets() {
    await wait();
    const s = state();
    ensureCoupons(s);
    if (s.coupons.length !== s.wallet.ticket) {
      /* 保持余额为准：多补少裁 */
      if (s.coupons.length < s.wallet.ticket) grantCoupons(s, s.wallet.ticket - s.coupons.length, "余额对齐");
      else s.coupons.length = s.wallet.ticket;
      persist();
    }
    return { tickets: s.wallet.ticket, coupons: s.coupons.slice() };
  }

  async function getNews() {
    await wait();
    return { announcements: DATA.ANNOUNCEMENTS };
  }

  async function getNewsDetail(id) {
    await wait();
    const n = DATA.ANNOUNCEMENTS.find(function (x) { return x.id === id; }) || DATA.ANNOUNCEMENTS[0];
    return { news: n };
  }

  async function getShare(params) {
    await wait();
    const s = state();
    const pool = DATA.pool(params && params.poolId) || DATA.POOLS[0];
    const batch = (params && params.batchId)
      ? s.history.find(function (b) { return b.id === params.batchId; })
      : s.lastBatch;
    return { pool: pool, batch: batch || null, user: s.user };
  }

  async function getThemes() {
    await wait(40);
    return { themes: DATA.THEMES, current: state().settings.theme };
  }

  async function setTheme(id) {
    await wait(40);
    if (!DATA.THEMES.some(function (t) { return t.id === id; })) throw err("BAD_THEME", "未知主题");
    state().settings.theme = id;
    persist();
    return { theme: id };
  }

  async function getHelp() {
    await wait();
    return { faq: DATA.FAQ };
  }

  async function getCompliance() {
    await wait();
    return { rule: DATA.RULE, realname: state().user.realname };
  }

  function markTaskDone(id) {
    const s = state();
    if (!s.tasks[id] || s.tasks[id] === "todo") s.tasks[id] = "done";
  }

  global.Api = {
    LATENCY: LATENCY,
    getBootstrap: getBootstrap,
    login: login,
    logout: logout,
    getProfile: getProfile,
    updateSettings: updateSettings,
    submitRealname: submitRealname,
    getPools: getPools,
    getPool: getPool,
    getOdds: getOdds,
    executeDraw: executeDraw,
    resolveRequest: resolveRequest,
    getHistory: getHistory,
    getBatch: getBatch,
    getStats: getStats,
    getGallery: getGallery,
    getCard: getCard,
    getBag: getBag,
    convertCard: convertCard,
    getWallet: getWallet,
    getLedger: getLedger,
    getShop: getShop,
    redeem: redeem,
    getTasks: getTasks,
    claimTask: claimTask,
    getTickets: getTickets,
    getNews: getNews,
    getNewsDetail: getNewsDetail,
    getShare: getShare,
    getThemes: getThemes,
    setTheme: setTheme,
    getHelp: getHelp,
    getCompliance: getCompliance,
    markTaskDone: markTaskDone
  };
})(window);
