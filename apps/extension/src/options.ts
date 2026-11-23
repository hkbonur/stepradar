import { DEFAULT_URL, loadSettings, saveConnection } from './settings'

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
  fields.status.textContent =
    settings.last === null
      ? 'No sweep yet: Stepradar hands out work every hour, or when you press Listen now.'
      : `${new Date(settings.last.at).toLocaleString()}: ${settings.last.outcome}`
}

form.addEventListener('submit', (event) => {
  event.preventDefault()
  void saveConnection({ url: url.value.trim(), token: token.value.trim() }).then(() => {
    status.textContent = 'Saved. The extension asks Stepradar for work every minute.'
  })
})

void show({ url, token, status })
