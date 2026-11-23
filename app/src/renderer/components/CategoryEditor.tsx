import { type CSSProperties, type ReactNode, useState } from 'react'
import type { TaskCategory } from '../../shared/types'

interface CategoryEditorProps {
  category: TaskCategory
  percent: number
  defaultExpanded?: boolean
  onChange: (category: TaskCategory) => void
  onDelete?: () => void
}

/** One task type in settings: icon, name and share on one row; its contents fold out below. */
export function CategoryEditor({ category, percent, defaultExpanded = false, onChange, onDelete }: CategoryEditorProps): ReactNode {
  const [expanded, setExpanded] = useState(defaultExpanded)
  const [newItem, setNewItem] = useState('')
  const c = category

  const setItems = (items: string[]): void => onChange({ ...c, items })
  const addItem = (): void => {
    const text = newItem.trim()
    if (!text) return
    setItems([...c.items, text])
    setNewItem('')
  }
  const setOpenTarget = (target: string): void => {
    const rest = { ...c }
    delete rest.open
    onChange(target ? { ...rest, open: { ...c.open, target } } : rest)
  }

  const empty = c.kind === 'list' && c.items.length === 0 && !c.open?.target

  return (
    <div className={`cat ${expanded ? 'expanded' : ''}`}>
      <div className="cat-row">
        <input
          className="cat-emoji"
          value={c.emoji}
          maxLength={4}
          aria-label={`${c.name}的图标`}
          onChange={(e) => onChange({ ...c, emoji: e.target.value })}
        />
        <input
          className="cat-name"
          value={c.name}
          aria-label="类型名称"
          onChange={(e) => onChange({ ...c, name: e.target.value })}
        />
        <input
          type="range"
          min={0}
          max={10}
          value={c.weight}
          style={{ '--fill': `${c.weight * 10}%` } as CSSProperties}
          aria-label={`${c.name}的比例`}
          onChange={(e) => onChange({ ...c, weight: Number(e.target.value) })}
        />
        <span className={`weight-pct ${c.weight === 0 ? 'off' : ''}`}>{c.weight === 0 ? '关闭' : `${percent}%`}</span>
        <button
          className="icon expand"
          aria-expanded={expanded}
          aria-label={expanded ? `收起${c.name}` : `编辑${c.name}的内容`}
          onClick={() => setExpanded(!expanded)}
        >
          ▾
        </button>
      </div>
      {!expanded && c.kind === 'list' && (
        <button className="cat-summary" onClick={() => setExpanded(true)}>
          {c.items.length > 0 ? `${c.items.length} 条：${c.items.slice(0, 3).join('、')}${c.items.length > 3 ? '…' : ''}` : '还没有内容，点这里添加'}
          {c.open?.target ? ` · 打开 ${c.open.target}` : ''}
        </button>
      )}

      {expanded && (
        <div className="cat-body">
          {c.kind === 'cards' ? (
            <p className="hint">
              {c.deck ? `只抽「${c.deck}」这门课的卡片（由每日复习任务自动生成）。` : '抽没有归到课程里的卡片，内容在下面「复习卡片」里添加和管理。'}
            </p>
          ) : (
            <>
              <p className="hint">每次随机挑一条显示在卡片上。</p>
              <ul className="list">
                {c.items.map((item, i) => (
                  <li key={i}>
                    <input
                      value={item}
                      aria-label={`${c.name}第 ${i + 1} 条`}
                      onChange={(e) => setItems(c.items.map((x, j) => (j === i ? e.target.value : x)))}
                    />
                    <button className="icon" aria-label={`删除 ${item}`} onClick={() => setItems(c.items.filter((_, j) => j !== i))}>
                      ×
                    </button>
                  </li>
                ))}
              </ul>
              <div className="add-row">
                <input
                  placeholder="加一条，比如：喝一杯水"
                  aria-label={`给${c.name}加一条`}
                  value={newItem}
                  onChange={(e) => setNewItem(e.target.value)}
                  onKeyDown={(e) => { if (e.key === 'Enter') addItem() }}
                />
                <button className="btn" onClick={addItem}>添加</button>
              </div>

              <label className="open-field">
                <span>卡片上的按钮打开（可选）</span>
                <input
                  placeholder="App 名字，比如 微信读书；或者网址 https://…"
                  value={c.open?.target ?? ''}
                  onChange={(e) => setOpenTarget(e.target.value)}
                />
              </label>
              <p className="hint">填了以后，点卡片上的按钮会打开它，小猫自动藏起来；你切回别的程序时再出来。</p>
              {empty && <p className="hint warn">至少加一条内容或填一个要打开的 App，不然保存时这个类型会被去掉。</p>}
            </>
          )}
          {onDelete && (
            <button className="btn danger small" onClick={onDelete}>删除「{c.name}」这个类型</button>
          )}
        </div>
      )}
    </div>
  )
}
