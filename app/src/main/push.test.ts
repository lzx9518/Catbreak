// @vitest-environment node
import { describe, it, expect, vi } from 'vitest'
import { normalizeBarkKey, sendPhonePush } from './push'

const base = { provider: 'none' as const, ntfyTopic: '', ntfyServer: 'https://ntfy.sh', barkKey: '' }

describe('normalizeBarkKey', () => {
  it('keeps a bare key', () => {
    expect(normalizeBarkKey('  aBc123  ')).toBe('aBc123')
  })
  it('pulls the key out of a pasted Bark link', () => {
    expect(normalizeBarkKey('https://api.day.app/aBc123/这里改成你自己的推送内容')).toBe('aBc123')
    expect(normalizeBarkKey('https://api.day.app/aBc123')).toBe('aBc123')
  })
})

describe('sendPhonePush', () => {
  it('posts to the Bark key even when a whole link was pasted', async () => {
    const fetchImpl = vi.fn().mockResolvedValue({ ok: true })
    const ok = await sendPhonePush({ ...base, provider: 'bark', barkKey: 'https://api.day.app/aBc123/test' }, 't', 'b', fetchImpl)
    expect(ok).toBe(true)
    expect(fetchImpl.mock.calls[0][0]).toBe('https://api.day.app/aBc123')
  })
  it('posts to the ntfy topic', async () => {
    const fetchImpl = vi.fn().mockResolvedValue({ ok: true })
    await sendPhonePush({ ...base, provider: 'ntfy', ntfyTopic: 'cat-break-x' }, 't', 'b', fetchImpl)
    expect(fetchImpl.mock.calls[0][0]).toBe('https://ntfy.sh/cat-break-x')
  })
  it('sends nothing and reports false when not set up', async () => {
    const fetchImpl = vi.fn()
    expect(await sendPhonePush({ ...base, provider: 'bark' }, 't', 'b', fetchImpl)).toBe(false)
    expect(fetchImpl).not.toHaveBeenCalled()
  })
  it('reports false when the network fails', async () => {
    const fetchImpl = vi.fn().mockRejectedValue(new Error('offline'))
    expect(await sendPhonePush({ ...base, provider: 'ntfy', ntfyTopic: 'x' }, 't', 'b', fetchImpl)).toBe(false)
  })
})
