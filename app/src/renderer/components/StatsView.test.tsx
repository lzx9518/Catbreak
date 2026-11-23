import { describe, it, expect, vi } from 'vitest'
import { render, screen, fireEvent } from '@testing-library/react'
import { StatsView } from './StatsView'
import type { FullElectronAPI, TaskCategory } from '../../shared/types'

const cats: TaskCategory[] = [{ id: 'exercise', name: '动一动', emoji: '🏃', kind: 'list', weight: 4, items: ['深蹲'] }]

describe('StatsView', () => {
  it('shows today\'s totals and what was done', async () => {
    const ts = Date.now()
    window.electronAPI = {
      getLog: vi.fn().mockResolvedValue([
        { ts, type: 'exercise', title: '后踢腿 20 下', result: 'done' },
        { ts: ts - 1, type: 'exercise', title: '深蹲', result: 'skipped' }
      ])
    } as unknown as FullElectronAPI
    render(<StatsView categories={cats} />)
    expect(await screen.findByText('后踢腿 20 下')).toBeTruthy()
    expect(screen.getByText('今天完成（次）').previousSibling?.textContent).toBe('1')
    expect(screen.getByText('另外跳过了 1 个')).toBeTruthy()
    expect(window.electronAPI.getLog).toHaveBeenCalledWith(30)
    // hovering a day shows its count
    fireEvent.mouseEnter(screen.getByText('今天').parentElement!)
    expect(screen.getByText(/今天 · 1 次/)).toBeTruthy()
  })

  it('has a friendly empty state', async () => {
    window.electronAPI = { getLog: vi.fn().mockResolvedValue([]) } as unknown as FullElectronAPI
    render(<StatsView categories={cats} />)
    expect(await screen.findByText(/今天还没有完成任务/)).toBeTruthy()
  })
})
