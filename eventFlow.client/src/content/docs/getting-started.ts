import type { Guide } from '../../documentation'

export const examplePayload = {
  orderId: 'ORD-1001',
  amount: 15000,
  currency: 'NGN',
  status: 'confirmed',
}

export const gettingStarted: Guide[] = [
  {
    slug: 'introduction', label: 'Introduction', title: 'How EventFlow works',
    summary: 'Send an event once. EventFlow delivers it to each subscribed endpoint and records what happened at each destination.',
    diagram: true, shortcut: 'Overview',
    sections: [
      {
        id: 'first-delivery', title: 'Send your first webhook',
        body: 'Start with a project and a public HTTPS receiver you control. Use a dedicated receiver for the walkthrough so the example order cannot trigger real fulfillment. You can publish from the dashboard before writing any integration code.',
        related: 'quickstart',
      },
      {
        id: 'connect', title: 'Connect your application',
        body: 'Once the dashboard example works, have your server publish the same event type. Use a project API key on the sending side and the endpoint’s signing secret on the receiving side.',
        related: 'publishing-events',
      },
      {
        id: 'inspect', title: 'Check what reached each destination',
        body: 'Open **Events** and expand an event to compare its destinations. If your inventory endpoint succeeded and your email endpoint failed, inspect the email delivery. You can replay that delivery alone after fixing the problem.',
        related: 'deliveries',
      },
      {
        id: 'access', title: 'Work with your team',
        body: 'You can inspect deliveries as a read-only member. Ask an owner or admin to set up keys and subscriptions. If you have an invitation, open the notification bell while signed in to the invited account.',
        related: 'team',
      },
    ],
  },
  {
    slug: 'quickstart', label: 'Quickstart', title: 'Send your first webhook',
    summary: 'Publish an event and check that your endpoint received it.',
    numbered: true, diagram: true, shortcut: 'Overview',
    sections: [
      {
        id: 'create-a-project', title: 'Create a project',
        body: 'Go to **Projects**, select **Create project**, enter a name and confirm.',
      },
      {
        id: 'generate-a-live-api-key', title: 'Generate a live API key',
        body: 'Open **API keys**, select **Generate key** and choose **Live**.',
        note: { kind: 'info', text: 'Save your key securely. EventFlow shows it only once.' },
      },
      {
        id: 'add-an-endpoint', title: 'Add an endpoint',
        body: 'Open **Endpoints** and select **Add endpoint**. Enter your public HTTPS URL and a description, then save the signing secret.',
      },
      {
        id: 'subscribe-to-an-event-type', title: 'Subscribe to an event type',
        body: 'Enter `order.created` and select **Add subscription**.',
      },
      {
        id: 'publish-an-event', title: 'Publish an event',
        body: 'In **Events**, select **Publish event**. Use `order.created` as the event type. Paste this example into **JSON payload** and enter your live project key.',
        example: { language: 'JSON', code: JSON.stringify(examplePayload, null, 2) },
        note: { kind: 'warning', text: 'Publishing can trigger real actions. Check that every matching endpoint can safely receive this example before selecting **Publish event**.' },
      },
      {
        id: 'verify-delivery', title: 'Verify delivery',
        body: 'After **Event accepted for processing**, select **Refresh event history**. Expand the `order.created` event and choose your destination.\nLook for **Delivered** and a `2xx` HTTP response in the attempt history. Confirm that your receiver recorded order `ORD-1001`. If the delivery is still queued, refresh its details in a moment.',
        related: 'troubleshooting',
      },
    ],
  },
  {
    slug: 'concepts', label: 'Core concepts', title: 'Events, webhooks and deliveries',
    summary: 'Use these terms to follow an event from the application that publishes it to the service that receives it.',
    sections: [
      {
        id: 'project', title: 'Project',
        body: 'A project groups your events, destinations, API keys and team. A key belongs to one project. Keep development and production in separate projects to control which receivers can run.',
      },
      {
        id: 'event', title: 'Event and payload',
        body: 'An event records something that happened. Its type, such as `order.created`, tells EventFlow where to send it. Its JSON payload contains the details your receiver needs, such as an order ID.',
      },
      {
        id: 'endpoint', title: 'Endpoint and subscription',
        body: 'An endpoint is the HTTPS URL of a service that receives webhooks. A subscription connects one event type to that endpoint. Two active endpoints subscribed to the same type each get a delivery.',
        related: 'subscriptions',
      },
      {
        id: 'delivery', title: 'Delivery and attempt',
        body: 'A delivery tracks one event going to one destination. Each HTTP request EventFlow makes for that delivery is an attempt. A retry adds another attempt to that delivery. A manual replay creates a new delivery linked to the original.',
        related: 'deliveries',
      },
      {
        id: 'credentials', title: 'API key and signing secret',
        body: 'Your publisher uses a live API key to submit events. Your receiver uses its own endpoint signing secret to verify incoming requests. Store both on the server. Each credential has a separate purpose.',
        related: 'publishing-events',
      },
    ],
  },
]
