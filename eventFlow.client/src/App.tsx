import { createBrowserRouter, redirect, RouterProvider } from 'react-router-dom'
import { Skeleton } from './components/Feedback'
import { RouteError } from './components/RouteError'
import { ToastProvider } from './components/ToastProvider'
import Access from './pages/Access'
import AcceptInvitation from './pages/acceptInvitation'
import Workspace from './pages/Workspace'
import { accessAction, invitationAction, invitationLoader, logoutAction, workspaceLoader } from './routes'

const router = createBrowserRouter([{ errorElement: <RouteError />, hydrateFallbackElement: <Skeleton />, children: [
  { index: true, loader: () => redirect('/projects') },
  { path: 'login', element: <Access key="login" />, action: accessAction },
  { path: 'register', element: <Access key="register" registration />, action: accessAction },
  { path: 'logout', action: logoutAction, loader: () => redirect('/login') },
  { path: 'invitations/accept', element: <AcceptInvitation />, loader: invitationLoader, action: invitationAction },
  { path: 'projects', element: <Workspace />, loader: workspaceLoader },
  { path: 'projects/:projectId/*', element: <Workspace />, loader: workspaceLoader },
] }])

export default function App() {
  return <ToastProvider><RouterProvider router={router} /></ToastProvider>
}
