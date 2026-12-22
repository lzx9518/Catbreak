import { readdir, readFile, copyFile, mkdir, rm, stat } from 'fs/promises'
import { existsSync } from 'fs'
import { join, extname, basename } from 'path'
import { homedir } from 'os'
import type { PetState } from '../shared/types'

/** The user's own pet images live here, one file per state (idle.png, done.gif, ...). */
export const CUSTOM_PET_DIR = join(homedir(), '.cat-break', 'custom-pet')

export const PET_STATES: PetState[] = ['idle', 'thinking', 'working', 'reading', 'waiting', 'done', 'error']

const MIME: Record<string, string> = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp'
}
export const IMAGE_EXTENSIONS = Object.keys(MIME).map((e) => e.slice(1))

const MAX_BYTES = 8 * 1024 * 1024

/** Friendly file names people may use instead of the English state names. */
const ALIASES: Record<string, PetState> = {
  平时: 'idle', 待机: 'idle', 默认: 'idle',
  思考: 'thinking', 思考中: 'thinking',
  干活: 'working', 工作: 'working', 工作中: 'working',
  读: 'reading', 看文件: 'reading',
  等待: 'waiting', 等你: 'waiting', 确认: 'waiting',
  做完: 'done', 完成: 'done', 开心: 'done',
  出错: 'error', 错误: 'error'
}

export function stateForFile(path: string): PetState | null {
  const name = basename(path, extname(path)).trim().toLowerCase()
  if ((PET_STATES as string[]).includes(name)) return name as PetState
  return ALIASES[name] ?? null
}

const isImage = (path: string): boolean => extname(path).toLowerCase() in MIME

/**
 * Work out which picked file becomes which state.
 * One image: it is used for every state. Several (or a folder): matched by file name;
 * if none of them is named idle, the first one becomes idle so the pet always has a face.
 */
export function planCustomPet(files: string[]): Array<{ state: PetState; file: string }> {
  const images = files.filter(isImage).sort()
  if (images.length === 0) return []
  if (images.length === 1) return [{ state: 'idle', file: images[0] }]
  const plan = new Map<PetState, string>()
  for (const file of images) {
    const state = stateForFile(file)
    if (state && !plan.has(state)) plan.set(state, file)
  }
  if (!plan.has('idle')) {
    const unused = images.find((f) => ![...plan.values()].includes(f)) ?? images[0]
    plan.set('idle', unused)
  }
  return [...plan.entries()].map(([state, file]) => ({ state, file }))
}

/** Expand picked folders into the images inside them (not recursive). */
async function expandPicked(paths: string[]): Promise<string[]> {
  const out: string[] = []
  for (const p of paths) {
    const info = await stat(p)
    if (info.isDirectory()) {
      for (const name of await readdir(p)) out.push(join(p, name))
    } else {
      out.push(p)
    }
  }
  return out
}

export interface ImportResult {
  states: PetState[]
  skipped: string[]
}

/** Replace the custom pet with the picked images. Throws if nothing usable was picked. */
export async function importCustomPet(paths: string[], dir: string = CUSTOM_PET_DIR): Promise<ImportResult> {
  const files = await expandPicked(paths)
  const skipped: string[] = []
  const usable: string[] = []
  for (const f of files.filter(isImage)) {
    if ((await stat(f)).size > MAX_BYTES) skipped.push(basename(f))
    else usable.push(f)
  }
  const plan = planCustomPet(usable)
  if (plan.length === 0) throw new Error('没有找到能用的图片（支持 PNG、JPG、GIF、WebP，每张不超过 8 MB）')
  await rm(dir, { recursive: true, force: true })
  await mkdir(dir, { recursive: true })
  for (const { state, file } of plan) {
    await copyFile(file, join(dir, state + extname(file).toLowerCase()))
  }
  return { states: plan.map((p) => p.state), skipped }
}

export function hasCustomPet(dir: string = CUSTOM_PET_DIR): boolean {
  return existsSync(dir)
}

/** The saved custom images as data URLs, keyed by state; null if there is no custom pet. */
export async function readCustomPet(dir: string = CUSTOM_PET_DIR): Promise<Partial<Record<PetState, string>> | null> {
  if (!existsSync(dir)) return null
  const faces: Partial<Record<PetState, string>> = {}
  for (const name of await readdir(dir)) {
    const state = stateForFile(name)
    const mime = MIME[extname(name).toLowerCase()]
    if (!state || !mime || faces[state]) continue
    const data = await readFile(join(dir, name))
    faces[state] = `data:${mime};base64,${data.toString('base64')}`
  }
  return faces.idle ? faces : null
}
