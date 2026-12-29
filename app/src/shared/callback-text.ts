import type { BreakCallback, SessionSource } from './types'

/** The one sentence used on the card, in the system notification and on the phone. */
export function callbackText(reason: BreakCallback['reason'], source: SessionSource): string {
  const who = source === 'codex' ? 'Codex' : 'AI'
  switch (reason) {
    case 'done':
      return `${who} 做完啦，回来看看吧`
    case 'waiting':
      return `${who} 在等你确认，快回来`
    case 'error':
      return `${who} 遇到问题了，回来看看`
  }
}
