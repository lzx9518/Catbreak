import { type ReactNode, useState, useEffect } from 'react'
import type { BreakTask, BreakResult, BreakCallback } from '../../shared/types'
import './BreakPanel.css'

interface BreakPanelProps {
  task: BreakTask | null
  callback: BreakCallback | null
  onFinish: (result: BreakResult) => void
  onNext: () => void
  /** "再来一张": resolves false when nothing of this type is left. */
  onMore?: () => Promise<boolean>
  onClose: () => void
}

const CALLBACK_TEXT: Record<BreakCallback['reason'], string> = {
  done: 'AI 做完啦，回来看看吧',
  waiting: 'AI 在等你确认，快回来',
  error: 'AI 遇到问题了，回来看看'
}

export function BreakPanel({ task, callback, onFinish, onNext, onMore, onClose }: BreakPanelProps): ReactNode {
  const [flipped, setFlipped] = useState(false)
  const [celebrate, setCelebrate] = useState<number | null>(null)
  const [answered, setAnswered] = useState(false)
  const [picked, setPicked] = useState<number | null>(null)
  const [noMore, setNoMore] = useState(false)
  // Cards can be reviewed back to back, so linger longer to offer "再来一张".
  const offerMore = task?.kind === 'cards' && onMore !== undefined
  const leftAfterThis = Math.max(0, (task?.dueCount ?? 0) - 1)
  const quiz = task?.card?.choices?.length && task.card.answerIndex !== undefined ? task.card : null
  const pickedRight = quiz !== null && picked === quiz.answerIndex

  const finish = (result: BreakResult): void => {
    if (answered) return
    setAnswered(true)
    if (task && result !== 'skipped') setCelebrate(task.doneToday + 1)
    onFinish(result)
  }

  // Close by itself shortly after a celebration, unless the agent is calling the user back.
  useEffect(() => {
    if (celebrate === null || callback) return
    const timer = setTimeout(() => {
      setCelebrate(null)
      onClose()
    }, offerMore ? 8000 : 1800)
    return () => clearTimeout(timer)
  }, [celebrate, callback, onClose, offerMore])

  const askMore = (): void => {
    onMore?.().then((ok) => { if (!ok) setNoMore(true) }).catch(() => setNoMore(true))
  }

  if (callback) {
    return (
      <div className="break-panel callback">
        <div className="callback-emoji">🐾</div>
        <div className="callback-title">{CALLBACK_TEXT[callback.reason]}</div>
        <div className="callback-sub">这次思考了 {callback.busySeconds} 秒</div>
        {task && !answered && (
          <div className="callback-pending">
            <span>刚才的「{task.title}」完成了吗？</span>
            <div className="row">
              <button className="btn small primary" onClick={() => finish(task.kind === 'cards' ? 'remembered' : 'done')}>完成了</button>
              <button className="btn small" onClick={() => finish('skipped')}>没做</button>
            </div>
          </div>
        )}
        {celebrate !== null && <div className="callback-sub">今天已完成 {celebrate} 次 🎉</div>}
        <div className="row">
          <button className="btn primary" onClick={() => { window.electronAPI.backToAgent(); onClose() }}>回去看看</button>
          <button className="btn" onClick={onClose}>知道了</button>
        </div>
      </div>
    )
  }

  if (celebrate !== null) {
    return (
      <div className="break-panel celebrate">
        <div className="callback-emoji">🎉</div>
        <div className="callback-title">{noMore ? '这门课今天的卡片复习完啦' : '太棒了！'}</div>
        <div className="callback-sub">今天已完成 {celebrate} 次</div>
        {offerMore && !noMore && (
          <div className="row">
            <button className="btn primary" onClick={askMore}>
              再来一张{leftAfterThis > 0 ? `（还剩 ${leftAfterThis} 张）` : ''}
            </button>
            <button className="btn" onClick={onClose}>休息一下</button>
          </div>
        )}
      </div>
    )
  }

  if (!task) return null

  return (
    <div className="break-panel">
      <div className="break-head">
        <span className="kind">{task.emoji} {task.name}</span>
        <button className="close" onClick={() => { finish('skipped'); onClose() }} aria-label="跳过">×</button>
      </div>

      {quiz ? (
        <div className="quiz">
          <div className="card-front">{quiz.front}</div>
          {quiz.frontZh && <div className="card-zh">{quiz.frontZh}</div>}
          <div className="choices">
            {quiz.choices!.map((choice, i) => (
              <button
                key={i}
                className={`choice ${picked === null ? '' : i === quiz.answerIndex ? 'right' : i === picked ? 'wrong' : 'dim'}`}
                disabled={picked !== null}
                onClick={() => setPicked(i)}
              >
                <span className="choice-letter">{String.fromCharCode(65 + i)}</span>
                {choice}
              </button>
            ))}
          </div>
          {picked !== null && (
            <div className={`quiz-result ${pickedRight ? 'right' : 'wrong'}`}>
              <strong>{pickedRight ? '✓ 答对了' : `✗ 正确答案是 ${String.fromCharCode(65 + quiz.answerIndex!)}`}</strong>
              {quiz.back && <div className="card-back">{quiz.back}</div>}
              {quiz.backZh && <div className="card-back zh">{quiz.backZh}</div>}
            </div>
          )}
          {quiz.source && <div className="card-source">{quiz.deck ? `${quiz.deck} · ` : ''}{quiz.source}</div>}
        </div>
      ) : task.kind === 'cards' && task.card ? (
        <button className={`flashcard ${flipped ? 'flipped' : ''}`} onClick={() => setFlipped(true)}>
          <div className="card-front">{task.card.front}</div>
          {task.card.frontZh && <div className="card-zh">{task.card.frontZh}</div>}
          {flipped ? (
            <>
              <div className="card-back">{task.card.back}</div>
              {task.card.backZh && <div className="card-back zh">{task.card.backZh}</div>}
            </>
          ) : <div className="card-hint">点一下看答案</div>}
          {task.card.source && <div className="card-source">{task.card.deck ? `${task.card.deck} · ` : ''}{task.card.source}</div>}
        </button>
      ) : (
        <div className="break-title">{task.title}</div>
      )}

      <div className="row">
        {task.kind === 'list' && (task.openLabel ? (
          <>
            <button className="btn primary" onClick={() => window.electronAPI.openTaskTarget(task)}>{task.openLabel}</button>
            <button className="btn" onClick={() => finish('done')}>做完了 ✓</button>
            <button className="btn narrow" onClick={onNext}>换一个</button>
          </>
        ) : (
          <>
            <button className="btn primary" onClick={() => finish('done')}>做完了 ✓</button>
            <button className="btn" onClick={onNext}>换一个</button>
          </>
        ))}
        {quiz && (picked === null ? (
          <button className="btn" onClick={onNext}>换一个</button>
        ) : (
          <button className="btn primary" onClick={() => finish(pickedRight ? 'remembered' : 'forgot')}>继续</button>
        ))}
        {task.kind === 'cards' && !quiz && (flipped ? (
          <>
            <button className="btn primary" onClick={() => finish('remembered')}>记得 ✓</button>
            <button className="btn" onClick={() => finish('forgot')}>忘了</button>
          </>
        ) : (
          <button className="btn" onClick={onNext}>换一个</button>
        ))}
      </div>

      <div className="break-foot">
        今天已完成 {task.doneToday} 次{task.kind === 'cards' && task.dueCount ? ` · 待复习 ${task.dueCount} 张` : ''}
      </div>
    </div>
  )
}
