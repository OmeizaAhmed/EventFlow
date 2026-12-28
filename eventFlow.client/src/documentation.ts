import { destinations } from './components/navigation.ts'
import { validId } from './delivery-history.ts'
import { canManageSetup } from './overview-model.ts'
import { roles } from './project-directory.ts'

export type GuideSection = {
  id: string
  title: string
  body: string
  related?: string
  example?: { language: 'JSON' | 'JavaScript', code: string }
  note?: { kind: 'info' | 'tip' | 'warning', text: string }
  illustration?: { file: 'attempt' | 'publish', alt: string, caption: string }
}

export type Guide = {
  slug: string
  label: string
  title: string
  summary: string
  diagram?: boolean
  numbered?: boolean
  sections: GuideSection[]
  shortcut?: typeof destinations[number]['name']
}

export function projectContext(value: string | null) {
  return value && validId(value) ? value.toLowerCase() : undefined
}

export function docsPath(slug: string, projectId?: string, section?: string) {
  const project = projectContext(projectId ?? null)
  return '/docs' + (slug ? '/' + slug : '') + (project ? '?project=' + project : '') + (section ? '#' + section : '')
}

export function guideShortcut(topic: Guide, role: string | null) {
  if (!topic.shortcut || !role || !roles.includes(role)) return
  if (topic.shortcut === 'API keys' && !canManageSetup(role)) return
  return destinations.find(item => item.name === topic.shortcut)
}

const plainText = (text: string) => text.replace(/\*\*|`/g, '')

export function indexGuides(guides: Guide[]) {
  return guides.flatMap(guide => {
    const title = (guide.label + ' ' + guide.title).toLowerCase()
    return [
      { guide, title, section: undefined, text: guide.summary.toLowerCase() },
      ...guide.sections.map(section => ({
        guide, title, section,
        text: plainText([section.body, section.note?.text, section.example?.code, section.illustration?.caption]
          .join(' ')).toLowerCase(),
      })),
    ]
  })
}

export function searchGuides(index: ReturnType<typeof indexGuides>, query: string) {
  const phrase = query.trim().toLowerCase()
  if (!phrase) return index.filter(row => !row.section)
  const words = phrase.split(/\s+/)
  return index.flatMap(row => {
    const heading = row.section?.title.toLowerCase() ?? row.title
    const text = heading + ' ' + row.text
    // A matching title should return the article once, without every unrelated section.
    if (!words.every(word => text.includes(word) || row.title.includes(word)) ||
        (row.section && !words.some(word => text.includes(word)))) return []
    const rank = heading.includes(phrase) ? 0 : words.every(word => heading.includes(word)) ? 1
      : text.includes(phrase) ? 2 : 3
    return [{ ...row, rank }]
  }).sort((a, b) => a.rank - b.rank)
}
