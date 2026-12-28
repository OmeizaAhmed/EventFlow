import { gettingStarted } from './getting-started.ts'
import { configuration } from './configuration.ts'
import { monitoring } from './monitoring.ts'
import { integration } from './integration.ts'
import { team, troubleshooting } from './resources.ts'
import { indexGuides } from '../../documentation.ts'

export const topicGroups = [
  { title: 'Getting started', articles: gettingStarted },
  { title: 'Configuration', articles: configuration },
  { title: 'Monitoring', articles: monitoring },
  { title: 'Resources', articles: [team, integration, troubleshooting] },
]

export const guides = topicGroups.flatMap(group => group.articles)
export const guideIndex = indexGuides(guides)

export function findGuide(slug: string) {
  return guides.find(guide => guide.slug === (slug || 'quickstart'))
}
