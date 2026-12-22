import { CodeXml, Crown, Eye, Shield } from 'lucide-react'
import { roleLabel } from '../project-directory'

const roleIcons = new Map([
  ['Owner', <Crown />], ['Admin', <Shield />], ['Developer', <CodeXml />], ['ReadOnly', <Eye />],
])

export function ProjectRole({ role }: { role: string | null }) {
  return <>{role && roleIcons.get(role)}{roleLabel(role)}</>
}
