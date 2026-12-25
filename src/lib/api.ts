import type {
  BubblePayload,
  NoteFull,
  Snapshot,
  SoundKind,
  Summary,
  Weather,
} from '../types'

export interface Api {
  getState(): Promise<Snapshot>
  onState(cb: (s: Snapshot) => void): () => void

  getNote(id: string): Promise<NoteFull | null>
  createNote(folderId?: string): Promise<string>
  updateNote(id: string, patch: Partial<NoteFull>): void
  openNote(id: string): void
  closeNote(id: string): void
  deleteNote(id: string): void
  setNotePinned(id: string, pinned: boolean): void
  noteFolderMenu(id: string): void
  pickImage(): Promise<string | null>
  exportNotePdf(id: string, html: string): Promise<string | null>
  pickPdf(): Promise<{ name: string; base64: string } | null>
  importNote(payload: { title: string; html: string; folderId?: string }): Promise<string | null>

  createFolder(name: string): Promise<string | null>
  deleteFolder(id: string): void

  updateSettings(patch: Record<string, unknown>): void

  addTodo(item: { date: string; time?: string; text: string }): Promise<string | null>
  updateTodo(id: string, patch: Partial<{ date: string; time: string; text: string; done: boolean }>): void
  deleteTodo(id: string): void

  usageSummary(days: number): Promise<Summary>
  currentApp(): Promise<{ name: string; title: string; idle: number }>
  runningApps(): Promise<{ name: string; label: string; icon?: string | null }[]>
  installedApps(): Promise<{ id: string; name: string; icon: string | null }[]>

  getWeather(force?: boolean): Promise<Weather>
  setCity(city: string): Promise<Weather | null>

  togglePanel(): void
  closePanel(): void
  ballDragStart(): void
  ballDragMove(): void
  ballDragEnd(): void
  ballMenu(): void
  setBallIgnore(ignore: boolean): void
  onBallHover(cb: (over: boolean) => void): () => void
  onBallIdleNow(cb: () => void): () => void
  resizeStart(): void
  resizeEnd(): void

  previewBubble(kind: 'usage' | 'sleep'): void
  pickSound(kind: SoundKind): Promise<{ ok: boolean; name: string; path: string; kind: SoundKind } | null>
  getSoundSrc(kind: SoundKind): Promise<string>
  resetSleep(): void
  rearmSleep(): void
  onBubble(cb: (p: BubblePayload) => void): () => void
  dismissBubble(): void

  quit(): void
  openDataFolder(): void
}

declare global {
  interface Window {
    api: Api
  }
}

export const api = window.api
