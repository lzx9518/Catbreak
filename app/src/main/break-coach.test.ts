import { describe, it, expect, vi } from 'vitest'
import { BreakCoach } from './break-coach'
import type { SessionsFileFormat } from './status-state'

function file(sessions: Record<string, { status: string; lastActivity: number }>): SessionsFileFormat {
  return {
    sessions: Object.fromEntries(
      Object.entries(sessions).map(([id, s]) => [
        id,
        { sessionId: id, source: 'claude-code', action: '', timestamp: 0, ...s }
      ])
    )
  }
}

function setup(thinkMs = 20_000) {
  const onOffer = vi.fn()
  const onCallback = vi.fn()
  const coach = new BreakCoach(thinkMs, { onOffer, onCallback })
  return { coach, onOffer, onCallback }
}

describe('BreakCoach', () => {
  it('offers once after the agent has been busy for thinkMs', () => {
    const { coach, onOffer } = setup()
    coach.update(file({ a: { status: 'thinking', lastActivity: 0 } }), 0)
    coach.tick(19_000)
    expect(onOffer).not.toHaveBeenCalled()
    coach.tick(20_000)
    coach.tick(25_000)
    // tool calls inside the same turn don't restart the streak
    coach.update(file({ a: { status: 'working', lastActivity: 26_000 } }), 26_000)
    coach.tick(60_000)
    expect(onOffer).toHaveBeenCalledTimes(1)
  })

  it('does not offer or call back for short turns', () => {
    const { coach, onOffer, onCallback } = setup()
    coach.update(file({ a: { status: 'thinking', lastActivity: 0 } }), 0)
    coach.update(file({ a: { status: 'done', lastActivity: 5_000 } }), 5_000)
    coach.tick(30_000)
    expect(onOffer).not.toHaveBeenCalled()
    expect(onCallback).not.toHaveBeenCalled()
  })

  it('calls back when a long turn finishes or needs input', () => {
    const { coach, onCallback } = setup()
    coach.update(file({ a: { status: 'thinking', lastActivity: 0 } }), 0)
    coach.update(file({ a: { status: 'waiting', lastActivity: 30_000 } }), 30_000)
    expect(onCallback).toHaveBeenLastCalledWith('waiting', 30_000)

    coach.update(file({ a: { status: 'working', lastActivity: 40_000 } }), 40_000)
    coach.update(file({ a: { status: 'done', lastActivity: 70_000 } }), 70_000)
    expect(onCallback).toHaveBeenLastCalledWith('done', 30_000)
    expect(onCallback).toHaveBeenCalledTimes(2)
  })

  it('offers again on the next turn', () => {
    const { coach, onOffer } = setup()
    coach.update(file({ a: { status: 'thinking', lastActivity: 0 } }), 0)
    coach.tick(21_000)
    coach.update(file({ a: { status: 'done', lastActivity: 30_000 } }), 30_000)
    coach.update(file({ a: { status: 'thinking', lastActivity: 40_000 } }), 40_000)
    coach.tick(61_000)
    expect(onOffer).toHaveBeenCalledTimes(2)
  })

  it('keeps the streak while another session is still busy', () => {
    const { coach, onOffer, onCallback } = setup()
    coach.update(file({ a: { status: 'thinking', lastActivity: 0 } }), 0)
    coach.update(file({
      a: { status: 'thinking', lastActivity: 0 },
      b: { status: 'working', lastActivity: 10_000 }
    }), 10_000)
    coach.tick(20_000)
    coach.update(file({
      a: { status: 'done', lastActivity: 25_000 },
      b: { status: 'working', lastActivity: 10_000 }
    }), 25_000)
    expect(onCallback).toHaveBeenCalledWith('done', 25_000)
    coach.tick(50_000)
    expect(onOffer).toHaveBeenCalledTimes(1)
  })

  it('treats long-silent sessions as gone', () => {
    const { coach, onOffer } = setup()
    coach.update(file({ a: { status: 'thinking', lastActivity: 0 } }), 31 * 60_000)
    coach.tick(40 * 60_000)
    expect(onOffer).not.toHaveBeenCalled()
    expect(coach.isBusy()).toBe(false)
  })
})
