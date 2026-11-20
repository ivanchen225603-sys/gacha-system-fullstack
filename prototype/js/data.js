/* AICar 圣域 · 模拟数据（圣斗士题材原型，全部为前端假数据） */
(function (global) {
  // 第三方 IP 卡面素材已从仓库移除。返回空串后 ui.js 会退化为内置几何占位 SVG
  // （见 ui.js 的 `if (!card || !card.image) return svg;`）。
  const img = (_f) => "";

  const CARDS = [
    { id: "c5_01", name: "艾奥罗斯", title: "射手座 黄金圣斗士", rarity: 5, series: "黄金十二宫", attr: "正义", color: "#e8c15a", style: "gold", image: img("sagittarius_aiolos.jpg"),
      desc: "为人称道的黄金射手。以黄金箭守护雅典娜的理想，把希望交给后来者。" },
    { id: "c5_02", name: "艾奥里亚", title: "狮子座 黄金圣斗士", rarity: 5, series: "黄金十二宫", attr: "闪电", color: "#f0c040", style: "gold", image: img("leo_aiolia.jpg"),
      desc: "黄金狮王。闪电光速拳可撕裂空气，性格刚烈，却把忠诚写在每一次出拳里。" },
    { id: "c5_03", name: "波塞冬", title: "海皇", rarity: 5, series: "海界", attr: "潮汐", color: "#1ec8c0", style: "sea", image: img("poseidon.jpg"),
      desc: "沉睡在海之柱后的海皇。三叉戟扬起时，整片海洋都会听从他的意志。" },
    { id: "c5_04", name: "沙加", title: "处女座 黄金圣斗士", rarity: 5, series: "黄金十二宫", attr: "神识", color: "#f5e6b8", style: "gold", image: img("virgo_shaka.jpg"),
      desc: "最接近神的男人。双眼常闭，天舞宝轮一开，敌手的五感便依次消失。" },
    { id: "c5_05", name: "卡妙", title: "水瓶座 黄金圣斗士", rarity: 5, series: "黄金十二宫", attr: "冰冻", color: "#7ad0ff", style: "gold", image: img("aquarius_camus.jpg"),
      desc: "绝对零度的黄金水瓶。以绝对冰冻教导弟子，把慈悲藏在极寒之后。" },
    { id: "c5_06", name: "米罗", title: "天蝎座 黄金圣斗士", rarity: 5, series: "黄金十二宫", attr: "毒针", color: "#e07050", style: "gold", image: img("scorpio_milo.jpg"),
      desc: "猩红毒针的黄金蝎。限制之术精准而华丽，一击即可让对手心悦诚服。" },
    { id: "c5_07", name: "穆", title: "牡羊座 黄金圣斗士", rarity: 5, series: "黄金十二宫", attr: "念力", color: "#c8b8ff", style: "gold", image: img("aries_mu.jpg"),
      desc: "圣域最出色的修理师与念力师。水晶墙之后，是温和平静的黄金牡羊。" },
    { id: "c5_08", name: "撒加", title: "双子座 黄金圣斗士", rarity: 5, series: "黄金十二宫", attr: "幻胧", color: "#6a8aff", style: "gold", image: img("gemini_saga.jpg"),
      desc: "善恶并存的黄金双子。幻胧魔皇拳可改写人心，也让他自己走在悬崖上。" },
    { id: "c5_09", name: "卡农", title: "海龙将军", rarity: 5, series: "海界", attr: "海龙", color: "#2aa8b8", style: "sea", image: img("sea_dragon_kanon.jpg"),
      desc: "撒加的胞弟，海界海龙将军。从深渊走出后，把昔日的野心锻成守护。" },
    { id: "c5_10", name: "城户沙织", title: "雅典娜", rarity: 5, series: "神明", attr: "神徽", color: "#d8c8ff", style: "goddess", image: img("athena_saori.jpg"),
      desc: "女神雅典娜的人间化身。以杖与盾守护大地，把爱与和平交给圣斗士。" },
    { id: "c5_11", name: "阿鲁迪巴", title: "金牛座 黄金圣斗士", rarity: 5, series: "黄金十二宫", attr: "巨力", color: "#d4a05a", style: "gold", image: img("taurus_aldebaran.jpg"),
      desc: "圣域最强之盾。泰然的黄金金牛一挥巨角，便能挡住暴雨般的拳风。" },
    { id: "c5_12", name: "迪斯马斯克", title: "巨蟹座 黄金圣斗士", rarity: 5, series: "黄金十二宫", attr: "积尸气", color: "#5aaa6a", style: "gold", image: img("cancer_deathmask.jpg"),
      desc: "积尸气的黄金巨蟹。笑容轻佻，宫殿墙上挂满失败者的面具。" },
    { id: "c5_13", name: "童虎", title: "天秤座 黄金圣斗士", rarity: 5, series: "黄金十二宫", attr: "平衡", color: "#c4a86a", style: "gold", image: img("libra_dohko.jpg"),
      desc: "五老峰上的师父，也是黄金天秤。武器库一旦打开，便是最后的公平。" },
    { id: "c5_14", name: "修罗", title: "摩羯座 黄金圣斗士", rarity: 5, series: "黄金十二宫", attr: "圣剑", color: "#c8c0a0", style: "gold", image: img("capricorn_shura.jpg"),
      desc: "右手可化圣剑的黄金摩羯。以绝对的忠诚行走在刀锋之上。" },
    { id: "c5_15", name: "阿布罗狄", title: "双鱼座 黄金圣斗士", rarity: 5, series: "黄金十二宫", attr: "玫瑰", color: "#e89ab0", style: "gold", image: img("pisces_aphrodite.jpg"),
      desc: "以玫瑰为刃的黄金双鱼。美丽与杀意同时绽放在圣域尽头的花道上。" },
    { id: "c5_16", name: "哈迪斯", title: "冥王", rarity: 5, series: "冥界", attr: "冥火", color: "#8a6aaa", style: "hades", image: img("hades.jpg"),
      desc: "冥界的主宰。沉默的帝王以永恒的宁静，邀请所有生者走入他的国度。" },

    { id: "c4_01", name: "星矢", title: "天马座 青铜圣斗士", rarity: 4, series: "青铜五小强", attr: "流星", color: "#c05040", style: "bronze", image: img("pegasus_seiya.jpg"),
      desc: "天马座青铜圣斗士。天马流星拳如陨石雨落下，永不放弃是他的圣衣。" },
    { id: "c4_02", name: "紫龙", title: "天龙座 青铜圣斗士", rarity: 4, series: "青铜五小强", attr: "庐山", color: "#2e8a5a", style: "bronze", image: img("dragon_shiryu.jpg"),
      desc: "天龙座青铜圣斗士。庐山升龙霸可冲破瀑布，盾与拳同样坚不可摧。" },
    { id: "c4_03", name: "冰河", title: "天鹅座 青铜圣斗士", rarity: 4, series: "青铜五小强", attr: "冰霜", color: "#9ad4e8", style: "bronze", image: img("cygnus_hyoga.jpg"),
      desc: "天鹅座青铜圣斗士。钻石星尘自极寒中绽放，把温柔藏进冰里。" },
    { id: "c4_04", name: "瞬", title: "仙女座 青铜圣斗士", rarity: 4, series: "青铜五小强", attr: "锁链", color: "#c070b0", style: "bronze", image: img("andromeda_shun.jpg"),
      desc: "仙女座青铜圣斗士。防御之链可感知恶意，也愿用自己挡住所有伤害。" },
    { id: "c4_05", name: "一辉", title: "凤凰座 青铜圣斗士", rarity: 4, series: "青铜五小强", attr: "凤凰", color: "#a03080", style: "bronze", image: img("phoenix_ikki.jpg"),
      desc: "凤凰座青铜圣斗士。从死亡中一次次复生，幻魔拳让弱者先看见自己的心。" },
    { id: "c4_06", name: "魔铃", title: "鹰座 白银圣斗士", rarity: 4, series: "白银圣斗士", attr: "鹰眼", color: "#c0a890", style: "silver", image: img("eagle_marin.jpg"),
      desc: "星矢的师父。银鹰在圣域山风里守望，面具之下是未曾说尽的往事。" },
    { id: "c4_07", name: "莎尔娜", title: "蛇夫座 白银圣斗士", rarity: 4, series: "白银圣斗士", attr: "雷击", color: "#8a70b0", style: "silver", image: img("ophiuchus_shaina.jpg"),
      desc: "圣域的女战士。雷霆与自尊同在，面具是她给自己立下的戒律。" },
    { id: "c4_08", name: "齐格弗里德", title: "神斗士 亚斯加德", rarity: 4, series: "神斗士", attr: "奥丁", color: "#4a6aa0", style: "god", image: img("god_siegfried.jpg"),
      desc: "亚斯加德最强的神斗士。如北欧英雄般背负诅咒与荣耀，为极地而战。" },
    { id: "c4_09", name: "托尔", title: "神斗士 亚斯加德", rarity: 4, series: "神斗士", attr: "巨力", color: "#c05030", style: "god", image: img("god_thor.jpg"),
      desc: "亚斯加德的巨人。巨斧可劈开冰川，笑声比雷鸣更先到达。" },
    { id: "c4_10", name: "哈根", title: "神斗士 亚斯加德", rarity: 4, series: "神斗士", attr: "极寒", color: "#70c8e0", style: "god", image: img("god_hagen.jpg"),
      desc: "冰与火之间的神斗士。极寒吐息能把战场冻成一面镜子。" },
    { id: "c4_11", name: "希度", title: "神斗士 亚斯加德", rarity: 4, series: "神斗士", attr: "狼牙", color: "#5a6a88", style: "god", image: img("god_syd.jpg"),
      desc: "如狼一般的神斗士。在极夜雪原上，他比风更快地捕捉猎物。" },
    { id: "c4_12", name: "米伊美", title: "神斗士 亚斯加德", rarity: 4, series: "神斗士", attr: "弦音", color: "#b8a0d0", style: "god", image: img("god_mime.jpg"),
      desc: "以竖琴作战的神斗士。弦音可扰乱小宇宙，也可弹出一段悲伤的回忆。" },

    { id: "c3_01", name: "美斯迪", title: "蜥蜴座 白银圣斗士", rarity: 3, series: "白银圣斗士", attr: " Narcisse", color: "#c8c8d0", style: "silver", image: img("lizard_misty.jpg"),
      desc: "以美貌自矜的白银蜥蜴。圣衣光洁如镜，却在面对真正的小宇宙时裂开。" },
    { id: "c3_02", name: "巴伯尔", title: "半人马座 白银圣斗士", rarity: 3, series: "白银圣斗士", attr: "火焰", color: "#d07040", style: "silver", image: img("centaurus_babel.jpg"),
      desc: "白银半人马。火焰拳可点燃竞技场，性格急躁，对圣域的命令毫不迟疑。" },
    { id: "c3_03", name: "雅米安", title: "乌鸦座 白银圣斗士", rarity: 3, series: "白银圣斗士", attr: "群鸦", color: "#4a4850", style: "silver", image: img("crow_jamian.jpg"),
      desc: "白银乌鸦。一挥手便召来鸦群，在黄昏里为圣域传递不祥的消息。" },
    { id: "c3_04", name: "阿尔戈尔", title: "英仙座 白银圣斗士", rarity: 3, series: "白银圣斗士", attr: "石化", color: "#8a8890", style: "silver", image: img("perseus_algol.jpg"),
      desc: "白银英仙。盾上的石之目光能冻结动作，也冻结了旁人的呼吸。" },
    { id: "c3_05", name: "摩西", title: "鲸鱼座 白银圣斗士", rarity: 3, series: "白银圣斗士", attr: "潮力", color: "#5a8aa0", style: "silver", image: img("whale_moses.jpg"),
      desc: "白银鲸鱼。体格如岸边的巨兽，一击便可掀起整片浪潮。" },
    { id: "c3_06", name: "克里斯托", title: "南十字座 白银圣斗士", rarity: 3, series: "白银圣斗士", attr: "南十字", color: "#6a88b0", style: "silver", image: img("southern_cross_crista.jpg"),
      desc: "白银南十字。以南天最亮的四星为坐标，在黑夜中为同伴指引方向。" },
    { id: "c3_07", name: "邪武", title: "独角兽座 青铜圣斗士", rarity: 3, series: "青铜圣斗士", attr: "冲锋", color: "#8a7060", style: "bronze", image: img("unicorn_jabu.jpg"),
      desc: "星矢的同期。独角兽的冲锋笔直而骄傲，始终想证明自己配得上圣域。" },
    { id: "c3_08", name: "市", title: "水蛇座 青铜圣斗士", rarity: 3, series: "青铜圣斗士", attr: "水蛇", color: "#5a8a6a", style: "bronze", image: img("hydra_ichi.jpg"),
      desc: "水蛇座青铜圣斗士。看起来胆怯，却会在关键时刻为同伴挡下一击。" },
    { id: "c3_09", name: "蛮", title: "幼狮座 青铜圣斗士", rarity: 3, series: "青铜圣斗士", attr: "蛮力", color: "#c4a070", style: "bronze", image: img("lionet_ban.jpg"),
      desc: "幼狮座青铜圣斗士。拳风带着少年的燥热，笑容比狮子纹章更先亮起来。" },
    { id: "c3_10", name: "卡佩拉", title: "御夫座 白银圣斗士", rarity: 3, series: "白银圣斗士", attr: "轮毂", color: "#8a9ab0", style: "silver", image: img("auriga_capella.jpg"),
      desc: "白银御夫。以轮与缰为武器，在星空车道上为女神驾车前行。" },
    { id: "c2_01", name: "莱恩", title: "圣域卫兵", rarity: 2, series: "圣域见习", attr: "守卫", color: "#8a7a64", style: "bronze",
      desc: "守护圣域大门的见习卫兵。剑还未开刃，目光却已经笔直。" },
    { id: "c2_02", name: "欧洛", title: "圣域卫兵", rarity: 2, series: "圣域见习", attr: "巡夜", color: "#6a6e78", style: "bronze",
      desc: "巡夜的卫兵。火把摇晃时，他总把最安静的那一段路留给同伴。" },
    { id: "c2_03", name: "尼禄", title: "见习圣斗士", rarity: 2, series: "圣域见习", attr: "勤修", color: "#7a6848", style: "bronze",
      desc: "刚穿上练习用圣衣的少年。每一次挥拳都还带着未散的尘土。" },
    { id: "c2_04", name: "卡西亚", title: "见习圣斗士", rarity: 2, series: "圣域见习", attr: "愈合", color: "#6a7a68", style: "bronze",
      desc: "负责包扎与送水的见习生。她记得每个伤员回来时的脚步声。" },
    { id: "c2_05", name: "伊安", title: "传令兵", rarity: 2, series: "圣域见习", attr: "传讯", color: "#8a8060", style: "bronze",
      desc: "在十二宫之间奔跑的传令。信封比他的圣衣更先到达。" },
    { id: "c2_06", name: "玛洛", title: "后勤兵", rarity: 2, series: "圣域见习", attr: "补给", color: "#7a6a58", style: "bronze",
      desc: "管理粮秣与维修的后勤。他说胜利往往从一碗热汤开始。" },
    { id: "c2_07", name: "达斯", title: "守门人", rarity: 2, series: "圣域见习", attr: "门禁", color: "#5a5854", style: "bronze",
      desc: "把守侧门的沉默卫士。钥匙只有一把，问话也不会多一句。" },
    { id: "c2_08", name: "卢卡", title: "火把手", rarity: 2, series: "圣域见习", attr: "点火", color: "#a07040", style: "bronze",
      desc: "在长阶上点燃火盆的少年。火光起处，圣域才真正醒来。" },
  ];

  // fix typo in c3_01 attr
  CARDS.find((c) => c.id === "c3_01").attr = "镜面";

  const POOLS = [
    {
      id: "pool_star",
      name: "黄金十二宫 · 射手座UP",
      type: "limited",
      typeLabel: "限定",
      status: "live",
      start: "2026-11-01T04:00:00+08:00",
      end: "2026-11-22T03:59:59+08:00",
      pityGroup: "limited",
      shareWith: "与后续限定池共享保底进度",
      hasUp: true,
      up5: ["c5_01", "c5_02"],
      up4: ["c4_01", "c4_02", "c4_05"],
      off5: ["c5_05", "c5_06", "c5_07", "c5_08"],
      pool5: ["c5_01", "c5_02", "c5_05", "c5_06", "c5_07", "c5_08"],
      pool4: ["c4_01", "c4_02", "c4_03", "c4_04", "c4_05", "c4_07", "c4_08", "c4_09", "c4_12"],
      pool2: ["c2_01", "c2_02", "c2_03", "c2_04", "c2_05", "c2_06", "c2_07", "c2_08"],
      pool3: ["c3_01", "c3_02", "c3_03", "c3_04", "c3_05", "c3_07", "c3_08", "c3_10"],
      cost: 160,
      dailyLimit: 0,
      hasFree: true,
      ruleVersion: "RULE-2026-11-01-v1.2",
      tagline: "黄金箭指向圣域的夜空",
      desc: "当期 UP：射手座 艾奥罗斯、狮子座 艾奥里亚。SSR（黄金圣斗士 / 神明）与后续角色级限定池共享保底，歪后下次必中当期 UP。"
    },
    {
      id: "pool_perm",
      name: "圣域常驻",
      type: "permanent",
      typeLabel: "常驻",
      status: "live",
      start: "2026-01-01T04:00:00+08:00",
      end: null,
      pityGroup: "permanent",
      shareWith: "常驻池独立保底，不与限定池共享",
      hasUp: false,
      up5: [],
      up4: [],
      off5: [],
      pool5: ["c5_05", "c5_07", "c5_10", "c5_11", "c5_13"],
      pool4: ["c4_02", "c4_04", "c4_06", "c4_07", "c4_08", "c4_11", "c4_12"],
      pool2: ["c2_01", "c2_02", "c2_03", "c2_04", "c2_05", "c2_06", "c2_07", "c2_08"],
      pool3: ["c3_01", "c3_02", "c3_03", "c3_04", "c3_05", "c3_06", "c3_07", "c3_08", "c3_09", "c3_10"],
      cost: 160,
      dailyLimit: 0,
      hasFree: false,
      ruleVersion: "RULE-2026-11-01-v1.2",
      tagline: "永远向圣斗士敞开的圣域",
      desc: "常驻图鉴池，可抽出多位 SSR 黄金圣斗士与雅典娜。保底独立计算，不含当期限定 UP。"
    },
    {
      id: "pool_beginner",
      name: "启程圣衣",
      type: "beginner",
      typeLabel: "新手",
      status: "live",
      start: "2026-01-01T04:00:00+08:00",
      end: null,
      pityGroup: "beginner",
      shareWith: "新手池独立计数，至多抽取 50 次",
      hasUp: false,
      up5: [],
      up4: ["c4_02", "c4_07"],
      off5: [],
      pool5: ["c5_07", "c5_11"],
      pool4: ["c4_02", "c4_04", "c4_07", "c4_08"],
      pool2: ["c2_01", "c2_02", "c2_03", "c2_04", "c2_05", "c2_06", "c2_07", "c2_08"],
      pool3: ["c3_01", "c3_02", "c3_03", "c3_04", "c3_07"],
      cost: 160,
      dailyLimit: 0,
      totalLimit: 50,
      hasFree: true,
      ruleVersion: "RULE-2026-11-01-v1.2",
      tagline: "送给新圣斗士的第一件圣衣",
      desc: "仅可抽取 50 次。前 10 次十连必出 SR 及以上。适合熟悉抽卡节奏，完成后池将关闭。"
    },
    {
      id: "pool_ocean",
      name: "海皇波塞冬篇",
      type: "limited",
      typeLabel: "限定",
      status: "upcoming",
      start: "2026-11-22T04:00:00+08:00",
      end: "2026-12-13T03:59:59+08:00",
      pityGroup: "limited",
      shareWith: "与「黄金十二宫 · 射手座UP」共享保底进度",
      hasUp: true,
      up5: ["c5_03", "c5_09"],
      up4: ["c4_10", "c4_06", "c4_03"],
      off5: ["c5_05", "c5_06", "c5_07", "c5_08"],
      pool5: ["c5_03", "c5_09", "c5_05", "c5_06", "c5_07", "c5_08"],
      pool4: ["c4_03", "c4_06", "c4_10", "c4_01", "c4_08"],
      pool2: ["c2_01", "c2_02", "c2_03", "c2_04", "c2_05", "c2_06", "c2_07", "c2_08"],
      pool3: ["c3_01", "c3_06", "c3_02", "c3_05"],
      cost: 160,
      dailyLimit: 0,
      hasFree: false,
      ruleVersion: "RULE-2026-11-01-v1.2",
      tagline: "下一程，潜入七柱海洋",
      desc: "即将开启。UP：海皇 波塞冬、海龙 卡农。开启后继承当前限定池保底与大保底状态。"
    },
    {
      id: "pool_aurora",
      name: "黄金十二宫 · 处女座UP",
      type: "limited",
      typeLabel: "限定",
      status: "ended",
      start: "2026-10-11T04:00:00+08:00",
      end: "2026-11-01T03:59:59+08:00",
      pityGroup: "limited",
      shareWith: "已结束，保底进度已继承至「黄金十二宫 · 射手座UP」",
      hasUp: true,
      up5: ["c5_04"],
      up4: ["c4_03", "c4_12"],
      off5: ["c5_05", "c5_07"],
      pool5: ["c5_04", "c5_05", "c5_07"],
      pool4: ["c4_03", "c4_12", "c4_08"],
      pool2: ["c2_01", "c2_02", "c2_03", "c2_04", "c2_05", "c2_06", "c2_07", "c2_08"],
      pool3: ["c3_01", "c3_02", "c3_10"],
      cost: 160,
      dailyLimit: 0,
      hasFree: false,
      ruleVersion: "RULE-2026-10-11-v1.1",
      tagline: "上一期的天舞宝轮，已收入图鉴",
      desc: "本期已结束。若你曾在本池积累保底，进度已自动带到当前限定池。"
    }
  ];

  const ANNOUNCEMENTS = [
    { id: "n1", type: "version", title: "AICar 圣域开启内测", time: "2026-11-01 10:00",
      pin: true, summary: "多端同步上线：卡池、图鉴、保底进度与概率公示现已开放。本原型为圣斗士星矢主题的内部交流版本。",
      body: "欢迎来到 AICar 圣域。首版提供限定 / 常驻 / 新手三类卡池，公开保底进度，并在应用内提供带规则版本的概率公示。SSR 对应黄金圣斗士与神明，SR 对应青铜五小强与神斗士等，R 对应白银及其他圣斗士，N 对应圣域见习与卫兵。首版暂不开放真实货币充值，钻石可通过任务、活动与重复转化获得。本皮肤仅供内部交流，请勿公开传播。" },
    { id: "n2", type: "notice", title: "概率公示规则版本 v1.2 生效", time: "2026-11-01 04:00",
      pin: true, summary: "综合概率、硬保底与 UP 大保底规则现以 RULE-2026-11-01-v1.2 为准。",
      body: "自 2026-11-01 04:00（北京时间）起，全量环境启用规则版本 RULE-2026-11-01-v1.2。SSR（5 星）基础概率 0.600%，含保底综合概率 1.600%，第 74 抽起每抽 +6%，最多 90 次必出。重复转化按 N/R/SR/SSR = 5/20/100/500 钻石结算。公示页可查看完整规则，数据由服务端下发。" },
    { id: "n3", type: "event", title: "每日登录赠抽卡券", time: "2026-11-01 00:00",
      pin: false, summary: "活动期间每日登录可领取抽卡券 ×1，别忘记在任务页领取。",
      body: "11 月登录活动进行中：每日首次登录可在「任务」页领取抽卡券 ×1。抽卡券与钻石可在同一卡池使用，同时持有时默认优先扣券。" },
    { id: "n4", type: "compliance", title: "理性消费与防沉迷提示", time: "2026-11-01 00:00",
      pin: false, summary: "连续抽取将提示近期消耗。未成年人保护与实名能力已预留。",
      body: "我们将在连续抽取达到一定次数时提示你查看近期消耗。请合理安排游戏时间。未成年人相关限制将在完成实名后生效，入口位于「合规与防沉迷」。" }
  ];

  const FAQ = [
    { q: "单抽和十连有折扣吗？", a: "首版没有十连折扣。单抽消耗 160 钻石或 1 张抽卡券，十连消耗 1600 钻石或 10 张抽卡券。" },
    { q: "保底会不会在限定池之间清空？", a: "角色级限定池共享同一组保底与 UP 大保底。常驻池、新手池独立计数。卡池详情页的保底条会写明共享范围。" },
    { q: "为什么小程序里看不到用钻石抽？", a: "若你正在使用 iOS 端微信小程序，受平台规则限制，首版只保留免费抽与券抽，不会出现付费入口或外部支付引导。" },
    { q: "重复的圣衣能怎么办？", a: "重复获得会按 D6 规则自动转化为钻石与星尘：N 5 钻、R 20 钻、SR 100 钻、SSR 500 钻（并附少量星尘）。星尘可在兑换商店换取抽卡券等道具。" },
    { q: "抽卡失败会不会扣两次？", a: "每次抽卡使用唯一请求号。弱网或超时后请使用「重试 / 回查结果」，不会重复扣费。" },
    { q: "记录能查多久？", a: "抽卡记录可在「记录」中按卡池、稀有度筛选查询，换端登录同一账号后仍然可见。" },
    { q: "首版可以充值吗？", a: "不可以。首版不提供真实货币充值。钻石来自任务、活动发放与重复转化。" }
  ];

  const SHOP = [
    { id: "s1", name: "抽卡券", desc: "可在任意开放卡池使用", price: 20, unit: "星尘", stock: "不限", type: "ticket", amount: 1, enabled: true },
    { id: "s2", name: "抽卡券 ×10", desc: "十连更方便的兑换", price: 180, unit: "星尘", stock: "不限", type: "ticket", amount: 10, enabled: true },
    { id: "s3", name: "限定纪念铭牌", desc: "装饰用，装点个人主页", price: 60, unit: "星尘", stock: "每账号 1", type: "badge", amount: 1, enabled: true },
    { id: "s4", name: "往期 UP 自选券", desc: "自选往期 SSR 圣斗士（即将开放）", price: 720, unit: "星尘", stock: "未开放", type: "selector", amount: 1, enabled: false },
    { id: "s5", name: "圣衣涂装：星屑", desc: "为已拥有的圣衣解锁星屑涂装", price: 40, unit: "星尘", stock: "不限", type: "skin", amount: 1, enabled: true }
  ];

  const TASKS = [
    { id: "t1", group: "每日", name: "每日登录", desc: "今天进入圣域", reward: "抽卡券 ×1", type: "ticket", amount: 1, action: "claim" },
    { id: "t2", group: "每日", name: "每日免费单抽", desc: "在任意开放卡池使用免费次数", reward: "星尘 ×5", type: "dust", amount: 5, action: "goto-home" },
    { id: "t3", group: "每日", name: "浏览概率公示", desc: "完整阅读一次公示页", reward: "钻石 ×20", type: "diamond", amount: 20, action: "goto-odds" },
    { id: "t4", group: "成长", name: "完成一次十连", desc: "任意卡池进行一次十连", reward: "钻石 ×40", type: "diamond", amount: 40, action: "goto-home" },
    { id: "t5", group: "成长", name: "收集 10 件圣衣", desc: "图鉴收集达到 10", reward: "抽卡券 ×2", type: "ticket", amount: 2, action: "goto-gallery" },
    { id: "t6", group: "成长", name: "查看一次抽卡记录", desc: "打开记录页并浏览批次", reward: "星尘 ×10", type: "dust", amount: 10, action: "goto-history" }
  ];

  const CONVERT = { 5: { diamond: 500, dust: 20 }, 4: { diamond: 100, dust: 8 }, 3: { diamond: 20, dust: 2 }, 2: { diamond: 5, dust: 1 } };

  const RULE = {
    version: "RULE-2026-11-01-v1.2",
    effective: "2026-11-01 04:00",
    timezone: "Asia/Shanghai（北京时间）",
    scope: "全量用户",
    rates: [
      { rarity: "SSR · 5 星", base: "0.600%", comprehensive: "1.600%", pity: "最多 90 次必出；第 74 抽起每抽 +6%" },
      { rarity: "SR · 4 星", base: "5.100%", comprehensive: "13.000%", pity: "每 10 次必出 SR 及以上" },
      { rarity: "R · 3 星", base: "24.300%", comprehensive: "22.400%", pity: "—" },
      { rarity: "N · 2 星", base: "70.000%", comprehensive: "63.000%", pity: "—" }
    ],
    upShare: "限定池出 SSR 时，有 50% 为基础概率获得当期 UP；若未获得 UP，则下一次 SSR 必为当期 UP（大保底）。若当期有两名 UP，则在 UP 内均分。",
    soft: "自第 74 抽起，SSR 出率在基础 0.600% 上每抽提升 6 个百分点（+6%），直至第 90 抽必出。综合概率已计入该软保底曲线。",
    share: "「黄金十二宫 · 射手座UP」与后续「海皇波塞冬篇」等角色级限定池共享未出 SSR 计数与大保底状态。常驻「圣域常驻」、新手「启程圣衣」独立计数。"
  };

  const PAGES = [
    { id: "splash", name: "启动页", group: "账户", p: "P0" },
    { id: "login", name: "登录", group: "账户", p: "P0" },
    { id: "home", name: "卡池列表", group: "抽卡", p: "P0" },
    { id: "pool", name: "卡池详情", group: "抽卡", p: "P0" },
    { id: "draw", name: "抽卡演出 / 揭示", group: "抽卡", p: "P0" },
    { id: "result", name: "结果总览", group: "抽卡", p: "P0" },
    { id: "retry", name: "弱网补单 / 重试", group: "抽卡", p: "P0" },
    { id: "history", name: "抽卡记录", group: "记录", p: "P0" },
    { id: "batch", name: "批次详情", group: "记录", p: "P0" },
    { id: "stats", name: "抽卡统计", group: "记录", p: "P1" },
    { id: "gallery", name: "图鉴", group: "收集", p: "P0" },
    { id: "card", name: "卡牌详情", group: "收集", p: "P0" },
    { id: "bag", name: "背包", group: "收集", p: "P1" },
    { id: "convert", name: "重复转化", group: "收集", p: "P0" },
    { id: "shop", name: "兑换商店", group: "资源", p: "P1" },
    { id: "wallet", name: "钱包 / 资源", group: "资源", p: "P0" },
    { id: "ledger", name: "货币流水", group: "资源", p: "P1" },
    { id: "tasks", name: "任务 / 免费抽", group: "资源", p: "P1" },
    { id: "tickets", name: "券包", group: "资源", p: "P1" },
    { id: "odds", name: "概率公示", group: "合规", p: "P0" },
    { id: "news", name: "公告 / 活动", group: "运营", p: "P1" },
    { id: "news-detail", name: "公告详情", group: "运营", p: "P1" },
    { id: "profile", name: "个人中心", group: "我的", p: "P0" },
    { id: "settings", name: "设置", group: "我的", p: "P1" },
    { id: "themes", name: "主题选择", group: "我的", p: "P0" },
    { id: "help", name: "帮助 / 客服", group: "合规", p: "P1" },
    { id: "compliance", name: "防沉迷与合规", group: "合规", p: "P0" },
    { id: "realname", name: "实名认证", group: "合规", p: "P1" },
    { id: "share", name: "分享卡片", group: "运营", p: "P1" }
  ];

  const ENDS = [
    { id: "h5-pc", name: "H5 桌面", short: "PC", desc: "桌面浏览器，内容宽 1120px，十连 5×2，支持键盘与悬停。" },
    { id: "h5-mobile", name: "H5 移动", short: "移动", desc: "移动浏览器，需适配地址栏与小屏布局，十连 3×4。" },
    { id: "mp", name: "微信小程序", short: "小程序", desc: "微信胶囊栏、分享卡片；iOS 仅免费抽 / 券抽。" },
    { id: "app", name: "App", short: "App", desc: "原生状态栏与 Tab，演出与触觉可开到最高保真。" }
  ];

  const THEMES = [
    { id: "goldcloth", name: "黄金圣衣", desc: "黑金圣域，本主题默认", swatches: ["#0a0804", "#e8c15a", "#9a6b20"] },
    { id: "star", name: "星穹暗夜", desc: "深空蓝金", swatches: ["#07090f", "#d4b072", "#7b93ff"] },
    { id: "sakura", name: "樱花粉", desc: "夜樱与暖金", swatches: ["#2a1820", "#ffb6c8", "#f0c27a"] },
    { id: "cyber", name: "赛博霓虹", desc: "青与品红的夜", swatches: ["#05060a", "#00f0e0", "#ff2bd6"] },
    { id: "ink", name: "古风水墨", desc: "宣纸、朱砂与青铜", swatches: ["#1a1814", "#c44a3a", "#c4a86a"] },
    { id: "fresh", name: "清新浅色", desc: "浅底青碧，日间模式", swatches: ["#f3f6f8", "#1a9a96", "#2a7ae0"] },
    { id: "ocean", name: "海洋蓝", desc: "深海与日出金", swatches: ["#07141e", "#3ec8d8", "#f0c060"] }
  ];

  global.DATA = { CARDS, POOLS, ANNOUNCEMENTS, FAQ, SHOP, TASKS, CONVERT, RULE, PAGES, ENDS, THEMES };

  global.DATA.card = (id) => CARDS.find((c) => c.id === id);
  global.DATA.pool = (id) => POOLS.find((p) => p.id === id);
})(window);
