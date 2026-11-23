export const AGENT_ROLES = ['researcher', 'writer', 'analyst'] as const
export type AgentRole = (typeof AGENT_ROLES)[number]

export const AGENT_ROLE_LABELS: Record<AgentRole, string> = {
  researcher: 'Researcher',
  writer: 'Writer',
  analyst: 'Analyst',
}

export const JOB_STATUSES = ['queued', 'running', 'done', 'failed'] as const
export type JobStatus = (typeof JOB_STATUSES)[number]

/** Every unit of agent work. Every job runs on the backend; what only the operator's Chrome can do is a request (shared requests.ts, ADR 0009). */
export const JOB_KINDS = {
  poll_comments: { role: 'researcher' },
  import_history: { role: 'researcher' },
  learn_voice: { role: 'analyst' },
  // Replies (shared replies.ts): the listener's sweep and the writer's replies, each read by the judge. The operator posts each one.
  listen: { role: 'researcher' },
  web_search: { role: 'researcher' },
  write_replies: { role: 'writer' },
  // The match: which of the account's own items and comments came from which draft (docs/plan.md, slice 5).
  match: { role: 'analyst' },
} as const satisfies Record<string, { role: AgentRole }>

export type JobKind = keyof typeof JOB_KINDS

export const JOB_KIND_LIST = Object.keys(JOB_KINDS) as JobKind[]

export const JOB_KIND_LABELS: Record<JobKind, string> = {
  poll_comments: 'Read comments',
  import_history: 'Import history',
  learn_voice: 'Learn the voice',
  listen: 'Listen',
  web_search: 'Search the web',
  write_replies: 'Write replies',
  match: 'Match',
}
