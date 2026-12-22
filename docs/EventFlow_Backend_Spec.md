# EventFlow backend requirements for the dashboard

**Proposed contract · 22 December 2026 · For backend and frontend review**

[OpenAPI 3.0.3 proposal](EventFlow_Backend_Changes.openapi.json) · [Read contract](#3-read-contract) · [Profile editing](#4-edit-profile) · [Dashboard queries](#5-dashboard-queries) · [Release tests](#9-release-tests)

## 1. Decisions to make first

Two avoidable costs stand out. The dashboard fetches whole collections and repeats list requests to get counts. The clearest missing write is editing the signed-in user's profile. Keep the server paging already used by Events, Deliveries and Attempts. Extend that pattern to the six remaining collections.

| Order | Work item | User-visible outcome | Completion condition |
|---|---|---|---|
| P0 · correctness | Enforce nested resource scope, endpoint deletion rules and subscription uniqueness in the backend | Accurate error messages and consistent outcomes across clients | Parent and conflict tests in §9 pass |
| P0 · profile | Add `PATCH /api/auth/me` for names | Edit profile works after reload, including on the member roster | Identity, validation and authorization tests pass |
| P0 · lists | Add six paged reads and migrate their consumers | Search covers every accessible record, even when the result is on another page | No screen downloads every page or computes global counts from a page |
| P0 · monitoring | Add overview, status totals, destination metadata and the sidebar count | One consistent status breakdown and bounded requests per view | Request budgets in §2 pass |
| P1 · workflow | Add history filters, improve rotation receipts, publishing and replay | Find records by time or ID and identify the result of an action | §5 and §6 workflow tests pass |
| P2 · product choices | Verified email changes, password recovery, test tools and analytics | New capabilities beyond the current dashboard | Agree on the product behavior before adding UI |

The OpenAPI file describes **target** operations only. It includes both new routes and revised versions of selected existing operations. It does not replace the API's full generated description. The later opportunities in §7 are outside this contract. No API or UI implementation is included in this handoff. The reviewed API has 47 HTTP actions across eight controllers, including the authentication probe.

### What the code does today

Reviewed the mounted [React routes](../eventFlow.client/src/App.tsx), loaders, client API modules, components, ASP.NET [controllers](../src/EventFlow.Presentation.Api/Controllers), [DTOs](../src/EventFlow.Application/DTOs), services, domain rules, EF Core queries, database configuration and existing [integration tests](../test/EventFlow.IntegrationTests). The review includes the current workspace changes for Members and Project settings. Profile is still the existing drawer plus the [revised edit mockup](../mockup/profile/EventFlow-profile-desktop-v2.png). The separate marketing site and unmounted landing component are outside scope.

| Area | Current behavior and evidence | Required change |
|---|---|---|
| Sign-in, registration, logout and Profile | [AuthController](../src/EventFlow.Presentation.Api/Controllers/AuthController.cs) exposes register, login, refresh, logout, me and a secure probe. [AccountControls](../eventFlow.client/src/components/DashboardHeader.tsx) displays identity and roles. No profile write exists. | Add the self-service name update. Retain session handling. Project roles come from projects, independently of account roles. |
| Projects and project switcher | [workspaceLoader](../eventFlow.client/src/routes.ts) requests the entire project array to find one project. [project-directory.ts](../eventFlow.client/src/project-directory.ts) searches, sorts and counts locally. | Use the existing single-project read for deep links. Page the directory and switcher independently. |
| Overview and setup | [ProjectOverview](../eventFlow.client/src/pages/ProjectOverview.tsx) combines counts and merges Failed and DeadLetter rows. [FirstDelivery](../eventFlow.client/src/components/FirstDelivery.tsx) loads keys and [checks subscriptions](../eventFlow.client/src/api/overview.ts) one active endpoint at a time. | One bounded overview response, including manager-only setup checks. |
| Events and event details | [EventRepository](../src/EventFlow.Infrastructure/Repositories/EventRepository.cs) already filters exact event type, counts, orders and pages in SQL. Expanded destinations and details request paged deliveries by event ID. Client also loads all endpoints for labels. | Keep pagination. Return destination metadata with each delivery. Add optional ID and time filters. |
| Deliveries, dead letters and endpoint delivery history | [DeliveryInspectionRepository](../src/EventFlow.Infrastructure/Repositories/DeliveryInspectionRepository.cs) already filters status, event ID and endpoint ID and pages in SQL. [deliveriesLoader](../eventFlow.client/src/overview-loaders.ts) repeatedly requests one row for counts. | Add one optional summary and use paged endpoint lookup for filters. Dead letters remains a filtered delivery list. |
| Delivery details and attempts | Attempts already page chronologically by attempt number and ID. [DeliveryInspectionService](../src/EventFlow.Application/Services/DeliveryInspectionService.cs) fetches a page of one to obtain an attempt count. The client requests an endpoint separately for its name and active state. | Project the count directly, include current destination metadata and retain replay history. |
| Endpoints | [endpoint-directory.ts](../eventFlow.client/src/endpoint-directory.ts) filters a full array. [EndpointActions](../eventFlow.client/src/components/EndpointActions.tsx) uses a delivery count to predict whether deletion will work. | Page matching endpoints. Supply a history flag and enforce the actual rule during deletion. |
| Subscriptions | [EndpointSubscriptions](../eventFlow.client/src/components/EndpointSubscriptions.tsx) receives the whole list, slices four for preview and checks duplicates against local data. | Page the expanded row, preview, management dialog and tab. Check duplicates against all subscriptions in the database. |
| API keys | [key-directory.ts](../eventFlow.client/src/key-directory.ts) calculates state, type counts, filtering and ordering over every key. [ApiKeyDialog](../eventFlow.client/src/components/ApiKeyDialog.tsx) separately fetches the old key after rotation. | Page metadata, use a server clock for status, return the rotation deadline directly. |
| Members, pending invitations and acceptance | [Members](../eventFlow.client/src/pages/Members.tsx) loads the roster and for managers all pending invitations. [member-directory.ts](../eventFlow.client/src/member-directory.ts) filters and sorts locally. Acceptance and revocation already exist. | Two independent pages with unfiltered tab totals, exact expiry and unchanged permission boundaries. |
| Project settings | [ProjectSettings](../eventFlow.client/src/pages/ProjectSettings.tsx) already supports renaming, activation, deactivation and navigation to member management. | Reuse project detail and current writes. No additional settings operations or project deletion is required. |

Those six unbounded collections **lack server paging**. Their local filters and sorts work today because the API sends every record. Adding a page size alone would silently make search, counts, role lookup and setup checks incorrect. A pager rendering page numbers, a countdown or a locally formatted date is appropriate client behavior.

## 2. Request baseline and target

I opened the production frontend build in headless Chrome with intercepted local API fixtures. Counts below are HTTP GETs on a fresh route load, including `/auth/me` and `/projects`, excluding assets and the token refresh POST. The owner fixture had one endpoint and one recent event unless otherwise noted. The empty overview used five active endpoints with no subscriptions. These observations measure the client request pattern. They provide no live database latency measurements.

| View | GETs observed | Target data requests including account and project context |
|---|---:|---:|
| Projects | 2 | 2, with bounded project rows |
| Overview with first event expanded | 12 | 4 |
| Empty overview with five unsubscribed endpoints | 17 | 3, independent of endpoint count |
| Events with one expansion / Event details | 6 each | 4 each |
| Deliveries, with or without a status | 10 | 3 |
| Deliveries filtered by endpoint | 12 | 3, or 4 if resolving a selected endpoint label |
| Deliveries filtered by endpoint and status | 11 | 3–4 |
| Delivery details | 6 | 4 |
| Endpoints with initial manager expansion | 5 | 4 |
| Endpoint overview / subscriptions tab | 6 / 5 | 5 / 4 |
| API keys / Members / Settings | 4 / 5 / 3 | 3 / 4 / 2 |

Targets count read-only POST searches too. They assume the endpoint picker loads options when opened and the switcher stays closed. The two context calls inside a project become `GET /api/auth/me` and `GET /api/projects/{projectId}?includeDeadLetterCount=true`. Each additional user-expanded event may request its own page. A filter or page change should cause one data request for the affected list.

**Why 12 requests on filtered Deliveries?** In the endpoint-only case there are two context reads, one full endpoint list, one delivery page, six status queries, one project total query and one project-wide dead-letter query. Seven of the ten GETs on the unfiltered screen hit the deliveries collection. Reducing response sizes alone leaves those repeated counts in place.

## 3. Read contract

### Compatibility and paging

Use `/api/v2` for the six new collection reads because the current wire shapes are incompatible with pagination. Five return arrays and the roster returns `{ projectId, members }`. Keep existing `/api` endpoints active during migration, including creates, writes and individual resource reads. Add optional parameters and additive fields to the existing paged history routes. Never silently truncate a legacy response. Versioning here is a proposed rollout decision.

- Authenticate dashboard operations with the current user JWT. Scope to the caller and requested project **before** filtering, counting or selecting rows. Project membership must be active. An inactive project remains visible to active members.
- Use one-based `page` from 1 through 1,000,000 and `pageSize` from 1 through 100. Defaults are 1 and 25, matching [EventHistoryQuery](../src/EventFlow.Application/DTOs/EventDto.cs) and [DeliveryQuery](../src/EventFlow.Application/DTOs/DeliveryDtos.cs). The UI offers 5, 10, 25, 50 and 100. Previews may request 3 or 4.
- Every page returns `items`, `page`, `pageSize` and `totalCount`. Count all rows after every filter and before paging. Return HTTP 200 and an empty array for zero matches or a valid page past the end. Preserve the requested page and true count. Never invent a last-page redirect.
- V2 pages also include `asOf`, a UTC timestamp used for that response. Apply one time instant and one consistent database snapshot for rows, totals and grouping. Sort by the documented field and then unique resource ID ascending, even for descending dates. Stable ties are guaranteed for an unchanged dataset. Separate page requests may see intervening writes.
- Combine supplied filters with AND. Within a free-text search, match any listed field. Trim `q`, treat blank as absent, use case-insensitive literal substring matching, and treat wildcard characters as text. Match UUID fragments against canonical hyphenated strings. Exact ID filters in history require a complete UUID. Reject invalid paging, unknown enum values or unsupported sort fields with 400. Omit unused filters instead of sending the UI label “All”.
- `sortBy` and `direction=asc|desc` are allowlisted. Only the date field named per route is in scope initially. Default newest first maps to `createdAt desc`. A changed filter, sort or page size resets the UI to page 1. Reuse the existing [history footer](../eventFlow.client/src/components/HistoryFooter.tsx). Keep URL state for safe navigation, cancel obsolete requests and avoid committing stale results.
- Use a JSON request body for endpoint and key searches. The client currently deliberately keeps pasted webhook URLs and API-key input out of navigation history. These two reads are side-effect-free, require a body (`{}` for defaults), and must not log search content. Suppress sensitive search text in analytics and request logging. Keep identity search text out of persistent browser state.

### Collection contracts

Paths below include the prefix. GET fields are query parameters. POST search fields are JSON properties. Each accepts the common paging and sort fields. `role` uses `Owner | Admin | Developer | ReadOnly`. `status` for projects, endpoints and members uses `Active | Inactive`. Project status refers to the project, member status to the membership.

| Method and path | Additional filters | Default order | Response beyond common fields |
|---|---|---|---|
| `GET /api/v2/projects` | `q` ≤200 on name or project ID, caller's `role`, `status` | createdAt desc | Project rows, `statusCounts` |
| `POST /api/v2/projects/{projectId}/endpoints/search` | `q` ≤2048 on description, URL or endpoint ID, `status` | createdAt desc | Endpoint rows, `statusCounts` |
| `POST /api/v2/projects/{projectId}/apikeys/search` | `q` ≤36 on public prefix or key ID, `type` (Live or Test), `status` (Active, GracePeriod or Revoked) | createdAt desc | Key metadata with `status`, `typeCounts`, `nextChangeAt` |
| `GET /api/v2/projects/{projectId}/members` | `q` ≤200 on joined first and last names or user ID, `role`, `status` | createdAt asc | Member rows, `projectId`, `rosterTotal` |
| `GET /api/v2/projects/{projectId}/invitations` | `q` ≤36 on invitation or invitee user ID, `role` excluding Owner | expiresAt asc | Pending invitations only, `pendingTotal`, `nextChangeAt` |
| `GET /api/v2/projects/{projectId}/endpoints/{endpointId}/subscriptions` | `q` ≤100 on event type or subscription ID | createdAt desc | Subscription rows with `totalCount` for the preview and tab |

**Count definitions**

| Response field | Filters applied before counting |
|---|---|
| `statusCounts.{All,Active,Inactive}` | Search and role where supported. Ignore only the selected status. |
| `typeCounts.{All,Live,Test}` | Search and computed key status. Ignore only selected key type. |
| `rosterTotal` | Entire authorized roster, including inactive memberships, before any user filters. |
| `pendingTotal` | Entire pending set in this project, before role and search. Only a manager can fetch it. |
| `totalCount` | All filters, including the selected tab. This is the sole pager total. |

For example, `GET /api/v2/projects?q=flow&role=Owner&status=Active&page=1&pageSize=1` could return the following. Three projects matched text and role, two were active, and one appears on the requested page.

```json
{
  "items": [{
    "projectId": "afd4f842-83a9-456f-8a9a-07e434d86b32",
    "name": "EventFlow Sandbox",
    "role": "Owner",
    "isActive": true,
    "createdAt": "2026-11-04T10:00:00Z"
  }],
  "page": 1,
  "pageSize": 1,
  "totalCount": 2,
  "statusCounts": { "All": 3, "Active": 2, "Inactive": 1 },
  "asOf": "2026-12-22T11:00:00Z"
}
```

### Requests for the existing UI

These examples use placeholders for the project and endpoint UUIDs. The first four GETs below show how the current directory controls map to the new contracts. The two searches use JSON bodies.

```http
GET /api/v2/projects?role=Developer&status=Active&sortBy=createdAt&direction=asc&page=2&pageSize=25
GET /api/v2/projects/{projectId}/members?q=amara&role=Admin&status=Active&page=1&pageSize=25
GET /api/v2/projects/{projectId}/invitations?role=Developer&sortBy=expiresAt&direction=asc&pageSize=10
GET /api/v2/projects/{projectId}/endpoints/{endpointId}/subscriptions?pageSize=4

POST /api/v2/projects/{projectId}/endpoints/search
Content-Type: application/json

{"q":"inventory","status":"Active","page":1,"pageSize":10}

POST /api/v2/projects/{projectId}/apikeys/search
Content-Type: application/json

{"q":"ef_live_","type":"Live","status":"GracePeriod","page":1,"pageSize":25}
```

### Dependency changes that must ship with paging

1. **Project context.** Replace the array lookup in `workspaceLoader` with the existing project-by-ID read. Request `includeDeadLetterCount=true` for the sidebar. Return a project-wide count regardless of any table filter. Skip the extra count on Overview and summary-enabled Deliveries when those responses provide it. Keep a page of projects in the switcher only while open. Direct links must work for users with more than 100 projects.
2. **Profile.** Show the current project first when available. Fetch at most three accessible projects, remove a duplicate current project locally, then show at most three in total. “View all” opens the paged Projects directory. A user with no projects can still open and edit their profile.
3. **Endpoint selectors.** Use endpoint search on demand, including `status=Active` when adding a subscription. Include inactive destinations in history filters. Resolve a preselected ID via the individual endpoint GET even if it is outside the first page. No full list is necessary to display a delivery.
4. **Keys.** Use server time for `Active` when `revokedAt` is null, `GracePeriod` when it is later than `asOf`, and `Revoked` at or after that deadline. `isRevoked` is true only in the last case. Public prefix formatting is documented in [ApiKeyService](../src/EventFlow.Infrastructure/Services/ApiKeyService.cs). Never submit a pasted secret. Reject secret-shaped input locally and reject invalid public searches on the server without echoing the value.
5. **Time-sensitive lists.** Pending means unaccepted, unrevoked and `expiresAt > asOf`. `nextChangeAt` is the earliest future scheduled revocation or pending expiry across the authorized project collection, including off-page rows, or null. Revalidate at the deadline and on return to a stale tab. The UI can display a countdown using the server clock offset. Actions must recheck the current state.
6. **Members.** Fetch pending count only for managers. For an unopened tab, a request with `pageSize=1` is sufficient when only its count is needed. Revoking the last row on a page should return to the preceding valid page. Refresh both totals and the workspace role after a transfer. Do not use page length as a tab count.

## 4. Edit profile

**New** `PATCH /api/auth/me` uses the same `ValidUserId` policy and identity source as `GET /api/auth/me`. All authenticated users may change their own display names, including users with no project membership.

| Request | Rule |
|---|---|
| `firstName`, `lastName` | At least one field. Each supplied field must be a string of at most 50 characters and nonblank after trimming. Validate the length before trimming and trim before storing. Preserve omitted fields, spelling, accents and internal spaces. |
| All other fields | Reject unknown or immutable fields, including `userId`, `authId`, `email`, `roles` and project membership data. Derive the subject from the authenticated identity. |
| Success | 200 with the full current `AuthUserResponse`, identical to an immediate GET. Repeating the same edit succeeds. Return no tokens. |
| Errors | 400 for a malformed body, wrong field type, null, unknown field or empty object. 422 for blank or overlength names. 401 for an invalid session. Apply both submitted names atomically. |

Example request

```json
{ "firstName": "Ella", "lastName": "Davis" }
```

Example 200 response

```json
{
  "userId": "efa812d0-4fab-4c37-a89b-c4e608fcaac1",
  "email": "ella.davis@example.com",
  "firstName": "Ella",
  "lastName": "Davis",
  "roles": []
}
```

Add a domain operation on [DomainUser](../src/EventFlow.Domain/Entities/DomainUser.cs) and call it from [AuthService](../src/EventFlow.Application/Services/AuthService.cs). The existing [name columns](../src/EventFlow.Infrastructure/Persistence/Configurations/UserConfiguration.cs) already fit this contract. The [user repository](../src/EventFlow.Infrastructure/Repositories/UserRepository.cs) already has an update method. Use tracked field updates to avoid overwriting other columns with stale data. Reload the current identity after saving. An account role in `roles` is independent of the role in an individual project.

[TokenService](../src/EventFlow.Infrastructure/Services/TokenService.cs) embeds names in token claims. The dashboard should refresh account data from the PATCH response and revalidate the workspace, project directory and any visible roster. Subsequent token issuance should use the new names. No forced sign-out is needed for display-name changes. Preserve typed input on failure. Keep email read-only until the verified workflow in §7 exists.

## 5. Dashboard queries

Let `P` mean `/api/projects/{projectId}` in the following sections. All targets in this section are scoped to that project.

### Overview and setup

**New** `GET P/overview` returns a bounded summary of current records. Use a consistent read so the six counts reconcile with the total during active delivery processing. Query for grouped totals, existence and bounded projections directly. Do not call the old controller once per status or load secret-bearing entities to check setup.

| Field | Definition |
|---|---|
| `asOf`, `eventCount`, `deliveryCount`, `activeEndpointCount` | UTC observation time and project counts. Include replays in delivery count, each as its own row. |
| `byStatus` | All six database statuses, including zeros. Sum equals `deliveryCount`. |
| `recentEvents` | Up to five event summaries including delivery counts, without payloads. |
| `recentDeliveries` | Up to five delivery summaries including current destination labels. |
| `needsAttention` | Up to five newest rows across Failed and DeadLetter together, ordered before limiting. |
| `setup` | **Only** Owner and Admin receive `hasUsableLiveKey` and `hasActiveSubscription`. Omit the entire object for others. |

For a usable live key require `isLive` and no effective revocation at `asOf`, including keys in grace. A qualifying subscription belongs to an active endpoint in the project. Project activation is a separate execution gate. Infer the other checklist steps from active endpoint, event and Delivered counts. All three lists sort by creation descending, then ID ascending. Expand a recent event using the existing deliveries query with `eventId` and `pageSize=10`.

Return real zero counts and empty lists for new projects. Preserve the distinction between failure and zero. Keep workspace navigation usable when summary loading fails and allow retry. Do not invent historical trends from current statuses.

### Delivery totals and labels

**Enhance** `GET P/deliveries`. Keep its existing page envelope, exact `status`, `eventId` and `endpointId` filters. Add `includeSummary=true` to request the following extra `summary` object. Omit it by default so expansions and small previews do not pay for grouping.

```json
{
  "asOf": "2026-12-22T11:00:00Z",
  "projectTotal": 1250,
  "projectDeadLetterCount": 18,
  "scopeTotal": 42,
  "byStatus": {
    "Queued": 1,
    "Processing": 1,
    "Delivered": 33,
    "Failed": 2,
    "RetryScheduled": 2,
    "DeadLetter": 3
  }
}
```

For a request with an endpoint filter and `status=DeadLetter`, this example means the heading displays **1,250**, the sidebar **18**, the scoped All tab **42**, and both the Dead letter tab and page `totalCount` **3**.

- `projectTotal` and `projectDeadLetterCount` ignore every UI filter. Keep the project and membership scope.
- `scopeTotal` and `byStatus` include every applied filter except status. Their counts reconcile. The selected status only affects items and page `totalCount`.
- With no status, page `totalCount = scopeTotal`. With no other filters, `scopeTotal = projectTotal`. All six status keys are required.
- Add `endpoint: { label, isActive }` under each delivery summary in list, overview and detail responses. Keep `endpointId`. Use the current nonblank endpoint description, otherwise the host, otherwise the first eight ID characters. Do not put query strings, credentials or payloads in the label fallback. The detail's existing `endpointUrl` is the **current** URL. Historical URL snapshots would be a separate product feature.
- Use the same change for Events expansions, Event details and Delivery details. Remove the full endpoint fetch from those screens. The detail should return the persisted attempt count through an aggregate, without loading a response body to count it.

### History extensions

| Route | Preserve | Add |
|---|---|---|
| `GET P/events` | Exact event type, delivery count, newest-first default and current paging | Exact `eventId`, `createdFrom`, `createdBefore`, `sortBy=createdAt`, `direction` |
| `GET P/deliveries` | Existing filters, attempt count, retry and replay fields | Exact `deliveryId`, exact `eventType` via the event, same date and ordering controls, optional summary |
| `GET P/deliveries/{deliveryId}/attempts` | Existing SQL paging, attempt number ascending then attempt ID ascending | No replacement required. Consider fetching large response bodies on expansion only if measured payload size warrants it. |

For dates require RFC 3339 instants with an offset, convert to UTC, and filter the resource's own creation time using `createdFrom <= createdAt < createdBefore`. Allow either bound alone. Reject invalid or reversed ranges and equal bounds. Keep current exact event-type matching for stored history. Never full-text search arbitrary payloads in these ordinary list endpoints.

## 6. Write behavior and gaps

### Existing operations requiring stronger contracts

| Area | Current evidence | Proposed behavior |
|---|---|---|
| Subscription scope | [EndpointsController](../src/EventFlow.Presentation.Api/Controllers/EndpointsController.cs) receives both parent IDs. Some single-subscription methods pass only project and subscription IDs to [EndpointService](../src/EventFlow.Application/Services/EndpointService.cs). The collection query in [EnpointRepository](../src/EventFlow.Infrastructure/Repositories/EnpointRepository.cs) filters on endpoint ID alone. | Require the full project → endpoint → subscription relationship on every read and write, including the legacy paths. Check active membership and manager role. Fail a mismatched parent with 404 before returning any collection or modifying state. |
| Duplicate subscriptions | The editor checks loaded rows. The database already has a [unique endpoint and event-type index](../src/EventFlow.Infrastructure/Persistence/Configurations/EventSubscriptionConfiguration.cs). | Normalize consistently on create and update. Validate nonblank, maximum 100. Translate a duplicate, including concurrent inserts, to 409 `subscription_exists` with an `eventType` field error. Allow retaining the row's own value. |
| Matching event types | [EventSubscription](../src/EventFlow.Domain/Entities/EventSubscription.cs) lowercases and trims. [EventService](../src/EventFlow.Application/Services/EventService.cs) supplies the published type to an exact comparison. | Agree on one type policy. Recommended for new writes is trim and invariant lowercase before lookup and persistence. Assess current publishers and stored data first. Preserve historical display values and document any change in matching before rollout. |
| Delete endpoint | [DeliveryConfiguration](../src/EventFlow.Infrastructure/Persistence/Configurations/DeliveryConfiguration.cs) restricts deletion with history. An advisory frontend count can become stale. | Add `hasDeliveryHistory` to endpoint detail. Use detail on demand for list deletion. A successful delete returns 204. Map a conflicting delivery, including a concurrent insert, to 409 `endpoint_has_deliveries`. Offer deactivation. Preserve all history. |
| Rotate API key | [ProjectService](../src/EventFlow.Application/Services/ProjectService.cs) schedules the previous key's revocation one hour ahead. The new-key receipt lacks that timestamp. | Extend the existing 200 response with `previousKey: { apiKeyId, revokedAt }` from the committed operation. Keep one-time display, immediate revoke during grace and conflict for repeat rotation. Remove the second read. |
| Publish event | [EventsController](../src/EventFlow.Presentation.Api/Controllers/EventsController.cs) discards the ID returned by the service and answers 202. | Return 202 with `{ eventId, createdAt, deliveryCount }` and a Location header pointing to the event detail. Same project and idempotency key with identical input returns the original receipt. Define 409 `idempotency_conflict` for different input and test concurrent retries. Preserve live-key authorization. |
| Replay delivery | Current POST creates a fresh delivery, links its source and returns 202. A lost response leaves the caller uncertain. | Support an optional `Idempotency-Key` for this POST. Scope to project, source delivery and caller. Persist the result in the same transaction, replay the original receipt on retry, and allow an intentional new replay with a new key. Publish a retention window, proposed 24 hours. |

Publishing receipts, type normalization and replay idempotency are follow-up behavior proposals outside the first OpenAPI changeset. Preserve existing event ingestion clients during rollout. The [event index](../src/EventFlow.Infrastructure/Persistence/Configurations/EventConfiguration.cs) already ensures project-scoped key uniqueness. Constraint failures from simultaneous submissions need a deliberate result.

### State and authorization rules

| Capability | Owner | Admin | Developer | ReadOnly |
|---|:---:|:---:|:---:|:---:|
| Read project, overview, events, deliveries, attempts, endpoints and roster | Yes | Yes | Yes | Yes |
| Rename project and replay eligible deliveries | Yes | Yes | Yes | — |
| Manage endpoints, inspect or manage subscriptions, read key metadata and manage keys | Yes | Yes | — | — |
| Project activation, pending invitations, regular member management | Yes | Yes | — | — |
| Appoint or manage admins, revoke admin invitations, transfer ownership | Yes | — | — | — |

All four columns assume **active membership**. Account roles never substitute for project permissions. Keep existing membership and invitation commands. No self-management or direct change to Owner. An inactive membership must be reactivated before role changes. Transfer only to an active admin and demote the former owner atomically. Invite a registered user by exactly one of email or user ID. Retain seven-day expiry and account-bound acceptance. No list of arbitrary registered accounts is needed.

Keep replay restricted to Delivered, Failed and DeadLetter with active project and endpoint. Project deactivation blocks new keys, endpoint registration and replay. The [delivery worker query](../src/EventFlow.Infrastructure/Repositories/DeliveryRepository.cs) pauses eligible claims until reactivation. **Clarify ingestion separately.** The UI disables publication for inactive projects. The current publication path does not express the same explicit active-project check as replay. Recommended behavior is to reject new publications with 409 `project_inactive` while allowing identical retries of already accepted requests to retrieve their receipt. Confirm this change with publishers before enforcing it.

### Consistent errors and validation

[GlobalErrorHandler](../src/EventFlow.Presentation.Api/Middlewares/GlobalErrorHandler.cs) emits a single `error` string, model binding can emit field errors, and some controller errors are plain text. Standardize new operations on `application/problem+json`. Use a stable code and field names, a safe human message and a trace ID. Keep the legacy `error` alias on changed existing routes until [the client](../eventFlow.client/src/api/client.ts) reads `detail`, `errors` and `code`. Authentication challenges can have an empty body.

```json
{
  "type": "about:blank",
  "title": "Unprocessable Content",
  "status": 422,
  "code": "validation_failed",
  "detail": "Check the highlighted fields.",
  "errors": { "firstName": ["Enter a first name."] },
  "traceId": "example-request-id"
}
```

Use 400 for malformed or out-of-range queries, 401 for missing or expired authentication, 403 for insufficient privileges in a visible project, 404 for an unavailable resource or wrong parent, 409 for conflicts, 422 for domain validation and 500 for unexpected errors. Do not change existing status codes silently. Keep project names within 200 characters, endpoint URLs within 2048, descriptions within 1024 and event types within 100. Align password registration validation and user-facing messages with one server policy. Translate expected identity and uniqueness failures to actionable errors.

Keep secrets, tokens, pasted key values, webhook URL queries, event payloads and response bodies out of diagnostics. Do not return a key hash or encrypted signing secret. Use `Cache-Control: no-store` on identity, key, secret and sensitive search responses. Continue treating payloads and attempt bodies as untrusted text in the UI.

## 7. Further product decisions

These proposals should be planned separately from restoring correctness and server paging. They do not exist in the reviewed controllers. Route names here are candidates.

| Priority | Proposed capability | Contract boundary |
|---|---|---|
| Next account milestone | `POST /api/auth/me/email-change-requests` and `POST /api/auth/me/email-change-confirmations` | Require recent authentication, verify the new address with an expiring single-use confirmation and notify the old address. Check uniqueness again on confirmation. Coordinate Identity email, username, normalized lookup values and domain email atomically. [IdentityRepository](../src/EventFlow.Infrastructure/Repositories/IdentityRepository.cs) uses the email as username, and invitations depend on normalized email. |
| Next account milestone | `POST /api/auth/me/change-password`, `POST /api/auth/forgot-password`, `POST /api/auth/reset-password` | Use existing Identity functionality, a consistent recovery acknowledgement, expiring single-use reset and a documented session revocation policy. Test the selected email delivery configuration before offering recovery. |
| Monitoring | `GET P/analytics` with a bounded time range, bucket and explicit time zone | Define separate series for event ingestion, attempts and final outcomes. Current status grouped by creation time cannot reconstruct historical state changes. Return empty buckets explicitly. |
| Invitation operations | Resend and decline, plus a manager-visible invitee display name | Preserve recipient binding and revoke prior acceptance on replacement. Use existing notification infrastructure. Show a masked address only if approved. Do not expose a directory of user emails. |
| Webhook operations | Test delivery and signing-secret rotation | Define whether a test sends a real request. Reuse destination validation and delivery controls. Decide the signature transition protocol before promising a grace period. Reveal a new signing secret once. |
| Dashboard publication | A separate user-authorized test-event operation | Decide whether it can reach live destinations and which roles may send it. Keep the existing live-key ingestion contract separate and explicit. |
| Recovery and audit | Bulk replay job and paged audit history | Authorize every selected ID, use bounded batches, record actor and outcome and expose per-item success or skip reasons. Do not introduce a one-click replay-all mutation. |
| Key administration | Display name and last-used time | Define successful-use semantics and timestamp precision. Expose metadata only, with a nullable time for keys without observed use. |

Appearance is already a browser preference. No backend route is needed unless cross-device sync becomes a requirement. Project deletion is outside the current settings design. Existing endpoints already support project rename and status, endpoint management, subscriptions, key lifecycle, member actions, invitation acceptance, and individual replay.

## 8. Delivery plan

### Backend implementation notes

- Keep authorization and query validation in the application boundary. Define typed request and response contracts. Reuse an internal page model so [Events](../src/EventFlow.Application/DTOs/EventDto.cs), [Deliveries](../src/EventFlow.Application/DTOs/DeliveryDtos.cs) and directory pages share semantics while retaining their wire shapes.
- In EF Core, scope and filter the query first. Group counts before pagination, project only required columns, apply deterministic ordering and `Skip/Take` in SQL, and materialize only the page. Pass cancellation through controllers, services and repositories. Do not call `ToListAsync` before filtering. Use separate queries sequentially on the same scoped context or one SQL statement for a consistent snapshot.
- Use the configured PostgreSQL provider. Evaluate indexes against realistic data and query plans. Candidates include events by project/time/ID, events by project/type/time/ID, deliveries by event or endpoint plus time/ID, memberships by user/active/project and project/time/ID, and subscriptions by endpoint/time/ID. Existing [configuration](../src/EventFlow.Infrastructure/Persistence/Configurations) already covers several uniqueness and worker patterns. Deliveries derive project scope through the event. Avoid assuming a delivery project column exists.
- Measure search and count plans separately. Literal substring matching and stringified UUIDs may need specialized indexes at scale. Do not promise a particular index will help without measurements. Keep numbered pages for the existing footer. If deep offsets or live writes materially affect monitoring, evaluate a cursor over creation time and ID as a separate compatible option.
- Keep the generated API description accurate with typed action results, success and error response metadata, authentication scheme and examples. Compare it with the proposed contract in CI. Explicitly document operations that remain unchanged.

### Rollout and ownership

| Stage | Backend deliverable | Frontend migration and exit check |
|---|---|---|
| 1 | Parent scoping, known conflict mapping, shared paging validation and profile PATCH | Wire the revised Profile action when approved. Update field error handling. Verify old routes still work. |
| 2 | Individual project badge, projects and endpoint search, destination metadata | Migrate workspace, switcher, project list, filters and selectors before removing any full-list dependency. |
| 3 | Remaining key, roster, invitation and subscription pages | Replace local directory functions with query builders. Keep display formatting, in-page selection, copy controls and timers. Use server totals. |
| 4 | Aggregate overview, delivery summary, history extensions and rotation receipt | Remove count probes, setup scanning and old-key deadline reads. Record request counts again. Deliver alongside stage 2 where practical. |
| 5 | Observe usage and agree on legacy retirement | Verify no earlier client still consumes arrays. Roll back the client independently if needed. Retire legacy list reads only after a communicated migration window. |

The [frontend plan](EventFlow_Frontend_Plan.md) currently describes some local filters. This proposal changes that choice when the corresponding API ships. Merely deploying the backend leaves the existing client behavior unchanged.

## 9. Release tests

These are acceptance criteria for future implementation. The request measurements in §2 are baseline observations only.

| ID | Test and expected result |
|---|---|
| Q1 | For **each** collection, seed 61 authorized rows plus unrelated project data. Request pages 1–3 at size 25. Expect 25, 25 and 11 rows, 61 total, stable ID order on tied dates, no duplicates or omissions. Page 4 returns zero rows and total 61. |
| Q2 | Place the only search match on the last unfiltered page. It must appear on filtered page 1. Check case, whitespace, literal percent and underscore, ID fragments, combined filters, zero matches, both sort directions and invalid enums. Reject page 0, page 1,000,001 and page sizes 0 or 101. |
| Q3 | Assert tab counts with multiple simultaneous filters. Verify roster and pending totals ignore search. Verify the §5 delivery example, zero-filled statuses, rejection of equal time bounds and inclusion or exclusion at exact boundary timestamps. |
| Q4 | Open a project outside page 1 directly, then switch to another project with fewer permissions. Confirm the sidebar, current role, labels and available actions update. A non-manager makes zero privileged directory or setup calls. |
| Q5 | Freeze time around invitation expiry and key revocation. At equality remove the expired invitation and mark the key revoked. Verify counts and deadlines when the changing row is off-page. Verify a rotation exposes the deadline without returning the previous key material. |
| Q6 | Check every nested subscription operation with valid parents, a mismatched project, a mismatched endpoint and an inactive membership. Unavailable resources must not return rows, totals or a successful write. Test duplicate subscriptions across pages and concurrent writes. |
| Q7 | Create delivery history after an empty endpoint precheck. Delete must yield the defined 409 with existing deliveries and attempts preserved. Deactivation remains available. |
| Q8 | PATCH only one name. Confirm the other field is unchanged in the response, a fresh GET, the roster and after another login. Test accents, 50 and 51 characters, blank, null, empty body, attempts to change email or roles, and missing authentication. Invalid requests must persist nothing. |
| Q9 | Verify empty projects, no keys, grace-only keys, subscriptions on inactive endpoints only, and 100 active endpoints with no subscriptions. Counts must reconcile. Query and request counts must not grow linearly with endpoint count. Test the §2 budgets in browser integration tests. |
| Q10 | Test active and inactive projects, a role downgrade during editing, admin invitation restrictions, retries and project-bound replay. Verify all existing authentication, event history, membership, endpoint, key lifecycle and worker tests still pass. |
| Q11 | Capture SQL for a representative large dataset. Verify server-side filtering, grouping, ordering, page limits, minimal selected columns and bounded query counts. Record p50/p95 times, row counts and response sizes before and after under the same conditions. Check request cancellation. |
| Q12 | Verify unchanged legacy response shapes and clients throughout rollout. Validate OpenAPI examples and error codes against real responses. Check that key secrets, signing secrets and authentication tokens never appear in ordinary list responses, search URLs or request diagnostics. |

Extend [BrowserAuthApiTests](../test/EventFlow.IntegrationTests/BrowserAuthApiTests.cs), [ProjectApiTests](../test/EventFlow.IntegrationTests/ProjectApiTests.cs), [EndpointApiTests](../test/EventFlow.IntegrationTests/EndpointApiTests.cs), [ProjectApiKeyTests](../test/EventFlow.IntegrationTests/ProjectApiKeyTests.cs), [ProjectMembershipApiTests](../test/EventFlow.IntegrationTests/ProjectMembershipApiTests.cs), [EventHistoryApiTests](../test/EventFlow.IntegrationTests/EventHistoryApiTests.cs), [DeliveryApiTests](../test/EventFlow.IntegrationTests/DeliveryApiTests.cs) and [DeliveryProcessingTests](../test/EventFlow.IntegrationTests/DeliveryProcessingTests.cs). Run relational paging, aggregate and conflict cases against PostgreSQL. Add browser tests for account refresh, URL state, request counts, race cancellation and navigation after mutations.
