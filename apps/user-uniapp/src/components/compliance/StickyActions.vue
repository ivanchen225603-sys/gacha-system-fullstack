<template>
  <view class="sact">
    <view class="sact__inner">
      <slot />
    </view>
  </view>
</template>

<script setup lang="ts">
/**
 * StickyActions（合规域阅读型页面的底部操作区）
 *
 * 为什么固定吸底：
 *  - 合规 / 帮助 / 实名三页都是**长阅读页**，主操作在内容最底部时用户要滚完整页才能点到；
 *  - 移动端必须让主操作始终可点，同时**不能压住系统手势条** → 底部留
 *    `env(safe-area-inset-bottom)`（iOS 刘海/手势条）+ 项目自己的 `--layout-safe-bottom`。
 *
 * 为什么桌面端改回静态：
 *  - ≥1024 的阅读页内容锁在 760px（`.page-content.is-narrow`），全屏宽的固定按钮条
 *    在宽屏上会变成一条与内容无关的长条；桌面滚动本来就不费劲，静态更合适。
 *
 * 注意：本组件必须放在 `.page-body` **之外**。`.page-body` 有进场动画（transform），
 * 会成为 `position: fixed` 的包含块，把吸底栏顶到页面中部去。
 */
</script>

<style scoped lang="scss">
@use '../../styles/breakpoints.scss' as bp;

.sact {
  position: fixed;
  left: 0;
  right: 0;
  bottom: 0;
  z-index: var(--z-tabbar);
  padding: var(--space-2) var(--space-4);
  padding-bottom: calc(var(--space-2) + var(--layout-safe-bottom) + env(safe-area-inset-bottom, 0px));
  background: var(--bg-nav);
  border-top: var(--border-hairline) solid var(--line);
  backdrop-filter: blur(12px);
  -webkit-backdrop-filter: blur(12px);
}

.sact__inner {
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto;
  align-items: center;
  gap: var(--space-2-5);
}

@include bp.up(sm) {
  .sact {
    padding-left: var(--space-6);
    padding-right: var(--space-6);
  }
}

@include bp.up(md) {
  .sact {
    position: static;
    /* 必须显式 width:100%：作为 flex 子项，左右 auto margin 会让 stretch 失效，
       宽度会缩成按钮的 max-content（实测 262px），和 760px 内容栏对不齐 */
    width: 100%;
    max-width: 760px;
    margin: var(--space-5) auto 0;
    padding: 0;
    background: transparent;
    border-top: none;
    backdrop-filter: none;
    -webkit-backdrop-filter: none;
  }
}
</style>
