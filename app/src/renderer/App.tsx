import { type ReactNode, useState, useEffect, useRef } from 'react'
import { Pet, StatusBubble, TokenBadge, SessionCount, UsageBadge, BreakPanel } from './components'
import { useStatus, useSound, useUsage, useBreak } from './hooks'
import './App.css'

const POKE_LINES = [
  '喵～',
  '摸摸头 😽',
  '别戳啦，痒～',
  '我在呢！',
  '嘿嘿 ❤',
  '今天也要动一动哦',
  '喝口水吧 💧',
  '想要任务？右键我～',
  '伸个懒腰～',
  '你今天很棒！'
]
const POKE_LINE_MS = 2200

function usePokeLine(): [string | null, () => void] {
  const [line, setLine] = useState<string | null>(null)
  const last = useRef<string | null>(null)

  useEffect(() => {
    if (!line) return
    const timer = setTimeout(() => setLine(null), POKE_LINE_MS)
    return () => clearTimeout(timer)
  }, [line])

  const poke = (): void => {
    const choices = POKE_LINES.filter((l) => l !== last.current)
    const next = choices[Math.floor(Math.random() * choices.length)]
    last.current = next
    setLine(next)
  }
  return [line, poke]
}

function App(): ReactNode {
  const { primary, sessions, sessionCount, isHydrated, lastUpdateSource } = useStatus()
  const usage = useUsage()
  const breakState = useBreak()
  const [pokeLine, poke] = usePokeLine()
  const panelOpen = breakState.task !== null || breakState.callback !== null
  useSound(primary.status, isHydrated, lastUpdateSource)

  return (
    <div className="app-container">
      {panelOpen ? (
        <BreakPanel
          key={breakState.task?.id ?? 'callback'}
          task={breakState.task}
          callback={breakState.callback}
          onFinish={breakState.finish}
          onNext={breakState.next}
          onMore={breakState.more}
          onClose={breakState.close}
        />
      ) : (
        <StatusBubble action={pokeLine ?? primary.action} status={pokeLine ? 'done' : primary.status} />
      )}
      <div className="pet-wrapper">
        <Pet state={primary.status} onPoke={poke} />
        <SessionCount count={sessionCount} />
      </div>
      <TokenBadge sessions={sessions} status={primary.status} />
      {isHydrated && <UsageBadge usage={usage} status={primary.status} />}
    </div>
  )
}

export default App
