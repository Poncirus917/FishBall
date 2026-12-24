import { useEffect, useState } from 'react'
import { api } from './api'
import type { Snapshot } from '../types'

export function useSnapshot(): Snapshot | null {
  const [snap, setSnap] = useState<Snapshot | null>(null)
  useEffect(() => {
    let alive = true
    api.getState().then((s) => alive && setSnap(s))
    const off = api.onState((s) => {
      if (alive) setSnap(s)
    })
    return () => {
      alive = false
      off()
    }
  }, [])
  return snap
}

/** 每秒刷新一次的时间戳，用于“当前时间”类展示 */
export function useNow(interval = 1000): Date {
  const [now, setNow] = useState(() => new Date())
  useEffect(() => {
    const t = setInterval(() => setNow(new Date()), interval)
    return () => clearInterval(t)
  }, [interval])
  return now
}
