import { useMemo, useState } from 'react'
import { api } from '../../lib/api'
import { WEEKDAYS } from '../../lib/format'
import { getChineseDayInfo } from '../../lib/calendar'
import type { Snapshot } from '../../types'

function todayKey(dayStart: string) {
  const [hh, mm] = String(dayStart || '00:00')
    .split(':')
    .map((v) => Number(v) || 0)
  const d = new Date(Date.now() - (hh * 60 + mm) * 60000)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

const pad2 = (n: number) => String(n).padStart(2, '0')
const ymd = (d: Date) => `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`

// 半小时为单位的时间选项，空字符串表示不提醒
const TIME_OPTIONS = [
  '',
  ...Array.from({ length: 48 }, (_, i) => `${pad2(Math.floor(i / 2))}:${i % 2 ? '30' : '00'}`),
]
const WEEK_LABELS = ['一', '二', '三', '四', '五', '六', '日']

export default function AlertsTab({ snap }: { snap: Snapshot }) {
  const { settings } = snap
  const today = todayKey(settings.dayStart)
  const todayCal = ymd(new Date())

  const [selected, setSelected] = useState(todayCal)
  const [viewMonth, setViewMonth] = useState(() => {
    const d = new Date()
    return new Date(d.getFullYear(), d.getMonth(), 1)
  })
  const [text, setText] = useState('')
  const [time, setTime] = useState('')

  const year = viewMonth.getFullYear()
  const month = viewMonth.getMonth()
  const firstWeekday = (new Date(year, month, 1).getDay() + 6) % 7 // 周一为一周第一天
  const daysInMonth = new Date(year, month + 1, 0).getDate()
  const totalCells = Math.ceil((firstWeekday + daysInMonth) / 7) * 7
  const cells = Array.from({ length: totalCells }, (_, i) => {
    const dayNum = i - firstWeekday + 1
    if (dayNum < 1 || dayNum > daysInMonth) return null
    return ymd(new Date(year, month, dayNum))
  })

  const todoMap = useMemo(() => {
    const m = new Map<string, { total: number; done: number }>()
    for (const t of snap.todos || []) {
      const cur = m.get(t.date) || { total: 0, done: 0 }
      cur.total += 1
      if (t.done) cur.done += 1
      m.set(t.date, cur)
    }
    return m
  }, [snap.todos])

  const dayTodos = useMemo(() => {
    return (snap.todos || [])
      .filter((t) => t.date === selected)
      .slice()
      .sort((a, b) => {
        if (a.time && b.time) return a.time.localeCompare(b.time) || a.createdAt - b.createdAt
        if (a.time) return -1
        if (b.time) return 1
        return a.createdAt - b.createdAt
      })
  }, [snap.todos, selected])

  const shiftMonth = (delta: number) => setViewMonth(new Date(year, month + delta, 1))

  const goToday = () => {
    const d = new Date()
    setViewMonth(new Date(d.getFullYear(), d.getMonth(), 1))
    setSelected(ymd(d))
  }

  const addTodo = () => {
    const t = text.trim()
    if (!t) return
    api.addTodo({ date: selected, time, text: t })
    setText('')
  }

  const selDateObj = new Date(`${selected}T00:00:00`)
  const selLabel = `${selDateObj.getMonth() + 1} 月 ${selDateObj.getDate()} 日 ${WEEKDAYS[selDateObj.getDay()]}`

  return (
    <div className="tabpane">
      <section className="card">
        <div className="card__head">
          <span className="card__title">📅 待办日历</span>
          <button className="btn btn--mini" onClick={goToday}>
            回到今天
          </button>
        </div>

        <div className="cal">
          <div className="cal__nav">
            <button className="cal__arrow" title="上个月" onClick={() => shiftMonth(-1)}>
              ‹
            </button>
            <span className="cal__month">
              {year} 年 {month + 1} 月
            </span>
            <button className="cal__arrow" title="下个月" onClick={() => shiftMonth(1)}>
              ›
            </button>
          </div>
          <div className="cal__grid">
            {WEEK_LABELS.map((w) => (
              <span className="cal__week" key={w}>
                {w}
              </span>
            ))}
            {cells.map((date, i) => {
              if (!date) return <span className="cal__blank" key={`b${i}`} />
              const dayNum = Number(date.slice(8))
              const todoInfo = todoMap.get(date)
              const dayInfo = getChineseDayInfo(new Date(`${date}T12:00:00`))
              const cls = [
                'cal__day',
                dayInfo.isRest ? 'is-rest' : 'is-work',
                date === selected ? 'is-selected' : '',
                date === todayCal ? 'is-today' : '',
              ]
                .filter(Boolean)
                .join(' ')
              const title = [date, dayInfo.status, `农历${dayInfo.lunar}`, ...dayInfo.events].join(' · ')
              return (
                <button key={date} className={cls} title={title} onClick={() => setSelected(date)}>
                  <span>{dayNum}</span>
                  {dayInfo.badge && (
                    <i className={`cal__flag cal__flag--${dayInfo.badge === '休' ? 'rest' : 'work'}`}>
                      {dayInfo.badge}
                    </i>
                  )}
                  {todoInfo && <i className={'cal__dot' + (todoInfo.done === todoInfo.total ? ' is-done' : '')} />}
                </button>
              )
            })}
          </div>
        </div>

        <div className="todo-day">
          <div className="todo-day__title">
            {selLabel}
            {selected === todayCal ? ' · 今天' : ''}
          </div>
          <div className="todo-add">
            <input
              className="text-input"
              placeholder="写点当日的待办…"
              value={text}
              onChange={(e) => setText(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') addTodo()
              }}
            />
            <select
              className="text-input todo-add__time"
              value={time}
              onChange={(e) => setTime(e.target.value)}
              title="提醒时间（半小时为单位，可不选）"
            >
              {TIME_OPTIONS.map((t) => (
                <option key={t} value={t}>
                  {t || '不选时间'}
                </option>
              ))}
            </select>
            <button className="btn btn--mini" onClick={addTodo}>
              添加
            </button>
          </div>
          <p className="hint">
            有具体时间的待办会提前 10 分钟弹窗提醒；当日还有未完成待办时每小时弹窗提醒一次。两个提醒的音效可在「设置」里分别开关。日期按自然日计算，与「一天从几点开始」无关。
          </p>
          {dayTodos.length === 0 ? (
            <div className="empty empty--small">
              <p>这一天还没有待办</p>
            </div>
          ) : (
            <div className="todo-list">
              {dayTodos.map((t) => (
                <div className={'todo' + (t.done ? ' is-done' : '')} key={t.id}>
                  <input
                    type="checkbox"
                    className="todo__check"
                    checked={t.done}
                    onChange={(e) => api.updateTodo(t.id, { done: e.target.checked })}
                  />
                  <span className="todo__text">{t.text}</span>
                  {t.time && <span className="todo__time">{t.time}</span>}
                  <button className="todo__del" title="删除" onClick={() => api.deleteTodo(t.id)}>
                    ×
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      </section>

      <section className="card">
        <div className="card__head">
          <span className="card__title">🌙 睡眠提醒</span>
          <label className="switch">
            <input
              type="checkbox"
              checked={settings.sleepEnabled}
              onChange={(e) => api.updateSettings({ sleepEnabled: e.target.checked })}
            />
            <span />
          </label>
        </div>
        <div className="row">
          <span className="row__label">提醒时间</span>
          <input
            className="time-input"
            type="time"
            value={settings.sleepTime}
            onChange={(e) => api.updateSettings({ sleepTime: e.target.value })}
          />
        </div>
        <div className="row">
          <span className="row__label">今日状态</span>
          <span className={'badge' + (settings.lastSleepDate === today ? ' is-done' : '')}>
            {settings.lastSleepDate === today ? '已提醒（不再重复）' : '等待提醒'}
          </span>
        </div>
        <p className="hint">
          到点后播放提示音并弹出气泡，悬浮球会变暗并显示 Zzz；再次点击悬浮球里的「我醒了」即可恢复。
        </p>
        <div className="row row--actions">
          <button className="btn" onClick={() => api.previewBubble('sleep')}>
            预览提醒
          </button>
          <button className="btn btn--ghost" onClick={() => api.rearmSleep()}>
            重置状态
          </button>
        </div>
      </section>
    </div>
  )
}
