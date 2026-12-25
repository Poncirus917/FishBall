// 生成几段无版权、轻柔简洁的提示音（正弦合成 + 包络），输出 16bit 单声道 WAV
const fs = require('fs')
const path = require('path')

const RATE = 22050
const OUT = path.join(__dirname, '..', 'public', 'sounds')

function env(t, attack, decay) {
  if (t < 0) return 0
  const a = attack > 0 ? Math.min(1, t / attack) : 1
  return a * Math.exp(-t / decay)
}

function tone(t, freq, decay, amp, attack = 0.012) {
  return Math.sin(2 * Math.PI * freq * t) * env(t, attack, decay) * amp
}

function makeBuffer(seconds) {
  return new Float64Array(Math.ceil(seconds * RATE))
}

function add(buf, start, seconds, fn) {
  const from = Math.round(start * RATE)
  const n = Math.round(seconds * RATE)
  for (let i = 0; i < n; i++) {
    const t = i / RATE
    const idx = from + i
    if (idx >= 0 && idx < buf.length) buf[idx] += fn(t)
  }
}

function normalize(buf, peak = 0.5) {
  let max = 0
  for (const v of buf) max = Math.max(max, Math.abs(v))
  if (max < 1e-6) return buf
  const k = peak / max
  const fade = Math.round(0.08 * RATE)
  for (let i = 0; i < buf.length; i++) {
    let v = buf[i] * k
    // 尾部淡出，避免咔哒声
    if (i > buf.length - fade) v *= (buf.length - i) / fade
    buf[i] = v
  }
  return buf
}

function writeWav(file, buf) {
  const bytes = Buffer.alloc(44 + buf.length * 2)
  bytes.write('RIFF', 0, 'ascii')
  bytes.writeUInt32LE(36 + buf.length * 2, 4)
  bytes.write('WAVE', 8, 'ascii')
  bytes.write('fmt ', 12, 'ascii')
  bytes.writeUInt32LE(16, 16)
  bytes.writeUInt16LE(1, 20)
  bytes.writeUInt16LE(1, 22)
  bytes.writeUInt32LE(RATE, 24)
  bytes.writeUInt32LE(RATE * 2, 28)
  bytes.writeUInt16LE(2, 32)
  bytes.writeUInt16LE(16, 34)
  bytes.write('data', 36, 'ascii')
  bytes.writeUInt32LE(buf.length * 2, 40)
  for (let i = 0; i < buf.length; i++) {
    const v = Math.max(-1, Math.min(1, buf[i]))
    bytes.writeInt16LE(Math.round(v * 32767), 44 + i * 2)
  }
  fs.writeFileSync(path.join(OUT, file), bytes)
  return bytes.length
}

// 1. 轻柔铃：一声温暖的钟琴音。每个泛音单独包络（低泛音散得慢、高泛音很快消失），
// 再叠一个轻微失谐的振荡器产生缓慢拍音，听感更柔和，不像纯正弦那样单调
function softBell() {
  const b = makeBuffer(2.8)
  const f = 523.25 // C5
  const partials = [
    [1, 1, 2.1, 0.014],
    [2, 0.28, 1.1, 0.01],
    [3.01, 0.14, 0.68, 0.008],
    [4.18, 0.06, 0.38, 0.006],
    [5.43, 0.03, 0.24, 0.005],
  ]
  add(b, 0, 2.8, (t) => {
    let v = 0
    for (const [ratio, amp, decay, attack] of partials) {
      const e = env(t, attack, decay)
      v += Math.sin(2 * Math.PI * f * ratio * t) * amp * e
      v += Math.sin(2 * Math.PI * f * ratio * 1.0012 * t + 0.9) * amp * 0.45 * e
    }
    return v
  })
  return normalize(b, 0.34)
}

// 2. 风铃：三声错落的清脆铃音
function windChime() {
  const b = makeBuffer(3.0)
  const notes = [
    [0.0, 1318.5, 0.9],
    [0.34, 1568.0, 0.9],
    [0.66, 1760.0, 0.85],
  ]
  for (const [at, f, amp] of notes) {
    add(b, at, 2.3 - at, (t) =>
      tone(t, f, 0.95, amp) + tone(t, f * 2.01, 0.5, amp * 0.22) + tone(t, f * 2.76, 0.3, amp * 0.1)
    )
  }
  return normalize(b, 0.4)
}

// 3. 水滴：两声轻盈的上行滑音（气泡共振的听感），加一点回声当作水面空间感
function waterDrop() {
  const b = makeBuffer(1.6)
  const drop = (start, base, amp) =>
    add(b, start, 0.9, (t) => {
      // 频率在几十毫秒内快速上行，尾巴迅速收敛，像一滴水落下
      const f = base * (1 + 0.75 * (1 - Math.exp(-t / 0.032)))
      const body = Math.sin(2 * Math.PI * f * t) * env(t, 0.004, 0.075) * amp
      const ring = Math.sin(2 * Math.PI * f * 1.98 * t) * env(t, 0.004, 0.038) * amp * 0.28
      return body + ring
    })
  drop(0, 640, 0.85)
  drop(0.26, 860, 0.5)
  const dry = Float64Array.from(b)
  for (const [at, gain] of [
    [0.055, 0.22],
    [0.13, 0.11],
    [0.235, 0.06],
  ]) {
    const shift = Math.round(at * RATE)
    for (let i = 0; i + shift < b.length; i++) b[i + shift] += dry[i] * gain
  }
  return normalize(b, 0.38)
}

// 4. 木琴：三音上行，圆润短促
function marimba() {
  const b = makeBuffer(2.2)
  const notes = [
    [0.0, 523.25],
    [0.19, 659.26],
    [0.38, 783.99],
  ]
  for (const [at, f] of notes) {
    add(b, at, 1.7 - at, (t) =>
      tone(t, f, 0.55, 0.8, 0.008) + tone(t, f * 2, 0.25, 0.16, 0.008) + tone(t, f * 4, 0.12, 0.06, 0.008)
    )
  }
  return normalize(b, 0.42)
}

fs.mkdirSync(OUT, { recursive: true })
const files = {
  'soft-bell.wav': softBell(),
  'wind-chime.wav': windChime(),
  'water-drop.wav': waterDrop(),
  'marimba.wav': marimba(),
}
for (const [name, buf] of Object.entries(files)) {
  const size = writeWav(name, buf)
  console.log(`${name}  ${(size / 1024).toFixed(0)} KB  ${(buf.length / RATE).toFixed(1)}s`)
}
