import { contextBridge, ipcRenderer } from 'electron'
import type {
  MultiSessionStatus,
  MultiSessionCallback,
  PackCallback,
  UsageInfo,
  UsageCallback,
  BreakTask,
  BreakResult,
  BreakCallback,
  SessionSource,
  SettingsData,
  LogEntry,
  PushConfig,
  PetState
} from '../shared/types'

contextBridge.exposeInMainWorld('electronAPI', {
  getStatus: (): Promise<MultiSessionStatus> => ipcRenderer.invoke('get-status'),
  onStatusUpdate: (callback: MultiSessionCallback): (() => void) => {
    const handler = (_event: Electron.IpcRendererEvent, status: MultiSessionStatus): void => {
      callback(status)
    }
    ipcRenderer.on('status-update', handler)
    return () => {
      ipcRenderer.removeListener('status-update', handler)
    }
  },
  getUsage: (): Promise<UsageInfo | null> => ipcRenderer.invoke('get-usage'),
  onUsageUpdate: (callback: UsageCallback): (() => void) => {
    const handler = (_event: Electron.IpcRendererEvent, usage: UsageInfo | null): void => {
      callback(usage)
    }
    ipcRenderer.on('usage-update', handler)
    return () => {
      ipcRenderer.removeListener('usage-update', handler)
    }
  },
  dragStart: (x: number, y: number, petBottom: number): void => {
    ipcRenderer.send('drag-start', { x, y, petBottom })
  },
  dragMove: (x: number, y: number): void => {
    ipcRenderer.send('drag-move', { x, y })
  },
  dragEnd: (): void => {
    ipcRenderer.send('drag-end')
  },
  getActivePack: (): Promise<string> => ipcRenderer.invoke('get-active-pack'),
  getCustomPet: (): Promise<Partial<Record<PetState, string>> | null> => ipcRenderer.invoke('get-custom-pet'),
  showPackMenu: (): void => {
    ipcRenderer.send('show-pack-menu')
  },
  onPackChanged: (callback: PackCallback): (() => void) => {
    const handler = (_event: Electron.IpcRendererEvent, packId: string): void => {
      callback(packId)
    }
    ipcRenderer.on('pack-changed', handler)
    return () => {
      ipcRenderer.removeListener('pack-changed', handler)
    }
  },
  getSoundEnabled: (): Promise<boolean> => ipcRenderer.invoke('get-sound-enabled'),
  onSoundChanged: (callback: (enabled: boolean) => void): (() => void) => {
    const handler = (_event: Electron.IpcRendererEvent, enabled: boolean): void => {
      callback(enabled)
    }
    ipcRenderer.on('sound-changed', handler)
    return () => {
      ipcRenderer.removeListener('sound-changed', handler)
    }
  },
  onBreakOffer: (callback: (task: BreakTask) => void): (() => void) => {
    const handler = (_event: Electron.IpcRendererEvent, task: BreakTask): void => {
      callback(task)
    }
    ipcRenderer.on('break-offer', handler)
    return () => {
      ipcRenderer.removeListener('break-offer', handler)
    }
  },
  onBreakCallback: (callback: (info: BreakCallback) => void): (() => void) => {
    const handler = (_event: Electron.IpcRendererEvent, info: BreakCallback): void => {
      callback(info)
    }
    ipcRenderer.on('break-callback', handler)
    return () => {
      ipcRenderer.removeListener('break-callback', handler)
    }
  },
  finishBreak: (task: BreakTask, result: BreakResult): Promise<void> => ipcRenderer.invoke('break-finish', task, result),
  nextBreak: (task: BreakTask): Promise<BreakTask> => ipcRenderer.invoke('break-next', task),
  moreBreak: (task: BreakTask): Promise<BreakTask | null> => ipcRenderer.invoke('break-more', task),
  closePanel: (): void => {
    ipcRenderer.send('break-close')
  },
  openTaskTarget: (task: BreakTask): void => {
    ipcRenderer.send('break-open-task', task)
  },
  backToAgent: (source: SessionSource): void => {
    ipcRenderer.send('break-back-to-agent', source)
  },
  getSettings: (): Promise<SettingsData> => ipcRenderer.invoke('settings-get'),
  saveSettings: (data: SettingsData): Promise<void> => ipcRenderer.invoke('settings-save', data),
  testBreak: (): void => {
    ipcRenderer.send('break-test')
  },
  getLog: (days: number): Promise<LogEntry[]> => ipcRenderer.invoke('stats-log', days),
  testPush: (push: PushConfig): Promise<boolean> => ipcRenderer.invoke('push-test', push)
})
