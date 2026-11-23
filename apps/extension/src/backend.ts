import { EXTENSION_PROTOCOL, type ClaimResponse, type ExtensionCall, type RedditPost } from '@stepradar/shared'

/** Where the operator's Stepradar answers, and the token its studio made (the options page keeps both). */
export interface Connection {
  url: string
  token: string
}

/** The backend's routes for the extension (packages/convex/src/http.ts); a refusal throws with the backend's own words. */
export function backend(connection: Connection) {
  const call = async (name: ExtensionCall, body: object): Promise<Response> => {
    const response = await fetch(`${connection.url.replace(/\/+$/, '')}/extension/${name}`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${connection.token}`,
        'X-Stepradar-Protocol': String(EXTENSION_PROTOCOL),
      },
      body: JSON.stringify(body),
    })
    if (!response.ok) throw new Error((await response.text()) || `Stepradar answered ${response.status}.`)
    return response
  }
  return {
    claim: async (): Promise<ClaimResponse['request']> => ((await (await call('claim', {})).json()) as ClaimResponse).request,
    answer: async (requestId: string, answer: { posts: RedditPost[]; rules: string | null }): Promise<void> => {
      await call('answer', { requestId, answer })
    },
    fail: async (requestId: string, error: string): Promise<void> => {
      await call('fail', { requestId, error })
    },
  }
}
