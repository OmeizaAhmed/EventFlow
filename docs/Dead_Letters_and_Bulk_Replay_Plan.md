# Dead letters and bulk replay

**Implementation plan · 31 December 2026 · Phase 6 local release rehearsal**

### Implemented backend contract

See the [OpenAPI contract](EventFlow_Backend_API.openapi.json) for the recovery routes. Apply the Phase 1 migration and [reconcile historical deliveries](../src/EventFlow.Infrastructure/Persistence/Scripts/README.md) before relying on incident totals. The following calls use a user JWT under `/api/projects/{projectId}`.

1. An active member can call `GET /dead-letters?endpointId={endpointId}&range=3h&pageSize=5`. Use the returned `from` and `before` in place of `range` on subsequent pages to keep the same time window. The default time field is `deadLetteredAt`. Offsets are required for explicit times, with at most microsecond precision. The four tab counts exclude records requiring review. The All count includes those records.
2. Call `GET /dead-letters/{incidentId}/deliveries` with the incident ID from a row to browse related deliveries. Neither read route changes read receipts.
3. An Owner, Admin or Developer can call `POST /replay-batches/preview` with the same endpoint and time bounds. Carry over exact event and recovery filters if selected. For a fresh three-hour window, the body can be `{"endpointId":"efa812d0-4fab-4c37-a89b-c4e608fcaac1","range":"3h","speed":"Standard"}`. Omit paging and unused fields. The alternative `parentBatchId` mode requires an existing terminal batch.

A preview freezes up to 1,000 eligible sources for 10 minutes. Zero eligible returns HTTP 200 without a usable preview ID. A larger selection returns HTTP 400 with `preview_too_large`. Each API instance allows 30 preview requests per actor and project per minute. The database allows 10 unconsumed, unexpired previews per actor in a project and 100 across the project. Limit violations return HTTP 429. These initial settings need staging validation.

Preview never reserves work, creates a batch or sends a webhook.

### Phase 3 acceptance and dispatch

**Batch creation is off by default.** The [release runbook](Replay_Release.md) describes project selection, queue controls and rollback. All API hosts and delivery workers must understand reservations before enabling creation.

In an enabled project, an Owner, Admin or Developer calls `POST /replay-batches` with `{"previewId":"8ec0ff18-2171-459d-8fba-8b292be246e0"}` and a single `Idempotency-Key` header of 1–200 characters. Each server allows 30 confirmation requests per minute per actor and project, shared with destination approvals. The HTTP 202 response contains the batch ID, initial counts, queued status and acceptance time. Follow `Location` to read the batch.

- Reuse the same key and preview after a lost response. The original receipt lasts 24 hours, including after preview cleanup. Authorization is checked every time. Reusing a key for different input returns HTTP 409 with `idempotency_conflict`.
- Expired, consumed, stale and destination-changed previews return HTTP 409 with `preview_expired`, `preview_consumed`, `preview_changed` or `destination_changed`. Unknown or inaccessible previews return HTTP 404. A conflicting single replay returns HTTP 409 with `replay_reserved`. The server locks all selected roots and accepts the entire frozen set atomically. New matching deliveries are excluded.
- Hangfire runs `webhook-replays` separately from ordinary deliveries. Under `DeliveryProcessing`, `ReplayWorkerCount` defaults to 2 per host, `ReplayEndpointOutstanding` to 32 active children per endpoint and `ReplayEndpointAttemptsPerSecond` to 20. Configure identical limits on all hosts. Every claim, including a retry, uses a shared endpoint permit at the stricter of the batch rate and endpoint ceiling. These are maximum rates. Receiver latency and worker availability affect throughput.
- A queue turn takes at most 32 steps. The minute sweep reconciles unsettled batches, recovers interrupted work and replaces lost queue submissions. The existing delivery lease fences the outcome. A receiver can still process the same event more than once after a lost acknowledgement. Receivers should deduplicate using the event ID.
- Inactive projects or endpoints block further sends until reactivation. A changed URL keeps the batch blocked for explicit destination review. No request goes to the replacement URL automatically. Existing per-delivery dead-letter notifications remain in place. No batch notification is sent.

### Phase 4 history and remediation

Apply migration `20261231151409_ReplayDestinationApprovals` after Phase 1 and before deploying these routes. It adds a durable approval history keyed by batch and version, with actor ID, previous and reviewed endpoint revisions, approval time and remaining count. No destinations, credentials or raw keys are copied into this table. Retain it on rollback to preserve the audit trail.

The [API guide](Frontend_API_Migration_Guide.md#replay-history-and-failure-review) covers the read routes, failure-only preview and explicit destination approval. Active project members can inspect historical outcomes. Owner, Admin and Developer can approve a blocked destination. Follow-ups use the same acceptance controls as new batches.

Collect the .NET meter `EventFlow.Replay` from each API and worker process. It emits the following instruments without project, actor, endpoint or batch IDs.

| Instrument | Meaning |
| --- | --- |
| `replay.batches.accepted` | Newly committed batches |
| `replay.commands.deduplicated` | Confirmation or destination commands served from an existing receipt |
| `replay.previews.expired` | Confirmation attempts rejected for an expired preview still in storage |
| `replay.dispatch.lag` | Seconds between acceptance and first dispatch |
| `replay.batch.duration` | Seconds from acceptance to the terminal outcome, tagged by status |
| `replay.batches.blocked`, `replay.items.skipped` | Dispatch blocks and skipped items, tagged by reason |
| `replay.destinations.approved` | Committed approvals |
| `replay.reconciliation.mismatches` | Sweeps that repair a batch or detect inconsistent counts |

### Phase 5 dashboard

The [dashboard routes](Frontend_Flow_Map.md) use the existing Dead letters sidebar link. Select an endpoint and **Last 3 hours**, then choose **Bulk replay**. Paging and preview reuse the server’s absolute time bounds. A fresh replay without a time filter defaults to the last three hours. History starts with all dates so unstarted batches remain visible.

Confirmation requires a server preview. The client keeps one operation key in memory for retries and records a pending confirmation flag in the tab. If the key is lost, check **Replay history** before starting again. **View failures** opens the first failed item and loads its latest response on demand. Follow-up previews send the parent batch ID and speed only.

The client displays server availability and never falls back to individual replays. The Phase 6 controls leave all live projects disabled by default.

### Design reference

The first release should let a developer recover the Analysis endpoint after an outage in one confirmed operation. For the example below, 100 deliveries entered dead letter between 09:00 and noon WAT. The receiver is healthy again. The developer should be able to leave the browser, return to the batch, inspect three failures and replay only the ones that still need recovery.

The light and dark concepts in `mockup/dead-letters/` cover the list, four replay dialogs, history and failure review. They are local design references in a Git-ignored directory. The interaction details below also describe the screens for readers without those files. Follow [DESIGN.md](DESIGN.md) and the [frontend plan](EventFlow_Frontend_Plan.md). The API paths, storage changes, limits and operational policies below are **proposals**.

**Recommended architecture.** The browser submits one reviewed selection. PostgreSQL holds the selection, batch, work items and results. Hangfire schedules work. The existing delivery processor sends the webhooks and records attempts. The recovery page answers “What still needs attention?” and history answers “What happened during this run?”

## 1. Product scope and acceptance scenario

| Step | What the developer sees | What EventFlow must guarantee |
| --- | --- | --- |
| Find the incident | Dead letters → Analysis → Last 3 hours. All 100, Unresolved 100. | Match when automatic delivery stopped. The five visible rows in the mockup are one page of the selection. |
| Configure | Bulk replay opens with Analysis, all matching event types, last 3 hours and Standard speed. | Carry through all applied filters. Require one endpoint. Show the count across pages. |
| Preview | Today, 9:00 AM–12:00 PM WAT, 100 eligible, 0 recovered, 0 in progress. | Freeze the exact selection and destination. Preview sends nothing and makes no read receipts. |
| Confirm | Replay 100 deliveries. The confirmation warns that the receiver may process an event twice. | Return a durable batch ID. Only the selected endpoint gets new deliveries. |
| Follow progress | 77 delivered, 3 failed, 20 remaining means 80% complete. | Only terminal outcomes count toward completion. Closing the dialog or tab has no effect on the job. |
| Review | Partial success, 97 delivered and 3 failed. History shows the initiator, start time and outcome. | All 100 original deliveries retain their attempt histories. The recovery view shows 97 recovered and 3 replay failed. |
| Investigate | View failures from either entry point opens the same batch with Failed selected. | Show the three failed replays, each linked to its original. No automatic resend. |
| Recover the rest | Replay 3 failed deliveries opens a fresh preview. | If one was already fixed independently, show 2 eligible and 1 recovered. A confirmed follow-up creates a separate linked batch. The first batch remains 97/3. |

**First release** covers endpoint and time-based selection, exact event filters, controlled dispatch, persistent progress, history, failure inspection and failure-only follow-ups. Preserve individual replay, the normal Deliveries list, shared read receipts and the existing authorization model.

**Later releases** can add arbitrary row selection, user pause/resume/cancel, custom speeds, scheduled recovery, incident grouping and health-based suggestions. Operational blocking for an inactive or changed destination belongs in the first release. No automatic replay after an outage.

## 2. Establish the meaning of each count

### One recovery row per original delivery

Keep every delivery and attempt in the existing history. For the recovery screen, group the original and its linked replays by following `ReplayOfDeliveryId` to the first delivery in the chain. Call that ID the root. Do not group by URL, event type or event ID alone. One event can have multiple destinations.

- A root enters the recovery list when a member of its chain first reaches `DeadLetter`. Keep that first dead letter as the incident record. This also covers a manual replay of an originally delivered event that subsequently dead-letters.
- Anchor time filtering to that first dead letter. A later failed replay updates the recovery status and links to its latest error without moving the incident outside the original outage window. To find failures from a particular replay use its batch details.
- Show the incident delivery's ID, time, error and attempts together. Link the recovery status to the latest replay where available. Label the original and replay distinctly when their IDs differ.
- The ordinary delivery history, delivery status counts and unread badge still count **actual delivery records**. An additional failed replay creates another dead letter there. The recovery page counts **distinct incidents**. Explain this distinction beside the counts and make all related dead-letter records reachable, including unread ones, from the row.
- The existing sidebar badge is project-wide and shared. Indicate unread if any related dead letter is unread. Opening a delivery detail retains its existing per-record read behavior. Listing, expansion, preview, confirmation and polling never mark records read. Mark all as read keeps its project-wide confirmation, including filtered-out records.

| Recovery tab | Rule, evaluated in this order | Eligible for bulk replay |
| --- | --- | --- |
| Recovered | A replay after the incident succeeded. A later intentional resend cannot erase an earlier recovery. | No |
| Replaying | A batch holds a live reservation or a related delivery is queued, processing or retry scheduled. | No |
| Replay failed | A recovery replay ended unsuccessfully, with no success or work outstanding. | Yes, once per root |
| Unresolved | No recovery replay has completed or is active. | Yes |

Determine ordering using lineage and persisted sequence or timestamps with a stable ID tie-breaker. Exclude successes that preceded the incident. Preserve the ability to intentionally replay a delivered record individually. Treat incomplete or inconsistent legacy chains conservatively, surface a reason and require inspection before sending.

### Time, filters and limits

- Persist UTC instants via the existing clock. Use inclusive start and exclusive end. For the example, 09:00–12:00 WAT is 08:00–11:00 UTC. Show the absolute date, time and zone at confirmation. Use the viewer's local zone in the dashboard, including offset when ambiguous.
- Support 15 and 30 minutes, 1, 3, 6, 12 and 24 hours, 7 days and custom bounds. Resolve relative ranges once on the server for preview. List paging reuses its resolved bounds until explicit refresh or a filter change. Show refreshed counts before confirmation if the window moved.
- Default to **Dead-lettered during**. Offer **Created during** as an explicit alternative using the incident delivery's creation time. Never silently substitute creation time for an unknown dead-letter timestamp.
- Keep event ID, exact event type, endpoint, recovery tab and time constraints when opening the dialog. Display inherited constraints, including any hidden behind additional filters. A user must deliberately clear a constraint to broaden the selection. Changing any criterion or speed invalidates the preview.
- Proposed initial controls are a 10-minute preview lifetime, 1,000 eligible roots per batch, and Slow 1/s, Standard 5/s, Fast 20/s as maximum attempt start rates. Validate these in staging. Return an actionable error for an oversized selection, never silently take the first page or first 1,000. Split larger incidents into adjacent windows until higher limits are proven.

## 3. Backend work

### 3.1 Domain and persistence

Keep controllers thin. Put selection, authorization and orchestration in Application, delivery transitions and recovery rules in Domain, and EF Core, transactions, Hangfire and scheduling in Infrastructure.

| Proposed change | Data and invariants |
| --- | --- |
| Delivery | Add nullable `DeadLetteredAt` plus timestamp provenance and a queryable root ID. New originals use their own ID. Replays inherit the root and keep their immediate `ReplayOfDeliveryId`. Set the timestamp once inside `MarkDeadLetter` with a clock value supplied by the processor. Preserve existing read and lease fields. |
| Delivery attempt | Add an optional failure kind from the sender through the processor to the attempt for timeouts, connection failures and other non-HTTP outcomes. Prefer the recorded HTTP code when present. Do not classify failures by matching free-form error text. |
| Replay preview and preview items | Opaque ID, project, actor, endpoint, destination version, normalized filters, absolute bounds, speed, parent batch if applicable, counts, expiry and consumption marker. Store one eligible root, source ID and observed recovery version per item. No payloads, response bodies, signing material or duplicate URLs. |
| Replay batch | ID, project, endpoint, initiator, accepted preview ID, parent batch ID, immutable criteria, chosen rate, destination version, timestamps, execution state, block reason and aggregate counts. Keep a safe display label for the destination. Resolve actor names with a fallback for former members. |
| Replay batch item | Batch ID, root ID, incident ID, actual source ID, stable ordering key, nullable new delivery ID, state, skip reason and timing. Unique batch/root and unique non-null replay delivery ID. A filtered unique constraint permits one active bulk reservation per root across batches. |
| Confirmation receipt | Persist a digest scoped to project, actor and operation key, request fingerprint, batch ID and expiry. Follow the current 24-hour replay receipt policy. A unique consumed preview ID prevents a second batch even with a different key. |
| Dispatch coordination | Durable per-endpoint pacing state shared by workers, plus bounded item claims with lease owner and expiry. Reuse delivery leases for actual HTTP attempts. |

Use the existing event and endpoint foreign keys to verify both belong to the project. Validate that every source, root and replay has the same event and endpoint. Avoid cascade deletion of audit history. Use a destination revision that changes only when the URL changes, including changes made through endpoint updates. Do not copy endpoint secrets into batch storage.

**Migration sequence**

1. Add nullable fields, new tables and constraints. Deploy writers before the backfill. Keep the new reads and batch creation disabled.
2. Populate root IDs from existing links in bounded, restartable chunks. Detect cycles, missing parents and cross-project or cross-endpoint links. Report and isolate anomalous rows. Derive the first incident per root.
3. For historical dead letters use the final recorded attempt by attempt number as an **estimated** transition time. Mark it estimated and disclose that in date-filtered previews. Leave missing evidence unknown, visible in the unbounded list and excluded from time selection. Reconcile counts before enabling the UI.
4. Index root and parent traversal, endpoint plus dead-letter time and ID, batch history by project/start/ID, item lookup by batch/state/order and active reservations. Reuse the attempt-number index. Measure PostgreSQL query plans and migration lock duration with realistic data. Add a maintained incident projection only if indexed queries miss the agreed budget.
5. Retain terminal batches with delivery history under the project's retention rules. Purge expired previews, item snapshots and receipts in bounded sweeps. Do not purge active or accepted work.

### 3.2 Selection and confirmation

Use one project-scoped query for the list, tab totals, preview and eligibility checks. Extend the snapshot and paging patterns in `ReadQueries`. Compute tab counts after the other filters and before applying the selected tab. Fetch the latest attempt summary by attempt number without loading all attempts or response bodies.

1. **Preview.** Validate one active endpoint, active project, actor, filters and speed. In a consistent snapshot count distinct roots and categorize exclusions. Store only eligible IDs and the exact source to replay, ordered oldest first. Use the first dead letter for an unresolved incident and the latest terminal failed recovery for a subsequent replay. Record a version derived from relevant delivery IDs, outcomes and reservations to detect changes before confirmation. Do not reserve work yet. For follow-ups, select only terminal failed items of the indicated parent batch, then evaluate current recovery across their entire chains. Never repeat the parent's time query.
2. **Confirm.** Reauthorize before returning even a cached receipt. Validate one required `Idempotency-Key` using the existing header rules. Look up its receipt before checking preview expiry. Same key and same preview returns the same batch. Different input with that key is a conflict. Bind the preview to its actor and project and reject expired or changed destinations.
3. **Reserve atomically.** In a short transaction lock affected roots in stable ID order, recheck eligibility and source versions, and write the batch, items, reservations, consumed marker and receipt together. If the eligible set changed before acceptance, return a conflict and ask for a refreshed preview. Never add newly matching IDs. Serialize concurrent single replay creation on the same root as well. Return an active-batch conflict for a conflicting new single replay while preserving prior keyed receipts and unrelated single replay behavior.
4. **Accept.** Return HTTP 202 and a batch location after commit. Trigger the coordinator after commit. A failed enqueue is recoverable from database state. A browser timeout retries the same confirmation key. An abandoned preview expires without dispatch.
5. **Recheck before dispatch.** A newly recovered or invalid item is skipped with a reason and its reservation released. Do not silently replace the item. Apply the same checks to retries of the coordinator job.

### 3.3 Dispatch, resilience and delivery outcomes

Reuse `Delivery.Replay()`, `DeliveryProcessor`, signing, destination validation, retry policy, attempt persistence and lease fencing. Create a new delivery for the same event and endpoint, never republish the event or reevaluate subscriptions. Do not issue one browser request per delivery.

- Add a bounded Hangfire replay queue and coordinator in the existing job host. Reserve ordinary worker capacity for live traffic. Claim small ordered chunks and keep a bounded number of outstanding deliveries per endpoint. Schedule older incidents first. Concurrent sends and retries may finish out of order.
- Atomically create the linked delivery and record its ID on the reserved item. A restarted job that sees an ID resumes that delivery. Never hold database locks across HTTP calls. Recover unclaimed items, expired coordinator leases, committed deliveries missed by enqueue and stale aggregate counts using recurring sweeps.
- Route bulk deliveries, their scheduled retries and expired delivery leases through the replay queue. Update both direct claim and recovery queries in `DeliveryRepository` and the scheduling paths in `DeliveryJobs` and `DeliveryJobScheduler`. The ordinary recovery sweep must not bypass pacing or let deferred replay rows crowd out live jobs.
- At claim time atomically obtain an endpoint permit across all hosts. Charge every bulk HTTP attempt including retries. Apply the stricter of batch speed and configured endpoint ceiling, with an aggregate cap across overlapping batches. Defer until due without recording a failed attempt. Use a bounded timed loop or a shared permit calculation for subsecond spacing because the existing scheduler rounds retry times to whole seconds. Measure real start intervals and bound the burst. Honor the existing retry delay and Retry-After behavior.
- Recheck the active project, endpoint and pinned URL revision before each send. Use the validated destination consistently through claim and send. An inactive project or endpoint blocks dispatch until reactivation. On URL change, hold remaining work and require an authorized manager of events to review the new destination and explicitly reconfirm before continuing. Never send old work to a changed URL silently. Already-started requests may finish. An accepted batch runs as project work, independent of the initiator's browser session. Every subsequent user command requires current permission.
- Update item outcomes alongside the lease-checked delivery save in `SaveClaimedAsync`. Lost leases cannot advance a batch. A retry scheduled or processing result is outstanding. Delivered is success. Exhausted attempts or permanent failure ending in DeadLetter is terminal failure. Never infer failure just because the latest HTTP attempt failed. Handle abnormal stranded records by reconciliation and report them for investigation.
- Keep delivery and item records authoritative. Update counters only on a successful state transition, reconcile against grouped item counts, and finalize once. Retain existing ordinary failure alerts. For bulk children, propose one completion summary via the notification outbox for a batch with failures, with a project-authorized link to View failures. Gate any replacement of existing per-delivery alerts on explicit product agreement. Do not send both by default.

**Progress contract.** Item states are Waiting, Active, Delivered, Failed and Skipped. Active includes queued, processing and scheduled retry. A reservation stays live through Waiting and Active, including while blocked, and is released atomically when the item becomes terminal. An item must ignore its own reservation and child when checking for competing work. The denominator is the confirmed item count. Completed work equals delivered + failed + skipped. Remaining equals waiting + active. Show skipped reasons separately and never treat them as success. Preview exclusions are outside this denominator.

| Batch state | Meaning |
| --- | --- |
| Queued / Running | Accepted or processing, with work outstanding. Distinguish worker delay from an endpoint failure. |
| Blocked | Work remains and dispatch is suspended for a stated operational reason. Surface the remedy in history and details. |
| Completed | Every confirmed item delivered. |
| Partial success | At least one delivered and at least one failed or skipped, with none outstanding. |
| Failed / Skipped | No successes and work is terminal. Use Failed if any failed, otherwise Skipped. |

Idempotency prevents duplicate batch and child creation. A worker can still lose its lease after the receiver processed a request. Preserve the duplicate-processing warning and the existing event ID so receivers can deduplicate side effects. Never promise exactly-once HTTP delivery.

## 4. Proposed API contract

Use the existing authenticated project prefix `/api/projects/{projectId}`. Add a project-scoped replay controller and a dedicated recovery query. Keep `GET /deliveries`, single replay, attempts and shared read endpoints backward compatible. The new contracts below must be implemented, documented in OpenAPI and integration-tested before connecting the client.

| Method and relative path | Input | Response |
| --- | --- | --- |
| GET `/dead-letters` | Optional endpointId, eventId, eventType, recovery, timeField, relative range or from/before, page, pageSize, direction | Page of incidents, scoped counts for all tabs, resolved bounds, asOf, estimated/unknown time information. Each row carries IDs, event type, destination, first dead-letter time, attempt count, last error summary, recovery, latest replay ID and unread count. |
| GET `/dead-letters/{incidentId}/deliveries` | Paging | Project-scoped chain summary with IDs, relationships, status, date and read state for navigating related records. |
| POST `/replay-batches/preview` | Exactly one source mode, plus a speed preset | Preview ID when eligible, expiry, destination, selection summary, resolved bounds, matching and eligible counts, exclusions by reason, rate and warnings. No send. |
| POST `/replay-batches` | Only previewId in body, required Idempotency-Key header | 202, Location and accepted batch ID with initial counts. Use GET for live progress. |
| GET `/replay-batches` | Endpoint, batch status, startedFrom/startedBefore, direction, paging | History with endpoint label, batch ID, actor, times, status, outcome counts and parent ID. |
| GET `/replay-batches/{batchId}` | Batch ID | Batch metadata, safe destination display, criteria, rate, progress, blocked reason, parent and follow-up links, current count eligible for retry. |
| GET `/replay-batches/{batchId}/items` | Outcome filter and paging | Items with original, source and replay IDs, event type, attempt count, last attempt number/time, HTTP status or failure kind, skip reason, current recovery and batch outcome. Include unfiltered batch counts from the same snapshot. |
| POST `/replay-batches/{batchId}/confirm-destination` | Reviewed endpoint revision, expected blocked batch version and idempotency key | Resume only the blocked remaining work after explicit destination review. Reject changed versions, record the approving actor and time. |

**Preview input modes**

- Filtered selection requires endpointId and a bounded range. Optional eventId, eventType and recovery narrow it. Choose either a preset or two RFC 3339 bounds with offsets. Specify `deadLetteredAt` or `createdAt`. Never accept page, page size, arbitrary URLs or payload overrides.
- Failure-only selection requires a terminal parentBatchId. Resolve its project, endpoint and failed item IDs server-side. Reject mixed filter and parent inputs. Show already recovered and in-progress counts even when no retry is possible.

**Reuse existing APIs.** Expand a terminal failure by requesting `GET /deliveries/{replayId}/attempts?page={lastAttemptNumber}&pageSize=1` for the one-based, contiguous attempt sequence. Use the existing delivery detail page for full inspection. If no attempt exists, show the recorded reason without requesting page zero. Do not ship every response body in the list. For large endpoint pickers use the existing `POST /api/v2/projects/{projectId}/endpoints/search`. Offer exact event type entry without requiring subscription access.

**Permissions and errors**

- Apply `ValidUserId`, current identity and active project membership on every route. All active members can view history and failures. Owner, Admin and Developer use the existing `CanManageEvents()` rule for preview, confirmation and destination review. ReadOnly sees no mutation controls. Recheck project and endpoint activity for new work. Actor identity always comes from the server.
- Use existing strict query and validation conventions. Validate page size 1–100, stable sort with ID tie-breaker, GUIDs, status values, time bounds, speed and mutually exclusive modes. Return field-specific 400s. Use 401 for session loss, 403 for insufficient role, 404 for inaccessible project-scoped IDs and 409 with a machine-readable reason for expired previews, competing work, changed criteria or destination, inactive resources and key conflicts. Return a successful zero-match preview with disabled confirmation. Report service unavailability separately from an empty selection.
- Rate-limit expensive previews and confirmations by project and actor. Bound outstanding preview storage. Log only operational IDs, counts, durations and reason codes. Keep response bodies, payloads, raw keys, URL query strings and signing secrets out of logs, job arguments, browser storage and analytics.

## 5. Frontend work in `eventFlow.client`

### Routing and component boundaries

| Browser route below `/projects/:projectId` | Proposed behavior |
| --- | --- |
| `/deliveries?status=DeadLetter` | Preserve sidebar links, bookmarks and incoming event/endpoint filters. Branch the existing loader early into the recovery query and render the specialized Dead letters view. Leave ordinary Deliveries and endpoint history unchanged. |
| `/dead-letters/replays` | Replay history, newest first. Filters and page are URL state. |
| `/dead-letters/replays/:batchId` | Batch details, All selected by default. Use the full ID for navigation and shortened ID for display. |
| `/dead-letters/replays/:batchId?outcome=Failed` | Both View failures links arrive here. Select Failed, reset paging and expand the first failure for review. |
| `/deliveries/:deliveryId` | Reuse single delivery details. Retain the return route, filters, batch tab, expansion and scroll position when navigating back. |

- Register history and batch routes in `App.tsx`. Update `Workspace.tsx` and `DashboardHeader.tsx` to recognize those routes, keep only Dead letters highlighted and build project → Dead letters → Replay history → batch breadcrumbs. The current workspace resolves sections from the first path segment and would otherwise show 404. Keep the existing sidebar destination.
- Add typed API methods under `src/api/`, query parsing and typed React Router loaders/actions for replay views. Reuse `authorized`, `guarded`, abort signals and error handling. Avoid the ordinary Deliveries loader's per-status count requests for this view. Use one scoped count response. Keep server rules out of presentation components.
- Reuse the existing controls, modal, data table, history footer, ID copy, timestamp, feedback, badge styling and read actions. Extract the safe response renderer from `AttemptHistory.tsx` for reuse. Add focused components for recovery filters, replay configuration/review, progress/results, history rows and expandable batch items. No new global state library or UI dependency is needed.

### Screen behavior

1. **Dead letters.** Match the recovery tabs, filters and table in the concepts. Show event and ID, endpoint, last error, attempts, dead-letter time, recovery and Inspect. Preserve Mark all as read, Replay history and Refresh. Reset page on filter changes. Keep a link back to all deliveries. Show an empty-project state separately from no filter matches. Show unavailable counts as a dash. Persist a structured failure kind for new timeouts if the Timeout badge is required. Historical failures with no HTTP code and no reliable kind should read “No response”.
2. **Configure and preview.** Use one modal with editable fields and a review step. Show a provisional cross-page count or “Check matches” until the server responds. Cancel stale previews on edits. The review shows endpoint name and safe URL, type constraint, chosen rate, absolute time and zone, affected count, exclusions and duplicate warning. Back preserves inputs. Block empty, expired or stale confirmation. Only an explicit confirm submits work.
3. **Submitting and progress.** Generate one fresh key per confirmed action. Carry it unchanged through token refresh, double clicks and a retry after an uncertain response. Disable duplicate submission. If the browser loses the key, direct the user to history before starting over. Poll batch metadata while visible, initially every 2–5 seconds with backoff. Pause on hidden tabs and stop at terminal states or loss of access. Refresh on focus. Closing progress leaves a history link. Show waiting, blocked, failed and skipped states without implying success.
4. **Replay history.** Filter by endpoint, status and batch start date, independently of incident dates. Show who started each batch, start time with zone, proportional outcome bar with numeric labels, status and action. Link the batch name to All. Offer View failures when failures exist and View details otherwise. Preserve filters when returning. Include in-progress and blocked batches.
5. **Batch details and failures.** Show endpoint, original selection window, initiator, speed, outcome tabs and counts. Add Remaining and Skipped when relevant. Expand a row on demand to show the latest recorded error and response as escaped text, with copy, no-body, loading, error and retry states. Original ID opens the incident delivery. Inspect and View all attempts target the replay. Keep the batch accessible if an individual attempt request fails.
6. **Replay failures.** Use the same preview flow with the parent batch ID. Show the current eligible count independently of the historical failure count. Resolve stale eligibility at preview and confirm. Show “All failures recovered” when appropriate. Link both batches in history and detail. A blocked destination review names the new destination and remaining count, asks for explicit confirmation and never recreates completed items.

Keep Geist and Geist Mono, Lucide icons, semantic Sapphire Veil tokens and both themes. Use the same error treatment for timeouts in both themes. Provide keyboard-operable filters, accessible disclosure buttons, focus restoration after dialogs, labelled progress and restrained live announcements. On mobile use full-width sheets and labelled rows with event, error, recovery and actions visible. Never render a webhook response as HTML. Review additional blocked, destination-review and mobile mockups before implementing those new flows.

## 6. Delivery sequence and verification

Each milestone should be reviewable independently. Contract review can proceed with the data design. Connect the client only after the relevant API tests are green.

| Milestone | Work and exit condition |
| --- | --- |
| 1. Data and rules | Agree count semantics, limits and alert policy. Add migrations, timestamps, lineage, source eligibility and destination revision. Rehearse backfill and compare historical counts. |
| 2. Recovery queries | Add recovery list, chain drill-down and preview contracts. Verify project isolation, exact time bounds, tab totals, exclusion reasons and frozen selections. |
| 3. Acceptance and execution | Add atomic confirmation, single/bulk coordination, durable jobs, shared pacing, retry routing and reconciliation. Verify crash recovery and duplicate protection with concurrent workers. Keep creation disabled until the controlled rollout. |
| 4. History and remediation | Implement history, detail, items, failure-only preview, blocked destination review and operational metrics. Freeze OpenAPI examples and update the API guide. |
| 5. Dashboard | Build the specialized list, modal steps, progress, history and failure inspection against the tested contracts. Update monitoring documentation, navigation and frontend flow map. Review both themes and all roles. |
| 6. Release | Run the outage exercise and regression suite, measure live traffic impact and enable a small set of projects first. Expand only after reconciliation and operational checks. |

### Required test matrix

| Area | Scenarios and expected evidence |
| --- | --- |
| Domain and time | New and legacy timestamps, missing attempts, start included/end excluded, offset changes, created before outage but exhausted during it, repeated and branching manual replay chains, no double counting. |
| API and access | All four roles, revoked membership, inactive resources, mixed-project IDs, invalid and conflicting filters, excessive selection, zero matches, expired preview, changed URL and tampered parent IDs. No unauthorized metadata or sends. |
| Idempotency and races | Same key across lost responses, new key for consumed preview, conflicting key reuse, simultaneous overlapping previews, manual replay during reservation, two hosts claiming one item. Assert one accepted child per selected root. |
| Worker faults | Stop after commit before enqueue, before and after child creation, during a send and before outcome save. Recover leases, reject stale saves, reconcile counts, respect retry delays and keep live deliveries moving. Verify no bypass through ordinary recovery or scheduled retry. |
| Outcome accuracy | Run 100 eligible Analysis deliveries with 97 successful and 3 terminal failures. Add a 101st after preview and an event also targeting another endpoint. Confirm only the original selection is replayed. Fix one failure manually, replay the other two, and verify 100 recovered with the first batch still 97/3. |
| Client regression | Deep links, back navigation, changing project during load, canceled preview, double clicks, uncertain confirmation, hidden-tab polling, inaccessible attempts, escaped HTML, missing response, unread count and mark-all behavior. Check original single replay, Deliveries, endpoint history and event fan-out. |
| Visual and accessibility | Compare to the four mockup sets in both themes at 1440, 1024, 768 and 360 px and 200% zoom. Exercise keyboard-only operation, screen reader labels, contrast, long endpoint names and IDs, empty states and error recovery. |

**Commands for the implementation phase.** Run `dotnet test EventFlow.slnx` from the repository root. Extend `EventFlow.Tests` and `EventFlow.IntegrationTests` with the existing fake clock, recorded webhook handler and job client. Run the PostgreSQL paths using the existing isolated test database settings `EVENTFLOW_DELIVERY_TEST_POSTGRES` and `EVENTFLOW_DASHBOARD_TEST_POSTGRES`. Verify migration and concurrency on PostgreSQL in addition to SQLite. Exercise real Hangfire scheduling and worker restarts against a controlled test receiver.

From `eventFlow.client` run `node --test tests/*.test.mjs` with a Node version supporting the project's TypeScript imports, `npm.cmd run lint`, `npx.cmd tsc -b` and `npm.cmd run build`. The package currently has no npm test script. Record executed checks and any omissions at implementation time.

### Operations and rollback

- Record batch acceptance, first dispatch, last outcome, duplicate suppression, skips, blocked work, preview expiry, worker lag and reconciliation mismatches. Compare live delivery latency and queue depth against a baseline at 100 and 1,000 items across multiple projects and workers. Check query counts and confirm list and history do not load payloads.
- Roll out additive schema, compatible workers, API reads, then creation and UI flags. Upgrade all old workers before accepting bulk work so no host can bypass the new claim rules. Confirm disabled-worker environments surface a clear operational state.
- To roll back, disable new previews and confirmation first. Keep history readable and compatible workers running to drain accepted work, or hold dispatch if sending is unsafe. Do not downgrade to a worker that can claim outstanding bulk children through the ordinary queue. Retain schema, receipts and history until reconciliation is complete.

## 7. Decisions to validate before release

| Decision | Recommended starting point | How to validate |
| --- | --- | --- |
| Recovery count and date | One row per root, dated to first dead letter. Preserve raw delivery and unread counts. | Walk through one failed follow-up and one successful retry with a developer. |
| Throughput and selection cap | 1,000 eligible roots, 10-minute previews, maximum 1/5/20 starts per second. | Load-test with slow receivers, rate limits, overlapping jobs and live traffic. Adjust configuration before launch. |
| Destination and access changes | Block changed URLs until reviewed. Continue accepted work if the initiating browser closes or membership changes, subject to project and endpoint controls. | Review with project administrators and test deactivation, reactivation and revocation. |
| Notifications | Prefer one actionable failure summary per bulk batch. Preserve existing alerts until a change is approved. | Confirm recipient and escalation expectations and check for duplicate mail. |
