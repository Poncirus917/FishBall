import { useEffect, useRef, useState, type CSSProperties } from 'react'
import { api } from '../../lib/api'
import { BALL_COLORS, ballColorName } from '../../lib/ball-colors'
import type { Snapshot, SoundKind } from '../../types'

// 内置提示音全部为程序合成，无版权限制
const SOUND_OPTIONS = [
  { id: 'soft-bell', name: '轻柔铃声' },
  { id: 'wind-chime', name: '风铃' },
  { id: 'water-drop', name: '水滴' },
  { id: 'marimba', name: '木琴' },
]

export default function SettingsTab({ snap }: { snap: Snapshot }) {
  const { settings } = snap
  const [city, setCity] = useState(settings.city)
  const [saving, setSaving] = useState(false)
  const [msg, setMsg] = useState('')
  const [picking, setPicking] = useState<SoundKind | null>(null)
  const previewRef = useRef<HTMLAudioElement | null>(null)

  // 试听时先停掉上一段，避免连续点击叠在一起
  const playSound = (src: string) => {
    previewRef.current?.pause()
    const audio = new Audio(src)
    audio.volume = 0.5
    previewRef.current = audio
    audio.play().catch(() => {})
  }

  const soundChoice = (kind: SoundKind) => {
    const c = (settings.reminderSounds || {})[kind]
    return { id: c && c.id ? c.id : 'soft-bell', file: (c && c.file) || '' }
  }

  const playBuiltin = (id: string) => {
    playSound(`./sounds/${id}.wav`)
  }

  const previewKind = async (kind: SoundKind) => {
    const src = await api.getSoundSrc(kind)
    playSound(src)
  }

  // 选「自定义…」时弹文件选择，成功后就试听这一段
  const pickSound = async (kind: SoundKind) => {
    setPicking(kind)
    const res = await api.pickSound(kind)
    setPicking(null)
    if (res && res.ok) previewKind(kind)
  }

  const chooseBuiltin = (kind: SoundKind, id: string) => {
    api.updateSettings({ reminderSounds: { ...settings.reminderSounds, [kind]: { id, file: '' } } })
    playBuiltin(id)
  }

  const soundRows: { kind: SoundKind; label: string; enabled: boolean; set: (v: boolean) => void }[] = [
    {
      kind: 'usage',
      label: '限时提醒音效',
      enabled: settings.usageSound !== false,
      set: (v) => api.updateSettings({ usageSound: v }),
    },
    {
      kind: 'sleep',
      label: '睡眠提醒音效',
      enabled: settings.sleepSound !== false,
      set: (v) => api.updateSettings({ sleepSound: v }),
    },
    {
      kind: 'todoTime',
      label: '待办提前提醒音效',
      enabled: !!settings.todoTimeSound,
      set: (v) => api.updateSettings({ todoTimeSound: v }),
    },
    {
      kind: 'todoHourly',
      label: '待办每小时提醒音效',
      enabled: !!settings.todoHourlySound,
      set: (v) => api.updateSettings({ todoHourlySound: v }),
    },
  ]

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
        {soundRows.map((row) => {
          const choice = soundChoice(row.kind)
          const busy = picking === row.kind
          return (
            <div className="row row--sound" key={row.kind}>
              <span className="row__label">{row.label}</span>
              <select
                className="select-input select-input--sound"
                value={choice.id === 'custom' ? 'custom' : choice.id}
                onChange={(e) => chooseBuiltin(row.kind, e.target.value)}
              >
                {choice.id === 'custom' && (
                  <option value="custom" disabled>
                    自定义音频
                  </option>
                )}
                {SOUND_OPTIONS.map((o) => (
                  <option key={o.id} value={o.id}>
                    {o.name}
                  </option>
                ))}
              </select>
              <button
                className="btn btn--preview"
                title="试听当前铃声"
                aria-label="试听当前铃声"
                onClick={() => previewKind(row.kind)}
              >
                试听
              </button>
              <button
                className="btn btn--preview"
                title="选择自定义音频文件"
                aria-label="选择自定义音频文件"
                disabled={busy}
                onClick={() => pickSound(row.kind)}
              >
                {busy ? '选择中…' : '自定义'}
              </button>
              <label className="switch">
                <input
                  type="checkbox"
                  checked={row.enabled}
                  onChange={(e) => {
                    row.set(e.target.checked)
                    if (e.target.checked) {
                      if (choice.id === 'custom') previewKind(row.kind)
                      else playBuiltin(choice.id)
                    }
                  }}
                />
                <span />
              </label>
            </div>
          )
        })}
        <p className="hint">
          每类提醒的铃声可以单独设置：有具体时间的待办提前 10 分钟提醒（默认有音效），当日仍
          有未完成待办时每小时提醒一次（默认无音效）。点击「自定义」可导入本地 mp3、wav 等文件，
          切换铃声会自动试听。
        </p>
        <p className="hint">内置铃声均由程序合成，不带版权限制，可随应用自由使用。</p>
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
        <div className="row">
          <span className="row__label">悬浮球颜色</span>
          <span className="row__value">{ballColorName(settings.ballColor)}</span>
        </div>
        <div className="ball-swatches">
          {BALL_COLORS.map((c) => (
            <button
              key={c.id}
              className={'ball-swatch' + (settings.ballColor === c.id ? ' is-active' : '')}
              style={{ '--ball-filter': c.filter } as CSSProperties}
              title={c.name}
              aria-label={c.name}
              onClick={() => api.updateSettings({ ballColor: c.id })}
            />
          ))}
        </div>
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
