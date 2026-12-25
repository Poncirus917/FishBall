import type { Weather } from '../../types'

export default function WeatherChip({ weather }: { weather: Weather | null }) {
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
