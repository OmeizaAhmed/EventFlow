import type { Guide } from '../../documentation'

export const configuration: Guide[] = [
  {
    slug: 'projects', label: 'Projects', title: 'Create and manage projects',
    summary: 'Choose the project that should own your events, endpoints and keys before you start making changes.',
    shortcut: 'Project settings',
    sections: [
      {
        id: 'create', title: 'Create a project',
        body: 'Sign in and select **Create project** on the Projects page. Enter a name that identifies the service and environment, such as “Orders staging”. Select **Create project** to open its overview. The new project belongs to you.',
        related: 'quickstart',
      },
      {
        id: 'switch', title: 'Switch projects',
        body: 'Select the current project name in the sidebar and choose another project. Use **View all projects** to search by name or ID and filter by role or status. Select **Open** on the matching row.',
        note: { kind: 'tip', text: 'Copy the project ID from the Projects list or the overview. Your server needs the full ID to publish through the API.' },
      },
      {
        id: 'rename', title: 'Rename a project',
        body: 'Owners, admins and developers can open **Project settings**, select **Rename project**, edit the name and choose **Save changes**. Renaming keeps the project ID and existing integration URLs.',
      },
      {
        id: 'status', title: 'Deactivate or reactivate',
        body: 'As an owner or admin, open **Project settings** and review the project name before confirming **Deactivate project**. This blocks new API keys, endpoint registration and replays. The dashboard also disables publishing. To resume, select **Reactivate project**.',
        note: { kind: 'warning', text: 'If you need to stop a publisher, revoke its API key. Project deactivation alone may still allow API publication depending on the server configuration.' },
      },
      {
        id: 'ownership', title: 'Change ownership',
        body: 'The owner can transfer the project to an active admin in **Members**. Check who will take over before confirming the transfer.',
        related: 'team',
      },
    ],
  },
  {
    slug: 'api-keys', label: 'API keys', title: 'Manage project API keys',
    summary: 'Owners and admins can issue keys for publishers, replace them during a rollout or revoke access immediately.',
    shortcut: 'API keys',
    sections: [
      {
        id: 'live-or-test', title: 'Choose Live or Test',
        body: 'A **Live** key can publish events and trigger real webhooks. A **Test** key cannot publish events, including from the dashboard. For an end-to-end test, use a separate project, a live key for that project and a safe receiver.',
      },
      {
        id: 'generate', title: 'Generate a key',
        body: 'In an active project, open **API keys** and select **Generate key**. Choose the key type, then **Generate API key**. Copy the value to your server’s secret store and select **I have saved it**.',
        note: { kind: 'info', text: 'The complete key appears once. Later you can search by prefix or ID. If you lose the value, replace the key.' },
      },
      {
        id: 'rotate', title: 'Rotate a key without downtime',
        body: 'Find the active key by prefix. Open its row menu and select **Rotate**. Choose the replacement type, confirm **Rotate API key** and save the new value.\nUpdate every publisher and verify a new event appears in **Events**. The previous key remains usable for one hour. Check the revocation time in **API keys** before the deadline.',
      },
      {
        id: 'revoke', title: 'Revoke a key',
        body: 'For a retired integration or an exposed key, open the key’s row menu, select **Revoke**, check the prefix and confirm **Revoke API key**. If the publisher should keep running, configure a new key.',
        note: { kind: 'warning', text: 'Revocation takes effect immediately and cannot be undone. A publisher using the revoked key will fail authentication.' },
      },
    ],
  },
  {
    slug: 'endpoints', label: 'Endpoints', title: 'Connect a webhook endpoint',
    summary: 'Give EventFlow a destination for outgoing HTTP requests and tell it which messages the receiver expects.',
    shortcut: 'Endpoints',
    sections: [
      {
        id: 'prepare', title: 'Prepare a receiver',
        body: 'Use a public HTTPS URL that accepts `POST` requests with a JSON body. The address must be reachable from EventFlow. Localhost and private network addresses are unsuitable. Use the final URL directly because the sender does not follow redirects.',
        note: { kind: 'tip', text: 'Choose a receiver that you control and leave credentials out of the URL. Verify the request signature before acting on the payload.' },
      },
      {
        id: 'register', title: 'Register the URL',
        body: 'As an owner or admin, select **Endpoints** in an active project. Choose **Add endpoint**, enter the full URL and a description such as “Inventory service”, then select **Add endpoint**.',
      },
      {
        id: 'secret', title: 'Save the signing secret',
        body: 'Copy the one-time secret to your receiver’s secret store. Select **I have saved it** to continue to subscriptions. Each endpoint has its own secret. If you lose one, register a replacement endpoint and configure the new secret before switching traffic.',
        related: 'publishing-events',
      },
      {
        id: 'choose-events', title: 'Choose events to receive',
        body: 'Enter the event type and select **Add subscription**. If you chose **Finish later**, open the endpoint and select **Subscriptions** to resume. Publish a matching event and check the endpoint’s **Deliveries** tab.',
        related: 'subscriptions',
      },
      {
        id: 'manage', title: 'Edit, pause or remove an endpoint',
        body: 'Open the endpoint’s **Settings** tab and select **Edit destination** to change its URL or description. Confirm **Deactivate endpoint** to exclude it from new matching events. Activate it again to resume. Check for other matching endpoints before routing traffic to a replacement.',
        note: { kind: 'info', text: 'An endpoint with delivery history cannot be deleted. Deactivate it to preserve the record. Deleting an unused endpoint also removes its subscriptions.' },
      },
    ],
  },
  {
    slug: 'subscriptions', label: 'Subscriptions', title: 'Route events with subscriptions',
    summary: 'A subscription tells EventFlow to deliver a particular event type to one endpoint.',
    shortcut: 'Endpoints',
    sections: [
      {
        id: 'add', title: 'Subscribe an endpoint',
        body: 'An owner or admin can open **Endpoints**, select an active endpoint and go to **Subscriptions**. Select **Add subscription**, enter `order.created` in **Event type** and confirm. Check that the new type appears in the list.',
      },
      {
        id: 'match', title: 'Match an event type',
        body: 'Use an exact name of up to 100 characters. EventFlow trims surrounding spaces and stores the type in lowercase. A subscription to `order.created` does not match `order.cancelled`. Add each type your receiver needs separately.',
        note: { kind: 'tip', text: 'To notify two services of one order, subscribe both endpoints to `order.created`. Publish one event and compare both destinations in **Events**.' },
      },
      {
        id: 'edit', title: 'Change or remove a subscription',
        body: 'In **Subscriptions**, use the edit icon beside an event type, update the name and select **Save changes**. To stop just that event type, use the remove icon and confirm **Remove subscription**. Other subscriptions stay in place.',
      },
      {
        id: 'timing', title: 'Check when the subscription took effect',
        body: 'EventFlow selects active matching destinations at publication time. Adding a subscription does not create deliveries for earlier events. Publish a new matching event when it is safe to do so and expand it to verify the route.',
        related: 'events',
      },
    ],
  },
]
