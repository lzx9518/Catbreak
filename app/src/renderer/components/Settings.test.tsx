import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'
import { Settings } from './Settings'
import type { FullElectronAPI, SettingsData } from '../../shared/types'

const data: SettingsData = {
  config: {
    thinkSeconds: 20,
    categories: [
      { id: 'exercise', name: '动一动', emoji: '🏃', kind: 'list', weight: 4, items: ['深蹲 15 个', '开合跳 20 个'] },
      { id: 'read', name: '读几页', emoji: '📖', kind: 'list', weight: 2, items: ['读 3 页书'], open: { target: '微信读书' } },
      { id: 'card', name: '复习卡片', emoji: '🧠', kind: 'cards', weight: 4, items: [] }
    ],
    push: { provider: 'none', ntfyTopic: '', ntfyServer: '', barkKey: '' },
    agentAppBundleId: 'x',
    codexAppBundleId: 'y'
  },
  cards: [{ id: 'c1', front: 'serendipity', back: '意外的好运', box: 1, due: 0 }]
}

describe('Settings', () => {
  let saveSettings: ReturnType<typeof vi.fn>

  beforeEach(() => {
    saveSettings = vi.fn().mockResolvedValue(undefined)
    window.electronAPI = {
      getSettings: vi.fn().mockResolvedValue(structuredClone(data)),
      saveSettings,
      testBreak: vi.fn()
    } as unknown as FullElectronAPI
  })

  const lastSaved = (): SettingsData => saveSettings.mock.calls[0][0] as SettingsData

  it('shows each type with its share and a summary of its contents', async () => {
    render(<Settings />)
    expect(await screen.findAllByText('40%')).toHaveLength(2)
    expect(screen.getByText('20%')).toBeTruthy()
    expect(screen.getByText(/2 条：深蹲 15 个、开合跳 20 个/)).toBeTruthy()
    expect(screen.getByText(/打开 微信读书/)).toBeTruthy()
  })

  it('edits a type\'s items and share, then saves', async () => {
    render(<Settings />)
    await screen.findByDisplayValue('动一动')

    fireEvent.click(screen.getByLabelText('编辑动一动的内容'))
    fireEvent.change(screen.getByLabelText('给动一动加一条'), { target: { value: '弓步蹲 10 个' } })
    fireEvent.click(screen.getByText('添加'))
    fireEvent.click(screen.getByLabelText('删除 开合跳 20 个'))
    fireEvent.change(screen.getByLabelText('读几页的比例'), { target: { value: '0' } })
    expect(screen.getByText('关闭')).toBeTruthy()

    fireEvent.click(screen.getByText('保存'))
    await waitFor(() => expect(saveSettings).toHaveBeenCalled())
    const cats = lastSaved().config.categories
    expect(cats[0].items).toEqual(['深蹲 15 个', '弓步蹲 10 个'])
    expect(cats[1].weight).toBe(0)
  })

  it('adds a new type with its own items and an app to open', async () => {
    render(<Settings />)
    await screen.findByDisplayValue('动一动')

    fireEvent.click(screen.getByText('＋ 添加任务类型'))
    // A new type opens straight into editing.
    fireEvent.change(screen.getByLabelText('新任务的图标'), { target: { value: '💧' } })
    fireEvent.change(screen.getByDisplayValue('新任务'), { target: { value: '喝水' } })
    expect(screen.getByText(/至少加一条内容/)).toBeTruthy()
    fireEvent.change(screen.getByLabelText('给喝水加一条'), { target: { value: '喝一杯水' } })
    fireEvent.keyDown(screen.getByLabelText('给喝水加一条'), { key: 'Enter' })
    fireEvent.change(screen.getAllByPlaceholderText(/App 名字/).slice(-1)[0], { target: { value: '备忘录' } })

    fireEvent.click(screen.getByText('保存'))
    await waitFor(() => expect(saveSettings).toHaveBeenCalled())
    const added = lastSaved().config.categories[3]
    expect(added).toMatchObject({ name: '喝水', emoji: '💧', kind: 'list', items: ['喝一杯水'], open: { target: '备忘录' } })
  })

  it('deletes a type but never the flashcard type', async () => {
    render(<Settings />)
    await screen.findByDisplayValue('动一动')
    fireEvent.click(screen.getByLabelText('编辑复习卡片的内容'))
    expect(screen.queryByText('删除「复习卡片」这个类型')).toBeNull()

    fireEvent.click(screen.getByLabelText('编辑读几页的内容'))
    fireEvent.click(screen.getByText('删除「读几页」这个类型'))
    fireEvent.click(screen.getByText('保存'))
    await waitFor(() => expect(saveSettings).toHaveBeenCalled())
    expect(lastSaved().config.categories.map((c) => c.id)).toEqual(['exercise', 'card'])
  })

  it('still manages flashcards', async () => {
    render(<Settings />)
    await screen.findByDisplayValue('动一动')
    fireEvent.change(screen.getByPlaceholderText('正面：问题或单词'), { target: { value: 'ubiquitous' } })
    fireEvent.change(screen.getByPlaceholderText('背面：答案（可以换行）'), { target: { value: '无处不在的' } })
    fireEvent.click(screen.getByText('添加卡片'))
    fireEvent.click(screen.getByText('保存'))
    await waitFor(() => expect(saveSettings).toHaveBeenCalled())
    expect(lastSaved().cards.map((c) => c.front)).toEqual(['ubiquitous', 'serendipity'])
  })
})
