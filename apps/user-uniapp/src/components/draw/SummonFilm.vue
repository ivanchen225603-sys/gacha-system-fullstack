<template>
  <!-- #ifdef APP-PLUS -->
  <view class="summon-film" :shot="shot" :change:shot="film.start" />
  <!-- #endif -->
  <!-- #ifdef H5 -->
  <view ref="surface" class="summon-film" />
  <!-- #endif -->
  <!-- #ifdef MP-WEIXIN -->
  <canvas id="summon-film" type="2d" class="summon-film" />
  <!-- #endif -->
</template>

<script>
import { mediaUrl } from '@aichar/platform'
import { playFilm, webviewFilm } from './summonPlayer.js'

export default {
  props: { scene: { type: String, required: true }, lion: Boolean },
  emits: ['cue', 'complete'],
  computed: {
    shot() {
      return { scene: this.scene, lion: this.lion }
    },
  },
  mounted() {
    this.alive = true
    // #ifdef H5
    this.stopFilm = webviewFilm(
      this.$refs.surface.$el || this.$refs.surface,
      this.scene,
      this.lion,
      this.onCue,
      this.onComplete,
    )
    // #endif
    // #ifdef MP-WEIXIN
    const query = uni.createSelectorQuery().in(this)
    query
      .select('#summon-film')
      .fields({ node: true, size: true }, (res) => {
        if (!this.alive) return
        if (!res?.node) {
          this.onComplete()
          return
        }
        const canvas = res.node
        const size = () => ({ width: res.width, height: res.height })
        this.stopFilm = playFilm(
          {
            canvas,
            size,
            dpr: uni.getWindowInfo().pixelRatio,
            request: (fn) => canvas.requestAnimationFrame(fn),
            cancel: (id) => canvas.cancelAnimationFrame(id),
            image: () => canvas.createImage(),
            asset: (file) => mediaUrl('/static/' + file),
          },
          this.scene,
          this.lion,
          this.onCue,
          this.onComplete,
        )
      })
      .exec()
    // #endif
  },
  beforeUnmount() {
    this.alive = false
    this.stopFilm?.()
  },
  methods: {
    onCue(cue) {
      this.$emit('cue', cue)
    },
    onComplete() {
      this.$emit('complete')
    },
  },
}
</script>

<!-- #ifdef APP-PLUS -->
<script module="film" lang="renderjs">
import { webviewFilm } from './summonPlayer.js'
export default {
  methods:{
    start(shot,old,owner){
      if(!shot?.scene)return
      this.stopFilm?.()
      this.stopFilm=webviewFilm(this.$el,shot.scene,shot.lion,
        cue=>owner.callMethod('onCue',cue),()=>owner.callMethod('onComplete'))
    }
  },
  beforeUnmount(){this.stopFilm?.()}
}
</script>
<!-- #endif -->
<style scoped>
.summon-film {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  pointer-events: none;
}
</style>
