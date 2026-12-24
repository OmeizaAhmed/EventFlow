# EventFlow frontend plan

The dashboard should let a developer trace one event to every subscribed endpoint, inspect a failed attempt and replay a single delivery without resending to successful destinations.

### Repository review

The review found 47 API actions across eight controllers. The React app routes invitation acceptance to a working screen and displays a welcome message elsewhere. The 14 pages below describe the proposed frontend.

| Controller | Actions | Responsibility |
|---|---|---|
| Auth | 6 | Accounts and browser sessions |
| Projects | 6 | Project access, names and status |
| Endpoints | 12 | Webhook destinations and subscriptions |
| Events | 3 | Publication, history and payloads |
| Deliveries | 4 | Monitoring, attempts and replay |
| ApiKeys | 5 | Issuance, retrieval, rotation and revocation |
| ProjectMembers | 7 | Roster, access and ownership |
| ProjectInvitations | 6 | Incoming invitations, review, acceptance, decline and revocation |

### Sitemap

| Area | Primary pages | Supporting views |
|---|---|---|
| Access | 01 Login, 02 Register, 03 Accept invitation | Session recovery, profile drawer |
| Projects | 04 Projects, 05 Project overview | Switcher, creation, onboarding |
| Events | 06 Events, 07 Event details | Publish, payload, destinations |
| Deliveries | 08 Deliveries, 09 Delivery details | Dead letters, attempts, replay |
| Configuration | 10 Endpoints, 11 Endpoint details | Subscriptions, signing secret |
| Administration | 12 API keys, 13 Members, 14 Project settings | Rotation, invitations, ownership |

### Reading the routes

Browser routes use a colon for parameters. API tables use braces. Append relative paths to the base printed above each table. A slash by itself means the base route.

## Authentication and projects

### 01   Login

`/login`

Collect email and password. Offer a password visibility toggle and a registration link. Explain failed authentication inline. After login, restore the intended page or open the project list.

### 02   Registration

`/register`

Collect first name, last name, email, password and confirmation. Validate the password and matching confirmation before submission. Send only the four registration fields. Offer a link back to login.

### Session lifecycle

Use the access token for dashboard requests. Refresh the session in the background using the refresh cookie. If renewal fails, preserve the intended route and ask the user to sign in again.

| Method | API path | Purpose |
|---|---|---|
| POST | /api/auth/login | Sign in |
| POST | /api/auth/register | Create an account |
| POST | /api/auth/refresh | Renew the session |
| GET | /api/auth/me | Read identity and roles |
| POST | /api/auth/logout | End this browser session |
| GET | /api/auth/secure | Authentication check only |

### 03   Accept invitation

`/invitations/accept?id={invitationId}`

Reuse the existing screen. Show the project name, role, status and expiry. Prompt the invited account to sign in and show Accept only when canAccept is true. Open the project after acceptance.

Handle accepted, declined, expired, revoked, invalid and unavailable invitations. Offer account switching for the wrong recipient and suggest requesting a new invitation if the link has expired.

The account notification drawer on Projects and in the workspace lists pending invitations across projects. Show the project, inviter, role and expiry. Count pending decisions on the bell and hide the badge at zero. Confirm decline and open the project on acceptance.

| Method | API path | Purpose |
|---|---|---|
| GET | /api/project-invitations/incoming | List pending invitations for the signed-in account |
| GET | /api/project-invitations/{invitationId} | Review invitation |
| POST | /api/project-invitations/{invitationId}/accept | Join project |
| POST | /api/project-invitations/{invitationId}/decline | Decline invitation |

### 04   Projects

`/projects`

Show cards or a table with project name, copyable ID, role, active state, creation date and Open action. Provide local search, role and status filters, a name-only creation modal and a first-project empty state. Use GET and POST on /api/projects.

## Project overview and settings

### 05   Project overview

`/projects/:projectId`

Show project information, recent events, recent deliveries and a queue of deliveries requiring attention. Link each record to its details. Offer shortcuts to create an endpoint, generate an API key, invite a member and open the integration guide.

| Metric | Data source |
|---|---|
| Total events and deliveries | Read totalCount from each paginated list. |
| Delivered, failed and dead letters | Query deliveries separately for each status. |
| Active endpoints | Count active entries in the endpoint list. |

> These figures describe the available records. Historical trends, date ranges and efficient aggregate metrics need additional API support.

### First-project checklist

Adapt each step to the current role. When a member lacks permission to complete a step, direct them to a project manager.

- [ ] Generate the first project API key.
- [ ] Register a webhook endpoint and save its signing secret.
- [ ] Subscribe the endpoint to an event type.
- [ ] Publish a matching event.
- [ ] Verify the first successful delivery.

### 14   Project settings

`/projects/:projectId/settings`

Show the name, copyable project ID, creation date, current role and active state. Allow authorized users to rename the project. Link ownership changes to Members. Confirm deactivation in a danger zone and offer reactivation for inactive projects. There is no public project deletion route.

### Project API

`/api/projects`

| Method | Relative path | Purpose |
|---|---|---|
| GET | / | List accessible projects |
| POST | / | Create by name |
| GET | /{projectId} | Load project and member role |
| PUT | /{projectId} | Rename project |
| POST | /{projectId}/activate | Activate project |
| POST | /{projectId}/deactivate | Deactivate project |

## Events and publication

### 06   Events

`/projects/:projectId/events`

List newest events first. Display a copyable event ID, event type, delivery count, creation time and a details link. Include refresh, an empty state, exact event type filtering, pagination and a page size selector. The default page size is 25 and the maximum is 100.

### Publish event modal

Open from Events or Overview. Provide an event type field, validated JSON payload editor, generated idempotency key, temporary API key input and response status.

- Send eventType and payload in the request body. Include a unique Idempotency-Key header for each new logical event. Reuse it when retrying the same submission.
- Supply a live project key via X-API-Key or Authorization: Bearer. Keep the key out of persistent browser storage and clear it when the modal closes.
- Show 202 Accepted as confirmation that the API accepted the event. Delivery happens asynchronously. The response contains no event ID, so offer a link to refresh the event history.

> The dashboard JWT supports event inspection. Publishing requires a live API key and may trigger real downstream actions.

### 07   Event details

`/projects/:projectId/events/:eventId`

Show event ID, type, project ID, creation time and delivery count. Parse the stored payload string for a highlighted, collapsible JSON viewer with raw and formatted modes and a copy action. Query deliveries by eventId and link each row to its delivery details.

### Example fan-out

One order.created event can produce four independent delivery results. These destinations and outcomes are illustrative.

| Destination | Status | Next action |
|---|---|---|
| Inventory | Delivered | Inspect receipt |
| Email service | Delivered | Inspect receipt |
| Analytics | RetryScheduled | Check next retry |
| Fulfilment | DeadLetter | Inspect attempts before replay |

### Event API

`/api/projects/{projectId}`

| Method | Relative path | Purpose |
|---|---|---|
| GET | /events | Filter by eventType, page and pageSize |
| GET | /events/{eventId} | Read stored payload and metadata |
| POST | /events | Publish with a live key |
| GET | /deliveries?eventId={eventId} | List related deliveries |

## Delivery monitoring and replay

### 08   Deliveries

`/projects/:projectId/deliveries`

Display copyable delivery ID, event type, endpoint ID or resolved URL, status, attempt count, next retry, creation time and an Inspect action. Support status, endpointId and eventId filters, page and pageSize, manual refresh and optional polling.

| Status | Suggested colour | Meaning for the operator |
|---|---|---|
| Queued | Grey | Awaiting processing |
| Processing | Blue | An attempt is in progress |
| Delivered | Green | Delivery succeeded |
| Failed | Red | Inspect the recorded failure |
| RetryScheduled | Amber | Check the next retry time |
| DeadLetter | Dark red | Review before manual intervention |

Use text labels alongside colour. The Dead letters sidebar item reuses the list with ?status=DeadLetter and highlights inspection and replay.

### 09   Delivery details

`/projects/:projectId/deliveries/:deliveryId`

Show delivery ID, status, event ID and type, endpoint URL, attempt count, next retry and creation time. Link back to the source event and original delivery when replayOfDeliveryId is present.

Provide a raw and formatted payload tab with copy support. In the paginated attempt history, expand each row to show attempt ID, number, timestamp, HTTP status, duration, outcome, error message and response body when available.

| Attempt example | HTTP status | Duration | Outcome |
|---|---|---|---|
| 1 | 500 | 320 ms | Failed |
| 2 | 503 | 540 ms | Failed |
| 3 | 200 | 180 ms | Delivered |

### Replay confirmation

Allow replay only for Delivered, Failed or DeadLetter when both project and endpoint are active and the member has permission. Show the URL and event type, warn about duplicate processing and offer Cancel or Confirm. Link to the new delivery and preserve the original history.

`/api/projects/{projectId}/deliveries`

| Method | Relative path | Purpose |
|---|---|---|
| GET | / | Filter and paginate |
| GET | /{deliveryId} | Read payload and destination |
| GET | /{deliveryId}/attempts | Inspect paginated attempts |
| POST | /{deliveryId}/replay | Create a linked delivery |

## Webhook endpoints

### 10   Endpoints

`/projects/:projectId/endpoints`

Show URL, description, active status, creation date and available actions. Open details from each row. Authorized managers can create, edit, activate, deactivate or delete endpoints. Confirm destructive actions before submission.

### Create endpoint and reveal signing secret

Collect the URL and description. After creation, display the signing secret with a copy action and an acknowledgement that the user has saved it. Continue directly to subscription setup.

> The creation response includes the signing secret. Later endpoint reads omit it. Explain this before closing the reveal modal.

### 11   Endpoint details

`/projects/:projectId/endpoints/:endpointId`

| Tab | Contents and actions |
|---|---|
| Overview | URL, endpoint ID, description, status, creation time and recent deliveries. |
| Subscriptions | List event types and dates. Add, inspect, edit or delete by subscription ID. |
| Deliveries | Reuse the deliveries table with the endpointId filter applied. |
| Settings | Edit URL or description, change status or confirm deletion. |

Example subscriptions include payment.completed, payment.failed and order.created. Only owners and admins can read or manage subscriptions. Hide management controls from other roles.

### Endpoint and subscription API

`/api/projects/{projectId}/endpoints`

| Method | Relative path | Purpose |
|---|---|---|
| GET | / | List endpoints |
| POST | / | Create and reveal secret |
| GET | /{endpointId} | Read endpoint |
| PUT | /{endpointId} | Edit URL and description |
| DELETE | /{endpointId} | Delete endpoint |
| POST | /{endpointId}/activate | Enable delivery |
| POST | /{endpointId}/deactivate | Disable delivery |
| GET | /{endpointId}/subscriptions | List event types |
| POST | /{endpointId}/subscriptions | Subscribe by event type |
| GET | /{endpointId}/subscriptions/{subscriptionId} | Read subscription |
| PUT | /{endpointId}/subscriptions/{subscriptionId} | Change event type |
| DELETE | /{endpointId}/subscriptions/{subscriptionId} | Remove subscription |

## API keys and team management

### 12   API keys

`/projects/:projectId/api-keys`

List the prefix, live or non-live type, status, creation date and revocation date. Include key ID and project ID in a details drawer. Generate or rotate using the isLive selection. Explain the impact on integrations before confirming revocation.

> Show the full key once after creation or rotation. Offer Copy and require acknowledgement before dismissal. Rotation gives the previous key a one-hour grace period. Show the scheduled revocation time.

`/api/projects/{projectId}/apikeys`

| Method | Relative path | Purpose |
|---|---|---|
| GET | / | List key metadata |
| POST | / | Generate a key |
| GET | /{apiKeyId} | Inspect metadata |
| POST | /{apiKeyId}/rotate | Issue replacement |
| POST | /{apiKeyId}/revoke | Revoke key |

### 13   Members

`/projects/:projectId/members`

The Members tab lists first and last name, role, active state and join date. Open member details in a drawer. Show current and proposed permissions before a role change. Support deactivation and reactivation while retaining membership history.

Invite a registered user by email or user ID. Offer Admin, Developer and ReadOnly, defaulting to ReadOnly. Only the owner can appoint or manage admins. Confirm ownership transfer to an active admin and explain that the former owner becomes an admin.

The Pending invitations tab shows invitation ID, invitee ID, role, status, creation date, expiry and Revoke. Invitations expire after seven days. The response omits recipient name and email.

`/api/projects/{projectId}`

| Method | Relative path | Purpose |
|---|---|---|
| GET | /members | Read roster |
| GET | /members/{membershipId} | Inspect member |
| POST | /members | Invite registered user |
| PUT | /members/{membershipId}/role | Change role |
| POST | /members/{membershipId}/deactivate | Suspend access |
| POST | /members/{membershipId}/activate | Restore access |
| POST | /members/{membershipId}/transfer-ownership | Transfer project |
| GET | /invitations | List pending invitations |
| DELETE | /invitations/{invitationId} | Revoke invitation |

## Navigation and permissions

### Sidebar

| Group | Destinations |
|---|---|
| Workspace | Project switcher and overview |
| Monitoring | Events, deliveries and dead letters |
| Configuration | Endpoints and API keys |
| Administration | Members and project settings |
| Resources | Integration documentation |
| Account | Profile drawer and logout |

### Active project roles

Use the current project membership role when showing controls. Check it again when switching projects. The API enforces authorization for each operation.

| Capability | Owner | Admin | Developer | ReadOnly |
|---|---|---|---|---|
| View overview, events and deliveries | Yes | Yes | Yes | Yes |
| Replay eligible deliveries | Yes | Yes | Yes | No |
| View endpoints | Yes | Yes | Yes | Yes |
| Manage endpoints | Yes | Yes | No | No |
| View and manage subscriptions | Yes | Yes | No | No |
| View and manage API keys | Yes | Yes | No | No |
| View members | Yes | Yes | Yes | Yes |
| Invite and manage regular members | Yes | Yes | No | No |
| Appoint or manage admins | Yes | No | No | No |
| Rename project | Yes | Yes | Yes | No |
| Activate or deactivate project | Yes | Yes | No | No |
| Transfer ownership | Yes | No | No | No |

> Developers can rename a project and replay deliveries but cannot inspect subscriptions. Consider granting read access to subscriptions for debugging. Event publishing uses separate live-key authentication.

### Shared components and states

- Use a project switcher, breadcrumbs and an account menu with name, email, roles and logout.
- Reuse tables, pagination, filters, status badges, JSON viewers, the JSON editor, copy buttons, confirmation dialogs and success or error messages.
- Provide loading skeletons, first-use empty states, session recovery and network retry. Include dedicated views for forbidden access (403), missing resources (404) and server errors (500).

## Backend gaps and delivery plan

### Proposed API backlog

These are suggested priorities for future work. Keep unsupported actions out of the initial dashboard.

| Priority | Area | Additional support |
|---|---|---|
| High | Analytics | Historical metrics, time series and date filters for events and deliveries |
| High | Accounts | Forgot password, reset password, change password and edit profile |
| High | Webhooks | Test a destination and rotate the signing secret |
| High | Events | Publish test events through dashboard authentication |
| Medium | Inspection | Search events and deliveries |
| Medium | Recovery | Replay all deliveries for an event or selected dead letters in bulk |
| Medium | API keys | Key names and last-used timestamps |
| Medium | Invitations | Resend and identify recipients by name and email |
| Medium | Operations | Activity logs, audit history and notification preferences |
| Low | Administration | Additional notification types and permanent project deletion |

### Implementation sequence

| Phase | Scope |
|---|---|
| 1   Foundation | Design system, routing, API client, authentication, refresh, route guards and dashboard layout |
| 2   Projects | List, creation, switching, overview, onboarding and settings |
| 3   Configuration | Endpoints, signing secrets, subscriptions and API keys |
| 4   Monitoring | Events, deliveries, details, attempts, dead letters and replay |
| 5   Collaboration | Roster, invitations, role checks and ownership transfer |
| 6   Quality | Responsive layouts, accessibility, error recovery and end-to-end tests |

### End-to-end acceptance check

Publish one event to multiple subscribed endpoints. Open its details, find the failed destination, inspect the response and replay only that delivery. Verify that the new record links to the original and the successful destinations receive no extra deliveries.

### Repository references

- [API controllers](https://github.com/OmeizaAhmed/EventFlow/tree/HEAD/src/EventFlow.Presentation.Api/Controllers)
- [Request and response DTOs](https://github.com/OmeizaAhmed/EventFlow/tree/HEAD/src/EventFlow.Application/DTOs)
- [Project membership permissions](https://github.com/OmeizaAhmed/EventFlow/blob/HEAD/src/EventFlow.Domain/Entities/ProjectMembership.cs)
- [Delivery domain logic](https://github.com/OmeizaAhmed/EventFlow/blob/HEAD/src/EventFlow.Domain/Entities/Delivery.cs)
- [Delivery inspection service](https://github.com/OmeizaAhmed/EventFlow/blob/HEAD/src/EventFlow.Application/Services/DeliveryInspectionService.cs)
- [React frontend](https://github.com/OmeizaAhmed/EventFlow/tree/HEAD/eventFlow.client)
- [Repository documentation](https://github.com/OmeizaAhmed/EventFlow/blob/HEAD/README.md)
