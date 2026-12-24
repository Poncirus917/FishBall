export interface TrackedApp {
  id: string
  name: string
  limitMinutes: number
  limitEnabled?: boolean
  processes?: string[]
}

export interface Settings {
  city: string
  latitude: number
  longitude: number
  sleepTime: string
  sleepMode: boolean
  lastSleepDate: string
  sleepEnabled: boolean
  dayStart: string
  autoStart: boolean
  darkMode: boolean
  soundEnabled: boolean
  todoHourlySound: boolean
  todoTimeSound: boolean
  ballPos: { x: number; y: number } | null
  ballIdleMinutes: number
  ballIdleOpacity: number
  trackedApps: TrackedApp[]
}

export interface Folder {
  id: string
  name: string
  builtin?: boolean
}

export interface NoteMeta {
  id: string
  folderId: string
  title: string
  preview: string
  updatedAt: number
  createdAt: number
  pinned: boolean
}

export interface NoteFull extends NoteMeta {
  html: string
  x: number | null
  y: number | null
  w: number
  h: number
}

export interface TodoItem {
  id: string
  date: string
  time: string
  text: string
  done: boolean
  notified?: boolean
  createdAt: number
}

export interface ObservedApp {
  name: string
  title: string
  at: number
  label?: string
}

export interface Snapshot {
  settings: Settings
  folders: Folder[]
  notes: NoteMeta[]
  todayUsage: Record<string, number>
  current: { name: string; title: string; idle: number; label?: string }
  observed: Record<string, ObservedApp>
  todos: TodoItem[]
  version: string
}

export interface Weather {
  ok: boolean
  city: string
  temp?: number
  feels?: number
  humidity?: number
  high?: number
  low?: number
  code?: number
  icon: string
  desc: string
  at: number
  stale?: boolean
}

export interface SummaryDay {
  date: string
  label: string
  total: number
  parts: { id: string; name: string; seconds: number }[]
}

export interface SummaryApp {
  id: string
  name: string
  seconds: number
  limitMinutes: number
  limitEnabled?: boolean
}

export interface Summary {
  days: SummaryDay[]
  apps: SummaryApp[]
  total: number
  icons?: Record<string, string | null>
}

export interface BubblePayload {
  kind: 'usage' | 'sleep' | 'todo'
  icon: string
  title: string
  body: string
  sound?: 'linkshell' | 'logout'
  duration?: number
  soundEnabled?: boolean
}
