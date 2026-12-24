import { useEffect, useState } from 'react'
import { api } from '../../lib/api'
import type { Weather } from '../../types'

export default function WeatherChip() {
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

  if (!weather) {
    return (
      <div className="weather">
        <div className="weather__icon">·</div>
        <div className="weather__text">
          <div className="weather__temp">--°</div>
          <div className="weather__desc">获取中</div>
        </div>
      </div>
    )
  }

  return (
    <div className="weather" title={`${weather.city} · ${weather.desc}`}>
      <div className="weather__icon">{weather.icon}</div>
      <div className="weather__text">
        <div className="weather__temp">{weather.ok ? `${weather.temp}°` : '--°'}</div>
        <div className="weather__desc">
          {weather.desc}
          {weather.ok && (
            <span className="weather__range">
              {' '}
              {weather.low}~{weather.high}°
            </span>
          )}
        </div>
      </div>
    </div>
  )
}
