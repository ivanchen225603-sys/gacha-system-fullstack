/* 本地状态：钱包、保底、图鉴、记录、设置（localStorage） */
(function (global) {
  const KEY = "aicar-prototype-v1";

  function today() {
    const d = new Date();
    const z = (n) => String(n).padStart(2, "0");
    return d.getFullYear() + "-" + z(d.getMonth() + 1) + "-" + z(d.getDate());
  }

  function defaultState() {
    return {
      loggedIn: false,
      user: { name: "旅人 001", phone: "138****1208", uid: "10086001", realname: false, underage: false, badge: "" },
      wallet: { diamond: 12800, ticket: 12, dust: 35, freeToday: 1, freeDate: today() },
      pity: {
        limited: { count: 62, guaranteedUp: true, since4: 3 },
        permanent: { count: 14, guaranteedUp: false, since4: 2 },
        beginner: { count: 0, guaranteedUp: false, since4: 0, used: 0 }
      },
      inventory: {},
      history: [],
      ledger: [
        { id: "lg-init-1", time: "2026-11-13 18:00:00", reason: "内测发放", diamond: 12800, ticket: 10, dust: 20, sign: 1 },
        { id: "lg-init-2", time: "2026-11-13 18:01:00", reason: "登录活动", diamond: 0, ticket: 2, dust: 15, sign: 1 }
      ],
      tasks: {},
      newsRead: {},
      shopBought: {},
      coupons: [],
      settings: {
        theme: "goldcloth",
        reduceMotion: false,
        vibration: true,
        skipDefault: false,
        weakNet: false,
        sound: true
      },
      lastRequest: null,
      sessionPulls: 0,
      pendingConsumeWarn: false,
      mpOS: "ios",
      appOS: "ios"
    };
  }

  function fillCoupons(s) {
    if (Array.isArray(s.coupons) && s.coupons.length) return s;
    const n = (s.wallet && s.wallet.ticket) || 0;
    const list = [];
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
    s.coupons = list;
    return s;
  }

  function load() {
    try {
      const raw = localStorage.getItem(KEY);
      if (!raw) return fillCoupons(defaultState());
      const s = Object.assign(defaultState(), JSON.parse(raw));
      s.wallet = Object.assign(defaultState().wallet, s.wallet);
      s.settings = Object.assign(defaultState().settings, s.settings);
      s.pity = Object.assign(defaultState().pity, s.pity);
      if (s.wallet.freeDate !== today()) {
        s.wallet.freeToday = 1;
        s.wallet.freeDate = today();
        Object.keys(s.tasks).forEach((k) => {
          if (String(k).startsWith("t1") || String(k).startsWith("t2") || String(k).startsWith("t3")) {
            /* daily reset handled by date stamp below */
          }
        });
        s.dailyStamp = today();
        // reset daily task claims
        ["t1", "t2", "t3"].forEach((id) => { delete s.tasks[id]; });
      }
      return fillCoupons(s);
    } catch (e) {
      return fillCoupons(defaultState());
    }
  }

  function save(state) {
    try { localStorage.setItem(KEY, JSON.stringify(state)); } catch (e) {}
  }

  function reset() {
    const theme = (load().settings || {}).theme || "star";
    const s = defaultState();
    s.settings.theme = theme;
    save(s);
    return s;
  }

  global.Store = { KEY, load, save, reset, defaultState, today };
})(window);
