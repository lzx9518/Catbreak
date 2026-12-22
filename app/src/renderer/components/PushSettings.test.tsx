import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'
import { useState } from 'react'
import { PushSettings, randomTopic } from './PushSettings'
import type { FullElectronAPI, PushConfig } from '../../shared/types'

const none: PushConfig = { provider: 'none', ntfyTopic: '', ntfyServer: 'https://ntfy.sh', barkKey: '' }

function Harness({ initial, spy }: { initial: PushConfig; spy?: (p: PushConfig) => void }): React.ReactNode {
  const [push, setPush] = useState(initial)
  return <PushSettings push={push} onChange={(p) => { setPush(p); spy?.(p) }} />
}

describe('PushSettings', () => {
  let testPush: ReturnType<typeof vi.fn>

  beforeEach(() => {
    testPush = vi.fn().mockResolvedValue(true)
    window.electronAPI = { testPush } as unknown as FullElectronAPI
  })

  it('makes random, hard-to-guess ntfy topics', () => {
    const a = randomTopic()
    expect(a).toMatch(/^cat-break-[a-z0-9]{10}$/)
    expect(randomTopic()).not.toBe(a)
  })

  it('picking ntfy fills in a random topic to subscribe to', () => {
    const spy = vi.fn()
    render(<Harness initial={none} spy={spy} />)
    fireEvent.click(screen.getByLabelText('ntfy（iPhone / 安卓）'))
    expect(spy.mock.calls[0][0].provider).toBe('ntfy')
    expect(screen.getByText(/^cat-break-/)).toBeTruthy()
  })

  it('test button is off until a Bark key is pasted, then sends with the current values', async () => {
    render(<Harness initial={{ ...none, provider: 'bark' }} />)
    const button = screen.getByRole('button', { name: '发一条试试' }) as HTMLButtonElement
    expect(button.disabled).toBe(true)
    fireEvent.change(screen.getByLabelText('Bark key'), { target: { value: 'aBc123' } })
    fireEvent.click(button)
    await waitFor(() => expect(screen.getByText(/已发出/)).toBeTruthy())
    expect(testPush).toHaveBeenCalledWith(expect.objectContaining({ provider: 'bark', barkKey: 'aBc123' }))
  })

  it('says so when the test fails', async () => {
    testPush.mockResolvedValue(false)
    render(<Harness initial={{ ...none, provider: 'ntfy', ntfyTopic: 'cat-break-x' }} />)
    fireEvent.click(screen.getByRole('button', { name: '发一条试试' }))
    await waitFor(() => expect(screen.getByText(/没发出去/)).toBeTruthy())
  })
})
