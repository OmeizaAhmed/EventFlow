import { Activity, Box, CircleAlert, KeyRound, LayoutDashboard, Send, Settings, Users, Webhook } from 'lucide-react'

export const destinations = [
  { group: 'Workspace', name: 'Overview', path: '', icon: LayoutDashboard },
  { group: 'Monitoring', name: 'Events', path: '/events', icon: Activity },
  { group: 'Monitoring', name: 'Deliveries', path: '/deliveries', icon: Send },
  { group: 'Monitoring', name: 'Dead letters', path: '/deliveries?status=DeadLetter', icon: CircleAlert },
  { group: 'Configuration', name: 'Endpoints', path: '/endpoints', icon: Webhook },
  { group: 'Configuration', name: 'API keys', path: '/api-keys', icon: KeyRound },
  { group: 'Administration', name: 'Members', path: '/members', icon: Users },
  { group: 'Administration', name: 'Project settings', path: '/settings', icon: Settings },
]
export const projectsLink = { group: 'Workspace', name: 'Projects', path: '/projects', icon: Box }
