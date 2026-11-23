import { describe, it, expect } from 'vitest'
import { discoverPngPacks, fillMissingStates } from './pngPacks'

describe('png sticker packs', () => {
  it('fills missing states from idle / working / done', () => {
    const faces = fillMissingStates({ idle: 'i.png', working: 'w.png', done: 'd.png' })
    expect(faces.thinking).toBe('w.png')
    expect(faces.reading).toBe('w.png')
    expect(faces.waiting).toBe('d.png')
    expect(faces.error).toBe('i.png')
  })

  it('keeps a state image when the pack has its own', () => {
    const faces = fillMissingStates({ idle: 'i.png', working: 'w.png', done: 'd.png', error: 'e.png' })
    expect(faces.error).toBe('e.png')
  })

  it('finds the 赞比 and 啵比 packs with Chinese names', () => {
    const packs = discoverPngPacks()
    expect(packs.find((p) => p.id === 'zanbi')?.name).toBe('赞比（小兔）')
    expect(packs.find((p) => p.id === 'bobi')?.name).toBe('啵比（小猪）')
  })
})
