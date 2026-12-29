import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent } from '@testing-library/react'
import { BreakPanel } from './BreakPanel'
import type { BreakTask, FullElectronAPI } from '../../shared/types'

const exercise: BreakTask = { type: 'exercise', kind: 'list', name: '动一动', emoji: '🏃', id: '1', title: '后踢腿 20 下', doneToday: 2 }
const card: BreakTask = {
  type: 'card',
  kind: 'cards',
  name: '复习卡片',
  emoji: '🧠',
  id: '2',
  title: '复习一张卡片',
  card: { id: 'c1', front: 'serendipity', back: '意外的好运', box: 1, due: 0 },
  dueCount: 3,
  doneToday: 0
}

function renderPanel(props: Partial<Parameters<typeof BreakPanel>[0]> = {}) {
  const handlers = { onFinish: vi.fn(), onNext: vi.fn(), onClose: vi.fn() }
  render(<BreakPanel task={exercise} callback={null} {...handlers} {...props} />)
  return handlers
}

describe('BreakPanel', () => {
  beforeEach(() => {
    window.electronAPI = { openTaskTarget: vi.fn(), backToAgent: vi.fn() } as unknown as FullElectronAPI
  })

  it('finishes an exercise and celebrates', () => {
    const { onFinish } = renderPanel()
    expect(screen.getByText('后踢腿 20 下')).toBeTruthy()
    fireEvent.click(screen.getByText('做完了 ✓'))
    expect(onFinish).toHaveBeenCalledWith('done')
    expect(screen.getByText('今天已完成 3 次')).toBeTruthy()
  })

  it('skipping with × records a skip and closes', () => {
    const { onFinish, onClose } = renderPanel()
    fireEvent.click(screen.getByLabelText('跳过'))
    expect(onFinish).toHaveBeenCalledWith('skipped')
    expect(onClose).toHaveBeenCalled()
  })

  it('flips a card before asking remembered / forgot', () => {
    const { onFinish } = renderPanel({ task: card })
    expect(screen.queryByText('记得 ✓')).toBeNull()
    fireEvent.click(screen.getByText('serendipity'))
    expect(screen.getByText('意外的好运')).toBeTruthy()
    fireEvent.click(screen.getByText('忘了'))
    expect(onFinish).toHaveBeenCalledWith('forgot')
  })

  it('shows the type name and opens the app for types that have one', () => {
    const task: BreakTask = { type: 'read', kind: 'list', name: '读几页', emoji: '📖', openLabel: '打开微信读书', id: '3', title: '读 3 页书', doneToday: 0 }
    renderPanel({ task })
    expect(screen.getByText('📖 读几页')).toBeTruthy()
    fireEvent.click(screen.getByText('打开微信读书'))
    expect(window.electronAPI.openTaskTarget).toHaveBeenCalledWith(task)
  })

  it('lets you swap a task that opens an app for another one', () => {
    const task: BreakTask = { type: 'read', kind: 'list', name: '读几页', emoji: '📖', openLabel: '打开微信读书', id: '3', title: '读 3 页书', doneToday: 0 }
    const { onNext } = renderPanel({ task })
    fireEvent.click(screen.getByText('换一个'))
    expect(onNext).toHaveBeenCalled()
  })

  it('calls the user back and asks about the open task once', () => {
    const { onFinish, onClose } = renderPanel({ callback: { reason: 'done', busySeconds: 42, source: 'claude-code' } })
    expect(screen.getByText('AI 做完啦，回来看看吧')).toBeTruthy()
    expect(screen.getByText('这次思考了 42 秒')).toBeTruthy()
    fireEvent.click(screen.getByText('完成了'))
    expect(onFinish).toHaveBeenCalledWith('done')
    expect(screen.queryByText('完成了')).toBeNull()
    fireEvent.click(screen.getByText('回去看看'))
    expect(window.electronAPI.backToAgent).toHaveBeenCalledWith('claude-code')
    expect(onClose).toHaveBeenCalled()
  })

  it('runs a multiple-choice quiz and records whether it was right', () => {
    const quiz: BreakTask = {
      type: 'c51', kind: 'cards', name: 'COURSE-A', emoji: '🤖', id: '9', title: '小测验', doneToday: 0,
      card: { id: 'q', front: 'Linear regression minimises?', back: 'Squared error, i.e. Gaussian MLE.', box: 1, due: 0, deck: 'COURSE-A', source: 'L2 · p.8', choices: ['Hinge', 'Squared error'], answerIndex: 1 }
    }
    const { onFinish } = renderPanel({ task: quiz })
    expect(screen.getByText('COURSE-A · L2 · p.8')).toBeTruthy()
    fireEvent.click(screen.getByText('Hinge'))
    expect(screen.getByText('✗ 正确答案是 B')).toBeTruthy()
    expect(screen.getByText('Squared error, i.e. Gaussian MLE.')).toBeTruthy()
    // can't change the answer afterwards
    fireEvent.click(screen.getByText('Squared error'))
    expect(screen.queryByText('✓ 答对了')).toBeNull()
    fireEvent.click(screen.getByText('继续'))
    expect(onFinish).toHaveBeenCalledWith('forgot')
  })

  it('shows the English first and the Chinese under it on bilingual cards', () => {
    const task: BreakTask = {
      ...card,
      card: { id: 'b', front: 'What is overfitting?', frontZh: '什么是过拟合？', back: 'Low training error but high test error.', backZh: '训练误差低、测试误差高。', box: 1, due: 0 }
    }
    renderPanel({ task })
    expect(screen.getByText('什么是过拟合？')).toBeTruthy()
    expect(screen.queryByText('训练误差低、测试误差高。')).toBeNull()
    fireEvent.click(screen.getByText('What is overfitting?'))
    expect(screen.getByText('Low training error but high test error.')).toBeTruthy()
    expect(screen.getByText('训练误差低、测试误差高。')).toBeTruthy()
  })

  it('offers 再来一张 after a card and says when the course is done for today', async () => {
    const onMore = vi.fn().mockResolvedValueOnce(false)
    const handlers = { onFinish: vi.fn(), onNext: vi.fn(), onClose: vi.fn() }
    render(<BreakPanel task={card} callback={null} onMore={onMore} {...handlers} />)
    fireEvent.click(screen.getByText('serendipity'))
    fireEvent.click(screen.getByText('记得 ✓'))
    fireEvent.click(screen.getByText('再来一张（还剩 2 张）'))
    expect(onMore).toHaveBeenCalled()
    expect(await screen.findByText('这门课今天的卡片复习完啦')).toBeTruthy()
    expect(screen.queryByText(/再来一张/)).toBeNull()
  })

  it('does not offer 再来一张 for exercises', () => {
    const handlers = { onFinish: vi.fn(), onNext: vi.fn(), onClose: vi.fn() }
    render(<BreakPanel task={exercise} callback={null} onMore={vi.fn()} {...handlers} />)
    fireEvent.click(screen.getByText('做完了 ✓'))
    expect(screen.queryByText(/再来一张/)).toBeNull()
  })
})
