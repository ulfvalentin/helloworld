import { afterEach, describe, expect, it, vi } from 'vitest'
import handler, { isValidEmailReading } from './read-email'

afterEach(() => {
  vi.unstubAllGlobals()
  delete process.env.GEMINI_API_KEY
})

describe('read-email', () => {
  it('prüft die Form der KI-Antwort', () => {
    expect(isValidEmailReading({ products: [{ name: 'A', verdict: 'yes' }] })).toBe(true)
    expect(isValidEmailReading({ products: [{ name: 'A', verdict: 'vielleicht' }] })).toBe(false)
    expect(isValidEmailReading({})).toBe(false)
  })
  it('meldet 503 ohne Schlüssel und 401 ohne Anmeldung', async () => {
    const req = () => new Request('https://x.test/api/read-email', { method: 'POST', body: '{"text":"x"}' })
    expect((await handler.fetch(req())).status).toBe(503)
    process.env.GEMINI_API_KEY = 'k'
    expect((await handler.fetch(req())).status).toBe(401)
  })
})
