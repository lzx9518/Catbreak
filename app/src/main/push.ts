import type { PushConfig } from './break-content'

/** Send a phone notification through ntfy or Bark. Failures are logged, never thrown. */
export async function sendPhonePush(
  config: PushConfig,
  title: string,
  body: string,
  fetchImpl: typeof fetch = fetch
): Promise<boolean> {
  try {
    if (config.provider === 'ntfy' && config.ntfyTopic) {
      const server = (config.ntfyServer || 'https://ntfy.sh').replace(/\/+$/, '')
      const res = await fetchImpl(`${server}/${encodeURIComponent(config.ntfyTopic)}`, {
        method: 'POST',
        // ntfy reads the title from a header; RFC 2047 encoding keeps Chinese intact.
        headers: { Title: `=?UTF-8?B?${Buffer.from(title).toString('base64')}?=`, Priority: 'high', Tags: 'cat' },
        body
      })
      return res.ok
    }
    if (config.provider === 'bark' && config.barkKey) {
      const res = await fetchImpl(`https://api.day.app/${encodeURIComponent(config.barkKey)}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json; charset=utf-8' },
        body: JSON.stringify({ title, body, level: 'timeSensitive', group: 'cat-break' })
      })
      return res.ok
    }
  } catch (err) {
    console.error('[push] failed:', err)
  }
  return false
}
