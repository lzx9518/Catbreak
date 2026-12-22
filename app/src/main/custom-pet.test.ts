// @vitest-environment node
import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import { mkdtemp, writeFile, mkdir, readdir, rm } from 'fs/promises'
import { tmpdir } from 'os'
import { join } from 'path'
import { planCustomPet, stateForFile, importCustomPet, readCustomPet } from './custom-pet'

describe('stateForFile', () => {
  it('reads English and Chinese state names, ignoring case', () => {
    expect(stateForFile('/a/Done.PNG')).toBe('done')
    expect(stateForFile('/a/思考.gif')).toBe('thinking')
    expect(stateForFile('/a/my-cat.png')).toBeNull()
  })
})

describe('planCustomPet', () => {
  it('uses a single image for idle (every state borrows it)', () => {
    expect(planCustomPet(['/a/my-cat.png'])).toEqual([{ state: 'idle', file: '/a/my-cat.png' }])
  })
  it('matches several images by name and ignores non-images', () => {
    const plan = planCustomPet(['/a/idle.png', '/a/done.gif', '/a/notes.txt'])
    expect(plan).toEqual(expect.arrayContaining([{ state: 'idle', file: '/a/idle.png' }, { state: 'done', file: '/a/done.gif' }]))
    expect(plan).toHaveLength(2)
  })
  it('makes sure there is an idle face even when no file is named idle', () => {
    const plan = planCustomPet(['/a/done.png', '/a/random.png'])
    expect(plan.find((p) => p.state === 'idle')?.file).toBe('/a/random.png')
  })
  it('returns nothing when no image was picked', () => {
    expect(planCustomPet(['/a/readme.md'])).toEqual([])
  })
})

describe('importCustomPet + readCustomPet', () => {
  let tmp: string
  let dest: string
  beforeEach(async () => {
    tmp = await mkdtemp(join(tmpdir(), 'cat-pet-'))
    dest = join(tmp, 'custom-pet')
  })
  afterEach(async () => {
    await rm(tmp, { recursive: true, force: true })
  })

  it('copies a picked folder by state and reads it back as data URLs', async () => {
    const src = join(tmp, 'pics')
    await mkdir(src)
    await writeFile(join(src, 'idle.png'), 'a')
    await writeFile(join(src, 'done.jpg'), 'b')
    await writeFile(join(src, 'notes.txt'), 'x')

    const result = await importCustomPet([src], dest)
    expect(result.states.sort()).toEqual(['done', 'idle'])
    expect((await readdir(dest)).sort()).toEqual(['done.jpg', 'idle.png'])

    const faces = await readCustomPet(dest)
    expect(faces?.idle).toBe('data:image/png;base64,' + Buffer.from('a').toString('base64'))
    expect(faces?.done?.startsWith('data:image/jpeg;base64,')).toBe(true)
  })

  it('replaces the previous custom pet', async () => {
    await writeFile(join(tmp, 'done.png'), 'a')
    await writeFile(join(tmp, 'idle.png'), 'a')
    await importCustomPet([join(tmp, 'done.png'), join(tmp, 'idle.png')], dest)
    await writeFile(join(tmp, 'new.gif'), 'b')
    await importCustomPet([join(tmp, 'new.gif')], dest)
    expect(await readdir(dest)).toEqual(['idle.gif'])
  })

  it('refuses when nothing usable was picked, keeping the old pet', async () => {
    await writeFile(join(tmp, 'idle.png'), 'a')
    await importCustomPet([join(tmp, 'idle.png')], dest)
    await writeFile(join(tmp, 'a.txt'), 'x')
    await expect(importCustomPet([join(tmp, 'a.txt')], dest)).rejects.toThrow(/没有找到能用的图片/)
    expect(await readdir(dest)).toEqual(['idle.png'])
  })

  it('reads nothing when there is no custom pet', async () => {
    expect(await readCustomPet(join(tmp, 'missing'))).toBeNull()
  })
})
