import { useEffect, useRef, useState, type CSSProperties } from 'react'
import { api } from '../lib/api'
import { useSnapshot } from '../lib/hooks'
import { ballFilter } from '../lib/ball-colors'

// 立方体三面轮廓（按参考图的角度：顶面朝上、左侧面最深、右侧面居中）
const SILHOUETTE =
  'M69.3 5.9 L83.7 10.1 Q100 15 100 32 L100 69 Q100 86 83.6 90.3 L63.4 95.7 Q47 100 31.7 92.5 ' +
  'L17.3 85.5 Q2 78 1.7 61 L1.3 28 Q1 11 17.7 7.8 L36.3 4.2 Q53 1 69.3 5.9 Z'
const FACE_TOP =
  'M3 10.6 L51 1.4 Q53 1 54.9 1.6 L98.1 14.4 Q100 15 98 15.4 L48 26.6 Q46 27 44.1 26.3 ' +
  'L2.9 11.7 Q1 11 3 10.6 Z'
const FACE_LEFT =
  'M2.9 11.7 L44.1 26.3 Q46 27 46 29 L47 98 Q47 100 45.2 99.1 L3.8 78.9 Q2 78 2 76 ' +
  'L1 13 Q1 11 2.9 11.7 Z'
const FACE_RIGHT =
  'M48 26.6 L98 15.4 Q100 15 100 17 L100 84 Q100 86 98.1 86.5 L48.9 99.5 Q47 100 47 98 ' +
  'L46 29 Q46 27 48 26.6 Z'

// 尾部正三棱锥（短而高的鱼尾）：顶点钉在立方体“左侧面的对面”——即那块看不见的背面中心，
// 所以锥体要先画、被立方体遮住，看起来是从身体后面长出去的
type Pt = [number, number]
const TIP: Pt = [67.3, 103.8]
const TIP_P1: Pt = [83.2, 36.0]
const TIP_P2: Pt = [125.6, 82.0]
const TIP_P3: Pt = [112.2, 132.0]

const round2 = (v: number) => Math.round(v * 100) / 100

function shift(from: Pt, to: Pt, r: number): Pt {
  const dx = to[0] - from[0]
  const dy = to[1] - from[1]
  const len = Math.hypot(dx, dy) || 1
  const k = Math.min(r, len / 2) / len
  return [round2(from[0] + dx * k), round2(from[1] + dy * k)]
}

// 圆角多边形：每个顶点按给定半径切角后用二次曲线过渡
function roundedPoly(points: Pt[], radii: number | number[]): string {
  const rs = typeof radii === 'number' ? points.map(() => radii) : radii
  const n = points.length
  let d = ''
  for (let i = 0; i < n; i++) {
    const cur = points[i]
    const a = shift(cur, points[(i - 1 + n) % n], rs[i])
    const b = shift(cur, points[(i + 1) % n], rs[i])
    d += `${i === 0 ? 'M' : 'L'}${a[0]} ${a[1]} Q${cur[0]} ${cur[1]} ${b[0]} ${b[1]} `
  }
  return d + 'Z'
}

const TIP_OUTLINE = roundedPoly([TIP, TIP_P1, TIP_P2, TIP_P3], [1.4, 20, 13, 19])
const TIP_FACE_UP = `M${TIP[0]} ${TIP[1]} L${TIP_P1[0]} ${TIP_P1[1]} L${TIP_P2[0]} ${TIP_P2[1]} Z`
const TIP_FACE_DOWN = `M${TIP[0]} ${TIP[1]} L${TIP_P2[0]} ${TIP_P2[1]} L${TIP_P3[0]} ${TIP_P3[1]} Z`

export default function Ball() {
  const snap = useSnapshot()
  const [dragging, setDragging] = useState(false)
  const gesture = useRef({ active: false, moved: false, x: 0, y: 0 })

  // 尾部摆动：柔软飘逸——拖动速度先平滑成 desired，再由弹簧慢慢跟过去，回摆平缓不发抖
  const tailRef = useRef<SVGGElement | null>(null)
  const swing = useRef({
    angle: 0,
    vel: 0,
    target: 0,
    desired: 0,
    vx: 0,
    vy: 0,
    lastX: 0,
    lastY: 0,
    lastT: 0,
    lastMove: 0,
    raf: 0,
  })

  const applyTail = () => {
    const s = swing.current
    tailRef.current?.setAttribute('transform', `rotate(${s.angle.toFixed(2)} ${TIP[0]} ${TIP[1]})`)
  }

  const step = () => {
    const s = swing.current
    if (performance.now() - s.lastMove > 120) s.desired = 0
    s.target += (s.desired - s.target) * 0.09
    s.vel += (s.target - s.angle) * 0.065
    s.vel *= 0.915
    s.angle += s.vel
    applyTail()
    if (
      Math.abs(s.angle) < 0.03 &&
      Math.abs(s.vel) < 0.03 &&
      Math.abs(s.target) < 0.03 &&
      Math.abs(s.desired) < 0.03
    ) {
      s.angle = 0
      s.vel = 0
      s.target = 0
      s.desired = 0
      s.raf = 0
      applyTail()
      return
    }
    s.raf = requestAnimationFrame(step)
  }

  const pulse = () => {
    if (!swing.current.raf) swing.current.raf = requestAnimationFrame(step)
  }

  const sleepMode = !!snap?.settings.sleepMode
  const [hover, setHover] = useState(false)

  // 接收悬停状态；右键菜单也可以主动进入闲置变淡状态
  useEffect(() => {
    const offHover = api.onBallHover((over) => setHover(over))
    const offIdle = api.onBallIdleNow(() => setFaded(true))
    return () => {
      offHover()
      offIdle()
    }
  }, [])

  // 闲置变淡：一段时间没有点击悬浮球后变为半透明，点击或鼠标移到球上恢复
  const idleMinutes = Math.max(5, Math.min(60, Number(snap?.settings.ballIdleMinutes) || 10))
  const idleOpacity = Math.max(10, Math.min(50, Number(snap?.settings.ballIdleOpacity) || 30)) / 100
  const [faded, setFaded] = useState(false)
  const lastActive = useRef(Date.now())

  useEffect(() => {
    lastActive.current = Date.now()
    setFaded(false)
    const ms = idleMinutes * 60000
    const timer = setInterval(() => {
      if (Date.now() - lastActive.current >= ms) setFaded(true)
    }, 5000)
    return () => clearInterval(timer)
  }, [idleMinutes])

  const onPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0 || !e.isPrimary) return
    // 即使上一次松开事件异常丢失，也允许新的按下直接重置并重新开始手势
    lastActive.current = Date.now()
    setFaded(false)
    gesture.current = { active: true, moved: false, x: e.screenX, y: e.screenY }
    const s = swing.current
    s.lastX = e.screenX
    s.lastY = e.screenY
    s.lastT = performance.now()
    s.vx = 0
    s.vy = 0
    api.setBallIgnore(false)
    e.currentTarget.setPointerCapture(e.pointerId)
    api.ballDragStart()
    setDragging(true)
  }

  const onPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!gesture.current.active) return
    const dx = Math.abs(e.screenX - gesture.current.x)
    const dy = Math.abs(e.screenY - gesture.current.y)
    if (dx + dy > 4) gesture.current.moved = true
    // 由真实鼠标移动驱动窗口跟随；鼠标停住时不再调用主进程移动窗口
    if (gesture.current.moved) api.ballDragMove()

    // 拖拽速度 -> 尾部滞后角度：
    // 水平拖动时尾巴往反方向甩；上下拖动时尾巴向上/向下拖尾（向上拖尾巴下垂，向下拖尾巴上扬）
    const s = swing.current
    const now = performance.now()
    const dt = Math.max(6, now - s.lastT)
    const vx = (e.screenX - s.lastX) / dt
    const vy = (e.screenY - s.lastY) / dt
    s.lastX = e.screenX
    s.lastY = e.screenY
    s.lastT = now
    s.lastMove = now
    // 平滑一下速度，避免指针抖动让尾巴发抖
    s.vx = s.vx * 0.65 + vx * 0.35
    s.vy = s.vy * 0.65 + vy * 0.35
    const raw = -(s.vx * 24 + s.vy * 38)
    s.desired = Math.max(-30, Math.min(30, raw))
    pulse()
  }

  const finishGesture = (toggleIfClick: boolean) => {
    if (!gesture.current.active) return
    const moved = gesture.current.moved
    gesture.current.active = false
    swing.current.desired = 0
    pulse()
    api.ballDragEnd()
    setDragging(false)
    if (toggleIfClick && !moved) api.togglePanel()
  }

  // 用全局事件兜底：切窗、失焦、取消时也必须结束拖动，否则拖动状态会一直保留
  useEffect(() => {
    const onWindowPointerUp = (e: PointerEvent) => {
      if (e.button === 0) finishGesture(true)
    }
    const cancelGesture = () => finishGesture(false)
    window.addEventListener('pointerup', onWindowPointerUp, true)
    window.addEventListener('pointercancel', cancelGesture, true)
    window.addEventListener('blur', cancelGesture)
    return () => {
      window.removeEventListener('pointerup', onWindowPointerUp, true)
      window.removeEventListener('pointercancel', cancelGesture, true)
      window.removeEventListener('blur', cancelGesture)
    }
  }, [])

  return (
    <div
      className="ball-root"
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={() => finishGesture(true)}
      onPointerCancel={() => finishGesture(false)}
      onContextMenu={(e) => {
        e.preventDefault()
        api.ballMenu()
      }}
      title={sleepMode ? '已进入睡眠模式 · 点击查看' : '点击打开面板 · 拖动移动位置'}
    >
      <div
        className={['cube', dragging ? 'cube--drag' : '', hover ? 'cube--hover' : '', sleepMode ? 'cube--sleep' : '']
          .filter(Boolean)
          .join(' ')}
        style={{
          opacity: faded && !hover && !dragging ? idleOpacity : 1,
          '--ball-filter': ballFilter(snap?.settings.ballColor || 'blue'),
        } as CSSProperties}
      >
        <svg viewBox="0 0 180 180" className="cube__svg" aria-hidden>
          <defs>
            <linearGradient id="fbTop" x1="0.1" y1="0" x2="0.8" y2="1">
              <stop offset="0" stopColor="#63a3ec" />
              <stop offset="0.45" stopColor="#3b81da" />
              <stop offset="1" stopColor="#2a6cc5" />
            </linearGradient>
            <linearGradient id="fbRight" x1="0" y1="0" x2="0.3" y2="1">
              <stop offset="0" stopColor="#2f79d0" />
              <stop offset="1" stopColor="#1658af" />
            </linearGradient>
            <linearGradient id="fbLeft" x1="0.1" y1="0" x2="0.6" y2="1">
              <stop offset="0" stopColor="#17518f" />
              <stop offset="1" stopColor="#0a325e" />
            </linearGradient>
            <linearGradient id="fbTipUp" x1="0" y1="1" x2="0.85" y2="0">
              <stop offset="0" stopColor="#0061bd" />
              <stop offset="1" stopColor="#2a80d4" />
            </linearGradient>
            <linearGradient id="fbTipDown" x1="0" y1="0" x2="1" y2="0.9">
              <stop offset="0" stopColor="#004a92" />
              <stop offset="0.55" stopColor="#00559f" />
              <stop offset="1" stopColor="#0a67c4" />
            </linearGradient>
            <clipPath id="fbCube">
              <path d={SILHOUETTE} />
            </clipPath>
            <clipPath id="fbTip">
              <path d={TIP_OUTLINE} />
            </clipPath>
          </defs>
          <g ref={tailRef} transform={`rotate(0 ${TIP[0]} ${TIP[1]})`}>
            <g clipPath="url(#fbTip)">
              <path d={TIP_OUTLINE} fill="#0061bd" />
              <path d={TIP_FACE_UP} fill="url(#fbTipUp)" />
              <path d={TIP_FACE_DOWN} fill="url(#fbTipDown)" />
            </g>
          </g>
          <g transform="translate(3 68) scale(0.84)" clipPath="url(#fbCube)">
            <rect x="0" y="0" width="100" height="100" fill="#11447e" />
            <path d={FACE_LEFT} fill="url(#fbLeft)" />
            <path d={FACE_RIGHT} fill="url(#fbRight)" />
            <path d={FACE_TOP} fill="url(#fbTop)" />
          </g>
        </svg>
      </div>
      {sleepMode && (
        <div className="zzz" aria-hidden>
          <i className="zzz__letter zzz__letter--1">Z</i>
          <i className="zzz__letter zzz__letter--2">z</i>
          <i className="zzz__letter zzz__letter--3">z</i>
          <span className="zzz__bubble zzz__bubble--1" />
          <span className="zzz__bubble zzz__bubble--2" />
          <span className="zzz__bubble zzz__bubble--3" />
          <span className="zzz__bubble zzz__bubble--4" />
          <span className="zzz__bubble zzz__bubble--5" />
        </div>
      )}
    </div>
  )
}
