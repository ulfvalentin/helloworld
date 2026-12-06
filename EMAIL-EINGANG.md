# Hersteller-Mails an Wheat Shield weiterleiten

Antworten von Herstellern oder Händlern zu Gluten werden an **bestaetigung@in.wheatshield.de** weitergeleitet.
Sie erscheinen in der App unter **E-Mail → Posteingang**. Die KI erkennt alle Produkte der Mail mit ihrer Aussage;
ein Nutzer prüft und speichert sie als Herstellerbestätigung.

- Alle Mails landen im Posteingang. Nutzer sehen unter „Deine E-Mails“ nur ihre eigenen (Weiterleitung von der Login-Adresse);
  Mails von Absendern ohne Konto sieht nur ein Admin, mit dem Hinweis „Absender ohne Konto“ (Migration `20261214000000_inbox_alle_mails.sql`).
- Admins sehen im Posteingang **alle** eingegangenen Mails, auch erledigte und verworfene (Anzeige „übernommen“ / „verworfen“).
- Anhänge (z. B. PDF-Zertifikate) werden aufgelistet, aber noch nicht ausgewertet.

## Einrichtung (einmalig)

1. **Supabase:** Im SQL-Editor `supabase/migrations/20261201000000_inbound_emails.sql` ausführen.
   Danach `select secret from private.inbound_config;` ausführen und den Wert kopieren.
2. **Resend:** Konto anlegen (kostenlos) → *Domains* → `in.wheatshield.de` hinzufügen und **Receiving** aktivieren.
   Resend zeigt einen **MX-Eintrag** an.
3. **DNS** (bei Vercel → Domains → wheatshield.de bzw. beim Domain-Anbieter): den MX-Eintrag für `in` genau so
   anlegen, wie Resend ihn anzeigt. Die übrigen Mail-Einträge von wheatshield.de bleiben unverändert.
4. **Resend → Webhooks:** neuen Webhook mit URL `https://www.wheatshield.de/api/inbound-email` und Ereignis
   `email.received` anlegen. Das angezeigte Signing Secret (`whsec_…`) kopieren.
5. **Resend → API Keys:** Schlüssel anlegen (Berechtigung *Full access* oder mindestens Lesen empfangener Mails).
6. **Vercel → Projekt „app“ → Settings → Environment Variables** (Production), danach neu deployen:
   - `RESEND_API_KEY` = API-Schlüssel aus Schritt 5
   - `RESEND_WEBHOOK_SECRET` = `whsec_…` aus Schritt 4
   - `INBOUND_EMAIL_SECRET` = Wert aus Schritt 1
   - optional `VITE_INBOUND_EMAIL`, falls eine andere Adresse angezeigt werden soll

Schlüssel gehören nur in Vercel, nie in den Code oder in Chats.

## Prüfen

Eine Hersteller-Mail von der eigenen Login-Adresse an bestaetigung@in.wheatshield.de weiterleiten. Nach wenigen
Sekunden steht sie in der App unter *E-Mail → Posteingang*. Kommt nichts an: in Resend unter *Webhooks* den
Zustellstatus und in Vercel die Logs von `/api/inbound-email` ansehen.
