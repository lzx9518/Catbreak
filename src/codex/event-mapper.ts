/**
 * Maps Codex session events to pet status updates.
 *
 * Pure functions, no I/O. Each function takes a parsed JSONL entry
 * and returns a pet state update or null to ignore the event.
 */

import type { PetState, TokenUsage } from '../shared/types'
import type {
  CodexRolloutEntry,
  EventMsgPayload,
  ResponseItemPayload,
  FunctionCallPayload,
  CustomToolCallPayload,
  TokenCountPayload,
  RateLimitWindow
} from './types'

export interface PetUpdate {
  status: PetState
  action: string
  usage?: TokenUsage
}

export interface CodexUsageSnapshot {
  source: 'codex'
  usedPercentage: number
  resetsAt: number
  updatedAt: number
}

const FIVE_HOUR_WINDOW_MINUTES = 300

function truncateText(text: string, maxLength: number = 40): string {
  if (text.length <= maxLength) return text
  const truncated = text.slice(0, maxLength)
  const lastSpace = truncated.lastIndexOf(' ')
  if (lastSpace > maxLength * 0.6) {
    return truncated.slice(0, lastSpace) + '...'
  }
  return truncated + '...'
}

function extractUsage(payload: TokenCountPayload): TokenUsage | undefined {
  const info = payload.info
  if (!info) return undefined
  // Prefer last_token_usage to match Claude hook behavior (latest request usage).
  // total_token_usage is cumulative across the full Codex session and can grow very large.
  const u = info.last_token_usage ?? info.total_token_usage
  return {
    // Codex input_tokens already includes cached tokens; adding cached_input_tokens would double-count.
    context: u.input_tokens,
    output: u.output_tokens
  }
}

function mapFunctionCall(payload: FunctionCallPayload): PetUpdate {
  const { name } = payload

  if (name === 'exec_command' || name === 'shell_command') {
    try {
      const args = JSON.parse(payload.arguments) as {
        cmd?: string
        sandbox_permissions?: string
      }
      if (args.sandbox_permissions === 'require_escalated') {
        if (args.cmd) {
          const cmd = args.cmd.split(' ')[0]
          return { status: 'waiting', action: `等你同意跑 ${cmd}…` }
        }
        return { status: 'waiting', action: '需要你确认…' }
      }
      if (args.cmd) {
        const cmd = args.cmd.split(' ')[0]
        return { status: 'working', action: `在跑 ${cmd}…` }
      }
    } catch {
      // Fall through to generic
    }
    return { status: 'working', action: '在跑命令…' }
  }

  if (name === 'apply_patch') {
    return { status: 'working', action: '在改代码…' }
  }

  if (name === 'read_mcp_resource') {
    return { status: 'reading', action: '在看资料…' }
  }

  return { status: 'working', action: `在用 ${name}…` }
}

function mapCustomToolCall(payload: CustomToolCallPayload): PetUpdate {
  if (payload.name === 'apply_patch') {
    return { status: 'working', action: '在改代码…' }
  }
  // Newer Codex runs commands through a script tool; a request for extra permission sits in its code.
  if (/sandbox_permissions["']?\s*:\s*["'`]require_escalated/.test(String(payload.input ?? ''))) {
    return { status: 'waiting', action: '需要你确认…' }
  }
  if (payload.name === 'exec') return { status: 'working', action: '在跑命令…' }
  return { status: 'working', action: `在用 ${payload.name}…` }
}

function mapEventMsg(payload: EventMsgPayload): PetUpdate | null {
  switch (payload.type) {
    case 'task_started':
      return { status: 'thinking', action: '思考中…' }

    case 'task_complete':
      return { status: 'done', action: '做完啦！' }

    case 'turn_aborted':
      // The user stopped it themselves: no longer busy, and nothing to call them back for.
      return { status: 'idle', action: '已停下' }

    case 'user_message':
      return { status: 'thinking', action: '思考中…' }

    case 'agent_reasoning':
      return {
        status: 'thinking',
        action: `思考中：「${truncateText(payload.text)}」`
      }

    case 'agent_message':
      return { status: 'thinking', action: '在回复你…' }

    case 'token_count':
      // Token count events only carry usage data, no state change
      return null

    default:
      return null
  }
}

function mapResponseItem(payload: ResponseItemPayload): PetUpdate | null {
  switch (payload.type) {
    case 'function_call':
      return mapFunctionCall(payload)

    case 'custom_tool_call':
      return mapCustomToolCall(payload)

    case 'function_call_output':
    case 'custom_tool_call_output':
      return { status: 'thinking', action: '思考中…' }

    case 'message':
      // Only care about assistant messages (agent responding)
      if (payload.role === 'assistant') {
        if (payload.phase === 'final_answer') {
          return { status: 'done', action: '做完啦！' }
        }
        return { status: 'thinking', action: '在回复你…' }
      }
      return null

    case 'reasoning':
      return null

    default:
      return null
  }
}

export function mapCodexEvent(entry: CodexRolloutEntry): PetUpdate | null {
  switch (entry.type) {
    case 'session_meta':
      return { status: 'idle', action: '开工啦！' }

    case 'turn_context':
      return null

    case 'event_msg':
      return mapEventMsg(entry.payload as EventMsgPayload)

    case 'response_item':
      return mapResponseItem(entry.payload as ResponseItemPayload)

    default:
      return null
  }
}

/**
 * Extract usage from a token_count event_msg, if present.
 */
export function extractUsageFromEntry(entry: CodexRolloutEntry): TokenUsage | undefined {
  if (entry.type !== 'event_msg') return undefined
  const payload = entry.payload as EventMsgPayload
  if (payload.type !== 'token_count') return undefined
  return extractUsage(payload as TokenCountPayload)
}

function isValidWindow(w: RateLimitWindow | null | undefined): w is RateLimitWindow {
  return (
    !!w &&
    typeof w.used_percent === 'number' &&
    typeof w.resets_at === 'number'
  )
}

// Prefer the 5-hour window (window_minutes=300) for parity with Claude's
// statusLine badge. If primary isn't a 5-hour window (e.g. a shorter rolling
// window), fall back to whichever primary is present, then secondary.
export function extractRateLimitsFromEntry(
  entry: CodexRolloutEntry
): CodexUsageSnapshot | undefined {
  if (entry.type !== 'event_msg') return undefined
  const payload = entry.payload as EventMsgPayload
  if (payload.type !== 'token_count') return undefined
  const rate = (payload as TokenCountPayload).rate_limits
  if (!rate) return undefined

  const candidates = [rate.primary, rate.secondary].filter(isValidWindow)
  if (candidates.length === 0) return undefined

  const fiveHour = candidates.find((w) => w.window_minutes === FIVE_HOUR_WINDOW_MINUTES)
  const chosen = fiveHour ?? candidates[0]

  return {
    source: 'codex',
    usedPercentage: chosen.used_percent,
    resetsAt: chosen.resets_at,
    updatedAt: Math.floor(Date.now() / 1000)
  }
}
