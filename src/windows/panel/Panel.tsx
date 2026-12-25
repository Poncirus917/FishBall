import { useEffect, useState } from 'react'
import { api } from '../../lib/api'
import { useNow, useSnapshot, useWeather } from '../../lib/hooks'
import { formatDuration, WEEKDAYS } from '../../lib/format'
import { getChineseDayInfo } from '../../lib/calendar'
import AlertsTab from './AlertsTab'
import NotesTab from './NotesTab'
import SettingsTab from './SettingsTab'
import StatsTab from './StatsTab'
import WeatherChip from './WeatherChip'

type Tab = 'notes' | 'stats' | 'alerts' | 'settings'

const TABS: { key: Tab; label: string; icon: string }[] = [
  { key: 'notes', label: '便签', icon: '📝' },
  { key: 'stats', label: '统计', icon: '📊' },
  { key: 'alerts', label: '提醒', icon: '⏰' },
  { key: 'settings', label: '设置', icon: '⚙️' },
]

export default function Panel() {
  const snap = useSnapshot()
  const now = useNow(1000)
  const weather = useWeather()
  const [tab, setTab] = useState<Tab>('notes')

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') api.closePanel()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  if (!snap) return <div className="panel" />

  const todayTotal = Object.values(snap.todayUsage).reduce((a, b) => a + b, 0)
  const dayInfo = getChineseDayInfo(now)

  return (
    <div className={'panel' + (snap.settings.darkMode ? ' theme-dark' : '')}>
      <header className="panel__head" title="拖动移动面板">
        <div className="head__left">
          <div className="head__date">
            {now.getMonth() + 1} 月 {now.getDate()} 日
            <span className="head__week">{WEEKDAYS[now.getDay()]}</span>
          </div>
          <div className="head__lunar">
            农历 {dayInfo.lunar}
            {dayInfo.events.length > 0 && <span className="head__occasion">· {dayInfo.events.join(' · ')}</span>}
          </div>
          <div className="head__sub">
            {String(now.getHours()).padStart(2, '0')}:{String(now.getMinutes()).padStart(2, '0')}
            <span className="dot" />
            今日已记录 {todayTotal > 0 ? formatDuration(todayTotal) : '—'}
          </div>
        </div>
        <WeatherChip weather={weather} />
        <button className="head__close" title="关闭面板" onClick={() => api.closePanel()}>
          ✕
        </button>
      </header>

      {weather?.alerts && weather.alerts.length > 0 && (
        <div className="weather-alerts">
          {weather.alerts.map((a) => (
            <span key={`${a.day}-${a.kind}`} className={'weather-alert weather-alert--' + a.kind}>
              <span className="weather-alert__icon">{a.icon}</span>
              {a.text}
            </span>
          ))}
        </div>
      )}

      {snap.settings.sleepMode && (
        <div className="sleep-banner">
          <span>🌙 已进入睡眠提醒状态</span>
          <button onClick={() => api.resetSleep()}>我醒了</button>
        </div>
      )}

      <nav className="tabs">
        {TABS.map((t) => (
          <button
            key={t.key}
            className={'tab' + (tab === t.key ? ' is-active' : '')}
            onClick={() => setTab(t.key)}
          >
            <span>{t.icon}</span>
            {t.label}
          </button>
        ))}
      </nav>

      <main className="panel__body">
        {tab === 'notes' && <NotesTab snap={snap} />}
        {tab === 'stats' && <StatsTab snap={snap} />}
        {tab === 'alerts' && <AlertsTab snap={snap} />}
        {tab === 'settings' && <SettingsTab snap={snap} />}
      </main>
    </div>
  )
}
