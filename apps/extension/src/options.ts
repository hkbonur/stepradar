import { DEFAULT_URL, loadSettings, saveConnection, type Settings } from './settings'

/** The options page: where Stepradar answers, its token, and how the last sweep went. */

const form = document.querySelector<HTMLFormElement>('#form')
const url = document.querySelector<HTMLInputElement>('#url')
const token = document.querySelector<HTMLInputElement>('#token')
const status = document.querySelector<HTMLParagraphElement>('#status')
if (!form || !url || !token || !status) throw new Error('the options page is missing a field')

async function show(fields: { url: HTMLInputElement; token: HTMLInputElement; status: HTMLParagraphElement }): Promise<void> {
  const settings = await loadSettings()
  fields.url.value = settings.connection?.url ?? DEFAULT_URL
  fields.token.value = settings.connection?.token ?? ''
  fields.status.textContent = statusLine(settings)
}

/** How the extension stands: not connected until a token is saved, then how the last sweep went. */
function statusLine(settings: Settings): string {
  if (settings.connection === null)
    return 'Not connected: paste the token from the studio’s Settings and Save. Until then the extension does nothing.'
  if (settings.last === null) return 'No sweep yet: Stepradar hands out work every hour, or when you press Listen now.'
  return `${new Date(settings.last.at).toLocaleString()}: ${settings.last.outcome}`
}

const failed = (what: string) => (error: unknown) => {
  status.textContent = `${what}: ${error instanceof Error ? error.message : String(error)}`
}

form.addEventListener('submit', (event) => {
  event.preventDefault()
  saveConnection({ url: url.value.trim(), token: token.value.trim() }).then(() => {
    status.textContent = 'Saved. The extension asks Stepradar for work every minute.'
  }, failed('Could not save'))
})

show({ url, token, status }).catch(failed('Could not read the saved settings'))
