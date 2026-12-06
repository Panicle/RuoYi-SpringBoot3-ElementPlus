<template>
  <span
    ref="hostRef"
    class="orb-sprite"
    :style="{ '--orb-host-size': size + 'px' }"
    role="img"
    aria-label="对话精灵"
  >
    <span class="orb-motion" ref="motionRef">
      <span class="orb-actor" ref="actorRef">
        <span class="orb-glow"></span>
        <span class="orb-layer orb-layer--1"></span>
        <span class="orb-layer orb-layer--2"></span>
        <span class="orb-layer orb-layer--3"></span>
        <span class="orb-core"></span>
        <span class="orb-eyes" aria-hidden="true" ref="eyesRef">
          <span class="orb-eye orb-eye--left"></span>
          <span class="orb-eye orb-eye--right"></span>
        </span>
      </span>
    </span>
  </span>
</template>

<script setup name="OrbSprite">
/**
 * 对话精灵悬浮球：参考用户提供的 orb.html。
 * 多层模糊径向渐变 + 缓慢色相流转 + 呼吸漂移 + 眨眼 + 眼睛跟随鼠标。
 * 尺寸按 --orb-host-size 等比缩放（参考设计基准 140px）。
 */
const props = defineProps({
  size: { type: Number, default: 64 },
  /** 漂浮幅度（相对尺寸的比例），围绕当前落点来回飘动 */
  drift: { type: Number, default: 0.18 }
})

const hostRef = ref(null)
const motionRef = ref(null)
const actorRef = ref(null)
const eyesRef = ref(null)

let raf = 0
let reduced = false
let startTime = 0
let pointer = { x: 0, y: 0 }
let prevX = 0
const eyeCur = { x: 0, y: 0 }

function onPointerMove(e) {
  pointer.x = e.clientX
  pointer.y = e.clientY
}

function tick(now) {
  const t = (now - startTime) / 1000
  const host = hostRef.value
  const motion = motionRef.value
  const actor = actorRef.value
  const eyes = eyesRef.value
  if (!host || !motion || !actor || !eyes) {
    raf = requestAnimationFrame(tick)
    return
  }
  const hostSize = props.size
  const ampX = reduced ? 0 : hostSize * props.drift
  const ampY = reduced ? 0 : hostSize * props.drift * 0.75

  // 双正弦叠加，自然无规则的缓慢漂移
  const nx = Math.sin(t * 0.26) * 0.62 + Math.sin(t * 0.115 + 1.7) * 0.38
  const ny = Math.cos(t * 0.2) * 0.6 + Math.sin(t * 0.09 + 0.6) * 0.4
  const x = nx * ampX
  const y = ny * ampY
  motion.style.transform = 'translate(' + x.toFixed(2) + 'px, ' + y.toFixed(2) + 'px)'

  // 按水平速度轻微侧倾，叠加呼吸缩放
  const tilt = Math.max(-7, Math.min(7, (x - prevX) * 0.5))
  prevX = x
  const breathe = 1 + Math.sin(t * 1.25) * 0.016
  actor.style.transform = 'rotate(' + tilt.toFixed(2) + 'deg) scale(' + breathe.toFixed(3) + ')'

  // 眼睛朝鼠标方向轻移
  const rect = host.getBoundingClientRect()
  const cx = rect.left + rect.width / 2
  const cy = rect.top + rect.height / 2
  const dx = pointer.x - cx
  const dy = pointer.y - cy
  const dist = Math.hypot(dx, dy) || 1
  const strength = Math.min(1, dist / 260)
  const eyeMax = Math.min(hostSize * 0.032, 4.6)
  const tx = (dx / dist) * eyeMax * strength
  const ty = (dy / dist) * eyeMax * strength
  eyeCur.x += (tx - eyeCur.x) * 0.12
  eyeCur.y += (ty - eyeCur.y) * 0.12
  eyes.style.transform = 'translate(' + eyeCur.x.toFixed(2) + 'px, ' + eyeCur.y.toFixed(2) + 'px)'

  raf = requestAnimationFrame(tick)
}

onMounted(() => {
  reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches
  pointer = { x: window.innerWidth / 2, y: window.innerHeight / 2 }
  window.addEventListener('pointermove', onPointerMove, { passive: true })
  startTime = performance.now()
  raf = requestAnimationFrame(tick)
})

onUnmounted(() => {
  cancelAnimationFrame(raf)
  window.removeEventListener('pointermove', onPointerMove)
})
</script>

<style scoped>
.orb-sprite {
  position: relative;
  display: block;
  width: var(--orb-host-size);
  height: var(--orb-host-size);
  pointer-events: none;
  /* 整体色相缓慢流转；黑色眼睛不受影响 */
  animation: orb-hue 44s linear infinite;
}
.orb-motion,
.orb-actor {
  position: absolute;
  inset: 0;
  display: block;
  transform-origin: 50% 50%;
  will-change: transform;
}
/* 柔边圆形蒙版裁出球体轮廓，底层铺淡薄荷色 */
.orb-actor {
  background: radial-gradient(circle at 50% 46%, #f7ffef 0%, #eafcdb 55%, #d9f5c8 100%);
  -webkit-mask-image: radial-gradient(circle closest-side at 50% 50%, #000 0%, #000 84%,
    rgba(0, 0, 0, 0.8) 92%, rgba(0, 0, 0, 0) 100%);
  mask-image: radial-gradient(circle closest-side at 50% 50%, #000 0%, #000 84%,
    rgba(0, 0, 0, 0.8) 92%, rgba(0, 0, 0, 0) 100%);
}
.orb-glow,
.orb-layer,
.orb-core {
  position: absolute;
  left: 50%;
  top: 50%;
  border-radius: 50%;
  translate: -50% -50%;
  will-change: transform;
}
/* 外层柔光 */
.orb-glow {
  width: calc(var(--orb-host-size) * 1.1286);
  height: calc(var(--orb-host-size) * 1.1286);
  background: radial-gradient(circle,
    rgba(214, 255, 80, 0.5) 0%, rgba(204, 255, 0, 0.22) 45%, rgba(204, 255, 0, 0) 78%);
  filter: blur(calc(var(--orb-host-size) * 0.1));
  opacity: 0.75;
}
/* 左下：淡紫蓝 */
.orb-layer--1 {
  width: calc(var(--orb-host-size) * 1.2143);
  height: calc(var(--orb-host-size) * 1.2143);
  background: radial-gradient(circle,
    rgba(172, 152, 255, 0.82) 0%, rgba(172, 152, 255, 0.66) 32%,
    rgba(172, 152, 255, 0.3) 60%, rgba(172, 152, 255, 0) 86%);
  filter: blur(calc(var(--orb-host-size) * 0.05));
  animation: orb-drift-1 11s ease-in-out infinite alternate;
}
/* 右侧：青蓝 */
.orb-layer--2 {
  width: calc(var(--orb-host-size) * 1.2571);
  height: calc(var(--orb-host-size) * 1.2571);
  background: radial-gradient(circle,
    rgba(96, 210, 250, 0.78) 0%, rgba(96, 210, 250, 0.62) 32%,
    rgba(96, 210, 250, 0.26) 60%, rgba(96, 210, 250, 0) 86%);
  filter: blur(calc(var(--orb-host-size) * 0.05));
  animation: orb-drift-2 13s ease-in-out infinite alternate;
}
/* 左上：柠檬绿主色 */
.orb-layer--3 {
  width: calc(var(--orb-host-size) * 1.1714);
  height: calc(var(--orb-host-size) * 1.1714);
  background: radial-gradient(circle at 50% 50%,
    rgba(210, 255, 56, 0.92) 0%, rgba(204, 255, 0, 0.78) 34%,
    rgba(204, 255, 0, 0.36) 62%, rgba(204, 255, 0, 0) 88%);
  filter: blur(calc(var(--orb-host-size) * 0.05));
  animation: orb-drift-3 9s ease-in-out infinite alternate;
}
/* 中心高光核 */
.orb-core {
  width: calc(var(--orb-host-size) * 0.5);
  height: calc(var(--orb-host-size) * 0.5);
  background: radial-gradient(circle at 50% 45%,
    rgba(255, 255, 255, 0.6) 0%, rgba(246, 255, 238, 0.45) 45%,
    rgba(240, 255, 230, 0.16) 70%, rgba(240, 255, 230, 0) 90%);
  filter: blur(calc(var(--orb-host-size) * 0.0571));
  animation: orb-breathe 7s ease-in-out infinite alternate;
}
/* 眼睛 */
.orb-eyes {
  position: absolute;
  inset: 0;
  display: flex;
  align-items: center;
  justify-content: center;
  gap: calc(var(--orb-host-size) * 0.1071);
  will-change: transform;
}
.orb-eye {
  width: calc(var(--orb-host-size) * 0.0821);
  height: calc(var(--orb-host-size) * 0.1357);
  border-radius: 50%;
  background: #101010;
  transform-origin: 50% 50%;
  animation: orb-blink 7.4s infinite;
}
.orb-eye--right {
  animation-delay: 0.06s;
}

@keyframes orb-hue {
  from { filter: hue-rotate(0deg) saturate(1.05); }
  to { filter: hue-rotate(360deg) saturate(1.05); }
}
@keyframes orb-drift-1 {
  from { transform: translate(-22%, 26%) scale(0.97); }
  to { transform: translate(-13%, 16%) scale(1.06); }
}
@keyframes orb-drift-2 {
  from { transform: translate(27%, 6%) scale(1.04); }
  to { transform: translate(16%, -3%) scale(0.92); }
}
@keyframes orb-drift-3 {
  from { transform: translate(-24%, -27%) scale(1); }
  to { transform: translate(-15%, -17%) scale(1.07); }
}
@keyframes orb-breathe {
  from { transform: translate(0, -2%) scale(0.93); }
  to { transform: translate(0, -2%) scale(1.07); }
}
@keyframes orb-blink {
  0%, 86%, 92%, 100% { transform: scaleY(1); }
  89% { transform: scaleY(0.08); }
}

@media (prefers-reduced-motion: reduce) {
  .orb-sprite,
  .orb-layer,
  .orb-core,
  .orb-eye {
    animation: none;
  }
}
</style>
