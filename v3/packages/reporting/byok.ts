export const providers = {
  openai: { name: 'OpenAI', url: 'https://api.openai.com/v1/chat/completions' },
  mistral: { name: 'Mistral', url: 'https://api.mistral.ai/v1/chat/completions' },
  gemini: {
    name: 'Google Gemini',
    url: 'https://generativelanguage.googleapis.com/v1beta/openai/chat/completions',
  },
  claude: { name: 'Anthropic Claude', url: 'https://api.anthropic.com/v1/messages' },
} as const
export type Provider = keyof typeof providers
export type Connection = { provider: Provider; model: string; token: string }
export type Summary = {
  title: string
  scope: string
  facts: { label: string; value: number; unit: string }[]
}

export const workerPolicy =
  "default-src 'none'; base-uri 'none'; frame-ancestors 'none'; connect-src " +
  Object.values(providers)
    .map((p) => p.url)
    .join(' ')
export const byokWorker = /^\/?assets\/byok-worker-[a-zA-Z0-9_-]+\.js$/
export const instruction =
  'Erkläre die Kennzahlen knapp auf Deutsch in höchstens drei Sätzen. Beträge in EUR-Cent durch 100 teilen. Nutze nur diese Werte. Erfinde keine Ursachen oder Trends. Keine Steuer- oder Rechtsberatung.'
export function summaryText({ title, scope, facts }: Summary) {
  return JSON.stringify({
    title,
    scope,
    facts: facts.map(({ label, value, unit }) => ({ label, value, unit })),
  })
}
export function validConnection(c: Connection) {
  return (
    !!c &&
    Object.hasOwn(providers, c.provider) &&
    typeof c.model === 'string' &&
    /^[a-zA-Z0-9._/-]{1,120}$/.test(c.model) &&
    typeof c.token === 'string' &&
    /^[!-~]{1,2048}$/.test(c.token)
  )
}

export async function explainDirect(
  c: Connection,
  report: Summary,
  send: typeof fetch = fetch
): Promise<string> {
  if (!validConnection(c)) throw Error('Verbindung prüfen.')
  const claude = c.provider === 'claude'
  const headers: Record<string, string> = { 'Content-Type': 'application/json' }
  if (claude) {
    headers['x-api-key'] = c.token
    headers['anthropic-version'] = '2023-06-01'
    headers['anthropic-dangerous-direct-browser-access'] = 'true'
  } else headers.Authorization = 'Bearer ' + c.token
  const user = { role: 'user', content: summaryText(report) }
  const response = await send(providers[c.provider].url, {
    method: 'POST',
    headers,
    credentials: 'omit',
    referrerPolicy: 'no-referrer',
    redirect: 'error',
    cache: 'no-store',
    signal: AbortSignal.timeout(30000),
    body: JSON.stringify(
      claude
        ? { model: c.model, max_tokens: 600, system: instruction, messages: [user] }
        : { model: c.model, messages: [{ role: 'system', content: instruction }, user] }
    ),
  })
  if (!response.ok) throw Error(String(response.status))
  const result = await response.json()
  const value = claude ? result?.content?.[0]?.text : result?.choices?.[0]?.message?.content
  if (typeof value !== 'string' || !value.trim() || value.length > 6000 || value.includes(c.token))
    throw Error('response')
  return value.trim()
}
