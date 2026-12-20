import { createBrowserRouter, redirect, RouterProvider } from 'react-router-dom'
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
import Monitoring from './pages/Monitoring'
import { overviewLoader, eventsLoader, eventDetailsLoader, deliveriesLoader, deliveryDetailsLoader } from './overview-loaders'
import { hasSessionHint } from './api/client'
import { accessAction, createProjectAction, invitationAction, invitationLoader, logoutAction, workspaceLoader } from './routes'

const router = createBrowserRouter([{ errorElement: <RouteError />, hydrateFallbackElement: <Skeleton />, children: [
  { index: true, loader: () => redirect(hasSessionHint() ? '/projects' : '/login') },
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
  { path: 'projects/:projectId', element: <Workspace />, loader: workspaceLoader, children: [
    { id: 'overview', index: true, element: <ProjectOverview />, loader: overviewLoader },
    { id: 'events', path: 'events', element: <Events />, loader: eventsLoader },
    { id: 'event-details', path: 'events/:eventId', element: <EventDetails />, loader: eventDetailsLoader },
    { id: 'deliveries', path: 'deliveries', element: <Deliveries />, loader: deliveriesLoader },
    { path: 'deliveries/:deliveryId', element: <Monitoring />, loader: deliveryDetailsLoader },
    ...['api-keys','endpoints','members','settings'].map(path => ({ path, element: null })),
  ] },
] }])

export default function App() {
  return <ToastProvider><RouterProvider router={router} /></ToastProvider>
}
