// @vitest-environment node
import { describe, it, expect } from 'vitest'
import { mapCodexEvent, extractUsageFromEntry, extractRateLimitsFromEntry } from './event-mapper'
import type { CodexRolloutEntry } from './types'

function entry(type: string, payload: Record<string, unknown>): CodexRolloutEntry {
  return {
    timestamp: '2026-02-15T13:00:00.000Z',
    type: type as CodexRolloutEntry['type'],
    payload: payload as CodexRolloutEntry['payload']
  }
}

describe('mapCodexEvent', () => {
  it('maps session_meta to idle', () => {
    const result = mapCodexEvent(entry('session_meta', { id: 'abc', timestamp: '', cwd: '/', cli_version: '1.0' }))
    expect(result).toEqual({ status: 'idle', action: '开工啦！' })
  })

  it('returns null for turn_context', () => {
    const result = mapCodexEvent(entry('turn_context', { cwd: '/', model: 'gpt-5' }))
    expect(result).toBeNull()
  })

  it('maps user_message to thinking', () => {
    const result = mapCodexEvent(entry('event_msg', { type: 'user_message', message: 'hello' }))
    expect(result).toEqual({ status: 'thinking', action: '思考中…' })
  })

  it('maps task_started to thinking', () => {
    const result = mapCodexEvent(entry('event_msg', { type: 'task_started', turn_id: 'turn_1' }))
    expect(result).toEqual({ status: 'thinking', action: '思考中…' })
  })

  it('maps task_complete to done', () => {
    const result = mapCodexEvent(entry('event_msg', { type: 'task_complete', turn_id: 'turn_1' }))
    expect(result).toEqual({ status: 'done', action: '做完啦！' })
  })

  it('maps agent_reasoning to thinking with text', () => {
    const result = mapCodexEvent(entry('event_msg', { type: 'agent_reasoning', text: 'Analyzing code' }))
    expect(result).toEqual({ status: 'thinking', action: '思考中：「Analyzing code」' })
  })

  it('truncates long agent_reasoning text', () => {
    const longText = 'A'.repeat(60)
    const result = mapCodexEvent(entry('event_msg', { type: 'agent_reasoning', text: longText }))
    expect(result!.action).toContain('...')
    expect(result!.action.length).toBeLessThan(60)
  })

  it('maps agent_message to thinking/responding', () => {
    const result = mapCodexEvent(entry('event_msg', { type: 'agent_message', message: 'Done' }))
    expect(result).toEqual({ status: 'thinking', action: '在回复你…' })
  })

  it('returns null for token_count', () => {
    const result = mapCodexEvent(entry('event_msg', {
      type: 'token_count',
      info: { total_token_usage: { input_tokens: 100, output_tokens: 50, total_tokens: 150 } }
    }))
    expect(result).toBeNull()
  })

  it('maps exec_command function_call to working', () => {
    const result = mapCodexEvent(entry('response_item', {
      type: 'function_call',
      name: 'exec_command',
      arguments: '{"cmd":"ls -la"}',
      call_id: 'call_1'
    }))
    expect(result).toEqual({ status: 'working', action: '在跑 ls…' })
  })

  it('maps escalated exec_command to waiting', () => {
    const result = mapCodexEvent(entry('response_item', {
      type: 'function_call',
      name: 'exec_command',
      arguments: '{"cmd":"docker ps","sandbox_permissions":"require_escalated"}',
      call_id: 'call_1'
    }))
    expect(result).toEqual({ status: 'waiting', action: '等你同意跑 docker…' })
  })

  it('maps escalated exec_command without cmd to waiting', () => {
    const result = mapCodexEvent(entry('response_item', {
      type: 'function_call',
      name: 'exec_command',
      arguments: '{"sandbox_permissions":"require_escalated"}',
      call_id: 'call_1'
    }))
    expect(result).toEqual({ status: 'waiting', action: '需要你确认…' })
  })

  it('maps shell_command function_call to working', () => {
    const result = mapCodexEvent(entry('response_item', {
      type: 'function_call',
      name: 'shell_command',
      arguments: '{"cmd":"npm test"}',
      call_id: 'call_1'
    }))
    expect(result).toEqual({ status: 'working', action: '在跑 npm…' })
  })

  it('handles malformed function_call arguments gracefully', () => {
    const result = mapCodexEvent(entry('response_item', {
      type: 'function_call',
      name: 'exec_command',
      arguments: 'not json',
      call_id: 'call_1'
    }))
    expect(result).toEqual({ status: 'working', action: '在跑命令…' })
  })

  it('maps apply_patch function_call to working', () => {
    const result = mapCodexEvent(entry('response_item', {
      type: 'function_call',
      name: 'apply_patch',
      arguments: '{}',
      call_id: 'call_1'
    }))
    expect(result).toEqual({ status: 'working', action: '在改代码…' })
  })

  it('maps read_mcp_resource to reading', () => {
    const result = mapCodexEvent(entry('response_item', {
      type: 'function_call',
      name: 'read_mcp_resource',
      arguments: '{}',
      call_id: 'call_1'
    }))
    expect(result).toEqual({ status: 'reading', action: '在看资料…' })
  })

  it('maps custom_tool_call apply_patch to working', () => {
    const result = mapCodexEvent(entry('response_item', {
      type: 'custom_tool_call',
      name: 'apply_patch',
      call_id: 'call_1',
      input: {}
    }))
    expect(result).toEqual({ status: 'working', action: '在改代码…' })
  })

  it('maps function_call_output to thinking', () => {
    const result = mapCodexEvent(entry('response_item', {
      type: 'function_call_output',
      call_id: 'call_1',
      output: 'some output'
    }))
    expect(result).toEqual({ status: 'thinking', action: '思考中…' })
  })

  it('maps custom_tool_call_output to thinking', () => {
    const result = mapCodexEvent(entry('response_item', {
      type: 'custom_tool_call_output',
      call_id: 'call_1',
      output: 'some output'
    }))
    expect(result).toEqual({ status: 'thinking', action: '思考中…' })
  })

  it('maps assistant message to responding', () => {
    const result = mapCodexEvent(entry('response_item', {
      type: 'message',
      role: 'assistant',
      content: [{ type: 'output_text', text: 'hello' }]
    }))
    expect(result).toEqual({ status: 'thinking', action: '在回复你…' })
  })

  it('maps assistant final_answer message to done', () => {
    const result = mapCodexEvent(entry('response_item', {
      type: 'message',
      role: 'assistant',
      phase: 'final_answer',
      content: [{ type: 'output_text', text: 'hello' }]
    }))
    expect(result).toEqual({ status: 'done', action: '做完啦！' })
  })

  it('returns null for developer/user messages', () => {
    expect(mapCodexEvent(entry('response_item', {
      type: 'message', role: 'developer', content: []
    }))).toBeNull()
    expect(mapCodexEvent(entry('response_item', {
      type: 'message', role: 'user', content: []
    }))).toBeNull()
  })

  it('returns null for reasoning items', () => {
    const result = mapCodexEvent(entry('response_item', {
      type: 'reasoning', summary: [], content: null
    }))
    expect(result).toBeNull()
  })

  it('maps unknown function_call to working with name', () => {
    const result = mapCodexEvent(entry('response_item', {
      type: 'function_call',
      name: 'custom_tool',
      arguments: '{}',
      call_id: 'call_1'
    }))
    expect(result).toEqual({ status: 'working', action: '在用 custom_tool…' })
  })
})

describe('extractUsageFromEntry', () => {
  it('prefers last_token_usage when available', () => {
    const result = extractUsageFromEntry(entry('event_msg', {
      type: 'token_count',
      info: {
        total_token_usage: {
          input_tokens: 8000,
          cached_input_tokens: 7000,
          output_tokens: 300,
          total_tokens: 8300
        },
        last_token_usage: {
          input_tokens: 1200,
          cached_input_tokens: 800,
          output_tokens: 40,
          total_tokens: 1240
        }
      }
    }))
    expect(result).toEqual({ context: 1200, output: 40 })
  })

  it('falls back to total_token_usage when last_token_usage is missing', () => {
    const result = extractUsageFromEntry(entry('event_msg', {
      type: 'token_count',
      info: {
        total_token_usage: {
          input_tokens: 8000,
          cached_input_tokens: 7000,
          output_tokens: 300,
          total_tokens: 8300
        }
      }
    }))
    expect(result).toEqual({ context: 8000, output: 300 })
  })

  it('returns undefined for non-token_count events', () => {
    expect(extractUsageFromEntry(entry('event_msg', { type: 'user_message', message: 'hi' }))).toBeUndefined()
    expect(extractUsageFromEntry(entry('session_meta', { id: 'a', timestamp: '', cwd: '/', cli_version: '1' }))).toBeUndefined()
  })

  it('returns undefined when info is null', () => {
    const result = extractUsageFromEntry(entry('event_msg', {
      type: 'token_count',
      info: null
    }))
    expect(result).toBeUndefined()
  })
})

describe('extractRateLimitsFromEntry', () => {
  it('returns primary (5-hour) window with codex source', () => {
    const result = extractRateLimitsFromEntry(entry('event_msg', {
      type: 'token_count',
      info: null,
      rate_limits: {
        limit_id: 'codex',
        primary: { used_percent: 8.5, window_minutes: 300, resets_at: 1_776_000_000 },
        secondary: { used_percent: 42, window_minutes: 10_080, resets_at: 1_776_500_000 },
        plan_type: 'plus'
      }
    }))
    expect(result).toMatchObject({
      source: 'codex',
      usedPercentage: 8.5,
      resetsAt: 1_776_000_000
    })
    expect(typeof result?.updatedAt).toBe('number')
  })

  it('falls back to secondary when primary window_minutes is not 300', () => {
    const result = extractRateLimitsFromEntry(entry('event_msg', {
      type: 'token_count',
      info: null,
      rate_limits: {
        primary: { used_percent: 5, window_minutes: 60, resets_at: 1 },
        secondary: { used_percent: 70, window_minutes: 300, resets_at: 2 }
      }
    }))
    expect(result?.usedPercentage).toBe(70)
    expect(result?.resetsAt).toBe(2)
  })

  it('falls back to primary when no 5-hour window exists', () => {
    const result = extractRateLimitsFromEntry(entry('event_msg', {
      type: 'token_count',
      info: null,
      rate_limits: {
        primary: { used_percent: 25, window_minutes: 60, resets_at: 100 }
      }
    }))
    expect(result?.usedPercentage).toBe(25)
  })

  it('returns undefined when rate_limits is missing', () => {
    const result = extractRateLimitsFromEntry(entry('event_msg', {
      type: 'token_count',
      info: null
    }))
    expect(result).toBeUndefined()
  })

  it('returns undefined when rate_limits has no valid windows', () => {
    const result = extractRateLimitsFromEntry(entry('event_msg', {
      type: 'token_count',
      info: null,
      rate_limits: { primary: null, secondary: null }
    }))
    expect(result).toBeUndefined()
  })

  it('returns undefined for non-token_count events', () => {
    expect(
      extractRateLimitsFromEntry(entry('event_msg', { type: 'user_message', message: 'hi' }))
    ).toBeUndefined()
    expect(
      extractRateLimitsFromEntry(entry('session_meta', { id: 'a', timestamp: '', cwd: '/', cli_version: '1' }))
    ).toBeUndefined()
  })
})

describe('current Codex desktop format', () => {
  it('treats a user interruption as no longer busy', () => {
    expect(mapCodexEvent({ timestamp: '', type: 'event_msg', payload: { type: 'turn_aborted', reason: 'interrupted' } })?.status).toBe('idle')
  })

  it('sees a permission request inside a script tool call', () => {
    const call = (input: string): string | undefined =>
      mapCodexEvent({ timestamp: '', type: 'response_item', payload: { type: 'custom_tool_call', name: 'exec', call_id: 'c', input } as never })?.status
    expect(call('await tools.exec_command({cmd:"npm i",sandbox_permissions:"require_escalated"})')).toBe('waiting')
    expect(call("await tools.exec_command({cmd,sandbox_permissions:'require_escalated'})")).toBe('waiting')
    expect(call('await tools.exec_command({cmd:"ls"})')).toBe('working')
  })
})
