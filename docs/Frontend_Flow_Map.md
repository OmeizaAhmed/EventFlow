# EventFlow frontend map

Reviewed 18 December 2026 against the [frontend plan](EventFlow_Frontend_Plan.md) and [design guide](DESIGN.md). The React dashboard has **9 screens with content, 4 placeholders and 1 missing route** across the 14 planned pages. A screen with content can still be missing actions.

## How people move through the app

```mermaid
flowchart TD
    Root["/"] -->|Signed out| Login["Sign in"]
    Root -->|Session hint| Projects["Projects"]
    Login --> Register["Create an account"]
    Register -->|Success| Login
    Login -->|Default| Projects
    Invite["Invitation link"] -->|Sign in if needed| Review["Review invitation"]
    Review -->|Accept| Overview["Project overview"]
    Projects -->|Create or open| Overview
    Overview -->|Switch project| Projects
    Overview --> Setup["Generate key · Add endpoint · Invite member"]
    Overview --> Publish["Publish with live key"]
    Publish -->|Refresh history| Overview
    Overview --> Events["Events"]
    Events -->|Event type| Event["Event details"]
    Events -->|Expand destinations| Delivery["Delivery details"]
    Event -->|Choose destination| Delivery
    Overview -->|All or by status| List["Deliveries"]
    List -->|status=DeadLetter| Dead["Dead letters"]
    Dead -->|Inspect| Delivery
    Dead -->|Endpoint and time window| Preview["Bulk replay preview"]
    Preview -->|Confirm when enabled| Batch["Replay batch"]
    Dead --> History["Replay history"]
    History -->|View details or View failures| Batch
    Batch -->|Inspect replay or original| Delivery
    Batch -->|Retry eligible failures| Preview
    List --> Delivery
    Delivery -->|Source event| Event
    Delivery --> Attempts["Inspect attempts and responses"]
    Attempts -.-> Replay["Replay UI missing"]
    Overview -.-> Planned["Placeholders · Endpoints, API keys, Members, Project settings"]
    Planned -.-> Endpoint["Endpoint details route missing"]
```

The sidebar remains available inside a project. The project switcher opens another project directly or returns to all projects. The avatar opens Profile and Sign out. Documentation opens the repository README. The separate [marketing page](../eventflow.marketing/index.html) includes a sample replay demo. The React router does not mount it or the older `landing.tsx`.

## Page inventory

Project paths below begin at `/projects/:projectId`. **Viewed** means the page was opened in a browser. **Code** identifies screens reviewed only in source. The final column includes gaps found by comparing both with the plan.

| # | Screen and route | Evidence | Current behavior and gaps |
|---|---|---|---|
| 01 | Sign in · `/login` | Viewed | Email, password visibility and registration link. Verified login, sign-out, protected deep-link return and session recovery on reload. |
| 02 | Registration · `/register` | Viewed | Name fields, email, password and confirmation. On success the code sends users to sign in. The symbol hint is broader than the form's accepted symbol set. |
| 03 | Invitation · `/invitations/accept?id=…` | Viewed without ID | Missing link guidance works. Code covers account switching, permission to accept, expiry, revocation and opening an accepted project. Valid invitations were untested. |
| 04 | Projects · `/projects` | Viewed | Created and opened a project. Name, role, status and date appear. Search, role/status filters and copyable IDs are missing here. |
| 05 | Overview · project root | Viewed | Metrics, status links, recent activity, setup instructions, attention queue and project information. Setup actions are scattered across the page. |
| 06 | Events · `/events` | Viewed empty | Code supports paging, ID copy and expanding destinations. No exact type filter, refresh, page size selector or Publish action here. Expanded rows lack endpoint names because this page passes an empty endpoint list. |
| 07 | Event details · `/events/:eventId` | Code | ID, type, time, raw payload and paged destinations. Missing formatted JSON, payload copy and explicit delivery total. |
| 08 | Deliveries · `/deliveries` | Code | Filter by status, endpoint and event ID. The Dead letters tab opens the recovery list. |
| 08a | Dead letters · `/deliveries?status=DeadLetter` | Code | Filter incidents by recovery, endpoint, event and time. Preview across all pages. Only projects enabled for rollout can confirm a batch. |
| 08b | Replay history · `/dead-letters/replays` | Code | Filter by endpoint, batch status and start date. Open a batch or view only its failures. |
| 08c | Replay batch · `/dead-letters/replays/:batchId` | Code | Inspect outcomes, expand the latest attempt, review a changed destination and preview eligible failures. `?outcome=Failed` expands the first failure. |
| 09 | Delivery details · `/deliveries/:deliveryId` | Code | Source event, original delivery, retry time, payload and expandable attempts. Missing replay action, formatted payload, copy and attempt timestamps. |
| 10 | Endpoints · `/endpoints` | Placeholder viewed | Create and initial subscription exist in Overview. No list or way to revisit and manage an endpoint. |
| 11 | Endpoint details · `/endpoints/:endpointId` | Missing | No route. Planned tabs cover overview, subscriptions, deliveries and settings. |
| 12 | API keys · `/api-keys` | Placeholder viewed | Owner/Admin access guard exists. Overview can generate a live key. Listing, rotation and revocation are missing. |
| 13 | Members · `/members` | Placeholder viewed | Overview has an invitation form. No roster, pending invites, role changes, suspension or ownership transfer. |
| 14 | Project settings · `/settings` | Placeholder viewed | No rename, activation, deactivation or ownership navigation. |

## Where the flow breaks

1. **Getting started.** At 1440 × 900 the first instruction asks for a live key. The button is below the visible area under Project information. The sidebar leads to a placeholder. Put the next available action in the checklist and surface it above empty activity panels.
2. **Returning to setup.** The endpoint dialog offers an initial subscription after the one-time secret reveal. Choosing “Finish later” leaves no UI for resuming it. Build Endpoints and Endpoint details together, then key management. Reuse the overview dialogs and respect project roles.
3. **Finding a failure.** The Failed link opens `?status=Failed` but the heading only says Deliveries. Show the active filter, a way to clear it and a filter-specific empty message. On 360 px screens, empty table headings split mid-word. Use the empty panel alone when no rows exist. Populated Projects already uses readable mobile labels.
4. **Resolving a failure.** Add a permission-aware confirmation for one eligible delivery using the [existing replay action](../src/EventFlow.Presentation.Api/Controllers/DeliveriesController.cs). Keep the original history and link to the new delivery. Then complete Members and Project settings.

## Review coverage

Used a local owner account and one empty project. Checked light and dark themes and sampled layouts at 360, 768, 1024 and 1440 CSS pixels. Opened setup, publish and invitation dialogs without submitting them. No live keys, endpoints, events or invitations were created. Registration used the local API. Populated monitoring, actual invitation acceptance, non-owner roles and end-to-end delivery remain unverified in the browser.

Implementation references include the [router](../eventFlow.client/src/App.tsx), [session and project actions](../eventFlow.client/src/routes.ts), [workspace shell](../eventFlow.client/src/pages/Workspace.tsx), [overview dialogs](../eventFlow.client/src/components/OverviewAction.tsx), [monitoring views](../eventFlow.client/src/pages/Monitoring.tsx) and [activity tables](../eventFlow.client/src/components/Activity.tsx).
