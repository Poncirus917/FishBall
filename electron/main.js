'use strict'

const path = require('path')
const fs = require('fs')
const https = require('https')
const { spawn } = require('child_process')
const { app, BrowserWindow, ipcMain, screen, Menu, dialog, Tray } = require('electron')
const { exportPdf } = require('./pdf-export')

const isDev = !!process.env.VITE_DEV_SERVER_URL
const PRELOAD = path.join(__dirname, 'preload.js')
const DIST_DIR = path.join(__dirname, '..', 'dist')
// 打包后脚本被解包到 app.asar.unpacked，PowerShell 无法直接读取 asar 内的文件
const SCRIPTS_DIR = app.isPackaged
  ? path.join(process.resourcesPath, 'app.asar.unpacked', 'electron', 'scripts')
  : path.join(__dirname, 'scripts')

app.commandLine.appendSwitch('autoplay-policy', 'no-user-gesture-required')
app.setAppUserModelId('com.nicol.fishball')

// ---------------------------------------------------------------- 数据层
const DATA_FILE = path.join(app.getPath('userData'), 'data.json')

const pad = (n) => String(n).padStart(2, '0')
const dateKey = (d = new Date()) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`

// 「一天从几点开始」：凌晨该时间之前仍算前一天
const dayStartOffset = () => {
  const [hh, mm] = String(state.settings.dayStart || '00:00')
    .split(':')
    .map((v) => Number(v) || 0)
  return (Math.max(0, Math.min(23, hh)) * 60 + Math.max(0, Math.min(59, mm))) * 60000
}
const dayKey = (d = new Date()) => dateKey(new Date(d.getTime() - dayStartOffset()))

// 进程名 → 友好名称 / 关联进程（同一软件的多个进程合并统计，如微信小程序、公众号文章）
const APP_META = {
  ffxiv_dx11: { name: '最终幻想14' },
  ffxiv: { name: '最终幻想14', processes: ['ffxiv_dx11', 'ffxiv', 'ffxivboot', 'ffxivbootv3'] },
  ffxivboot: { name: '最终幻想14', processes: ['ffxiv_dx11', 'ffxiv', 'ffxivboot', 'ffxivbootv3'] },
  ffxivbootv3: { name: '最终幻想14', processes: ['ffxiv_dx11', 'ffxiv', 'ffxivboot', 'ffxivbootv3'] },
  weixin: { name: '微信', processes: ['weixin', 'wechat', 'wechatappex'] },
  wechat: { name: '微信', processes: ['weixin', 'wechat', 'wechatappex'] },
  wechatappex: { name: '微信', processes: ['weixin', 'wechat', 'wechatappex'] },
  qq: { name: 'QQ' },
  qqnt: { name: 'QQ' },
  chrome: { name: 'Google Chrome' },
  msedge: { name: 'Microsoft Edge' },
  firefox: { name: 'Firefox' },
  code: { name: 'VS Code' },
  explorer: { name: '文件资源管理器' },
  steam: { name: 'Steam', processes: ['steam', 'steamwebhelper'] },
  steamwebhelper: { name: 'Steam', processes: ['steam', 'steamwebhelper'] },
  bilibili: { name: '哔哩哔哩' },
  cloudmusic: { name: '网易云音乐' },
  qqmusic: { name: 'QQ 音乐' },
  potplayer: { name: 'PotPlayer' },
  windowsterminal: { name: '终端' },
  powershell: { name: 'PowerShell' },
  pwsh: { name: 'PowerShell' },
  cmd: { name: '命令提示符' },
  dingtalk: { name: '钉钉' },
  feishu: { name: '飞书' },
  lark: { name: '飞书' },
  wps: { name: 'WPS' },
  winword: { name: 'Word' },
  excel: { name: 'Excel' },
  powerpnt: { name: 'PowerPoint' },
  baidunetdisk: { name: '百度网盘' },
  thunder: { name: '迅雷' },
  spotify: { name: 'Spotify' },
  discord: { name: 'Discord' },
  telegram: { name: 'Telegram' },
  obs64: { name: 'OBS Studio' },
  electron: { name: '鱼球' },
  fishball: { name: '鱼球' },
}

function prettyName(raw) {
  const key = String(raw || '').toLowerCase()
  if (!key) return ''
  if (APP_META[key] && APP_META[key].name) return APP_META[key].name
  return raw.charAt(0).toUpperCase() + raw.slice(1)
}

function cleanProcesses(id, list) {
  const out = []
  const add = (v) => {
    const k = String(v || '').trim().toLowerCase()
    if (k && !out.includes(k)) out.push(k)
  }
  if (Array.isArray(list)) list.forEach(add)
  if (!out.length) {
    const meta = APP_META[String(id).toLowerCase()]
    if (meta && Array.isArray(meta.processes)) meta.processes.forEach(add)
  }
  add(id)
  return out
}

function cleanTrackedApp(app) {
  const id = String((app && app.id) || '').toLowerCase()
  if (!id) return null
  const rawName = String((app && app.name) || '').trim()
  const friendly = prettyName(id)
  const isRaw = !rawName || rawName.toLowerCase() === id || rawName.toLowerCase() === friendly.toLowerCase() || rawName === id.charAt(0).toUpperCase() + id.slice(1)
  const limitMinutes = Math.max(0, Number(app && app.limitMinutes) || 0)
  const limitEnabled = app && app.limitEnabled !== undefined ? !!app.limitEnabled : limitMinutes > 0
  return {
    id,
    name: isRaw ? friendly : rawName,
    limitMinutes,
    limitEnabled: limitEnabled && limitMinutes > 0,
    processes: cleanProcesses(id, app && app.processes),
  }
}

function cleanTodo(t) {
  if (!t || typeof t !== 'object') return null
  const date = /^\d{4}-\d{2}-\d{2}$/.test(String(t.date || '')) ? String(t.date) : dateKey(new Date())
  let time = String(t.time || '')
  if (!/^([01]\d|2[0-3]):(00|30)$/.test(time)) time = ''
  const text = String(t.text || '').trim().slice(0, 200)
  if (!text) return null
  return {
    id: String(t.id || `td_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`),
    date,
    time,
    text,
    done: !!t.done,
    notified: !!t.notified,
    createdAt: Number(t.createdAt) || Date.now(),
  }
}

// 提示音：内置音源全部为程序合成的无版权音色，每类提醒可以各选一个，也可用本地音频
const SOUND_KINDS = ['usage', 'sleep', 'todoTime', 'todoHourly']
const BUILTIN_SOUNDS = {
  'soft-bell': 'soft-bell.wav',
  'wind-chime': 'wind-chime.wav',
  'water-drop': 'water-drop.wav',
  marimba: 'marimba.wav',
}
const FALLBACK_SOUND = './sounds/soft-bell.wav'
const defaultSound = () => ({ id: 'soft-bell', file: '' })

// 提示音配置清洗：非法值回退默认音色；旧版的单个全局铃声迁移到四类提醒上
function cleanSoundChoice(choice, fallback) {
  const id = String((choice && choice.id) || '')
  if (id === 'custom') return { id: 'custom', file: String((choice && choice.file) || '') }
  if (BUILTIN_SOUNDS[id]) return { id, file: '' }
  return { ...fallback }
}

function cleanReminderSounds(raw, legacySettings) {
  const out = {}
  const legacyId = String((legacySettings && legacySettings.reminderSound) || '')
  const legacyFile = String((legacySettings && legacySettings.customSoundPath) || '')
  for (const kind of SOUND_KINDS) {
    const cur = raw && raw[kind]
    if (cur && typeof cur === 'object' && cur.id) {
      out[kind] = cleanSoundChoice(cur, defaultSound())
    } else if (legacyId) {
      out[kind] = cleanSoundChoice({ id: legacyId, file: legacyFile }, defaultSound())
    } else {
      out[kind] = defaultSound()
    }
  }
  return out
}

function defaultState() {
  return {
    settings: {
      city: '上海',
      latitude: 31.2222,
      longitude: 121.4581,
      sleepTime: '23:30',
      sleepMode: false,
      lastSleepDate: '',
      sleepEnabled: true,
      dayStart: '04:00',
      autoStart: true,
      darkMode: false,
      usageSound: true,
      sleepSound: true,
      todoHourlySound: false,
      todoTimeSound: true,
      reminderSounds: {
        usage: defaultSound(),
        sleep: defaultSound(),
        todoTime: defaultSound(),
        todoHourly: defaultSound(),
      },
      ballPos: null,
      ballColor: 'blue',
      ballIdleMinutes: 10,
      ballIdleOpacity: 30,
      trackedApps: [],
    },
    folders: [{ id: 'inbox', name: '未分类', builtin: true }],
    notes: [],
    usage: {},
    observed: {},
    reminders: {},
    todos: [],
    procPaths: {},
  }
}

function normalize(raw) {
  const base = defaultState()
  const rawSettings = raw.settings || {}
  const s = { ...base, ...raw }
  s.settings = { ...base.settings, ...rawSettings }
  s.settings.ballIdleMinutes = Math.max(5, Math.min(60, Number(s.settings.ballIdleMinutes) || 10))
  s.settings.ballIdleOpacity = Math.max(10, Math.min(50, Number(s.settings.ballIdleOpacity) || 30))
  // 悬浮球配色，非法值回退默认蓝
  if (!['blue', 'teal', 'green', 'purple', 'pink', 'orange'].includes(s.settings.ballColor)) {
    s.settings.ballColor = 'blue'
  }
  // 旧版只有一个「限时与睡眠提醒音效」总开关，升级时拆成两个互不影响的开关
  if (rawSettings.usageSound === undefined) {
    s.settings.usageSound = rawSettings.soundEnabled === undefined ? true : !!rawSettings.soundEnabled
  }
  if (rawSettings.sleepSound === undefined) {
    s.settings.sleepSound = rawSettings.soundEnabled === undefined ? true : !!rawSettings.soundEnabled
  }
  // 旧版只有一个全局铃声（reminderSound + customSoundPath），升级时复制到四类提醒
  s.settings.reminderSounds = cleanReminderSounds(rawSettings.reminderSounds, rawSettings)
  delete s.settings.soundEnabled
  delete s.settings.reminderSound
  delete s.settings.customSoundPath
  if (!Array.isArray(s.folders) || !s.folders.length) s.folders = base.folders
  if (!s.folders.some((f) => f.id === 'inbox')) s.folders.unshift(base.folders[0])
  if (!Array.isArray(s.notes)) s.notes = []
  if (!Array.isArray(s.settings.trackedApps)) s.settings.trackedApps = []
  s.settings.trackedApps = s.settings.trackedApps.map(cleanTrackedApp).filter(Boolean)
  if (!s.usage || typeof s.usage !== 'object') s.usage = {}
  if (!s.observed || typeof s.observed !== 'object') s.observed = {}
  if (!s.reminders || typeof s.reminders !== 'object') s.reminders = {}
  if (!Array.isArray(s.todos)) s.todos = []
  s.todos = s.todos.map(cleanTodo).filter(Boolean)
  // 进程名 → exe 路径（应用未运行时也能取到图标）
  if (!s.procPaths || typeof s.procPaths !== 'object') s.procPaths = {}
  return s
}

let state = defaultState()
try {
  const raw = fs.readFileSync(DATA_FILE, 'utf8').replace(/^\uFEFF/, '')
  state = normalize(JSON.parse(raw))
} catch {
  state = defaultState()
}

let saveTimer = null
function saveNow() {
  clearTimeout(saveTimer)
  saveTimer = null
  try {
    fs.mkdirSync(path.dirname(DATA_FILE), { recursive: true })
    fs.writeFileSync(DATA_FILE, JSON.stringify(state), 'utf8')
  } catch (err) {
    console.error('[store] save failed', err)
  }
}
function scheduleSave() {
  if (saveTimer) return
  saveTimer = setTimeout(saveNow, 1500)
}

const stripTags = (html) =>
  String(html || '')
    .replace(/<img[^>]*>/gi, ' [图片] ')
    .replace(/<br\s*\/?>/gi, ' ')
    .replace(/<\/(div|p|li|h1|h2|h3)>/gi, ' ')
    .replace(/<[^>]+>/g, '')
    .replace(/[☐☑]/g, '')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/\s+/g, ' ')
    .trim()


function publicNote(n) {
  return {
    id: n.id,
    folderId: n.folderId,
    title: n.title || '无标题便签',
    preview: stripTags(n.html).slice(0, 90),
    updatedAt: n.updatedAt,
    createdAt: n.createdAt,
    pinned: !!n.pinned,
  }
}

function snapshot() {
  return {
    settings: state.settings,
    folders: state.folders,
    notes: state.notes
      .map(publicNote)
      .sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0)),
    todayUsage: state.usage[dayKey()] || {},
    current: { name: current.name, title: current.title, idle: current.idle, label: prettyName(current.name) },
    observed: Object.fromEntries(
      Object.entries(state.observed).map(([k, v]) => [k, { ...v, label: prettyName(v.name) }])
    ),
    todos: state.todos,
    version: app.getVersion(),
  }
}

let broadcastTimer = null
function broadcast(immediate = false) {
  const run = () => {
    broadcastTimer = null
    const snap = snapshot()
    for (const win of BrowserWindow.getAllWindows()) {
      if (win.isDestroyed()) continue
      if (win === bubbleWin) continue
      win.webContents.send('state:changed', snap)
    }
  }
  if (immediate) {
    clearTimeout(broadcastTimer)
    run()
    return
  }
  if (broadcastTimer) return
  broadcastTimer = setTimeout(run, 220)
}

// ---------------------------------------------------------------- 窗口
let ballWin = null
let panelWin = null
let bubbleWin = null
const noteWins = new Map()
let quitting = false

function loadWin(win, name, extra = '') {
  const search = `win=${name}${extra ? '&' + extra : ''}`
  if (isDev) {
    win.loadURL(`${process.env.VITE_DEV_SERVER_URL}/?${search}`)
  } else {
    win.loadFile(path.join(DIST_DIR, 'index.html'), { search })
  }
}

const webPreferences = {
  preload: PRELOAD,
  contextIsolation: true,
  nodeIntegration: false,
  sandbox: false,
  spellcheck: false,
}

function createBall() {
  const wa = screen.getPrimaryDisplay().workArea
  const W = 144
  const H = 144
  const saved = state.settings.ballPos
  const pos = saved
    ? fitBallToWorkArea(saved.x, saved.y, W, H)
    : { x: wa.x + wa.width - W - 24, y: wa.y + Math.round(wa.height * 0.3) }

  ballWin = new BrowserWindow({
    width: W,
    height: H,
    x: pos.x,
    y: pos.y,
    frame: false,
    transparent: true,
    resizable: false,
    movable: true,
    minimizable: false,
    maximizable: false,
    fullscreenable: false,
    skipTaskbar: true,
    hasShadow: false,
    alwaysOnTop: true,
    show: false,
    webPreferences,
  })
  // 固定窗口尺寸：图案在窗口内居中，尺寸一旦被系统改变，看起来就像球在自己移动，所以立即恢复
  const fixedSize = (() => {
    const b = ballWin.getBounds()
    return { width: b.width, height: b.height }
  })()
  let fixingSize = false
  const keepBallSize = () => {
    if (fixingSize || !ballWin || ballWin.isDestroyed()) return
    const b = ballWin.getBounds()
    if (b.width === fixedSize.width && b.height === fixedSize.height) return
    fixingSize = true
    ballWin.setBounds({ x: b.x, y: b.y, width: fixedSize.width, height: fixedSize.height })
    fixingSize = false
  }
  ballWin.on('resize', keepBallSize)
  ballWin.setAlwaysOnTop(true, 'screen-saver')
  ballWin.setVisibleOnAllWorkspaces(true)
  // 默认鼠标穿透（透明区域不挡桌面），鼠标移到球的轮廓上时才接收点击
  ballIgnore = null
  setBallIgnore(true)
  let lastHover = null
  const hoverPoll = setInterval(() => {
    if (!ballWin || ballWin.isDestroyed()) {
      clearInterval(hoverPoll)
      return
    }
    const p = screen.getCursorScreenPoint()
    const b = ballWin.getBounds()
    const over = isPointOnBall(p.x - b.x, p.y - b.y, b.width, b.height)
    if (over !== lastHover) {
      lastHover = over
      ballWin.webContents.send('ball:hover', over)
    }
    // 拖动期间保持接收鼠标；平时只有球的轮廓区域响应，其余透明区域穿透
    setBallIgnore(ballDragging ? false : !over)
    // 轮询间隔要够短：鼠标从球上移到窗口按钮后，若穿透状态更新不及时，快速点击仍会被球抢走
  }, 20)
  ballWin.on('closed', () => clearInterval(hoverPoll))
  // 拖动中若窗口失焦（例如 Alt+Tab），立即结束拖动，避免状态卡住
  ballWin.on('blur', () => {
    if (ballDragging) endBallDrag()
  })
  loadWin(ballWin, 'ball')
  ballWin.once('ready-to-show', () => {
    ballWin.show()
    // show 之后重新应用一次穿透，避免被窗口显示流程重置
    ballIgnore = null
    setBallIgnore(true)
  })
  ballWin.on('closed', () => {
    endBallDrag()
    ballWin = null
    if (!quitting) createBall()
  })
}

let panelExpectedSize = null
let fixingPanelSize = false

// 面板不可手动缩放；透明无边框窗口移动时若被系统改变尺寸，立即恢复预期尺寸
function keepPanelSize() {
  if (fixingPanelSize || !panelExpectedSize || !panelWin || panelWin.isDestroyed()) return
  const b = panelWin.getBounds()
  if (b.width === panelExpectedSize.width && b.height === panelExpectedSize.height) return
  fixingPanelSize = true
  panelWin.setBounds({ x: b.x, y: b.y, width: panelExpectedSize.width, height: panelExpectedSize.height })
  fixingPanelSize = false
}

function createPanel() {
  if (panelWin && !panelWin.isDestroyed()) return panelWin
  panelWin = new BrowserWindow({
    width: 424,
    height: 660,
    frame: false,
    transparent: true,
    resizable: false,
    skipTaskbar: true,
    hasShadow: false,
    alwaysOnTop: true,
    show: false,
    webPreferences,
  })
  const initialBounds = panelWin.getBounds()
  panelExpectedSize = { width: initialBounds.width, height: initialBounds.height }
  panelWin.on('resize', keepPanelSize)
  panelWin.setAlwaysOnTop(true, 'floating')
  panelWin.setMenu(null)
  loadWin(panelWin, 'panel')
  panelWin.on('closed', () => {
    panelWin = null
    panelExpectedSize = null
  })
  return panelWin
}

function positionPanel() {
  if (!panelWin || !ballWin) return
  const wa = screen.getDisplayMatching(ballWin.getBounds()).workArea
  const [pw, ph] = panelWin.getSize()
  const b = ballWin.getBounds()
  const gap = 10
  let x = b.x + b.width + gap
  if (x + pw > wa.x + wa.width) x = b.x - pw - gap
  if (x < wa.x) x = wa.x + 8
  let y = b.y - 20
  y = Math.min(Math.max(y, wa.y + 8), wa.y + wa.height - ph - 8)
  const nextX = Math.round(x)
  const nextY = Math.round(y)
  const [currentX, currentY] = panelWin.getPosition()
  if (currentX !== nextX || currentY !== nextY) panelWin.setPosition(nextX, nextY)
}

function togglePanel(force) {
  const win = createPanel()
  const shouldShow = force === undefined ? !win.isVisible() : force
  if (shouldShow) {
    positionPanel()
    win.show()
    win.focus()
  } else {
    win.hide()
  }
}

const NOTE_DEFAULT = { w: 344, h: 392 }
let cascade = 0

function openNoteWindow(id) {
  const note = state.notes.find((n) => n.id === id)
  if (!note) return
  note.open = true
  const existing = noteWins.get(id)
  if (existing && !existing.isDestroyed()) {
    existing.show()
    existing.focus()
    return
  }
  const wa = screen.getPrimaryDisplay().workArea
  const offset = (cascade++ % 6) * 26
  const w = note.w || NOTE_DEFAULT.w
  const h = note.h || NOTE_DEFAULT.h
  const x = note.x != null ? note.x : wa.x + Math.round(wa.width * 0.5) - w / 2 + offset
  const y = note.y != null ? note.y : wa.y + Math.round(wa.height * 0.32) + offset

  const win = new BrowserWindow({
    width: w,
    height: h,
    x,
    y,
    minWidth: 260,
    minHeight: 200,
    frame: false,
    transparent: true,
    resizable: true,
    thickFrame: false,
    hasShadow: false,
    skipTaskbar: true,
    alwaysOnTop: !!note.pinned,
    show: false,
    webPreferences,
  })
  win.setMenu(null)
  loadWin(win, 'note', `id=${encodeURIComponent(id)}`)
  win.once('ready-to-show', () => {
    win.show()
    if (note.pinned) win.setAlwaysOnTop(true, 'floating')
  })
  win.on('closed', () => {
    noteWins.delete(id)
    note.open = false
    scheduleSave()
    broadcast()
  })
  win.on('moved', () => {
    if (win.isDestroyed()) return
    const [nx, ny] = win.getPosition()
    note.x = nx
    note.y = ny
    scheduleSave()
  })
  win.on('resized', () => {
    if (win.isDestroyed()) return
    const b = win.getBounds()
    note.w = b.width
    note.h = b.height
    scheduleSave()
  })
  noteWins.set(id, win)
}

function noteIdOf(win) {
  for (const [id, w] of noteWins.entries()) if (w === win) return id
  return null
}

// ---------------------------------------------------------------- 悬浮球拖动
let ballDragging = false
let dragOffset = { x: 0, y: 0 }

// 悬浮球命中区域：用与渲染层一致的 SVG 坐标描述，再按窗口实际尺寸换算成像素，
// 这样只有画出来的立方体和鱼尾接收鼠标，窗口四周的透明区域会穿透到下面的窗口
const BALL_SVG_SIZE = 180
const BALL_ART_PX = 125
// 立方体轮廓（SILHOUETTE）关键顶点，经 translate(3 68) scale(0.84) 变换到 SVG 坐标
const CUBE_OUTLINE = [
  [69.3, 5.9], [83.7, 10.1], [100, 32], [100, 69], [83.6, 90.3], [63.4, 95.7],
  [31.7, 92.5], [17.3, 85.5], [1.7, 61], [1.3, 28], [17.7, 7.8], [36.3, 4.2],
].map(([x, y]) => [3 + x * 0.84, 68 + y * 0.84])
// 鱼尾四棱锥
const TAIL_OUTLINE = [[67.3, 103.8], [83.2, 36], [125.6, 82], [112.2, 132]]

const BALL_EDGE_SNAP_DISTANCE = 42

function ballCubeMetrics(width, height) {
  const scale = BALL_ART_PX / BALL_SVG_SIZE
  const offsetX = (width - BALL_ART_PX) / 2
  const offsetY = (height - BALL_ART_PX) / 2
  const xs = CUBE_OUTLINE.map(([x]) => x)
  const ys = CUBE_OUTLINE.map(([, y]) => y)
  const left = offsetX + Math.min(...xs) * scale
  const right = offsetX + Math.max(...xs) * scale
  const top = offsetY + Math.min(...ys) * scale
  const bottom = offsetY + Math.max(...ys) * scale
  return {
    centerX: (left + right) / 2,
    centerY: (top + bottom) / 2,
    width: right - left,
    height: bottom - top,
  }
}

// 立方体中心贴边时恰好保留一半可点击区域；另一侧保持完整，避免角落只剩四分之一
function fitBallToWorkArea(x, y, width, height) {
  const m = ballCubeMetrics(width, height)
  const center = { x: x + m.centerX, y: y + m.centerY }
  const wa = screen.getDisplayNearestPoint({ x: Math.round(center.x), y: Math.round(center.y) }).workArea
  const right = wa.x + wa.width
  const bottom = wa.y + wa.height
  const edges = [
    { axis: 'x', value: wa.x, distance: Math.abs(center.x - wa.x) },
    { axis: 'x', value: right, distance: Math.abs(right - center.x) },
    { axis: 'y', value: wa.y, distance: Math.abs(center.y - wa.y) },
    { axis: 'y', value: bottom, distance: Math.abs(bottom - center.y) },
  ]
  const nearest = edges.reduce((a, b) => (a.distance < b.distance ? a : b))
  const outside = center.x < wa.x || center.x > right || center.y < wa.y || center.y > bottom
  let cx = Math.min(Math.max(center.x, wa.x + m.width / 2), right - m.width / 2)
  let cy = Math.min(Math.max(center.y, wa.y + m.height / 2), bottom - m.height / 2)
  if (nearest.distance <= BALL_EDGE_SNAP_DISTANCE || outside) {
    if (nearest.axis === 'x') {
      cx = nearest.value
      cy = Math.min(Math.max(center.y, wa.y + m.height / 2), bottom - m.height / 2)
    } else {
      cx = Math.min(Math.max(center.x, wa.x + m.width / 2), right - m.width / 2)
      cy = nearest.value
    }
  }
  return { x: Math.round(cx - m.centerX), y: Math.round(cy - m.centerY) }
}

function pointInPoly(x, y, poly) {
  let inside = false
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const xi = poly[i][0]
    const yi = poly[i][1]
    const xj = poly[j][0]
    const yj = poly[j][1]
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside
  }
  return inside
}

function isPointOnBall(lx, ly, width, height) {
  const scale = BALL_ART_PX / BALL_SVG_SIZE
  const sx = (lx - (width - BALL_ART_PX) / 2) / scale
  const sy = (ly - (height - BALL_ART_PX) / 2) / scale
  return pointInPoly(sx, sy, TAIL_OUTLINE) || pointInPoly(sx, sy, CUBE_OUTLINE)
}

// 记录当前穿透状态，避免每 20ms 都重复调用系统接口
let ballIgnore = null
function setBallIgnore(ignore) {
  if (!ballWin || ballWin.isDestroyed()) return
  if (ballIgnore === ignore) return
  ballIgnore = ignore
  if (ignore) ballWin.setIgnoreMouseEvents(true, { forward: true })
  else ballWin.setIgnoreMouseEvents(false)
}

ipcMain.on('ball:set-ignore', (e, ignore) => setBallIgnore(!!ignore))

// 只在鼠标真正移动时更新位置：鼠标停住时不调用 setPosition，
// 避免窗口被反复重设位置/尺寸而出现“自己慢慢移动”
function moveBallWithCursor() {
  if (!ballDragging || !ballWin || ballWin.isDestroyed()) return
  const c = screen.getCursorScreenPoint()
  const b = ballWin.getBounds()
  const next = fitBallToWorkArea(c.x - dragOffset.x, c.y - dragOffset.y, b.width, b.height)
  if (b.x === next.x && b.y === next.y) return
  ballWin.setBounds({ x: next.x, y: next.y, width: b.width, height: b.height })
  // 面板打开时跟随悬浮球实时移动，而不是等拖动结束后再跳过去
  if (panelWin && !panelWin.isDestroyed() && panelWin.isVisible()) positionPanel()
}

ipcMain.on('ball:drag-start', () => {
  if (!ballWin || ballWin.isDestroyed()) return
  const [wx, wy] = ballWin.getPosition()
  const p = screen.getCursorScreenPoint()
  dragOffset = { x: p.x - wx, y: p.y - wy }
  ballDragging = true
  setBallIgnore(false)
})

ipcMain.on('ball:drag-move', moveBallWithCursor)

function endBallDrag() {
  ballDragging = false
  if (!ballWin || ballWin.isDestroyed()) return
  const [x, y] = ballWin.getPosition()
  state.settings.ballPos = { x, y }
  saveNow()
  if (panelWin && !panelWin.isDestroyed() && panelWin.isVisible()) positionPanel()
}

ipcMain.on('ball:drag-end', endBallDrag)

// ---------------------------------------------------------------- 便签窗口缩放
let resizeTimer = null
let resizeCtx = null

ipcMain.on('win:resize-start', (e) => {
  const win = BrowserWindow.fromWebContents(e.sender)
  if (!win) return
  resizeCtx = { win, start: screen.getCursorScreenPoint(), bounds: win.getBounds() }
  clearInterval(resizeTimer)
  resizeTimer = setInterval(() => {
    if (!resizeCtx) return
    const p = screen.getCursorScreenPoint()
    const b = resizeCtx.bounds
    const w = Math.max(260, Math.round(b.width + (p.x - resizeCtx.start.x)))
    const h = Math.max(200, Math.round(b.height + (p.y - resizeCtx.start.y)))
    resizeCtx.win.setBounds({ x: b.x, y: b.y, width: w, height: h })
  }, 16)
})

ipcMain.on('win:resize-end', () => {
  clearInterval(resizeTimer)
  resizeTimer = null
  const ctx = resizeCtx
  resizeCtx = null
  if (!ctx || ctx.win.isDestroyed()) return
  const id = noteIdOf(ctx.win)
  if (!id) return
  const note = state.notes.find((n) => n.id === id)
  if (!note) return
  const b = ctx.win.getBounds()
  note.w = b.width
  note.h = b.height
  note.x = b.x
  note.y = b.y
  saveNow()
})

// ---------------------------------------------------------------- 前台窗口统计
let current = { name: '', title: '', idle: 9999, pid: 0 }
let lastSample = null
let tracker = null

const IDLE_LIMIT = 300

function trackedIdFor(procName) {
  if (!procName) return null
  const key = String(procName).toLowerCase()
  for (const a of state.settings.trackedApps) {
    if (a.id === key) return a.id
    if (Array.isArray(a.processes) && a.processes.includes(key)) return a.id
  }
  return null
}

function addUsage(day, appId, seconds) {
  if (!state.usage[day]) state.usage[day] = {}
  state.usage[day][appId] = (state.usage[day][appId] || 0) + seconds
}

function handleSample(line) {
  const p1 = line.indexOf('|')
  const p2 = line.indexOf('|', p1 + 1)
  const p3 = line.indexOf('|', p2 + 1)
  if (p1 < 0 || p2 < 0 || p3 < 0) return
  const pid = Number(line.slice(0, p1))
  const name = line.slice(p1 + 1, p2).trim()
  const idle = Number(line.slice(p2 + 1, p3))
  const title = line.slice(p3 + 1).trim()

  const now = Date.now()
  if (lastSample) {
    const delta = Math.min((now - lastSample.at) / 1000, 8)
    const trackedId = trackedIdFor(lastSample.name)
    if (delta > 0 && lastSample.idle < IDLE_LIMIT && trackedId) {
      addUsage(dayKey(new Date(lastSample.at)), trackedId, delta)
    }
  }
  lastSample = { at: now, name, idle }
  const changed = current.name !== name || current.title !== title
  current = { name, title, idle, pid }
  if (name) {
    const key = name.toLowerCase()
    state.observed[key] = { name, title: title.slice(0, 80), at: now }
  }
  scheduleSave()
  if (changed) broadcast()
}

function startTracker() {
  const script = path.join(SCRIPTS_DIR, 'active-window.ps1')
  tracker = spawn(
    'powershell.exe',
    ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', script],
    { windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'] }
  )
  tracker.stdout.setEncoding('utf8')
  let buf = ''
  tracker.stdout.on('data', (chunk) => {
    buf += chunk
    let idx
    while ((idx = buf.indexOf('\n')) >= 0) {
      const line = buf.slice(0, idx).replace(/\r$/, '').trim()
      buf = buf.slice(idx + 1)
      if (line) handleSample(line)
    }
  })
  tracker.on('error', () => {})
  tracker.on('exit', () => {
    tracker = null
    if (!quitting) setTimeout(startTracker, 5000)
  })
}

function stopTracker() {
  if (tracker) {
    try {
      tracker.kill()
    } catch {}
    tracker = null
  }
}

// ---------------------------------------------------------------- 应用图标
const procPathCache = new Map() // 进程名（小写）→ exe 路径
const iconCache = new Map() // 进程名（小写）→ { url, at }，未找到图标时 url 为 null
const appPathCache = new Map() // exe 名（小写、不含扩展名）→ exe 路径（来自 App Paths 注册表）
const deepPathMiss = new Map() // 进程名（小写）→ 已做过深度查找但仍未找到的时间
let procPathScanAt = 0
let procPathScanning = null
let appPathScanning = null
let installLocations = null // 已安装程序的安装目录列表

// 记住曾见过的 exe 路径，应用关掉后重新统计时仍能显示图标
function rememberProcPath(name, exe) {
  const key = String(name || '').toLowerCase()
  if (!key || !exe) return
  if (state.procPaths[key] === exe) return
  state.procPaths[key] = exe
  const keys = Object.keys(state.procPaths)
  if (keys.length > 400) delete state.procPaths[keys[0]]
  scheduleSave()
}

function scanProcessPaths() {
  if (procPathScanning) return procPathScanning
  procPathScanning = new Promise((resolve) => {
    const script =
      "[Console]::OutputEncoding=[System.Text.Encoding]::UTF8; " +
      "Get-Process | Where-Object { $_.Path } | ForEach-Object { $_.ProcessName + '|' + $_.Path } | Sort-Object -Unique"
    let ps
    try {
      ps = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', script], {
        windowsHide: true,
        stdio: ['ignore', 'pipe', 'ignore'],
      })
    } catch {
      procPathScanning = null
      resolve(false)
      return
    }
    let out = ''
    ps.stdout.setEncoding('utf8')
    ps.stdout.on('data', (c) => (out += c))
    ps.on('error', () => {
      procPathScanning = null
      resolve(false)
    })
    ps.on('exit', () => {
      for (const line of out.split(/\r?\n/)) {
        const i = line.indexOf('|')
        if (i <= 0) continue
        const name = line.slice(0, i).trim().toLowerCase()
        const exe = line.slice(i + 1).trim()
        if (name && exe) {
          procPathCache.set(name, exe)
          rememberProcPath(name, exe)
        }
      }
      procPathScanAt = Date.now()
      procPathScanning = null
      resolve(true)
    })
  })
  return procPathScanning
}

// App Paths 注册表：即使程序没在运行，也能按 exe 名查到安装位置（如 WINWORD.EXE）
function scanAppPaths() {
  if (appPathScanning) return appPathScanning
  appPathScanning = new Promise((resolve) => {
    const script = [
      "[Console]::OutputEncoding=[System.Text.Encoding]::UTF8;",
      "$roots=@(",
      "'HKLM:\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\App Paths',",
      "'HKLM:\\SOFTWARE\\WOW6432Node\\Microsoft\\Windows\\CurrentVersion\\App Paths',",
      "'HKCU:\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\App Paths');",
      "foreach($r in $roots){ if(Test-Path $r){ Get-ChildItem $r | ForEach-Object {",
      "$p=(Get-ItemProperty $_.PSPath -ErrorAction SilentlyContinue).'(default)';",
      "if($p){ ($_.PSChildName -replace '\\.exe$','') + '|' + $p } } } }",
    ].join(' ')
    let ps
    try {
      ps = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', script], {
        windowsHide: true,
        stdio: ['ignore', 'pipe', 'ignore'],
      })
    } catch {
      appPathScanning = null
      resolve(false)
      return
    }
    let out = ''
    ps.stdout.setEncoding('utf8')
    ps.stdout.on('data', (c) => (out += c))
    ps.on('error', () => {
      appPathScanning = null
      resolve(false)
    })
    ps.on('exit', () => {
      for (const line of out.split(/\r?\n/)) {
        const i = line.indexOf('|')
        if (i <= 0) continue
        const name = line.slice(0, i).trim().toLowerCase()
        const exe = line.slice(i + 1).trim().replace(/^"|"$/g, '')
        if (!name || !exe) continue
        appPathCache.set(name, exe)
        if (fs.existsSync(exe)) rememberProcPath(name, exe)
      }
      appPathScanning = null
      resolve(true)
    })
  })
  return appPathScanning
}

// 收集已安装程序的安装目录，用于按 exe 名反查（如 ffxiv_dx11.exe）
function scanInstallLocations() {
  if (installLocations) return Promise.resolve(installLocations)
  return new Promise((resolve) => {
    const script = [
      "[Console]::OutputEncoding=[System.Text.Encoding]::UTF8;",
      "$roots=@(",
      "'HKLM:\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Uninstall',",
      "'HKLM:\\SOFTWARE\\WOW6432Node\\Microsoft\\Windows\\CurrentVersion\\Uninstall',",
      "'HKCU:\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Uninstall');",
      "foreach($r in $roots){ if(Test-Path $r){ Get-ChildItem $r | ForEach-Object {",
      "$p=Get-ItemProperty $_.PSPath -ErrorAction SilentlyContinue;",
      "foreach($c in @($p.InstallLocation, $p.DisplayIcon, $p.UninstallString)){",
      "if($c){ $t=$c.Trim('\"',' ').TrimEnd(',0');",
      "if($t -match '\\.exe$'){ $d=Split-Path $t -Parent } else { $d=$t };",
      "if($d -and (Test-Path $d)){ $d } } } } } }",
    ].join(' ')
    let ps
    try {
      ps = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', script], {
        windowsHide: true,
        stdio: ['ignore', 'pipe', 'ignore'],
      })
    } catch {
      resolve([])
      return
    }
    let out = ''
    ps.stdout.setEncoding('utf8')
    ps.stdout.on('data', (c) => (out += c))
    ps.on('error', () => resolve([]))
    ps.on('exit', () => {
      const dirs = out
        .split(/\r?\n/)
        .map((v) => v.trim())
        .filter((v) => v && !v.toLowerCase().startsWith('c:\\windows'))
      installLocations = [...new Set(dirs)]
      resolve(installLocations)
    })
  })
}

// 显示名与安装目录名的相似度：优先在被同名程序占用的目录里找，避免扫描全部目录
function nameScore(dir, display) {
  const a = String(dir || '').toLowerCase()
  const b = String(display || '').toLowerCase()
  if (!a || !b) return 0
  let best = 0
  for (let i = 0; i < b.length; i++) {
    for (let j = i + 2; j <= b.length; j++) {
      if (j - i <= best) continue
      if (a.includes(b.slice(i, j))) best = j - i
    }
  }
  return best
}

// 在已安装目录里按文件名找 exe（限制 2 层，最多看 8 个最相关的目录）
async function findExeByInstallDir(procName, displayName) {
  const name = String(procName || '').toLowerCase()
  if (!name) return null
  const all = await scanInstallLocations()
  if (!all.length) return null
  const dirs = all
    .map((d) => ({ d, s: nameScore(path.basename(d), displayName) }))
    .sort((x, y) => y.s - x.s)
    .slice(0, 8)
    .map((v) => v.d)
  return new Promise((resolve) => {
    const script = [
      "[Console]::OutputEncoding=[System.Text.Encoding]::UTF8;",
      `$n='${name}.exe';`,
      `$dirs=@(${dirs.map((d) => `'${d.replace(/'/g, "''")}'`).join(',')});`,
      "foreach($d in $dirs){ $f=Get-ChildItem -Path $d -Filter $n -Recurse -Depth 2 -File -ErrorAction SilentlyContinue | Select-Object -First 1; if($f){ $f.FullName; break } }",
    ].join(' ')
    let ps
    try {
      ps = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', script], {
        windowsHide: true,
        stdio: ['ignore', 'pipe', 'ignore'],
      })
    } catch {
      resolve(null)
      return
    }
    let out = ''
    ps.stdout.setEncoding('utf8')
    ps.stdout.on('data', (c) => (out += c))
    ps.on('error', () => resolve(null))
    ps.on('exit', () => resolve(out.trim() || null))
  })
}

async function resolveExe(name) {
  const key = String(name || '').toLowerCase()
  if (!key) return null
  if (procPathCache.has(key)) return procPathCache.get(key)
  if (state.procPaths[key]) return state.procPaths[key]
  if (Date.now() - procPathScanAt > 15000) await scanProcessPaths()
  if (procPathCache.has(key)) return procPathCache.get(key)
  if (state.procPaths[key]) return state.procPaths[key]

  await scanAppPaths()
  if (appPathCache.has(key)) {
    const exe = appPathCache.get(key)
    if (exe && fs.existsSync(exe)) return exe
  }

  const installedExe = installedExeById.get(key)
  if (installedExe && fs.existsSync(installedExe)) return installedExe

  // 深度查找较慢，失败过就隔 6 小时再试
  const missAt = deepPathMiss.get(key)
  if (missAt && Date.now() - missAt < 6 * 60 * 60 * 1000) return null
  const found = await findExeByInstallDir(key, appLabel(key))
  if (found && fs.existsSync(found)) {
    rememberProcPath(key, found)
    return found
  }
  deepPathMiss.set(key, Date.now())
  return null
}

async function iconForProcess(name) {
  const key = String(name || '').toLowerCase()
  if (!key) return null
  const cached = iconCache.get(key)
  if (cached && (cached.url || Date.now() - cached.at < 30000)) return cached.url
  const exe = await resolveExe(key)
  if (!exe) {
    iconCache.set(key, { url: null, at: Date.now() })
    return null
  }
  try {
    const img = await app.getFileIcon(exe, { size: 'normal' })
    const url = img && !img.isEmpty() ? img.toDataURL() : null
    iconCache.set(key, { url, at: Date.now() })
    return url
  } catch {
    iconCache.set(key, { url: null, at: Date.now() })
    return null
  }
}

async function iconsForApps(ids) {
  const result = {}
  for (const id of ids) {
    const key = String(id || '').toLowerCase()
    if (!key || result[key]) continue
    const tracked = state.settings.trackedApps.find(
      (a) => a.id === key || (Array.isArray(a.processes) && a.processes.includes(key))
    )
    const procs = tracked ? [...new Set([tracked.id, ...(tracked.processes || [])])] : [key]
    let url = null
    for (const p of procs) {
      url = await iconForProcess(p)
      if (url) break
    }
    result[key] = url
  }
  return result
}

// ---------------------------------------------------------------- 已安装应用
const exeIconCache = new Map() // exe 路径（小写）→ dataURL | null
const installedExeById = new Map() // 应用 id（小写）→ exe 路径
let installedCache = null
let installedLoading = null

async function iconFromExe(exePath) {
  const key = String(exePath || '').toLowerCase()
  if (!key) return null
  if (exeIconCache.has(key)) return exeIconCache.get(key)
  try {
    const img = await app.getFileIcon(exePath, { size: 'normal' })
    const url = img && !img.isEmpty() ? img.toDataURL() : null
    exeIconCache.set(key, url)
    return url
  } catch {
    exeIconCache.set(key, null)
    return null
  }
}

function scanInstalledShortcuts() {
  return new Promise((resolve) => {
    const script = path.join(SCRIPTS_DIR, 'installed-apps.ps1')
    let ps
    try {
      ps = spawn(
        'powershell.exe',
        ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', script],
        { windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'] }
      )
    } catch {
      resolve('')
      return
    }
    let out = ''
    ps.stdout.setEncoding('utf8')
    ps.stdout.on('data', (c) => (out += c))
    ps.on('error', () => resolve(''))
    ps.on('close', () => resolve(out))
  })
}

const INSTALLED_SKIP_NAME =
  /(uninstall|卸载|readme|帮助|help|文档|documentation|repair|修复|license|许可|website|官网|_rn_\d+)/i
const INSTALLED_SKIP_PROC = new Set([
  'unins000',
  'uninstall',
  'uninst',
  'setup',
  'update',
  'updater',
  'repair',
  'python',
  'pythonw',
  'node',
  'cmd',
  'powershell',
  'pwsh',
  'rundll32',
  'msiexec',
  'explorer',
  'electron',
  'fishball',
])

function getInstalledApps() {
  if (installedCache && Date.now() - installedCache.at < 10 * 60 * 1000) {
    return Promise.resolve(installedCache.list)
  }
  if (installedLoading) return installedLoading
  installedLoading = (async () => {
    const raw = await scanInstalledShortcuts()
    const map = new Map()
    for (const line of raw.split(/\r?\n/)) {
      const i = line.indexOf('|')
      if (i <= 0) continue
      const shortcut = line.slice(0, i).trim()
      const target = line.slice(i + 1).trim()
      if (!shortcut || !target) continue
      if (INSTALLED_SKIP_NAME.test(shortcut)) continue
      const targetLower = target.toLowerCase()
      // 过滤系统管理工具和已失效的快捷方式
      if (targetLower.startsWith('c:\\windows\\system32') || targetLower.startsWith('c:\\windows\\syswow64')) continue
      if (!fs.existsSync(target)) continue
      const base = path.basename(target, path.extname(target)).toLowerCase()
      if (!base || INSTALLED_SKIP_PROC.has(base)) continue
      if (map.has(base)) continue
      const metaName = APP_META[base] && APP_META[base].name
      map.set(base, { id: base, name: metaName || shortcut, exe: target })
    }
    const items = [...map.values()]
    const list = await Promise.all(
      items.map(async (it) => {
        installedExeById.set(it.id, it.exe)
        rememberProcPath(it.id, it.exe)
        const icon = await iconFromExe(it.exe)
        if (icon) iconCache.set(it.id, { url: icon, at: Date.now() })
        return { id: it.id, name: it.name, icon }
      })
    )
    list.sort((a, b) => a.name.localeCompare(b.name, 'zh-Hans-CN'))
    installedCache = { at: Date.now(), list }
    installedLoading = null
    return list
  })().catch(() => {
    installedLoading = null
    return []
  })
  return installedLoading
}

// ---------------------------------------------------------------- 提醒
function appLabel(appId) {
  const key = String(appId || '').toLowerCase()
  const found = state.settings.trackedApps.find(
    (a) => a.id === key || (Array.isArray(a.processes) && a.processes.includes(key))
  )
  return found ? found.name : prettyName(appId)
}

function fmt(seconds) {
  const total = Math.max(0, Math.round(seconds / 60))
  const h = Math.floor(total / 60)
  const m = total % 60
  if (h && m) return `${h} 小时 ${m} 分`
  if (h) return `${h} 小时`
  return `${m} 分钟`
}

// 超时提醒阈值（分钟）：0 / 30 / 60 / 90，之后每 15 分钟
function thresholdAt(index) {
  const base = [0, 30, 60, 90]
  return index < base.length ? base[index] : 105 + (index - base.length) * 15
}

function checkUsageReminders() {
  const day = dayKey()
  const today = state.usage[day] || {}
  for (const app of state.settings.trackedApps) {
    if (!app.limitEnabled) continue
    const limit = Number(app.limitMinutes) || 0
    if (limit <= 0) continue
    const seconds = today[app.id] || 0
    const overtime = seconds / 60 - limit
    if (overtime < 0) continue
    const key = `${day}|${app.id}`
    let count = state.reminders[key] || 0
    let fired = null
    while (overtime >= thresholdAt(count) && count < 60) {
      fired = thresholdAt(count)
      count += 1
    }
    if (fired !== null) {
      showBubble({
        kind: 'usage',
        icon: '⏰',
        title: `${appLabel(app.id)} 使用提醒`,
        body:
          fired === 0
            ? `今日已使用 ${fmt(seconds)}，达到设定上限 ${fmt(limit * 60)}。`
            : `今日已使用 ${fmt(seconds)}，超出设定 ${fmt(limit * 60)} 共 ${fired} 分钟。`,
        sound: 'usage',
      })
      state.reminders[key] = count
      scheduleSave()
    }
  }
}

function checkSleep() {
  const s = state.settings
  if (!s.sleepEnabled) {
    // 关掉提醒后不能把变暗 / Zzz 状态留在球上
    if (s.sleepMode) {
      s.sleepMode = false
      saveNow()
      broadcast(true)
    }
    return
  }
  const now = new Date()
  const today = dayKey(now)
  const [hh, mm] = String(s.sleepTime || '23:30')
    .split(':')
    .map((v) => Number(v) || 0)
  // 提醒时刻在「当前逻辑日」里的绝对时间：早于一天起点的时刻属于次日凌晨
  const [y, mo, da] = today.split('-').map((v) => Number(v))
  const early = hh * 60 + mm < dayStartOffset() / 60000
  const target = new Date(y, mo - 1, da + (early ? 1 : 0), hh, mm, 0, 0)

  if (now < target) {
    if (s.sleepMode && s.lastSleepDate !== today) {
      s.sleepMode = false
      broadcast()
    }
    return
  }
  if (s.lastSleepDate === today) return
  s.lastSleepDate = today
  s.sleepMode = true
  saveNow()
  showBubble({
    kind: 'sleep',
    icon: '🌙',
    title: '该睡觉啦',
    body: `已经 ${s.sleepTime} 了，今天辛苦了，放下手边的事情去休息吧。`,
    sound: 'sleep',
    duration: 9000,
  })
  broadcast(true)
}

function checkTodos() {
  const now = new Date()
  const today = dateKey(now)
  let changed = false
  for (const t of state.todos) {
    if (!t || !t.time || t.done || t.notified) continue
    if (t.date < today) {
      t.notified = true
      changed = true
      continue
    }
    if (t.date !== today) continue
    const [hh, mm] = t.time.split(':').map((v) => Number(v) || 0)
    const target = new Date(now.getFullYear(), now.getMonth(), now.getDate(), hh, mm, 0, 0)
    // 有具体时间的待办提前 10 分钟提醒
    const due = target.getTime() - 10 * 60 * 1000
    if (now.getTime() < due) continue
    // 错过超过 30 分钟（比如当时没开机）就不再补响
    if (now.getTime() - due > 30 * 60 * 1000) {
      t.notified = true
      changed = true
      continue
    }
    t.notified = true
    changed = true
    showBubble({
      kind: 'todo',
      icon: '📝',
      title: `待办提醒 · ${t.time} 还有 10 分钟`,
      body: t.text,
      sound: 'todoTime',
      duration: 8000,
    })
  }

  // 当日还有未完成的待办时，每小时提醒一次（同一小时只提醒一次）
  const pending = state.todos.filter((t) => t && t.date === today && !t.done)
  if (pending.length) {
    const hourKey = `${today} ${now.getHours()}`
    if (state.reminders.todoHourly !== hourKey) {
      state.reminders.todoHourly = hourKey
      changed = true
      const list = pending
        .slice(0, 3)
        .map((t) => `${t.time ? `${t.time} ` : ''}${t.text}`)
        .join('；')
      showBubble({
        kind: 'todo',
        icon: '📌',
        title: `待办提醒 · 今天还有 ${pending.length} 项未完成`,
        body: pending.length > 3 ? `${list} 等` : list,
        sound: 'todoHourly',
        duration: 8000,
      })
    }
  }

  if (changed) {
    scheduleSave()
    broadcast(true)
  }
}

// ---------------------------------------------------------------- 气泡通知
const bubbleQueue = []
let bubbleBusy = false
let bubbleTimer = null

function bubbleBounds() {
  const ref = ballWin && !ballWin.isDestroyed() ? ballWin.getBounds() : screen.getPrimaryDisplay().bounds
  const wa = screen.getDisplayMatching(ref).workArea
  const w = 384
  const h = 158
  return {
    width: w,
    height: h,
    x: wa.x + wa.width - w - 16,
    y: wa.y + wa.height - h - 16,
  }
}

function ensureBubbleWin() {
  if (bubbleWin && !bubbleWin.isDestroyed()) return bubbleWin
  bubbleWin = new BrowserWindow({
    ...bubbleBounds(),
    frame: false,
    transparent: true,
    resizable: false,
    skipTaskbar: true,
    focusable: true,
    hasShadow: false,
    alwaysOnTop: true,
    show: false,
    webPreferences,
  })
  bubbleWin.setAlwaysOnTop(true, 'screen-saver')
  bubbleWin.webContents.on('did-finish-load', () => bubbleWin && bubbleWin.webContents.send('bubble:ping'))
  loadWin(bubbleWin, 'bubble')
  bubbleWin.on('closed', () => {
    bubbleWin = null
    bubbleBusy = false
  })
  return bubbleWin
}

function showBubble(payload) {
  bubbleQueue.push(payload)
  if (!bubbleBusy) nextBubble()
}

// 某一类提醒的铃声：内置音直接给相对路径，自定义音频读成 data URL 并按修改时间缓存
const soundSrcCache = new Map()

function reminderSoundChoice(kind) {
  const all = (state.settings && state.settings.reminderSounds) || {}
  return cleanSoundChoice(all[kind], defaultSound())
}

function soundSrcFor(kind) {
  const choice = reminderSoundChoice(kind)
  if (choice.id !== 'custom') return `./sounds/${BUILTIN_SOUNDS[choice.id] || BUILTIN_SOUNDS['soft-bell']}`
  if (!choice.file) return FALLBACK_SOUND
  try {
    const st = fs.statSync(choice.file)
    const cached = soundSrcCache.get(kind)
    if (cached && cached.file === choice.file && cached.at === st.mtimeMs) return cached.url
    const ext = path.extname(choice.file).slice(1).toLowerCase()
    const mime =
      ext === 'wav' ? 'audio/wav' : ext === 'ogg' ? 'audio/ogg' : ext === 'm4a' ? 'audio/mp4' : ext === 'flac' ? 'audio/flac' : 'audio/mpeg'
    const url = `data:${mime};base64,${fs.readFileSync(choice.file).toString('base64')}`
    soundSrcCache.set(kind, { file: choice.file, at: st.mtimeMs, url })
    return url
  } catch {
    return FALLBACK_SOUND
  }
}

function soundEnabledFor(kind) {
  const s = state.settings
  if (kind === 'usage') return s.usageSound !== false
  if (kind === 'sleep') return s.sleepSound !== false
  if (kind === 'todoTime') return !!s.todoTimeSound
  if (kind === 'todoHourly') return !!s.todoHourlySound
  return false
}

function nextBubble() {
  const job = bubbleQueue.shift()
  if (!job) {
    bubbleBusy = false
    if (bubbleWin && !bubbleWin.isDestroyed()) bubbleWin.hide()
    return
  }
  bubbleBusy = true
  const win = ensureBubbleWin()
  win.setBounds(bubbleBounds())
  const soundKind = job.sound && soundEnabledFor(job.sound) ? job.sound : null
  const send = () => {
    if (win.isDestroyed()) return
    win.webContents.send('bubble:show', {
      ...job,
      soundSrc: soundKind ? soundSrcFor(soundKind) : null,
    })
  }
  if (win.webContents.isLoading()) win.webContents.once('did-finish-load', send)
  else send()
  win.showInactive()
  clearTimeout(bubbleTimer)
  bubbleTimer = setTimeout(nextBubble, job.duration || 7000)
}

ipcMain.on('bubble:dismiss', () => {
  clearTimeout(bubbleTimer)
  nextBubble()
})

// ---------------------------------------------------------------- 天气
const WEATHER_CODES = {
  0: ['☀️', '晴'],
  1: ['🌤️', '晴间多云'],
  2: ['⛅', '多云'],
  3: ['☁️', '阴'],
  45: ['🌫️', '雾'],
  48: ['🌫️', '雾凇'],
  51: ['🌦️', '轻雾雨'],
  53: ['🌦️', '小雨'],
  55: ['🌧️', '中雨'],
  56: ['🌧️', '冻雨'],
  57: ['🌧️', '冻雨'],
  61: ['🌦️', '小雨'],
  63: ['🌧️', '中雨'],
  65: ['🌧️', '大雨'],
  66: ['🌧️', '冻雨'],
  67: ['🌧️', '冻雨'],
  71: ['🌨️', '小雪'],
  73: ['🌨️', '中雪'],
  75: ['❄️', '大雪'],
  77: ['❄️', '雪粒'],
  80: ['🌦️', '阵雨'],
  81: ['🌧️', '阵雨'],
  82: ['⛈️', '强阵雨'],
  85: ['🌨️', '阵雪'],
  86: ['❄️', '强阵雪'],
  95: ['⛈️', '雷阵雨'],
  96: ['⛈️', '雷雨冰雹'],
  99: ['⛈️', '强雷雨'],
}

let weatherCache = { at: 0, data: null }

// 雨类天气编码（含毛毛雨、阵雨、雷雨），用来判断「有雨」
const RAIN_CODES = new Set([51, 53, 55, 56, 57, 61, 63, 65, 66, 67, 80, 81, 82, 95, 96, 99])

// 今明两天的高温 / 寒潮 / 降雨提醒（按自然日，不看当前时刻）
function weatherAlerts(daily) {
  const read = (i) => ({
    max: Math.round(Number(daily?.temperature_2m_max?.[i]) ?? NaN),
    min: Math.round(Number(daily?.temperature_2m_min?.[i]) ?? NaN),
    code: Number(daily?.weather_code?.[i]) || 0,
    pop: Math.round(Number(daily?.precipitation_probability_max?.[i]) || 0),
    rain: Number(daily?.precipitation_sum?.[i]) || 0,
  })
  const today = read(0)
  const tomorrow = read(1)
  if (!Number.isFinite(today.max) || !Number.isFinite(today.min)) return []
  const keys = ['today', 'tomorrow']
  const labels = ['今日', '明日']
  const out = []
  ;[today, tomorrow].forEach((d, i) => {
    if (!Number.isFinite(d.max) || !Number.isFinite(d.min)) return
    if (d.max >= 35) {
      out.push({ day: keys[i], kind: 'heat', icon: '🔥', text: `${labels[i]}高温 ${d.max}°` })
    }
    // 寒潮：最低温比前一天骤降 8° 以上；没有骤降但已经在冰点以下也提示
    const drop = i === 0 ? 0 : Math.round(today.min - d.min)
    if (drop >= 8) {
      out.push({ day: keys[i], kind: 'cold', icon: '🥶', text: `${labels[i]}降温 ${drop}°` })
    } else if (d.min <= 0) {
      out.push({ day: keys[i], kind: 'cold', icon: '🥶', text: `${labels[i]}最低 ${d.min}°` })
    }
    if (RAIN_CODES.has(d.code) || d.pop >= 60 || d.rain >= 1) {
      out.push({
        day: keys[i],
        kind: 'rain',
        icon: '🌧️',
        text: `${labels[i]}有雨${d.pop >= 20 ? ` ${d.pop}%` : ''}`,
      })
    }
  })
  return out.slice(0, 4)
}

function fetchJson(url) {
  return new Promise((resolve, reject) => {
    const req = https.get(url, { timeout: 8000, headers: { 'User-Agent': 'FocusBall/1.0' } }, (res) => {
      let raw = ''
      res.setEncoding('utf8')
      res.on('data', (c) => (raw += c))
      res.on('end', () => {
        try {
          resolve(JSON.parse(raw))
        } catch (err) {
          reject(err)
        }
      })
    })
    req.on('timeout', () => req.destroy(new Error('timeout')))
    req.on('error', reject)
  })
}

function fetchText(url) {
  return new Promise((resolve, reject) => {
    const req = https.get(url, { timeout: 8000, headers: { 'User-Agent': 'FocusBall/1.0' } }, (res) => {
      let raw = ''
      res.setEncoding('utf8')
      res.on('data', (c) => (raw += c))
      res.on('end', () => resolve(raw))
    })
    req.on('timeout', () => req.destroy(new Error('timeout')))
    req.on('error', reject)
  })
}

// JSONP / 被回调包裹的 JSON 统一取出中间的对象
function unpackJson(raw) {
  const a = String(raw || '').indexOf('{')
  const b = String(raw || '').lastIndexOf('}')
  if (a < 0 || b <= a) return null
  try {
    return JSON.parse(String(raw).slice(a, b + 1))
  } catch {
    return null
  }
}

// ---------------------------------------------------------------- 空气质量
// 按国标 AQI 分段（PM2.5 / PM10 的 24 小时浓度限值）换算 IAQI
const PM25_BP = [
  [0, 35, 0, 50],
  [35, 75, 50, 100],
  [75, 115, 100, 150],
  [115, 150, 150, 200],
  [150, 250, 200, 300],
  [250, 350, 300, 400],
  [350, 500, 400, 500],
]
const PM10_BP = [
  [0, 50, 0, 50],
  [50, 150, 50, 100],
  [150, 250, 100, 150],
  [250, 350, 150, 200],
  [350, 420, 200, 300],
  [420, 500, 300, 400],
  [500, 600, 400, 500],
]

function iaqiOf(value, table) {
  const v = Number(value)
  if (!Number.isFinite(v) || v <= 0) return 0
  for (let i = table.length - 1; i >= 0; i--) {
    const [c0, c1, i0, i1] = table[i]
    if (v >= c0) return Math.round(i0 + ((Math.min(v, c1) - c0) * (i1 - i0)) / (c1 - c0))
  }
  return 0
}

function aqiWord(aqi) {
  if (aqi <= 50) return '优'
  if (aqi <= 100) return '良'
  if (aqi <= 150) return '轻度污染'
  if (aqi <= 200) return '中度污染'
  if (aqi <= 300) return '重度污染'
  return '严重污染'
}

// 空气污染提醒：轻度污染及以上才提示
async function fetchAirAlerts() {
  const s = state.settings
  const url =
    'https://air-quality-api.open-meteo.com/v1/air-quality?latitude=' +
    s.latitude +
    '&longitude=' +
    s.longitude +
    '&current=pm2_5,pm10&timezone=auto'
  const r = await fetchJson(url)
  const aqi = Math.max(iaqiOf(r?.current?.pm2_5, PM25_BP), iaqiOf(r?.current?.pm10, PM10_BP))
  if (aqi <= 100) return []
  return [{ day: 'today', kind: 'air', icon: '😷', text: `空气${aqiWord(aqi)} ${aqi}` }]
}

// ---------------------------------------------------------------- 台风
function distanceKm(lat1, lon1, lat2, lon2) {
  const rad = Math.PI / 180
  const dLat = (lat2 - lat1) * rad
  const dLon = (lon2 - lon1) * rad
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(lat1 * rad) * Math.cos(lat2 * rad) * Math.sin(dLon / 2) * Math.sin(dLon / 2)
  return 6371 * 2 * Math.asin(Math.min(1, Math.sqrt(a)))
}

const TYPHOON_LIST_URL = 'https://typhoon.nmc.cn/weatherservice/typhoon/jsons/list_default'
let typhoonCache = { at: 0, alerts: [] }

// 中央气象台台风路径：取在编台风的当前位置 + 未来 72 小时预报点，离得近就提示
async function queryTyphoonAlerts() {
  const s = state.settings
  const list = unpackJson(await fetchText(TYPHOON_LIST_URL))
  const active = (list && Array.isArray(list.typhoonList) ? list.typhoonList : [])
    .filter((t) => Array.isArray(t) && t[7] && t[7] !== 'stop')
    .slice(0, 3)
  const out = []
  for (const t of active) {
    try {
      const v = unpackJson(
        await fetchText('https://typhoon.nmc.cn/weatherservice/typhoon/jsons/view_' + t[0])
      )
      const points = v && v.typhoon && Array.isArray(v.typhoon[8]) ? v.typhoon[8] : []
      if (!points.length) continue
      const last = points[points.length - 1]
      const spots = [[Number(last[4]), Number(last[5])]]
      const fc = last[11] && last[11].BABJ
      if (Array.isArray(fc)) {
        for (const p of fc) {
          if (Number(p[0]) <= 72) spots.push([Number(p[2]), Number(p[3])])
        }
      }
      let min = Infinity
      for (const [lng, lat] of spots) {
        if (!Number.isFinite(lng) || !Number.isFinite(lat)) continue
        const d = distanceKm(s.latitude, s.longitude, lat, lng)
        if (d < min) min = d
      }
      if (min <= 600) {
        out.push({
          day: 'today',
          kind: 'typhoon',
          icon: '🌀',
          text: `台风「${v.typhoon[2] || t[2]}」约 ${Math.round(min)} km`,
        })
      }
    } catch {
      // 单个台风取不到就跳过，不影响其它提醒
    }
  }
  return out.slice(0, 2)
}

async function fetchTyphoonAlerts() {
  if (Date.now() - typhoonCache.at < 60 * 60 * 1000) return typhoonCache.alerts
  try {
    const alerts = await queryTyphoonAlerts()
    typhoonCache = { at: Date.now(), alerts }
    return alerts
  } catch {
    // 取不到数据时 10 分钟后再试，期间不提示台风
    typhoonCache = { at: Date.now() - 50 * 60 * 1000, alerts: typhoonCache.alerts || [] }
    return typhoonCache.alerts
  }
}


async function fetchWeather() {
  const s = state.settings
  const url =
    'https://api.open-meteo.com/v1/forecast?latitude=' +
    s.latitude +
    '&longitude=' +
    s.longitude +
    '&current=temperature_2m,relative_humidity_2m,apparent_temperature,weather_code' +
    '&daily=weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max,precipitation_sum' +
    '&timezone=auto&forecast_days=2'
  const [r, typhoon, air] = await Promise.all([
    fetchJson(url),
    fetchTyphoonAlerts().catch(() => []),
    fetchAirAlerts().catch(() => []),
  ])
  const code = r?.current?.weather_code ?? r?.daily?.weather_code?.[0] ?? 0
  const [icon, desc] = WEATHER_CODES[code] || ['🌡️', '未知']
  return {
    ok: true,
    city: s.city,
    temp: Math.round(r?.current?.temperature_2m ?? 0),
    feels: Math.round(r?.current?.apparent_temperature ?? 0),
    humidity: Math.round(r?.current?.relative_humidity_2m ?? 0),
    high: Math.round(r?.daily?.temperature_2m_max?.[0] ?? 0),
    low: Math.round(r?.daily?.temperature_2m_min?.[0] ?? 0),
    code,
    icon,
    desc,
    alerts: [...typhoon, ...weatherAlerts(r?.daily), ...air].slice(0, 5),
    at: Date.now(),
  }
}

// ---------------------------------------------------------------- IPC
ipcMain.handle('state:get', () => snapshot())

ipcMain.handle('notes:get', (e, id) => {
  const n = state.notes.find((x) => x.id === id)
  return n ? { ...n } : null
})

ipcMain.handle('notes:create', (e, folderId) => {
  const now = Date.now()
  const note = {
    id: 'n' + now.toString(36) + Math.random().toString(36).slice(2, 6),
    folderId: folderId && state.folders.some((f) => f.id === folderId) ? folderId : 'inbox',
    title: '',
    html: '',
    x: null,
    y: null,
    w: NOTE_DEFAULT.w,
    h: NOTE_DEFAULT.h,
    pinned: false,
    createdAt: now,
    updatedAt: now,
  }
  state.notes.push(note)
  saveNow()
  openNoteWindow(note.id)
  broadcast(true)
  return note.id
})

ipcMain.on('notes:update', (e, id, patch) => {
  const note = state.notes.find((n) => n.id === id)
  if (!note) return
  if (typeof patch.html === 'string') {
    note.html = patch.html
    note.preview = stripTags(patch.html).slice(0, 90)
  }
  if (typeof patch.title === 'string') note.title = patch.title
  if (typeof patch.pinned === 'boolean') note.pinned = patch.pinned
  if (typeof patch.folderId === 'string') note.folderId = patch.folderId
  note.updatedAt = Date.now()
  scheduleSave()
  broadcast()
})

ipcMain.on('notes:open', (e, id) => openNoteWindow(id))

ipcMain.on('notes:close', (e, id) => {
  const win = noteWins.get(id)
  if (win && !win.isDestroyed()) win.close()
  else {
    const note = state.notes.find((n) => n.id === id)
    if (note) note.open = false
  }
})

ipcMain.on('notes:delete', (e, id) => {
  const win = noteWins.get(id)
  if (win && !win.isDestroyed()) win.destroy()
  noteWins.delete(id)
  state.notes = state.notes.filter((n) => n.id !== id)
  saveNow()
  broadcast(true)
})

ipcMain.on('notes:pin', (e, id, pinned) => {
  const note = state.notes.find((n) => n.id === id)
  if (!note) return
  note.pinned = !!pinned
  const win = noteWins.get(id)
  if (win && !win.isDestroyed()) win.setAlwaysOnTop(!!pinned, pinned ? 'floating' : 'normal')
  saveNow()
  broadcast()
})

ipcMain.on('notes:folderMenu', (e, id) => {
  const note = state.notes.find((n) => n.id === id)
  if (!note) return
  const win = BrowserWindow.fromWebContents(e.sender)
  const template = state.folders.map((f) => ({
    label: f.name,
    type: 'radio',
    checked: f.id === note.folderId,
    click: () => {
      note.folderId = f.id
      note.updatedAt = Date.now()
      saveNow()
      broadcast(true)
    },
  }))
  Menu.buildFromTemplate(template).popup({ window: win || undefined })
})

ipcMain.handle('folders:create', (e, name) => {
  const clean = String(name || '').trim().slice(0, 20)
  if (!clean) return null
  const folder = { id: 'f' + Date.now().toString(36), name: clean }
  state.folders.push(folder)
  saveNow()
  broadcast(true)
  return folder.id
})

ipcMain.on('folders:delete', (e, id) => {
  if (id === 'inbox') return
  state.folders = state.folders.filter((f) => f.id !== id)
  for (const note of state.notes) if (note.folderId === id) note.folderId = 'inbox'
  saveNow()
  broadcast(true)
})

ipcMain.on('settings:update', (e, patch) => {
  const s = state.settings
  const next = { ...s, ...patch }
  if (patch.trackedApps) {
    next.trackedApps = patch.trackedApps.map(cleanTrackedApp).filter(Boolean)
  }
  if (patch.dayStart !== undefined && !/^\d{2}:\d{2}$/.test(String(patch.dayStart))) {
    next.dayStart = s.dayStart
  }
  if (patch.ballIdleMinutes !== undefined) {
    next.ballIdleMinutes = Math.max(5, Math.min(60, Number(patch.ballIdleMinutes) || 10))
  }
  if (patch.ballIdleOpacity !== undefined) {
    next.ballIdleOpacity = Math.max(10, Math.min(50, Number(patch.ballIdleOpacity) || 30))
  }
  if (patch.reminderSounds) {
    next.reminderSounds = cleanReminderSounds({ ...s.reminderSounds, ...patch.reminderSounds }, {})
    soundSrcCache.clear()
  }
  state.settings = next
  if (patch.autoStart !== undefined) applyAutoStart(!!patch.autoStart)
  if (patch.sleepTime !== undefined && patch.sleepTime !== s.sleepTime) {
    // 改提醒时间 = 今日状态重置：清掉今日的已提醒记录与变暗状态，
    // 新时间还没到就等它；已经过点则由下面的 checkSleep 立刻补一次提醒
    state.settings.lastSleepDate = ''
    state.settings.sleepMode = false
  }
  saveNow()
  broadcast(true)
  if (patch.sleepTime !== undefined || patch.sleepEnabled !== undefined) checkSleep()
})

ipcMain.handle('todos:add', (e, item) => {
  const todo = cleanTodo({
    ...(item || {}),
    id: `td_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
    done: false,
    notified: false,
    createdAt: Date.now(),
  })
  if (!todo) return null
  state.todos.push(todo)
  saveNow()
  broadcast(true)
  return todo.id
})

ipcMain.on('todos:update', (e, id, patch) => {
  const todo = state.todos.find((t) => t.id === id)
  if (!todo) return
  const next = { ...todo, ...(patch || {}) }
  if (patch && (patch.date !== undefined || patch.time !== undefined)) next.notified = false
  const cleaned = cleanTodo(next)
  if (!cleaned) return
  Object.assign(todo, cleaned)
  saveNow()
  broadcast(true)
})

ipcMain.on('todos:delete', (e, id) => {
  const i = state.todos.findIndex((t) => t.id === id)
  if (i < 0) return
  state.todos.splice(i, 1)
  saveNow()
  broadcast(true)
})

ipcMain.handle('usage:summary', async (e, days) => {
  const n = Math.max(1, Math.min(90, Number(days) || 7))
  const list = []
  const now = new Date()
  const anchor = new Date(now.getTime() - dayStartOffset())
  for (let i = n - 1; i >= 0; i--) {
    const d = new Date(anchor.getFullYear(), anchor.getMonth(), anchor.getDate() - i)
    list.push(dateKey(d))
  }
  const dayRows = list.map((key) => {
    const row = state.usage[key] || {}
    const parts = Object.entries(row)
      .map(([id, sec]) => ({ id, seconds: Math.round(sec) }))
      .sort((a, b) => b.seconds - a.seconds)
    const total = parts.reduce((acc, p) => acc + p.seconds, 0)
    return {
      date: key,
      label: key.slice(5),
      total,
      parts: parts.map((p) => ({ ...p, name: appLabel(p.id) })),
    }
  })
  const apps = state.settings.trackedApps.map((a) => ({
    id: a.id,
    name: appLabel(a.id),
    limitMinutes: a.limitEnabled ? Number(a.limitMinutes) || 0 : 0,
    limitEnabled: !!a.limitEnabled,
    seconds: Math.round(list.reduce((acc, key) => acc + ((state.usage[key] || {})[a.id] || 0), 0)),
  }))
  const trackedIds = new Set(state.settings.trackedApps.map((a) => a.id))
  const others = {}
  for (const key of list) {
    for (const [id, sec] of Object.entries(state.usage[key] || {})) {
      if (trackedIds.has(id)) continue
      others[id] = (others[id] || 0) + sec
    }
  }
  const extra = Object.entries(others)
    .map(([id, sec]) => ({ id, name: appLabel(id), seconds: Math.round(sec), limitMinutes: 0 }))
    .sort((a, b) => b.seconds - a.seconds)
    .slice(0, 8)

  const resultApps = [...apps, ...extra].filter((a) => a.seconds > 0 || trackHas(a.id))
  const iconIds = [...new Set([...resultApps.map((a) => a.id), ...dayRows.flatMap((d) => d.parts.map((p) => p.id))])]
  const icons = await iconsForApps(iconIds)

  return {
    days: dayRows,
    apps: resultApps,
    total: dayRows.reduce((acc, d) => acc + d.total, 0),
    icons,
  }
  function trackHas(id) {
    return trackedIds.has(id)
  }
})

ipcMain.handle('current:get', () => ({ name: current.name, title: current.title, idle: current.idle }))

ipcMain.handle('weather:get', async (e, force) => {
  if (!force && weatherCache.data && Date.now() - weatherCache.at < 30 * 60 * 1000) {
    return weatherCache.data
  }
  try {
    const data = await fetchWeather()
    weatherCache = { at: Date.now(), data }
    return data
  } catch (err) {
    if (weatherCache.data) return { ...weatherCache.data, stale: true }
    return { ok: false, city: state.settings.city, icon: '🌐', desc: '暂无法获取', at: Date.now() }
  }
})

ipcMain.handle('weather:city', async (e, city) => {
  const name = String(city || '').trim()
  if (!name) return null
  try {
    const geo = await fetchJson(
      'https://geocoding-api.open-meteo.com/v1/search?name=' +
        encodeURIComponent(name) +
        '&count=1&language=zh&format=json'
    )
    const hit = geo?.results?.[0]
    if (!hit) return null
    state.settings.city = hit.name
    state.settings.latitude = hit.latitude
    state.settings.longitude = hit.longitude
    saveNow()
    weatherCache = { at: 0, data: null }
    const data = await fetchWeather()
    weatherCache = { at: Date.now(), data }
    broadcast()
    return data
  } catch {
    return null
  }
})

ipcMain.handle('apps:running', async () => {
  return new Promise((resolve) => {
    const ps = spawn(
      'powershell.exe',
      [
        '-NoProfile',
        '-NonInteractive',
        '-Command',
        'Get-Process | Where-Object { $_.MainWindowHandle -ne 0 } | Select-Object -ExpandProperty ProcessName -Unique | Sort-Object',
      ],
      { windowsHide: true }
    )
    let out = ''
    ps.stdout.setEncoding('utf8')
    ps.stdout.on('data', (c) => (out += c))
    ps.on('close', async () => {
      const list = out
        .split(/\r?\n/)
        .map((s) => s.trim())
        .filter(Boolean)
        .filter((n) => n.toLowerCase() !== 'electron' && n.toLowerCase() !== 'fishball')
      if (Date.now() - procPathScanAt > 10000) await scanProcessPaths()
      // 过滤系统外壳进程（ApplicationFrameHost、输入法宿主等），只保留真正的应用
      const uniq = [...new Set(list)].filter((name) => {
        const exe = procPathCache.get(name.toLowerCase())
        if (!exe) return false
        const lp = exe.toLowerCase()
        if (lp.startsWith('c:\\windows\\') || lp.includes('\\windowsapps\\')) return false
        return true
      })
      const icons = await iconsForApps(uniq)
      resolve(
        uniq.map((name) => ({
          name,
          label: prettyName(name),
          icon: icons[name.toLowerCase()] || null,
        }))
      )
    })
    ps.on('error', () => resolve([]))
  })
})

ipcMain.handle('apps:installed', async () => {
  try {
    return await getInstalledApps()
  } catch {
    return []
  }
})

ipcMain.handle('notes:pick-pdf', async (e) => {
  const win = BrowserWindow.fromWebContents(e.sender)
  const options = {
    title: '选择要导入的 PDF',
    properties: ['openFile'],
    filters: [{ name: 'PDF', extensions: ['pdf'] }],
  }
  const r = win ? await dialog.showOpenDialog(win, options) : await dialog.showOpenDialog(options)
  if (r.canceled || !r.filePaths[0]) return null
  const file = r.filePaths[0]
  return { name: path.basename(file), base64: fs.readFileSync(file).toString('base64') }
})

ipcMain.handle('notes:import', (e, payload) => {
  const data = payload && typeof payload === 'object' ? payload : {}
  const html = typeof data.html === 'string' ? data.html : ''
  if (!html.trim()) return null
  const now = Date.now()
  const note = {
    id: 'n' + now.toString(36) + Math.random().toString(36).slice(2, 6),
    folderId:
      data.folderId && state.folders.some((f) => f.id === data.folderId) ? data.folderId : 'inbox',
    title: typeof data.title === 'string' ? data.title.slice(0, 60) : '',
    html,
    preview: stripTags(html).slice(0, 90),
    x: null,
    y: null,
    w: NOTE_DEFAULT.w,
    h: NOTE_DEFAULT.h,
    pinned: false,
    createdAt: now,
    updatedAt: now,
  }
  state.notes.push(note)
  saveNow()
  openNoteWindow(note.id)
  broadcast(true)
  return note.id
})

ipcMain.handle('notes:export-pdf', async (e, id, html) => {
  const note = state.notes.find((n) => n.id === id)
  if (!note || typeof html !== 'string') return null
  const win = BrowserWindow.fromWebContents(e.sender)
  const filename = (note.title || '无标题便签')
    .replace(/[<>:"/\\|?*\x00-\x1f]/g, '_')
    .trim()
    .slice(0, 60) || '无标题便签'
  const options = {
    title: '导出 PDF',
    defaultPath: path.join(app.getPath('documents'), `${filename}.pdf`),
    filters: [{ name: 'PDF', extensions: ['pdf'] }],
  }
  const result = win ? await dialog.showSaveDialog(win, options) : await dialog.showSaveDialog(options)
  if (result.canceled || !result.filePath) return null
  try {
    await exportPdf(html, result.filePath)
  } catch (err) {
    console.error('[pdf] export failed', err)
    return null
  }
  return result.filePath
})

ipcMain.handle('dialog:image', async (e) => {
  const win = BrowserWindow.fromWebContents(e.sender)
  const options = {
    title: '选择图片',
    properties: ['openFile'],
    filters: [{ name: '图片', extensions: ['png', 'jpg', 'jpeg', 'gif', 'webp', 'bmp'] }],
  }
  const r = win ? await dialog.showOpenDialog(win, options) : await dialog.showOpenDialog(options)
  if (r.canceled || !r.filePaths[0]) return null
  const file = r.filePaths[0]
  const ext = path.extname(file).slice(1).toLowerCase()
  const mime = ext === 'jpg' ? 'jpeg' : ext
  const b64 = fs.readFileSync(file).toString('base64')
  return `data:image/${mime};base64,${b64}`
})

ipcMain.on('panel:toggle', () => togglePanel())
ipcMain.on('panel:close', () => panelWin && panelWin.hide())
ipcMain.on('panel:resize', (e, h) => {
  if (!panelWin || panelWin.isDestroyed()) return
  const wa = screen.getDisplayMatching(panelWin.getBounds()).workArea
  const height = Math.max(420, Math.min(Math.round(h), wa.height - 40))
  const b = panelWin.getBounds()
  panelExpectedSize = { width: b.width, height }
  panelWin.setBounds({ x: b.x, y: Math.min(b.y, wa.y + wa.height - height - 8), width: b.width, height })
})

// 选择自定义提示音：按提醒类型分别保存，复制到用户数据目录，避免原文件被移动或删除后失效
ipcMain.handle('sound:pick', async (e, kind) => {
  const k = SOUND_KINDS.includes(kind) ? kind : 'usage'
  const win = BrowserWindow.fromWebContents(e.sender)
  const options = {
    title: '选择提示音文件',
    properties: ['openFile'],
    filters: [{ name: '音频文件', extensions: ['mp3', 'wav', 'ogg', 'm4a', 'aac', 'flac'] }],
  }
  try {
    const res = win ? await dialog.showOpenDialog(win, options) : await dialog.showOpenDialog(options)
    if (res.canceled || !res.filePaths[0]) return null
    const src = res.filePaths[0]
    const dir = path.join(app.getPath('userData'), 'sounds')
    fs.mkdirSync(dir, { recursive: true })
    const ext = path.extname(src).toLowerCase() || '.mp3'
    const dest = path.join(dir, `${k}${ext}`)
    fs.copyFileSync(src, dest)
    state.settings.reminderSounds = { ...state.settings.reminderSounds, [k]: { id: 'custom', file: dest } }
    soundSrcCache.delete(k)
    saveNow()
    broadcast(true)
    return { ok: true, name: path.basename(src), path: dest, kind: k }
  } catch {
    return null
  }
})

ipcMain.handle('sound:src', (e, kind) => soundSrcFor(SOUND_KINDS.includes(kind) ? kind : 'usage'))

ipcMain.on('bubble:preview', (e, kind) => {
  if (kind === 'sleep') {
    showBubble({
      kind: 'sleep',
      icon: '🌙',
      title: '该睡觉啦',
      body: `已经 ${state.settings.sleepTime} 了，今天辛苦了，放下手边的事情去休息吧。`,
      sound: 'sleep',
      duration: 9000,
    })
    return
  }
  const first = state.settings.trackedApps[0]
  const seconds = (state.usage[dayKey()] || {})[first ? first.id : ''] || 2400
  showBubble({
    kind: 'usage',
    icon: '⏰',
    title: `${first ? appLabel(first.id) : '示例应用'} 使用提醒`,
    body: `今日已使用 ${fmt(seconds)}，达到设定上限 ${fmt(((first && first.limitMinutes) || 40) * 60)}。`,
    sound: 'usage',
  })
})

// 「我醒了」：只恢复正常外观，今天不再重复提醒
ipcMain.on('sleep:reset', () => {
  state.settings.sleepMode = false
  saveNow()
  broadcast(true)
})

// 「重置状态」：连今日已提醒记录一起清掉，若时间已过会立刻重新提醒一次
ipcMain.on('sleep:rearm', () => {
  state.settings.lastSleepDate = ''
  state.settings.sleepMode = false
  saveNow()
  broadcast(true)
  checkSleep()
})

ipcMain.on('ball:menu', () => {
  if (!ballWin) return
  Menu.buildFromTemplate([
    { label: '打开面板', click: () => togglePanel(true) },
    {
      label: '进入闲置模式（变淡）',
      click: () => {
        if (ballWin && !ballWin.isDestroyed()) ballWin.webContents.send('ball:idle-now')
      },
    },
    {
      label: '睡眠提醒',
      type: 'checkbox',
      checked: !!state.settings.sleepEnabled,
      click: (item) => {
        state.settings.sleepEnabled = item.checked
        if (!item.checked) state.settings.sleepMode = false
        saveNow()
        broadcast(true)
        checkSleep()
      },
    },
    { type: 'separator' },
    { label: '打开数据目录', click: () => require('electron').shell.openPath(app.getPath('userData')) },
    { label: '退出', click: () => app.quit() },
  ]).popup({ window: ballWin })
})

ipcMain.on('app:quit', () => app.quit())
ipcMain.on('app:openData', () => require('electron').shell.openPath(app.getPath('userData')))

// ---------------------------------------------------------------- 开机自启
function applyAutoStart(enabled) {
  try {
    const args = app.isPackaged ? [] : [path.join(__dirname, '..')]
    app.setLoginItemSettings({
      openAtLogin: !!enabled,
      path: process.execPath,
      args,
    })
  } catch (err) {
    console.error('[autostart]', err)
  }
}

// ---------------------------------------------------------------- 系统托盘
let tray = null

function createTray() {
  if (tray) return
  try {
    const candidates = [
      app.isPackaged ? path.join(process.resourcesPath, 'icon.ico') : '',
      path.join(__dirname, 'assets', 'icon.ico'),
      path.join(__dirname, '..', 'build', 'icon.ico'),
    ].filter(Boolean)
    const iconPath = candidates.find((p) => fs.existsSync(p))
    if (!iconPath) return
    tray = new Tray(iconPath)
    tray.setToolTip('鱼球')
    tray.setContextMenu(
      Menu.buildFromTemplate([
        { label: '打开面板', click: () => togglePanel(true) },
        {
          label: '显示悬浮球',
          click: () => {
            if (!ballWin) createBall()
            else {
              ballWin.show()
              ballWin.focus()
            }
          },
        },
        { type: 'separator' },
        { label: '退出鱼球', click: () => app.quit() },
      ])
    )
    tray.on('click', () => togglePanel())
  } catch (err) {
    console.error('[tray] create failed', err)
  }
}

// ---------------------------------------------------------------- 生命周期
const gotLock = app.requestSingleInstanceLock()
if (!gotLock) {
  app.quit()
} else {
  app.on('second-instance', () => togglePanel(true))

  app.whenReady().then(() => {
    // 仅在打包后自动写入开机启动项，避免开发时污染系统启动项
    if (app.isPackaged) applyAutoStart(!!state.settings.autoStart)
    createBall()
    createTray()
    startTracker()
    // 后台预读已安装应用及其图标，方便「添加应用」时直接浏览，也让未运行的已统计应用能显示图标
    setTimeout(() => getInstalledApps().catch(() => {}), 2500)

    // 恢复上次打开的便签
    const reopen = state.notes.filter((n) => n.open).slice(0, 12)
    reopen.forEach((n, i) => setTimeout(() => openNoteWindow(n.id), 900 + i * 160))

    setInterval(checkUsageReminders, 15000)
    setInterval(checkSleep, 20000)
    setInterval(checkTodos, 15000)
    setInterval(() => {
      // 清理过旧数据
      const keys = Object.keys(state.usage).sort()
      if (keys.length > 120) {
        for (const k of keys.slice(0, keys.length - 120)) delete state.usage[k]
      }
    }, 60 * 60 * 1000)

    setTimeout(checkSleep, 3000)
    setTimeout(checkTodos, 4000)
  })

  app.on('before-quit', () => {
    quitting = true
    stopTracker()
    saveNow()
  })

  app.on('window-all-closed', () => {})

  app.on('activate', () => {
    if (!ballWin) createBall()
  })
}
