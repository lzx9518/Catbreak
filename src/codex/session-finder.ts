/**
 * Finds Codex session files.
 *
 * Codex (CLI and desktop app) writes each thread to
 * ~/.codex/sessions/YYYY/MM/DD/rollout-*.jsonl and keeps appending to that file when an
 * old thread is resumed, so every file matters, not just today's.
 */

import { readdir } from 'fs/promises'
import { join } from 'path'
import { homedir } from 'os'

export const CODEX_HOME = join(homedir(), '.codex')
export const SESSIONS_DIR = join(CODEX_HOME, 'sessions')

async function numericDirs(dir: string): Promise<string[]> {
  try {
    return (await readdir(dir)).filter((name) => /^\d+$/.test(name)).map((name) => join(dir, name))
  } catch {
    return []
  }
}

/** All rollout files under the sessions directory. Empty when it doesn't exist (yet). */
export async function listSessionFiles(root: string = SESSIONS_DIR): Promise<string[]> {
  const found: string[] = []
  for (const year of await numericDirs(root)) {
    for (const month of await numericDirs(year)) {
      for (const day of await numericDirs(month)) {
        try {
          for (const file of await readdir(day)) {
            if (file.startsWith('rollout-') && file.endsWith('.jsonl')) found.push(join(day, file))
          }
        } catch {
          // Directory vanished mid-scan
        }
      }
    }
  }
  return found
}
