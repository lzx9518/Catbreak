import { app, BrowserWindow, dialog, ipcMain, screen, Menu, nativeImage, Notification, shell, Tray } from 'electron'
import { execFile } from 'child_process'
import { join } from 'path'
import { watch } from 'chokidar'
import { readFile, mkdir, writeFile } from 'fs/promises'
import { existsSync, appendFileSync, mkdirSync } from 'fs'
import { homedir } from 'os'
import type { Status, MultiSessionStatus, UsageInfo, SessionSource, BreakTask, BreakResult, BreakCallback, SettingsData, PushConfig } from '../shared/types'
import { startCodexWatcher, stopCodexWatcher } from './codex-watcher'
import { createStatusUpdateCoalescer } from './status-update-coalescer'
import { buildMultiSessionStatus, legacyToMultiSession, normalizeLegacyStatus, type SessionsFileFormat } from './status-state'
import { getStatusWatchOptions } from './status-watch-options'
import { keepOnScreen, keepPetOnScreen, type Rect } from './window-bounds'
import { BreakCoach, type CallbackReason } from './break-coach'
import { InterruptReader } from './interrupts'
import { BreakContent } from './break-content'
import { sendPhonePush } from './push'
import { callbackText } from '../shared/callback-text'
import { isHookConfigured, removeHooks, setupHooks } from './hooks-setup'
import { hasCustomPet, importCustomPet, readCustomPet, IMAGE_EXTENSIONS } from './custom-pet'

const STATUS_DIR = join(homedir(), '.cat-break')

// A packaged app has no terminal, so keep startup and crash notes in a file.
function logToFile(message: string): void {
  try {
    mkdirSync(STATUS_DIR, { recursive: true })
    appendFileSync(join(STATUS_DIR, 'app.log'), `${new Date().toISOString()} ${message}\n`)
  } catch {
    // nowhere left to report it
  }
}
process.on('uncaughtException', (err) => logToFile(`uncaught: ${err.stack ?? err}`))
process.on('unhandledRejection', (err) => logToFile(`unhandled: ${(err as Error)?.stack ?? err}`))
logToFile(`starting ${app.getVersion()} packaged=${app.isPackaged}`)
const STATUS_FILE = join(STATUS_DIR, 'status.json')
const SESSIONS_FILE = join(STATUS_DIR, 'sessions.json')
const SETTINGS_FILE = join(STATUS_DIR, 'settings.json')
const USAGE_FILE = join(STATUS_DIR, 'usage.json')
const debug = !!process.env.COMPANION_DEBUG
const STATUS_WATCH_DEBOUNCE_MS = 75
const USAGE_STALE_AFTER_SECONDS = 6 * 60 * 60

let mainWindow: BrowserWindow | null = null

// Sticker pack definitions (id and name only - renderer has the actual assets)
const STICKER_PACKS = [
  { id: 'bot1', name: 'Bot1' },
  { id: 'cloud', name: 'Cloud' },
  { id: 'gandalf', name: 'Gandalf' },
  { id: 'paperclip', name: 'Paperclip' },
  { id: 'svg', name: 'SVG' },
  { id: 'cat', name: '小猫' },
  { id: 'zanbi', name: '赞比（小兔）' },
  { id: 'bobi', name: '啵比（小猪）' }
]

let activePack = 'cat'
// Reminders are visual (pet + silent notification) by default; sound is opt-in from the menu.
let soundEnabled = false
// The user asked to keep the pet out of sight (menu bar → 藏起小猫). Callbacks still show it.
let hiddenByUser = false
// The user went off to read; keep the pet hidden until the agent calls them back.
let readingMode = false
let tray: Tray | null = null

async function ensureStatusDir(): Promise<void> {
  if (!existsSync(STATUS_DIR)) {
    await mkdir(STATUS_DIR, { recursive: true })
  }
}

async function readLegacyStatus(): Promise<Status> {
  try {
    const content = await readFile(STATUS_FILE, 'utf-8')
    const status = JSON.parse(content) as Status
    return normalizeLegacyStatus(status)
  } catch {
    return { status: 'idle', action: '等你吩咐～', timestamp: Date.now() }
  }
}

async function readMultiSessionStatus(): Promise<MultiSessionStatus> {
  try {
    const content = await readFile(SESSIONS_FILE, 'utf-8')
    const parsed = JSON.parse(content) as SessionsFileFormat
    if (debug) console.log(`[status-reader] loaded ${SESSIONS_FILE}`)
    const result = buildMultiSessionStatus(parsed)
    if (debug) console.log(`[status-reader] parsed ${Object.keys(parsed.sessions).length} sessions, ${result.sessions.length} active after stale filtering`)
    // If all sessions are stale, check legacy status.json too
    if (result.sessions.length === 0) {
      if (debug) console.log('[status-reader] no active sessions, falling back to legacy status.json')
      return legacyToMultiSession(await readLegacyStatus())
    }
    return result
  } catch {
    if (debug) console.log('[status-reader] sessions.json unavailable, falling back to legacy status.json')
    // Fall back to legacy status.json
    return legacyToMultiSession(await readLegacyStatus())
  }
}

async function readUsage(): Promise<UsageInfo | null> {
  try {
    const content = await readFile(USAGE_FILE, 'utf-8')
    const parsed = JSON.parse(content) as Partial<UsageInfo>
    if (
      typeof parsed.usedPercentage !== 'number' ||
      typeof parsed.resetsAt !== 'number' ||
      typeof parsed.updatedAt !== 'number'
    ) {
      return null
    }
    const nowSeconds = Math.floor(Date.now() / 1000)
    if (nowSeconds - parsed.updatedAt > USAGE_STALE_AFTER_SECONDS) {
      return null
    }
    // Older files on disk (pre-Codex-usage) have no source; default to Claude.
    const source: SessionSource = parsed.source === 'codex' ? 'codex' : 'claude-code'
    return {
      source,
      usedPercentage: parsed.usedPercentage,
      resetsAt: parsed.resetsAt,
      updatedAt: parsed.updatedAt
    }
  } catch {
    return null
  }
}

interface Settings {
  activePack: string
  soundEnabled: boolean
  hiddenByUser?: boolean
}

async function loadSettings(): Promise<void> {
  try {
    const content = await readFile(SETTINGS_FILE, 'utf-8')
    const settings: Settings = JSON.parse(content)
    if (settings.activePack && (STICKER_PACKS.some((p) => p.id === settings.activePack) || (settings.activePack === 'custom' && hasCustomPet()))) {
      activePack = settings.activePack
    }
    if (typeof settings.soundEnabled === 'boolean') {
      soundEnabled = settings.soundEnabled
    }
    if (typeof settings.hiddenByUser === 'boolean') {
      hiddenByUser = settings.hiddenByUser
    }
  } catch {
    // Use defaults
  }
}

async function saveSettings(): Promise<void> {
  await writeFile(SETTINGS_FILE, JSON.stringify({ activePack, soundEnabled, hiddenByUser }, null, 2))
}

function showPackContextMenu(): void {
  if (!mainWindow) return

  const packItems = STICKER_PACKS.map((pack) => ({
    label: pack.name,
    type: 'radio' as const,
    checked: pack.id === activePack,
    click: (): void => {
      activePack = pack.id
      saveSettings().catch((err) => {
        console.error('Failed to save settings:', err)
      })
      mainWindow?.webContents.send('pack-changed', activePack)
    }
  }))

  const customItems: Electron.MenuItemConstructorOptions[] = [
    { type: 'separator' },
    ...(hasCustomPet()
      ? [{ label: '我的形象', type: 'radio' as const, checked: activePack === 'custom', click: () => setActivePack('custom') }]
      : []),
    { label: hasCustomPet() ? '换一张自己的图片…' : '用自己的图片…', click: () => { chooseCustomPet().catch((err) => logToFile(`custom pet failed: ${err}`)) } }
  ]

  const menu = Menu.buildFromTemplate([
    ...commonMenuItems(),
    { type: 'separator' },
    { label: '换形象', submenu: [...packItems, ...customItems] },
    { type: 'separator' },
    {
      label: '提示音',
      type: 'checkbox',
      checked: soundEnabled,
      click: (): void => {
        soundEnabled = !soundEnabled
        saveSettings().catch((err) => {
          console.error('Failed to save settings:', err)
        })
        mainWindow?.webContents.send('sound-changed', soundEnabled)
      }
    }
  ])
  menu.popup({ window: mainWindow })
}

// The pet is a non-activating panel, so a dialog opened from its menu would land behind
// whatever app is in front and look like nothing happened. Bring this app forward first.
function showOpen(options: Electron.OpenDialogOptions): Promise<Electron.OpenDialogReturnValue> {
  app.focus({ steal: true })
  return dialog.showOpenDialog(options)
}

function showMessage(options: Electron.MessageBoxOptions): Promise<Electron.MessageBoxReturnValue> {
  app.focus({ steal: true })
  return dialog.showMessageBox(options)
}

function setActivePack(id: string): void {
  activePack = id
  saveSettings().catch((err) => console.error('Failed to save settings:', err))
  mainWindow?.webContents.send('pack-changed', activePack)
}

/** Let the user pick their own pet: one image for everything, or several named by state. */
async function chooseCustomPet(): Promise<void> {
  const { canceled, filePaths } = await showOpen({
    title: '选择小猫的新形象',
    message: '选一张图片就行；想让不同状态不一样，可以多选几张或选一个文件夹，文件名用 idle（平时）、thinking（思考）、working（干活）、done（做完）、waiting（等你确认）。',
    buttonLabel: '用这个形象',
    properties: ['openFile', 'openDirectory', 'multiSelections'],
    filters: [{ name: '图片', extensions: IMAGE_EXTENSIONS }]
  })
  if (canceled || filePaths.length === 0) return
  try {
    const { skipped } = await importCustomPet(filePaths)
    setActivePack('custom')
    if (skipped.length) {
      await showMessage({ type: 'info', message: '有几张图片太大，没有用上', detail: `${skipped.join('、')}\n每张图片不要超过 8 MB。` })
    }
  } catch (err) {
    await showMessage({ type: 'error', message: '没能换上新形象', detail: err instanceof Error ? err.message : String(err) })
  }
}

function commonMenuItems(): Electron.MenuItemConstructorOptions[] {
  return [
    ...(hooksConfigured ? [] : [{ label: '接上 Claude Code…', click: () => { connectClaudeCode().catch(() => {}) } }, { type: 'separator' as const }]),
    { label: '设置任务…', click: () => openSettingsWindow() },
    { label: '今日统计', click: () => openSettingsWindow('stats') },
    { label: '现在来一个任务', click: () => { offerBreak(true).catch(() => {}) } },
    {
      label: '暂时藏起小猫',
      type: 'checkbox',
      checked: hiddenByUser,
      click: (): void => setHiddenByUser(!hiddenByUser)
    },
    { type: 'separator' },
    ...(hooksConfigured && app.isPackaged ? [{ label: '断开 Claude Code', click: () => { disconnectClaudeCode().catch(() => {}) } }] : []),
    { label: '退出小猫', click: () => app.quit() }
  ]
}

function setHiddenByUser(hidden: boolean): void {
  hiddenByUser = hidden
  stopReading()
  saveSettings().catch(() => {})
  refreshPetVisibility()
  updateTrayMenu()
}

// The menu-bar icon is the way back when the pet itself is hidden.
function createTray(): void {
  tray = new Tray(nativeImage.createEmpty())
  tray.setTitle('🐱')
  tray.setToolTip('小猫课间')
  updateTrayMenu()
}

function updateTrayMenu(): void {
  tray?.setContextMenu(Menu.buildFromTemplate(commonMenuItems()))
  tray?.setTitle(hiddenByUser ? '🐱💤' : '🐱')
}

/** Show the pet unless the user hid it or is reading; an open callback always wins. */
function refreshPetVisibility(): void {
  if (!mainWindow) return
  const keepHidden = (hiddenByUser || readingMode) && !callbackShowing
  if (debug) console.log(`[break] pet ${keepHidden ? 'hidden' : 'visible'} (hidden=${hiddenByUser} reading=${readingMode} callback=${callbackShowing})`)
  if (keepHidden) {
    mainWindow.hide()
  } else if (!mainWindow.isVisible()) {
    mainWindow.showInactive()
  }
}

const PET_SIZE = { width: 200, height: 280 }
const PANEL_SIZE = { width: 300, height: 720 }
let panelOpen = false

// Gap between the pet and the window's bottom edge; the badges below it change it, so each drag reports it.
let petBottom = 20
// Where the pet sat before a card opened and pushed it inward, so closing the card can put it back.
let petHome: { x: number; y: number } | null = null

// Grow / shrink the window around the pet, which sits centered at the bottom.
function setPanelOpen(open: boolean): void {
  if (!mainWindow || panelOpen === open) return
  panelOpen = open
  const b = mainWindow.getBounds()
  const size = open ? PANEL_SIZE : PET_SIZE
  const display = screen.getDisplayMatching(b)
  const around = { x: b.x + (b.width - size.width) / 2, y: b.y + b.height - size.height, ...size }
  let target: Rect
  if (open) {
    // The whole card has to be readable, so here the full window must fit.
    petHome = { x: b.x, y: b.y }
    target = keepOnScreen(around, display.workArea)
  } else {
    target = keepPetOnScreen(petHome ? { ...petHome, ...size } : around, petBottom, display)
    petHome = null
  }
  mainWindow.setBounds(target)
  if (dragState) {
    dragState.winX += target.x - b.x
    dragState.winY += target.y - b.y
  }
}

/** Bring back a pet that ended up past a screen edge (its display was unplugged, say). */
function movePetOnScreen(): void {
  if (!mainWindow) return
  const b = mainWindow.getBounds()
  mainWindow.setBounds(keepPetOnScreen(b, petBottom, screen.getDisplayMatching(b)))
}

const breakContent = new BreakContent(STATUS_DIR)
let currentTask: BreakTask | null = null

const coach = new BreakCoach(breakContent.config.thinkSeconds * 1000, {
  onOffer: () => {
    offerBreak().catch((err) => console.error('[break] offer failed:', err))
  },
  onCallback: (reason, busyMs, source) => {
    callBack(reason, busyMs, source).catch((err) => console.error('[break] callback failed:', err))
  }
})

let callbackShowing = false

const READING_MAX_MS = 15 * 60_000
const OWN_BUNDLE_IDS = new Set(['com.github.Electron', 'com.cat-break.app'])
let readingWatch: NodeJS.Timeout | null = null

function frontAppBundleId(): Promise<string | null> {
  return new Promise((resolve) => {
    execFile('/bin/sh', ['-c', 'lsappinfo info -only bundleid "$(lsappinfo front)"'], (err, out) => {
      resolve(err ? null : (/"CFBundleIdentifier"="([^"]+)"/.exec(out)?.[1] ?? null))
    })
  })
}

/**
 * Hide the pet while the user reads, and bring it back (with the reading card still open)
 * as soon as they leave the reading app, when the agent calls them back, or after 15 minutes.
 */
function startReading(): void {
  stopReading()
  readingMode = true
  // The user chose to go read: that wins over a call-back card that was still up.
  callbackShowing = false
  refreshPetVisibility()
  const startedAt = Date.now()
  let startFront: string | null | undefined
  let readerApp: string | null = null
  // Note which app is in front before the reading app opens, so we can tell them apart.
  frontAppBundleId().then((front) => {
    if (startFront === undefined) startFront = front
  }).catch(() => {})
  readingWatch = setInterval(() => {
    frontAppBundleId().then((front) => {
      if (!readingMode) return
      if (startFront === undefined) startFront = front
      if (!front || OWN_BUNDLE_IDS.has(front)) return
      if (!readerApp && front !== startFront) readerApp = front
      const leftReader = readerApp !== null && front !== readerApp
      if (leftReader || Date.now() - startedAt > READING_MAX_MS) {
        if (debug) console.log(`[break] reading ended (front=${front} reader=${readerApp})`)
        stopReading()
        refreshPetVisibility()
      }
    }).catch(() => {})
  }, 1500)
}

function stopReading(): void {
  readingMode = false
  if (readingWatch) clearInterval(readingWatch)
  readingWatch = null
}

async function offerBreak(manual = false): Promise<void> {
  if (!mainWindow) return
  if (!manual && (hiddenByUser || readingMode)) return
  if (manual) {
    stopReading()
    callbackShowing = false
    if (!mainWindow.isVisible()) mainWindow.showInactive()
  }
  // A card left open from an earlier turn counts as skipped; a new turn gets a fresh one.
  if (currentTask) await breakContent.recordResult(currentTask, 'skipped')
  // The new card replaces any call-back card still on screen, so it no longer pins the pet visible.
  callbackShowing = false
  currentTask = await breakContent.pickTask()
  if (debug) console.log(`[break] offering ${currentTask.type}: ${currentTask.title}`)
  setPanelOpen(true)
  mainWindow.webContents.send('break-offer', currentTask)
  debugSnapshot('offer')
}

async function callBack(reason: CallbackReason, busyMs: number, source: SessionSource): Promise<void> {
  const text = callbackText(reason, source)
  const info: BreakCallback = { reason, busySeconds: Math.round(busyMs / 1000), source }
  if (debug) console.log(`[break] callback ${reason} after ${info.busySeconds}s`)
  stopReading()
  if (mainWindow) {
    callbackShowing = true
    setPanelOpen(true)
    refreshPetVisibility()
    mainWindow.webContents.send('break-callback', info)
    debugSnapshot('callback')
  }
  if (Notification.isSupported()) {
    new Notification({ title: '🐱 回来啦', body: text, silent: true }).show()
  }
  await sendPhonePush(breakContent.config.push, '🐱 回来啦', text)
}

// Debug only: save a picture of the window so layout can be checked without screen recording.
function debugSnapshot(name: string): void {
  if (!debug || !mainWindow) return
  setTimeout(() => {
    mainWindow?.webContents.capturePage()
      .then((img) => writeFile(join(STATUS_DIR, `debug-${name}.png`), img.toPNG()))
      .catch(() => {})
  }, 900)
}

const interruptReader = new InterruptReader()
let feeding = false
let feedAgain = false

// One at a time, so an older read can never be applied after a newer one.
async function feedCoach(): Promise<void> {
  if (feeding) {
    feedAgain = true
    return
  }
  feeding = true
  try {
    do {
      feedAgain = false
      try {
        const parsed = JSON.parse(await readFile(SESSIONS_FILE, 'utf-8')) as SessionsFileFormat
        coach.update(parsed, Date.now(), await interruptReader.read(parsed))
      } catch {
        // sessions.json missing or mid-write; the next feed will retry
      }
    } while (feedAgain)
  } finally {
    feeding = false
  }
}

const PET_RELOAD_WINDOW_MS = 60_000
const PET_MAX_RELOADS = 3
let petReloads: number[] = []

function loadPetPage(win: BrowserWindow): void {
  const loading = process.env.NODE_ENV === 'development'
    ? win.loadURL('http://localhost:5173')
    : win.loadFile(join(__dirname, '../renderer/index.html'))
  loading.catch((err) => logToFile(`pet page failed to load: ${err}`))
}

/** Reload a pet whose renderer died. The new page starts without a card, so reset the panel too. */
function revivePet(): void {
  if (!mainWindow || mainWindow.isDestroyed()) return
  callbackShowing = false
  setPanelOpen(false)
  loadPetPage(mainWindow)
  refreshPetVisibility()
}

function petRendererIsGone(): boolean {
  if (!mainWindow) return false
  const contents = mainWindow.webContents
  return contents.isCrashed() || contents.getOSProcessId() === 0
}

function createWindow(): void {
  const { width, height } = screen.getPrimaryDisplay().workAreaSize

  mainWindow = new BrowserWindow({
    width: PET_SIZE.width,
    height: PET_SIZE.height,
    x: width - PET_SIZE.width - 20,
    y: height - PET_SIZE.height - 20,
    transparent: true,
    frame: false,
    alwaysOnTop: true,
    skipTaskbar: true,
    hasShadow: false,
    resizable: false,
    // Lets the transparent top of the window slide under the menu bar when the pet is up there.
    enableLargerThanScreen: true,
    // A macOS panel can float above other apps' fullscreen spaces without stealing focus.
    ...(process.platform === 'darwin' ? { type: 'panel' } : {}),
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      contextIsolation: true,
      nodeIntegration: false
    }
  })

  mainWindow.setAlwaysOnTop(true, 'screen-saver')
  mainWindow.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true })
  if (hiddenByUser) mainWindow.hide()

  // Allow clicking through transparent areas
  mainWindow.setIgnoreMouseEvents(false)

  loadPetPage(mainWindow)

  // Without its renderer the transparent window is invisible, so bring the page back.
  // Give up after a few quick crashes; opening the app again still retries.
  mainWindow.webContents.on('render-process-gone', (_event, details) => {
    const now = Date.now()
    petReloads = petReloads.filter((t) => now - t < PET_RELOAD_WINDOW_MS)
    const retry = petReloads.length < PET_MAX_RELOADS
    logToFile(`pet renderer gone: ${details.reason} (exit ${details.exitCode}), ${retry ? 'reloading' : 'giving up'}`)
    if (!retry) return
    petReloads.push(now)
    setTimeout(() => {
      if (petRendererIsGone()) revivePet()
    }, 500)
  })

  mainWindow.on('closed', () => {
    mainWindow = null
  })
}

let settingsWindow: BrowserWindow | null = null

function loadSettingsPage(win: BrowserWindow, tab: 'settings' | 'stats'): void {
  if (process.env.NODE_ENV === 'development') {
    win.loadURL(`http://localhost:5173/#${tab}`)
  } else {
    win.loadFile(join(__dirname, '../renderer/index.html'), { hash: tab })
  }
}

function openSettingsWindow(tab: 'settings' | 'stats' = 'settings'): void {
  if (settingsWindow) {
    // Reloading switches tabs; unsaved edits would be lost, so only do it for the stats tab.
    if (tab === 'stats') loadSettingsPage(settingsWindow, tab)
    settingsWindow.show()
    settingsWindow.focus()
    return
  }
  settingsWindow = new BrowserWindow({
    width: 560,
    height: 720,
    minWidth: 420,
    minHeight: 480,
    title: '小猫课间 · 设置',
    backgroundColor: '#fffaf3',
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      contextIsolation: true,
      nodeIntegration: false
    }
  })
  loadSettingsPage(settingsWindow, tab)
  if (debug) {
    settingsWindow.webContents.once('did-finish-load', () => {
      setTimeout(() => {
        settingsWindow?.webContents.capturePage()
          .then((img) => writeFile(join(STATUS_DIR, 'debug-settings.png'), img.toPNG()))
          .catch(() => {})
      }, 800)
    })
  }
  // A dead settings page is just blank; close it so the menu opens a fresh one.
  settingsWindow.webContents.on('render-process-gone', () => settingsWindow?.destroy())
  settingsWindow.on('closed', () => {
    settingsWindow = null
  })
}

function setupStatusWatcher(): void {
  if (debug) console.log(`[status-watcher] watching ${SESSIONS_FILE} and ${STATUS_FILE}`)

  const watcher = watch([SESSIONS_FILE, STATUS_FILE], getStatusWatchOptions())

  watcher.on('add', (filePath: string) => {
    scheduleStatusSend(`add:${filePath}`)
    if (filePath === SESSIONS_FILE) void feedCoach()
  })
  watcher.on('change', (filePath: string) => {
    scheduleStatusSend(`change:${filePath}`)
    if (filePath === SESSIONS_FILE) void feedCoach()
  })
  watcher.on('error', (err) => {
    console.error('[status-watcher] error:', err)
  })
}

function setupUsageWatcher(): void {
  if (debug) console.log(`[usage-watcher] watching ${USAGE_FILE}`)

  const watcher = watch(USAGE_FILE, getStatusWatchOptions())

  watcher.on('add', () => scheduleUsageSend('add'))
  watcher.on('change', () => scheduleUsageSend('change'))
  watcher.on('unlink', () => scheduleUsageSend('unlink'))
  watcher.on('error', (err) => {
    console.error('[usage-watcher] error:', err)
  })
}

function formatStatusSummary(status: MultiSessionStatus): string {
  const summary = status.sessions.map((session) => `${session.source}:${session.status}:${session.sessionId}`).join(', ')
  return `${status.primary.status} - ${status.primary.action} (${status.sessionCount} sessions)${summary ? ` [${summary}]` : ''}`
}

const statusUpdateCoalescer = createStatusUpdateCoalescer<MultiSessionStatus>({
  delayMs: STATUS_WATCH_DEBOUNCE_MS,
  load: readMultiSessionStatus,
  emit: (status) => {
    if (!mainWindow) return
    mainWindow.webContents.send('status-update', status)
  },
  onSend: (status, reasons) => {
    if (debug) console.log(`[status-watcher] sending from ${reasons.join(', ')}: ${formatStatusSummary(status)}`)
  },
  onSkip: (status, reasons) => {
    if (debug) console.log(`[status-watcher] skipping duplicate update from ${reasons.join(', ')}: ${formatStatusSummary(status)}`)
  }
})

function scheduleStatusSend(reason: string): void {
  statusUpdateCoalescer.schedule(reason)
}

const usageUpdateCoalescer = createStatusUpdateCoalescer<UsageInfo | null>({
  delayMs: STATUS_WATCH_DEBOUNCE_MS,
  load: readUsage,
  emit: (usage) => {
    if (!mainWindow) return
    mainWindow.webContents.send('usage-update', usage)
  },
  onSend: (usage, reasons) => {
    if (debug) console.log(`[usage-watcher] sending from ${reasons.join(', ')}: ${usage ? `${usage.usedPercentage}% resets ${usage.resetsAt}` : 'null'}`)
  },
  onSkip: (_usage, reasons) => {
    if (debug) console.log(`[usage-watcher] skipping duplicate update from ${reasons.join(', ')}`)
  }
})

function scheduleUsageSend(reason: string): void {
  usageUpdateCoalescer.schedule(reason)
}

// IPC handlers
ipcMain.handle('get-status', async () => {
  return await readMultiSessionStatus()
})

ipcMain.handle('get-active-pack', () => {
  return activePack
})

ipcMain.handle('get-custom-pet', async () => {
  return await readCustomPet()
})

ipcMain.handle('get-sound-enabled', () => {
  return soundEnabled
})

ipcMain.handle('get-usage', async () => {
  return await readUsage()
})

// Programmatic drag state
let dragState: { startX: number; startY: number; winX: number; winY: number } | null = null

ipcMain.on('drag-start', (_event, { x, y, petBottom: gap }: { x: number; y: number; petBottom: number }) => {
  if (!mainWindow) return
  petBottom = gap
  const [winX, winY] = mainWindow.getPosition()
  dragState = { startX: x, startY: y, winX, winY }
})

ipcMain.on('drag-move', (_event, { x, y }: { x: number; y: number }) => {
  if (!mainWindow || !dragState) return
  const newX = dragState.winX + (x - dragState.startX)
  const newY = dragState.winY + (y - dragState.startY)
  // Follow the pointer's display, so the pet can still be dragged to another screen.
  const [width, height] = mainWindow.getSize()
  const display = screen.getDisplayNearestPoint({ x: Math.round(x), y: Math.round(y) })
  const target = keepPetOnScreen({ x: newX, y: newY, width, height }, petBottom, display)
  // A real drag (not a click's jitter) picks a new spot, so closing the card should not undo it.
  if (Math.abs(x - dragState.startX) > 4 || Math.abs(y - dragState.startY) > 4) petHome = null
  mainWindow.setPosition(target.x, target.y)
})

ipcMain.on('drag-end', () => {
  dragState = null
})

ipcMain.on('show-pack-menu', () => {
  showPackContextMenu()
})

ipcMain.handle('break-finish', async (_event, task: BreakTask, result: BreakResult) => {
  await breakContent.recordResult(task, result)
  currentTask = null
})

ipcMain.handle('break-next', async (_event, task: BreakTask) => {
  await breakContent.recordResult(task, 'skipped')
  currentTask = await breakContent.pickTask()
  return currentTask
})

ipcMain.handle('break-more', async (_event, task: BreakTask) => {
  const next = await breakContent.pickMore(task.type)
  if (next) currentTask = next
  return next
})

ipcMain.on('break-close', () => {
  currentTask = null
  callbackShowing = false
  setPanelOpen(false)
  refreshPetVisibility()
})

ipcMain.on('break-open-task', (_event, task: BreakTask) => {
  const open = breakContent.categoryOf(task)?.open
  if (!open) return
  // Get out of the way while the user is in the other app; leaving it (or the callback) brings the pet back.
  startReading()
  openTarget(open.target, open.fallbackUrl)
})

/** Open "微信读书", "/Applications/X.app" or a URL; fall back to the URL if the app is missing. */
function openTarget(target: string, fallbackUrl?: string): void {
  const fallback = (): void => {
    if (fallbackUrl) shell.openExternal(fallbackUrl).catch(() => {})
  }
  if (/^https?:\/\//.test(target)) {
    shell.openExternal(target).catch(fallback)
    return
  }
  const appPath = target.startsWith('/') ? target : `/Applications/${target.replace(/\.app$/, '')}.app`
  if (existsSync(appPath)) {
    shell.openPath(appPath).catch(fallback)
    return
  }
  execFile('open', ['-a', target], (err) => {
    if (err) fallback()
  })
}

ipcMain.handle('settings-get', async (): Promise<SettingsData> => {
  await breakContent.loadConfig()
  const { cards } = await breakContent.readCards()
  return { config: breakContent.config, cards }
})

ipcMain.handle('settings-save', async (_event, data: SettingsData) => {
  await breakContent.saveSettings(data.config, data.cards)
  coach.setThinkMs(breakContent.config.thinkSeconds * 1000)
})

ipcMain.handle('push-test', async (_event, push: PushConfig) => {
  return await sendPhonePush(push, '🐱 小猫课间', '测试成功！AI 做完时，小猫会这样叫你回来。')
})

ipcMain.handle('stats-log', async (_event, days: number) => {
  const start = new Date()
  start.setHours(0, 0, 0, 0)
  start.setDate(start.getDate() - Math.max(1, Math.min(366, days)) + 1)
  return await breakContent.readLog(start.getTime())
})

ipcMain.on('break-test', () => {
  offerBreak().catch((err) => console.error('[break] test offer failed:', err))
})

ipcMain.on('break-back-to-agent', (_event, source: SessionSource) => {
  const { agentAppBundleId, codexAppBundleId } = breakContent.config
  execFile('open', ['-b', source === 'codex' ? codexAppBundleId : agentAppBundleId], (err) => {
    if (err) console.error('[break] could not open agent app:', err.message)
  })
})

// Only one pet at a time: opening the app again just brings the existing one back on screen.
const gotSingleInstanceLock = app.requestSingleInstanceLock()
if (!gotSingleInstanceLock) {
  app.quit()
} else {
  app.on('second-instance', () => {
    if (hiddenByUser) setHiddenByUser(false)
    stopReading()
    if (!mainWindow) {
      if (app.isReady()) createWindow()
      return
    }
    if (petRendererIsGone()) revivePet()
    movePetOnScreen()
    if (!mainWindow.isVisible()) mainWindow.showInactive()
  })
}

let hooksConfigured = true
const HOOKS_DECLINED_FILE = join(homedir(), '.cat-break', 'hooks-declined')

/** A node binary from the login shell, else this app's own Electron run as node (works without Node installed). */
function resolveNodeCommand(): Promise<string> {
  return new Promise((resolve) => {
    execFile('/bin/zsh', ['-lc', 'command -v node'], { timeout: 5000 }, (err, out) => {
      const path = out?.trim().split('\n').pop() ?? ''
      resolve(!err && path.startsWith('/') ? `"${path}"` : `ELECTRON_RUN_AS_NODE=1 "${process.execPath}"`)
    })
  })
}

/** Copy the hook scripts and add them to ~/.claude/settings.json (a backup is kept). */
async function connectClaudeCode(): Promise<void> {
  const nodeCommand = await resolveNodeCommand()
  const ok = await setupHooks({ getHookSourcePath: () => join(process.resourcesPath, 'hooks', 'status-reporter.js'), nodeCommand })
  hooksConfigured = ok
  updateTrayMenu()
  await showMessage({
    type: ok ? 'info' : 'error',
    message: ok ? '已接上 Claude Code' : '没能接上 Claude Code',
    detail: ok
      ? '新开的 Claude Code 会话里，AI 一开始干活小猫就能感知到。\n原来的设置备份在 ~/.claude/settings.json.backup-*。'
      : '请看 ~/.cat-break/app.log，或在仓库的 README 里找手动设置的方法。'
  })
}

async function disconnectClaudeCode(): Promise<void> {
  const { response } = await showMessage({
    type: 'question',
    buttons: ['断开', '取消'],
    defaultId: 1,
    cancelId: 1,
    message: '断开 Claude Code？',
    detail: '会从 ~/.claude/settings.json 删掉小猫的 hooks，其他设置不动（原文件先备份）。之后小猫就不知道 AI 的状态了。'
  })
  if (response !== 0) return
  try {
    await removeHooks()
    hooksConfigured = false
    await writeFile(HOOKS_DECLINED_FILE, new Date().toISOString())
    updateTrayMenu()
  } catch (err) {
    await showMessage({ type: 'error', message: '没能断开', detail: String(err) })
  }
}

/** First launch of the installed app: offer to wire up Claude Code's hooks. */
async function offerHookSetup(): Promise<void> {
  hooksConfigured = await isHookConfigured()
  updateTrayMenu()
  if (hooksConfigured || !app.isPackaged || existsSync(HOOKS_DECLINED_FILE)) return
  const { response } = await showMessage({
    type: 'question',
    buttons: ['接上', '以后再说'],
    defaultId: 0,
    cancelId: 1,
    message: '要让小猫接上 Claude Code 吗？',
    detail: '小猫通过 Claude Code 的 hooks 知道 AI 在思考还是做完了。\n会在 ~/.claude/settings.json 里加几条 hooks，原文件会先备份。\n以后也可以点菜单栏的 🐱 →「接上 Claude Code…」。'
  })
  if (response === 0) await connectClaudeCode()
  else await writeFile(HOOKS_DECLINED_FILE, new Date().toISOString())
}

app.whenReady().then(async () => {
  if (!gotSingleInstanceLock) return
  app.setName('小猫课间')
  await ensureStatusDir()
  startCodexWatcher()
  await loadSettings()
  await breakContent.init()
  coach.setThinkMs(breakContent.config.thinkSeconds * 1000)
  watch(breakContent.configFile, getStatusWatchOptions()).on('change', () => {
    breakContent.loadConfig()
      .then(() => coach.setThinkMs(breakContent.config.thinkSeconds * 1000))
      .catch(() => {})
  })
  createWindow()
  createTray()
  // New cards dropped into ~/.cat-break/inbox (e.g. by the daily course-review task) are imported automatically.
  const importCards = (): void => {
    breakContent.importInbox()
      .then((n) => { if (n > 0 && debug) console.log(`[break] imported ${n} new cards`) })
      .catch((err) => console.error('[break] card import failed:', err))
  }
  importCards()
  watch(breakContent.inboxDir, { ...getStatusWatchOptions(), depth: 0, ignoreInitial: true, awaitWriteFinish: { stabilityThreshold: 500 } })
    .on('add', (path: string) => { if (path.endsWith('.json')) importCards() })
  // Not only on file changes: stopping the agent changes nothing in sessions.json.
  setInterval(() => { void feedCoach() }, 1000)
  if (debug) {
    setInterval(() => {
      if (mainWindow && existsSync(join(STATUS_DIR, 'snap-now'))) debugSnapshot('now')
      if (mainWindow) console.log(`[visibility] visible=${mainWindow.isVisible()} focused=${mainWindow.isFocused()} bounds=${JSON.stringify(mainWindow.getBounds())}`)
    }, 2000)
  }
  if (process.env.CAT_BREAK_OPEN_SETTINGS) openSettingsWindow()
  setupStatusWatcher()
  setupUsageWatcher()
  offerHookSetup().catch((err) => console.error('[hooks] setup offer failed:', err))

  // Set custom dock icon on macOS
  if (process.platform === 'darwin') {
    // ../icon.png when built by the root package; the resources copy when run from the app folder.
    const iconPath = [join(__dirname, '../icon.png'), join(__dirname, '../../resources/icon.png')].find((p) => existsSync(p))
    if (iconPath) {
      const icon = nativeImage.createFromPath(iconPath)
      app.dock?.setIcon(icon)
    }
  }

  // Send initial status
  setTimeout(() => {
    scheduleStatusSend('initial')
    scheduleUsageSend('initial')
  }, 1000)
})

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit()
  }
})

app.on('activate', () => {
  if (mainWindow === null) {
    createWindow()
  }
})

app.on('before-quit', () => {
  statusUpdateCoalescer.cancel()
  usageUpdateCoalescer.cancel()
  stopCodexWatcher()
})
