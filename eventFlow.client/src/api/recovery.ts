import { authorized, jsonPost } from './client'
import { deliveryPath, endpointName, projectBase } from './overview'
import type { Attempt, Endpoint, Page } from './overview'
import { queryParams } from '../recovery'
import type { Query, ReplayAvailability, previewBody } from '../recovery'

export type Destination = { label: string; isActive: boolean }
export type Incident = {
  incidentId: string; rootDeliveryId: string | null; eventId: string; eventType: string
  endpointId: string; endpoint: Destination; createdAt: string; deadLetteredAt: string | null
  deadLetterTimeEstimated: boolean; attemptCount: number; lastHttpStatusCode: number | null
  failureKind: string | null; recovery: string | null; reviewReason: string | null
  latestReplayId: string | null; unreadCount: number
}
export type Incidents = Page<Incident> & {
  availability: ReplayAvailability
  counts: { all: number; unresolved: number; replaying: number; recovered: number; replayFailed: number; needsReview: number }
  asOf: string; from: string | null; before: string | null; timeField: string; estimatedCount: number; unknownTimeCount: number
}
export type Related = {
  deliveryId: string; replayOfDeliveryId: string | null; status: string; createdAt: string; deadLetterReadAt: string | null
}
export type Preview = {
  availability: ReplayAvailability
  previewId: string | null; asOf: string; expiresAt: string | null; endpointId: string; endpoint: Destination
  endpointUrl: string; parentBatchId: string | null; eventId: string | null; eventType: string | null
  recovery: string | null; timeField: string; from: string; before: string; attemptsPerSecond: number
  matching: number; eligible: number; excluded: { alreadyRecovered: number; inProgress: number; needsReview: number }
  estimatedCount: number; warnings: string[]
}
export type Counts = { total: number; delivered: number; failed: number; skipped: number; completed: number; remaining: number }
export type Batch = {
  batchId: string; parentBatchId: string | null; endpointId: string; destinationLabel: string; actorId: string
  actorName: string; status: string; blockReason: string | null; acceptedAt: string; startedAt: string | null
  completedAt: string | null; counts: Counts
}
export type BatchDetail = {
  availability: ReplayAvailability
  batch: Batch; version: number; asOf: string; eligibleForRetry: number; followUpBatchIds: string[]
  criteria: Pick<Preview, 'from' | 'before' | 'timeField' | 'attemptsPerSecond' | 'eventId' | 'eventType' | 'recovery'>
  destination: { url: string; revision: string; isActive: boolean; projectActive: boolean; changed: boolean }
}
export type ReplayItem = {
  rootDeliveryId: string; incidentId: string; sourceId: string; replayDeliveryId: string | null
  eventId: string; eventType: string; outcome: string; skipReason: string | null; attemptCount: number
  lastAttemptNumber: number | null; lastAttemptAt: string | null; lastHttpStatusCode: number | null
  failureKind: string | null; recovery: string | null; reviewReason: string | null
}
export type Items = Page<ReplayItem> & { batchId: string; counts: Counts; asOf: string }
export type Target = { id: string; name: string; active: boolean }
export const deadPath = (id: string) => projectBase(id) + '/deliveries?status=DeadLetter'
export const historyPath = (id: string) => projectBase(id) + '/dead-letters/replays'
export const batchPath = (id: string, batchId: string) => historyPath(id) + '/' + encodeURIComponent(batchId)
const batches = (id: string) => projectBase(id) + '/replay-batches'
const batch = (id: string, batchId: string) => batches(id) + '/' + encodeURIComponent(batchId)
const dead = (id: string) => projectBase(id) + '/dead-letters'

export const getIncidents = (id: string, query: Query, signal: AbortSignal) =>
  authorized<Incidents>(dead(id) + '?' + queryParams(query), { signal })
export const getRelated = (id: string, incidentId: string, page: number, signal: AbortSignal) =>
  authorized<Page<Related>>(dead(id) + '/' + encodeURIComponent(incidentId) + '/deliveries?page=' + page + '&pageSize=10', { signal })
export const getHistory = (id: string, query: Query, signal: AbortSignal) =>
  authorized<Page<Batch> & { availability: ReplayAvailability }>(batches(id) + '?' + queryParams(query), { signal })
export const getBatch = (id: string, batchId: string, signal: AbortSignal) =>
  authorized<BatchDetail>(batch(id, batchId), { signal })
export const getItems = (id: string, batchId: string, query: Query, signal: AbortSignal) =>
  authorized<Items>(batch(id, batchId) + '/items?' + queryParams(query), { signal })
export const getAttempt = (id: string, replay: string, number: number, signal: AbortSignal) =>
  authorized<Page<Attempt>>(deliveryPath(id, replay) + '/attempts?page=' + number + '&pageSize=1', { signal })

export async function targets(id: string, q: string, page: number, signal: AbortSignal) {
  const result = await authorized<Page<Endpoint>>('/v2' + projectBase(id) + '/endpoints/search',
    { ...jsonPost({ page, pageSize: 10, ...(q && { q }) }), signal })
  return { ...result, items: result.items.map(e => ({ id: e.endpointId, name: endpointName(e), active: e.isActive })) }
}
export const previewReplay = (id: string, body: ReturnType<typeof previewBody>, signal: AbortSignal) =>
  authorized<Preview>(batches(id) + '/preview', { ...jsonPost(body), signal })
function submit(path: string, data: object, key: string, signal: AbortSignal) {
  return authorized<{ batchId: string }>(path, { ...jsonPost(data), signal,
    headers: { 'Content-Type': 'application/json', 'Idempotency-Key': key } })
}
export const confirmReplay = (id: string, previewId: string, key: string, signal: AbortSignal) =>
  submit(batches(id), { previewId }, key, signal)
export const approveDestination = (id: string, detail: BatchDetail, key: string, signal: AbortSignal) =>
  submit(batch(id, detail.batch.batchId) + '/confirm-destination',
    { expectedVersion: detail.version, destinationRevision: detail.destination.revision }, key, signal)
