
(function (global) {
  const esc = (s) => String(s == null ? "" : s)
    .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

  const fmt = (n) => Number(n || 0).toLocaleString("zh-CN");

  const stars = (r) => "★".repeat(r);

  const rarityLabel = (r) => (r === 5 ? "SSR" : r === 4 ? "SR" : r === 3 ? "R" : "N");

  function pad(n) { return String(n).padStart(2, "0"); }

  function fmtDate(iso) {
    if (!iso) return "长期开放";
    const d = new Date(iso);
    return d.getFullYear() + "-" + pad(d.getMonth() + 1) + "-" + pad(d.getDate()) + " " + pad(d.getHours()) + ":" + pad(d.getMinutes());
  }

  function countdown(iso) {
    if (!iso) return "长期开放";
    const t = new Date(iso).getTime() - Date.now();
    if (t <= 0) return "已结束";
    const d = Math.floor(t / 86400000);
    const h = Math.floor((t % 86400000) / 3600000);
    const m = Math.floor((t % 3600000) / 60000);
    const s = Math.floor((t % 60000) / 1000);
    if (d > 0) return "剩余 " + d + " 天 " + pad(h) + ":" + pad(m) + ":" + pad(s);
    return "剩余 " + pad(h) + ":" + pad(m) + ":" + pad(s);
  }

  function nowStr() {
    const d = new Date();
    return d.getFullYear() + "-" + pad(d.getMonth() + 1) + "-" + pad(d.getDate()) + " " +
      pad(d.getHours()) + ":" + pad(d.getMinutes()) + ":" + pad(d.getSeconds());
  }

  function clock() {
    const d = new Date();
    return pad(d.getHours()) + ":" + pad(d.getMinutes());
  }

  function carSVG(card, w, h) {
    const c = card.color || "#c9a056";
    const c2 = shade(c, -40);
    const c3 = shade(c, 50);
    const uid = String(card.id || "x") + "-g";
    return `<svg class="car-svg saint-svg" viewBox="0 0 200 140" width="${w||200}" height="${h||140}" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
      <defs>
        <linearGradient id="${uid}" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stop-color="${c3}"/>
          <stop offset="1" stop-color="${c2}"/>
        </linearGradient>
        <radialGradient id="${uid}-g" cx="50%" cy="30%" r="70%">
          <stop offset="0" stop-color="#fff" stop-opacity=".28"/>
          <stop offset="1" stop-color="#000" stop-opacity="0"/>
        </radialGradient>
      </defs>
      <rect width="200" height="140" fill="url(#${uid}-g)"/>
      <g fill="${c3}" opacity=".7">
        <circle cx="36" cy="28" r="1.4"/><circle cx="58" cy="18" r="1.1"/>
        <circle cx="90" cy="14" r="1.3"/><circle cx="126" cy="20" r="1.2"/>
        <circle cx="160" cy="16" r="1.4"/><circle cx="178" cy="32" r="1"/>
        <circle cx="24" cy="48" r="1"/><circle cx="170" cy="50" r="1.1"/>
      </g>
      <path d="M100 22 L108 36 L124 38 L112 50 L116 66 L100 58 L84 66 L88 50 L76 38 L92 36 Z" fill="${c3}" opacity=".85"/>
      <ellipse cx="100" cy="126" rx="48" ry="7" fill="rgba(0,0,0,.35)"/>
      <path d="M70 118 C72 86 80 72 100 70 C120 72 128 86 130 118 Z" fill="url(#${uid})" stroke="${c}" stroke-width="1"/>
      <path d="M78 90 C86 78 114 78 122 90 L118 112 H82 Z" fill="${c3}" opacity=".35"/>
      <circle cx="100" cy="58" r="14" fill="url(#${uid})" stroke="${c3}" stroke-width="2"/>
      <path d="M86 54 Q100 44 114 54 L110 64 Q100 70 90 64 Z" fill="${c2}"/>
      <path d="M58 96 L78 88 L80 118 H60 Z" fill="url(#${uid})" stroke="${c}" stroke-width=".8"/>
      <path d="M142 96 L122 88 L120 118 H140 Z" fill="url(#${uid})" stroke="${c}" stroke-width=".8"/>
    </svg>`;
  }

  function cardArt(card, w, h) {
    const svg = carSVG(card, w, h);
    if (!card || !card.image) return svg;
    return `<img class="card-art" src="${esc(card.image)}" alt="" onerror="this.style.display='none';var f=this.nextElementSibling;if(f)f.style.display='flex'">
      <div class="svg-fallback" style="display:none">${svg}</div>`;
  }

  function shade(hex, amt) {
    const h = hex.replace("#", "");
    const n = parseInt(h.length === 3 ? h.split("").map((x) => x + x).join("") : h, 16);
    const r = Math.max(0, Math.min(255, (n >> 16) + amt));
    const g = Math.max(0, Math.min(255, ((n >> 8) & 255) + amt));
    const b = Math.max(0, Math.min(255, (n & 255) + amt));
    return "#" + [r, g, b].map((x) => x.toString(16).padStart(2, "0")).join("");
  }

  function bodyPath(style) {
    return function (uid, c) {
      const glass = "#d8e8f8";
      if (style === "super") {
        return `<path d="M30 96 L46 78 C58 62 70 52 96 50 L150 52 C168 54 176 64 182 78 L186 96 Z" fill="url(#${uid})" stroke="${c}" stroke-width="1"/>
          <path d="M70 62 L96 54 L140 56 L148 70 L78 72 Z" fill="${glass}" opacity=".55"/>
          <path d="M30 96 H186 L180 104 H36 Z" fill="url(#${uid}-g)"/>
          <circle cx="58" cy="102" r="14" fill="#1a1a1a" stroke="#ccc" stroke-width="3"/>
          <circle cx="154" cy="102" r="14" fill="#1a1a1a" stroke="#ccc" stroke-width="3"/>
          <rect x="20" y="84" width="12" height="6" rx="2" fill="#ffe08a"/>
          <rect x="178" y="80" width="8" height="10" rx="2" fill="#ff5a5a"/>`;
      }
      if (style === "concept") {
        return `<path d="M24 98 C40 70 70 46 100 44 C140 42 170 62 186 92 L186 100 H24 Z" fill="url(#${uid})" stroke="${c}" stroke-width="1"/>
          <path d="M60 70 C80 52 120 50 150 68 L140 86 H70 Z" fill="${glass}" opacity=".5"/>
          <ellipse cx="100" cy="70" rx="16" ry="10" fill="${glass}" opacity=".25"/>
          <circle cx="56" cy="102" r="13" fill="#111" stroke="#eee" stroke-width="3"/>
          <circle cx="154" cy="102" r="13" fill="#111" stroke="#eee" stroke-width="3"/>
          <path d="M24 90 L14 86 L16 94 Z" fill="#ffe08a"/>
          <path d="M186 88 L196 80 L196 96 Z" fill="#7b93ff"/>`;
      }
      if (style === "suv") {
        return `<path d="M28 98 L36 74 L70 58 H140 L174 74 L184 98 Z" fill="url(#${uid})" stroke="${c}" stroke-width="1"/>
          <path d="M74 62 H136 L148 76 H70 Z" fill="${glass}" opacity=".5"/>
          <rect x="28" y="96" width="156" height="10" fill="url(#${uid}-g)"/>
          <circle cx="58" cy="106" r="15" fill="#1a1a1a" stroke="#ccc" stroke-width="3"/>
          <circle cx="150" cy="106" r="15" fill="#1a1a1a" stroke="#ccc" stroke-width="3"/>
          <rect x="20" y="86" width="10" height="8" rx="1" fill="#ffe08a"/>
          <rect x="174" y="86" width="10" height="8" rx="1" fill="#ff6a4a"/>`;
      }
      if (style === "hatch") {
        return `<path d="M36 98 L44 80 C52 66 66 60 86 60 H132 L160 78 L170 98 Z" fill="url(#${uid})" stroke="${c}" stroke-width="1"/>
          <path d="M88 64 H128 L146 80 H84 Z" fill="${glass}" opacity=".55"/>
          <circle cx="62" cy="102" r="13" fill="#1a1a1a" stroke="#ddd" stroke-width="3"/>
          <circle cx="146" cy="102" r="13" fill="#1a1a1a" stroke="#ddd" stroke-width="3"/>
          <rect x="30" y="86" width="10" height="6" rx="2" fill="#ffe08a"/>`;
      }
      // sedan
      return `<path d="M26 98 L40 80 C52 66 68 58 90 58 H130 C150 58 164 70 178 86 L186 98 Z" fill="url(#${uid})" stroke="${c}" stroke-width="1"/>
        <path d="M74 62 H128 L146 80 H70 Z" fill="${glass}" opacity=".55"/>
        <circle cx="58" cy="102" r="14" fill="#1a1a1a" stroke="#ccc" stroke-width="3"/>
        <circle cx="152" cy="102" r="14" fill="#1a1a1a" stroke="#ccc" stroke-width="3"/>
        <rect x="20" y="86" width="12" height="6" rx="2" fill="#ffe08a"/>
        <rect x="176" y="86" width="10" height="8" rx="1" fill="#ff5a5a"/>`;
    };
  }

  function faceStyle(card) {
    const map = { 5: "var(--rarity-5-bg)", 4: "var(--rarity-4-bg)", 3: "var(--rarity-3-bg)" };
    return map[card.rarity] || map[3];
  }

  function carFace(card, opt) {
    opt = opt || {};
    const owned = opt.owned;
    const sil = opt.silhouette && !owned;
    const cls = "car-face r" + card.rarity + (sil ? " sil" : "") + (opt.cls ? " " + opt.cls : "");
    const name = sil ? "尚未收入" : esc(card.name);
    const title = sil ? "???" : esc(card.title);
    const newb = opt.isNew ? `<span class="tag new">新</span>` : "";
    const cnt = opt.count > 1 ? `<span class="tag" style="position:absolute;bottom:8px;right:6px">×${opt.count}</span>` : "";
    const click = opt.go ? ` data-go="${opt.go}" data-id="${card.id}"` : "";
    return `<button class="${cls}" style="background:${faceStyle(card)}"${click}>
      <div class="stars r${card.rarity}">${stars(card.rarity)}</div>
      ${newb}
      <div class="artbox">${cardArt(card)}</div>
      <div class="meta"><div class="nm">${name}</div><div class="tt">${title}</div></div>
      ${cnt}
    </button>`;
  }

  function walletChips(state, opts) {
    opts = opts || {};
    const w = state.wallet;
    const hideDiamondPay = opts.iosMP;
    let html = `<div class="wallet-bar">`;
    if (!hideDiamondPay) html += `<span class="chip" data-go="wallet" title="钻石">◆ <b>${fmt(w.diamond)}</b></span>`;
    html += `<span class="chip" data-go="tickets" title="抽卡券">券 <b>${fmt(w.ticket)}</b></span>`;
    if (w.freeToday > 0) html += `<span class="chip" data-go="tasks">免费 <b>${w.freeToday}</b></span>`;
    if (opts.dust) html += `<span class="chip" data-go="shop">星尘 <b>${fmt(w.dust)}</b></span>`;
    html += `</div>`;
    return html;
  }

  function pityBlock(pool, state) {
    const p = state.pity[pool.pityGroup] || { count: 0, guaranteedUp: false };
    const left = Math.max(0, 90 - p.count);
    const pct = Math.min(100, (p.count / 90) * 100);
    const soft = p.count >= 74;
    const warn = soft ? " warn" : "";
    const up = pool.hasUp && p.guaranteedUp ? `<span class="tag">下次 5 星必为 UP</span>` : "";
    const beginner = pool.totalLimit ? ` · 已抽 ${p.used || 0}/${pool.totalLimit}` : "";
    return `<div class="pity">
      <div class="pity-top">
        <span>保底进度 · 已垫 <b>${p.count}</b> 抽</span>
        <span>距 5 星硬保底 <b>${left}</b> 抽 ${up}</span>
      </div>
      <div class="bar${warn}"><i style="width:${pct}%"></i></div>
      <div class="hint">${esc(pool.shareWith)}${beginner}${soft ? " · 已进入概率提升区间（综合概率见公示）" : ""}</div>
    </div>`;
  }

  function statusBar(os) {
    const bat = os === "android" ? "电池 86%" : "■■■";
    return `<div class="status-bar"><span>${clock()}</span><span class="icons">${os === "android" ? "LTE  86%" : "●●●●  5G  "}${os === "ios" ? "🔋" : ""}</span></div>`;
  }

  const TAB = [
    { id: "home", name: "卡池", icon: "◇" },
    { id: "gallery", name: "图鉴", icon: "▣" },
    { id: "bag", name: "背包", icon: "▢" },
    { id: "profile", name: "我的", icon: "○" }
  ];

  function tabbar(page) {
    const root = ["home", "pool", "draw", "result"].includes(page) ? "home"
      : ["gallery", "card"].includes(page) ? "gallery"
      : ["bag", "shop", "wallet", "tickets", "convert"].includes(page) ? "bag"
      : "profile";
    return `<nav class="tabbar">${TAB.map((t) =>
      `<button data-go="${t.id}" class="${t.id === root ? "on" : ""}"><span class="ico">${t.icon}</span>${t.name}</button>`
    ).join("")}</nav>`;
  }

  const PCNAV = [
    { id: "home", name: "卡池" },
    { id: "gallery", name: "图鉴" },
    { id: "bag", name: "背包" },
    { id: "history", name: "记录" },
    { id: "shop", name: "商店" },
    { id: "news", name: "公告" },
    { id: "odds", name: "公示" }
  ];

  function pcTop(page, state) {
    return `<div class="pc-top">
      <div class="logo">AICAR 圣域</div>
      <nav class="pc-nav">${PCNAV.map((t) =>
        `<button class="${t.id === page || (page === "pool" && t.id === "home") ? "on" : ""}" data-go="${t.id}">${t.name}</button>`
      ).join("")}</nav>
      ${walletChips(state)}
      <button class="chip" data-go="profile">${esc(state.user.name)}</button>
    </div>`;
  }

  const TITLES = {
    splash: "AICar 圣域", login: "登录", home: "卡池", pool: "卡池详情", draw: "抽卡",
    result: "抽卡结果", retry: "结果回查", history: "抽卡记录", batch: "批次详情",
    stats: "抽卡统计", gallery: "图鉴", card: "圣衣详情", bag: "背包",
    convert: "重复转化", shop: "兑换商店", wallet: "钱包", ledger: "货币流水",
    tasks: "任务", tickets: "券包", odds: "概率公示", news: "公告", "news-detail": "公告详情",
    profile: "我的", settings: "设置", themes: "主题", help: "帮助与客服",
    compliance: "合规与防沉迷", realname: "实名认证", share: "分享"
  };

  function toast(msg) {
    const host = document.querySelector(".phone-screen") || document.querySelector(".desk-screen") || document.getElementById("app");
    if (!host) return;
    let wrap = host.querySelector(".toast-wrap");
    if (!wrap) {
      wrap = document.createElement("div");
      wrap.className = "toast-wrap";
      host.appendChild(wrap);
    }
    wrap.innerHTML = `<div class="toast">${esc(msg)}</div>`;
    clearTimeout(toast._t);
    toast._t = setTimeout(() => { wrap.innerHTML = ""; }, 2200);
  }

  function emptyState(title, hint, actionHtml) {
    return `<div class="empty"><div class="big">◇</div><div>${esc(title || "暂无内容")}</div>
      ${hint ? `<p class="sub" style="margin-top:8px">${hint}</p>` : ""}
      ${actionHtml || ""}</div>`;
  }

  global.UI = {
    esc, fmt, stars, rarityLabel, fmtDate, countdown, nowStr, clock, emptyState,
    carSVG, cardArt, carFace, walletChips, pityBlock, statusBar, tabbar, pcTop, TITLES, toast, faceStyle
  };
})(window);
