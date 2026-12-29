import { type ReactNode, type MouseEvent, useState, useEffect, useRef } from 'react'
import { useStateTransition } from '../hooks/useStateTransition'
import { getPackById, loadPack, type StickerPack } from '../stickers'
import type { PetState } from '../../shared/types'
import './Pet.css'

interface PetProps {
  state: PetState
  /** Called when the pet is clicked (not dragged). */
  onPoke?: () => void
}

// Moving less than this between press and release counts as a click, not a drag.
const CLICK_SLOP_PX = 4
const POKE_FACE_MS = 1400
const POKE_ANIMATIONS = ['poke-hop', 'poke-wiggle', 'poke-hearts'] as const
type PokeAnimation = (typeof POKE_ANIMATIONS)[number]

export function Pet({ state, onPoke }: PetProps): ReactNode {
  const [poke, setPoke] = useState<{ n: number; anim: PokeAnimation } | null>(null)
  const { currentState, isTransitioning } = useStateTransition<PetState>(poke ? 'done' : state)
  const [pack, setPack] = useState<StickerPack>(() => getPackById('default'))
  const lastAnim = useRef<PokeAnimation | null>(null)

  useEffect(() => {
    // Load initial pack from main process
    window.electronAPI.getActivePack()
      .then(loadPack)
      .then(setPack)
      .catch(() => {
        // Keep default pack on error
      })

    // Listen for pack changes (a new custom image arrives as another 'custom' change, so always reload)
    const cleanup = window.electronAPI.onPackChanged((packId) => {
      loadPack(packId).then(setPack).catch(() => {})
    })

    return cleanup
  }, [])

  // The happy face lasts a moment after the last poke.
  useEffect(() => {
    if (!poke) return
    const timer = setTimeout(() => setPoke(null), POKE_FACE_MS)
    return () => clearTimeout(timer)
  }, [poke])

  const startPoke = (): void => {
    const choices = POKE_ANIMATIONS.filter((a) => a !== lastAnim.current)
    const anim = choices[Math.floor(Math.random() * choices.length)]
    lastAnim.current = anim
    setPoke((p) => ({ n: (p?.n ?? 0) + 1, anim }))
    onPoke?.()
  }

  const handleContextMenu = (e: MouseEvent<HTMLDivElement>): void => {
    e.preventDefault()
    window.electronAPI.showPackMenu()
  }

  const handleMouseDown = (e: MouseEvent<HTMLDivElement>): void => {
    if (e.button !== 0) return // Left click only
    e.preventDefault()

    const startX = e.screenX
    const startY = e.screenY
    let dragged = false
    const petBottom = Math.round(window.innerHeight - e.currentTarget.getBoundingClientRect().bottom)
    window.electronAPI.dragStart(e.screenX, e.screenY, petBottom)

    const handleMouseMove = (e: globalThis.MouseEvent): void => {
      if (Math.abs(e.screenX - startX) > CLICK_SLOP_PX || Math.abs(e.screenY - startY) > CLICK_SLOP_PX) dragged = true
      window.electronAPI.dragMove(e.screenX, e.screenY)
    }

    const handleMouseUp = (): void => {
      window.electronAPI.dragEnd()
      document.removeEventListener('mousemove', handleMouseMove)
      document.removeEventListener('mouseup', handleMouseUp)
      if (!dragged) startPoke()
    }

    document.addEventListener('mousemove', handleMouseMove)
    document.addEventListener('mouseup', handleMouseUp)
  }

  return (
    <div
      className={`pet-container ${isTransitioning ? 'transitioning' : ''} pet-${currentState}`}
      onContextMenu={handleContextMenu}
      onMouseDown={handleMouseDown}
    >
      {/* Keyed so every poke restarts its animation */}
      <div key={poke?.n ?? 0} className={`pet-poke ${poke ? poke.anim : ''}`} data-testid="pet-poke">
        {pack.type === 'svg' ? (
          pack.faces[currentState]
        ) : (
          <img src={pack.faces[currentState]} alt={currentState} className="pet-image" draggable={false} />
        )}
        {poke?.anim === 'poke-hearts' && (
          <>
            <span className="poke-heart h1">❤</span>
            <span className="poke-heart h2">❤</span>
            <span className="poke-heart h3">❤</span>
          </>
        )}
      </div>
    </div>
  )
}
