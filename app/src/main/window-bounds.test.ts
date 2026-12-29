import { describe, expect, it } from 'vitest'
import { keepOnScreen, keepPetOnScreen } from './window-bounds'

const area = { x: 0, y: 30, width: 1352, height: 780 }

describe('keepOnScreen', () => {
  it('leaves a window that is already inside alone', () => {
    const win = { x: 500, y: 200, width: 200, height: 280 }
    expect(keepOnScreen(win, area)).toEqual(win)
  })

  it('pulls back a pet dropped below the bottom edge', () => {
    expect(keepOnScreen({ x: 0, y: 360, width: 300, height: 720 }, area)).toEqual({ x: 0, y: 90, width: 300, height: 720 })
  })

  it('pulls back from the other edges', () => {
    expect(keepOnScreen({ x: -150, y: -90, width: 200, height: 280 }, area)).toMatchObject({ x: 0, y: 30 })
    expect(keepOnScreen({ x: 1300, y: 100, width: 200, height: 280 }, area)).toMatchObject({ x: 1152, y: 100 })
  })

  it('works on a second display with negative coordinates', () => {
    const left = { x: -1920, y: 0, width: 1920, height: 1080 }
    expect(keepOnScreen({ x: -2000, y: 1000, width: 200, height: 280 }, left)).toMatchObject({ x: -1920, y: 800 })
  })

  it('keeps the bottom-right corner visible when the window is too tall', () => {
    expect(keepOnScreen({ x: 0, y: 30, width: 300, height: 720 }, { ...area, height: 600 })).toMatchObject({ y: -90 })
  })
})

describe('keepPetOnScreen', () => {
  const display = { bounds: { x: 0, y: 0, width: 1352, height: 878 }, workArea: area }
  const small = { width: 200, height: 280 }
  const withCard = { width: 300, height: 720 }

  it('lets the pet reach every edge, past the transparent part of the window', () => {
    // Pet box is 38px in from the window's sides and 116px below its top (petBottom 40).
    expect(keepPetOnScreen({ x: -900, y: -900, ...small }, 40, display)).toMatchObject({ x: -62, y: -86 })
    expect(keepPetOnScreen({ x: 9000, y: 9000, ...small }, 40, display)).toMatchObject({ x: 1214, y: 662 })
  })

  it('allows the same pet positions while a card is open', () => {
    const pet = (w: { x: number; y: number; width: number; height: number }): number[] => [w.x + w.width / 2, w.y + w.height]
    for (const p of [{ x: -900, y: -900 }, { x: 9000, y: 9000 }]) {
      expect(pet(keepPetOnScreen({ ...p, ...withCard }, 40, display))).toEqual(pet(keepPetOnScreen({ ...p, ...small }, 40, display)))
    }
  })

  it('leaves a pet that is on screen alone', () => {
    const win = { x: -30, y: 640, ...small }
    expect(keepPetOnScreen(win, 40, display)).toEqual(win)
  })
})
