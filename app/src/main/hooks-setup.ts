import { readFile, mkdir, writeFile, copyFile } from 'fs/promises'
import { existsSync } from 'fs'
import { join, dirname } from 'path'
import { homedir } from 'os'

export const STATUS_DIR = join(homedir(), '.cat-break')
export const COMPANION_HOOKS_DIR = join(STATUS_DIR, 'hooks')
export const CLAUDE_DIR = join(homedir(), '.claude')
export const CLAUDE_SETTINGS_FILE = join(CLAUDE_DIR, 'settings.json')

/** `nodeCommand` runs the hook script: a node binary, or the app's own Electron in node mode. */
export function createHookConfig(hookScriptPath: string, nodeCommand = 'node'): Record<string, unknown[]> {
  const command = `${nodeCommand} "${hookScriptPath}"`
  return {
    UserPromptSubmit: [{ hooks: [{ type: 'command', command }] }],
    PreToolUse: [{ matcher: '*', hooks: [{ type: 'command', command }] }],
    PostToolUse: [{ matcher: '*', hooks: [{ type: 'command', command }] }],
    Stop: [{ hooks: [{ type: 'command', command }] }],
    Notification: [{ hooks: [{ type: 'command', command }] }]
  }
}

export async function isHookConfigured(): Promise<boolean> {
  // Verify the hook script file exists
  const destPath = join(COMPANION_HOOKS_DIR, 'status-reporter.js')
  if (!existsSync(destPath)) {
    return false
  }

  try {
    const content = await readFile(CLAUDE_SETTINGS_FILE, 'utf-8')
    const settings = JSON.parse(content)
    // Check if any hook references cat-break (or old claude-companion name)
    const hooksStr = JSON.stringify(settings.hooks || {})
    return hooksStr.includes('cat-break') || hooksStr.includes('claude-companion')
  } catch {
    return false
  }
}

export interface SetupHooksOptions {
  getHookSourcePath: () => string
  nodeCommand?: string
}

/** Resolves true when the hooks are in place (already, or newly written). */
export async function setupHooks(options: SetupHooksOptions): Promise<boolean> {
  // Check if hooks are already configured
  if (await isHookConfigured()) {
    console.log('Cat Break hooks already configured')
    return true
  }

  console.log('Setting up Cat Break hooks...')

  // Ensure directories exist
  if (!existsSync(COMPANION_HOOKS_DIR)) {
    await mkdir(COMPANION_HOOKS_DIR, { recursive: true })
  }
  if (!existsSync(CLAUDE_DIR)) {
    await mkdir(CLAUDE_DIR, { recursive: true })
  }

  // Copy hook script to ~/.cat-break/hooks/
  const sourcePath = options.getHookSourcePath()
  const destPath = join(COMPANION_HOOKS_DIR, 'status-reporter.js')

  if (!existsSync(sourcePath)) {
    console.error('Hook source not found:', sourcePath)
    return false
  }

  await copyFile(sourcePath, destPath)
  console.log('Copied hook script to', destPath)

  // Copy lib/status-writer.js (required by the hook script)
  const libSourcePath = join(dirname(sourcePath), '..', 'lib', 'status-writer.js')
  if (!existsSync(libSourcePath)) {
    console.error('Lib source not found:', libSourcePath)
    return false
  }
  const libDestDir = join(STATUS_DIR, 'lib')
  if (!existsSync(libDestDir)) {
    await mkdir(libDestDir, { recursive: true })
  }
  await copyFile(libSourcePath, join(libDestDir, 'status-writer.js'))
  console.log('Copied lib/status-writer.js to', libDestDir)

  // Read existing Claude settings or create new
  let claudeSettings: Record<string, unknown> = {}
  if (existsSync(CLAUDE_SETTINGS_FILE)) {
    // Create backup BEFORE attempting to parse
    const backupFile = `${CLAUDE_SETTINGS_FILE}.backup-${Date.now()}`
    await copyFile(CLAUDE_SETTINGS_FILE, backupFile)
    console.log('Backed up settings to', backupFile)

    try {
      const content = await readFile(CLAUDE_SETTINGS_FILE, 'utf-8')
      claudeSettings = JSON.parse(content)
    } catch {
      console.warn('Could not parse existing settings, starting fresh (backup saved)')
      claudeSettings = {}
    }
  }

  // Merge hooks
  if (!claudeSettings.hooks) {
    claudeSettings.hooks = {}
  }
  const hooks = claudeSettings.hooks as Record<string, unknown[]>
  const newHooks = createHookConfig(destPath, options.nodeCommand)

  for (const [eventName, eventHooks] of Object.entries(newHooks)) {
    if (!hooks[eventName]) {
      hooks[eventName] = []
    }
    // Check if cat-break hook already exists (also match old name for upgrades)
    const hookArray = hooks[eventName] as Array<{ hooks?: Array<{ command?: string }> }>
    const existingIndex = hookArray.findIndex(
      (h) => h.hooks?.some((hook) =>
        hook.command?.includes('cat-break') || hook.command?.includes('claude-companion')
      )
    )
    if (existingIndex >= 0) {
      hookArray[existingIndex] = eventHooks[0] as (typeof hookArray)[number]
    } else {
      hookArray.push(eventHooks[0] as (typeof hookArray)[number])
    }
  }

  // Write updated settings
  await writeFile(CLAUDE_SETTINGS_FILE, JSON.stringify(claudeSettings, null, 2))
  console.log('Updated Claude settings at', CLAUDE_SETTINGS_FILE)
  return true
}

/** Remove Cat Break's hooks from ~/.claude/settings.json, keeping every other setting (a backup is kept). */
export async function removeHooks(): Promise<boolean> {
  if (!existsSync(CLAUDE_SETTINGS_FILE)) return true
  const content = await readFile(CLAUDE_SETTINGS_FILE, 'utf-8')
  const settings = JSON.parse(content) as { hooks?: Record<string, Array<{ hooks?: Array<{ command?: string }> }>> }
  if (!settings.hooks) return true
  await copyFile(CLAUDE_SETTINGS_FILE, `${CLAUDE_SETTINGS_FILE}.backup-${Date.now()}`)
  const ours = (h: { hooks?: Array<{ command?: string }> }): boolean =>
    h.hooks?.some((hook) => hook.command?.includes('.cat-break') || hook.command?.includes('claude-companion')) ?? false
  for (const [event, list] of Object.entries(settings.hooks)) {
    if (!Array.isArray(list)) continue
    const kept = list.filter((h) => !ours(h))
    if (kept.length) settings.hooks[event] = kept
    else delete settings.hooks[event]
  }
  await writeFile(CLAUDE_SETTINGS_FILE, JSON.stringify(settings, null, 2))
  return true
}
