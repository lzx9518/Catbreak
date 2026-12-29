export const STATUS_POLL_INTERVAL_MS = 250

export interface StatusWatchOptions {
  persistent: true
  ignoreInitial: false
  usePolling: true
  interval: number
}

/**
 * Poll by path instead of using native file events. sessions.json is replaced (renamed over) on
 * every update, and when two replacements land within a few ms chokidar's native watcher can stay
 * attached to the deleted file forever: no more break tasks or call-backs until a restart.
 */
export function getStatusWatchOptions(): StatusWatchOptions {
  return {
    persistent: true,
    ignoreInitial: false,
    usePolling: true,
    interval: STATUS_POLL_INTERVAL_MS
  }
}
