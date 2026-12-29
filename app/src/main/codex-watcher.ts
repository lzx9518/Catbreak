import { spawn, type ChildProcess } from 'child_process'
import { existsSync } from 'fs'
import { join } from 'path'
import { homedir } from 'os'
import { app } from 'electron'

const CODEX_HOME = join(homedir(), '.codex')
const debug = !!process.env.COMPANION_DEBUG

let watcherProcess: ChildProcess | null = null

function isProcessActive(process: ChildProcess | null): process is ChildProcess {
  return process !== null && process.exitCode === null && !process.killed
}

function findWatcherScript(): string | undefined {
  const candidates = app.isPackaged
    ? [join(process.resourcesPath, 'codex', 'watcher.js')]
    : [
        join(app.getAppPath(), '..', 'codex', 'watcher.js'), // run from the app folder
        join(app.getAppPath(), '..', '..', 'codex', 'watcher.js') // run by the npm package (out/main)
      ]
  return candidates.find((path) => existsSync(path))
}

/** Follow Codex sessions in a helper process. Does nothing when Codex isn't installed. */
export function startCodexWatcher(): void {
  if (isProcessActive(watcherProcess)) return
  if (!existsSync(CODEX_HOME)) {
    if (debug) console.log(`[codex-watcher] skipped: ${CODEX_HOME} not found`)
    return
  }

  const watcherPath = findWatcherScript()
  if (!watcherPath) {
    console.warn('Codex watcher script not found')
    return
  }
  if (debug) console.log(`[codex-watcher] spawning: ${watcherPath}`)

  const child = spawn(process.execPath, [watcherPath], {
    stdio: debug ? ['ignore', 'ignore', 'inherit'] : 'ignore',
    env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' }
  })
  watcherProcess = child

  child.once('exit', (code, signal) => {
    if (debug) console.log(`[codex-watcher] child exited (code=${code}, signal=${signal})`)
    if (watcherProcess === child) watcherProcess = null
  })
  child.once('error', (err) => {
    console.error('[codex-watcher] child process error:', err)
    if (watcherProcess === child) watcherProcess = null
  })
}

export function stopCodexWatcher(): void {
  const child = watcherProcess
  watcherProcess = null
  if (!isProcessActive(child)) return
  try {
    child.kill('SIGTERM')
  } catch {
    // Child may have already exited.
  }
}
