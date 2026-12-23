import { useFetcher } from 'react-router-dom'
import { LogOut } from 'lucide-react'
import { Button } from './Controls'

export function SignOut({ returnTo, switchAccount }: { returnTo?: string; switchAccount?: boolean }) {
  const fetcher = useFetcher<string>()
  return <fetcher.Form method="post" action="/logout">
    <input type="hidden" name="returnTo" value={returnTo ?? '/projects'} />
    <Button type="submit" busy={fetcher.state !== 'idle'}>
      {switchAccount ? 'Use another account' : <><LogOut />Sign out</>}
    </Button>
    {fetcher.data && <p className="error-text" role="alert">{fetcher.data}</p>}
  </fetcher.Form>
}
