import { Activity, Inbox, KeyRound, LayoutDashboard, Plug, Settings, TriangleAlert, Users } from 'lucide-react'

export const destinations = [
  { group: 'Workspace', name: 'Overview', path: '', icon: LayoutDashboard },
  { group: 'Monitoring', name: 'Events', path: '/events', icon: Activity },
  { group: 'Monitoring', name: 'Deliveries', path: '/deliveries', icon: Inbox },
  { group: 'Monitoring', name: 'Dead letters', path: '/deliveries?status=DeadLetter', icon: TriangleAlert },
  { group: 'Configuration', name: 'Endpoints', path: '/endpoints', icon: Plug },
  { group: 'Configuration', name: 'API keys', path: '/api-keys', icon: KeyRound },
  { group: 'Administration', name: 'Members', path: '/members', icon: Users },
  { group: 'Administration', name: 'Project settings', path: '/settings', icon: Settings },
]
export const documentationUrl = 'https://github.com/OmeizaAhmed/EventFlow/blob/HEAD/README.md'
