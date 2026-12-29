import { describe, it, expect, afterEach } from 'vitest'
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import { listSessionFiles } from './session-finder'

const root = mkdtempSync(join(tmpdir(), 'codex-finder-'))
afterEach(() => rmSync(root, { recursive: true, force: true }))

describe('listSessionFiles', () => {
  it('lists rollout files from every day and ignores everything else', async () => {
    for (const day of ['2025/12/31', '2026/01/02']) {
      mkdirSync(join(root, day), { recursive: true })
      writeFileSync(join(root, day, 'rollout-a.jsonl'), '')
      writeFileSync(join(root, day, 'notes.txt'), '')
    }
    mkdirSync(join(root, 'archive/01/01'), { recursive: true })
    writeFileSync(join(root, 'archive/01/01/rollout-b.jsonl'), '')
    expect((await listSessionFiles(root)).sort()).toEqual([
      join(root, '2025/12/31/rollout-a.jsonl'),
      join(root, '2026/01/02/rollout-a.jsonl')
    ])
  })

  it('returns nothing when the directory does not exist', async () => {
    expect(await listSessionFiles(join(root, 'missing'))).toEqual([])
  })
})
