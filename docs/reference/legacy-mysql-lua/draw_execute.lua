-- =============================================================================
-- draw_execute.lua —— 原子抽卡脚本（生产形态，Redis 7 / Lua 5.1）
-- 对应实现：apps/api-server/src/modules/draw/draw.service.ts
--
-- ★ 为什么必须是 Lua
--   一次抽卡要原子地完成四件事：判幂等 → 读并推进保底 → 扣费 → 写结果缓存。
--   任何一步拆到应用层都会出现"两个请求都读到 sinceLastSsr=89"的竞态，
--   结果是同一抽出了两次硬保底（等于白送两发 SSR）。
--   Redis 单线程执行 Lua，天然把"读-改-写"合成一个原子步骤 —— 这是**零分布式锁**
--   的全部依据（01 §2.1）。
--
-- ★ 为什么用 hash tag `{u:<userId>}`
--   Redis Cluster 按 key 的 hash slot 分片。只有把同一用户的 idem / pity / wallet
--   三个 key 用相同的 `{...}` 前缀包住，它们才会落在同一个 slot，
--   Lua 里跨 key 操作才合法（否则 CROSSSLOT 报错）。
--
-- KEYS[1] 幂等键      {u:<userId>}:idem:<requestId>       string（值为 DONE 后的结果 JSON）
-- KEYS[2] 保底状态    {u:<userId>}:pity:<pityGroup>       hash
-- KEYS[3] 钱包        {u:<userId>}:wallet                 hash
-- KEYS[4] 日计数      {u:<userId>}:daily:<poolId>:<date>  string
--
-- ARGV[1] 请求参数 JSON：
--   {
--     userId, requestId, poolId, pityGroup, times,
--     payType, costAmount, seed, algorithmVersion, poolVersion,
--     idemTtlSec,
--     pool: { up5[], up4[], off5[], pool5[], pool4[], pool3[], pool2[] },
--     rule: { hardRarity, hardAt, softRarity, softStartAt, stepPerDraw,
--             baseRate5, baseRate4, baseRate3, srInterval, srIntervalMinRarity,
--             upRate, upMissThreshold },
--     dailyLimit, totalLimit
--   }
--
-- 返回：{ code, resultJson }
--   code 0     = 成功（resultJson 为抽卡结果，调用方回写 idem 并投 Kafka）
--   code 30015 = 处理中（幂等键已存在且为 PENDING）
--   code 30010 = 卡池总次数用尽
--   code 30005 = 超出每日上限
--   code 30003 / 30004 = 余额不足
-- =============================================================================

local idemKey = KEYS[1]
local pityKey = KEYS[2]
local walletKey = KEYS[3]
local dailyKey = KEYS[4]

local req = cjson.decode(ARGV[1])

-- ---------------------------------------------------------------------------
-- 0. 幂等：已存在直接返回
-- ---------------------------------------------------------------------------
local existing = redis.call('GET', idemKey)
if existing then
  if existing == 'PENDING' then
    return { 30015, '' }
  end
  -- 已完成：原样回放首次结果（绝不重新抽，否则用户的钱买到了另一个结果）
  return { 0, existing }
end

-- 先占位，后续任何失败都要删掉（否则会把失败永久缓存成"处理中"）
redis.call('SET', idemKey, 'PENDING', 'PX', req.idemTtlSec)

-- 辅助：失败时清理幂等键
local function abort(code)
  redis.call('DEL', idemKey)
  return { code, '' }
end

-- ---------------------------------------------------------------------------
-- 1. 读取保底状态（hash 缺省即初始化，等价 createPityState）
-- ---------------------------------------------------------------------------
local p = redis.call('HMGET', pityKey,
  'totalDrawCount', 'usedCount', 'sinceLastSsr', 'sinceLastSrAbove',
  'softPityCounter', 'upMissCount', 'lastSsrCardId')
local totalDrawCount = tonumber(p[1]) or 0
local usedCount      = tonumber(p[2]) or 0
local sinceLastSsr   = tonumber(p[3]) or 0
local sinceLastSrAbove = tonumber(p[4]) or 0
local softPityCounter  = tonumber(p[5]) or 0
local upMissCount      = tonumber(p[6]) or 0

local times = tonumber(req.times)
local rule  = req.rule

-- 卡池总次数上限（新手池 50）
local totalLimit = tonumber(req.totalLimit) or 0
if totalLimit > 0 and usedCount + times > totalLimit then
  return abort(30010)
end

-- 每日上限
if tonumber(req.dailyLimit) > 0 then
  local today = tonumber(redis.call('GET', dailyKey) or '0')
  if today + times > tonumber(req.dailyLimit) then
    return abort(30005)
  end
end

-- ---------------------------------------------------------------------------
-- 2. 扣费（调用方已在应用层判过能力位，这里只做"够不够"与扣减）
--    payType: 1 免费 / 2 抽卡券 / 3 钻石
-- ---------------------------------------------------------------------------
local payType = tonumber(req.payType)
local costAmount = tonumber(req.costAmount)

if payType == 2 then
  local ticket = tonumber(redis.call('HGET', walletKey, 'ticket') or '0')
  if ticket < costAmount then return abort(30004) end
  redis.call('HINCRBY', walletKey, 'ticket', -costAmount)
elseif payType == 3 then
  local diamond = tonumber(redis.call('HGET', walletKey, 'diamond') or '0')
  if diamond < costAmount then return abort(30003) end
  redis.call('HINCRBY', walletKey, 'diamond', -costAmount)
else
  local free = tonumber(redis.call('HGET', walletKey, 'freeToday') or '0')
  if free <= 0 then return abort(30004) end
  redis.call('HINCRBY', walletKey, 'freeToday', -1)
end

-- ---------------------------------------------------------------------------
-- 3. 判定（与 shared/domain/drawRule.ts 逐行对应）
--    顺序固定：硬保底 → 四档轮盘 → 间隔保底约束 → UP 判定 → 推进状态
-- ---------------------------------------------------------------------------

-- xorshift32：与 TS 端 createRng 完全一致的确定性 PRNG，保证"客户端看到的序列 = 审计重放的序列"
local state = tonumber(req.seed) % 4294967296
if state == 0 then state = 2654435769 end
local function nextFloat()
  state = state ~ (state << 13)
  state = state ~ (state >> 17)
  state = state ~ (state << 5)
  state = state % 4294967296
  return state / 4294967296
end
local function pickFrom(list)
  if #list == 0 then return nil end
  local idx = math.floor(nextFloat() * #list) + 1
  return list[idx]
end

-- 本抽的 5 星概率（含软保底爬升）
local function chance5(sinceSsr)
  local nextIndex = sinceSsr + 1
  if nextIndex >= rule.hardAt then return 1.0 end
  if nextIndex >= rule.softStartAt then
    local stepCount = nextIndex - (rule.softStartAt - 1)
    local v = rule.baseRate5 + stepCount * rule.stepPerDraw
    if v > 1 then return 1.0 end
    return v
  end
  return rule.baseRate5
end

local cards = {}
local raritySeq = {}

for i = 1, times do
  -- 3.1 硬保底：跳过轮盘
  local nextIndex = sinceLastSsr + 1
  local p5 = chance5(sinceLastSsr)
  local rarity, isHard
  if nextIndex >= rule.hardAt then
    rarity, isHard = rule.hardRarity, true
  else
    local roll = nextFloat()
    local p4, p3 = rule.baseRate4, rule.baseRate3
    local acc5 = p5
    local acc4 = math.min(1, p5 + p4)
    local acc3 = math.min(1, p5 + p4 + p3)
    if roll < acc5 then
      rarity = 5
    elseif roll < acc4 then
      rarity = 4
    elseif roll < acc3 then
      rarity = 3
    else
      rarity = 2
    end
    isHard = false
  end

  -- 3.2 间隔保底约束：跨抽口径，单抽与十连共用
  local intervalDue = (sinceLastSrAbove + 1) >= rule.srInterval
  if intervalDue and rarity < rule.srIntervalMinRarity then
    rarity = rule.srIntervalMinRarity
  end

  -- 3.3 UP 判定 + 选卡
  local cardId, isUp, wasGuaranteed = nil, false, false
  if rarity >= 5 then
    local upReady = upMissCount >= rule.upMissThreshold
    local hitUp = upReady or (nextFloat() < rule.upRate)
    if hitUp then
      cardId = pickFrom(req.pool.up5) or pickFrom(req.pool.pool5)
      isUp, wasGuaranteed = true, upReady
    else
      local offPool = (#req.pool.off5 > 0) and req.pool.off5 or req.pool.pool5
      cardId = pickFrom(offPool)
    end
  elseif rarity >= 4 then
    -- 4 星 UP 组：歪了就是歪了，不产生"下次必中"
    if #req.pool.up4 > 0 and nextFloat() < rule.upRate then
      cardId, isUp = pickFrom(req.pool.up4), true
    else
      cardId = pickFrom(req.pool.pool4)
    end
  elseif rarity >= 3 then
    cardId = pickFrom(req.pool.pool3)
  else
    -- N 档为空时回退到 R 池（兼容旧配置）
    cardId = pickFrom(req.pool.pool2) or pickFrom(req.pool.pool3)
  end

  -- 3.4 保底触发类型（0 无 / 1 软 / 2 硬 / 3 大保底 / 4 间隔）
  local pityType = 0
  if rarity >= 5 then
    if intervalDue then pityType = 4
    elseif wasGuaranteed then pityType = 3
    elseif isHard then pityType = 2
    elseif p5 > rule.baseRate5 and nextIndex >= rule.softStartAt then pityType = 1
    end
  elseif intervalDue then
    pityType = 4
  end

  cards[i] = {
    seq = i, cardId = cardId, rarity = rarity, isUp = isUp,
    isPityTriggered = (pityType ~= 0), pityType = pityType, chance5AtDraw = p5,
  }
  raritySeq[i] = rarity

  -- 3.5 推进状态：用**最终** rarity（含间隔保底抬升），且只推进一次
  totalDrawCount = totalDrawCount + 1
  usedCount = usedCount + 1
  if rarity >= rule.hardRarity then
    sinceLastSsr, softPityCounter = 0, 0
    upMissCount = isUp and 0 or (upMissCount + 1)
  else
    sinceLastSsr = sinceLastSsr + 1
    if sinceLastSsr >= rule.softStartAt then softPityCounter = softPityCounter + 1 end
  end
  if rarity >= rule.srIntervalMinRarity then
    sinceLastSrAbove = 0
  else
    sinceLastSrAbove = sinceLastSrAbove + 1
  end
end

-- ---------------------------------------------------------------------------
-- 4. 写回状态 + 结果
-- ---------------------------------------------------------------------------
local closed = 0
if totalLimit > 0 and usedCount >= totalLimit then closed = 1 end

redis.call('HSET', pityKey,
  'totalDrawCount', totalDrawCount,
  'usedCount', usedCount,
  'sinceLastSsr', sinceLastSsr,
  'sinceLastSrAbove', sinceLastSrAbove,
  'softPityCounter', softPityCounter,
  'upMissCount', upMissCount,
  'closed', closed)

if tonumber(req.dailyLimit) > 0 then
  redis.call('INCRBY', dailyKey, times)
  redis.call('EXPIRE', dailyKey, 86400)
end

local result = cjson.encode({
  requestId = req.requestId,
  poolId = req.poolId,
  times = times,
  payType = payType,
  costAmount = costAmount,
  seed = req.seed,
  algorithmVersion = req.algorithmVersion,
  poolVersion = req.poolVersion,
  raritySeq = raritySeq,
  cards = cards,
  pity = {
    pityGroup = req.pityGroup,
    sinceLastSsr = sinceLastSsr,
    usedCount = usedCount,
    totalDrawCount = totalDrawCount,
    sinceLastSrAbove = sinceLastSrAbove,
    upMissCount = upMissCount,
    closed = closed,
    totalLimit = totalLimit,
  },
  -- ★ 快照是"本批之前"的状态，审计重放要靠它做初始态
  pitySnapshot = {
    pityGroup = req.pityGroup,
    totalDrawCount = totalDrawCount - times,
    usedCount = usedCount - times,
  },
})

-- 结果缓存 10min（比幂等键短：结果丢了还能靠 U08 回查 + U07 补拉，不致命）
redis.call('SET', idemKey, result, 'EX', 600)

return { 0, result }
