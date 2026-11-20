
(function (global) {
  const P = {};

  function poolStatus(p) {
    if (p.status === "live") return `<span class="tag live">进行中</span>`;
    if (p.status === "upcoming") return `<span class="tag soon">预告</span>`;
    return `<span class="tag end">已结束</span>`;
  }

  P.hub = function (ctx) {
    const themes = DATA.THEMES.map((t) => {
      const on = ctx.state.settings.theme === t.id ? " on" : "";
      return `<button class="theme-mini${on}" data-action="theme" data-id="${t.id}">
        <div class="swatches">${t.swatches.map((c) => `<i style="background:${c}"></i>`).join("")}</div>
        <b>${t.name}</b><span>${t.desc}</span>
      </button>`;
    }).join("");
    const ends = DATA.ENDS.map((e) => `<button class="end-card" data-action="enter" data-end="${e.id}">
      <div class="tag">${e.short}</div>
      <h3>${e.name}</h3>
      <p>${e.desc}</p>
      <span class="btn sm primary" style="margin-top:10px">进入此端</span>
    </button>`).join("");
    const groups = {};
    DATA.PAGES.forEach((p) => { (groups[p.group] = groups[p.group] || []).push(p); });
    const dir = Object.keys(groups).map((g) => `<div class="dir-col"><h3>${g}</h3>${
      groups[g].map((p) => `<div class="dir-item"><span>${p.name} <span class="pill ${p.p.toLowerCase()}">${p.p}</span></span>
        <span>${DATA.ENDS.map((e) => `<button data-action="enter" data-end="${e.id}" data-page="${p.id}">${e.short}</button>`).join("")}</span>
      </div>`).join("")
    }</div>`).join("");
    return `<div class="hub">
      <div class="hub-hero">
        <div>
          <div class="hub-kicker">AICAR 抽卡系统 · 圣斗士主题内部原型</div>
          <h1>圣域 原型体验台</h1>
          <p class="hub-sub">一套可点击的静态原型，覆盖 H5 桌面、H5 移动、微信小程序与 App。卡面已换为圣斗士星矢主题（仅供内部交流）。抽卡带真实保底计数，主题可切换并写入本地。首版无充值，文案均为简体中文。</p>
        </div>
        <div class="hub-actions">
          <button class="btn" data-action="reset">重置模拟数据</button>
          <button class="btn soft" data-action="hub-note">阅读说明</button>
        </div>
      </div>
      <div class="end-grid">${ends}</div>
      <div class="hub-sec"><h2>主题预览</h2><div class="theme-row">${themes}</div></div>
      <div class="hub-sec"><h2>页面目录 · 可跳转任意端</h2><div class="page-dir">${dir}</div></div>
      <p class="hub-note">默认规则：单抽 160 / 十连 1600，90 抽硬保底，第 74 抽起 SSR 每抽 +6%，UP 大保底，十连至少一张 SR 及以上。转化 N/R/SR/SSR = 5/20/100/500 钻。小程序可在工具栏切换 iOS / Android；iOS 小程序仅保留免费抽与券抽。PC 端确认弹窗支持 Enter 确认、Esc 取消。本原型不访问网络，可直接双击 index.html 打开。</p>
    </div>`;
  };

  P.splash = function () {
    return `<div class="splash star-dots">
      <div class="splash-center">
        <div class="mark">${UI.carSVG({ id: "logo", color: "#e8c15a", style: "gold" }, 72, 50)}</div>
        <h1>圣域</h1>
        <p>AICAR  SANCTUARY</p>
      </div>
      <div class="boot">正在启动资源与主题…</div>
    </div>`;
  };

  P.login = function (ctx) {
    const mp = ctx.end === "mp";
    const app = ctx.end === "app";
    const hasTabs = mp || app;
    const activeTab = hasTabs ? (ctx.state.loginTab || "wx") : "phone";
    const fanIds = ["c5_03", "c5_08", "c5_01", "c5_10", "c5_16"];
    const fanCards = fanIds.map((id, idx) => {
      const c = DATA.card(id) || DATA.CARDS[idx];
      return `<div class="login-bg-card pos-${idx + 1}">
        <div class="login-bg-card__inner" style="background:${UI.faceStyle(c)}">
          <div class="login-bg-card__stars r5">★★★★★</div>
          <div class="login-bg-card__art">${UI.cardArt(c, 220, 160)}</div>
          <div class="login-bg-card__meta">
            <b>${UI.esc(c.name)}</b>
            <span>${UI.esc(c.title)}</span>
          </div>
        </div>
      </div>`;
    }).join("");

    const bannerCards = ["c5_03", "c5_01", "c5_10"].map((id, idx) => {
      const c = DATA.card(id) || DATA.CARDS[idx];
      return `<div class="login-banner-card bpos-${idx + 1}" style="background:${UI.faceStyle(c)}">
        ${UI.cardArt(c, 96, 72)}
      </div>`;
    }).join("");

    const tabsHtml = hasTabs ? `<div class="login-tabs" role="tablist">
      <button class="login-tab ${activeTab === "wx" ? "on" : ""}" data-action="login-tab" data-id="wx" role="tab">
        微信一键登录
      </button>
      <button class="login-tab ${activeTab === "phone" ? "on" : ""}" data-action="login-tab" data-id="phone" role="tab">
        手机号登录
      </button>
    </div>` : "";

    const wxPanelHtml = `<div class="login-card-body">
      <div class="login-wx-hero">
        <div class="login-wx-orb">✦</div>
        <h3>${mp ? "微信小程序一键授权" : "App 微信快捷授权"}</h3>
        <p>授权后自动同步圣域通行证，无需记忆密码，抽卡保底与圣衣图鉴跨端实时互通。</p>
      </div>
      <div class="login-agree-row">
        <span class="login-check">✓</span>
        <span>我已阅读并同意《用户协议》与《隐私政策》</span>
      </div>
      <button class="btn primary lg block" data-action="login-wx">
        ${mp ? "✦ 微信一键授权登录" : "✦ 微信一键登录"}
      </button>
      ${app && ctx.state.appOS === "ios" ? `<p class="muted" style="text-align:center;font-size:11px;margin:2px 0 0">iOS 端同步支持微信授权与手机号通行证</p>` : ""}
      <div class="login-guest-bar">
        <button class="login-skip-btn" data-go="home">跳过，先看看卡池 →</button>
      </div>
    </div>`;

    const phonePanelHtml = `<div class="login-card-body">
      <div class="login-form-subhead">
        <span>手机号验证码登录</span>
        <button class="login-demo-pill" data-action="sms" title="自动填入演示验证码">填入体验码</button>
      </div>
      <div class="field">
        <label>手机号</label>
        <div class="login-input-shell">
          <span class="login-prefix">+86</span>
          <input id="phone" maxlength="11" placeholder="请输入手机号" value="13800008888">
        </div>
      </div>
      <div class="field">
        <label>验证码</label>
        <div class="sms-row">
          <div class="login-input-shell" style="flex:1">
            <span class="login-prefix">✦</span>
            <input id="sms" maxlength="6" placeholder="6 位验证码" value="128608">
          </div>
          <button class="btn sm soft" data-action="sms" style="height:44px;padding:0 14px;border-radius:12px">获取验证码</button>
        </div>
        <div class="login-tip-bar">
          <span class="dot">●</span>
          <span>开发联调阶段：任意 4~6 位验证码均可通过</span>
        </div>
      </div>
      <div class="login-agree-row">
        <span class="login-check">✓</span>
        <span>我已阅读并同意《用户协议》与《隐私政策》</span>
      </div>
      <button class="btn primary lg block" data-action="login-phone">登录</button>
      <div class="login-guest-bar">
        <button class="login-skip-btn" data-go="home">跳过，先看看卡池 →</button>
      </div>
    </div>`;

    return `<div class="login-stage">
      <div class="login-bg-stage" aria-hidden="true">
        <div class="login-bg-glow"></div>
        <div class="login-bg-fan">${fanCards}</div>
        <div class="login-bg-vignette"></div>
      </div>

      <div class="login-center-wrap">
        <div class="login-card">
          <div class="login-card-banner">
            <div class="login-banner-art" aria-hidden="true">${bannerCards}</div>
            <div class="login-banner-mask"></div>
            <div class="login-banner-meta">
              <span class="login-badge">✦ AICAR 圣域通行证</span>
              <h1 class="login-hero-title">欢迎回到圣域</h1>
              <p class="login-hero-sub">三端账号资产、图鉴与保底进度实时互通</p>
            </div>
          </div>

          ${tabsHtml}
          ${hasTabs && activeTab === "wx" ? wxPanelHtml : phonePanelHtml}
        </div>
      </div>
    </div>`;
  };

  function poolCard(p) {
    const cd = p.status === "live" ? UI.countdown(p.end) : p.status === "upcoming" ? "开启于 " + UI.fmtDate(p.start) : "已于 " + UI.fmtDate(p.end) + " 结束";
    const ups = (p.up5 || []).map((id) => DATA.card(id)).filter(Boolean);
    const shown = ups.length ? ups : (p.pool5 || []).map((id) => DATA.card(id)).filter(Boolean).slice(0, 2);
    return `<button class="card pool-card" data-go="pool" data-id="${p.id}">
      <div class="art" style="padding:10px 12px">
        <div>${poolStatus(p)} <span class="tag">${p.typeLabel}</span></div>
        <div style="display:flex;gap:8px;margin-top:8px;height:88px;align-items:center;justify-content:center">${shown.map((c) => UI.cardArt(c, 110, 80)).join("")}</div>
      </div>
      <div class="body">
        <h3>${UI.esc(p.name)}</h3>
        <div class="muted">${UI.esc(p.tagline)}</div>
        <div class="countdown" style="margin-top:6px">${cd}</div>
      </div>
    </button>`;
  }

  P.home = function (ctx) {
    const groups = [
      { key: "live", title: "正在开放" },
      { key: "upcoming", title: "即将开启" },
      { key: "ended", title: "已经结束" }
    ];
    const ios = ctx.iosMP;
    let html = "";
    if (!ctx.isPC) html += `<div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:10px">
      <div><div class="hub-kicker">AICAR 圣域</div><h2 style="font-size:22px">卡池</h2></div>${UI.walletChips(ctx.state, { iosMP: ios })}
    </div>`;
    if (ios) html += `<div class="ios-banner">当前为 iOS 微信小程序：不提供付费入口，仅可使用免费次数或抽卡券。</div>`;
    const featured = DATA.POOLS.find((p) => p.status === "live" && p.type === "limited");
    if (featured) {
      const ups = (featured.up5 || []).map((id) => DATA.card(id)).filter(Boolean);
      html += `<button class="hero-banner" data-go="pool" data-id="${featured.id}" style="width:100%;text-align:left;margin-bottom:8px;color:inherit">
        ${poolStatus(featured)} <span class="tag">${featured.typeLabel}</span>
        <h2>${UI.esc(featured.name)}</h2>
        <p class="sub">${UI.esc(featured.desc)}</p>
        <div class="countdown" style="margin-top:8px">${UI.countdown(featured.end)}</div>
        <div class="hero-cars">${ups.map((c)=>UI.cardArt(c,140,100)).join("")}</div>
      </button>`;
    }
    groups.forEach((g) => {
      const list = DATA.POOLS.filter((p) => p.status === g.key && !(featured && g.key === "live" && p.id === featured.id));
      if (!list.length) return;
      html += `<div class="section-title"><h2>${g.title}</h2></div><div class="pool-grid">${list.map(poolCard).join("")}</div>`;
    });
    return html;
  };

  P.pool = function (ctx) {
    const pool = DATA.pool(ctx.params.id) || DATA.POOLS[0];
    const ups = (pool.up5 || []).map((id) => DATA.card(id)).filter(Boolean);
    const up4 = (pool.up4 || []).map((id) => DATA.card(id)).filter(Boolean);
    const all = [...new Set([].concat(pool.pool5 || [], pool.pool4 || [], pool.pool3 || [], pool.pool2 || []))]
      .map((id) => DATA.card(id)).filter(Boolean);
    const closed = pool.status !== "live";
    const ios = ctx.iosMP;
    const leftBeginner = pool.totalLimit ? Math.max(0, pool.totalLimit - (ctx.state.pity.beginner.used || 0)) : null;
    const limitedOut = leftBeginner === 0;
    const art = `<div class="up-stage star-dots">
      ${poolStatus(pool)} <span class="tag">${pool.typeLabel}</span>
      <h2 style="font-size:26px;margin-top:8px">${UI.esc(pool.name)}</h2>
      <p class="sub">${UI.esc(pool.desc)}</p>
      <div class="countdown" style="margin-top:8px">${pool.status === "upcoming" ? "开启于 " + UI.fmtDate(pool.start) : UI.countdown(pool.end)}</div>
      <div class="up-pair">${(ups.length ? ups : all.filter((c) => c.rarity === 5).slice(0, 2)).map((c) => UI.carFace(c, { owned: !!ctx.state.inventory[c.id] })).join("")}</div>
    </div>`;
    const ops = `<div class="draw-ops">
      ${ios ? `<div class="ios-banner">iOS 小程序仅支持免费抽 / 券抽，钻石抽卡入口已隐藏。</div>` : ""}
      ${UI.walletChips(ctx.state, { iosMP: ios, dust: false })}
      ${UI.pityBlock(pool, ctx.state)}
      <div class="link-row">
        <button data-go="odds" data-id="${pool.id}">概率公示</button>
        <button data-go="history" data-id="${pool.id}">本池记录</button>
        ${ctx.end === "mp" ? `<button data-go="share" data-id="${pool.id}">分享卡池</button>` : ""}
      </div>
      ${limitedOut ? `<div class="banner-alert">新手池已达 50 次上限，无法继续抽取。</div>` : ""}
      ${closed ? `<div class="banner-alert">${pool.status === "upcoming" ? "卡池尚未开启，开放后可抽取，保底将从当前限定组继承。" : "卡池已结束，可查看内容与历史记录。"}</div>` : ""}
      <div class="btns">
        <button class="btn lg ${closed || limitedOut ? "disabled" : ""}" data-action="confirm" data-id="${pool.id}" data-count="1">${ios ? ((pool.hasFree && ctx.state.wallet.freeToday > 0) ? "免费单抽" : (ctx.state.wallet.ticket >= 1 ? "券抽 ×1" : "抽卡券不足")) : "单抽 · 160"}</button>
        <button class="btn lg primary ${closed || limitedOut ? "disabled" : ""}" data-action="confirm" data-id="${pool.id}" data-count="10">${ios ? (ctx.state.wallet.ticket >= 10 ? "券抽 ×10" : "抽卡券不足") : "十连 · 1600"}</button>
      </div>
      ${ctx.isPC ? `<p class="muted">快捷键：确认弹窗中 <span class="kbd">Enter</span> 确认，<span class="kbd">Esc</span> 取消。抽卡演出中空格/Enter 揭示下一张，Esc 跳过，R 重看。</p>` : ""}
      ${pool.hasFree && ctx.state.wallet.freeToday > 0 && !closed ? `<p class="muted">今日仍有 ${ctx.state.wallet.freeToday} 次免费单抽，确认时将优先使用。</p>` : ""}
    </div>`;
    const preview = `<div>
      <div class="section-title"><h2>当期 UP</h2></div>
      <div class="preview-grid">${ups.map((c) => UI.carFace(c, { go: "card", owned: !!ctx.state.inventory[c.id] })).join("")}
        ${up4.map((c) => UI.carFace(c, { go: "card", owned: !!ctx.state.inventory[c.id] })).join("")}</div>
      <div class="section-title"><h2>卡池预览</h2><span class="muted">未获得以剪影展示</span></div>
      <div class="preview-grid">${all.map((c) => UI.carFace(c, { go: "card", owned: !!ctx.state.inventory[c.id], silhouette: true })).join("")}</div>
    </div>`;
    return `<div class="detail-layout">${art}${ops}</div>${preview}`;
  };

  P.draw = function (ctx) {
    const sess = ctx.state.drawView || {};
    const items = sess.items || [];
    const total = items.length || 10;
    const maxRarity = sess.maxRarity || 5;
    const soundOn = !!ctx.state.settings.sound;

    const sparksHtml = (r) => r >= 4 ? `<div class="draw-sparks">
      ${[1,2,3,4,5,6,7,8].map((n) => `<i class="spark s${n} r${r}"></i>`).join("")}
    </div>` : "";

    if (sess.phase === "requesting") {
      return `<div class="draw-stage r-${maxRarity}">
        <div class="draw-cosmos">
          <div class="draw-nebula r${maxRarity}"></div>
          <div class="draw-wheel outer r${maxRarity}"></div>
        </div>
        <div class="hud">
          <span class="hud-pill">正在连接圣域星轨…</span>
          <button class="btn sm disabled">跳过</button>
        </div>
        <div class="draw-center">
          <div class="requesting">
            <div class="spin"></div>
            <div style="font-size:16px;font-weight:700;margin-bottom:4px">正在共鸣圣衣星群…</div>
            <div class="muted">结果返回前不可跳过</div>
          </div>
        </div>
      </div>`;
    }

    if (sess.phase === "omen") {
      const topCard = items[0] ? DATA.card(items[0].cardId) : DATA.card("c5_01");
      const starsStr = maxRarity === 5 ? "★★★★★" : maxRarity === 4 ? "★★★★" : "★★★";
      const titleStr = maxRarity === 5 ? "圣衣褪石 · SSR 黄金圣衣觉醒" : maxRarity === 4 ? "圣衣褪石 · SR 星芒圣衣现身" : "圣衣褪石 · 圣衣觉醒";
      return `<div class="draw-stage r-${maxRarity}" data-action="reveal-next">
        <div class="draw-cosmos">
          <div class="draw-nebula r${maxRarity}"></div>
          <div class="draw-pillar r${maxRarity}"></div>
          <div class="draw-rays r${maxRarity}"></div>
          <div class="draw-wheel outer r${maxRarity}"></div>
          <div class="draw-wheel inner r${maxRarity}"></div>
          ${sparksHtml(maxRarity)}
        </div>
        <div class="hud">
          <div class="hud-left">
            <span class="hud-pill">揭示 1/${total} · 圣衣破石觉醒</span>
            ${total > 1 ? `<span class="hud-order-badge r${maxRarity}">✦ 十连最高星级优先揭晓</span>` : ""}
          </div>
          <div class="hud-right">
            <button class="hud-sound-pill ${soundOn ? "on" : ""}" data-action="toggle" data-id="sound">
              ${soundOn ? "🔊 音效开" : "🔇 静音"}
            </button>
            <button class="btn sm" data-action="skip">跳过</button>
          </div>
        </div>
        <div class="draw-center">
          <div class="stone-stage r${maxRarity}">
            <div class="cloth-core">
              <div class="cloth-aura"></div>
              <div class="cloth-crest">
                <div class="cloth-wing l"></div>
                <div class="cloth-body">${UI.carSVG(topCard, 68, 86)}</div>
                <div class="cloth-wing r"></div>
              </div>
              <div class="cloth-stars">${starsStr}</div>
            </div>
            <div class="stone-shell">
              <div class="stone-half left">
                <i class="crack a"></i><i class="crack b"></i>
              </div>
              <div class="stone-half right">
                <i class="crack c"></i><i class="crack d"></i>
              </div>
              <div class="stone-cap"></div>
            </div>
            <div class="stone-shards">
              <i class="shard s1"></i><i class="shard s2"></i><i class="shard s3"></i>
              <i class="shard s4"></i><i class="shard s5"></i><i class="shard s6"></i>
            </div>
          </div>
          <h2 class="omen-title r${maxRarity}">${titleStr}</h2>
          <p class="omen-sub">${total > 1 ? `石壳正在剥落 · 十连最高星级（${maxRarity}★）即将率先揭晓（点击立即翻牌）` : "石壳正在剥落 · 即将露出圣衣真实形态（点击立即翻牌）"}</p>
        </div>
      </div>`;
    }

    if (sess.phase === "reveal" && items.length) {
      const idx = Math.min(sess.index || 0, items.length - 1);
      const item = items[idx] || items[0];
      const card = DATA.card(item.cardId) || { id: "c5_01", name: "艾奥罗斯", title: "射手座 黄金圣斗士", rarity: 5, series: "黄金十二宫", attr: "正义", color: "#e8c15a", style: "gold" };
      const r = item.rarity || card.rarity || 5;
      const isUp = (item.flags || []).includes("up") || card.id === "c5_01" || card.id === "c5_08";

      const crestHtml = r === 5
        ? `<div class="draw-crest r5">✦ ★★★★★ SSR 黄金圣衣降临 ✦</div>`
        : r === 4
        ? `<div class="draw-crest r4">✦ ★★★★ SR 星芒闪耀 ✦</div>`
        : `<div class="draw-crest r3">★★★ R 圣域战记</div>`;

      const queueHtml = total > 1 ? `<div class="draw-queue" role="tablist">
        ${items.map((it, i) => {
          const cr = it.rarity || 3;
          const st = i === idx ? "is-current" : (i < idx ? "is-done" : "");
          return `<button class="draw-slot r${cr} ${st}" data-action="reveal-jump" data-id="${i}" title="第 ${i + 1} 张（${cr}★）">
            <span>${cr}★</span>
          </button>`;
        }).join("")}
      </div>` : "";

      return `<div class="draw-stage r-${r}">
        <div class="draw-cosmos">
          <div class="draw-nebula r${r}"></div>
          ${r >= 4 ? `<div class="draw-pillar r${r}"></div>` : ""}
          ${r >= 4 ? `<div class="draw-rays r${r}"></div>` : ""}
          <div class="draw-wheel outer r${r}">
            <i class="glyph n">✦</i><i class="glyph e">◈</i><i class="glyph s">✦</i><i class="glyph w">◈</i>
          </div>
          ${r >= 4 ? `<div class="draw-wheel inner r${r}"></div>` : ""}
          ${sparksHtml(r)}
        </div>

        <div class="hud">
          <div class="hud-left">
            <span class="hud-pill">揭示 ${idx + 1}/${total}</span>
            ${total > 1 && idx === 0 ? `<span class="hud-order-badge r${r}">✦ 十连最高星级首发</span>` : ""}
          </div>
          <div class="hud-right">
            <button class="hud-sound-pill on" data-action="test-ssr-sound" title="点击试听 Web Audio 合成的 5★ 竖琴与圣钟音效">
              ♪ 试听5★音效
            </button>
            <button class="hud-sound-pill ${soundOn ? "on" : ""}" data-action="toggle" data-id="sound">
              ${soundOn ? "🔊 音效开" : "🔇 静音"}
            </button>
            <button class="btn sm" data-action="skip">跳过</button>
          </div>
        </div>

        <div class="draw-center" data-action="reveal-next">
          <div class="draw-flash r${r}"></div>
          ${r === 5 ? `<div class="draw-slash"></div>` : ""}
          ${r >= 4 ? `<div class="draw-shockwave r${r}"></div>` : ""}
          ${r === 5 ? `<div class="draw-shockwave delay r5"></div>` : ""}
          ${crestHtml}

          <div class="burst-card r${r}" data-action="reveal-next">
            <div class="burst-halo r${r}"></div>
            ${UI.carFace(card, { isNew: item.isNew, owned: true })}
            ${r === 5 ? `<div class="burst-holo"></div>` : ""}
          </div>

          <div class="draw-card-badges">
            <span class="tag r${r}">${r === 5 ? "SSR · 5星" : r === 4 ? "SR · 4星" : "R · 3星"}</span>
            ${idx === 0 && total > 1 ? `<span class="tag" style="background:var(--accent-soft);color:var(--accent)">本批最高稀有度</span>` : ""}
            ${isUp ? `<span class="tag r5">✦ 当期 UP</span>` : ""}
            ${item.isNew ? `<span class="tag new">首次解锁</span>` : ""}
          </div>

          ${queueHtml}
          <p class="draw-hint">点击舞台翻开下一张（同步触发合成音效）· 点击底部星级槽可跳看</p>
        </div>
      </div>`;
    }

    return `<div class="draw-stage"><div class="draw-center">准备中…</div></div>`;
  };

  P.result = function (ctx) {
    const batch = ctx.state.lastBatch || (ctx.state.history[0]);
    if (!batch) return `<div class="empty"><div class="big">◇</div>还没有抽卡结果。<button class="btn" data-go="home">去卡池</button></div>`;
    const items = batch.items.slice().sort((a, b) => (b.rarity || 3) - (a.rarity || 3));
    const ten = items.length === 10;
    const conv = items.reduce((a, i) => ({ diamond: a.diamond + (i.convertDiamond || 0), dust: a.dust + (i.convertDust || 0) }), { diamond: 0, dust: 0 });
    const n5 = items.filter((i) => i.rarity === 5).length;
    const n4 = items.filter((i) => i.rarity === 4).length;
    const n3 = items.filter((i) => i.rarity === 3).length;
    const n2 = items.filter((i) => i.rarity === 2).length;
    const flags = [];
    if (items.some((i) => (i.flags || []).includes("hard"))) flags.push("触发硬保底");
    if (items.some((i) => (i.flags || []).includes("up-guarantee"))) flags.push("触发 UP 大保底");
    if (items.some((i) => (i.flags || []).includes("ten-pity"))) flags.push("本十连含 4 星及以上保底");
    return `<div class="result-page">
      <div class="section-title">
        <h2>${UI.esc(batch.poolName)} · ${ten ? "十连结果" : "单抽结果"}</h2>
        <span class="muted" style="white-space:nowrap">${batch.time}</span>
      </div>
      <div class="result-sum">
        ${n5 ? `<span class="tag r5">SSR ×${n5}</span>` : ""}
        ${n4 ? `<span class="tag r4">SR ×${n4}</span>` : ""}
        ${n3 ? `<span class="tag r3">R ×${n3}</span>` : ""}
        ${n2 ? `<span class="tag r2">N ×${n2}</span>` : ""}
        ${flags.map((f) => `<span class="tag">${f}</span>`).join("")}
        ${(conv.diamond || conv.dust) ? `<span class="tag">重复转化 钻石 +${conv.diamond} · 星尘 +${conv.dust}</span>` : ""}
      </div>
      <div class="result-grid ${ten ? "ten" : "single"}">${items.map((i) => UI.carFace(DATA.card(i.cardId), { go: "card", isNew: i.isNew, owned: true })).join("")}</div>
      <div class="result-acts">
        <div class="result-acts__primary">
          <button class="btn soft lg" data-action="replay">✦ 再看一次演出</button>
          <button class="btn primary lg" data-action="confirm" data-id="${batch.poolId}" data-count="${ten ? 10 : 1}">再来一次</button>
        </div>
        <div class="result-acts__secondary">
          <button class="btn" data-go="pool" data-id="${batch.poolId}">返回卡池</button>
          <button class="btn" data-go="history">查看记录</button>
          ${ctx.end === "mp" ? `<button class="btn soft" data-go="share" data-id="${batch.poolId}" data-batch="${batch.id}">分享结果</button>` : ""}
        </div>
      </div>
      ${ctx.isPC ? `<p class="muted" style="margin-top:10px">快捷键：<span class="kbd">R</span> 重看演出，再来一次仍走确认弹窗。</p>` : ""}
    </div>`;
  };

  P.retry = function (ctx) {
    const req = ctx.state.lastRequest;
    return `<div class="retry-panel">
      <div class="big" style="font-size:40px">!</div>
      <h2>结果确认超时</h2>
      <p class="sub">网络不稳定，抽取请求可能已受理。请使用同一请求回查，不会重复扣费。</p>
      ${req ? `<div class="card" style="padding:12px 16px;text-align:left;margin:12px 0;width:100%">
        <div class="row-like"><div class="muted">请求号</div><div>${UI.esc(req.id)}</div></div>
        <div class="muted pay-keep" style="margin-top:6px">${UI.esc(req.poolName)} · ${req.count === 10 ? "十连" : "单抽"} · 已预扣 <span class="pay-keep">${UI.esc(req.payLabel)}</span></div>
      </div>` : `<p class="muted">没有待回查的请求。</p>`}
      <button class="btn primary lg block" data-action="retry" ${req ? "" : "disabled"}>重试 / 回查结果</button>
      <button class="btn block" data-go="home">返回卡池</button>
    </div>`;
  };

  P.history = function (ctx) {
    const poolId = ctx.params.id;
    const rarity = ctx.params.rarity;
    let list = ctx.state.history.slice();
    if (poolId) list = list.filter((b) => b.poolId === poolId);
    const items = [];
    list.forEach((b) => b.items.forEach((it, idx) => items.push({ ...it, batch: b, idx })));
    const shown = rarity ? items.filter((i) => String(i.rarity) === String(rarity)) : items;
    const filters = [["", "全部"], ...DATA.POOLS.map((p) => [p.id, p.name])];
    const htmlF = `<div class="filter-bar">${filters.map(([id, name]) =>
      `<button class="${(poolId || "") === id ? "on" : ""}" data-go="history" data-id="${id}">${name}</button>`).join("")}
      ${[5, 4, 3, 2].map((r) => `<button class="${String(rarity) === String(r) ? "on" : ""}" data-action="hist-rarity" data-id="${poolId || ""}" data-rarity="${r}">${UI.rarityLabel(r)}</button>`).join("")}
    </div>`;
    if (!shown.length) return htmlF + `<div class="empty"><div class="big">◇</div>暂无记录。抽取结果会在此保留，换端登录同一账号后仍可查询。</div>`;
    return htmlF + shown.map((i) => {
      const c = DATA.card(i.cardId);
      return `<button class="hist-item" data-go="batch" data-id="${i.batch.id}">
        <div class="mini-face" style="background:${UI.faceStyle(c)}">${UI.cardArt(c, 44, 40)}</div>
        <div style="flex:1;text-align:left">
          <div><b class="r${c.rarity}">${UI.esc(c.name)}</b> ${i.isNew ? `<span class="tag new">新</span>` : ""} ${(i.flags||[]).map((f) => `<span class="tag">${f === "hard" ? "硬保底" : f === "up-guarantee" ? "UP大保底" : f === "ten-pity" ? "十连保底" : f === "off-banner" ? "非UP" : f === "up" ? "UP" : f}</span>`).join("")}</div>
          <div class="muted">${i.batch.poolName} · ${i.batch.time} · 垫 ${i.pityAt} 抽</div>
        </div>
        <div class="r${c.rarity}">${UI.stars(c.rarity)}</div>
      </button>`;
    }).join("");
  };

  P.batch = function (ctx) {
    const b = ctx.state.history.find((x) => x.id === ctx.params.id) || ctx.state.history[0];
    if (!b) return `<div class="empty">找不到该批次</div>`;
    return `<div>
      <div class="section-title"><h2>${UI.esc(b.poolName)}</h2></div>
      <div class="card" style="padding:12px 16px;margin-bottom:12px">
        <div class="muted">时间 ${b.time}</div>
        <div class="muted">请求号 ${b.requestId}</div>
        <div class="muted">支付 ${b.payLabel} · ${b.items.length === 10 ? "十连" : "单抽"}</div>
      </div>
      <div class="result-grid ${b.items.length === 10 ? "ten" : ""}">${b.items.map((i) => UI.carFace(DATA.card(i.cardId), { go: "card", isNew: i.isNew, owned: true })).join("")}</div>
    </div>`;
  };

  P.stats = function (ctx) {
    const items = [];
    ctx.state.history.forEach((b) => b.items.forEach((i) => items.push(i)));
    const n = items.length;
    const n5 = items.filter((i) => i.rarity === 5);
    const avg = n5.length ? Math.round(n5.reduce((s, i) => s + (i.pityAt || 0), 0) / n5.length) : 0;
    const spend = ctx.state.history.reduce((s, b) => s + (b.diamondSpent || 0), 0);
    const owned = Object.keys(ctx.state.inventory).length;
    const weeks = (function () {
      const seq = items.slice(-14).map((i) => Math.max(1, i.pityAt || 1));
      if (seq.length >= 4) return seq.slice(-7);
      return [3, 8, 5, 12, 6, 9, 4];
    })();
    return `<div>
      <div class="stat-grid">
        <div class="card stat-box"><div class="muted">总抽数</div><div class="n">${n}</div></div>
        <div class="card stat-box"><div class="muted">5 星数量</div><div class="n">${n5.length}</div></div>
        <div class="card stat-box"><div class="muted">5 星平均垫抽</div><div class="n">${avg || "—"}</div></div>
        <div class="card stat-box"><div class="muted">累计消耗钻石</div><div class="n">${UI.fmt(spend)}</div></div>
      </div>
      <div class="section-title"><h2>收集率</h2><span class="muted">${owned} / ${DATA.CARDS.length}</span></div>
      <div class="bar" style="margin-bottom:8px"><i style="width:${Math.round(owned / DATA.CARDS.length * 100)}%"></i></div>
      <div class="section-title"><h2>近期待机量</h2><span class="muted">按近期出货的垫抽示意（最高 90）</span></div>
      <div class="bars" aria-label="近期待机量柱状图">${weeks.map((v, idx) => `<i style="height:${Math.max(10, Math.round((v / 90) * 100))}%" title="第 ${idx + 1} 段 ${v} 抽"><span>${v}</span></i>`).join("")}</div>
      <div class="section-title"><h2>近期 5 星</h2></div>
      ${n5.slice(0, 8).map((i) => {
        const c = DATA.card(i.cardId);
        return `<div class="list-item"><div class="mini-face" style="background:${UI.faceStyle(c)}">${UI.cardArt(c,44,40)}</div><div><b>${UI.esc(c.name)}</b><div class="muted">垫 ${i.pityAt} 抽</div></div></div>`;
      }).join("") || `<p class="muted">还没有 5 星记录。</p>`}
    </div>`;
  };

  P.gallery = function (ctx) {
    const r = ctx.params.rarity;
    const s = ctx.params.series;
    const series = [...new Set(DATA.CARDS.map((c) => c.series))];
    let list = DATA.CARDS.slice();
    if (r) list = list.filter((c) => String(c.rarity) === String(r));
    if (s) list = list.filter((c) => c.series === s);
    const owned = Object.keys(ctx.state.inventory).length;
    return `<div>
      <div class="section-title"><h2>图鉴</h2><span class="muted">已收集 ${owned} / ${DATA.CARDS.length}</span></div>
      <div class="filter-bar">
        <button class="${!r ? "on" : ""}" data-go="gallery">全部</button>
        ${[5,4,3,2].map((x) => `<button class="${String(r)===String(x)?"on":""}" data-go="gallery" data-rarity="${x}">${UI.rarityLabel(x)}</button>`).join("")}
      </div>
      <div class="filter-bar">${series.map((name) => `<button class="${s===name?"on":""}" data-go="gallery" data-series="${UI.esc(name)}" data-rarity="${r||""}">${name}</button>`).join("")}</div>
      <div class="gallery-grid">${list.map((c) => {
        const inv = ctx.state.inventory[c.id];
        return UI.carFace(c, { go: "card", owned: !!inv, silhouette: true, count: inv && inv.count, isNew: inv && inv.isNew });
      }).join("")}</div>
    </div>`;
  };

  P.card = function (ctx) {
    const c = DATA.card(ctx.params.id) || DATA.CARDS[0];
    const inv = ctx.state.inventory[c.id];
    const owned = !!inv;
    const pools = DATA.POOLS.filter((p) => [].concat(p.pool5, p.pool4, p.pool3, p.pool2 || []).includes(c.id));
    const canConvert = owned && inv.count > 1;
    return `<div>
      <div class="up-stage" style="min-height:220px;background:${UI.faceStyle(c)}">
        <div class="r${c.rarity}">${UI.stars(c.rarity)} ${UI.rarityLabel(c.rarity)}</div>
        <h2 style="margin-top:8px">${owned ? UI.esc(c.name) : "尚未收入"}</h2>
        <p class="sub">${owned ? UI.esc(c.title) + " · " + c.series + " · " + c.attr : "获得后可查看完整档案"}</p>
        <div class="card-portrait">${owned ? UI.cardArt(c) : `<div style="filter:brightness(.3);width:100%;height:100%">${UI.cardArt(c)}</div>`}</div>
      </div>
      <p style="margin:14px 0" class="${owned ? "sub" : "muted"}">${owned ? UI.esc(c.desc) : "以剪影收录。抽到后将解锁立绘、故事与转化。"}</p>
      <div class="card" style="padding:12px 16px">
        <div>持有 ${owned ? inv.count : 0} 份 ${inv && inv.isNew ? `<span class="tag new">新</span>` : ""}</div>
        <div class="muted" style="margin-top:6px">重复转化：${DATA.CONVERT[c.rarity].diamond} 钻石 + ${DATA.CONVERT[c.rarity].dust} 星尘 / 份</div>
      </div>
      ${canConvert ? `<button class="btn primary block lg" style="margin-top:12px" data-action="convert-one" data-id="${c.id}">转化 1 份重复</button>` : ""}
      <div class="section-title"><h2>出现于</h2></div>
      ${pools.map((p) => `<button class="list-item" data-go="pool" data-id="${p.id}"><div><b>${p.name}</b><div class="muted">${p.typeLabel} · ${p.status === "live" ? "进行中" : p.status === "upcoming" ? "预告" : "已结束"}</div></div></button>`).join("")}
    </div>`;
  };

  P.bag = function (ctx) {
    const inv = Object.entries(ctx.state.inventory).map(([id, v]) => ({ card: DATA.card(id), ...v })).filter((x) => x.card);
    inv.sort((a, b) => b.card.rarity - a.card.rarity);
    return `<div>
      ${UI.walletChips(ctx.state, { iosMP: ctx.iosMP, dust: true })}
      <div class="section-title"><h2>圣衣背包</h2><span class="muted">${inv.length} 种</span></div>
      ${inv.length ? `<div class="gallery-grid">${inv.map((x) => UI.carFace(x.card, { go: "card", owned: true, count: x.count, isNew: x.isNew })).join("")}</div>` : `<div class="empty">背包还是空的</div>`}
      <div class="section-title"><h2>道具</h2></div>
      <button class="list-item" data-go="tickets"><div><b>抽卡券</b><div class="muted">指定用于卡池抽取</div></div><b>${ctx.state.wallet.ticket}</b></button>
      <button class="list-item" data-go="shop"><div><b>星尘</b><div class="muted">重复转化获得，可在商店兑换</div></div><b>${ctx.state.wallet.dust}</b></button>
    </div>`;
  };

  P.convert = function (ctx) {
    const dups = Object.entries(ctx.state.inventory).map(([id, v]) => ({ card: DATA.card(id), ...v })).filter((x) => x.card && x.count > 1);
    return `<div>
      <p class="sub">持有超过 1 份的圣衣可转化为钻石与星尘。抽取时已自动转化的部分会显示在结果页。</p>
      ${dups.length ? dups.map((x) => `<div class="list-item">
        <div class="mini-face" style="background:${UI.faceStyle(x.card)}">${UI.cardArt(x.card,44,40)}</div>
        <div style="flex:1"><b>${x.card.name}</b><div class="muted">持有 ${x.count} · 可转化 ${x.count - 1}</div></div>
        <button class="btn sm primary" data-action="convert-one" data-id="${x.card.id}">转化 1</button>
      </div>`).join("") : `<div class="empty">没有可转化的重复圣衣</div>`}
    </div>`;
  };

  P.shop = function (ctx) {
    return `<div>
      ${UI.walletChips(ctx.state, { dust: true, iosMP: ctx.iosMP })}
      <p class="sub" style="margin:8px 0 12px">兑换商店使用星尘。往期 UP 自选等能力已预留，首版部分商品未开放。</p>
      ${DATA.SHOP.map((s) => `<div class="list-item">
        <div style="flex:1"><b>${s.name}</b><div class="muted">${s.desc} · ${s.stock}</div></div>
        <div style="text-align:right"><div class="muted">${s.price} 星尘</div>
          <button class="btn sm ${s.enabled ? "primary" : "disabled"}" data-action="buy" data-id="${s.id}">${s.enabled ? "兑换" : "未开放"}</button>
        </div>
      </div>`).join("")}
    </div>`;
  };

  P.wallet = function (ctx) {
    const w = ctx.state.wallet;
    return `<div>
      ${ctx.iosMP ? `<div class="ios-banner">iOS 小程序不提供任何充值或外部支付引导。</div>` : ""}
      <div class="stat-grid">
        <div class="card stat-box"><div class="muted">钻石</div><div class="n">${UI.fmt(w.diamond)}</div></div>
        <div class="card stat-box"><div class="muted">抽卡券</div><div class="n">${w.ticket}</div></div>
        <div class="card stat-box"><div class="muted">星尘</div><div class="n">${w.dust}</div></div>
        <div class="card stat-box"><div class="muted">今日免费</div><div class="n">${w.freeToday}</div></div>
      </div>
      <div class="card" style="padding:14px 16px;margin-top:12px">
        <h3>关于充值</h3>
        <p class="sub" style="margin-top:8px">首版不支持真实货币充值，也不会展示充值入口。钻石来自任务、活动发放与重复转化；抽卡券来自任务、活动与兑换商店。</p>
        ${ctx.end === "app" ? `<p class="muted" style="margin-top:8px">若后续开放购买，App 内虚拟商品将预留符合上架规范的位置，首版不绘制购买路径。</p>` : ""}
      </div>
      <div style="margin-top:12px;display:flex;gap:8px">
        <button class="btn" data-go="ledger">货币流水</button>
        <button class="btn" data-go="tasks">做任务获取</button>
      </div>
    </div>`;
  };

  P.ledger = function (ctx) {
    const list = (ctx.state.ledger || []).slice().reverse();
    if (!list.length) return `<div class="empty">暂无流水</div>`;
    return list.map((l) => `<div class="list-item">
      <div style="flex:1"><b>${UI.esc(l.reason)}</b><div class="muted">${l.time}</div></div>
      <div style="text-align:right;font-variant-numeric:tabular-nums">
        ${l.diamond ? `<div class="${l.diamond>0?"r5":""}">钻石 ${l.diamond>0?"+":""}${l.diamond}</div>` : ""}
        ${l.ticket ? `<div>券 ${l.ticket>0?"+":""}${l.ticket}</div>` : ""}
        ${l.dust ? `<div>星尘 ${l.dust>0?"+":""}${l.dust}</div>` : ""}
      </div>
    </div>`).join("");
  };

  P.tasks = function (ctx) {
    const groups = ["每日", "成长"];
    return groups.map((g) => {
      const list = DATA.TASKS.filter((t) => t.group === g);
      return `<div class="section-title"><h2>${g}任务</h2></div>` + list.map((t) => {
        const st = ctx.state.tasks[t.id] || "todo";
        const label = st === "claimed" ? "已领取" : st === "done" ? "领取" : (t.action === "claim" ? "领取" : "去完成");
        const dis = st === "claimed" ? "disabled" : "";
        return `<div class="task-item">
          <div style="flex:1"><b>${t.name}</b><div class="muted">${t.desc} · ${t.reward}</div></div>
          <button class="btn sm ${st==="done"||t.action==="claim"&&st!=="claimed"?"primary":""} ${dis}" data-action="task" data-id="${t.id}">${label}</button>
        </div>`;
      }).join("");
    }).join("");
  };

  P.tickets = function (ctx) {
    const list = (ctx.state.coupons || []).slice();
    const items = list.length ? list : [];
    return `<div>
      <div class="card stat-box"><div class="muted">当前抽卡券</div><div class="n">${ctx.state.wallet.ticket}</div></div>
      <p class="sub" style="margin:12px 0">抽卡券可在任意开放卡池使用，与钻石同时持有时默认优先扣券。iOS 小程序仅能使用券或免费次数。即将到期的券会优先消耗。</p>
      <div class="section-title"><h2>券包明细</h2><span class="muted">${items.length} 张</span></div>
      ${items.length ? items.map((c) => `<div class="coupon-card ${c.status === "soon" ? "soon" : ""}">
        <div class="coupon-flag">券</div>
        <div style="flex:1">
          <b>${UI.esc(c.name)}</b>
          <div class="muted">${UI.esc(c.source)} · 有效期至 ${UI.esc(c.expire)}</div>
        </div>
        <span class="tag ${c.status === "soon" ? "soon" : "live"}">${c.status === "soon" ? "即将到期" : "可用"}</span>
      </div>`).join("") : `<div class="empty"><div class="big">◇</div>还没有抽卡券<button class="btn" style="margin-top:12px" data-go="tasks">去做任务</button></div>`}
      <div style="display:flex;gap:8px;margin-top:12px;flex-wrap:wrap">
        <button class="btn" data-go="shop">前往兑换商店</button>
        <button class="btn" data-go="tasks">做任务获取</button>
      </div>
    </div>`;
  };

  P.odds = function (ctx) {
    const pool = DATA.pool(ctx.params.id) || DATA.POOLS[0];
    const r = DATA.RULE;
    const poolTabs = `<div class="filter-bar odds-pool-bar">${DATA.POOLS.map((p) =>
      `<button class="${p.id === pool.id ? "on" : ""}" data-go="odds" data-id="${p.id}">${UI.esc(p.name)}</button>`
    ).join("")}</div>`;

    const toneOf = (idx) => (idx === 0 ? "r5" : idx === 1 ? "r4" : idx === 2 ? "r3" : "r2");
    const badgeOf = (idx) => (idx === 0 ? "★★★★★ 5星" : idx === 1 ? "★★★★ 4星" : idx === 2 ? "★★★ 3星" : "★★ 2星");

    const rateCards = r.rates.map((x, idx) => {
      const tone = toneOf(idx);
      const hasPity = x.pity && x.pity !== "—";
      return `<div class="odds-rate-card ${tone}">
        <div class="odds-rate-card__head">
          <span class="odds-rate-card__title ${tone}">● ${UI.esc(x.rarity)}</span>
          <span class="odds-rate-card__badge">${badgeOf(idx)}</span>
        </div>
        <div class="odds-rate-card__grid">
          <div class="odds-rate-cell">
            <span class="lbl">单抽基础概率</span>
            <b class="val">${UI.esc(x.base)}</b>
          </div>
          <div class="odds-rate-cell comp">
            <span class="lbl">综合概率（含保底）</span>
            <b class="val ${tone}">${UI.esc(x.comprehensive)}</b>
          </div>
        </div>
        <div class="odds-rate-card__foot">
          <span class="ico">✦</span>
          <span>保底说明：${hasPity ? UI.esc(x.pity) : "按基础概率随机产出，无额外间隔保底"}</span>
        </div>
      </div>`;
    }).join("");

    const ups5 = (pool.up5 || []).map((id) => DATA.card(id)).filter(Boolean);
    const ups4 = (pool.up4 || []).map((id) => DATA.card(id)).filter(Boolean);
    const upListHtml = (ups5.length || ups4.length) ? `<div class="odds-sec-head"><i class="bar"></i><h2>当期 UP 角色概率明细</h2></div>
      <div class="odds-up-list">
        ${ups5.map((c) => `<div class="odds-up-row card">
          <div class="odds-up-main">
            <span class="r5" style="font-size:11px;font-weight:700">★★★★★</span>
            <b>${UI.esc(c.name)}</b>
            <span class="muted">${UI.esc(c.title)}</span>
          </div>
          <div class="odds-up-pills">
            <span class="odds-pill">单抽 ${(0.6 / ups5.length / 2).toFixed(3)}%</span>
            <span class="odds-pill gold">占 5★ 产出 ${(50 / ups5.length).toFixed(1)}%</span>
          </div>
        </div>`).join("")}
        ${ups4.map((c) => `<div class="odds-up-row card">
          <div class="odds-up-main">
            <span class="r4" style="font-size:11px;font-weight:700">★★★★</span>
            <b>${UI.esc(c.name)}</b>
            <span class="muted">${UI.esc(c.title)}</span>
          </div>
          <div class="odds-up-pills">
            <span class="odds-pill purple">占 4★ 产出 ${(50 / ups4.length).toFixed(1)}%</span>
          </div>
        </div>`).join("")}
      </div>` : "";

    return `<div class="odds-page">
      ${poolTabs}
      <div class="odds-hero card">
        <div class="odds-hero__top">
          <span class="tag r5">规则版本 ${UI.esc(r.version)}</span>
          <b class="odds-hero__pool">${UI.esc(pool.name)}</b>
        </div>
        <div class="odds-meta-box">
          <div class="odds-meta-row"><span>生效时间</span><b>${UI.esc(r.effective)}（${UI.esc(r.timezone)}）</b></div>
          <div class="odds-meta-row"><span>生效范围</span><b>${UI.esc(r.scope)}</b></div>
        </div>
        <p class="odds-hero__note">本页数据由服务端统一配置下发，前端仅做格式化展示，不参与任何概率推算。</p>
      </div>

      <div class="odds-sec-head">
        <i class="bar"></i>
        <h2>各稀有度产出概率</h2>
        <span class="muted">基础概率 vs 含保底综合概率</span>
      </div>
      <div class="odds-card-list">${rateCards}</div>

      ${upListHtml}

      <div class="odds-sec-head"><i class="bar"></i><h2>保底与继承规则说明</h2></div>
      <div class="odds-rules-grid">
        <div class="odds-rule-box card">
          <h3>✦ UP 与大保底机制</h3>
          <p>${UI.esc(r.upShare)}</p>
        </div>
        <div class="odds-rule-box card">
          <h3>✦ 软保底与综合概率测算</h3>
          <p>${UI.esc(r.soft)}</p>
        </div>
        <div class="odds-rule-box card">
          <h3>✦ 跨卡池保底继承范围</h3>
          <p>${UI.esc(r.share)}</p>
        </div>
      </div>

      <div class="odds-foot-acts">
        <button class="btn soft block" data-go="compliance">查看合规与防沉迷说明</button>
        <button class="btn block" data-go="history" data-id="${pool.id}">查看本池抽卡记录</button>
      </div>
    </div>`;
  };

  P.news = function (ctx) {
    return DATA.ANNOUNCEMENTS.map((n) => `<button class="news-item" data-go="news-detail" data-id="${n.id}">
      <div style="flex:1"><div>${n.pin ? `<span class="tag">置顶</span>` : ""} <b>${n.title}</b></div>
      <div class="muted">${n.time} · ${n.summary}</div></div>
    </button>`).join("");
  };

  P["news-detail"] = function (ctx) {
    const n = DATA.ANNOUNCEMENTS.find((x) => x.id === ctx.params.id) || DATA.ANNOUNCEMENTS[0];
    return `<article>
      <div class="muted">${n.time}</div>
      <h2 style="margin:8px 0 12px">${n.title}</h2>
      <p class="sub" style="white-space:pre-wrap">${n.body}</p>
    </article>`;
  };

  P.profile = function (ctx) {
    const u = ctx.state.user;
    const w = ctx.state.wallet;
    const owned = Object.keys(ctx.state.inventory).length;
    const totalCards = DATA.CARDS.length;
    const allItems = [];
    ctx.state.history.forEach((b) => b.items.forEach((i) => allItems.push(i)));
    const totalDraws = allItems.length;
    const ssrList = allItems.filter((i) => i.rarity === 5);
    const avgPity = ssrList.length
      ? (ssrList.reduce((s, i) => s + (i.pityAt || 0), 0) / ssrList.length).toFixed(1)
      : "—";
    const mainPool = DATA.POOLS[0];

    return `<div class="mine-page">
      <!-- ① 区域一：圣域通行证一体卡（顶部身份信息 + 底部四格资产坞） -->
      <div class="mine-passport">
        <div class="mine-passport__glow"></div>
        <div class="mine-passport__top">
          <div class="mine-avatar-wrap">
            <div class="mine-avatar">${UI.esc(u.name.slice(0, 1) || "圣")}</div>
            <div class="mine-avatar-ring"></div>
          </div>
          <div class="mine-identity">
            <div class="mine-name-row">
              <h2>${UI.esc(u.name)}</h2>
              ${u.badge ? `<span class="tag r5">✦ ${UI.esc(u.badge)}</span>` : `<span class="tag r5">✦ 圣域新兵</span>`}
            </div>
            <div class="mine-meta-row">
              <span class="mine-pill">UID ${UI.esc(u.uid)}</span>
              <span class="mine-pill">${u.realname ? "✓ 已实名" : "未实名"}</span>
              <span class="mine-phone">${UI.esc(u.phone)}</span>
            </div>
          </div>
          <div class="mine-quick-btns">
            <button class="mine-icon-btn" data-go="themes" title="切换主题">
              <i>◐</i><span>主题</span>
            </button>
            <button class="mine-icon-btn" data-go="settings" title="偏好设置">
              <i>⚙</i><span>设置</span>
            </button>
          </div>
        </div>

        <div class="mine-wallet-dock">
          ${!ctx.iosMP ? `<button class="mine-wallet-cell" data-go="wallet">
            <b class="val gold">${UI.fmt(w.diamond)}</b>
            <span>◆ 钻石</span>
          </button>
          <i class="mine-wallet-sep"></i>` : ""}
          <button class="mine-wallet-cell" data-go="tickets">
            <b class="val">${UI.fmt(w.ticket)}</b>
            <span>◫ 抽卡券</span>
          </button>
          <i class="mine-wallet-sep"></i>
          <button class="mine-wallet-cell" data-go="shop">
            <b class="val">${UI.fmt(w.dust)}</b>
            <span>✦ 星尘</span>
          </button>
          <i class="mine-wallet-sep"></i>
          <button class="mine-wallet-cell" data-go="tasks">
            <b class="val accent">${w.freeToday}</b>
            <span>✓ 今日免费</span>
          </button>
        </div>
      </div>

      <!-- ② 区域二：核心高频金刚区（4 宫格一步直达） -->
      <div class="mine-shortcuts card">
        <button class="mine-shortcut" data-go="tasks">
          <div class="mine-shortcut__orb gold">✦</div>
          <b>任务福利</b>
          <span>领免费抽与钻</span>
        </button>
        <button class="mine-shortcut" data-go="shop">
          <div class="mine-shortcut__orb accent">⛁</div>
          <b>兑换商店</b>
          <span>星尘换抽卡券</span>
        </button>
        <button class="mine-shortcut" data-go="gallery">
          <div class="mine-shortcut__orb purple">▣</div>
          <b>圣衣图鉴</b>
          <span>已集 ${owned}/${totalCards}</span>
        </button>
        <button class="mine-shortcut" data-go="history">
          <div class="mine-shortcut__orb info">⌸</div>
          <b>抽卡记录</b>
          <span>出货与保底单</span>
        </button>
      </div>

      <!-- ③ 区域三：战绩与保底仪表盘 + 双组舒展服务菜单（桌面端左右分栏，移动端舒展纵向） -->
      <div class="mine-main-grid">
        <div class="mine-dashboard card">
          <div class="mine-card-head">
            <div class="mine-card-title">
              <i class="bar"></i>
              <h3>抽卡战绩与保底进度</h3>
            </div>
            <button class="mine-more-pill" data-go="stats">详细统计 ›</button>
          </div>

          <div class="mine-kpi-row">
            <div class="mine-kpi">
              <span>累计抽数</span>
              <b>${totalDraws}</b>
            </div>
            <div class="mine-kpi ssr">
              <span>5★ 获得</span>
              <b class="r5">${ssrList.length}</b>
            </div>
            <div class="mine-kpi">
              <span>SSR 平均垫抽</span>
              <b>${avgPity}</b>
            </div>
          </div>

          <div class="mine-pity-wrap">
            ${UI.pityBlock(mainPool, ctx.state)}
          </div>
        </div>

        <div class="mine-menus">
          <div class="mine-menu-card card">
            <div class="mine-card-head menu-head">
              <div class="mine-card-title">
                <i class="bar"></i>
                <h3>资产与外观</h3>
              </div>
            </div>
            <div class="mine-row-list">
              <button class="mine-entry-row" data-go="bag">
                <span class="ico">▢</span>
                <b class="lbl">圣衣背包</b>
                <span class="meta">重复卡牌转化</span>
                <i class="arr">›</i>
              </button>
              <button class="mine-entry-row" data-go="tickets">
                <span class="ico">◫</span>
                <b class="lbl">抽卡券包</b>
                <span class="meta">剩余 ${w.ticket} 张</span>
                <i class="arr">›</i>
              </button>
              <button class="mine-entry-row" data-go="ledger">
                <span class="ico">≡</span>
                <b class="lbl">货币流水</b>
                <span class="meta">钻石与星尘变动</span>
                <i class="arr">›</i>
              </button>
              <button class="mine-entry-row" data-go="themes">
                <span class="ico">◐</span>
                <b class="lbl">主题外观</b>
                <span class="meta">7 套圣域主题</span>
                <i class="arr">›</i>
              </button>
            </div>
          </div>

          <div class="mine-menu-card card">
            <div class="mine-card-head menu-head">
              <div class="mine-card-title">
                <i class="bar"></i>
                <h3>公示与支持</h3>
              </div>
            </div>
            <div class="mine-row-list">
              <button class="mine-entry-row" data-go="news">
                <span class="ico">!</span>
                <b class="lbl">公告与活动</b>
                <span class="meta">卡池日程资讯</span>
                <i class="arr">›</i>
              </button>
              <button class="mine-entry-row" data-go="odds">
                <span class="ico">%</span>
                <b class="lbl">概率公示</b>
                <span class="meta">综合概率与规则</span>
                <i class="arr">›</i>
              </button>
              <button class="mine-entry-row" data-go="realname">
                <span class="ico">☰</span>
                <b class="lbl">实名认证</b>
                <span class="meta">${u.realname ? "已完成实名" : "防沉迷与实名"}</span>
                <i class="arr">›</i>
              </button>
              <button class="mine-entry-row" data-go="compliance">
                <span class="ico">§</span>
                <b class="lbl">合规与防沉迷</b>
                <span class="meta">理性参与说明</span>
                <i class="arr">›</i>
              </button>
              <button class="mine-entry-row" data-go="help">
                <span class="ico">?</span>
                <b class="lbl">帮助与客服</b>
                <span class="meta">常见问题与工单</span>
                <i class="arr">›</i>
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>`;
  };

  P.settings = function (ctx) {
    const s = ctx.state.settings;
    const row = (key, label, desc) => `<button class="list-item" data-action="toggle" data-id="${key}">
      <div style="flex:1;text-align:left"><b>${label}</b><div class="muted">${desc}</div></div>
      <span class="tag ${s[key] ? "live" : "end"}">${s[key] ? "开" : "关"}</span>
    </button>`;
    return `<div>
      ${row("reduceMotion", "减弱动画", "缩短抽卡演出，适合低端设备或省流")}
      ${row("skipDefault", "默认跳过揭示", "结果返回后直接进入总览（仍先完成请求）")}
      ${row("vibration", "高稀有度震动", "仅 App / 部分手机浏览器有效，可随时关闭")}
      ${row("sound", "提示音", "使用本机生成的短促提示音，无外部音频文件")}
      ${row("weakNet", "模拟弱网失败", "原型工具：下次抽卡将进入补单页，用于走查重试")}
      <div class="section-title"><h2>关于</h2></div>
      <p class="sub">AICar 圣域前端原型 v1.2 · 圣斗士星矢主题（内部交流）· 对齐技术方案 v1.2（D6 转化、D7 软保底）。数据访问见 API.md。首版无充值。主题与数据保存在本机 localStorage。</p>
      <button class="btn danger block" style="margin-top:16px" data-action="logout">退出登录</button>
    </div>`;
  };

  P.themes = function (ctx) {
    return `<div class="theme-pick">${DATA.THEMES.map((t) => `<button class="theme-card ${ctx.state.settings.theme===t.id?"on":""}" data-action="theme" data-id="${t.id}">
      <div class="theme-preview" style="background:linear-gradient(135deg,${t.swatches[0]},${t.swatches[1]} 60%,${t.swatches[2]})">
        <div class="tp-bar"><i style="background:${t.swatches[2]}"></i></div>
      </div>
      <b>${t.name}</b>
      <div class="muted">${t.desc}${ctx.state.settings.theme===t.id?" · 当前使用":""}</div>
    </button>`).join("")}</div>
    <p class="muted" style="margin-top:12px">主题立即生效，并同步到所有端的本地原型。</p>`;
  };

  P.help = function () {
    return `<div>
      ${DATA.FAQ.map((f) => `<div class="card" style="padding:12px 14px;margin-bottom:8px"><b>${f.q}</b><p class="sub" style="margin-top:6px">${f.a}</p></div>`).join("")}
      <div class="section-title"><h2>联系客服</h2></div>
      <p class="sub">本原型不接入真实客服。若正式环境需要协助，请通过工单提交请求号、发生时间与卡池名称。</p>
      <button class="btn" data-action="fake-ticket">生成示例工单号</button>
    </div>`;
  };

  P.compliance = function (ctx) {
    return `<div>
      <div class="card" style="padding:14px">
        <h3>概率公示</h3>
        <p class="sub" style="margin:6px 0">随机抽取玩法已在应用内公示基础概率、综合概率、保底规则及规则版本。请在抽卡前阅读。</p>
        <button class="btn sm primary" data-go="odds">打开公示</button>
      </div>
      <div class="section-title"><h2>理性消费</h2></div>
      <p class="sub">连续抽取达到一定次数时，将提示你查看近期消耗，可选择继续或先休息。首版无充值，但仍请合理安排时间。</p>
      <div class="section-title"><h2>防沉迷与未成年人保护</h2></div>
      <p class="sub">实名认证为可选预留能力。完成实名后，将按最严口径对未成年人的时长与消费进行限制（首版无充值，消费限制将在后续生效）。</p>
      <button class="btn" data-go="realname">${ctx.state.user.realname ? "查看实名信息" : "前往实名认证"}</button>
      <div class="section-title"><h2>记录留存</h2></div>
      <p class="sub">抽取结果对用户可查询，并满足国内发行对随机抽取记录留存的通行做法。可在「抽卡记录」中按卡池与稀有度筛选。</p>
    </div>`;
  };

  P.realname = function (ctx) {
    const u = ctx.state.user;
    if (u.realname) {
      return `<div class="card" style="padding:16px"><h3>已完成实名</h3><p class="sub">认证状态已保存于本机原型数据。未成年人标记：${u.underage ? "是" : "否"}。</p></div>`;
    }
    return `<div class="form-narrow">
      <p class="sub">实名为预留能力，本原型仅作流程示意，不会上传证件信息。</p>
      <div class="field"><label>姓名</label><input id="rn-name" placeholder="请输入姓名"></div>
      <div class="field"><label>证件号（示意）</label><input id="rn-id" placeholder="不会被提交到任何服务器"></div>
      <label class="list-item"><span>模拟为未成年人账号</span><input type="checkbox" id="rn-child"></label>
      <button class="btn primary lg block" data-action="realname">提交认证</button>
    </div>`;
  };

  P.share = function (ctx) {
    const pool = DATA.pool(ctx.params.id) || DATA.POOLS[0];
    const batch = ctx.state.history.find((b) => b.id === ctx.params.batch) || ctx.state.lastBatch;
    const ups = (pool.up5 || []).map((id) => DATA.card(id));
    return `<div>
      <p class="sub">小程序分享卡片预览（会话卡片信息示意）。H5 可复制链接，App 走系统分享。</p>
      <div class="share-card">
        <div style="height:120px;display:flex;align-items:center;justify-content:center;gap:8px;padding:8px">
          ${(function(){
            const faces = batch
              ? batch.items.slice().sort((a,b)=>b.rarity-a.rarity).slice(0,3).map((i) => DATA.card(i.cardId)).filter(Boolean)
              : ups.filter(Boolean);
            return faces.map((c) => `<div class="share-face">${UI.cardArt(c, 72, 96)}</div>`).join("");
          })()}
        </div>
        <div class="body">
          <div class="tag">AICar 圣域</div>
          <h3 class="share-title">${batch ? (UI.esc(batch.poolName) + "<span class=\"muted\"> · " + (batch.items.length===10?"十连":"单抽") + "</span>") : (UI.esc(pool.name) + "<span class=\"muted\"> · " + (pool.status==="upcoming"?"即将开启":"正在开放") + "</span>")}</h3>
          <p class="muted">${batch ? "来自 " + ctx.state.user.name : pool.tagline}</p>
        </div>
      </div>
      <div style="display:flex;gap:8px;justify-content:center">
        <button class="btn primary" data-action="share-sim">分享给朋友</button>
        <button class="btn" data-action="copy-link">复制链接</button>
      </div>
    </div>`;
  };

  global.Pages = P;
})(window);
