import { type ReactNode, useState, useEffect } from 'react'
import type { LogEntry, TaskCategory } from '../../shared/types'
import { computeStats, type CategoryStat } from '../stats'
import './StatsView.css'

interface StatsViewProps {
  categories: TaskCategory[]
}

function CategoryBars({ items }: { items: CategoryStat[] }): ReactNode {
  const max = Math.max(1, ...items.map((c) => c.count))
  return (
    <ul className="cat-bars">
      {items.map((c) => (
        <li key={c.id}>
          <span className="cat-bars-label">{c.emoji} {c.name}</span>
          <span className="cat-bars-track">
            <span className="cat-bars-fill" style={{ width: `${(c.count / max) * 100}%` }} />
          </span>
          <span className="cat-bars-value">{c.count} 次</span>
        </li>
      ))}
    </ul>
  )
}

export function StatsView({ categories }: StatsViewProps): ReactNode {
  const [entries, setEntries] = useState<LogEntry[] | null>(null)
  const [now] = useState(() => Date.now())
  const [hover, setHover] = useState<number | null>(null)

  useEffect(() => {
    window.electronAPI.getLog(30).then(setEntries).catch(() => setEntries([]))
  }, [])

  if (!entries) return <div className="stats loading">加载中…</div>

  const stats = computeStats(entries, categories, now)
  const maxDay = Math.max(1, ...stats.days.map((d) => d.count))

  return (
    <div className="stats">
      <div className="tiles">
        <div className="tile">
          <span className="tile-value">{stats.todayCount}</span>
          <span className="tile-label">今天完成（次）</span>
        </div>
        <div className="tile">
          <span className="tile-value">{stats.streak}</span>
          <span className="tile-label">连续打卡（天）</span>
        </div>
        <div className="tile">
          <span className="tile-value">{stats.weekCount}</span>
          <span className="tile-label">最近 7 天（次）</span>
        </div>
      </div>

      <section>
        <h2>最近 7 天</h2>
        <div className="day-chart" role="img" aria-label={stats.days.map((d) => `${d.weekday} ${d.count} 次`).join('，')}>
          {stats.days.map((d, i) => (
            <div
              key={d.date}
              className={`day ${d.isToday ? 'today' : ''} ${hover === i ? 'hover' : ''}`}
              tabIndex={0}
              onMouseEnter={() => setHover(i)}
              onMouseLeave={() => setHover(null)}
              onFocus={() => setHover(i)}
              onBlur={() => setHover(null)}
            >
              {hover === i && (
                <span className="day-tip">{d.label} {d.weekday} · {d.count} 次</span>
              )}
              <span className="day-value">{d.isToday && hover !== i ? d.count : ''}</span>
              <span className="day-bar-area">
                <span className={`day-bar ${d.count === 0 ? 'zero' : ''}`} style={{ height: `${(d.count / maxDay) * 100}%` }} />
              </span>
              <span className="day-label">{d.weekday}</span>
            </div>
          ))}
        </div>
        {stats.weekByCategory.length > 0 && (
          <>
            <h3>按类型</h3>
            <CategoryBars items={stats.weekByCategory} />
          </>
        )}
      </section>

      <section>
        <h2>今天做了什么 {stats.skippedToday > 0 && <span className="count">另外跳过了 {stats.skippedToday} 个</span>}</h2>
        {stats.todayItems.length === 0 ? (
          <p className="empty">今天还没有完成任务。AI 思考的时候，小猫会给你派一个 🐾</p>
        ) : (
          <>
            <div className="chips">
              {stats.todayByCategory.map((c) => (
                <span key={c.id} className="chip">{c.emoji} {c.name} <strong>{c.count}</strong> 次</span>
              ))}
            </div>
            <ul className="done-list">
              {stats.todayItems.map((item) => (
                <li key={item.ts}>
                  <span className="done-time">{item.time}</span>
                  <span className="done-emoji" title={item.name}>{item.emoji}</span>
                  <span className="done-title">{item.title}</span>
                  {item.note && <span className={`done-note ${item.note === '忘了' ? 'forgot' : ''}`}>{item.note}</span>}
                </li>
              ))}
            </ul>
          </>
        )}
      </section>
    </div>
  )
}
