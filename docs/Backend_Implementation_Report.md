# EventFlow backend implementation report

23 December 2026 · Backend release candidate

The [generated OpenAPI document](EventFlow_Backend_API.openapi.json) describes the running API. The [migration guide](Frontend_API_Migration_Guide.md) maps the current React loaders to it. The [changes proposal](EventFlow_Backend_Changes.openapi.json) remains a design input. No React files changed, and this work did not deploy the service or touch an application database.

## Delivered scope

The initial workspace contained uncommitted changes covering parts of profile editing, scoping, directories, overview, history, errors and tests. This implementation extends that work. The older flow map predates several mounted screens. The current client still loads full collections and issues separate count requests. Existing event, delivery and attempt paging, JWT and rotating refresh sessions, Identity, Hangfire, SMTP and the notification outbox remain in use.

### New HTTP operations

All eight use the existing user JWT. Project roles require active membership. Projects remain visible to active members while paused.

| Operation | Authorization and result |
|---|---|
| `PATCH /api/auth/me` | Signed-in user, including one without a project. Partial first and last names only. Validates both before mutation, trims ends, preserves accents and internal spaces, reloads the tracked profile and returns names and account roles without tokens. |
| `GET /api/v2/projects` | Caller’s active memberships. Search project name or ID, filter role and project status. |
| `POST /api/v2/projects/{projectId}/endpoints/search` | Any active member. Search URL, description or ID in JSON. Status counts ignore only status. |
| `POST /api/v2/projects/{projectId}/apikeys/search` | Owner/Admin. Public prefix or ID only. Status, type, type counts and earliest future revocation. |
| `GET /api/v2/projects/{projectId}/members` | Any active member. Full name or user ID, role and membership status. Includes unfiltered roster total. |
| `GET /api/v2/projects/{projectId}/invitations` | Owner/Admin. Pending only, by invitee or invitation ID and role. Includes unfiltered pending total and earliest expiry. |
| `GET /api/v2/projects/{projectId}/endpoints/{endpointId}/subscriptions` | Owner/Admin. Validates parent chain, searches event type or subscription ID. |
| `GET /api/projects/{projectId}/overview` | Any active member. Totals, six zero-filled delivery statuses, up to five recent events, five recent deliveries and five newest Failed/DeadLetter deliveries combined. Only managers receive setup and trigger its existence checks. |

V2 reads return `items`, `page`, `pageSize`, `totalCount` and UTC `asOf`. Defaults are 1 and 25. Maximums are 1,000,000 and 100. Out-of-range pages retain the requested page and true filtered count. Queries use literal substring matching, allowlisted filters, date order and ascending unique IDs. Managers see usable live keys including grace and subscriptions only on active endpoints. Expiry comparisons exclude invitations and revoke keys at equality. Count groups cover off-page rows.

### Enhanced operations and compatibility

- `GET /api/projects/{projectId}?includeDeadLetterCount=true` returns the sidebar count. A direct link needs no project list. Legacy collection GETs retain complete arrays or the original roster envelope.
- Events and deliveries keep the existing page contract and add exact IDs, exact stored event type, ascending/descending order, inclusive `createdFrom` and exclusive `createdBefore`. RFC 3339 instants require an offset. Attempts retain chronological paging. Delivery summaries include a current endpoint label and active flag. Fallback uses host or eight ID characters. Payloads and endpoint URLs stay in detail responses where appropriate.
- Delivery `includeSummary=true` returns project total, project dead letters, scoped total and scoped status counts. Only the page and its total apply the selected status. Without the flag, no grouping is performed. Detail uses a persisted attempt aggregate. Attempts check existence without loading the payload or destination secret.
- Nested subscription reads, creates, updates and deletes validate the project and endpoint. The existing unique endpoint/type index decides concurrent claims. Duplicate writes return 409 `subscription_exists` with an `eventType` error. Detail exposes `hasDeliveryHistory`. Endpoint deletion rechecks history and maps a racing delivery FK failure to 409 `endpoint_has_deliveries`. Deactivation preserves history.
- Key metadata has server-computed Active, GracePeriod or Revoked state. Rotation uses the existing transaction and project lock. `previousKey` carries the old ID and committed revocation time one hour ahead. Immediate revoke during grace remains available. Repeat rotation returns conflict. Keys and signing secrets appear only in one-time issuance responses.
- Live-key event publication returns 202, Location, event ID, creation time and original delivery count excluding replays. The existing unique project/idempotency key and atomic fan-out settle concurrent retries. The server compares normalized type and structural JSON, so property ordering and formatting may differ. Conflicting reuse returns 409 `idempotency_conflict`. Existing historical types remain unchanged. New types use trim and invariant lowercase for matching and storage. Publishers and receivers should verify casing before release.
- Replay accepts an optional 1–200 character `Idempotency-Key`. A digest scopes it to authenticated caller, project and source. A single transaction stores the new delivery and queued response for 24 hours. Duplicate requests return that receipt, even if processing has advanced. Current permission is required each time. New work requires an active project and endpoint and a Delivered, Failed or DeadLetter source. A new key or omitted key allows an intentional new replay. Recovery purges at most 1,000 expired receipts per sweep. Expiry is enforced on reads and reuse even when workers are disabled. Delivery history remains intact.
- Pausing a project continues to block new keys, endpoint registration, new replays and worker claims. Pausing an endpoint prevents new subscriptions and sends. The audit requested publisher confirmation before changing inactive ingestion. `Ingestion__RejectInactiveProjects` defaults to false for compatibility. Enable it across hosts to return 409 `project_inactive` on new publications while allowing authenticated retries of accepted requests. Match subscriptions only on active endpoints.

### Security and validation

The application derives identity from the existing authenticated principal. Account roles grant no project access. Existing invitation, ownership transfer, signing, destination checks, lease fencing, retry schedules and dead-letter notifications remain in effect. The API uses no-store responses, path-only request logging and non-echoing invalid-model errors. Endpoint and key searches use POST. Configure proxies and tracing to redact query strings, headers and bodies as well. Profile edits reject protected or unknown fields, null and empty input. Names are nonblank and at most 50 before trim. Project names, URLs, descriptions and event types are capped at 200, 2048, 1024 and 100 respectively. Identity supplies the registration password policy and actionable validation messages.

Application failures and model binding use `application/problem+json` with status, title, detail, stable code, trace ID, optional field errors and legacy `error`. Authentication challenges may be empty. Existing legacy nonmember mutations retain their established 403/404 behavior. New protected reads hide unavailable parents with 404. The Release build initially reported NuGet security advisories. Microsoft framework package references were updated to 10.0.16, Microsoft.OpenApi to 2.13.0 and transitive Microsoft.Bcl.Cryptography pinned to 10.0.16. The final build emitted no warnings.

## Database and performance

`20261223080746_DashboardQueriesAndReplayReceipts` adds `ReplayReceipts` with a unique digest primary key, expiry and serialized summary. It creates five indexes. The forward script contains only additive schema changes and the migration history insert. Existing endpoint/type uniqueness, project/idempotency uniqueness, delivery restriction, membership uniqueness, attempt ordering and worker indexes remain. No production migration was applied.

| Index key | Intended use and trade-off |
|---|---|
| Events (ProjectId, CreatedAt DESC, EventId) | Recent project history and overview. Adds one index write per event. |
| Deliveries (EndpointId, CreatedAt DESC, DeliveryId) | Destination history. Keeps the existing narrow FK index. Adds one entry per fan-out or replay. |
| EventSubscriptions (EndpointId, CreatedAt DESC, EventSubscriptionId) | Bounded previews and pages without a type sort. |
| EventSubscriptions (ProjectId, EventType) | Selective publication fan-out. Both subscription indexes increase configuration write cost. |
| ReplayReceipts (ExpiresAt) | Bounded cleanup ordered by deadline. Applies only to keyed replays. |

PostgreSQL uses repeatable-read transactions for multi-query snapshots. SQLite uses serializable transactions in tests. EF applies scoped predicates, grouping, ordering, offset and limit before materializing DTOs. Only bounded status groups are combined to calculate totals. Event/attempt counts are correlated SQL aggregates. The manager overview uses seven reader commands including authorization with either zero or 100 active endpoints. Nonmanagers skip the setup command. Directories select public fields. Publication reads only matching destination IDs.

### Measurements

The PostgreSQL 18.6 test used ASP.NET TestServer, a warm local connection pool, one warm-up and 30 measured requests or request groups per variant. Both used the same backend and synthetic project with 1,250 deliveries, 18 dead letters, 42 deliveries on the selected endpoint and three matching dead letters. The legacy pattern issued its probes concurrently. Results exclude the two shared account/context requests, browser rendering and network transit. Bytes are summed uncompressed response bodies. Both variants returned the same three matching rows.

| Filtered delivery load | Data requests | SQL reader commands | Bytes | p50 | p95 |
|---|---:|---:|---:|---:|---:|
| Legacy request pattern | 10 | 29 | 4,750 | 23.08 ms | 50.11 ms |
| Summary request | 1 | 4 | 1,305 | 15.43 ms | 30.38 ms |

These timings are local samples and vary with machine load. The request and SQL counts were repeatable. `DashboardReadTests` captures parameterized SQL and verifies grouping, ordering, LIMIT, attempt counts and absence of payload, signing secret and response-body columns in the summary query.

A separate `EXPLAIN (ANALYZE, BUFFERS)` experiment used a temporary 100,000-row table with ten equal scopes. With a scope-only index the 25-row newest page sorted 10,000 candidates and took 2.571 ms. A matching mixed-order composite index read 25 rows in 0.066 ms. An exact scope/type query changed from 1.916 to 0.086 ms. A broad literal substring count still scanned 10,000 scoped candidates in 3.184 ms. This isolates index behavior on representative columns. It does not model every production join. No speculative trigram or additional role indexes were added.

## Verification

| Final check | Result |
|---|---|
| `dotnet build EventFlow.slnx -c Release --no-restore -m:1` after restore | Passed, zero errors and zero warnings |
| `dotnet test EventFlow.slnx -c Release --no-build -m:1` | 228 unit and 184 integration tests passed, zero failures or skips |
| PostgreSQL dashboard and worker subset | 19 passed, zero failures or skips. These repeat tests from the default suite against PostgreSQL. |
| EF Core model and SQL | No pending model changes. Inspected forward script and migrated isolated databases from scratch. The installed CLI 10.0.12 reports a version warning against runtime 10.0.16. |
| OpenAPI | Generated from the development HTTP endpoint. Checked proposal routes, parameters, response statuses and auth schemes. All local schema references resolve. |

The first baseline run failed two endpoint assertions that predated the detail history flag. Added explicit false and true cases. Intermediate tests exposed PostgreSQL timestamp precision and missing-body handling. The final runs include those fixes.

- **Q1–Q3** cover six 61-row directories, unrelated data, tied date ordering, page boundaries, late ID matches, literal search, invalid fields and enums, combined filters and status totals.
- **Q4–Q6** cover context and role switches, skipped setup queries, frozen expiry, manager restrictions, wrong parents, inactive members, duplicate edits and concurrent PostgreSQL writes.
- **Q7–Q10** cover history appearing before delete, preserved attempts, profile changes through re-login and roster reads, empty and large setup cases, inactive resources, authorization changes, publication, replay and existing worker and invitation rules.
- **Q11–Q12** cover SQL inspection, cancellation, timing, legacy shapes, proposal comparison and sensitive diagnostics. The browser-specific navigation, cancellation races and request budgets require migrated React loaders. No browser results are claimed.

To repeat, restore and build, then run the default command above. For PostgreSQL set `EVENTFLOW_DASHBOARD_TEST_POSTGRES` and `EVENTFLOW_DELIVERY_TEST_POSTGRES` to an isolated local admin connection permitted to create databases. Run `dotnet test test/EventFlow.IntegrationTests -c Release --no-build --filter "FullyQualifiedName~DashboardApiTests|FullyQualifiedName~DeliveryProcessingTests" --logger "console;verbosity=detailed"`. Fixtures generate and remove their own databases. To regenerate the contract set `EVENTFLOW_EXPORT_OPENAPI=1` for `dotnet test test/EventFlow.IntegrationTests -c Release --no-build --filter FullyQualifiedName~OpenApiContractTests`. The test-only key probe is excluded.

## Release limits and follow-up

- Apply the migration before enabling updated workers or keyed replay. Standard index builds can block writes on busy tables. Review table sizes and schedule deployment or a DBA-managed concurrent index rollout in staging. Retain the additive schema for an application rollback.
- Current clients continue to request unbounded legacy collections. Verify the [request budgets](Frontend_API_Migration_Guide.md) after migration. Deep offsets, full scoped counts and case folding depend on data distribution and database collation. Evaluate cursor paging, search indexes and rollups with production-like cardinalities before adopting them.
- No production rows or external publishers were inspected. Check historical type casing and upstream receiver expectations. Keep the inactive ingestion switch consistent across instances. The worker still provides at-least-once delivery. Keep receiver-side deduplication.
- Windows DPAPI and shared key material remain deployment constraints. Existing JWT name claims change on next issuance. Verified email changes need their own flow.

### Separate P2 phase

| Capability | Recommended implementation and decision needed |
|---|---|
| Change password | Use Identity with current-password confirmation and recent authentication. Decide which refresh sessions to revoke and whether to require re-login. |
| Forgot/reset password | Uniform acknowledgement, rate limits, expiring single-use Identity tokens, verified mail transport, session invalidation and notification. Agree token lifetime and abuse controls. |
| Verified email changes | Confirm the new address, alert the old one and recheck uniqueness. Commit Identity username, normalized lookups and domain email together. Define recovery and invitation behavior. |
| Historical analytics | Persist timestamped transitions or durable aggregates. Define bucket size, time zone, retention and separate ingestion, attempt and outcome series. |
| Test endpoint and dashboard test events | Decide whether real receivers are reachable. Reuse HTTPS and DNS policy, worker controls, role checks, limits and audit records. Keep live ingestion separate. |
| Signing-secret rotation | Specify signature versioning, overlap and rollback. Protect both key versions, reveal new material once and retire the prior signer predictably. |
| Invitation resend and decline | Preserve recipient binding and manager authorization. Invalidate superseded invitations, rate-limit the outbox and decide whether masked identity is visible. |
| Key names and last use | Validate display names and define successful use. Coalesce timestamp writes and document precision, nullability and retention. |
| Bulk replay | Authorize each ID, use bounded jobs and per-item idempotency, report skipped outcomes and agree selection limits and confirmation policy. |
| Audit logs | Append actor, scope, action, outcome and trace ID with redaction. Decide access, tamper controls, retention and export policy. |
| Notification preferences | Extend the outbox subscriber with per-user/project channel settings, mandatory notices, defaults and quiet hours. Define precedence before rollout. |

## File inventory

This lists the resulting working tree relative to HEAD, including the related edits already present at the start. It excludes generated build caches. The React tree is unchanged.

- **Repository root** ? `README.md`
- **docs** ? `Backend_Implementation_Report.md`, `EventFlow_Backend_API.openapi.json`, `Frontend_API_Migration_Guide.md`
- **src/EventFlow.Application** ? `DependencyInjection.cs`, `EventFlow.Application.csproj`
- **src/EventFlow.Application/DTOs** ? `ApiDto.cs`, `AuthInput.cs`, `DashboardDtos.cs`, `DashboardQueries.cs`, `DeliveryDtos.cs`, `EndpointDtos.cs`, `EventDto.cs`, `ProjectDto.cs`
- **src/EventFlow.Application/Interfaces** ? `IAuthService.cs`, `IDashboardRepository.cs`, `IDeliveryInspectionRepository.cs`, `IEndpointRepository.cs`, `IEndpointService.cs`, `IEventRepository.cs`, `IEventService.cs`, `IProjectRepository.cs`
- **src/EventFlow.Application/Services** ? `AuthService.cs`, `DashboardService.cs`, `DeliveryInspectionService.cs`, `EndpointService.cs`, `EventService.cs`, `ProjectService.cs`
- **src/EventFlow.Domain/Entities** ? `ApiKey.cs`, `DomainUser.cs`, `Event.cs`, `EventSubscription.cs`, `Project.cs`, `ProjectInvitation.cs`, `ProjectMembership.cs`, `WebhookEndpoint.cs`
- **src/EventFlow.Domain/Exceptions** ? `AppException.cs`, `ConflictException.cs`
- **src/EventFlow.Domain/Interfaces** ? `IUserRepository.cs`
- **src/EventFlow.Infrastructure** ? `DependencyInjection.cs`, `EventFlow.Infrastructure.csproj`
- **src/EventFlow.Infrastructure/Authentication** ? `ApiKeyAuthenticationHandler.cs`
- **src/EventFlow.Infrastructure/Persistence/Configurations** ? `DeliveryConfiguration.cs`, `EventConfiguration.cs`, `EventSubscriptionConfiguration.cs`, `ReplayReceiptConfiguration.cs`
- **src/EventFlow.Infrastructure/Persistence/Migrations** ? `20261223080746_DashboardQueriesAndReplayReceipts.Designer.cs`, `20261223080746_DashboardQueriesAndReplayReceipts.cs`, `EventFlowDbContextModelSnapshot.cs`
- **src/EventFlow.Infrastructure/Repositories** ? `DashboardRepository.cs`, `DatabaseConflicts.cs`, `DeliveryInspectionRepository.cs`, `DeliveryRepository.cs`, `EnpointRepository.cs`, `EventRepository.cs`, `IdentityRepository.cs`, `ProjectRepository.cs`, `ReadQueries.cs`, `UserRepository.cs`
- **src/EventFlow.Infrastructure/Services/DeliveryProcessing** ? `DeliveryJobs.cs`
- **src/EventFlow.Presentation.Api** ? `ApiDocumentation.cs`, `EventFlow.Presentation.Api.csproj`, `Program.cs`
- **src/EventFlow.Presentation.Api/Controllers** ? `ApiKeysController.cs`, `AuthController.cs`, `DeliveriesController.cs`, `DirectoriesController.cs`, `EndpointsController.cs`, `EventsController.cs`, `IdempotencyHeader.cs`, `ProjectInvitationsController.cs`, `ProjectMembersController.cs`, `ProjectsController.cs`, `StrictQueryAttribute.cs`
- **src/EventFlow.Presentation.Api/Middlewares** ? `GlobalErrorHandler.cs`
- **test/EventFlow.IntegrationTests** ? `ApiKeyProbeController.cs`, `DashboardApiTests.cs`, `DashboardReadTests.cs`, `DashboardWriteTests.cs`, `DeliveryProcessingTests.cs`, `EndpointApiTests.cs`, `EventFlow.IntegrationTests.csproj`, `OpenApiContractTests.cs`, `ProfileApiTests.cs`
- **test/EventFlow.Tests** ? `DeliveryProcessorTests.cs`, `EndpointServiceTests.cs`, `ProfileTests.cs`, `ProjectServiceTests.cs`
