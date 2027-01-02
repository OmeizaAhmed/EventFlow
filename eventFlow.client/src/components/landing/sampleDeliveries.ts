// Published example from the public site. No project data or webhook requests are involved.
export const sampleDeliveries = [
  {
    endpoint: 'Fulfillment', id: 'DLV-ORD-123-01', url: 'https://fulfillment.example.test/events',
    status: 'Delivered',
    attempts: [{ number: 1, status: 200, response: 'OK', duration: 184 }],
  },
  {
    endpoint: 'Inventory', id: 'DLV-ORD-123-02', url: 'https://inventory.example.test/events',
    status: 'DeadLetter',
    attempts: [
      { number: 3, status: 503, response: 'Service Unavailable', duration: 294 },
      { number: 4, status: 429, response: 'Too Many Requests', duration: 367 },
      { number: 5, status: 503, response: 'Service Unavailable', duration: 440 },
    ],
  },
  {
    endpoint: 'Notifications', id: 'DLV-ORD-123-03', url: 'https://notifications.example.test/events',
    status: 'Delivered',
    attempts: [{ number: 1, status: 204, response: 'No Content', duration: 132 }],
  },
] as const
