# EventFlow dashboard API migration

Use the [generated API](EventFlow_Backend_API.openapi.json) for the implemented wire contract. The [audit](EventFlow_Backend_Spec.md) describes request budgets. This guide is for the next React release. No client changes ship with the API.

## Rollout order

1. Deploy the additive migration, API and workers. Keep all legacy collection reads available. Verify PATCH, errors and one-time receipts against staging.
2. Update `src/api/client.ts`, account data and `routes.ts`. Move the workspace, switcher and Projects to individual context and paged reads. Update endpoint pickers and delivery labels together.
3. Migrate each directory separately. Replace client filters, sorts and slices with request builders before displaying a partial result. Keep the previous loader available for a client rollback.
4. Replace the overview, sidebar and delivery count probes. Use the new publish, replay and rotation receipts. Retest the network budgets below on the migrated client. Monitor old GET usage before agreeing a retirement window. No retirement date is set.

Paths here include `/api`. The current `request` and `authorized` helpers already add it. Pass `/v2/projects` to those helpers. Let `P` mean `/api/projects/{projectId}` and `V` mean `/api/v2/projects/{projectId}`. Substitute complete UUIDs. Use the access JWT and existing refresh flow for dashboard calls. Only publication uses a live key.

## Shared paging and error handling

All page arguments are optional. Defaults are page 1 and page size 25. Valid pages are 1–1,000,000 and sizes 1–100. Keep the 5/10/25/50/100 picker and 3/4-row previews. Change a filter, page size or sort and reset to page 1. Render the returned page and `totalCount`. A valid page past the end returns 200 with empty items and the correct total. After removing the last row, request the previous valid page. Never fetch all pages to populate a tab, selector or badge.

Pass `direction=asc` or `desc`. Most lists sort by `createdAt`. Invitations use `expiresAt`, dead-letter incidents use the selected time field, replay history uses `startedAt` and batch items use `position`. Default ascending for members, invitations and batch items, descending elsewhere. Ties use ID ascending. Each request has its own snapshot. Retain query state only where safe, debounce text input, cancel obsolete loads via `AbortSignal` and discard late responses. Use a single request per changed list. Keep formatting, copy actions, row selection, keyboard navigation, timers, loading, error, retry and empty states in React.

Trim `q`. Matching is literal and case-insensitive, including percent and underscore. Filters combine with AND. Omit unused values, including the UI label All. Keep identity searches in memory. Endpoint and key queries require JSON POST bodies, with `{}` for defaults. Keep them out of URLs, logs, analytics and persistent storage. Never transmit pasted credentials as searches.

```ts
type Page<T> = { items: T[]; page: number; pageSize: number; totalCount: number }
type Directory<T> = Page<T> & { asOf: string }
type StatusPage<T> = Directory<T> & { statusCounts: Record<'All' | 'Active' | 'Inactive', number> }
type WorkspaceProject = Project & { deadLetterCount?: number }
type Destination = { label: string; isActive: boolean }
type DeliveryRow = Delivery & { endpoint: Destination }
type DeliveryCounts = Record<'Queued' | 'Processing' | 'Delivered' | 'Failed' | 'RetryScheduled' | 'DeadLetter', number>
type DeliveryPage = Page<DeliveryRow> & { summary?: {
  asOf: string; projectTotal: number; projectDeadLetterCount: number
  scopeTotal: number; byStatus: DeliveryCounts
} }
type Overview = {
  asOf: string; eventCount: number; deliveryCount: number; activeEndpointCount: number
  byStatus: DeliveryCounts; recentEvents: EventRow[]; recentDeliveries: DeliveryRow[]
  needsAttention: DeliveryRow[]; setup?: { hasUsableLiveKey: boolean; hasActiveSubscription: boolean }
}
type EndpointDetail = Endpoint & { projectId: string; hasDeliveryHistory: boolean }
type KeyRow = ApiKey & { status: 'Active' | 'GracePeriod' | 'Revoked' }
type KeyPage = Directory<KeyRow> & { typeCounts: Record<'All' | 'Live' | 'Test', number>; nextChangeAt: string | null }
type Roster<T> = Directory<T> & { projectId: string; rosterTotal: number }
type Pending<T> = Directory<T> & { pendingTotal: number; nextChangeAt: string | null }
type PublishReceipt = { eventId: string; createdAt: string; deliveryCount: number }
type Rotation = Pick<ApiKey, 'apiKeyId' | 'projectId' | 'keyPrefix' | 'isLive' | 'createdAt'> &
  { plainTextKey: string; previousKey: { apiKeyId: string; revokedAt: string } }
type ApiProblem = { type: string; title: string; status: number; code: string; detail: string
  traceId: string; errors?: Record<string, string[]> | null; error?: string }
```

Extend the existing `DeliveryDetail.delivery` to `DeliveryRow`, add `projectId` to event and endpoint rows and both parent IDs to subscriptions. Keep payloads and attempt bodies as untrusted strings. Use `detail`, then `error`, then `title`, retain `code` and `traceId` and render field errors beside inputs. Handle empty challenges. Retry a 401 through existing renewal once. Revalidate access on 403 or 404. Distinguish malformed input (400), conflict (409), unsupported media (415), validation (422) and unavailable service (5xx).

## Page-by-page changes

### 01–03 · Sign-in, registration, invitations and profile

Keep register, login, cookie refresh, logout and invitee GET/accept. Registration requires upper and lowercase, digit, nonalphanumeric and at least eight characters. Keep email read-only. PATCH is available without a project. Submit only changed names, at least one, nonblank and at most 50 characters each before trimming. Update the account cache, refresh visible roster/context and retain typed input on error. Previously issued JWT names can remain stale until renewal.

```http
PATCH /api/auth/me
Content-Type: application/json

{"firstName":" Ella "}
```

```json
{"userId":"efa812d0-4fab-4c37-a89b-c4e608fcaac1","firstName":"Ella","lastName":"Davis","email":"ella@example.com","roles":[]}
```

Place the current project first. When opening Profile fetch `GET /api/v2/projects?pageSize=3`, remove a duplicate current ID and show at most three. View all links to Projects.

### 04 · Projects, switcher and workspace

Replace the full `GET /api/projects` lookup in `workspaceLoader` with `GET P`. Use project role from this response for route guards. Clear prior counts, selections and privileged state on switch. Direct links work independently of the switcher page. Load the switcher only on open.

The sidebar uses `GET P/dead-letters/unread-count` and hides both the badge and collapsed dot when `unreadCount` is zero. Refresh on navigation, tab focus and every 30 seconds while visible. The optional `includeDeadLetterCount=true` project field counts all dead letters.

Replace `project-directory.ts` array operations with `GET /api/v2/projects?q=flow&role=Owner&status=Active&page=1&pageSize=1`. Search project name or ID, maximum 200. The counts ignore only status.

```json
{"items":[{"projectId":"afd4f842-83a9-456f-8a9a-07e434d86b32","name":"Flow","role":"Owner","isActive":true,"createdAt":"2026-12-01T00:00:00Z"}],"page":1,"pageSize":1,"totalCount":2,"statusCounts":{"All":3,"Active":2,"Inactive":1},"asOf":"2026-12-23T12:00:00Z"}
```

### 05 · Overview and first delivery

Use `GET P/overview` in `overview-loaders.ts`. Remove per-status requests, merges, `listEndpoints`, `hasLiveKey` and `hasSubscription` loops. Each activity list has at most five rows. Derive setup from active endpoint, event and Delivered counts plus the optional manager flags. Grace-period live keys qualify. Missing setup means restricted access. On failure keep navigation available and show retry. Expand a row via `GET P/deliveries?eventId={eventId}&pageSize=10`.

```json
{"asOf":"2026-12-23T12:00:00Z","eventCount":0,"deliveryCount":0,"activeEndpointCount":0,"byStatus":{"Queued":0,"Processing":0,"Delivered":0,"Failed":0,"RetryScheduled":0,"DeadLetter":0},"recentEvents":[],"recentDeliveries":[],"needsAttention":[],"setup":{"hasUsableLiveKey":false,"hasActiveSubscription":false}}
```

### 06–07 · Events, publication and event details

Keep `GET P/events` and `GET P/events/{eventId}`. Send optional exact `eventType`, `eventId`, `createdFrom`, `createdBefore`, `direction` and paging. Example `GET P/events?eventType=order.placed&createdFrom=2026-12-01T00:00:00Z&createdBefore=2027-01-01T00:00:00Z&direction=asc`. Use RFC 3339 instants including an offset, inclusive start and exclusive end. Encode plus as `%2B`. Historical type matching stays exact. New publication and subscription types are trimmed and invariant lowercase. Verify publisher and receiver expectations before rollout.

Continue sending `POST P/events` with a temporary live key in `X-API-Key` or Bearer, plus `Idempotency-Key` and a JSON body such as `{"eventType":"order.placed","payload":{"id":42}}`. Omit cookies and the dashboard JWT. Preserve raw JSON numbers. Parse the 202 via `response.json()` in `api/overview.ts` and link to the returned ID.

```json
{"eventId":"efa812d0-4fab-4c37-a89b-c4e608fcaac1","createdAt":"2026-12-23T12:00:00Z","deliveryCount":1}
```

Retry identical input with the same key. A different event returns 409 `idempotency_conflict`. A new intent needs a new key. Disable publication on inactive projects and handle `project_inactive` when the server gate is enabled. For destinations use the delivery rows’ `endpoint.label` and `endpoint.isActive`. Remove full endpoint reads and local label lookup.

### 08–09 · Deliveries, dead letters, detail and attempts

Use `GET P/deliveries?includeSummary=true&endpointId={endpointId}&status=DeadLetter`. Optional `eventId`, `deliveryId`, `eventType`, dates and paging combine with endpoint and status. Use the resource’s own creation time. Remove six status probes, project count probes and endpoint collection loading. Example summary inside the page follows.

```json
{"asOf":"2026-12-23T12:00:00Z","projectTotal":1250,"projectDeadLetterCount":18,"scopeTotal":42,"byStatus":{"Queued":1,"Processing":1,"Delivered":33,"Failed":2,"RetryScheduled":2,"DeadLetter":3}}
```

Use 1,250 for the project heading, 18 for the total dead letters across the project, 42 for All and 3 for this pager’s `totalCount`. Skip summaries on previews. Keep `GET P/deliveries/{deliveryId}` and `/attempts?page=1&pageSize=25`. Remove the separate endpoint request. The URL and destination are current. Show replay only to Owner, Admin or Developer for Delivered, Failed or DeadLetter when both resources are active. Confirm downstream effects. Send `POST P/deliveries/{deliveryId}/replay` with one fresh `Idempotency-Key` per confirmed action. Reuse on uncertain outcomes for up to 24 hours. Both idempotency headers accept 1–200 nonblank characters. A 202 returns the original queued summary and Location. Fetch detail to see progress. Without a replay key each successful POST creates work.

Delivery summaries include nullable `deadLetterReadAt` and `deadLetterReadBy`. When a visible detail view opens a DeadLetter with no timestamp, Owner, Admin and Developer clients send a bodyless `PUT P/deliveries/{deliveryId}/read`. The server records the first authenticated reader’s user ID and UTC timestamp. Repeating the request preserves both fields. Use the returned `unreadCount` for the sidebar. ReadOnly members can inspect delivery details without changing the shared count. Listing, filtering and replaying deliveries leave the source read status unchanged.

After confirmation, the same roles can send a bodyless `PUT P/dead-letters/read` without query parameters. This marks every unread dead letter in the project as read, including rows outside the current filters and page. Existing first readers and timestamps stay intact. Refresh the list and use the returned `unreadCount` because new dead letters can arrive during the update.

### Replay history and failure review

Use the project JWT and the [recovery operations in OpenAPI](EventFlow_Backend_API.openapi.json). All active members can read these routes, including ReadOnly. A read never changes shared dead-letter receipts. Use the API's server timestamps and keep event payloads and receiver response bodies out of history rows.

| Request | Meaning |
| --- | --- |
| `GET P/replay-batches` | History with initiator, stored endpoint label, accepted/start/completion times, status, block reason, parent ID and counts. Filter by `endpointId`, `status`, `startedFrom` or `startedBefore`. Start bounds use RFC 3339 with offset, inclusive start and exclusive end. Unstarted batches sort by acceptance time and drop out when either bound is supplied. Default order is newest first. |
| `GET P/replay-batches/{batchId}` | Read the batch at the confirmation Location. The response includes `batch`, `version`, `criteria`, current `destination`, `followUpBatchIds`, `eligibleForRetry`, `lastApproval` and `asOf`. Use the returned counts for progress. Completed includes delivered, failed and skipped. Remaining includes waiting and active. |
| `GET P/replay-batches/{batchId}/items?outcome=Failed` | View failures. Omit `outcome` for all items. Other filters are `Waiting`, `Active`, `Remaining`, `Delivered` and `Skipped`. Default order is ascending dispatch position. Use filtered `totalCount` for paging and unfiltered `counts` for the batch. |

Both lists accept `page`, `pageSize` and `direction`. The optional `sortBy` is `startedAt` for history and `position` for items. Batch statuses are `Queued`, `Running`, `Blocked`, `Completed`, `PartialSuccess`, `Failed` and `Skipped`. A missing initiator membership displays as “Former member”.

Use `incidentId`, `sourceId` and `replayDeliveryId` to navigate the first dead letter, the actual replay source and its new delivery. For an expanded failure with a replay ID and a positive last attempt number, call `GET P/deliveries/{replayDeliveryId}/attempts?page={lastAttemptNumber}&pageSize=1`. Treat its response as untrusted text. Display `outcome` as the batch result and `recovery` as the current state. An item can remain Failed in history after another replay has recovered it.

**Project rollout.** Incident lists, previews, batch history and batch details return `availability` with `previewEnabled`, `acceptanceEnabled` and `reason`. Check role and resource activity separately. Require positive availability for new work and check again on the preview. A disabled operation returns HTTP 503 with `bulk_replay_disabled`, `replay_preview_disabled`, `replay_workers_disabled` or `replay_dispatch_paused`. A matching confirmation receipt remains retrievable after rollback. Treat other transport failures as uncertain and reuse the same key.

**Retry remaining failures.** An Owner, Admin or Developer can preview failures from a terminal batch with `POST P/replay-batches/preview` and `{"parentBatchId":"22118959-1487-4877-b7e5-34e95f2eae63","speed":"Standard"}`. Omit all other filters. Check the returned eligibility and exclusions again before confirmation. Follow-ups use the same project rollout controls as new batches.

**Review a changed destination.** Only an Owner, Admin or Developer can approve. For a Blocked batch with `blockReason=destination_changed`, show the current safe URL, endpoint and remaining count. Check project and endpoint activity. After explicit approval, send `POST P/replay-batches/{batchId}/confirm-destination` with `{"destinationRevision":"f6ffea9b-bbae-43fd-9d3b-9daabbfec351","expectedVersion":7}` using the actual `destination.revision` and `version` from the reviewed details. Never send a URL override. Supply one fresh `Idempotency-Key` for this action. Keep it for retries of the same input for 24 hours. HTTP 202 returns the approval receipt and Location for the same batch. The worker resumes only outstanding items.

On HTTP 409 with `batch_changed`, `destination_changed` or `review_not_required`, refresh detail and require a fresh review if still blocked. A reused key with different input returns `idempotency_conflict`. Paused resources return `project_inactive` or `endpoint_inactive`. Neither a retry nor a page refresh grants new permission.

### 10–11 · Endpoints and subscriptions

Replace `endpoint-directory.ts` with `POST V/endpoints/search` using `{"q":"inventory","status":"Active","pageSize":10}`. Search description, URL or ID up to 2048. Counts ignore only status. Filter for active endpoints when subscribing. Include inactive ones in history pickers. Load options on demand. Resolve a selected ID via `GET P/endpoints/{endpointId}`. Use `hasDeliveryHistory` for delete confirmation. A racing 409 `endpoint_has_deliveries` means offer deactivation. Success is 204.

Managers use `GET V/endpoints/{endpointId}/subscriptions?pageSize=4` for the preview and an independent page for the tab or dialog. Search type or subscription ID with `q` up to 100. Keep existing writes. Remove full-list duplicate checks. Show `errors.eventType` on 409 `subscription_exists`. Reveal the signing secret only after creation.

### 12 · API keys

Owner/Admin only. Replace `key-directory.ts` and full GET with `POST V/apikeys/search` using `{"q":"ef_live_","type":"Live","status":"GracePeriod","pageSize":25}`. Search only a public prefix fragment or ID up to 36. Reject secret-shaped values locally. Use `status` and `typeCounts`. The latter ignores only type. Revalidate at `nextChangeAt` using `asOf` for clock offset and when a stale tab regains focus. For `POST P/apikeys/{apiKeyId}/rotate` send `{"isLive":true}`. Update `issueKey` to return the receipt to the dialog, use `previousKey.revokedAt` and remove the previous-key GET. Clear `plainTextKey` when closed. Never put it into route data or cache.

### 13–14 · Members, pending invitations and project settings

Replace `member-directory.ts` array logic with `GET V/members?q=amara&role=Developer&status=Active`. Search joined names or user ID up to 200. Use `rosterTotal` for the tab. Only Owner/Admin load `GET V/invitations?role=Developer&sortBy=expiresAt&direction=asc`. Search invitation or invitee ID up to 36, never email. The unopened tab can use `pageSize=1`. Use `pendingTotal` and revalidate at `nextChangeAt` including off-page expiry. Both totals ignore user filters.

Keep current invitation acceptance, revocation, member and settings writes. Invite by exactly one of registered email or user ID. Only the owner appoints or manages admins or transfers to an active admin. Avoid self-management and reactivate before changing an inactive role. Refresh both tabs and context after transfer. Developers can rename. Only managers toggle active state. Settings needs only account and direct project reads.

## Browser verification targets

These include account and workspace reads, count read-only POST searches and exclude refresh, assets and closed pickers. They remain targets until the client migrates.

| View | Audited | Target |
|---|---:|---:|
| Projects | 2 | 2 bounded |
| Overview with one expansion / empty with five endpoints | 12 / 17 | 4 / 3 |
| Events with one expansion / event detail | 6 / 6 | 4 / 4 |
| Deliveries / endpoint-filtered / endpoint plus status | 10 / 12 / 11 | 3 / 3–4 / 3–4 |
| Delivery detail | 6 | 4 |
| Endpoints with manager expansion | 5 | 4 |
| Endpoint overview / subscriptions | 6 / 5 | 5 / 4 |
| Keys / manager Members / Settings | 4 / 5 / 3 | 3 / 4 / 2 |

Verify direct access beyond 100 projects, rapid filter changes, back/forward state, zero privileged calls after a downgrade, account refresh and navigation after mutations in the migrated browser. Check no secrets appear in history or telemetry.
