import { type ReactNode, useState } from 'react'
import type { PushConfig } from '../../shared/types'

interface PushSettingsProps {
  push: PushConfig
  onChange: (next: PushConfig) => void
}

const PROVIDERS: Array<{ id: PushConfig['provider']; label: string }> = [
  { id: 'none', label: '不用' },
  { id: 'bark', label: 'Bark（iPhone）' },
  { id: 'ntfy', label: 'ntfy（iPhone / 安卓）' }
]

/** A topic nobody else will guess: anyone who knows an ntfy topic can read its messages. */
export function randomTopic(): string {
  const chars = 'abcdefghijkmnpqrstuvwxyz23456789'
  const bytes = crypto.getRandomValues(new Uint8Array(10))
  return 'cat-break-' + Array.from(bytes, (b) => chars[b % chars.length]).join('')
}

type TestState = 'idle' | 'sending' | 'ok' | 'fail'

export function PushSettings({ push, onChange }: PushSettingsProps): ReactNode {
  const [test, setTest] = useState<TestState>('idle')
  const [copied, setCopied] = useState(false)

  const set = (patch: Partial<PushConfig>): void => {
    onChange({ ...push, ...patch })
    setTest('idle')
  }
  const choose = (provider: PushConfig['provider']): void => {
    set(provider === 'ntfy' && !push.ntfyTopic ? { provider, ntfyTopic: randomTopic() } : { provider })
  }
  const ready = (push.provider === 'bark' && push.barkKey.trim() !== '') || (push.provider === 'ntfy' && push.ntfyTopic.trim() !== '')

  const sendTest = (): void => {
    setTest('sending')
    window.electronAPI.testPush(push).then((ok) => setTest(ok ? 'ok' : 'fail')).catch(() => setTest('fail'))
  }
  const copy = (): void => {
    navigator.clipboard.writeText(push.ntfyTopic).then(() => {
      setCopied(true)
      setTimeout(() => setCopied(false), 1500)
    }).catch(() => {})
  }

  return (
    <section className="push">
      <h2>📱 手机提醒</h2>
      <p className="hint">AI 做完或需要你确认时，除了电脑弹窗，再推一条到手机上。刷手机的时候也不会错过。</p>

      <div className="push-choices" role="radiogroup" aria-label="用哪个 App 推送">
        {PROVIDERS.map((p) => (
          <label key={p.id} className={push.provider === p.id ? 'on' : ''}>
            <input type="radio" name="push-provider" checked={push.provider === p.id} onChange={() => choose(p.id)} />
            {p.label}
          </label>
        ))}
      </div>

      {push.provider === 'bark' && (
        <div className="push-field">
          <span>1. 在 iPhone 的 App Store 装 Bark，打开后复制它给的 key</span>
          <span>2. 粘贴到这里（整条链接也可以）</span>
          <input
            className="wide"
            placeholder="例如 aBcDeFgH1234"
            value={push.barkKey}
            onChange={(e) => set({ barkKey: e.target.value.trim() })}
            aria-label="Bark key"
          />
        </div>
      )}

      {push.provider === 'ntfy' && (
        <div className="push-field">
          <span>1. 手机上装 ntfy App</span>
          <span>2. 在 App 里点「＋」，订阅下面这个名字：</span>
          <div className="push-topic">
            <code>{push.ntfyTopic}</code>
            <button className="btn small" onClick={copy}>{copied ? '已复制 ✓' : '复制'}</button>
            <button className="btn small ghost" onClick={() => set({ ntfyTopic: randomTopic() })}>换一个</button>
          </div>
          <span className="hint">知道这个名字的人都能看到提醒，所以名字是随机的，不要发给别人。</span>
        </div>
      )}

      {push.provider !== 'none' && (
        <div className="push-test">
          <button className="btn" onClick={sendTest} disabled={!ready || test === 'sending'}>
            {test === 'sending' ? '发送中…' : '发一条试试'}
          </button>
          {test === 'ok' && <span className="ok">已发出，看看手机收到没有 ✓</span>}
          {test === 'fail' && (
            <span className="hint warn">
              {push.provider === 'bark' ? '没发出去：检查 key 是否复制完整，电脑能不能上网。' : '没发出去：检查电脑能不能上网。'}
            </span>
          )}
          {test === 'idle' && ready && <span className="hint">收到了别忘了点右下角「保存」。</span>}
        </div>
      )}
    </section>
  )
}
