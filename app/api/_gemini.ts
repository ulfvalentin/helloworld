// Gemeinsamer Gemini-Aufruf der Vercel-Funktionen (Dateien mit „_“ werden nicht als eigene Route ausgeliefert).

/** JSON-Schema → Gemini-Schema (Typen in Großbuchstaben, ohne additionalProperties). */
export function geminiSchema(schema: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = { type: String(schema.type).toUpperCase() }
  if (schema.description) out.description = schema.description
  if (schema.enum) out.enum = schema.enum
  if (schema.properties)
    out.properties = Object.fromEntries(
      Object.entries(schema.properties as Record<string, Record<string, unknown>>).map(([k, v]) => [k, geminiSchema(v)]),
    )
  if (schema.items) out.items = geminiSchema(schema.items as Record<string, unknown>)
  if (schema.required) out.required = schema.required
  return out
}

// Mehrere Modelle nacheinander: Jedes hat im kostenlosen Kontingent eigene Tageslimits, und Modellnamen ändern sich.
export const GEMINI_MODELS = () =>
  [
    ...new Set(
      [process.env.GEMINI_MODEL, 'gemini-flash-latest', 'gemini-flash-lite-latest', 'gemini-2.5-flash', 'gemini-2.5-flash-lite'].filter(
        (m): m is string => Boolean(m),
      ),
    ),
  ]

export type GeminiOutcome<T> = { ok: true; value: T; model: string } | { ok: false; status: number; error: string }

/**
 * Fragt Gemini nach strukturiertem JSON. Probiert die Modelle der Reihe nach (404 unbekannt, 429 Kontingent,
 * 400/5xx, Zeitüberschreitung oder ungültige Antwort → nächstes Modell); ein abgelehnter Schlüssel bricht ab.
 */
export async function geminiJson<T>(opts: {
  apiKey: string
  system: string
  parts: Record<string, unknown>[]
  schema: Record<string, unknown>
  isValid: (v: unknown) => v is T
  timeoutMs?: number
}): Promise<GeminiOutcome<T>> {
  const request = {
    systemInstruction: { parts: [{ text: opts.system }] },
    contents: [{ role: 'user', parts: opts.parts }],
    generationConfig: { temperature: 0, responseMimeType: 'application/json', responseSchema: geminiSchema(opts.schema) },
  }
  let last: GeminiOutcome<T> = { ok: false, status: 503, error: 'Kein passendes Gemini-Modell gefunden (GEMINI_MODEL prüfen)' }
  for (const model of GEMINI_MODELS()) {
    const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-goog-api-key': opts.apiKey },
      body: JSON.stringify(request),
      signal: AbortSignal.timeout(opts.timeoutMs ?? 45000),
    }).catch((e: unknown) => {
      console.error(`Gemini ${model}: keine Antwort`, e)
      return null
    })
    if (!res) {
      last = { ok: false, status: 502, error: `Gemini (${model}) hat nicht rechtzeitig geantwortet` }
      continue
    }
    if (!res.ok) {
      const detail = ((await res.json().catch(() => null)) as { error?: { message?: string } } | null)?.error?.message ?? ''
      console.error(`Gemini ${model}: ${res.status} ${detail}`)
      if (res.status === 401 || res.status === 403)
        return { ok: false, status: 503, error: `Gemini-Schlüssel abgelehnt (${res.status}: ${detail.slice(0, 120)})` }
      last = {
        ok: false,
        status: res.status === 429 ? 429 : 502,
        error: `Gemini (${model}): ${res.status === 429 ? 'kostenloses Kontingent erschöpft' : `Fehler ${res.status}`}${detail ? ` – ${detail.slice(0, 120)}` : ''}`,
      }
      continue
    }
    const data = (await res.json().catch(() => null)) as {
      candidates?: { content?: { parts?: { text?: string }[] }; finishReason?: string }[]
    } | null
    const text = data?.candidates?.[0]?.content?.parts?.map((p) => p.text ?? '').join('')
    let value: unknown = null
    try {
      value = text ? JSON.parse(text) : null
    } catch {
      value = null
    }
    if (!opts.isValid(value)) {
      console.error(`Gemini ${model}: unerwartete Antwort`, data?.candidates?.[0]?.finishReason, text?.slice(0, 300))
      last = { ok: false, status: 502, error: `Gemini (${model}): unerwartete Antwort (${data?.candidates?.[0]?.finishReason ?? 'leer'})` }
      continue
    }
    return { ok: true, value, model }
  }
  return last
}
