import type { LogEntry, TaskCategory } from '../shared/types'

export interface DayStat {
  /** Local midnight of the day, epoch ms. */
  date: number
  label: string
  weekday: string
  count: number
  isToday: boolean
}

export interface CategoryStat {
  id: string
  name: string
  emoji: string
  count: number
}

export interface DoneItem {
  ts: number
  time: string
  title: string
  emoji: string
  name: string
  /** Extra note for flashcards: 记得 / 忘了. */
  note?: string
}

export interface Stats {
  todayCount: number
  todayByCategory: CategoryStat[]
  todayItems: DoneItem[]
  days: DayStat[]
  weekCount: number
  weekByCategory: CategoryStat[]
  /** Consecutive days, ending today (or yesterday if today has nothing yet), with at least one task done. */
  streak: number
  skippedToday: number
}

const WEEKDAYS = ['周日', '周一', '周二', '周三', '周四', '周五', '周六']

function startOfDay(ts: number): number {
  const d = new Date(ts)
  d.setHours(0, 0, 0, 0)
  return d.getTime()
}

function addDays(dayStart: number, n: number): number {
  const d = new Date(dayStart)
  d.setDate(d.getDate() + n)
  return d.getTime()
}

const isDone = (e: LogEntry): boolean => e.result !== 'skipped'

function byCategory(entries: LogEntry[], categories: TaskCategory[]): CategoryStat[] {
  const counts = new Map<string, number>()
  for (const e of entries) counts.set(e.type, (counts.get(e.type) ?? 0) + 1)
  return [...counts.entries()]
    .map(([id, count]) => {
      const c = categories.find((x) => x.id === id)
      return { id, name: c?.name ?? '已删除的类型', emoji: c?.emoji ?? '•', count }
    })
    .sort((a, b) => b.count - a.count)
}

export function computeStats(entries: LogEntry[], categories: TaskCategory[], now: number = Date.now(), dayCount = 7): Stats {
  const today = startOfDay(now)
  const done = entries.filter(isDone)
  const doneOn = (day: number): LogEntry[] => done.filter((e) => e.ts >= day && e.ts < addDays(day, 1))

  const todayDone = doneOn(today)
  const days: DayStat[] = []
  for (let i = dayCount - 1; i >= 0; i--) {
    const day = addDays(today, -i)
    const d = new Date(day)
    days.push({
      date: day,
      label: `${d.getMonth() + 1}/${d.getDate()}`,
      weekday: i === 0 ? '今天' : WEEKDAYS[d.getDay()],
      count: doneOn(day).length,
      isToday: i === 0
    })
  }

  const weekStart = addDays(today, -(dayCount - 1))
  const weekDone = done.filter((e) => e.ts >= weekStart)

  let streak = 0
  let day = todayDone.length > 0 ? today : addDays(today, -1)
  while (doneOn(day).length > 0) {
    streak++
    day = addDays(day, -1)
  }

  const todayItems: DoneItem[] = todayDone
    .slice()
    .sort((a, b) => b.ts - a.ts)
    .map((e) => {
      const c = categories.find((x) => x.id === e.type)
      const t = new Date(e.ts)
      return {
        ts: e.ts,
        time: `${String(t.getHours()).padStart(2, '0')}:${String(t.getMinutes()).padStart(2, '0')}`,
        title: e.title,
        emoji: c?.emoji ?? '•',
        name: c?.name ?? '已删除的类型',
        ...(e.result === 'remembered' ? { note: '记得' } : e.result === 'forgot' ? { note: '忘了' } : {})
      }
    })

  return {
    todayCount: todayDone.length,
    todayByCategory: byCategory(todayDone, categories),
    todayItems,
    days,
    weekCount: weekDone.length,
    weekByCategory: byCategory(weekDone, categories),
    streak,
    skippedToday: entries.filter((e) => !isDone(e) && e.ts >= today).length
  }
}
