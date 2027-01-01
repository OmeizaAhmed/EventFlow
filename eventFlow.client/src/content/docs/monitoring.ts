import type { Guide } from '../../documentation'

export const monitoring: Guide[] = [
  {
    slug: 'events', label: 'Events', title: 'Publish and inspect events',
    summary: 'Use the Events page to send JSON, find a particular publication and follow its deliveries.',
    shortcut: 'Events',
    sections: [
      {
        id: 'publish', title: 'Publish from the dashboard',
        body: 'In an active project, select **Publish event** from **Events** or **Overview**. Enter a matching event type, a valid non-null JSON payload and a live key for this project. Confirm **Publish event**.\nThe dashboard supplies an idempotency key. For a developer example that sets this header explicitly, see the API guide.',
        note: { kind: 'warning', text: 'A live key can trigger real work. Check which endpoints are subscribed before publishing.' },
        illustration: {
          file: 'publish', alt: 'Publish event dialog with order.created, an example order payload and an empty Live API key field.',
          caption: 'Enter the event type separately. Only the JSON payload is sent to your receiver as the request body.',
        },
        related: 'publishing-events',
      },
      {
        id: 'history', title: 'Find an accepted event',
        body: 'Select **Refresh event history** after publication. A new event appears near the top. If you see several similar entries, compare the received time and the order ID in each payload. Copy the full event ID using the icon beside it.',
        note: { kind: 'info', text: '“Event accepted for processing” confirms publication. Check each destination separately to confirm delivery.' },
      },
      {
        id: 'filter', title: 'Filter by event type',
        body: 'Enter the exact stored type, such as `order.created`, and select **Apply**. A partial name like `order` will miss that event. Clear the field to see all types. Use the page controls to look further back.',
      },
      {
        id: 'payload', title: 'Read the payload',
        body: 'Select the event type to open its details. Use **Formatted** to expand nested values or **Raw** to inspect the stored text. **Copy** takes the current view. Treat the payload as untrusted data and remove sensitive values before sharing it.',
      },
      {
        id: 'destinations', title: 'Follow a single destination',
        body: 'Use the chevron beside the event in the list to expand its destinations. Select the destination you want to inspect. If no deliveries were recorded, check the project, endpoint status and subscription in effect at publication.',
        related: 'deliveries',
      },
    ],
  },
  {
    slug: 'deliveries', label: 'Deliveries', title: 'Track webhook deliveries',
    summary: 'Isolate one destination, inspect its response and decide whether to wait for another attempt.',
    shortcut: 'Deliveries',
    sections: [
      {
        id: 'find', title: 'Find the right delivery',
        body: 'Open **Deliveries** and select a status. Paste the full event ID from **Events**, choose an endpoint and select **Apply**. The event type opens the source event. Select **Inspect** to investigate one delivery instead.',
        note: { kind: 'tip', text: 'If a row is missing, clear the filters and check the project. You can bookmark a filtered list for your team.' },
      },
      {
        id: 'statuses', title: 'Understand delivery statuses',
        body: '**Queued** means the delivery is waiting for a worker. **Processing** means work is underway.\n**Delivered** means the endpoint returned a successful `2xx` response. Confirm any later business action in the receiving application.\n**Failed** means an attempt failed. **Retry scheduled** means EventFlow plans another attempt. Check **Next retry** before intervening.\n**Dead letter** means automatic attempts have stopped. Inspect the last error and correct the cause before replaying.',
      },
      {
        id: 'attempts', title: 'Inspect attempt history',
        body: 'On **Delivery details**, check the destination, then expand an attempt number under **Attempt history**. Compare the time, duration, HTTP status, error and available response body. A missing HTTP status can indicate a connection problem or timeout. Long responses can be truncated.',
        illustration: {
          file: 'attempt', alt: 'Sample expanded attempt in Attempt history with an HTTP error and the receiver’s response.',
          caption: 'In this example, attempt #1 returned HTTP 503. The response body shows that the receiving service was unavailable.',
        },
      },
      {
        id: 'retries', title: 'Wait for automatic retries',
        body: 'Timeouts, connection failures and HTTP `408`, `425`, `429` or `5xx` responses can be retried until the configured attempt limit. Delays grow between attempts and can reflect a receiver’s `Retry-After` header. Use **Refresh** to check the latest result.\nRedirects and other `4xx` responses stop automatic retries. Fix the URL, authentication or request handling before another send.',
        related: 'dead-letters',
      },
    ],
  },
  {
    slug: 'dead-letters', label: 'Dead letters', title: 'Investigate and replay deliveries',
    summary: 'Recover one failed destination without sending the event again to endpoints that already succeeded.',
    shortcut: 'Dead letters',
    sections: [
      {
        id: 'review', title: 'Review dead letters',
        body: 'Open **Dead letters** in the sidebar. The list includes deliveries that reached the retry limit or encountered a permanent failure. Select **Inspect** on the affected row.\nThe sidebar count is shared across the project. When an owner, admin or developer opens an unread dead letter, it becomes read for the team. It stays in the list.\nThese roles can also select **Mark all as read** and confirm to mark every unread dead letter in the project as read, including those on other pages or hidden by filters. This leaves delivery history intact and does not replay any deliveries.',
      },
      {
        id: 'diagnose', title: 'Fix the cause',
        body: 'Expand the latest attempt. For a `404`, check the destination path. For a `401`, check the receiver’s signature handling. For a `503`, confirm that the receiver is healthy again. Check the receiver’s records for the event ID before sending it again.',
      },
      {
        id: 'eligibility', title: 'Check replay eligibility',
        body: 'Owners, admins and developers can replay **Dead letter**, **Failed** or **Delivered** records when both the project and endpoint are active. If a retry is already scheduled, wait for it. Read-only members can inspect the record and ask a teammate to replay it.',
      },
      {
        id: 'replay', title: 'Replay one delivery',
        body: 'Select **Replay delivery** on the delivery details page. Check the event type and destination in the dialog, then select **Confirm replay**. Other endpoints are unaffected.',
        note: { kind: 'warning', text: 'A receiver may have already processed an event even if its response timed out. Make sure a second request cannot duplicate the order or payment.' },
      },
      {
        id: 'bulk-replay', title: 'Preview an outage window',
        body: 'Choose an endpoint and a time range in **Dead letters**. The default time field is when the delivery entered dead letter. Use **More filters** to switch to creation time or match an exact event type. The start is included and the end is excluded. Select the recovery status on a row to see related deliveries.\nAfter repairing the endpoint, select **Bulk replay**. Check the speed, then select **Preview replay** to check matches across all pages. Review the URL, time zone, eligible count and exclusions before confirming. A preview alone sends nothing.',
        note: { kind: 'warning', text: 'Bulk replay must be enabled for your project before you can confirm a batch. A preview sends nothing. If confirmation loses its connection, retry in the same dialog or check Replay history before starting over.' },
      },
      {
        id: 'replay-history', title: 'Inspect a replay batch',
        body: 'Open **Replay history** to find batches by start time, endpoint or status. Closing progress leaves the batch running. For a changed destination, verify the new URL before approving the remaining deliveries.\nChoose **View failures** and expand a row for its last response. **Inspect** opens the replay. The original ID opens the first dead letter. A historical failure can have recovered since this batch. To retry only eligible failures, preview them and confirm a new linked batch.',
      },
      {
        id: 'verify', title: 'Verify the new delivery',
        body: 'Select **View new delivery** and check its attempts for a successful response. Use **Replay of** to compare the original. The replay has its own delivery ID and history. The original record keeps its previous status and attempts.',
        related: 'troubleshooting',
      },
    ],
  },
]
