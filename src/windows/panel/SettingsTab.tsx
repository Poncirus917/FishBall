import { useEffect, useState } from 'react'
import { api } from '../../lib/api'
import type { Snapshot } from '../../types'

export default function SettingsTab({ snap }: { snap: Snapshot }) {
  const { settings } = snap
  const [city, setCity] = useState(settings.city)
  const [saving, setSaving] = useState(false)
  const [msg, setMsg] = useState('')
  const [idleMinutes, setIdleMinutes] = useState(settings.ballIdleMinutes ?? 10)
  const [idleOpacity, setIdleOpacity] = useState(settings.ballIdleOpacity ?? 30)

  useEffect(() => {
    setCity(settings.city)
  }, [settings.city])

  useEffect(() => {
    setIdleMinutes(settings.ballIdleMinutes ?? 10)
  }, [settings.ballIdleMinutes])

  useEffect(() => {
    setIdleOpacity(settings.ballIdleOpacity ?? 30)
  }, [settings.ballIdleOpacity])

  const commitIdleMinutes = (v = idleMinutes) => {
    const val = Math.max(5, Math.min(60, Math.round(Number(v) || 10)))
    setIdleMinutes(val)
    if (val !== settings.ballIdleMinutes) api.updateSettings({ ballIdleMinutes: val })
  }

  const commitIdleOpacity = (v = idleOpacity) => {
    const val = Math.max(10, Math.min(50, Math.round(Number(v) || 30)))
    setIdleOpacity(val)
    if (val !== settings.ballIdleOpacity) api.updateSettings({ ballIdleOpacity: val })
  }

  const saveCity = async () => {
    const name = city.trim()
    if (!name) return
    setSaving(true)
    setMsg('')
    const w = await api.setCity(name)
    setSaving(false)
    setMsg(w ? `已切换到 ${w.city} · ${w.desc} ${w.temp}°` : '没有找到这个城市，换个名字试试')
  }

  return (
    <div className="tabpane">
      <section className="card">
        <div className="card__head">
          <span className="card__title">🌤 天气城市</span>
        </div>
        <div className="row">
          <input
            className="text-input"
            value={city}
            onChange={(e) => setCity(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') saveCity()
            }}
            placeholder="城市名，如：上海"
          />
          <button className="btn btn--mini" onClick={saveCity} disabled={saving}>
            {saving ? '查询中' : '保存'}
          </button>
        </div>
        {msg && <p className="hint">{msg}</p>}
      </section>

      <section className="card">
        <div className="card__head">
          <span className="card__title">⚙️ 常规</span>
        </div>
        <div className="row">
          <span className="row__label">开机自动启动</span>
          <label className="switch">
            <input
              type="checkbox"
              checked={settings.autoStart}
              onChange={(e) => api.updateSettings({ autoStart: e.target.checked })}
            />
            <span />
          </label>
        </div>
        <div className="row">
          <span className="row__label">暗色模式</span>
          <label className="switch">
            <input
              type="checkbox"
              checked={!!settings.darkMode}
              onChange={(e) => api.updateSettings({ darkMode: e.target.checked })}
            />
            <span />
          </label>
        </div>
        <div className="row">
          <span className="row__label">限时与睡眠提醒音效</span>
          <label className="switch">
            <input
              type="checkbox"
              checked={settings.soundEnabled}
              onChange={(e) => api.updateSettings({ soundEnabled: e.target.checked })}
            />
            <span />
          </label>
        </div>
        <div className="row">
          <span className="row__label">待办提前提醒音效</span>
          <label className="switch">
            <input
              type="checkbox"
              checked={!!settings.todoTimeSound}
              onChange={(e) => api.updateSettings({ todoTimeSound: e.target.checked })}
            />
            <span />
          </label>
        </div>
        <div className="row">
          <span className="row__label">待办每小时提醒音效</span>
          <label className="switch">
            <input
              type="checkbox"
              checked={!!settings.todoHourlySound}
              onChange={(e) => api.updateSettings({ todoHourlySound: e.target.checked })}
            />
            <span />
          </label>
        </div>
        <p className="hint">
          有具体时间的待办会提前 10 分钟提醒（默认有音效）；当日还有未完成待办时每小时提醒一次（默认无音效）。
          两个开关互不影响。
        </p>
        <div className="row">
          <span className="row__label">一天从几点开始</span>
          <input
            className="time-input"
            type="time"
            value={settings.dayStart}
            onChange={(e) => api.updateSettings({ dayStart: e.target.value })}
          />
        </div>
        <p className="hint">
          这个时间之前（凌晨）仍算前一天。使用时长统计、每日上限和睡眠提醒的“今天”都按它划分。
        </p>
        <div className="row">
          <span className="row__label">悬浮球闲置变淡</span>
          <span className="row__value">{idleMinutes} 分钟未点击</span>
        </div>
        <input
          className="slider"
          type="range"
          min={5}
          max={60}
          step={1}
          value={idleMinutes}
          onChange={(e) => setIdleMinutes(Number(e.target.value))}
          onPointerUp={(e) => commitIdleMinutes(Number((e.target as HTMLInputElement).value))}
          onKeyUp={(e) => commitIdleMinutes(Number((e.target as HTMLInputElement).value))}
          onBlur={(e) => commitIdleMinutes(Number(e.target.value))}
        />
        <div className="row">
          <span className="row__label">变淡后的不透明度</span>
          <span className="row__value">{idleOpacity}%</span>
        </div>
        <input
          className="slider"
          type="range"
          min={10}
          max={50}
          step={1}
          value={idleOpacity}
          onChange={(e) => setIdleOpacity(Number(e.target.value))}
          onPointerUp={(e) => commitIdleOpacity(Number((e.target as HTMLInputElement).value))}
          onKeyUp={(e) => commitIdleOpacity(Number((e.target as HTMLInputElement).value))}
          onBlur={(e) => commitIdleOpacity(Number(e.target.value))}
        />
        <p className="hint">
          一段时间没有点击悬浮球后自动变为半透明（5–60 分钟，不透明度 10%–50%）；点击或鼠标移到球上会恢复。
        </p>
        <div className="row">
          <span className="row__label">天气来源</span>
          <span className="row__value">Open-Meteo（免注册、免密钥）</span>
        </div>
        <div className="row row--actions">
          <button className="btn btn--ghost" onClick={() => api.openDataFolder()}>
            打开数据目录
          </button>
          <button className="btn btn--ghost is-danger" onClick={() => api.quit()}>
            退出应用
          </button>
        </div>
      </section>

      <p className="footer-note">FocusBall v{snap.version} · 数据保存在本机，无云端上传</p>
    </div>
  )
}
