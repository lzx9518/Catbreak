// @vitest-environment node
import { describe, it, expect, afterEach, vi } from 'vitest'
import { mkdtempSync, renameSync, rmSync, writeFileSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import { watch, type FSWatcher } from 'chokidar'
import { getStatusWatchOptions } from './status-watch-options'

let dir: string | undefined
let watcher: FSWatcher | undefined

afterEach(async () => {
  await watcher?.close()
  watcher = undefined
  if (dir) rmSync(dir, { recursive: true, force: true })
  dir = undefined
})

describe('getStatusWatchOptions', () => {
  it('polls on every platform', () => {
    expect(getStatusWatchOptions()).toEqual({
      persistent: true,
      ignoreInitial: false,
      usePolling: true,
      interval: 250
    })
  })

  it('still sees changes after the file was replaced many times in quick succession', async () => {
    dir = mkdtempSync(join(tmpdir(), 'cat-break-watch-'))
    const file = join(dir, 'sessions.json')
    let n = 0
    const replace = (): void => {
      writeFileSync(`${file}.tmp`, 'x'.repeat(++n))
      renameSync(`${file}.tmp`, file)
    }
    replace()

    const onChange = vi.fn()
    watcher = watch(file, getStatusWatchOptions())
    watcher.on('change', onChange)
    await new Promise<void>((resolve) => watcher!.on('ready', () => resolve()))

    for (let i = 0; i < 30; i++) {
      replace()
      await new Promise((resolve) => setTimeout(resolve, 2))
    }
    await new Promise((resolve) => setTimeout(resolve, 700))

    onChange.mockClear()
    replace()
    await vi.waitFor(() => expect(onChange).toHaveBeenCalled(), { timeout: 3000 })
  })
})
