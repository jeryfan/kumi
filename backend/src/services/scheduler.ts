// Real server-side 60s scheduler executing due enabled ScheduleJobs and manual run triggers.

import { NeedsApiKeyError } from '../runtime/modelResolver.js'
import type { PiRuntimeEngine } from '../runtime/piEngine.js'
import type { WorkspaceStore } from '../store.js'
import type { AgentRunRecord, ScheduleJob } from '../types.js'
import type { WorkspaceEventBus } from './eventBus.js'

const POLL_INTERVAL_MS = 60_000

export function computeNextRunAt(intervalMinutes: number, from: Date = new Date()): string {
  const safeMinutes = Math.max(1, Math.floor(intervalMinutes || 60))
  return new Date(from.getTime() + safeMinutes * 60_000).toISOString()
}

export class WorkspaceScheduler {
  private readonly store: WorkspaceStore
  private readonly engine: PiRuntimeEngine
  private readonly eventBus: WorkspaceEventBus
  private readonly inFlight = new Set<string>()
  private timer: NodeJS.Timeout | null = null

  constructor(deps: {
    store: WorkspaceStore
    engine: PiRuntimeEngine
    eventBus: WorkspaceEventBus
  }) {
    this.store = deps.store
    this.engine = deps.engine
    this.eventBus = deps.eventBus
  }

  start(): void {
    if (this.timer) {
      return
    }
    this.timer = setInterval(() => {
      void this.tick()
    }, POLL_INTERVAL_MS)
    this.timer.unref()
  }

  stop(): void {
    if (this.timer) {
      clearInterval(this.timer)
      this.timer = null
    }
  }

  async tick(now: Date = new Date()): Promise<number> {
    let entries: Awaited<ReturnType<WorkspaceStore['listEnabledSchedules']>>
    try {
      entries = await this.store.listEnabledSchedules()
    } catch {
      // Why: Background scheduler tick must not crash the process if Firestore is transiently unreachable.
      return 0
    }

    const nowMs = now.getTime()
    let executed = 0

    for (const { ownerId, schedule } of entries) {
      if (!schedule.enabled) {
        continue
      }
      const dueMs = schedule.nextRunAt ? Date.parse(schedule.nextRunAt) : 0
      if (Number.isFinite(dueMs) && dueMs > nowMs) {
        continue
      }
      const lockKey = `${ownerId}:${schedule.id}`
      if (this.inFlight.has(lockKey)) {
        continue
      }
      executed += 1
      void this.runScheduleNow(ownerId, schedule.id, now).catch(() => {
        // Why: Scheduled run errors are persisted on the ScheduleJob and emitted via SSE; avoid unhandled rejections.
      })
    }

    return executed
  }

  async runScheduleNow(
    ownerId: string,
    scheduleId: string,
    now: Date = new Date()
  ): Promise<{ schedule: ScheduleJob; run: AgentRunRecord }> {
    const existing = await this.store.get<ScheduleJob>('os_schedules', ownerId, scheduleId)
    if (!existing) {
      throw new Error(`Schedule "${scheduleId}" not found.`)
    }

    const lockKey = `${ownerId}:${scheduleId}`
    if (this.inFlight.has(lockKey)) {
      throw new Error(`Schedule "${existing.name}" is already running.`)
    }

    this.inFlight.add(lockKey)
    const startedIso = now.toISOString()
    const nextRunAt = computeNextRunAt(existing.intervalMinutes, now)

    const runningSchedule: ScheduleJob = {
      ...existing,
      lastStatus: 'running',
      lastRunAt: startedIso,
      nextRunAt,
      updatedAt: startedIso
    }
    await this.store.put('os_schedules', ownerId, runningSchedule)
    this.eventBus.emit(ownerId, 'schedule:updated', { schedule: runningSchedule })

    try {
      const turn = await this.engine.runTopicTurn({
        ownerId,
        topicId: existing.targetTopicId,
        agentId: existing.targetAgentId,
        userContent: `[定时任务：${existing.name}]\n${existing.prompt}`,
        trigger: 'schedule',
        skipUserMessage: false,
        incrementUnreadOnReply: true
      })

      const finishedIso = new Date().toISOString()
      const finishedSchedule: ScheduleJob = {
        ...runningSchedule,
        lastStatus: turn.run.status === 'success' ? 'success' : 'error',
        lastRunId: turn.run.id,
        updatedAt: finishedIso
      }
      await this.store.put('os_schedules', ownerId, finishedSchedule)
      this.eventBus.emit(ownerId, 'schedule:updated', { schedule: finishedSchedule })
      return { schedule: finishedSchedule, run: turn.run }
    } catch (err) {
      const finishedIso = new Date().toISOString()
      const failedSchedule: ScheduleJob = {
        ...runningSchedule,
        lastStatus: 'error',
        updatedAt: finishedIso
      }
      await this.store.put('os_schedules', ownerId, failedSchedule)
      this.eventBus.emit(ownerId, 'schedule:updated', { schedule: failedSchedule })
      if (err instanceof NeedsApiKeyError) {
        throw err
      }
      throw err
    } finally {
      this.inFlight.delete(lockKey)
    }
  }
}
