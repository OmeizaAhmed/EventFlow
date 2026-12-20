export type PayloadLine = {
  depth: number
  key?: string
  value: string
  kind: 'string' | 'number' | 'literal' | 'bracket'
  comma: boolean
  end?: number
}

type PayloadView = { lines: PayloadLine[]; formatted: string } | { reason: string }
const large = { reason: 'Showing raw text because this payload is too large to highlight.' }

// Validate first, then format from the original tokens. Re-serializing the parsed
// object would round large numbers, re-order numeric keys and drop duplicate keys.
export function preparePayload(raw: string): PayloadView {
  if (raw.length > 1_000_000) return large
  try {
    JSON.parse(raw)
  } catch {
    return { reason: 'This payload is not valid JSON. Showing raw text.' }
  }

  const lines: PayloadLine[] = []
  const stack: number[] = []
  let key: string | undefined
  const tokens = /"(?:[^"\\]|\\.)*"|[^\s{}[\],:"]+|[{}[\],:]/g
  for (const match of raw.matchAll(tokens)) {
    const value = match[0]
    if (value === ':') {
      key = lines.pop()!.value
      continue
    }
    if (value === ',') {
      lines[lines.length - 1].comma = true
      continue
    }
    if (lines.length >= 5000 || stack.length > 128) return large
    if (value === '}' || value === ']') {
      const start = stack.pop()!
      if (start === lines.length - 1) {
        lines[start].value += value
        continue
      }
      lines[start].end = lines.length
    }
    const kind = value.startsWith('"') ? 'string' : /^[-0-9]/.test(value) ? 'number'
      : /^[tfn]/.test(value) ? 'literal' : 'bracket'
    lines.push({ key, value, kind, depth: stack.length, comma: false })
    key = undefined
    if (value === '{' || value === '[') stack.push(lines.length - 1)
  }
  const formatted = lines.map(line =>
    '  '.repeat(line.depth) + (line.key ? line.key + ': ' : '') + line.value + (line.comma ? ',' : '')
  ).join('\n')
  return { lines, formatted }
}
