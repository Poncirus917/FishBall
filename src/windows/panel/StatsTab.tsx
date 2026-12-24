import { useEffect, useMemo, useState } from 'react'
import { api } from '../../lib/api'
import { formatDuration } from '../../lib/format'
import type { Snapshot, Summary, TrackedApp } from '../../types'

const RANGES = [
  { days: 1, label: '今天' },
  { days: 7, label: '近 7 天' },
  { days: 30, label: '近 30 天' },
]

// 每种应用固定一种颜色，柱状图 / 饼图 / 图例保持一致
const PALETTE = [
  '#1658AF',
  '#E8833A',
  '#2FA37A',
  '#C24C7E',
  '#7A5BD6',
  '#E0A800',
  '#2A9DD0',
  '#D4574E',
  '#6E8B3D',
  '#A66A3F',
  '#4B8FE2',
  '#8C5AA8',
  '#D98A9E',
  '#3F8F8F',
]
const OTHER_COLOR = '#b8c5d6'

function AppIcon({
  id,
  name,
  icons,
  color,
}: {
  id: string
  name: string
  icons?: Record<string, string | null>
  color: string
}) {
  const src = icons?.[id]
  if (src) return <img className="app-icon" src={src} alt="" draggable={false} />
  return (
    <span className="app-icon app-icon--fallback" style={{ background: color }}>
      {(name || '?').trim().charAt(0).toUpperCase()}
    </span>
  )
}

function compactDuration(seconds: number) {
  const total = Math.max(0, Math.round(seconds / 60))
  const h = Math.floor(total / 60)
  const m = total % 60
  if (h && m) return `${h}h${m}m`
  if (h) return `${h}h`
  return `${m}m`
}

function AddAppIcon({ name, icon }: { name: string; icon?: string | null }) {
  if (icon) return <img className="app-icon app-icon--list" src={icon} alt="" draggable={false} />
  return (
    <span className="app-icon app-icon--list app-icon--fallback">
      {(name || '?').trim().charAt(0).toUpperCase()}
    </span>
  )
}

export default function StatsTab({ snap }: { snap: Snapshot }) {
  const { settings } = snap
  const [days, setDays] = useState(7)
  const [data, setData] = useState<Summary | null>(null)

  // 应用统计与限时（管理被统计的应用）
  const [adding, setAdding] = useState(false)
  const [keyword, setKeyword] = useState('')
  const [running, setRunning] = useState<{ name: string; label: string; icon?: string | null }[]>([])
  const [installed, setInstalled] = useState<{ id: string; name: string; icon: string | null }[]>([])
  const [loadingInstalled, setLoadingInstalled] = useState(false)

  useEffect(() => {
    if (!adding) return
    let alive = true
    api.runningApps().then((list) => {
      if (alive) setRunning(list)
    })
    setLoadingInstalled(true)
    api
      .installedApps()
      .then((list) => {
        if (alive) setInstalled(list)
      })
      .finally(() => {
        if (alive) setLoadingInstalled(false)
      })
    return () => {
      alive = false
    }
  }, [adding])

  // 已被某个追踪应用覆盖的进程（主进程 id 或关联进程），不再重复出现在候选里
  const covered = new Set<string>()
  const trackedNames = new Set<string>()
  for (const a of settings.trackedApps) {
    covered.add(a.id.toLowerCase())
    if (a.name) trackedNames.add(a.name.trim().toLowerCase())
    for (const p of a.processes || []) covered.add(p.toLowerCase())
  }

  const iconMap = new Map<string, string | null>()
  const installedById = new Map<string, { id: string; name: string; icon: string | null }>()
  for (const r of running) if (r.icon) iconMap.set(r.name.toLowerCase(), r.icon)
  for (const it of installed) {
    installedById.set(it.id.toLowerCase(), it)
    if (it.icon) iconMap.set(it.id.toLowerCase(), it.icon)
  }

  const kw = keyword.trim().toLowerCase()
  const isHiddenProc = (id: string) => id === 'electron' || id === 'fishball'

  // 正在运行 / 最近使用过的应用（优先显示）
  const existing = new Set<string>()
  for (const r of running) existing.add(r.name.toLowerCase())
  for (const o of Object.values(snap.observed)) existing.add(o.name.toLowerCase())

  const runningList: { name: string; label: string; icon: string | null }[] = []
  const seenRunning = new Set<string>()
  for (const r of running) {
    const id = r.name.toLowerCase()
    if (covered.has(id) || isHiddenProc(id) || seenRunning.has(id)) continue
    const label = r.label || r.name
    if (trackedNames.has(label.trim().toLowerCase())) continue
    if (kw && !label.toLowerCase().includes(kw) && !id.includes(kw)) continue
    seenRunning.add(id)
    runningList.push({ name: r.name, label, icon: r.icon || iconMap.get(id) || null })
  }
  for (const o of Object.values(snap.observed)) {
    const id = o.name.toLowerCase()
    const known = installedById.get(id)
    // 最近使用只保留能对应到已安装应用或带友好名称的，避免混入系统/后台进程
    if (!known) continue
    if (covered.has(id) || isHiddenProc(id) || seenRunning.has(id)) continue
    const label = known.name || o.label || o.name
    if (trackedNames.has(label.trim().toLowerCase())) continue
    if (kw && !label.toLowerCase().includes(kw) && !id.includes(kw)) continue
    seenRunning.add(id)
    runningList.push({ name: o.name, label, icon: iconMap.get(id) || null })
  }

  // 已安装应用（来自开始菜单快捷方式，带图标，可滚动浏览）
  const installedList = installed.filter((it) => {
    const id = it.id.toLowerCase()
    if (covered.has(id) || existing.has(id) || isHiddenProc(id)) return false
    if (trackedNames.has(it.name.trim().toLowerCase())) return false
    if (kw && !it.name.toLowerCase().includes(kw) && !id.includes(kw)) return false
    return true
  })

  const currentId = (snap.current.name || '').toLowerCase()
  const currentAddable =
    !!currentId &&
    !covered.has(currentId) &&
    !isHiddenProc(currentId) &&
    !trackedNames.has((snap.current.label || snap.current.name || '').trim().toLowerCase())

  const addApp = (id: string, name: string) => {
    api.updateSettings({
      trackedApps: [
        ...settings.trackedApps,
        { id: id.toLowerCase(), name, limitMinutes: 0, limitEnabled: false },
      ],
    })
    setAdding(false)
    setKeyword('')
  }

  const updateApp = (id: string, patch: Partial<TrackedApp>) => {
    api.updateSettings({
      trackedApps: settings.trackedApps.map((a) => (a.id === id ? { ...a, ...patch } : a)),
    })
  }

  const removeApp = (id: string) => {
    api.updateSettings({ trackedApps: settings.trackedApps.filter((a) => a.id !== id) })
  }

  const usageBucket = useMemo(() => {
    const total = Object.values(snap.todayUsage).reduce((a, b) => a + b, 0)
    return Math.round(total / 60)
  }, [snap.todayUsage])

  const trackedKey = settings.trackedApps.map((a) => a.id).join(',')

  useEffect(() => {
    let alive = true
    api.usageSummary(days).then((d) => {
      if (alive) setData(d)
    })
    return () => {
      alive = false
    }
  }, [days, usageBucket, trackedKey])

  const apps = (data?.apps || []).filter((a) => a.seconds > 0)
  const maxApp = Math.max(1, ...apps.map((a) => a.seconds))
  const maxDay = Math.max(1, ...(data?.days || []).map((d) => d.total))
  const current = snap.current

  // 应用 id → 颜色（先按应用列表顺序，再补充只在每日明细里出现的 id）
  const colorMap = useMemo(() => {
    const map = new Map<string, string>()
    const order: string[] = []
    for (const a of data?.apps || []) if (!order.includes(a.id)) order.push(a.id)
    for (const d of data?.days || []) {
      for (const p of d.parts) if (!order.includes(p.id)) order.push(p.id)
    }
    order.forEach((id, i) => map.set(id, PALETTE[i % PALETTE.length]))
    return map
  }, [data])

  const colorOf = (id: string) => colorMap.get(id) || PALETTE[0]

  // 单日饼图数据：占比最大的几项单独显示，其余合并为「其他」
  const pieSlices = useMemo(() => {
    if (days !== 1) return []
    const parts = (data?.days?.[0]?.parts || []).filter((p) => p.seconds > 0)
    const total = parts.reduce((acc, p) => acc + p.seconds, 0)
    if (!total) return []
    const MAX = 8
    const shown = parts.length > MAX ? parts.slice(0, MAX - 1) : parts
    const rest = parts.slice(shown.length)
    const slices = shown.map((p) => ({
      id: p.id,
      name: p.name,
      seconds: p.seconds,
      color: colorOf(p.id),
    }))
    if (rest.length) {
      const sec = rest.reduce((acc, p) => acc + p.seconds, 0)
      slices.push({ id: '__other__', name: '其他', seconds: sec, color: OTHER_COLOR })
    }
    return slices
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [days, data, colorMap])

  const pieTotal = pieSlices.reduce((acc, s) => acc + s.seconds, 0)

  const legendApps = apps.filter((a) => colorMap.has(a.id))

  return (
    <div className="tabpane">
      <div className="range-row">
        {RANGES.map((r) => (
          <button
            key={r.days}
            className={'seg' + (days === r.days ? ' is-active' : '')}
            onClick={() => setDays(r.days)}
          >
            {r.label}
          </button>
        ))}
      </div>

      <div className="now-row">
        <span className="now-row__dot" />
        <span className="now-row__name">{current.label || current.name || '未在记录中'}</span>
        <span className="now-row__title">{current.title || ''}</span>
      </div>

      <section className="card">
        <div className="card__head">
          <span className="card__title">应用使用时长</span>
          <span className="card__extra">合计 {formatDuration(data?.total || 0)}</span>
        </div>
        {apps.length === 0 ? (
          <div className="empty empty--small">
            <p>还没有统计数据，在下方「应用统计与限时」里添加要统计的应用</p>
          </div>
        ) : (
          <div className="bars">
            {apps.map((a) => {
              const pct = Math.max(2, (a.seconds / maxApp) * 100)
              const over = a.limitMinutes > 0 && a.seconds > a.limitMinutes * 60
              const color = colorOf(a.id)
              return (
                <div className="bar" key={a.id}>
                  <div className="bar__label" title={a.name}>
                    <AppIcon id={a.id} name={a.name} icons={data?.icons} color={color} />
                    <span className="bar__name">{a.name}</span>
                  </div>
                  <div className="bar__track">
                    <div
                      className={'bar__fill' + (over ? ' is-over' : '')}
                      style={{ width: `${pct}%`, background: color }}
                    />
                  </div>
                  <div className={'bar__value' + (over ? ' is-over' : '')}>
                    {formatDuration(a.seconds)}
                  </div>
                </div>
              )
            })}
          </div>
        )}
      </section>

      {days === 1 ? (
        <section className="card">
          <div className="card__head">
            <span className="card__title">今日时长分布</span>
            <span className="card__extra">合计 {formatDuration(pieTotal)}</span>
          </div>
          {pieSlices.length === 0 ? (
            <div className="empty empty--small">
              <p>今天还没有统计数据</p>
            </div>
          ) : (
            <div className="pie">
              <svg className="pie__chart" viewBox="0 0 120 120">
                <circle cx="60" cy="60" r="42" fill="none" stroke="rgba(22, 88, 175, 0.08)" strokeWidth="14" />
                {(() => {
                  const CIRC = 2 * Math.PI * 42
                  let offset = 0
                  return pieSlices.map((s) => {
                    const len = (s.seconds / pieTotal) * CIRC
                    const el = (
                      <circle
                        key={s.id}
                        cx="60"
                        cy="60"
                        r="42"
                        fill="none"
                        stroke={s.color}
                        strokeWidth="14"
                        strokeDasharray={`${len} ${CIRC - len}`}
                        strokeDashoffset={-offset}
                        transform="rotate(-90 60 60)"
                      />
                    )
                    offset += len
                    return el
                  })
                })()}
                <text x="60" y="57" textAnchor="middle" className="pie__centerValue">
                  {compactDuration(pieTotal)}
                </text>
                <text x="60" y="72" textAnchor="middle" className="pie__centerLabel">
                  今日总计
                </text>
              </svg>
              <div className="pie__legend">
                {pieSlices.map((s) => (
                  <div className="pie__item" key={s.id}>
                    {s.id === '__other__' ? (
                      <span className="app-icon app-icon--fallback" style={{ background: s.color }}>
                        他
                      </span>
                    ) : (
                      <AppIcon id={s.id} name={s.name} icons={data?.icons} color={s.color} />
                    )}
                    <span className="pie__name" title={s.name}>
                      {s.name}
                    </span>
                    <span className="pie__val">
                      {formatDuration(s.seconds)} · {Math.round((s.seconds / pieTotal) * 100)}%
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </section>
      ) : (
        <section className="card">
          <div className="card__head">
            <span className="card__title">每日总时长</span>
            <span className="card__extra">{RANGES.find((r) => r.days === days)?.label}</span>
          </div>
          <div className="daily">
            {(data?.days || []).map((d, i) => {
              const h = Math.max(2, (d.total / maxDay) * 100)
              const showLabel = days <= 7 || i % Math.ceil(days / 6) === 0 || i === days - 1
              return (
                <div className="daily__col" key={d.date}>
                  <div className="daily__barwrap" title={`${d.date} · ${formatDuration(d.total)}`}>
                    <div
                      className={'daily__bar' + (d.total > 0 ? '' : ' is-empty')}
                      style={{ height: `${h}%` }}
                    >
                      {d.total > 0 &&
                        d.parts.map((p) => (
                          <div
                            key={p.id}
                            className="daily__seg"
                            style={{
                              height: `${(p.seconds / d.total) * 100}%`,
                              background: colorOf(p.id),
                            }}
                          />
                        ))}
                    </div>
                  </div>
                  <div className="daily__label">{showLabel ? d.label : ''}</div>
                </div>
              )
            })}
          </div>
          <div className="legend legend--apps">
            {legendApps.map((a) => (
              <span className="legend__item" key={a.id}>
                <i className="legend__dot" style={{ background: colorOf(a.id) }} />
                <AppIcon id={a.id} name={a.name} icons={data?.icons} color={colorOf(a.id)} />
                {a.name} · {formatDuration(a.seconds)}
              </span>
            ))}
          </div>
        </section>
      )}

      <section className="card">
        <div className="card__head">
          <span className="card__title">⏰ 应用统计与限时</span>
          <button className="btn btn--mini" onClick={() => setAdding((v) => !v)}>
            {adding ? '收起' : '＋ 添加应用'}
          </button>
        </div>
        <p className="hint">
          添加后默认只统计时长；打开「限时提醒」并设置每日上限，超出后弹气泡（每超出 30 分钟提醒一次，超出 90 分钟后改为每 15 分钟）。
        </p>

        {adding && (
          <div className="add-app">
            {currentAddable && (
              <button
                className="add-app__row add-app__row--current"
                onClick={() => addApp(currentId, snap.current.label || snap.current.name)}
              >
                <AddAppIcon name={snap.current.label || snap.current.name} icon={iconMap.get(currentId)} />
                <span className="add-app__rowMain">
                  <span className="add-app__rowName">
                    ＋ 当前应用：{snap.current.label || snap.current.name}
                  </span>
                  <span className="add-app__rowSub">{snap.current.name}</span>
                </span>
              </button>
            )}
            <input
              className="text-input"
              placeholder="搜索应用（留空显示全部）"
              value={keyword}
              onChange={(e) => setKeyword(e.target.value)}
            />
            <div className="add-app__list">
              {runningList.length > 0 && (
                <>
                  <div className="add-app__section">正在运行 / 最近使用</div>
                  {runningList.map((c) => (
                    <button
                      key={c.name}
                      className="add-app__row"
                      onClick={() => addApp(c.name, c.label)}
                      title={c.name}
                    >
                      <AddAppIcon name={c.label} icon={c.icon} />
                      <span className="add-app__rowMain">
                        <span className="add-app__rowName">{c.label}</span>
                        <span className="add-app__rowSub">{c.name}</span>
                      </span>
                    </button>
                  ))}
                </>
              )}
              <div className="add-app__section">
                已安装应用{installedList.length > 0 ? `（${installedList.length}）` : ''}
              </div>
              {loadingInstalled && installed.length === 0 && (
                <div className="add-app__empty">正在读取已安装应用…</div>
              )}
              {!loadingInstalled && installedList.length === 0 && runningList.length === 0 && (
                <div className="add-app__empty">
                  {installed.length === 0 ? '没有可选的应用' : '没有匹配的应用'}
                </div>
              )}
              {installedList.map((it) => (
                <button
                  key={it.id}
                  className="add-app__row"
                  onClick={() => addApp(it.id, it.name)}
                  title={it.id}
                >
                  <AddAppIcon name={it.name} icon={it.icon} />
                  <span className="add-app__rowMain">
                    <span className="add-app__rowName">{it.name}</span>
                    <span className="add-app__rowSub">{it.id}</span>
                  </span>
                </button>
              ))}
            </div>
          </div>
        )}

        {settings.trackedApps.length === 0 && (
          <div className="empty empty--small">
            <p>还没有添加应用，先添加要统计的应用吧</p>
          </div>
        )}

        <div className="app-list">
          {settings.trackedApps.map((a) => {
            const seconds = snap.todayUsage[a.id] || 0
            const limitOn = !!a.limitEnabled
            const limit = Number(a.limitMinutes) || 0
            const pct = limitOn && limit > 0 ? Math.min(100, (seconds / (limit * 60)) * 100) : 0
            const over = limitOn && limit > 0 && seconds > limit * 60
            const procs = a.processes && a.processes.length ? a.processes : [a.id]
            return (
              <div className="app" key={a.id}>
                <div className="app__head">
                  <span className="app__name">{a.name}</span>
                  <span className={'app__usage' + (over ? ' is-over' : '')}>
                    {formatDuration(seconds)}
                  </span>
                  <button className="app__del" title="移除" onClick={() => removeApp(a.id)}>
                    ×
                  </button>
                </div>
                <div className="app__limit">
                  <span>限时提醒</span>
                  <label className="switch switch--mini">
                    <input
                      type="checkbox"
                      checked={limitOn}
                      onChange={(e) =>
                        updateApp(a.id, {
                          limitEnabled: e.target.checked,
                          limitMinutes: e.target.checked && limit <= 0 ? 60 : limit,
                        })
                      }
                    />
                    <span />
                  </label>
                  {limitOn ? (
                    <>
                      <input
                        className="num-input"
                        type="number"
                        min={1}
                        step={10}
                        value={limit}
                        onChange={(e) =>
                          updateApp(a.id, { limitMinutes: Math.max(1, Number(e.target.value) || 1) })
                        }
                      />
                      <span>分钟/天</span>
                    </>
                  ) : (
                    <span className="app__only">仅统计，不限时</span>
                  )}
                </div>
                <div className="app__procs">
                  <span>统计进程</span>
                  <input
                    key={procs.join(',')}
                    className="text-input text-input--mini"
                    defaultValue={procs.join(', ')}
                    title="多个进程名用逗号分隔，例如微信的 weixin, wechat, wechatappex"
                    onBlur={(e) => {
                      const list = e.target.value
                        .split(/[,，\s]+/)
                        .map((v) => v.trim().toLowerCase())
                        .filter(Boolean)
                      const next = [...new Set(list.length ? list : [a.id])]
                      if (next.join(',') !== procs.join(',')) updateApp(a.id, { processes: next })
                    }}
                  />
                </div>
                {limitOn && limit > 0 && (
                  <div className="app__progress">
                    <div
                      className={'app__progress-fill' + (over ? ' is-over' : '')}
                      style={{ width: `${Math.max(pct, 2)}%` }}
                    />
                  </div>
                )}
              </div>
            )
          })}
        </div>

        {settings.trackedApps.length > 0 && (
          <div className="row row--actions">
            <button className="btn" onClick={() => api.previewBubble('usage')}>
              预览气泡提醒
            </button>
          </div>
        )}
      </section>
    </div>
  )
}
