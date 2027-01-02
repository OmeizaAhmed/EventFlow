// These timelines illustrate independent retries. The three-attempt limit only applies to this demo.
export const demoLimit = 3

type Example = {
  label: string
  event: string
  endpoints: readonly {
    name: string
    responses: readonly number[]
    outcome: string
  }[]
}

export const retryExamples = [
  {
    label: 'New orders', event: 'order.created',
    endpoints: [
      { name: 'Fulfillment', responses: [200], outcome: 'Packing task added' },
      { name: 'Inventory', responses: [503, 503, 503], outcome: 'Items could not be reserved' },
      { name: 'Customer notifications', responses: [503, 200], outcome: 'Order confirmation queued' },
    ],
  },
  {
    label: 'Failed payments', event: 'payment.failed',
    endpoints: [
      { name: 'Billing recovery', responses: [503, 503, 200], outcome: 'Recovery case opened' },
      { name: 'Customer notifications', responses: [200], outcome: 'Payment reminder queued' },
      { name: 'Finance dashboard', responses: [503, 503, 503], outcome: 'Failure count could not be updated' },
    ],
  },
  {
    label: 'Stock updates', event: 'inventory.updated',
    endpoints: [
      { name: 'Storefront', responses: [200], outcome: 'Available stock updated' },
      { name: 'Marketplace sync', responses: [503, 503, 200], outcome: 'Listing quantity updated' },
      { name: 'Back-in-stock alerts', responses: [503, 503, 503], outcome: 'Alerts could not be queued' },
    ],
  },
  {
    label: 'New users', event: 'user.registered',
    endpoints: [
      { name: 'Onboarding', responses: [200], outcome: 'Welcome checklist created' },
      { name: 'CRM', responses: [503, 200], outcome: 'New contact added' },
      { name: 'Product analytics', responses: [503, 503, 503], outcome: 'Signup could not be recorded' },
    ],
  },
  {
    label: 'Support tickets', event: 'ticket.created',
    endpoints: [
      { name: 'Support routing', responses: [503, 503, 503], outcome: 'Ticket could not be assigned' },
      { name: 'SLA tracker', responses: [200], outcome: 'Response timer started' },
      { name: 'Team notifications', responses: [503, 200], outcome: 'New ticket alert queued' },
    ],
  },
] as const satisfies readonly Example[]

export function retrySnapshot(example: Example, attempt: number) {
  const rows = example.endpoints.map(({ name, responses, outcome }) => {
    const history = responses.slice(0, attempt)
    if (!history.length) return { name, history, status: 'Queued', detail: 'Waiting for first attempt' }
    if (history.at(-1) === 200) return { name, history, status: 'Delivered', detail: outcome }
    if (attempt >= demoLimit) return { name, history, status: 'DeadLetter', detail: outcome }
    return { name, history, status: 'RetryScheduled', detail: 'Waiting for attempt ' + (attempt + 1) }
  })
  return {
    rows,
    waiting: rows.filter(row => row.status === 'RetryScheduled').length,
    deadLetters: rows.filter(row => row.status === 'DeadLetter').length,
  }
}
