import { z } from 'zod'
import { check } from '../../packages/core/schema.ts'
import { answer } from '../../packages/reporting/assistant.ts'
export function modelConfig(env: NodeJS.ProcessEnv = process.env) {
  if (!env.OB_AI_URL) return
  const url = new URL(env.OB_AI_URL)
  check(
    !url.username &&
      !url.password &&
      !url.search &&
      !url.hash &&
      (url.protocol === 'https:' ||
        (url.protocol === 'http:' && ['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname))),
    'Modell-URL prüfen'
  )
  const model = z.string().trim().min(1).max(100).parse(env.OB_AI_MODEL)
  const tenant = z.string().min(1).parse(env.OB_AI_TENANT)
  return { url, model, tenant, token: env.OB_AI_TOKEN, label: model + ' · ' + url.host }
}
type Config = NonNullable<ReturnType<typeof modelConfig>>
export async function explain(
  config: Config,
  analysis: ReturnType<typeof answer>,
  send: typeof fetch = fetch
) {
  check(analysis.topic !== 'unknown', 'Frage prüfen')
  const { title, scope, facts } = analysis
  const response = await send(config.url, {
    method: 'POST',
    redirect: 'error',
    signal: AbortSignal.timeout(25000),
    headers: {
      'Content-Type': 'application/json',
      ...(config.token ? { Authorization: 'Bearer ' + config.token } : {}),
    },
    body: JSON.stringify({
      model: config.model,
      messages: [
        {
          role: 'system',
          content:
            'Erkläre die Kennzahlen für die Geschäftsführung knapp auf Deutsch. Beträge in EUR-Cent durch 100 teilen. Verwende nur die vorliegenden Zahlen. Erfinde keine Ursachen oder Trends. Gib keine Steuer- oder Rechtsberatung. Maximal drei Sätze als Klartext.',
        },
        { role: 'user', content: JSON.stringify({ title, scope, facts }) },
      ],
    }),
  })
  check(response.ok, 'Modell nicht verfügbar')
  const parsed = z
    .object({
      choices: z
        .array(z.object({ message: z.object({ content: z.string().trim().min(1).max(6000) }) }))
        .min(1),
    })
    .parse(await response.json())
  return parsed.choices[0].message.content
}
