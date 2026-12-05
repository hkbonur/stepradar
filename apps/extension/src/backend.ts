import { STEPRADAR_PROTOCOL, type AnswerBody, type ClaimResponse, type ExtensionCall } from '@stepradar/shared'

/** Where the operator's Stepradar answers, and the token its studio made (the options page keeps both). */
export interface Connection {
  url: string
  token: string
}

/** How long a call to the backend may take before it counts as unanswered, so a hung backend never holds the worker. */
const CALL_TIMEOUT_MS = 15_000

/** A call the backend answered with an error status (http.ts), with the backend's own words; a call it never answered throws Chrome's error instead. */
export class BackendRefusal extends Error {
  readonly status: number

  constructor(status: number, message: string) {
    super(message)
    this.status = status
  }
}

/** The backend's routes for the extension (packages/convex/src/http.ts); a refusal throws with the backend's own words. */
export function backend(connection: Connection) {
  const call = async (name: ExtensionCall, body: object): Promise<Response> => {
    const response = await fetch(`${connection.url.replace(/\/+$/, '')}/extension/${name}`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${connection.token}`,
        'X-Stepradar-Protocol': String(STEPRADAR_PROTOCOL),
      },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(CALL_TIMEOUT_MS),
    })
    if (!response.ok) throw new BackendRefusal(response.status, (await response.text()) || `Stepradar answered ${response.status}.`)
    return response
  }
  return {
    claim: async (): Promise<ClaimResponse['request']> => ((await (await call('claim', {})).json()) as ClaimResponse).request,
    answer: async (requestId: string, answer: AnswerBody): Promise<void> => {
      await call('answer', { requestId, answer })
    },
    fail: async (requestId: string, error: string): Promise<void> => {
      await call('fail', { requestId, error })
    },
  }
}
