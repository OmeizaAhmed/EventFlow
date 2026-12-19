# EventFlow design guide

Use this guide when building or reviewing the React dashboard in `eventFlow.client`. Keep `EventFlow_Frontend_Plan.md` alongside it for the route inventory, request contracts and permission matrix. The measurements below are proposed defaults for the light and dark concepts.

**Design around one question.** When a developer opens an event, can they see which destinations received it, inspect a failed attempt and replay just that delivery? Keep the project, event and destination visible throughout that journey.

## 1. Sapphire Veil

| Brand colour | Hex | Use |
| --- | --- | --- |
| Ice Blue | `#E7F0FA` | Selected rows in light mode and primary text in dark mode |
| Steel Blue | `#7BA4D0` | Connectors, chart accents and links on navy |
| Sapphire Blue | `#2E5E99` | Primary actions, active controls and light-mode links |
| Midnight Navy | `#0D2440` | Wordmark, headings and dark panels |

Use the three curved strokes from [the EventFlow mark](../eventFlow.client/public/favicon.svg) beside the Geist wordmark. The shared `.wordmark` style uses this same SVG as the browser favicon. Use blue (`#0034BA`) for the mark in light mode and Steel Blue in dark mode. Keep the text in the theme's text colour and give the logo at least 12 px of clear space.

Keep most surfaces quiet. Reserve saturated blue for actions, links, selection and event connections. Use flat fills and thin dividers. Keep shadows for menus, drawers and dialogs. Avoid decorative gradients, glowing borders, oversized hero headings and nested cards.

### Theme tokens

Copy these variables into the global stylesheet. Set `data-theme` on `<html>` before first paint. Start in light mode, remember an explicit choice locally and offer a labelled theme toggle. Keep page geometry and scroll position stable when changing themes.

```css
:root, [data-theme="light"] {
  color-scheme: light;
  --ice: #E7F0FA;
  --steel: #7BA4D0;
  --sapphire: #2E5E99;
  --navy: #0D2440;

  --canvas: #F8FAFC;
  --sidebar: #FFFFFF;
  --surface: #FFFFFF;
  --raised: #FFFFFF;
  --text: var(--navy);
  --muted: #52657D;
  --border: #DCE6F1;
  --control-border: #71849B;
  --hover: #F1F6FC;
  --selected: var(--ice);
  --link: var(--sapphire);
  --focus: var(--sapphire);
  --connector: var(--sapphire);
  --primary: var(--sapphire);
  --primary-hover: #244D80;
  --on-primary: #FFFFFF;
  --danger: #B42318;
  --on-danger: #FFFFFF;
  --code-bg: var(--navy);
  --code-text: var(--ice);

  --font-ui: "Geist", system-ui, sans-serif;
  --font-code: "Geist Mono", ui-monospace, monospace;
  --radius-control: 6px;
  --radius-panel: 10px;
  --space: 4px;
  --sidebar-width: 256px;
  --header-height: 60px;
  --motion: 150ms;
}

[data-theme="dark"] {
  color-scheme: dark;
  --canvas: #080F1C;
  --sidebar: #0B192C;
  --surface: var(--navy);
  --raised: #142F50;
  --text: var(--ice);
  --muted: #A3B9D2;
  --border: #203B59;
  --control-border: #7894B5;
  --hover: #132D4B;
  --selected: #193B63;
  --link: #A4CCF8;
  --focus: #A4CCF8;
  --connector: var(--steel);
  --primary: var(--sapphire);
  --primary-hover: #3469A8;
  --danger: #FFB4AB;
  --on-danger: #30110E;
  --code-bg: #080F1C;
}

body {
  margin: 0;
  background: var(--canvas);
  color: var(--text);
  font: 400 0.875rem/1.5 var(--font-ui);
}

:focus-visible {
  outline: 2px solid var(--focus);
  outline-offset: 3px;
}

@media (prefers-reduced-motion: reduce) {
  :root { --motion: 0ms; }
}
```

Use `--border` for decorative separators and `--control-border` where a field needs a visible boundary. In dark mode, add a steel outline to the primary button on navy surfaces. The lighter link token keeps small text legible on selected rows. Map component styles to these variables once, including any Tailwind aliases.

## 2. Typography and spacing

| Element | Size / line height | Weight |
| --- | --- | --- |
| Page title | 30 / 38 px, 24 / 32 on phones | 700 |
| Metric value | 28 / 34 px | 650 |
| Section heading | 20 / 28 px | 600 |
| Controls and navigation | 14 / 20 px | 500 |
| Table and body | 14 / 21 px | 400 |
| Event types, IDs, URLs and JSON | 13 / 20 px, Geist Mono | 400 |
| Captions and group labels | 12 / 16 px | 500–600 |

Use rem units for type. Enable tabular numerals for metrics, timestamps and durations. Use sentence case for actions and headings. Reserve uppercase for short sidebar group labels. Use Lucide-style outline icons at 16–20 px, with consistent stroke weight and visible labels for important actions.

Use a 4 px spacing unit. Allow 8 px between an icon and label, 12 px between related controls, 16–20 px inside panels, 20–24 px between sections and 32 px around the desktop workspace. Keep controls 40 px high and table rows at least 44 px high. Allow rows to grow with wrapping or zoom.

## 3. Application shell

| Region | Contents |
| --- | --- |
| Sidebar top | Brand, project switcher, Overview |
| Monitoring | Events, Deliveries, Dead letters with count |
| Configuration | Endpoints, API keys |
| Administration | Members, Project settings |
| Sidebar bottom | Documentation, account menu with Profile and Sign out |
| Header | Project breadcrumb, current page, theme toggle and avatar |

Keep the active link on a tinted background with a stronger label and `aria-current="page"`. Dead letters opens Deliveries filtered by `status=DeadLetter`. Highlight only the matching navigation item. Derive the project from the URL. On project change, clear resource-specific selections, check permissions and discard stale responses from the previous project.

| Viewport | Layout |
| --- | --- |
| 1200 px and wider | 256 px sidebar, sticky header, 32 px gutters, 1440 px maximum content width |
| 768–1199 px | Sidebar becomes a dismissible drawer, 24 px gutters, metrics in two columns |
| Below 768 px | 16 px gutters, compact breadcrumb, wrapping actions, stacked destinations, full-width sheets |
| Below 400 px | Stack metrics when labels or values would clip. Keep event type and outcome visible. |

Use container-aware wrapping for long names. Keep horizontal scrolling inside wide tables or code blocks. On phones, use labelled list rows for events and deliveries where possible. Keep the same actions available by keyboard and touch.

## 4. Project overview

Build the following regions in reading order. Use the same structure in both themes.

1. **Heading.** Show “Project overview” with secondary “Add endpoint” and primary “Publish event” actions. Explain the live-key requirement before submission.
2. **Metric strip.** Place Total events, Total deliveries, Delivered and Dead letters in a single divided panel. Read `totalCount` from the corresponding queries. Show a dash when a count is unavailable. Show zero only after a successful response. Omit the mockup sparklines until historical data exists.
3. **Delivery status.** Include “View deliveries”, a proportional segmented bar and a wrapping legend with exact counts. Link each label to its filter. Use one denominator and the same project scope. Keep tiny categories accessible through the legend. When counts disagree during refresh, show counts alone until they reconcile.
4. **Recent events.** Offer “View all events”. Use Event type, Event ID, Deliveries and Received columns. Show relative time with a keyboard-accessible absolute timestamp and time zone. Offer full-ID copy even when the visible ID is shortened.

### Expanded event row

The chevron expands the row. The event name opens details. Use separate controls so copying an ID never triggers navigation. Set `aria-expanded` and `aria-controls` on the disclosure button.

Fetch deliveries by `eventId` on expansion. Draw a compact source node on the left and a 2 px branching connector to destination rows on the right. Align badges at the far edge. Use a labelled list for the destinations and keep decorative SVG lines hidden from assistive technology. On narrow screens, put the source first and indent the destination list below it.

| Example source | Destination | Result | Drill-down |
| --- | --- | --- | --- |
| `order.created` | Inventory | Delivered | Successful attempt |
| `order.created` | Email service | Delivered | Successful attempt |
| `order.created` | Analytics | Retry scheduled | Next retry time |
| `order.created` | Fulfilment | Dead letter | Last error and replay |

Use endpoint descriptions when available, then host or shortened ID. Each destination links to the specific delivery. Show replay records separately with a link to their source. Paginate large fan-outs and preserve the expanded row when returning from details. For zero deliveries, say “No deliveries recorded for this event.” Do not infer why.

## 5. Delivery status system

Use the exact enum value for requests and the readable label in the interface. Each pair below gives foreground followed by background. Use a dot or icon alongside text. In the summary chart, use the matching foreground on the panel surface.

| API value | Label | Light pair | Dark pair |
| --- | --- | --- | --- |
| `Queued` | Queued | #475569 / #F1F5F9 | #CBD5E1 / #24354A |
| `Processing` | Processing | #2E5E99 / #E7F0FA | #A4CCF8 / #193B63 |
| `Delivered` | Delivered | #166534 / #DCFCE7 | #86EFAC / #123D32 |
| `Failed` | Failed | #B42318 / #FEEAE7 | #FFB4AB / #4C2428 |
| `RetryScheduled` | Retry scheduled | #92400E / #FEF3C7 | #FCD98D / #493313 |
| `DeadLetter` | Dead letter | #991B1B / #FEE2E2 | #FDA4AF / #501E30 |

Use the badge palette consistently across tables, details and attempt timelines. Give Dead letter a warning icon. Treat an unknown status as neutral and retain its raw value for inspection.

## 6. Page and component contracts

| Pages | Required design behaviour |
| --- | --- |
| 01 Login, 02 Registration | Centre a single-column form up to 420 px. Use persistent labels, password visibility, inline validation and a return link. Restore the intended route after login. |
| 03 Accept invitation | Preserve the invitation ID through sign-in. Show project, role, expiry and status. Offer account switching and explicit accepted, expired or unavailable states. |
| 04 Projects | Show name, ID, role, status and creation date. Provide local search, filters, a create dialog and a first-project empty state. |
| 05 Overview | Use section 4. For new projects, show setup steps for a key, endpoint, subscription, first event and verified delivery. Adapt steps to permissions. |
| 06 Events, 07 Event details | Support exact event-type filtering, pagination and the expandable destination list. Provide formatted and raw payload views with copy. |
| 08 Deliveries, 09 Delivery details | Filter by status, event and endpoint. Show destination, payload, next retry and paginated attempts. Expand an attempt for time, duration, HTTP code, error and response body. |
| 10 Endpoints, 11 Endpoint details | Collect URL and description. Provide Overview, Subscriptions, Deliveries and Settings tabs according to role. Confirm deletion or deactivation. |
| 12 API keys | Show prefix, live flag, dates and revocation state. Separate Generate, Rotate and Revoke. Show the old key’s one-hour grace period on rotation. |
| 13 Members | Separate Members and Pending invitations. Show role and access state. Use the invitee ID if email is absent. Confirm role and ownership changes. |
| 14 Project settings | Group project identity, rename, status and ownership. Put deactivation in a separate danger zone. Omit permanent deletion. |

### Shared interaction rules

- **Buttons.** Use one prominent action per region. Use outlined secondary actions and quiet icon buttons for utilities. Provide hover, pressed, focus, busy and disabled states. Keep button width stable and prevent duplicate submissions.
- **Tables.** Use semantic headers, stable column widths and shareable URL filters. Reset to page one on filter changes. Keep current rows visible during refresh, flag stale data and preserve keyboard focus.
- **Forms.** Keep labels above inputs and validation beside the affected field. Retain safe input after recoverable errors. Avoid placing credentials in URLs, logs, persistent caches or analytics.
- **Dialogs and drawers.** Use a 440 px confirmation dialog or a wider editor up to 720 px. Label the dialog, trap focus, support Escape and restore focus to the opener. Name the affected resource in destructive confirmations.
- **Payloads.** Treat external responses as untrusted text. Never render response HTML. Provide raw text fallback when parsing fails. Keep large JSON scrollable and offer copy feedback.
- **Feedback.** Use brief inline confirmations for copy actions and persistent errors for failed mutations. Announce results with a live region. Avoid announcing every polling cycle.
- **Motion.** Use 150 ms transitions for disclosure, hover and drawers. Respect reduced motion. Avoid continuous decorative animation.

## 7. Permissions and operational safeguards

| Capability | Who can use it |
| --- | --- |
| Inspect events, deliveries, endpoints and roster | All active project members |
| Rename project and replay eligible deliveries | Owner, Admin, Developer |
| Manage endpoints, read or edit subscriptions, manage keys, change project status and manage regular memberships | Owner, Admin |
| Appoint or manage admins and transfer ownership to an active admin | Owner |
| Publish events | A live project API key is required independently of dashboard role |

Hide unavailable management controls and guard direct routes. The API remains authoritative. Explain temporary restrictions, such as an inactive endpoint, beside the disabled action.

**Publish.** Collect event type, JSON, a temporary live key and an idempotency key. Warn that real integrations may run. Reuse the idempotency key only for retries of the same submission. Clear the secret when the dialog closes. On `202 Accepted`, say “Event accepted for processing” and offer to refresh history. The response provides no event ID.

**Replay.** Allow only Delivered, Failed and DeadLetter with an active project and endpoint. Confirm the event type and destination and warn that the receiver may process it twice. Link to the new delivery and preserve the original attempt history.

**Secrets.** Reveal an endpoint signing secret after creation and an API key after generation or rotation. Offer Copy and an acknowledgement before dismissal. Clear sensitive values from component state and mutation caches. Later details show metadata only.

## 8. Build and review checklist

Start with tokens, the shell and shared components. Build the overview and delivery investigation path using fixtures before wiring live responses. Keep fixtures out of production.

- [ ] Compare both themes at 1440, 1024, 768 and 360 px and at 200% zoom. Check long URLs, project names and large counts.
- [ ] Verify ordinary text at 4.5:1 contrast and large text, focus indicators and meaningful control boundaries at 3:1. Aim for 44 px touch targets.
- [ ] Navigate the project switcher, disclosure, filters, tabs and confirmation dialogs using only the keyboard. Verify visible focus and focus restoration.
- [ ] Exercise initial loading, empty project, empty filter results, partial failure, offline retry, expired session, 403, 404 and 500 states. Never display sample numbers when requests fail.
- [ ] Check all four roles, direct links, inactive resources and project switching while requests are pending.
- [ ] Trace one event to four destinations. Inspect the failed attempt, replay only that destination and verify that the other three remain unchanged.
- [ ] Confirm both themes preserve the same data, selected filters, expanded rows and scroll position. Verify reduced motion and screen-reader labels.

