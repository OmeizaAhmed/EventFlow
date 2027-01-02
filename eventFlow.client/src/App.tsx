import { createBrowserRouter, redirect, RouterProvider } from 'react-router-dom'
import type { ShouldRevalidateFunction } from 'react-router-dom'
import { Skeleton } from './components/Feedback'
import { RouteError } from './components/RouteError'
import { ToastProvider } from './components/ToastProvider'
import Access from './pages/Access'
import AcceptInvitation from './pages/acceptInvitation'
import Projects from './pages/Projects'
import Workspace from './pages/Workspace'
import ProjectOverview from './pages/ProjectOverview'
import Events from './pages/Events'
import EventDetails from './pages/EventDetails'
import Deliveries from './pages/Deliveries'
import { batchLoader, historyLoader } from './replay-loaders'
import './recovery.css'
import DeliveryDetails from './pages/DeliveryDetails'
import ProjectSettings from './pages/ProjectSettings'
import Members from './pages/Members'
import ApiKeys from './pages/ApiKeys'
import Endpoints from './pages/Endpoints'
import EndpointDetails from './pages/EndpointDetails'
import { membersLoader, overviewLoader, eventsLoader, eventDetailsLoader, deliveriesLoader, deliveryDetailsLoader, endpointsLoader, endpointDetailsLoader, replayAction } from './overview-loaders'
import { hasSessionHint } from './api/client'
import { accessAction, createProjectAction, invitationAction, invitationLoader, logoutAction, workspaceLoader } from './routes'

// These directories filter and sort the complete list locally.
const revalidateWorkspace: ShouldRevalidateFunction = ({ currentUrl, nextUrl, formMethod, defaultShouldRevalidate }) =>
  !formMethod && currentUrl.pathname === nextUrl.pathname && /\/(endpoints|api-keys|members)\/?$/.test(currentUrl.pathname) &&
  currentUrl.search !== nextUrl.search ? false : defaultShouldRevalidate

const router = createBrowserRouter([{ errorElement: <RouteError />, hydrateFallbackElement: <Skeleton />, children: [
  {
    index: true, loader: () => hasSessionHint() ? redirect('/projects') : null,
    lazy: () => import('./pages/landing'),
  },
  { path: 'docs/*', lazy: () => import('./pages/Documentation') },
  { path: 'login', element: <Access key="login" />, action: accessAction },
  { path: 'register', element: <Access key="register" registration />, action: accessAction },
  { path: 'logout', action: logoutAction, loader: () => redirect('/login') },
  { path: 'invitations/accept', element: <AcceptInvitation />, loader: invitationLoader, action: invitationAction },
  {
    path: 'projects', element: <Projects />, loader: workspaceLoader, action: createProjectAction,
    // All directory filters operate on the complete list already loaded.
    shouldRevalidate: ({ currentUrl, nextUrl, formMethod, defaultShouldRevalidate }) =>
      !formMethod && currentUrl.search !== nextUrl.search ? false : defaultShouldRevalidate,
  },
  { id: 'workspace', path: 'projects/:projectId', element: <Workspace />, loader: workspaceLoader,
    // Refresh the project role and status when entering settings from a cached workspace.
    shouldRevalidate: args => /\/settings\/?$/.test(args.nextUrl.pathname) || revalidateWorkspace(args),
    children: [
      { id: 'overview', index: true, element: <ProjectOverview />, loader: overviewLoader },
      { id: 'events', path: 'events', element: <Events />, loader: eventsLoader },
      { id: 'event-details', path: 'events/:eventId', element: <EventDetails />, loader: eventDetailsLoader },
      { id: 'deliveries', path: 'deliveries', element: <Deliveries />, loader: deliveriesLoader },
      { path: 'dead-letters/replays', lazy: () => import('./pages/ReplayHistory'), loader: historyLoader },
      { path: 'dead-letters/replays/:batchId', lazy: () => import('./pages/ReplayBatch'), loader: batchLoader },
      { id: 'delivery-details', path: 'deliveries/:deliveryId', element: <DeliveryDetails />,
        loader: deliveryDetailsLoader, action: replayAction },
      { id: 'endpoints', path: 'endpoints', element: <Endpoints />, loader: endpointsLoader,
        shouldRevalidate: revalidateWorkspace },
      { id: 'endpoint-details', path: 'endpoints/:endpointId', element: <EndpointDetails />, loader: endpointDetailsLoader },
      { id: 'api-keys', path: 'api-keys', element: <ApiKeys /> },
      { id: 'members', path: 'members', element: <Members />, loader: membersLoader,
        shouldRevalidate: revalidateWorkspace },
      { id: 'settings', path: 'settings', element: <ProjectSettings /> },
    ],
  },
] }])

export default function App() {
  return <ToastProvider><RouterProvider router={router} /></ToastProvider>
}
