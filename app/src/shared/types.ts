export type PetState = 'idle' | 'thinking' | 'working' | 'reading' | 'waiting' | 'done' | 'error'

export interface TokenUsage {
  context: number // Total context tokens (input + cache_creation + cache_read)
  output: number
}

export interface Status {
  status: PetState
  action: string
  timestamp: number
  usage?: TokenUsage
}

export type SessionSource = 'claude-code' | 'codex'

export interface SessionInfo {
  sessionId: string
  source: SessionSource
  status: PetState
  action: string
  usage?: TokenUsage
}

export interface MultiSessionStatus {
  primary: Status
  sessions: SessionInfo[]
  sessionCount: number
}

export type MultiSessionCallback = (status: MultiSessionStatus) => void
export type PackCallback = (packId: string) => void

export interface UsageInfo {
  source: SessionSource
  usedPercentage: number
  resetsAt: number
  updatedAt: number
}

export type UsageCallback = (usage: UsageInfo | null) => void

export interface ElectronAPI {
  getStatus: () => Promise<MultiSessionStatus>
  onStatusUpdate: (callback: MultiSessionCallback) => () => void
  getUsage: () => Promise<UsageInfo | null>
  onUsageUpdate: (callback: UsageCallback) => () => void
  /** petBottom: gap in px between the pet and the window's bottom edge */
  dragStart: (x: number, y: number, petBottom: number) => void
  dragMove: (x: number, y: number) => void
  dragEnd: () => void
  getActivePack: () => Promise<string>
  /** The user's own pet images (data URLs) by state, or null if they have none. */
  getCustomPet: () => Promise<Partial<Record<PetState, string>> | null>
  showPackMenu: () => void
  onPackChanged: (callback: PackCallback) => () => void
  getSoundEnabled: () => Promise<boolean>
  onSoundChanged: (callback: (enabled: boolean) => void) => () => void
}

export type FullElectronAPI = ElectronAPI & BreakAPI

declare global {
  interface Window {
    electronAPI: FullElectronAPI
  }
}

// Break tasks offered while the agent is busy
/** How a task type picks its content: a random line from a list, or a due flashcard. */
export type CategoryKind = 'list' | 'cards'

export interface TaskCategory {
  id: string
  name: string
  emoji: string
  kind: CategoryKind
  weight: number
  /** For 'list' kinds: one is picked at random each time. */
  items: string[]
  /** Optional app or link the card's button opens, e.g. "微信读书" or "https://…". */
  open?: { target: string; fallbackUrl?: string }
  /** For 'cards' kinds: only cards in this deck (e.g. "COURSE-A"). Unset = cards with no deck. */
  deck?: string
}
export type BreakResult = 'done' | 'skipped' | 'remembered' | 'forgot'

export interface Flashcard {
  id: string
  front: string
  back: string
  box: number // Leitner box, 1 = review tomorrow
  due: number // epoch ms
  lastReviewed?: number
  /** Which deck the card belongs to, e.g. a course code. */
  deck?: string
  /** Bilingual cards: `front` / `back` hold the English (slide wording), these the Chinese. */
  frontZh?: string
  backZh?: string
  /** Where the content comes from, e.g. "L3 · p.12". */
  source?: string
  /** Quiz cards: the options, and which one is right. `back` then holds the explanation. */
  choices?: string[]
  answerIndex?: number
}

export interface BreakTask {
  /** The TaskCategory id this task came from. */
  type: string
  kind: CategoryKind
  name: string
  emoji: string
  /** Button label when the category opens an app or link, e.g. "打开微信读书". */
  openLabel?: string
  id: string
  title: string
  card?: Flashcard
  dueCount?: number
  doneToday: number
}

export interface PushConfig {
  provider: 'none' | 'ntfy' | 'bark'
  ntfyTopic: string
  ntfyServer: string
  barkKey: string
}

export interface BreakConfig {
  thinkSeconds: number
  categories: TaskCategory[]
  push: PushConfig
  /** macOS bundle id of the app to bring forward from "回去看看" (Claude desktop by default). */
  agentAppBundleId: string
  /** Same, for when Codex is the one calling (the ChatGPT / Codex desktop app by default). */
  codexAppBundleId: string
}

export interface LogEntry {
  ts: number
  /** TaskCategory id at the time it was done. */
  type: string
  title: string
  result: BreakResult
}

export interface SettingsData {
  config: BreakConfig
  cards: Flashcard[]
}

export interface BreakCallback {
  reason: 'done' | 'waiting' | 'error'
  busySeconds: number
  /** Which agent is calling; decides the wording and where "回去看看" goes. */
  source: SessionSource
}

export interface BreakAPI {
  onBreakOffer: (callback: (task: BreakTask) => void) => () => void
  onBreakCallback: (callback: (info: BreakCallback) => void) => () => void
  finishBreak: (task: BreakTask, result: BreakResult) => Promise<void>
  nextBreak: (task: BreakTask) => Promise<BreakTask>
  /** After finishing a task: one more of the same type, or null if none is left. */
  moreBreak: (task: BreakTask) => Promise<BreakTask | null>
  closePanel: () => void
  openTaskTarget: (task: BreakTask) => void
  backToAgent: (source: SessionSource) => void
  getSettings: () => Promise<SettingsData>
  saveSettings: (data: SettingsData) => Promise<void>
  testBreak: () => void
  /** Completion log entries from the last `days` days, oldest first. */
  getLog: (days: number) => Promise<LogEntry[]>
  /** Send a test notification with these (possibly unsaved) settings. */
  testPush: (push: PushConfig) => Promise<boolean>
}
