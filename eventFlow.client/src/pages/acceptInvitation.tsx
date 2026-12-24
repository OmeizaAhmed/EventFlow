import { Form, Link, useActionData, useLoaderData, useLocation, useNavigation } from 'react-router-dom'
import { invitationAction, invitationLoader } from '../routes'
import { AccessLayout } from '../components/AccessLayout'
import { Button } from '../components/Controls'
import { SignOut } from '../components/SignOut'

export default function AcceptInvitation() {
  const { invitation, invalid } = useLoaderData<typeof invitationLoader>()
  const location = useLocation()
  const navigation = useNavigation()
  const error = useActionData<typeof invitationAction>()
  return <AccessLayout title={invitation ? 'Join ' + invitation.projectName : 'Project invitation'}>
    {invalid ? <p>Open the invitation link from your email.</p> : <>
      {invitation ? <>
        <dl className="details"><dt>Role offered</dt><dd>{invitation.role}</dd><dt>Status</dt><dd>{invitation.status}</dd>
          <dt>Expires</dt><dd>{new Date(invitation.expiresAt).toLocaleString()}</dd></dl>
        {invitation.status === 'Pending' && (invitation.canAccept ?
          <Form method="post"><Button variant="primary" type="submit" busy={navigation.state !== 'idle'}>Accept invitation</Button></Form>
          : <p>Sign in with the invited account to accept.</p>)}
        {invitation.status === 'Accepted' && <p>Invitation accepted. <Link to={'/projects/' + invitation.projectId}>Open project</Link></p>}
        {invitation.status === 'Expired' && <p>This invitation expired. Ask a project manager for a new invitation.</p>}
        {invitation.status === 'Revoked' && <p>This invitation was revoked.</p>}
        {invitation.status === 'Declined' && <p>This invitation was declined. Ask a project manager for a new invitation.</p>}
      </> : <p>This invitation is unavailable for this account. Use the email address that received the invitation.</p>}
      {error && <p role="alert" className="error-text">{error}</p>}
      <SignOut switchAccount returnTo={location.pathname + location.search} />
    </>}
  </AccessLayout>
}
