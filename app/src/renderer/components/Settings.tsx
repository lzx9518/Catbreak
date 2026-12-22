import { type ReactNode, useState, useEffect } from 'react'
import type { BreakConfig, Flashcard, TaskCategory } from '../../shared/types'
import { CategoryEditor } from './CategoryEditor'
import { StatsView } from './StatsView'
import { PushSettings } from './PushSettings'
import './Settings.css'

function formatDue(due: number, now: number): string {
  if (!due || due <= now) return '今天'
  const d = new Date(due)
  return `${d.getMonth() + 1}月${d.getDate()}日`
}

export function Settings(): ReactNode {
  const [config, setConfig] = useState<BreakConfig | null>(null)
  const [cards, setCards] = useState<Flashcard[]>([])
  const [justAdded, setJustAdded] = useState<string | null>(null)
  const [newFront, setNewFront] = useState('')
  const [newBack, setNewBack] = useState('')
  const [saved, setSaved] = useState<'idle' | 'dirty' | 'saved'>('idle')
  const [now] = useState(() => Date.now())
  const [tab, setTab] = useState<'settings' | 'stats'>(() => (window.location.hash === '#stats' ? 'stats' : 'settings'))

  useEffect(() => {
    window.electronAPI.getSettings().then((data) => {
      setConfig(data.config)
      setCards(data.cards)
    }).catch(() => {})
  }, [])

  if (!config) return <div className="settings loading">加载中…</div>

  const update = (patch: Partial<BreakConfig>): void => {
    setConfig({ ...config, ...patch })
    setSaved('dirty')
  }
  const updateCards = (next: Flashcard[]): void => {
    setCards(next)
    setSaved('dirty')
  }

  const totalWeight = config.categories.reduce((sum, c) => sum + c.weight, 0)

  const updateCategory = (index: number, next: TaskCategory): void => {
    update({ categories: config.categories.map((c, i) => (i === index ? next : c)) })
  }
  const addCategory = (): void => {
    const id = `custom-${Date.now()}`
    update({ categories: [...config.categories, { id, name: '新任务', emoji: '⭐', kind: 'list', weight: 3, items: [] }] })
    setJustAdded(id)
  }

  const addCard = (): void => {
    if (!newFront.trim()) return
    updateCards([{ id: `card-${Date.now()}`, front: newFront.trim(), back: newBack.trim(), box: 1, due: 0 }, ...cards])
    setNewFront('')
    setNewBack('')
  }

  const save = async (): Promise<void> => {
    await window.electronAPI.saveSettings({ config, cards })
    const fresh = await window.electronAPI.getSettings()
    setConfig(fresh.config)
    setCards(fresh.cards)
    setSaved('saved')
  }

  return (
    <div className="settings">
      <header>
        <h1>🐱 小猫课间</h1>
        <nav className="tabs" role="tablist">
          <button role="tab" aria-selected={tab === 'settings'} className={tab === 'settings' ? 'active' : ''} onClick={() => setTab('settings')}>
            任务设置
          </button>
          <button role="tab" aria-selected={tab === 'stats'} className={tab === 'stats' ? 'active' : ''} onClick={() => setTab('stats')}>
            📊 统计
          </button>
        </nav>
        {tab === 'settings' && <p>AI 思考时，小猫会从这里随机挑一个任务给你。</p>}
      </header>

      {tab === 'stats' ? (
        <StatsView categories={config.categories} />
      ) : (
      <>

      <section>
        <h2>什么时候弹出</h2>
        <label className="inline">
          AI 连续思考
          <input
            type="number"
            min={5}
            max={600}
            value={config.thinkSeconds}
            onChange={(e) => update({ thinkSeconds: Number(e.target.value) })}
          />
          秒后弹一个任务
        </label>
      </section>

      <PushSettings push={config.push} onChange={(push) => update({ push })} />

      <section>
        <h2>任务类型和比例</h2>
        <p className="hint">拖动滑块调整出现的多少，拖到 0 就不再出现。点 ▾ 编辑每一类的内容。</p>
        <div className="cats">
          {config.categories.map((c, i) => (
            <CategoryEditor
              key={c.id}
              category={c}
              percent={totalWeight > 0 ? Math.round((c.weight / totalWeight) * 100) : 0}
              defaultExpanded={c.id === justAdded}
              onChange={(next) => updateCategory(i, next)}
              onDelete={c.kind === 'cards' && !c.deck ? undefined : () => update({ categories: config.categories.filter((_, j) => j !== i) })}
            />
          ))}
        </div>
        <button className="btn add-cat" onClick={addCategory}>＋ 添加任务类型</button>
      </section>

      <section>
        <h2>🧠 复习卡片 <span className="count">{cards.length} 张 · 今天待复习 {cards.filter((c) => !c.due || c.due <= now).length} 张</span></h2>
        <div className="card-form">
          <input placeholder="正面：问题或单词" value={newFront} onChange={(e) => setNewFront(e.target.value)} />
          <textarea placeholder="背面：答案（可以换行）" rows={2} value={newBack} onChange={(e) => setNewBack(e.target.value)} />
          <button className="btn" onClick={addCard} disabled={!newFront.trim()}>添加卡片</button>
        </div>
        <ul className="cards">
          {cards.map((c) => (
            <li key={c.id}>
              <div className="card-text">
                <strong>{c.choices?.length ? '📝 ' : ''}{c.front}</strong>
                {(c.deck || c.source) && <em className="card-meta">{[c.deck, c.source].filter(Boolean).join(' · ')}</em>}
                <span>{c.back}</span>
              </div>
              <span className="due">下次：{formatDue(c.due, now)}</span>
              <button className="icon" aria-label={`删除卡片 ${c.front}`} onClick={() => updateCards(cards.filter((x) => x.id !== c.id))}>×</button>
            </li>
          ))}
        </ul>
      </section>

      <footer>
        <button className="btn ghost" onClick={() => window.electronAPI.testBreak()}>现在来一个试试</button>
        <span className="status">{saved === 'dirty' ? '有改动还没保存' : saved === 'saved' ? '已保存 ✓' : ''}</span>
        <button className="btn primary" onClick={() => { save().catch(() => {}) }} disabled={saved !== 'dirty'}>保存</button>
      </footer>
      </>
      )}
    </div>
  )
}
