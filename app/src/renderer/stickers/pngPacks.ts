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

  // A pack needs at least an idle image; other states borrow the closest one.
  const requiredStates: PetState[] = ['idle']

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
  cat: '小猫',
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
    states.map((s) => [s, faces[s] ?? faces[FALLBACK_STATE[s]] ?? faces.idle!])
  ) as Record<PetState, string>
}

/** The user's own images: any state they didn't supply borrows the closest one, ending at idle. */
export function customPack(faces: Partial<Record<PetState, string>>): PngStickerPack {
  const states = Object.keys(FALLBACK_STATE) as PetState[]
  const pick = (s: PetState): string => faces[s] ?? faces[FALLBACK_STATE[s]] ?? faces.idle ?? Object.values(faces)[0] ?? ''
  return {
    id: 'custom',
    name: '我的形象',
    type: 'png',
    faces: Object.fromEntries(states.map((s) => [s, pick(s)])) as Record<PetState, string>
  }
}
