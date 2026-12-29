import type { SessionSource } from '../shared/types'
import type { SessionsFileFormat } from './status-state'

// Sessions with no hook activity for this long are treated as gone. Long pure-thinking
// stretches fire no hooks, so this must be much longer than status-state's stale window.
const SESSION_GONE_MS = 30 * 60_000

export const BUSY_STATES = new Set(['thinking', 'working', 'reading'])
const CALLBACK_STATES = new Set(['done', 'waiting', 'error'])

export type CallbackReason = 'done' | 'waiting' | 'error'

/** The last time the user stopped a session, and whether it has been quiet since. */
export interface Interrupt {
  at: number
  stopped: boolean
}

export interface BreakCoachEvents {
  /** The agent has been busy long enough: time to hand the user a small task. */
  onOffer: () => void
  /** A session the user was waiting on has finished or needs input: call them back. */
  onCallback: (reason: CallbackReason, busyMs: number, source: SessionSource) => void
}

/**
 * Decides when to offer a break task and when to call the user back.
 *
 * - A "turn" starts when a session becomes busy and ends when it stops being busy,
 *   including when the user stops it (which Claude Code reports through no hook).
 * - At most one offer per turn, once the turn has lasted `thinkMs`. Each session has its
 *   own turns, so one that looks busy forever can't hold back the others.
 * - A callback fires when a session that was busy for at least `thinkMs`
 *   moves to done / waiting / error.
 */
export class BreakCoach {
  private turns = new Map<string, { since: number; offered: boolean }>()

  constructor(
    private thinkMs: number,
    private events: BreakCoachEvents
  ) {}

  setThinkMs(ms: number): void {
    this.thinkMs = ms
  }

  update(
    file: SessionsFileFormat,
    now: number = Date.now(),
    interrupts: ReadonlyMap<string, Interrupt> = new Map()
  ): void {
    const seen = new Set<string>()

    for (const session of Object.values(file.sessions ?? {})) {
      const id = session.sessionId
      if (now - session.lastActivity > SESSION_GONE_MS) continue
      seen.add(id)

      const interrupt = interrupts.get(id)
      // Stopped by the user: they are already back, so end the turn without a callback.
      if (interrupt && (this.turns.get(id)?.since ?? Infinity) < interrupt.at) this.turns.delete(id)

      const turn = this.turns.get(id)
      if (BUSY_STATES.has(session.status)) {
        if (interrupt?.stopped) this.turns.delete(id)
        else if (!turn) this.turns.set(id, { since: now, offered: false })
      } else if (turn) {
        this.turns.delete(id)
        const busyMs = now - turn.since
        if (CALLBACK_STATES.has(session.status) && busyMs >= this.thinkMs) {
          this.events.onCallback(session.status as CallbackReason, busyMs, session.source)
        }
      }
    }

    // Sessions that vanished (ended or went stale) are no longer busy.
    for (const id of [...this.turns.keys()]) {
      if (!seen.has(id)) this.turns.delete(id)
    }

    this.tick(now)
  }

  tick(now: number = Date.now()): void {
    const due = [...this.turns.values()].filter((t) => !t.offered && now - t.since >= this.thinkMs)
    if (due.length === 0) return
    for (const turn of due) turn.offered = true
    this.events.onOffer()
  }

  isBusy(): boolean {
    return this.turns.size > 0
  }
}
