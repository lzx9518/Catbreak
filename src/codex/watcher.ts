#!/usr/bin/env node

/**
 * Codex Watcher for Cat Break
 *
 * Long-lived process that follows Codex session files and writes pet status updates to
 * ~/.cat-break. Started and stopped by the desktop app when ~/.codex/ exists.
 */

import { writeStatus, writeSessionStatus, writeUsage, sessionIdFromPath } from '../lib/status-writer'
import { watchSessions } from './session-watcher'
import { mapCodexEvent, extractUsageFromEntry, extractRateLimitsFromEntry } from './event-mapper'
import type { CodexRolloutEntry } from './types'
import type { PetState, TokenUsage } from '../shared/types'

const debug = !!process.env.COMPANION_DEBUG

/**
 * A command that asks for extra permission may already be allowed by a saved rule, and the
 * session file doesn't say which. Only when it hasn't returned after this long is the user
 * most likely being asked, so only then report "waiting".
 */
export const APPROVAL_GRACE_MS = 10_000

export function createEventHandler(): (entry: CodexRolloutEntry, sessionFile: string) => void {
  const usageBySession = new Map<string, TokenUsage>()
  const approvalTimers = new Map<string, NodeJS.Timeout>()

  function write(sessionId: string, status: PetState, action: string): void {
    const usage = usageBySession.get(sessionId)
    if (debug) console.error(`[watcher] ${sessionId} -> ${status}: ${action}`)
    writeSessionStatus(sessionId, 'codex', status, action, usage).catch((err) => {
      console.error(`[watcher] writeSessionStatus failed:`, err)
    })
    // Also write legacy status.json for backward compat
    writeStatus(status, action, usage ?? null).catch((err) => {
      console.error(`[watcher] writeStatus failed:`, err)
    })
  }

  return function handleEvent(entry: CodexRolloutEntry, sessionFile: string): void {
    const sessionId = sessionIdFromPath(sessionFile)

    // A new session starts with session_meta; clear usage for this session.
    if (entry.type === 'session_meta') usageBySession.delete(sessionId)

    const usage = extractUsageFromEntry(entry)
    if (usage) usageBySession.set(sessionId, usage)

    // Mirror Codex's rate limits to usage.json so the badge can render.
    const rateSnapshot = extractRateLimitsFromEntry(entry)
    if (rateSnapshot) {
      writeUsage(rateSnapshot).catch((err) => {
        console.error(`[watcher] writeUsage failed:`, err)
      })
    }

    const update = mapCodexEvent(entry)
    if (!update) return

    clearTimeout(approvalTimers.get(sessionId))
    approvalTimers.delete(sessionId)

    if (update.status === 'waiting') {
      write(sessionId, 'working', '在跑命令…')
      approvalTimers.set(sessionId, setTimeout(() => {
        approvalTimers.delete(sessionId)
        write(sessionId, 'waiting', update.action)
      }, APPROVAL_GRACE_MS))
      return
    }

    // A finished session stays in sessions.json as "done", like Claude Code's: removing it
    // right away would hide the ending from the app, which is what calls the user back.
    write(sessionId, update.status, update.action)
  }
}

async function main(): Promise<void> {
  const watcher = await watchSessions(createEventHandler())
  const stop = (): void => {
    watcher.close()
    process.exit(0)
  }
  process.on('SIGTERM', stop)
  process.on('SIGINT', stop)

  // Don't outlive the app if it crashes or is force-quit.
  const parent = process.ppid
  setInterval(() => { if (process.ppid !== parent) stop() }, 5_000)
}

if (typeof require !== 'undefined' && require.main === module) {
  main().catch((err) => {
    console.error('Codex watcher error:', err)
    process.exit(1)
  })
}
