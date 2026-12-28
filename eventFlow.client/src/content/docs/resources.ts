import type { Guide } from '../../documentation'

export const team: Guide = {
  slug: 'team', label: 'Team and roles', title: 'Manage members and permissions',
  summary: 'Choose who can see the project, investigate deliveries or manage credentials. Roles apply separately in each project.',
  shortcut: 'Members',
  sections: [
    {
      id: 'roles', title: 'Choose a role',
      body: '**Read only** can inspect events, deliveries, endpoints and the member list.\n**Developer** can also rename the project, mark dead letters as read and replay eligible deliveries.\n**Admin** can additionally manage keys, endpoints, subscriptions, project status and regular members.\n**Owner** can also manage admins and transfer ownership.',
      note: { kind: 'info', text: 'Publishing uses a live project API key independently of your dashboard role. Only owners and admins can open **API keys** and manage subscriptions.' },
    },
    {
      id: 'invite', title: 'Invite a registered user',
      body: 'As an owner or admin, open **Members** and select **Invite member**. Choose email address or user ID, enter the registered account, review the role and send the invitation. Only the owner can invite an admin.\nUse **Pending invitations** to check expiry or select **Revoke invitation** from the row menu. Invitations expire after seven days. Send a new invitation if the old one expires.',
    },
    {
      id: 'join', title: 'Accept or decline an invitation',
      body: 'Sign in with the invited account. Open the notification bell and review the project name, role and expiry. Accept to open the project or confirm a decline. If an invitation link opens under another account, switch to the account the project manager invited.',
    },
    {
      id: 'change', title: 'Change or suspend access',
      body: 'Find the teammate in **Members** and open the row menu. Use **Change role** to review current and proposed permissions. Confirm the change. To pause access while retaining membership history, choose **Deactivate member**. Use **Reactivate member** to restore the role.',
    },
    {
      id: 'transfer', title: 'Transfer ownership',
      body: 'As the owner, locate an active admin in **Members**. If necessary, promote a team member to Admin first. Open the admin’s row menu, choose **Transfer ownership**, verify the recipient and confirm.',
      note: { kind: 'warning', text: 'You become an admin after the transfer. Only the new owner can manage admins or transfer ownership again.' },
    },
  ],
}

export const troubleshooting: Guide = {
  slug: 'troubleshooting', label: 'Troubleshooting', title: 'Troubleshoot common issues',
  summary: 'Start with the symptom you see. Check whether the problem happened during publication, routing or delivery.',
  sections: [
    {
      id: 'no-deliveries', title: 'Why was my event accepted with no deliveries?',
      body: 'Refresh **Events** and expand the matching event. Ask an owner or admin to check that the endpoint was active and subscribed to that exact type when you published. Check that the project matches your key. After fixing routing, send a new event when safe. An event with no deliveries has no delivery to replay.',
      related: 'subscriptions',
    },
    {
      id: 'authentication', title: 'Why does publishing return 401 or 403?',
      body: 'Confirm that the live key belongs to the project in the request and has not been revoked. A key prefix, test key, dashboard token or endpoint signing secret cannot authorize publishing. Check whether a rotated key’s one-hour grace period has ended.',
      related: 'api-keys',
    },
    {
      id: 'invalid-event', title: 'Why did I get 400 or 409?',
      body: 'Check for a nonempty event type of up to 100 characters, valid JSON and one `Idempotency-Key` header. For an idempotency conflict, compare the event type and payload with the original submission. Reuse a key only for an unchanged retry. For a project status conflict, ask an owner or admin to check **Project settings**.',
      related: 'publishing-events',
    },
    {
      id: 'connection', title: 'Why is my endpoint failing?',
      body: 'Open **Deliveries**, choose **Inspect** and expand the last attempt. A timeout or missing HTTP status can point to DNS, TLS or a slow receiver. Check that the public HTTPS address is reachable. If you see a redirect, register the final URL. For responses such as `429` or `503`, check the next retry time.',
      related: 'dead-letters',
    },
    {
      id: 'signature', title: 'Why does signature verification fail?',
      body: 'Check that the receiver uses the secret for the correct endpoint. Read the original request body before any JSON middleware changes whitespace or field order. Use the timestamp from the signature header in seconds and check the receiver’s clock.',
      related: 'publishing-events',
    },
    {
      id: 'missing-controls', title: 'Why can’t I see an action?',
      body: 'Check **Your role** in the project overview. API keys and subscription controls require an owner or admin. For replay, check that both the project and endpoint are active, your role permits replay and the delivery has a final eligible status. An expired session may require signing in again.',
      related: 'team',
    },
  ],
}
