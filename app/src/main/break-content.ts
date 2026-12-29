import { readFile, writeFile, appendFile, readdir, mkdir, rename } from 'fs/promises'
import { existsSync } from 'fs'
import { join } from 'path'
import { normalizeBarkKey } from './push'
import type { BreakTask, BreakResult, Flashcard, BreakConfig, TaskCategory, LogEntry } from '../shared/types'

export type { BreakConfig, PushConfig } from '../shared/types'

export interface CardsFile {
  cards: Flashcard[]
}

const DEFAULT_EXERCISES = [
  '后踢腿 20 下',
  '深蹲 15 个',
  '开合跳 20 个',
  '靠墙静蹲 30 秒',
  '平板支撑 30 秒',
  '提踵 30 下',
  '扩胸运动 20 次',
  '颈部拉伸：左右各 15 秒',
  '站起来远眺窗外 20 秒',
  '俯卧撑 10 个',
  '原地高抬腿 30 下',
  '肩膀绕环：前后各 10 圈'
]

export const DEFAULT_CATEGORIES: TaskCategory[] = [
  { id: 'exercise', name: '动一动', emoji: '🏃', kind: 'list', weight: 4, items: DEFAULT_EXERCISES },
  {
    id: 'read',
    name: '读几页',
    emoji: '📖',
    kind: 'list',
    weight: 2,
    items: ['读 3 页书'],
    open: { target: '微信读书', fallbackUrl: 'https://weread.qq.com/' }
  },
  { id: 'card', name: '复习卡片', emoji: '🧠', kind: 'cards', weight: 4, items: [] }
]

export const DEFAULT_CONFIG: BreakConfig = {
  thinkSeconds: 20,
  categories: DEFAULT_CATEGORIES,
  push: { provider: 'none', ntfyTopic: '', ntfyServer: 'https://ntfy.sh', barkKey: '' },
  agentAppBundleId: 'com.anthropic.claudefordesktop',
  codexAppBundleId: 'com.openai.codex'
}

/** The config format before task types were editable. */
interface LegacyConfig {
  weights?: { exercise?: number; read?: number; card?: number }
  exercises?: string[]
  reading?: { text?: string; appPath?: string; url?: string }
}

/** Turn an old weights/exercises/reading config into categories, keeping the user's edits. */
export function migrateLegacyConfig(legacy: LegacyConfig): TaskCategory[] {
  const w = legacy.weights ?? {}
  const appName = legacy.reading?.appPath?.split('/').pop()?.replace(/\.app$/, '')
  return DEFAULT_CATEGORIES.map((c) => {
    if (c.id === 'exercise') {
      return { ...c, weight: w.exercise ?? c.weight, items: legacy.exercises?.length ? legacy.exercises : c.items }
    }
    if (c.id === 'read') {
      return {
        ...c,
        weight: w.read ?? c.weight,
        items: legacy.reading?.text ? [legacy.reading.text] : c.items,
        open: { target: appName || c.open!.target, fallbackUrl: legacy.reading?.url || c.open!.fallbackUrl }
      }
    }
    return { ...c, weight: w.card ?? c.weight }
  })
}

/** Clean up categories so a hand edit or a half-filled settings form can't break the app. */
export function cleanCategories(categories: TaskCategory[] | undefined, now: number = Date.now()): TaskCategory[] {
  if (!Array.isArray(categories) || categories.length === 0) return DEFAULT_CATEGORIES
  const seen = new Set<string>()
  const cleaned = categories
    .map((c, i): TaskCategory => {
      let id = String(c.id || '').trim() || `custom-${now}-${i}`
      while (seen.has(id)) id = `${id}-${i}`
      seen.add(id)
      const target = c.open?.target?.trim()
      return {
        id,
        name: String(c.name ?? '').trim() || '未命名',
        emoji: String(c.emoji ?? '').trim() || '⭐',
        kind: c.kind === 'cards' ? 'cards' : 'list',
        weight: Math.min(10, Math.max(0, Number(c.weight) || 0)),
        items: (c.items ?? []).map((x) => String(x).trim()).filter(Boolean),
        ...(c.kind === 'cards' && c.deck?.trim() ? { deck: c.deck.trim() } : {}),
        ...(target ? { open: { target, ...(c.open?.fallbackUrl ? { fallbackUrl: c.open.fallbackUrl } : {}) } } : {})
      }
    })
    // A list with nothing in it has nothing to offer, unless it only opens an app.
    .filter((c) => c.kind === 'cards' || c.items.length > 0 || c.open)
  return cleaned.length > 0 ? cleaned : DEFAULT_CATEGORIES
}

export function openLabel(target: string): string {
  return /^https?:\/\//.test(target) ? '打开链接' : `打开${target.split('/').pop()!.replace(/\.app$/, '')}`
}

const SEED_CARDS: Array<Pick<Flashcard, 'front' | 'back'>> = [
  { front: 'serendipity', back: '意外发现美好事物的运气\n例：Finding this café was pure serendipity.' },
  { front: 'procrastinate', back: '拖延\n例：Stop procrastinating and do 20 squats.' },
  { front: '艾宾浩斯遗忘曲线：学完 1 天后大约还记得多少？', back: '约 30%～40%。所以要在 1、2、4、8 天后复习。' },
  { front: 'HTTP 状态码 429 是什么意思？', back: 'Too Many Requests：请求太频繁，被限流了。' },
  { front: 'ubiquitous', back: '无处不在的\n例：AI assistants are becoming ubiquitous.' }
]

// Leitner boxes: days until the next review for each box (box 1 = review again tomorrow).
const BOX_INTERVAL_DAYS = [1, 1, 2, 4, 8, 16]
const DAY_MS = 24 * 60 * 60_000

export class BreakContent {
  readonly configFile: string
  readonly cardsFile: string
  readonly logFile: string
  /** Drop JSON files of new cards here (e.g. from a scheduled Claude task); they are imported and moved to inbox/imported. */
  readonly inboxDir: string
  config: BreakConfig = DEFAULT_CONFIG
  // Serializes read-modify-write of cards.json so an import and a review can't clobber each other.
  private cardsLock: Promise<unknown> = Promise.resolve()
  private lastType: string | null = null
  private lastItem = new Map<string, string>()

  constructor(dir: string) {
    this.configFile = join(dir, 'config.json')
    this.cardsFile = join(dir, 'cards.json')
    this.logFile = join(dir, 'log.jsonl')
    this.inboxDir = join(dir, 'inbox')
  }

  private withCardsLock<T>(fn: () => Promise<T>): Promise<T> {
    const run = this.cardsLock.then(fn, fn)
    this.cardsLock = run.catch(() => {})
    return run
  }

  /**
   * Import every inbox file: {"deck": "COURSE-A", "cards": [{front, back, source?, choices?, answerIndex?}]}.
   * Cards already in the deck (same front) are skipped. New cards are due now, in file order.
   */
  async importInbox(now: number = Date.now()): Promise<number> {
    await mkdir(join(this.inboxDir, 'imported'), { recursive: true })
    const files = (await readdir(this.inboxDir)).filter((f) => f.endsWith('.json')).sort()
    if (files.length === 0) return 0

    return this.withCardsLock(async () => {
      const file = await this.readCards()
      const seen = new Set(file.cards.map((c) => `${c.deck ?? ''}\u0000${c.front.trim()}`))
      let added = 0
      for (const name of files) {
        const path = join(this.inboxDir, name)
        let target = join(this.inboxDir, 'imported', name)
        try {
          const parsed = JSON.parse(await readFile(path, 'utf-8')) as { deck?: string; cards?: Array<Partial<Flashcard>> }
          const deck = typeof parsed.deck === 'string' && parsed.deck.trim() ? parsed.deck.trim() : undefined
          for (const raw of parsed.cards ?? []) {
            const front = String(raw.front ?? '').trim()
            if (!front) continue
            const key = `${deck ?? ''}\u0000${front}`
            if (seen.has(key)) continue
            seen.add(key)
            const choices = Array.isArray(raw.choices) ? raw.choices.map((c) => String(c).trim()).filter(Boolean) : []
            const answer = Number(raw.answerIndex)
            const isQuiz = choices.length >= 2 && Number.isInteger(answer) && answer >= 0 && answer < choices.length
            file.cards.push({
              id: `${(deck ?? 'card').toLowerCase()}-${now}-${added}`,
              front,
              back: String(raw.back ?? '').trim(),
              box: 1,
              // keep file order: earlier cards come up first
              due: now + added,
              ...(deck ? { deck } : {}),
              ...(raw.frontZh ? { frontZh: String(raw.frontZh).trim() } : {}),
              ...(raw.backZh ? { backZh: String(raw.backZh).trim() } : {}),
              ...(raw.source ? { source: String(raw.source).trim() } : {}),
              ...(isQuiz ? { choices, answerIndex: answer } : {})
            })
            added++
          }
        } catch (err) {
          console.error(`[break-content] could not import ${name}:`, err)
          await mkdir(join(this.inboxDir, 'failed'), { recursive: true })
          target = join(this.inboxDir, 'failed', name)
        }
        await rename(path, target).catch(() => {})
      }
      if (added > 0) await writeFile(this.cardsFile, JSON.stringify(file, null, 2))
      return added
    })
  }

  async init(): Promise<void> {
    if (!existsSync(this.configFile)) {
      await writeFile(this.configFile, JSON.stringify(DEFAULT_CONFIG, null, 2))
    }
    if (!existsSync(this.cardsFile)) {
      const now = Date.now()
      const cards: Flashcard[] = SEED_CARDS.map((c, i) => ({ id: `seed-${i + 1}`, ...c, box: 1, due: now }))
      await writeFile(this.cardsFile, JSON.stringify({ cards }, null, 2))
    }
    await mkdir(join(this.inboxDir, 'imported'), { recursive: true })
    await this.loadConfig()
  }

  async loadConfig(): Promise<void> {
    try {
      const parsed = JSON.parse(await readFile(this.configFile, 'utf-8')) as Partial<BreakConfig> & LegacyConfig
      const legacy = !parsed.categories && (parsed.weights || parsed.exercises || parsed.reading)
      const categories = legacy ? migrateLegacyConfig(parsed) : cleanCategories(parsed.categories)
      this.config = {
        thinkSeconds: parsed.thinkSeconds ?? DEFAULT_CONFIG.thinkSeconds,
        categories,
        push: { ...DEFAULT_CONFIG.push, ...parsed.push },
        agentAppBundleId: parsed.agentAppBundleId ?? DEFAULT_CONFIG.agentAppBundleId,
        codexAppBundleId: parsed.codexAppBundleId ?? DEFAULT_CONFIG.codexAppBundleId
      }
      if (legacy) await writeFile(this.configFile, JSON.stringify(this.config, null, 2))
    } catch (err) {
      console.error('[break-content] bad config.json, using defaults:', err)
      this.config = DEFAULT_CONFIG
    }
  }

  async readCards(): Promise<CardsFile> {
    try {
      const parsed = JSON.parse(await readFile(this.cardsFile, 'utf-8')) as CardsFile
      return Array.isArray(parsed.cards) ? parsed : { cards: [] }
    } catch {
      return { cards: [] }
    }
  }

  /** Save edits from the settings window. Values are cleaned up so a bad edit can't break the app. */
  async saveSettings(config: BreakConfig, cards: Flashcard[], now: number = Date.now()): Promise<void> {
    const clean: BreakConfig = {
      thinkSeconds: Math.min(600, Math.max(5, Math.round(Number(config.thinkSeconds) || DEFAULT_CONFIG.thinkSeconds))),
      categories: cleanCategories(config.categories, now),
      push: { ...DEFAULT_CONFIG.push, ...config.push, barkKey: normalizeBarkKey(config.push?.barkKey ?? '') },
      agentAppBundleId: config.agentAppBundleId || DEFAULT_CONFIG.agentAppBundleId,
      codexAppBundleId: config.codexAppBundleId || DEFAULT_CONFIG.codexAppBundleId
    }
    const cleanCards: Flashcard[] = cards
      .filter((c) => c.front?.trim())
      .map((c, i) => ({
        ...c,
        id: c.id || `card-${now}-${i}`,
        front: c.front.trim(),
        back: (c.back ?? '').trim(),
        box: c.box || 1,
        due: typeof c.due === 'number' ? c.due : 0
      }))
    await writeFile(this.configFile, JSON.stringify(clean, null, 2))
    await this.withCardsLock(() => writeFile(this.cardsFile, JSON.stringify({ cards: cleanCards }, null, 2)))
    this.config = clean
  }

  async pickTask(now: number = Date.now(), random: () => number = Math.random): Promise<BreakTask> {
    const { cards } = await this.readCards()
    const due = cards.filter((c) => (c.due ?? 0) <= now)
    const categories = this.config.categories
    // A cards category draws from its own deck; one without a deck takes the cards that have none.
    const dueIn = (c: TaskCategory): Flashcard[] => due.filter((card) => (card.deck ?? '') === (c.deck ?? ''))

    const weights: Record<string, number> = {}
    for (const c of categories) {
      weights[c.id] = c.kind === 'cards' && dueIn(c).length === 0 ? 0 : c.weight
    }
    // Avoid the same kind twice in a row when there is something else to offer.
    if (this.lastType && weights[this.lastType] > 0) {
      const others = Object.keys(weights).filter((t) => t !== this.lastType && weights[t] > 0)
      if (others.length > 0) weights[this.lastType] = 0
    }

    const fallback = categories.find((c) => c.kind === 'list' && c.items.length > 0) ?? DEFAULT_CATEGORIES[0]
    const pickedId = pickWeighted(weights, random)
    const category = categories.find((c) => c.id === pickedId) ?? fallback
    this.lastType = category.id
    const base = {
      type: category.id,
      kind: category.kind,
      name: category.name,
      emoji: category.emoji,
      id: `${now}`,
      doneToday: await this.todayStats(now),
      ...(category.open ? { openLabel: openLabel(category.open.target) } : {})
    }

    if (category.kind === 'cards') {
      const deckDue = dueIn(category)
      // Oldest-due first keeps a course in lecture order; ties are broken at random.
      const earliest = Math.min(...deckDue.map((c) => c.due ?? 0))
      const pool = deckDue.filter((c) => (c.due ?? 0) === earliest)
      const card = pool[Math.floor(random() * pool.length)]
      return { ...base, title: card.choices?.length ? '小测验' : '复习一张卡片', card, dueCount: deckDue.length }
    }

    const items = category.items.length > 0 ? category.items : [category.name]
    const last = this.lastItem.get(category.id)
    const pool = items.length > 1 ? items.filter((e) => e !== last) : items
    const title = pool[Math.floor(random() * pool.length)] ?? items[0]
    this.lastItem.set(category.id, title)
    return { ...base, title }
  }

  /** Another task of the same type ("再来一张"), or null when that type has nothing left to offer. */
  async pickMore(type: string, now: number = Date.now(), random: () => number = Math.random): Promise<BreakTask | null> {
    const category = this.config.categories.find((c) => c.id === type)
    if (!category) return null
    if (category.kind === 'cards') {
      const { cards } = await this.readCards()
      const anyDue = cards.some((c) => (c.due ?? 0) <= now && (c.deck ?? '') === (category.deck ?? ''))
      if (!anyDue) return null
    }
    const saved = this.config.categories
    this.config.categories = saved.map((c) => ({ ...c, weight: c.id === type ? 1 : 0 }))
    try {
      return await this.pickTask(now, random)
    } finally {
      this.config.categories = saved
    }
  }

  categoryOf(task: BreakTask): TaskCategory | undefined {
    return this.config.categories.find((c) => c.id === task.type)
  }

  async recordResult(task: BreakTask, result: BreakResult, now: number = Date.now()): Promise<void> {
    if (task.kind === 'cards' && task.card && (result === 'remembered' || result === 'forgot')) {
      await this.withCardsLock(async () => {
        const file = await this.readCards()
        const card = file.cards.find((c) => c.id === task.card!.id)
        if (card) {
          card.box = result === 'remembered' ? Math.min((card.box ?? 1) + 1, BOX_INTERVAL_DAYS.length - 1) : 1
          card.due = now + BOX_INTERVAL_DAYS[card.box] * DAY_MS
          card.lastReviewed = now
          await writeFile(this.cardsFile, JSON.stringify(file, null, 2))
        }
      })
    }
    // For flashcards, log which card it was so the stats can show it.
    const entry = { ts: now, type: task.type, title: task.card?.front ?? task.title, result }
    await appendFile(this.logFile, JSON.stringify(entry) + '\n')
  }

  async readLog(sinceMs: number): Promise<LogEntry[]> {
    try {
      const lines = (await readFile(this.logFile, 'utf-8')).trim().split('\n')
      const entries: LogEntry[] = []
      for (const line of lines) {
        try {
          const e = JSON.parse(line) as LogEntry
          if (typeof e.ts === 'number' && e.ts >= sinceMs) entries.push(e)
        } catch {
          // skip a damaged line
        }
      }
      return entries
    } catch {
      return []
    }
  }

  /** Number of tasks completed today (skips don't count). */
  async todayStats(now: number = Date.now()): Promise<number> {
    try {
      const start = new Date(now)
      start.setHours(0, 0, 0, 0)
      const lines = (await readFile(this.logFile, 'utf-8')).trim().split('\n')
      return lines.filter((line) => {
        try {
          const e = JSON.parse(line) as { ts: number; result: BreakResult }
          return e.ts >= start.getTime() && e.result !== 'skipped'
        } catch {
          return false
        }
      }).length
    } catch {
      return 0
    }
  }
}

export function pickWeighted<T extends string>(weights: Record<T, number>, random: () => number = Math.random): T | null {
  const entries = (Object.entries(weights) as Array<[T, number]>).filter(([, w]) => w > 0)
  const total = entries.reduce((sum, [, w]) => sum + w, 0)
  if (total <= 0) return null
  let r = random() * total
  for (const [key, w] of entries) {
    r -= w
    if (r < 0) return key
  }
  return entries[entries.length - 1][0]
}
