<template>
  <!--
    卡面外壳（D12 强制层）：页面**只准引 CardArt**，不得直接引 CardPlaceholder。
    这样"有图看面、无图看占位"的降级只有一处实现，D12 不会因为某个页面写错而漏。
  -->
  <view class="aichar-art" :class="[`aichar-art--${size}`, `aichar-art--r${rarity}`, { 'is-error': fallback, 'aichar-art--immersive': !!fit }]">
    <view class="aichar-art__stage">
      <image
        v-if="showImage"
        class="aichar-art__image"
        :src="mediaUrl(image)"
        :mode="fit || 'aspectFill'"
        :alt="alt"
        @error="onError"
        @load="onLoad"
      />
      <aichar-card-placeholder v-else :card-style="cardStyle" :color="color" :rarity="rarity" :size="size" :caption="caption" />

      <view v-if="!fit" class="aichar-art__frame" />

      <view v-if="showNew" class="aichar-art__new">
        <text class="aichar-art__new-text">NEW</text>
      </view>
    </view>

    <view v-if="showStars" class="aichar-art__stars">
      <aichar-rarity-badge :rarity="rarity" variant="dots" />
    </view>
  </view>
</template>

<script setup lang="ts">
import { mediaUrl } from '@aichar/platform'
/**
 * CardArt（C 组，02 §2.4 / D12）
 */
import { computed, ref, watch } from 'vue'
import AicharCardPlaceholder from './CardPlaceholder.vue'
import AicharRarityBadge from './RarityBadge.vue'
import type { CardStyle, Rarity } from '@aichar/shared/types'
import type { CardSize } from './types.js'

const props = withDefaults(
  defineProps<{
    /** 卡面图 URL；为空直接走占位 */
    image?: string
    cardStyle?: CardStyle
    color?: string
    rarity?: Rarity
    size?: CardSize
    fit?: 'aspectFill' | 'aspectFit'
    /** 新卡角标 */
    showNew?: boolean
    /** 是否在卡面下方显示星级（列表页可关掉省空间） */
    showStars?: boolean
    /** 无障碍文本 / 占位符角标 */
    alt?: string
  }>(),
  {
    image: '',
    cardStyle: 'silver',
    color: '',
    rarity: 3,
    size: 'md',
    showNew: false,
    showStars: true,
    alt: '',
  },
)

const emit = defineEmits<{ load: []; loadError: [src: string] }>()

const failed = ref<boolean>(false)

watch(
  () => props.image,
  () => {
    failed.value = false
  },
)

const fallback = computed<boolean>(() => !props.image || failed.value)
const showImage = computed<boolean>(() => !fallback.value)

const caption = computed<string>(() => (props.alt ? Array.from(props.alt)[0] ?? '' : ''))

function onError(): void {
  failed.value = true
  emit('loadError', props.image)
}

function onLoad(): void {
  emit('load')
}
</script>

<style scoped lang="scss">
.aichar-art {
  position: relative;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: flex-start;
  flex: none;
  width: var(--art-w);
  max-width: 100%;
  height: auto;
  overflow: visible;
  background: transparent;
}

.aichar-art__stage {
  position: relative;
  display: flex;
  align-items: center;
  justify-content: center;
  width: var(--art-w);
  max-width: 100%;
  height: var(--art-h);
  border-radius: var(--radius-md);
  overflow: hidden;
  background: var(--bg-2);
  box-shadow: var(--shadow-sm);
}

.aichar-art--sm {
  --art-w: 68px;
  --art-h: 92px;
}

.aichar-art--md {
  --art-w: 96px;
  --art-h: 132px;
}

.aichar-art--lg {
  --art-w: 140px;
  --art-h: 192px;
}

.aichar-art__image {
  width: 100%;
  height: 100%;
  object-fit: cover;
  object-position: center 15%;
}

/* 稀有度外框：只有颜色不同，形状一致 */
.aichar-art__frame {
  position: absolute;
  top: 0;
  right: 0;
  bottom: 0;
  left: 0;
  border: var(--border-hairline) solid var(--rarity-2);
  border-radius: var(--radius-md);
  pointer-events: none;
  opacity: 0.6;
}

.aichar-art--r3 .aichar-art__frame {
  border-color: var(--rarity-3);
  opacity: 0.75;
}

.aichar-art--r4 .aichar-art__frame {
  border-width: 1.5px;
  border-color: var(--rarity-4);
  opacity: 0.9;
}

/**
 * 稀有度外发光必须挂在 `.aichar-art__stage` 上，不能挂在 `__frame` 上。
 *
 * `__frame` 是 stage 内部的 `position: absolute; inset: 0` 子元素，
 * 而 stage 是 `overflow: hidden` —— 挂在 frame 上的 40px 光晕会被整块裁掉，
 * 等于写了没生效。挂在 stage 上时阴影画在自身边界之外，不会被自己的 overflow 裁切。
 */
.aichar-art--r4 .aichar-art__stage {
  box-shadow: var(--glow-4);
}

.aichar-art--r5 .aichar-art__frame {
  border-width: 2px;
  border-color: var(--rarity-5);
  opacity: 1;
}

.aichar-art--r5 .aichar-art__stage {
  box-shadow: var(--glow-5);
}

.aichar-art__new {
  position: absolute;
  top: 0;
  left: 0;
  z-index: 4;
  padding: 2px 6px;
  border-bottom-right-radius: var(--radius-sm);
  background: var(--danger);
  box-shadow: var(--shadow-sm);
}

.aichar-art__new-text {
  font-size: var(--fx-2xs);
  font-weight: var(--fw-bold);
  color: var(--text-on-art);
  letter-spacing: 0.06em;
}

.aichar-art__stars {
  display: flex;
  flex-direction: row;
  align-items: center;
  justify-content: center;
  width: 100%;
  margin-top: 6px;
  flex: none;
}
.aichar-art.aichar-art--immersive,
.aichar-art--immersive .aichar-art__stage {
  width: 100%;
  height: 100%;
  max-width: none;
  border-radius: 0;
  background: transparent;
  box-shadow: none;
}
</style>
