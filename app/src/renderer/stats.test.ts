import { describe, it, expect } from 'vitest'
import { computeStats } from './stats'
import type { LogEntry, TaskCategory } from '../shared/types'

const cats: TaskCategory[] = [
  { id: 'exercise', name: '动一动', emoji: '🏃', kind: 'list', weight: 4, items: ['深蹲'] },
  { id: 'card', name: '复习卡片', emoji: '🧠', kind: 'cards', weight: 4, items: [] }
]

// Sun 25 Oct 2026, 15:00 local time
const now = new Date(2026, 9, 25, 15, 0).getTime()
const at = (daysAgo: number, h: number, m = 0): number => new Date(2026, 9, 25 - daysAgo, h, m).getTime()
const e = (ts: number, type: string, title: string, result: LogEntry['result']): LogEntry => ({ ts, type, title, result })

describe('computeStats', () => {
  const log: LogEntry[] = [
    e(at(3, 10), 'exercise', '深蹲', 'done'),
    e(at(1, 9), 'exercise', '深蹲', 'done'),
    e(at(1, 22), 'card', 'serendipity', 'remembered'),
    e(at(0, 9, 5), 'exercise', '后踢腿 20 下', 'done'),
    e(at(0, 11, 30), 'card', 'ubiquitous', 'forgot'),
    e(at(0, 12), 'exercise', '开合跳', 'skipped'),
    e(at(0, 13), 'old-type', '喝水', 'done')
  ]
  const s = computeStats(log, cats, now)

  it('counts today\'s completed tasks, not skips', () => {
    expect(s.todayCount).toBe(3)
    expect(s.skippedToday).toBe(1)
  })

  it('lists today\'s items newest first with time and card result', () => {
    expect(s.todayItems.map((i) => [i.time, i.title, i.note])).toEqual([
      ['13:00', '喝水', undefined],
      ['11:30', 'ubiquitous', '忘了'],
      ['09:05', '后踢腿 20 下', undefined]
    ])
    expect(s.todayItems[0].name).toBe('已删除的类型')
  })

  it('breaks today down by type', () => {
    expect(s.todayByCategory.map((c) => [c.name, c.count])).toEqual([
      ['动一动', 1],
      ['复习卡片', 1],
      ['已删除的类型', 1]
    ])
  })

  it('builds 7 days ending today', () => {
    expect(s.days).toHaveLength(7)
    expect(s.days.map((d) => d.count)).toEqual([0, 0, 0, 1, 0, 2, 3])
    expect(s.days[6]).toMatchObject({ weekday: '今天', isToday: true, label: '10/25' })
    expect(s.days[5].weekday).toBe('周六')
    expect(s.weekCount).toBe(6)
  })

  it('counts the streak of days with something done', () => {
    // today and yesterday; 2 days ago is empty
    expect(s.streak).toBe(2)
    // if today has nothing yet, the streak still counts up to yesterday
    expect(computeStats(log.filter((x) => x.ts < at(0, 0)), cats, now).streak).toBe(1)
    expect(computeStats([], cats, now).streak).toBe(0)
  })
})
