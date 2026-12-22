import { isRouteErrorResponse, Link, useRevalidator, useRouteError } from 'react-router-dom'
import { ApiError } from '../api/client'
import { ErrorState } from './Feedback'
import { Button } from './Controls'
import { ThemeSwitcher } from './ThemeSwitcher'

export function RouteError() {
  const error = useRouteError()
  const status = error instanceof ApiError || isRouteErrorResponse(error) ? error.status : 0
  return <PageError status={status} />
}

export function PageError({ status }: { status: number }) {
  const retry = useRevalidator()
  const title = status === 403 ? 'Access restricted' : status === 404 ? 'Page unavailable' :
    status >= 500 ? 'Server unavailable' : 'Connection interrupted'
  return <main className="access-page"><header><Link to="/" className="wordmark">EventFlow</Link><ThemeSwitcher /></header>
    <ErrorState title={title}><p>{status === 403 ? 'Your project role does not allow access to this page.' :
      status === 404 ? 'Check the address or choose a project you can access.' : 'EventFlow could not load this page. Try again.'}</p>
      <div className="actions"><Link to="/projects">Projects</Link>
        {(!status || status >= 500) && <Button busy={retry.state !== 'idle'} onClick={() => void retry.revalidate()}>Try again</Button>}
      </div></ErrorState>
  </main>
}
