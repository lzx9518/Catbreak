import type { ReactNode } from 'react'
import type { PetState } from '../../shared/types'
import { discoverPngPacks, customPack } from './pngPacks'
import { svgPack } from './svgPack'

type StickerPackType = 'svg' | 'png'

interface StickerPackBase {
  id: string
  name: string
  type: StickerPackType
}

export interface SvgStickerPack extends StickerPackBase {
  type: 'svg'
  faces: Record<PetState, ReactNode>
}

export interface PngStickerPack extends StickerPackBase {
  type: 'png'
  faces: Record<PetState, string>
}

export type StickerPack = SvgStickerPack | PngStickerPack

const pngPacks = discoverPngPacks()
// The orange cat comes first: it is the default pet.
const PACKS: StickerPack[] = [...pngPacks.filter((p) => p.id === 'cat'), ...pngPacks.filter((p) => p.id !== 'cat'), svgPack]

export function getPackById(id: string): StickerPack {
  return PACKS.find((p) => p.id === id) ?? PACKS[0]
}

export function getAvailablePacks(): StickerPack[] {
  return PACKS
}

/** Like getPackById, but 'custom' loads the user's own images from the main process. */
export async function loadPack(id: string): Promise<StickerPack> {
  if (id !== 'custom') return getPackById(id)
  const faces = await window.electronAPI.getCustomPet?.()
  return faces?.idle ? customPack(faces) : getPackById('cat')
}
