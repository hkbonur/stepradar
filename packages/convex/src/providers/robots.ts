/**
 * Whether robots.txt lets every visitor (`User-agent: *`) read a path with
 * its query: a rule that starts with "/" disallows the paths it begins, `*`
 * standing for anything and `$` for the end; any other rule (`sort=`,
 * `search?q=`) disallows a path that holds it anywhere, the stricter of its
 * readings.
 */
export function robotsAllow(robots: string): (path: string) => boolean {
  const rules: string[] = []
  let forEveryone = false
  let inAgents = false
  for (const raw of robots.split('\n')) {
    const line = raw.replace(/#.*/, '').trim()
    const field = /^([a-z-]+)\s*:\s*(.*)$/i.exec(line)
    if (!field?.[1]) continue
    const [name, value = ''] = [field[1].toLowerCase(), field[2]?.trim()]
    if (name === 'user-agent') {
      // Several agents in a row share the rules that follow them.
      if (!inAgents) forEveryone = false
      inAgents = true
      if (value === '*') forEveryone = true
      continue
    }
    inAgents = false
    if (name === 'disallow' && forEveryone && value !== '') rules.push(value)
  }
  const matchers = rules.map((rule) => {
    if (!rule.startsWith('/')) return (path: string) => path.includes(rule)
    const end = rule.endsWith('$')
    const body = (end ? rule.slice(0, -1) : rule).replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*')
    const anchored = new RegExp(`^${body}${end ? '$' : ''}`)
    return (path: string) => anchored.test(path)
  })
  return (path) => !matchers.some((disallows) => disallows(path))
}
