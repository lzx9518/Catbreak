import { describe, it, expect, beforeEach } from 'vitest'
import { mkdtempSync, readFileSync, writeFileSync, readdirSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import { BreakContent, pickWeighted, migrateLegacyConfig, cleanCategories } from './break-content'
import type { CardsFile } from './break-content'

const DAY = 24 * 60 * 60_000

/** Make only the given task type eligible. */
function only(content: BreakContent, id: string): void {
  content.config.categories = content.config.categories.map((c) => ({ ...c, weight: c.id === id ? 1 : 0 }))
}

describe('pickWeighted', () => {
  it('skips zero weights and respects the random draw', () => {
    const w = { a: 1, b: 0, c: 3 }
    expect(pickWeighted(w, () => 0)).toBe('a')
    expect(pickWeighted(w, () => 0.3)).toBe('c')
    expect(pickWeighted({ a: 0 }, () => 0.5)).toBeNull()
  })
})

describe('BreakContent', () => {
  let dir: string
  let content: BreakContent

  beforeEach(async () => {
    dir = mkdtempSync(join(tmpdir(), 'cat-break-'))
    content = new BreakContent(dir)
    await content.init()
  })

  it('creates a default config and seed cards on first run', async () => {
    expect(content.config.thinkSeconds).toBe(20)
    const { cards } = await content.readCards()
    expect(cards.length).toBeGreaterThan(0)
  })

  it('never offers the same kind twice in a row', async () => {
    let prev = ''
    for (let i = 0; i < 30; i++) {
      const task = await content.pickTask(Date.now(), Math.random)
      expect(task.type).not.toBe(prev)
      prev = task.type
    }
  })

  it('does not offer cards when none are due', async () => {
    const future = Date.now() + 10 * DAY
    const file = JSON.parse(readFileSync(content.cardsFile, 'utf-8')) as CardsFile
    file.cards.forEach((c) => { c.due = future })
    writeFileSync(content.cardsFile, JSON.stringify(file))
    only(content, 'card')
    const task = await content.pickTask()
    expect(task.type).not.toBe('card')
  })

  it('moves a remembered card up a box and a forgotten one back to box 1', async () => {
    only(content, 'card')
    const now = Date.now()
    const task = await content.pickTask(now, () => 0)
    expect(task.type).toBe('card')

    await content.recordResult(task, 'remembered', now)
    let card = (await content.readCards()).cards.find((c) => c.id === task.card!.id)!
    expect(card.box).toBe(2)
    expect(card.due).toBe(now + 2 * DAY)

    await content.recordResult(task, 'forgot', now)
    card = (await content.readCards()).cards.find((c) => c.id === task.card!.id)!
    expect(card.box).toBe(1)
    // forgotten cards come back the next day, and not again today
    expect(card.due).toBe(now + DAY)
    expect((await content.pickTask(now + DAY - 1)).card?.id).not.toBe(card.id)
  })

  it('counts today\'s completed tasks but not skips', async () => {
    only(content, 'exercise')
    const task = await content.pickTask()
    await content.recordResult(task, 'done')
    await content.recordResult(task, 'skipped')
    await content.recordResult(task, 'done')
    expect(await content.todayStats()).toBe(2)
  })
})

describe('BreakContent.saveSettings', () => {
  it('cleans up bad values before writing', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'cat-break-'))
    const content = new BreakContent(dir)
    await content.init()
    await content.saveSettings(
      {
        ...content.config,
        thinkSeconds: 1,
        categories: [
          { id: 'exercise', name: '动一动', emoji: '🏃', kind: 'list', weight: -3, items: ['  深蹲  ', ''] },
          { id: 'x', name: '空的', emoji: '', kind: 'list', weight: 2, items: [] }
        ]
      },
      [{ id: '', front: ' 新卡 ', back: '答案', box: 0, due: 0 }, { id: 'x', front: '  ', back: '', box: 1, due: 0 }]
    )
    const config = JSON.parse(readFileSync(content.configFile, 'utf-8'))
    expect(config.thinkSeconds).toBe(5)
    expect(config.categories).toHaveLength(1)
    expect(config.categories[0].items).toEqual(['深蹲'])
    expect(config.categories[0].weight).toBe(0)
    const { cards } = await content.readCards()
    expect(cards).toHaveLength(1)
    expect(cards[0].front).toBe('新卡')
    expect(cards[0].id).toBeTruthy()
    expect(cards[0].box).toBe(1)
  })
})

describe('task categories', () => {
  it('migrates the old weights / exercises / reading config, keeping edits', () => {
    const cats = migrateLegacyConfig({
      weights: { exercise: 3, read: 0, card: 5 },
      exercises: ['练背 20', '抻筋'],
      reading: { text: '读 5 页书', appPath: '/Applications/微信读书.app', url: 'https://weread.qq.com/' }
    })
    expect(cats.map((c) => [c.id, c.weight])).toEqual([['exercise', 3], ['read', 0], ['card', 5]])
    expect(cats[0].items).toEqual(['练背 20', '抻筋'])
    expect(cats[1].items).toEqual(['读 5 页书'])
    expect(cats[1].open).toEqual({ target: '微信读书', fallbackUrl: 'https://weread.qq.com/' })
  })

  it('rewrites an old config file to the new format on load', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'cat-break-'))
    writeFileSync(join(dir, 'config.json'), JSON.stringify({ thinkSeconds: 30, weights: { exercise: 1, read: 1, card: 1 }, exercises: ['抻筋'] }))
    const content = new BreakContent(dir)
    await content.init()
    expect(content.config.thinkSeconds).toBe(30)
    const onDisk = JSON.parse(readFileSync(content.configFile, 'utf-8'))
    expect(onDisk.weights).toBeUndefined()
    expect(onDisk.categories[0].items).toEqual(['抻筋'])
  })

  it('offers a user-added type with its open button', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'cat-break-'))
    const content = new BreakContent(dir)
    await content.init()
    content.config.categories = cleanCategories([
      ...content.config.categories.map((c) => ({ ...c, weight: 0 })),
      { id: 'water', name: '喝水', emoji: '💧', kind: 'list', weight: 5, items: ['喝一杯水'] },
      { id: 'words', name: '背单词', emoji: '🔤', kind: 'list', weight: 0, items: [], open: { target: 'https://example.com' } }
    ])
    const task = await content.pickTask()
    expect(task).toMatchObject({ type: 'water', kind: 'list', name: '喝水', emoji: '💧', title: '喝一杯水' })
    expect(task.openLabel).toBeUndefined()

    only(content, 'words')
    const words = await content.pickTask()
    expect(words.title).toBe('背单词')
    expect(words.openLabel).toBe('打开链接')
  })

  it('keeps ids unique and falls back to defaults when everything is removed', () => {
    const cats = cleanCategories([
      { id: 'a', name: 'A', emoji: 'a', kind: 'list', weight: 1, items: ['x'] },
      { id: 'a', name: 'B', emoji: 'b', kind: 'list', weight: 1, items: ['y'] }
    ])
    expect(new Set(cats.map((c) => c.id)).size).toBe(2)
    expect(cleanCategories([]).length).toBeGreaterThan(0)
  })
})

describe('course decks and the inbox', () => {
  async function setup() {
    const dir = mkdtempSync(join(tmpdir(), 'cat-break-'))
    const content = new BreakContent(dir)
    await content.init()
    content.config.categories = cleanCategories([
      { id: 'c51', name: 'COURSE-A', emoji: '🤖', kind: 'cards', weight: 1, items: [], deck: 'COURSE-A' },
      { id: 'card', name: '复习卡片', emoji: '🧠', kind: 'cards', weight: 0, items: [] }
    ])
    return { dir, content }
  }

  it('imports inbox files in order, skips duplicates and moves the file away', async () => {
    const { dir, content } = await setup()
    const inbox = (name: string, body: unknown): void => writeFileSync(join(dir, 'inbox', name), JSON.stringify(body))
    inbox('2026-10-25-course-a.json', {
      deck: 'COURSE-A',
      cards: [
        { front: 'What is supervised learning?', frontZh: '什么是监督学习？', back: 'Learning from labelled pairs (x, y).', backZh: '从带标签的 (x, y) 学习。', source: 'L1 · p.12' },
        { front: 'Which loss does linear regression minimise?', back: 'Squared error = Gaussian MLE.', choices: ['Hinge', 'Squared error', '0-1'], answerIndex: 1, source: 'L2 · p.8' },
        { front: '   ' },
        { front: 'Bad quiz', back: 'x', choices: ['only one'], answerIndex: 3 }
      ]
    })
    expect(await content.importInbox(1000)).toBe(3)
    // the same card again is skipped
    inbox('again.json', { deck: 'COURSE-A', cards: [{ front: 'What is supervised learning?', back: 'dup' }] })
    writeFileSync(join(dir, 'inbox', 'broken.json'), '{nope')
    expect(await content.importInbox(2000)).toBe(0)

    const deck = (await content.readCards()).cards.filter((c) => c.deck === 'COURSE-A')
    expect(deck.map((c) => c.source)).toEqual(['L1 · p.12', 'L2 · p.8', undefined])
    expect(deck[0]).toMatchObject({ frontZh: '什么是监督学习？', backZh: '从带标签的 (x, y) 学习。' })
    expect(deck[1]).toMatchObject({ choices: ['Hinge', 'Squared error', '0-1'], answerIndex: 1, box: 1 })
    expect(deck[2].choices).toBeUndefined()
    expect(readdirSync(join(dir, 'inbox')).filter((f) => f.endsWith('.json'))).toEqual([])
    expect(readdirSync(join(dir, 'inbox', 'imported')).sort()).toEqual(['2026-10-25-course-a.json', 'again.json'])
    expect(readdirSync(join(dir, 'inbox', 'failed'))).toEqual(['broken.json'])
  })

  it('a course type only offers its own cards, earliest first', async () => {
    const { dir, content } = await setup()
    writeFileSync(join(dir, 'inbox', 'a.json'), JSON.stringify({
      deck: 'COURSE-A',
      cards: [{ front: 'first', back: '1' }, { front: 'second', back: '2', choices: ['a', 'b'], answerIndex: 0 }]
    }))
    await content.importInbox(1000)
    const t1 = await content.pickTask(5000)
    expect(t1).toMatchObject({ type: 'c51', kind: 'cards', title: '复习一张卡片', dueCount: 2 })
    expect(t1.card!.front).toBe('first')
    await content.recordResult(t1, 'remembered', 5000)
    const t2 = await content.pickTask(5000)
    expect(t2.card!.front).toBe('second')
    expect(t2.title).toBe('小测验')
  })
})

describe('再来一张', () => {
  it('keeps offering cards of the same course until none are due', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'cat-break-'))
    const content = new BreakContent(dir)
    await content.init()
    content.config.categories = cleanCategories([
      { id: 'exercise', name: '动一动', emoji: '🏃', kind: 'list', weight: 9, items: ['深蹲'] },
      { id: 'c51', name: 'COURSE-A', emoji: '🤖', kind: 'cards', weight: 1, items: [], deck: 'COURSE-A' }
    ])
    writeFileSync(join(dir, 'inbox', 'a.json'), JSON.stringify({ deck: 'COURSE-A', cards: [{ front: 'one', back: '1' }, { front: 'two', back: '2' }] }))
    await content.importInbox(1000)
    const first = (await content.pickMore('c51', 5000))!
    expect(first.card!.front).toBe('one')
    await content.recordResult(first, 'remembered', 5000)
    const second = (await content.pickMore('c51', 5000))!
    expect(second.card!.front).toBe('two')
    await content.recordResult(second, 'forgot', 5000)
    expect(await content.pickMore('c51', 5000)).toBeNull()
    // weights are untouched afterwards
    expect(content.config.categories.map((c) => c.weight)).toEqual([9, 1])
  })
})
