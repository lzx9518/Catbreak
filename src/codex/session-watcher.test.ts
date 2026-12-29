import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { mkdtempSync, mkdirSync, writeFileSync, appendFileSync, openSync, writeSync, closeSync, rmSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import { parseJsonlChunk, watchSessions, isSubagentMeta, type SessionWatcher } from './session-watcher'

const line = (type: string): string => JSON.stringify({ timestamp: '', type: 'event_msg', payload: { type } }) + '\n'
const meta = (source: unknown): string => JSON.stringify({ timestamp: '', type: 'session_meta', payload: { id: 'x', source } }) + '\n'

describe('parseJsonlChunk', () => {
  it('parses complete lines, skips bad ones and keeps the unfinished tail', () => {
    const { entries, remainder } = parseJsonlChunk(Buffer.from(line('a') + 'not json\n' + line('b') + '{"ty'))
    expect(entries).toHaveLength(2)
    expect(remainder.toString()).toBe('{"ty')
  })

  it('joins a line split in the middle of a Chinese character', () => {
    const whole = Buffer.from(JSON.stringify({ type: 'event_msg', payload: { type: '小猫' } }) + '\n')
    const cut = whole.indexOf(Buffer.from('猫')) + 1
    const first = parseJsonlChunk(whole.subarray(0, cut))
    expect(first.entries).toHaveLength(0)
    const second = parseJsonlChunk(whole.subarray(cut), first.remainder)
    expect((second.entries[0].payload as { type: string }).type).toBe('小猫')
  })
})

describe('isSubagentMeta', () => {
  it('recognises threads Codex started itself', () => {
    expect(isSubagentMeta(meta({ subagent: 'review' }))).toBe(true)
    expect(isSubagentMeta(meta('vscode'))).toBe(false)
  })
})

describe('watchSessions', () => {
  let root: string
  let day: string
  let seen: string[]
  let watcher: SessionWatcher

  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'codex-watch-'))
    day = join(root, '2026/12/22')
    mkdirSync(day, { recursive: true })
    seen = []
  })
  afterEach(() => {
    watcher.close()
    rmSync(root, { recursive: true, force: true })
  })
  const start = async (): Promise<void> => {
    watcher = await watchSessions((e) => seen.push((e.payload as { type?: string }).type ?? e.type), { root, activePollMs: 10, scanMs: 30 })
  }

  it('skips old content, then follows a file that stays open for writing', async () => {
    const file = join(day, 'rollout-a.jsonl')
    writeFileSync(file, meta('vscode') + line('old'))
    await start()
    const fd = openSync(file, 'a')
    writeSync(fd, line('task_started'))
    await vi.waitFor(() => expect(seen).toEqual(['task_started']))
    writeSync(fd, line('task_complete'))
    await vi.waitFor(() => expect(seen).toEqual(['task_started', 'task_complete']))
    closeSync(fd)
  })

  it('reads a new session from its beginning, even when the first one appears later', async () => {
    rmSync(join(root, '2026'), { recursive: true })
    await start()
    mkdirSync(day, { recursive: true })
    writeFileSync(join(day, 'rollout-b.jsonl'), meta('cli') + line('task_started'))
    await vi.waitFor(() => expect(seen).toEqual(['session_meta', 'task_started']))
  })

  it('ignores helper threads', async () => {
    const helper = join(day, 'rollout-h.jsonl')
    const own = join(day, 'rollout-o.jsonl')
    writeFileSync(helper, meta({ subagent: 'review' }))
    writeFileSync(own, meta('vscode'))
    await start()
    appendFileSync(helper, line('task_complete'))
    appendFileSync(own, line('task_started'))
    await vi.waitFor(() => expect(seen).toContain('task_started'))
    await new Promise((r) => setTimeout(r, 80))
    expect(seen).toEqual(['task_started'])
  })
})
