import { useEffect, useState } from 'react'
import { api } from './api'
import type { Snapshot, Weather } from '../types'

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

/** 天气：打开面板先拉一次，之后每 20 分钟刷新 */
export function useWeather(): Weather | null {
  const [weather, setWeather] = useState<Weather | null>(null)
  useEffect(() => {
    let alive = true
    const load = () => {
      api.getWeather().then((w) => {
        if (alive) setWeather(w)
      })
    }
    load()
    const timer = setInterval(load, 20 * 60 * 1000)
    return () => {
      alive = false
      clearInterval(timer)
    }
  }, [])
  return weather
}
