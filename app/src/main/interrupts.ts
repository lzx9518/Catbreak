import { createHash } from 'crypto'
import { open, readdir, stat } from 'fs/promises'
import { homedir } from 'os'
import { join } from 'path'
import type { SessionsFileFormat } from './status-state'
import { BUSY_STATES, type Interrupt } from './break-coach'

const TAIL_BYTES = 256 * 1024
const RESCAN_MS = 5_000

interface TranscriptEntry {
  type?: string
  isSidechain?: boolean
  timestamp?: string
  interruptedByCancel?: boolean
}

/**
 * Find the last time the user stopped the agent, and whether anything was said since.
 * `text` may start in the middle of a line.
 */
export function findInterrupt(text: string): Interrupt | null {
  const lines = text.split('\n')
  let stopped = true
  for (let i = lines.length - 1; i >= 0; i--) {
    let entry: TranscriptEntry
    try {
      entry = JSON.parse(lines[i]) as TranscriptEntry
    } catch {
      continue // blank, cut off, or still being written
    }
    if ((entry.type !== 'user' && entry.type !== 'assistant') || entry.isSidechain) continue
    if (entry.interruptedByCancel === true) {
      const at = Date.parse(entry.timestamp ?? '')
      return Number.isNaN(at) ? null : { at, stopped }
    }
    stopped = false
  }
  return null
}

async function readTail(path: string, size: number): Promise<string> {
  const length = Math.min(size, TAIL_BYTES)
  const handle = await open(path, 'r')
  try {
    const { buffer, bytesRead } = await handle.read(Buffer.alloc(length), 0, length, size - length)
    return buffer.toString('utf-8', 0, bytesRead)
  } finally {
    await handle.close()
  }
}

/**
 * Claude Code fires no hook when the user stops it, so its session stays "thinking" in
 * sessions.json. The transcript does record it; this looks there for sessions that seem busy.
 */
export class InterruptReader {
  private paths = new Map<string, string>()
  private cache = new Map<string, { mtimeMs: number; size: number; interrupt: Interrupt | null }>()
  private lastScan = -Infinity

  constructor(private projectsDir = join(homedir(), '.claude', 'projects')) {}

  async read(file: SessionsFileFormat, now: number = Date.now()): Promise<Map<string, Interrupt>> {
    const found = new Map<string, Interrupt>()
    const busy = Object.values(file.sessions ?? {})
      .filter((s) => s.source === 'claude-code' && BUSY_STATES.has(s.status))
      .map((s) => s.sessionId)

    if (busy.some((id) => !this.paths.has(id)) && now - this.lastScan >= RESCAN_MS) {
      this.lastScan = now
      await this.scan()
    }
    for (const id of busy) {
      const interrupt = await this.readOne(id)
      if (interrupt) found.set(id, interrupt)
    }
    return found
  }

  private async readOne(id: string): Promise<Interrupt | null> {
    const path = this.paths.get(id)
    if (!path) return null
    try {
      const { mtimeMs, size } = await stat(path)
      const cached = this.cache.get(id)
      if (cached && cached.mtimeMs === mtimeMs && cached.size === size) return cached.interrupt
      const interrupt = findInterrupt(await readTail(path, size))
      this.cache.set(id, { mtimeMs, size, interrupt })
      return interrupt
    } catch {
      this.paths.delete(id)
      return null
    }
  }

  /** Session ids are a hash of the transcript path (see sessionIdFromPath in src/lib/status-writer.ts). */
  private async scan(): Promise<void> {
    const projects = await readdir(this.projectsDir).catch(() => [])
    await Promise.all(projects.map(async (project) => {
      const dir = join(this.projectsDir, project)
      for (const name of await readdir(dir).catch(() => [])) {
        if (!name.endsWith('.jsonl')) continue
        const path = join(dir, name)
        this.paths.set(createHash('sha256').update(path).digest('hex').slice(0, 8), path)
      }
    }))
  }
}
