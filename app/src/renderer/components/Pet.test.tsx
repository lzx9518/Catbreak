import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, act } from '@testing-library/react'
import { Pet } from './Pet'
import type { FullElectronAPI } from '../../shared/types'

describe('Pet poke', () => {
  beforeEach(() => {
    window.electronAPI = {
      getActivePack: vi.fn().mockResolvedValue('cat'),
      onPackChanged: vi.fn(() => () => {}),
      dragStart: vi.fn(),
      dragMove: vi.fn(),
      dragEnd: vi.fn(),
      showPackMenu: vi.fn()
    } as unknown as FullElectronAPI
  })

  const press = (el: Element, from: [number, number], to: [number, number]): void => {
    fireEvent.mouseDown(el, { button: 0, screenX: from[0], screenY: from[1] })
    fireEvent.mouseMove(document, { screenX: to[0], screenY: to[1] })
    fireEvent.mouseUp(document)
  }

  it('reacts to a click with an animation and a happy face', () => {
    vi.useFakeTimers()
    const onPoke = vi.fn()
    const { container } = render(<Pet state="idle" onPoke={onPoke} />)
    press(screen.getByTestId('pet-poke'), [100, 100], [101, 101])

    expect(onPoke).toHaveBeenCalledTimes(1)
    expect(screen.getByTestId('pet-poke').className).toMatch(/poke-(hop|wiggle|hearts)/)
    act(() => { vi.advanceTimersByTime(200) })
    expect(container.querySelector('.pet-container')!.className).toContain('pet-done')

    // and calms down again afterwards
    act(() => { vi.advanceTimersByTime(1500) })
    act(() => { vi.advanceTimersByTime(200) })
    expect(container.querySelector('.pet-container')!.className).toContain('pet-idle')
    vi.useRealTimers()
  })

  it('does not react when dragged', () => {
    const onPoke = vi.fn()
    render(<Pet state="idle" onPoke={onPoke} />)
    press(screen.getByTestId('pet-poke'), [100, 100], [160, 130])
    expect(onPoke).not.toHaveBeenCalled()
    expect(window.electronAPI.dragMove).toHaveBeenCalled()
  })

  it('picks a different animation on the next poke', () => {
    render(<Pet state="idle" />)
    press(screen.getByTestId('pet-poke'), [0, 0], [0, 0])
    const first = screen.getByTestId('pet-poke').className
    press(screen.getByTestId('pet-poke'), [0, 0], [0, 0])
    expect(screen.getByTestId('pet-poke').className).not.toBe(first)
  })
})

describe('Pet custom image', () => {
  it('shows the user\'s own image when the custom pack is active', async () => {
    window.electronAPI = {
      getActivePack: vi.fn().mockResolvedValue('custom'),
      getCustomPet: vi.fn().mockResolvedValue({ idle: 'data:image/png;base64,QQ==' }),
      onPackChanged: vi.fn(() => () => {}),
      showPackMenu: vi.fn()
    } as unknown as FullElectronAPI
    render(<Pet state="thinking" />)
    const img = await screen.findByRole('img')
    expect(img.getAttribute('src')).toBe('data:image/png;base64,QQ==')
  })
})
