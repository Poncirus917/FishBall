'use strict'

const { contextBridge, ipcRenderer } = require('electron')

const invoke = (ch, ...args) => ipcRenderer.invoke(ch, ...args)
const send = (ch, ...args) => ipcRenderer.send(ch, ...args)

function on(channel, cb) {
  const handler = (_e, payload) => cb(payload)
  ipcRenderer.on(channel, handler)
  return () => ipcRenderer.removeListener(channel, handler)
}

contextBridge.exposeInMainWorld('api', {
  // 状态
  getState: () => invoke('state:get'),
  onState: (cb) => on('state:changed', cb),

  // 便签
  getNote: (id) => invoke('notes:get', id),
  createNote: (folderId) => invoke('notes:create', folderId),
  updateNote: (id, patch) => send('notes:update', id, patch),
  openNote: (id) => send('notes:open', id),
  closeNote: (id) => send('notes:close', id),
  deleteNote: (id) => send('notes:delete', id),
  setNotePinned: (id, pinned) => send('notes:pin', id, pinned),
  noteFolderMenu: (id) => send('notes:folderMenu', id),
  pickImage: () => invoke('dialog:image'),
  exportNotePdf: (id, html) => invoke('notes:export-pdf', id, html),
  pickPdf: () => invoke('notes:pick-pdf'),
  importNote: (payload) => invoke('notes:import', payload),

  // 文件夹
  createFolder: (name) => invoke('folders:create', name),
  deleteFolder: (id) => send('folders:delete', id),

  // 设置
  updateSettings: (patch) => send('settings:update', patch),

  // 待办
  addTodo: (item) => invoke('todos:add', item),
  updateTodo: (id, patch) => send('todos:update', id, patch),
  deleteTodo: (id) => send('todos:delete', id),

  // 统计
  usageSummary: (days) => invoke('usage:summary', days),
  currentApp: () => invoke('current:get'),
  runningApps: () => invoke('apps:running'),
  installedApps: () => invoke('apps:installed'),

  // 天气
  getWeather: (force) => invoke('weather:get', force),
  setCity: (city) => invoke('weather:city', city),

  // 窗口
  togglePanel: () => send('panel:toggle'),
  closePanel: () => send('panel:close'),
  ballDragStart: () => send('ball:drag-start'),
  ballDragMove: () => send('ball:drag-move'),
  ballDragEnd: () => send('ball:drag-end'),
  ballMenu: () => send('ball:menu'),
  setBallIgnore: (ignore) => send('ball:set-ignore', ignore),
  onBallHover: (cb) => on('ball:hover', cb),
  onBallIdleNow: (cb) => on('ball:idle-now', cb),
  resizeStart: () => send('win:resize-start'),
  resizeEnd: () => send('win:resize-end'),

  // 提醒
  previewBubble: (kind) => send('bubble:preview', kind),
  pickSound: (kind) => invoke('sound:pick', kind),
  getSoundSrc: (kind) => invoke('sound:src', kind),
  resetSleep: () => send('sleep:reset'),
  rearmSleep: () => send('sleep:rearm'),
  onBubble: (cb) => on('bubble:show', cb),
  dismissBubble: () => send('bubble:dismiss'),

  // 其它
  quit: () => send('app:quit'),
  openDataFolder: () => send('app:openData'),
})
