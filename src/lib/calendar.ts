import { Lunar } from 'lunar-typescript'

export interface ChineseDayInfo {
  lunar: string
  events: string[]
  isRest: boolean
  badge?: '休' | '班'
  status: string
}

const SOLAR_FESTIVALS: Record<string, string> = {
  '1-1': '元旦',
  '2-14': '情人节',
  '3-8': '妇女节',
  '3-12': '植树节',
  '5-1': '劳动节',
  '5-4': '青年节',
  '6-1': '儿童节',
  '7-1': '建党节',
  '8-1': '建军节',
  '9-10': '教师节',
  '10-1': '国庆节',
  '12-24': '平安夜',
  '12-25': '圣诞节',
}

// 国务院办公厅公布的 2024–2027 年放假调休安排；其余日期按普通工作日/周末处理
const HOLIDAY_RANGES: Array<[string, string, string]> = [
  ['2023-12-30', '2024-01-01', '元旦'],
  ['2024-02-10', '2024-02-17', '春节'],
  ['2024-04-04', '2024-04-06', '清明节'],
  ['2024-05-01', '2024-05-05', '劳动节'],
  ['2024-06-08', '2024-06-10', '端午节'],
  ['2024-09-15', '2024-09-17', '中秋节'],
  ['2024-10-01', '2024-10-07', '国庆节'],
  ['2025-01-01', '2025-01-01', '元旦'],
  ['2025-01-28', '2025-02-04', '春节'],
  ['2025-04-04', '2025-04-06', '清明节'],
  ['2025-05-01', '2025-05-05', '劳动节'],
  ['2025-05-31', '2025-06-02', '端午节'],
  ['2025-10-01', '2025-10-08', '国庆中秋节'],
  ['2026-01-01', '2026-01-03', '元旦'],
  ['2026-02-15', '2026-02-23', '春节'],
  ['2026-04-04', '2026-04-06', '清明节'],
  ['2026-05-01', '2026-05-05', '劳动节'],
  ['2026-06-19', '2026-06-21', '端午节'],
  ['2026-09-25', '2026-09-27', '中秋节'],
  ['2026-10-01', '2026-10-07', '国庆节'],
  ['2027-01-01', '2027-01-03', '元旦'],
  ['2027-02-05', '2027-02-13', '春节'],
  ['2027-04-03', '2027-04-05', '清明节'],
  ['2027-05-01', '2027-05-05', '劳动节'],
  ['2027-06-09', '2027-06-09', '端午节'],
  ['2027-09-15', '2027-09-15', '中秋节'],
  ['2027-10-01', '2027-10-07', '国庆节'],
]

const ADJUSTED_WORKDAYS = new Set([
  '2024-02-04', '2024-02-18', '2024-04-07', '2024-04-28', '2024-05-11', '2024-09-14', '2024-09-29', '2024-10-12',
  '2025-01-26', '2025-02-08', '2025-04-27', '2025-09-28', '2025-10-11',
  '2026-01-04', '2026-02-14', '2026-02-28', '2026-05-09', '2026-09-20', '2026-10-10',
  '2027-01-31', '2027-02-14', '2027-05-08', '2027-09-26', '2027-10-09',
])

function dateKey(date: Date) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`
}

const HOLIDAY_DATES = new Map<string, string>()
for (const [start, end, name] of HOLIDAY_RANGES) {
  const last = new Date(`${end}T12:00:00`).getTime()
  for (let date = new Date(`${start}T12:00:00`); date.getTime() <= last; date.setDate(date.getDate() + 1)) {
    HOLIDAY_DATES.set(dateKey(date), name)
  }
}

const dayInfoCache = new Map<string, ChineseDayInfo>()

export function getChineseDayInfo(date: Date): ChineseDayInfo {
  const key = dateKey(date)
  const cached = dayInfoCache.get(key)
  if (cached) return cached

  const lunar = Lunar.fromDate(date)
  const monthDay = `${date.getMonth() + 1}-${date.getDate()}`
  const events: string[] = []
  const solarTerm = lunar.getJieQi()
  if (solarTerm) events.push(solarTerm)
  if (SOLAR_FESTIVALS[monthDay]) events.push(SOLAR_FESTIVALS[monthDay])
  events.push(...lunar.getFestivals(), ...lunar.getOtherFestivals())

  const holiday = HOLIDAY_DATES.get(key)
  const adjusted = ADJUSTED_WORKDAYS.has(key)
  const isRest = !adjusted && (!!holiday || date.getDay() === 0 || date.getDay() === 6)
  const info: ChineseDayInfo = {
    lunar: `${lunar.getMonthInChinese()}月${lunar.getDayInChinese()}`,
    events: [...new Set(events)],
    isRest,
    badge: adjusted ? '班' : holiday ? '休' : undefined,
    status: adjusted ? '调休上班' : holiday ? `${holiday}放假` : isRest ? '休息日' : '工作日',
  }
  dayInfoCache.set(key, info)
  return info
}
