// @vitest-environment node
import { describe, it, expect, afterEach } from 'vitest'
import { appendFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import { createHash } from 'crypto'
import { findInterrupt, InterruptReader } from './interrupts'
import type { SessionsFileFormat } from './status-state'

const AT = '2026-12-25T02:46:16.017Z'
const line = (entry: object): string => JSON.stringify(entry) + '\n'
const stop = line({ type: 'user', interruptedByCancel: true, timestamp: AT })
const prompt = line({ type: 'user', message: { content: 'hi' }, timestamp: AT })

describe('findInterrupt', () => {
  it('sees a stop even when bookkeeping lines follow it', () => {
    const text = prompt + stop + line({ type: 'last-prompt' }) + line({ type: 'cost-state' })
    expect(findInterrupt(text)).toEqual({ at: Date.parse(AT), stopped: true })
  })

  it('knows when the conversation went on after the stop', () => {
    expect(findInterrupt(stop + prompt)).toEqual({ at: Date.parse(AT), stopped: false })
  })

  it('is not fooled by the words alone, subagents, or cut-off lines', () => {
    expect(findInterrupt('erruptedByCancel":true}\n' + line({ type: 'user', message: { content: '[Request interrupted by user]' } }))).toBeNull()
    expect(findInterrupt(prompt + line({ type: 'user', isSidechain: true, interruptedByCancel: true, timestamp: AT }))).toBeNull()
    expect(findInterrupt('')).toBeNull()
  })
})

describe('InterruptReader', () => {
  let dir: string | undefined
  afterEach(() => { if (dir) rmSync(dir, { recursive: true, force: true }) })

  it('finds the transcript of a busy session and notices a later stop', async () => {
    dir = mkdtempSync(join(tmpdir(), 'cat-break-interrupts-'))
    mkdirSync(join(dir, 'project'))
    const path = join(dir, 'project', 'x.jsonl')
    writeFileSync(path, prompt)
    const id = createHash('sha256').update(path).digest('hex').slice(0, 8)
    const sessions = (status: string): SessionsFileFormat => ({
      sessions: { [id]: { sessionId: id, source: 'claude-code', status, action: '', timestamp: 0, lastActivity: 0 } }
    })
    const reader = new InterruptReader(dir)
    expect((await reader.read(sessions('thinking'))).size).toBe(0)
    appendFileSync(path, stop)
    expect((await reader.read(sessions('thinking'))).get(id)?.stopped).toBe(true)
    expect((await reader.read(sessions('done'))).size).toBe(0)
  })

  it('does nothing when there are no transcripts', async () => {
    const reader = new InterruptReader('/nonexistent/projects')
    expect((await reader.read({ sessions: {} })).size).toBe(0)
  })
})
