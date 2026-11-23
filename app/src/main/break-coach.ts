import type { SessionsFileFormat } from './status-state'

// Sessions with no hook activity for this long are treated as gone. Long pure-thinking
// stretches fire no hooks, so this must be much longer than status-state's stale window.
const SESSION_GONE_MS = 30 * 60_000

const BUSY_STATES = new Set(['thinking', 'working', 'reading'])
const CALLBACK_STATES = new Set(['done', 'waiting', 'error'])

export type CallbackReason = 'done' | 'waiting' | 'error'

export interface BreakCoachEvents {
  /** The agent has been busy long enough: time to hand the user a small task. */
  onOffer: () => void
  /** A session the user was waiting on has finished or needs input: call them back. */
  onCallback: (reason: CallbackReason, busyMs: number) => void
}

/**
 * Decides when to offer a break task and when to call the user back.
 *
 * - A "streak" starts when any session becomes busy and ends when none are.
 * - At most one offer per streak, once the streak has lasted `thinkMs`.
 * - A callback fires when a session that was busy for at least `thinkMs`
 *   moves to done / waiting / error.
 */
export class BreakCoach {
  private busySince = new Map<string, number>()
  private streakStart: number | null = null
  private offeredThisStreak = false

  constructor(
    private thinkMs: number,
    private events: BreakCoachEvents
  ) {}

  setThinkMs(ms: number): void {
    this.thinkMs = ms
  }

  update(file: SessionsFileFormat, now: number = Date.now()): void {
    const seen = new Set<string>()

    for (const session of Object.values(file.sessions ?? {})) {
      if (now - session.lastActivity > SESSION_GONE_MS) continue
      seen.add(session.sessionId)

      const wasBusySince = this.busySince.get(session.sessionId)
      if (BUSY_STATES.has(session.status)) {
        if (wasBusySince === undefined) this.busySince.set(session.sessionId, now)
      } else {
        if (wasBusySince !== undefined) {
          this.busySince.delete(session.sessionId)
          const busyMs = now - wasBusySince
          if (CALLBACK_STATES.has(session.status) && busyMs >= this.thinkMs) {
            this.events.onCallback(session.status as CallbackReason, busyMs)
          }
        }
      }
    }

    // Sessions that vanished (ended or went stale) are no longer busy.
    for (const id of [...this.busySince.keys()]) {
      if (!seen.has(id)) this.busySince.delete(id)
    }

    if (this.busySince.size > 0) {
      if (this.streakStart === null) {
        this.streakStart = now
        this.offeredThisStreak = false
      }
    } else {
      this.streakStart = null
      this.offeredThisStreak = false
    }

    this.tick(now)
  }

  tick(now: number = Date.now()): void {
    if (this.streakStart === null || this.offeredThisStreak) return
    if (now - this.streakStart >= this.thinkMs) {
      this.offeredThisStreak = true
      this.events.onOffer()
    }
  }

  isBusy(): boolean {
    return this.busySince.size > 0
  }
}
