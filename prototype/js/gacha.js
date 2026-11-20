/* 抽卡状态机与保底逻辑（前端原型模拟，正式环境由服务端权威结算） */
(function (global) {
  const HARD = 90;
  const SOFT_START = 74;
  const BASE_5 = 0.006;
  const BASE_4 = 0.051;
  const BASE_3 = 0.243; /* R；其余为 N */

  function uid(prefix) {
    return prefix + "-" + Date.now().toString(36) + "-" + Math.random().toString(36).slice(2, 8);
  }

  function chance5(pityCount) {
    if (pityCount >= HARD) return 1;
    if (pityCount >= SOFT_START) {
      return Math.min(1, BASE_5 + (pityCount - (SOFT_START - 1)) * 0.06);
    }
    return BASE_5;
  }

  function pick(ids) {
    return ids[Math.floor(Math.random() * ids.length)];
  }

  function rollOne(pool, pity, since4) {
    const nextPity = pity.count + 1;
    const nextSince4 = since4 + 1;
    const p5 = chance5(nextPity);
    let p4 = BASE_4;
    if (nextSince4 >= 10) p4 = Math.max(p4, 1 - p5);

    const r = Math.random();
    let rarity = 2;
    if (r < p5 || nextPity >= HARD) rarity = 5;
    else if (r < p5 + p4 || nextSince4 >= 10) rarity = 4;
    else if (r < p5 + p4 + BASE_3) rarity = 3;

    let cardId;
    let flags = [];
    const newPity = {
      count: rarity === 5 ? 0 : nextPity,
      guaranteedUp: pity.guaranteedUp,
      since4: rarity >= 4 ? 0 : nextSince4
    };

    if (rarity === 5) {
      if (nextPity >= HARD) flags.push("hard");
      if (pool.hasUp) {
        const forceUp = pity.guaranteedUp;
        const hitUp = forceUp || Math.random() < 0.5;
        if (hitUp) {
          cardId = pick(pool.up5);
          if (forceUp) flags.push("up-guarantee");
          else flags.push("up");
          newPity.guaranteedUp = false;
        } else {
          cardId = pick(pool.off5.length ? pool.off5 : pool.pool5);
          flags.push("off-banner");
          newPity.guaranteedUp = true;
        }
      } else {
        cardId = pick(pool.pool5);
      }
    } else if (rarity === 4) {
      if (nextSince4 >= 10) flags.push("ten-pity");
      if (pool.up4 && pool.up4.length && Math.random() < 0.5) cardId = pick(pool.up4);
      else cardId = pick(pool.pool4);
    } else if (rarity === 3) {
      cardId = pick(pool.pool3);
    } else {
      const nPool = (pool.pool2 && pool.pool2.length) ? pool.pool2 : ["c2_01"];
      cardId = pick(nPool);
    }

    return { cardId, rarity, flags, pity: newPity, pityAt: nextPity };
  }

  function rollTen(pool, pity) {
    let state = { count: pity.count, guaranteedUp: pity.guaranteedUp, since4: pity.since4 };
    const items = [];
    for (let i = 0; i < 10; i++) {
      const one = rollOne(pool, state, state.since4);
      state = one.pity;
      items.push(one);
    }
    if (!items.some((x) => x.rarity >= 4)) {
      const last3 = [...items].reverse().find((x) => x.rarity === 3);
      if (last3) {
        last3.rarity = 4;
        last3.flags = (last3.flags || []).concat("ten-pity");
        last3.cardId = (pool.up4 && pool.up4.length && Math.random() < 0.5)
          ? pick(pool.up4) : pick(pool.pool4);
        state.since4 = 0;
      }
    }
    return { items, pity: state };
  }

  function convertOf(card, alreadyOwned) {
    if (!alreadyOwned) return { diamond: 0, dust: 0, isNew: true };
    const t = DATA.CONVERT[card.rarity] || { diamond: 5, dust: 1 };
    return { diamond: t.diamond, dust: t.dust, isNew: false };
  }

  global.Gacha = { HARD, SOFT_START, uid, chance5, rollOne, rollTen, convertOf };
})(window);
