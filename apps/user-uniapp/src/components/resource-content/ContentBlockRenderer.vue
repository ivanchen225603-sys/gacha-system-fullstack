<template>
  <view class="blocks">
    <!--
      按 block 的 type 分支渲染，**不做 v-html 直出**：
      正文由服务端净化成结构化块（`ContentBlockSchema` 的 discriminatedUnion），
      三端共用同一渲染器，小程序不会被富文本标签污染、也不会出现 XSS。
    -->
    <template v-for="(block, index) in blocks" :key="index">
      <text v-if="block.type === 'h'" class="blocks__h">{{ block.text }}</text>

      <text v-else-if="block.type === 'p'" class="blocks__p">{{ block.text }}</text>

      <view v-else-if="block.type === 'ul'" class="blocks__ul">
        <view v-for="(line, lineIndex) in block.items" :key="lineIndex" class="blocks__li">
          <text class="blocks__li-dot" aria-hidden="true">·</text>
          <text class="blocks__li-text">{{ line }}</text>
        </view>
      </view>

      <view v-else-if="block.type === 'kv'" class="blocks__kv">
        <view v-for="(row, rowIndex) in block.rows" :key="rowIndex" class="blocks__kv-row">
          <text class="blocks__kv-key">{{ row.k }}</text>
          <text class="blocks__kv-value">{{ row.v }}</text>
        </view>
      </view>

      <!--
        未知 type 不渲染（服务端将来新增块类型时，旧客户端退化为"少一段"而不是白屏或报错）。
        这里刻意不留 v-else 分支：任何兜底文案都会变成误导性的内容。
      -->
    </template>
  </view>
</template>

<script setup lang="ts">
/**
 * ContentBlockRenderer（D 组业务块 · 公告正文渲染器）
 *
 * 为什么要单独成组件而不是写在 news-detail.vue 里：
 *  1. `ContentBlock` 是 4 个分支的 discriminatedUnion，逐个分支渲染会产生 30+ 行模板，
 *     放在页面里会把"取数/状态机/导航"这类页面职责挤掉；
 *  2. 将来合规页（帮助与客服）也要展示同一套块结构，渲染规则只该有一份。
 *
 * 数据只吃调用方传入的 `blocks`，组件自身不取数、不引 store。
 *
 * ★ 排版依据 05-visual-design-spec §1.3：正文/列表行高 1.8（`--lh-loose`），
 *   标题与段落之间留出比段间距更大的一档，正文才有"文章"节律；
 *   颜色只用 `--text-1/2/3` 与 `--accent`，深浅主题下都保持对比度。
 */
import type { ContentBlock } from '@aichar/shared/schema'

defineProps<{ blocks: ContentBlock[] }>()
</script>

<style scoped lang="scss">
.blocks {
  display: flex;
  flex-direction: column;
  gap: var(--space-4);
}

.blocks__h {
  display: block;
  margin-top: var(--space-3);
  padding-left: var(--space-2);
  border-left: 3px solid var(--accent);
  font-size: var(--fx-lg);
  font-weight: var(--fw-bold);
  line-height: var(--lh-tight);
  color: var(--text-1);
}

/* 第一个块不额外上间距：否则标题下方会多出一段空白 */
.blocks__h:first-child {
  margin-top: 0;
}

.blocks__p {
  display: block;
  font-size: var(--fx-base);
  line-height: var(--lh-loose);
  color: var(--text-2);
}

.blocks__ul {
  display: flex;
  flex-direction: column;
  gap: var(--space-2);
}

.blocks__li {
  display: flex;
  flex-direction: row;
  align-items: flex-start;
  gap: var(--space-2);
}

.blocks__li-dot {
  font-size: var(--fx-base);
  line-height: var(--lh-loose);
  color: var(--accent);
}

.blocks__li-text {
  flex: 1;
  min-width: 0;
  font-size: var(--fx-base);
  line-height: var(--lh-loose);
  color: var(--text-2);
}

.blocks__kv {
  display: flex;
  flex-direction: column;
  padding: var(--space-1) var(--space-4);
  border: var(--border-hairline) solid var(--line);
  border-radius: var(--radius-md);
  background: var(--bg-2);
}

.blocks__kv-row {
  display: flex;
  flex-direction: row;
  align-items: flex-start;
  justify-content: space-between;
  gap: var(--space-4);
  padding: var(--space-2) 0;
}

/* 键值行之间用发丝线分隔：比纯靠行距更像一张"参数表" */
.blocks__kv-row + .blocks__kv-row {
  border-top: var(--border-hairline) solid var(--line);
}

.blocks__kv-key {
  flex: none;
  font-size: var(--fx-sm);
  line-height: var(--lh-loose);
  color: var(--text-3);
}

.blocks__kv-value {
  flex: 1;
  min-width: 0;
  font-size: var(--fx-sm);
  line-height: var(--lh-loose);
  color: var(--text-1);
  text-align: right;
}
</style>
