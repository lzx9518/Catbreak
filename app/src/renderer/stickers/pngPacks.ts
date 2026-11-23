import type { PngStickerPack } from './index'
import type { PetState } from '../../shared/types'

// Glob all PNG stickers at build time
const stickerModules = import.meta.glob<{ default: string }>(
  '../assets/stickers/*/*.png',
  { eager: true }
)

// Parse paths and group by pack folder
// Path format: ../assets/stickers/{packId}/{state}.png
export function discoverPngPacks(): PngStickerPack[] {
  const packs = new Map<string, Partial<Record<PetState, string>>>()

  for (const [path, module] of Object.entries(stickerModules)) {
    const match = path.match(/\/stickers\/([^/]+)\/([^/]+)\.png$/)
    if (!match) continue

    const [, packId, state] = match
    if (!packs.has(packId)) packs.set(packId, {})
    packs.get(packId)![state as PetState] = module.default
  }

  // A pack needs at least idle / working / done; other states borrow the closest image.
  const requiredStates: PetState[] = ['idle', 'working', 'done']

  return Array.from(packs.entries())
    .filter(([, faces]) => requiredStates.every((s) => s in faces))
    .map(([id, faces]) => ({
      id,
      name: PACK_NAMES[id] ?? id.charAt(0).toUpperCase() + id.slice(1),
      type: 'png' as const,
      faces: fillMissingStates(faces)
    }))
}

const PACK_NAMES: Record<string, string> = {
  zanbi: '赞比（小兔）',
  bobi: '啵比（小猪）'
}

// thinking / reading look like working; waiting (needs you) reuses the waving "done" pose.
const FALLBACK_STATE: Record<PetState, PetState> = {
  idle: 'idle',
  working: 'working',
  done: 'done',
  thinking: 'working',
  reading: 'working',
  waiting: 'done',
  error: 'idle'
}

export function fillMissingStates(faces: Partial<Record<PetState, string>>): Record<PetState, string> {
  const states = Object.keys(FALLBACK_STATE) as PetState[]
  return Object.fromEntries(
    states.map((s) => [s, faces[s] ?? faces[FALLBACK_STATE[s]]!])
  ) as Record<PetState, string>
}
