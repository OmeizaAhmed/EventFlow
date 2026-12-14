import { Form, Link, useActionData, useNavigation, useSearchParams } from 'react-router-dom'
import { accessAction, returnPath } from '../routes'
import { Button, Field } from '../components/Controls'
import { AccessLayout } from '../components/AccessLayout'

export default function Access({ registration = false }: { registration?: boolean }) {
  const result = useActionData<typeof accessAction>()
  const [params] = useSearchParams()
  const navigation = useNavigation()
  const target = returnPath(params.get('returnTo'))
  const query = '?returnTo=' + encodeURIComponent(target)
  const title = registration ? 'Create an account' : 'Sign in'
  return <AccessLayout title={title}>
    {target.startsWith('/invitations/accept') && <p>Use the email address that received the project invitation.</p>}
    {!registration && params.has('registered') && <p role="status">Account created. Sign in to continue.</p>}
    <Form className="form-stack" method="post">
      {registration && <><Field name="firstName" autoComplete="given-name" label="First name" required />
        <Field name="lastName" autoComplete="family-name" label="Last name" required /></>}
      <Field name="email" type="email" autoComplete="username" label="Email" required />
      <Field name="password" type="password" autoComplete={registration ? 'new-password' : 'current-password'}
        label="Password" required minLength={registration ? 8 : undefined}
        pattern={registration ? '(?=.*[A-Z])(?=.*[a-z])(?=.*[0-9])(?=.*[@$!%*?&]).{8,}' : undefined}
        hint={registration ? 'Use at least 8 characters with uppercase, lowercase, a number and a symbol such as ! or &.' : undefined} />
      {registration && <Field name="confirmation" type="password" autoComplete="new-password" label="Confirm password"
        error={result?.field === 'confirmation' ? result.error : undefined} required />}
      {result?.error && !result.field && <p role="alert" className="error-text">{result.error}</p>}
      <Button variant="primary" busy={navigation.state !== 'idle'} type="submit">{title}</Button>
    </Form>
    <Link to={(registration ? '/login' : '/register') + query}>{registration ? 'Back to sign in' : 'Create an account'}</Link>
  </AccessLayout>
}
