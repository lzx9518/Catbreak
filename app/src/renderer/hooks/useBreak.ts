import { useState, useEffect, useCallback } from 'react'
import type { BreakTask, BreakResult, BreakCallback } from '../../shared/types'

export interface UseBreakResult {
  task: BreakTask | null
  callback: BreakCallback | null
  finish: (result: BreakResult) => void
  next: () => void
  /** One more of the same type after finishing; resolves false when there is none left. */
  more: () => Promise<boolean>
  close: () => void
}

export function useBreak(): UseBreakResult {
  const [task, setTask] = useState<BreakTask | null>(null)
  const [callback, setCallback] = useState<BreakCallback | null>(null)

  useEffect(() => {
    const api = window.electronAPI
    if (!api?.onBreakOffer) return
    const offOffer = api.onBreakOffer((t) => {
      setCallback(null)
      setTask(t)
    })
    const offCallback = api.onBreakCallback(setCallback)
    return () => {
      offOffer()
      offCallback()
    }
  }, [])

  const finish = useCallback((result: BreakResult) => {
    if (task) window.electronAPI.finishBreak(task, result).catch(() => {})
  }, [task])

  const next = useCallback(() => {
    if (!task) return
    window.electronAPI.nextBreak(task).then(setTask).catch(() => {})
  }, [task])

  const more = useCallback(async (): Promise<boolean> => {
    if (!task) return false
    const nextTask = await window.electronAPI.moreBreak(task).catch(() => null)
    if (nextTask) setTask(nextTask)
    return nextTask !== null
  }, [task])

  const close = useCallback(() => {
    setTask(null)
    setCallback(null)
    window.electronAPI.closePanel()
  }, [])

  return { task, callback, finish, next, more, close }
}
