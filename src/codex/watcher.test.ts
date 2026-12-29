// @vitest-environment node
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import type { CodexRolloutEntry } from './types'

vi.mock('../lib/status-writer', () => ({
  writeStatus: vi.fn().mockResolvedValue(undefined),
  writeSessionStatus: vi.fn().mockResolvedValue(undefined),
  writeUsage: vi.fn().mockResolvedValue(undefined),
  sessionIdFromPath: vi.fn((path: string) => `sid-${path.split('/').pop()}`)
}))

vi.mock('./session-watcher', () => ({ watchSessions: vi.fn() }))

import { createEventHandler, APPROVAL_GRACE_MS } from './watcher'
import { writeStatus, writeSessionStatus, writeUsage } from '../lib/status-writer'

const mockedWriteStatus = vi.mocked(writeStatus)
const mockedWriteSessionStatus = vi.mocked(writeSessionStatus)
const mockedWriteUsage = vi.mocked(writeUsage)

function entry(type: string, payload: Record<string, unknown>): CodexRolloutEntry {
  return {
    timestamp: '2026-02-15T13:00:00.000Z',
    type: type as CodexRolloutEntry['type'],
    payload: payload as CodexRolloutEntry['payload']
  }
}

beforeEach(() => {
  vi.clearAllMocks()
})

describe('createEventHandler', () => {
  it('writes to both sessions.json and status.json', () => {
    const handle = createEventHandler()
    handle(entry('event_msg', { type: 'task_started', turn_id: 't1' }), '/sessions/rollout-a.jsonl')

    expect(mockedWriteSessionStatus).toHaveBeenCalledWith(
      'sid-rollout-a.jsonl', 'codex', 'thinking', '思考中…', undefined
    )
    expect(mockedWriteStatus).toHaveBeenCalledWith('thinking', '思考中…', null)
  })

  it('derives sessionId from sessionFile path', () => {
    const handle = createEventHandler()
    handle(entry('session_meta', { id: 'abc', timestamp: '', cwd: '/', cli_version: '1.0' }), '/sessions/rollout-a.jsonl')
    handle(entry('session_meta', { id: 'def', timestamp: '', cwd: '/', cli_version: '1.0' }), '/sessions/rollout-b.jsonl')

    expect(mockedWriteSessionStatus).toHaveBeenCalledWith(
      'sid-rollout-a.jsonl', 'codex', 'idle', '开工啦！', undefined
    )
    expect(mockedWriteSessionStatus).toHaveBeenCalledWith(
      'sid-rollout-b.jsonl', 'codex', 'idle', '开工啦！', undefined
    )
  })

  it('tracks usage per session independently', () => {
    const handle = createEventHandler()
    const fileA = '/sessions/rollout-a.jsonl'
    const fileB = '/sessions/rollout-b.jsonl'

    // Session A gets usage
    handle(entry('event_msg', {
      type: 'token_count',
      info: { total_token_usage: { input_tokens: 100, output_tokens: 50, total_tokens: 150 } }
    }), fileA)

    // Session B gets different usage
    handle(entry('event_msg', {
      type: 'token_count',
      info: { total_token_usage: { input_tokens: 200, output_tokens: 80, total_tokens: 280 } }
    }), fileB)

    // Session A sends a status event — should use session A's usage
    handle(entry('event_msg', { type: 'task_started', turn_id: 't1' }), fileA)
    expect(mockedWriteSessionStatus).toHaveBeenLastCalledWith(
      'sid-rollout-a.jsonl', 'codex', 'thinking', '思考中…', { context: 100, output: 50 }
    )

    // Session B sends a status event — should use session B's usage
    handle(entry('event_msg', { type: 'task_started', turn_id: 't2' }), fileB)
    expect(mockedWriteSessionStatus).toHaveBeenLastCalledWith(
      'sid-rollout-b.jsonl', 'codex', 'thinking', '思考中…', { context: 200, output: 80 }
    )
  })

  it('clears usage on session_meta for that session only', () => {
    const handle = createEventHandler()
    const fileA = '/sessions/rollout-a.jsonl'
    const fileB = '/sessions/rollout-b.jsonl'

    // Both sessions get usage
    handle(entry('event_msg', {
      type: 'token_count',
      info: { total_token_usage: { input_tokens: 100, output_tokens: 50, total_tokens: 150 } }
    }), fileA)
    handle(entry('event_msg', {
      type: 'token_count',
      info: { total_token_usage: { input_tokens: 200, output_tokens: 80, total_tokens: 280 } }
    }), fileB)

    // Session A restarts — clear A's usage only
    handle(entry('session_meta', { id: 'new', timestamp: '', cwd: '/', cli_version: '1.0' }), fileA)

    // Session A event should have no usage
    vi.clearAllMocks()
    handle(entry('event_msg', { type: 'task_started', turn_id: 't1' }), fileA)
    expect(mockedWriteSessionStatus).toHaveBeenCalledWith(
      'sid-rollout-a.jsonl', 'codex', 'thinking', '思考中…', undefined
    )

    // Session B event should still have its usage
    handle(entry('event_msg', { type: 'task_started', turn_id: 't2' }), fileB)
    expect(mockedWriteSessionStatus).toHaveBeenCalledWith(
      'sid-rollout-b.jsonl', 'codex', 'thinking', '思考中…', { context: 200, output: 80 }
    )
  })

  it('keeps a finished session as done so the app can call the user back', () => {
    const handle = createEventHandler()
    handle(entry('event_msg', { type: 'task_complete', turn_id: 't1' }), '/sessions/rollout-a.jsonl')
    expect(mockedWriteSessionStatus.mock.calls.map((c) => c[2])).toEqual(['done'])
  })

  describe('permission requests', () => {
    const ask = entry('response_item', { type: 'custom_tool_call', name: 'exec', call_id: 'c', input: '{sandbox_permissions:"require_escalated"}' })
    const answer = entry('response_item', { type: 'custom_tool_call_output', call_id: 'c', output: '' })
    const states = (): string[] => mockedWriteSessionStatus.mock.calls.map((c) => c[2])
    beforeEach(() => { vi.useFakeTimers() })
    afterEach(() => { vi.useRealTimers() })

    it('reports waiting only when the command has not returned for a while', () => {
      const handle = createEventHandler()
      handle(ask, '/sessions/rollout-a.jsonl')
      expect(states()).toEqual(['working'])
      vi.advanceTimersByTime(APPROVAL_GRACE_MS)
      expect(states()).toEqual(['working', 'waiting'])
      handle(answer, '/sessions/rollout-a.jsonl')
      expect(states()).toEqual(['working', 'waiting', 'thinking'])
    })

    it('stays quiet when a saved rule already allows the command', () => {
      const handle = createEventHandler()
      handle(ask, '/sessions/rollout-a.jsonl')
      vi.advanceTimersByTime(3_000)
      handle(answer, '/sessions/rollout-a.jsonl')
      vi.advanceTimersByTime(60_000)
      expect(states()).toEqual(['working', 'thinking'])
    })
  })

  it('writes usage.json when token_count carries rate_limits', () => {
    const handle = createEventHandler()
    handle(entry('event_msg', {
      type: 'token_count',
      info: null,
      rate_limits: {
        primary: { used_percent: 12.5, window_minutes: 300, resets_at: 1_800_000_000 },
        secondary: { used_percent: 40, window_minutes: 10_080, resets_at: 1_800_500_000 }
      }
    }), '/sessions/rollout-a.jsonl')

    expect(mockedWriteUsage).toHaveBeenCalledTimes(1)
    expect(mockedWriteUsage).toHaveBeenCalledWith(expect.objectContaining({
      source: 'codex',
      usedPercentage: 12.5,
      resetsAt: 1_800_000_000
    }))
  })

  it('does not write usage.json when token_count has no rate_limits', () => {
    const handle = createEventHandler()
    handle(entry('event_msg', {
      type: 'token_count',
      info: { total_token_usage: { input_tokens: 100, output_tokens: 50, total_tokens: 150 } }
    }), '/sessions/rollout-a.jsonl')

    expect(mockedWriteUsage).not.toHaveBeenCalled()
  })
})
