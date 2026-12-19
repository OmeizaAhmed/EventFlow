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
  return <AccessLayout title={title} split>
    {target.startsWith('/invitations/accept') && <p>Use the email address that received the project invitation.</p>}
    {!registration && params.has('registered') && <p role="status">Account created. Sign in to continue.</p>}
    <Form className="form-stack" method="post">
      {registration && <div className="auth-names">
        <Field name="firstName" autoComplete="given-name" label="First name" required />
        <Field name="lastName" autoComplete="family-name" label="Last name" required />
      </div>}
      <Field name="email" type="email" autoComplete="username" label="Email" placeholder="you@example.com" required />
      <Field name="password" type="password" autoComplete={registration ? 'new-password' : 'current-password'}
        label="Password" required minLength={registration ? 8 : undefined}
        pattern={registration ? '(?=.*[A-Z])(?=.*[a-z])(?=.*[0-9])(?=.*[@$!%*?&]).{8,}' : undefined}
        hint={registration ? 'Use at least 8 characters, including uppercase and lowercase letters, a number and a symbol.' : undefined} />
      {registration && <Field name="confirmation" type="password" autoComplete="new-password" label="Confirm password"
        error={result?.field === 'confirmation' ? result.error : undefined} required />}
      {result?.error && !result.field && <p role="alert" className="error-text">{result.error}</p>}
      <Button variant="primary" busy={navigation.state !== 'idle'} type="submit">
        {registration ? 'Create account' : 'Sign in'}
      </Button>
    </Form>
    <p className="auth-switch">
      {registration ? 'Already have an account? ' : 'New to EventFlow? '}
      <Link to={(registration ? '/login' : '/register') + query}>{registration ? 'Sign in' : 'Create an account'}</Link>
    </p>
  </AccessLayout>
}
