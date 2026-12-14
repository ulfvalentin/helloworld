# Datenmodell (Supabase / PostgreSQL)

Stand: 14.12.2026, abgeleitet aus den Migrationen in `supabase/migrations/`. Durchgezogene Linien sind Fremdschlüssel,
gestrichelte Linien sind fachliche Beziehungen ohne Fremdschlüssel (die App ordnet sie über Namen, Marke oder Domain zu).

```mermaid
erDiagram
    AUTH_USERS {
        uuid id PK "Supabase-Konto (Tabelle auth.users)"
        text email
    }
    APP_ADMINS {
        text email PK "Admins; Abgleich mit AUTH_USERS über die E-Mail"
    }
    PRODUCTS {
        uuid id PK
        text barcode UK
        text name
        text brand
        text ingredients_text
        text label_text
        bool certified_label "Logo / Siegel (1b)"
        text certification_note
        text image_url
        text source_url "Website des Herstellers"
        text contact_domain
        text contact_email
        enum status "verified, renew, unknown, contains"
        text_arr status_reasons
        timestamptz info_updated_at "Tag der letzten Prüfung"
        timestamptz reviewed_at "Admin hat Neu-Hinweis gesehen"
        timestamptz released_at "Admin-Freigabe 1c/1d"
        uuid released_by FK
        uuid created_by FK
        timestamptz created_at
        timestamptz updated_at
    }
    MANUFACTURER_CONFIRMATIONS {
        uuid id PK
        uuid product_id FK
        date confirmed_at
        bool confirms_gluten_free "ja = Bestätigung, nein = Absage"
        text contact "Mail, Hersteller-Website oder Admin-Einstufung"
        text contact_name
        text contact_email
        text contact_domain
        text note "Grund, Quelle, Fundstelle"
        timestamptz approved_at
        uuid approved_by FK
        uuid created_by FK
        timestamptz created_at
    }
    SCANS {
        uuid id PK
        uuid product_id FK
        text ocr_text
        uuid created_by FK
        timestamptz created_at
    }
    PRODUCT_PHOTOS {
        uuid id PK
        uuid product_id FK
        text path UK "Datei im Speicher scan-photos"
        uuid created_by FK
        timestamptz created_at
    }
    PRODUCT_NOTES {
        uuid id PK
        uuid product_id FK
        uuid author_id FK
        text author_email
        text note
        text status "neu, erledigt"
        timestamptz seen_at
        timestamptz handled_at
        timestamptz created_at
    }
    WEBSITE_FINDINGS {
        uuid id PK
        uuid product_id FK
        text domain
        text page_url "Seite mit der Aussage"
        text statement
        text decision "bestaetigt, abgelehnt"
        uuid decided_by FK
        timestamptz decided_at
        uuid created_by FK
        timestamptz created_at
    }
    PRODUCT_STATUS_CHANGES {
        uuid id PK
        uuid product_id FK
        text old_status
        text new_status
        bool old_pending
        bool new_pending
        text kind "aenderung, pruefen"
        text reason
        uuid mail_id FK
        text summary "Zusammenfassung der Regeln"
        timestamptz created_at
        timestamptz seen_at
    }
    INBOUND_EMAILS {
        uuid id PK
        text resend_id UK
        timestamptz received_at
        uuid forwarded_by FK "leer bei Absender ohne Konto"
        text forwarded_by_email
        text subject
        text body
        jsonb attachments
        jsonb authentication
        text status "neu, erledigt, verworfen"
        timestamptz opened_at
        timestamptz handled_at
        uuid handled_by FK
        timestamptz created_at
    }
    MANUFACTURER_RULES {
        uuid id PK
        text manufacturer
        text domain
        text rule "spuren_ausgewiesen, sortiment_glutenfrei"
        text verdict "yes = glutenfrei, no = nicht glutenfrei"
        text scope "Gruppe, z. B. Monogewürze"
        text_arr scope_terms "Wörter im Produktnamen"
        text_arr exclude_terms "Ausnahmen"
        text ingredient_kind "mono, mischung"
        text quote
        text source_url
        date confirmed_at "Datum der Mail, 6 Monate gültig"
        uuid created_by FK
        timestamptz created_at
    }
    COIN_EVENTS {
        bigint id PK
        uuid user_id FK
        int amount
        text reason "scan, email"
        text ref "Produkt-ID oder Mail-ID"
        timestamptz created_at
    }
    USAGE_EVENTS {
        bigint id PK
        uuid user_id FK
        text event
        jsonb props
        timestamptz created_at
    }

    AUTH_USERS ||--o{ PRODUCTS : "legt an"
    AUTH_USERS ||--o{ SCANS : "scannt"
    AUTH_USERS ||--o{ PRODUCT_NOTES : "schreibt"
    AUTH_USERS ||--o{ INBOUND_EMAILS : "leitet weiter"
    AUTH_USERS ||--o{ COIN_EVENTS : "verdient"
    AUTH_USERS ||--o{ USAGE_EVENTS : "löst aus"
    AUTH_USERS ||--o{ MANUFACTURER_RULES : "legt an"
    APP_ADMINS }o..o{ AUTH_USERS : "gleiche E-Mail"

    PRODUCTS ||--o{ MANUFACTURER_CONFIRMATIONS : "hat"
    PRODUCTS ||--o{ SCANS : "wurde gescannt"
    PRODUCTS ||--o{ PRODUCT_PHOTOS : "hat Fotos"
    PRODUCTS ||--o{ PRODUCT_NOTES : "hat Anmerkungen"
    PRODUCTS ||--o{ WEBSITE_FINDINGS : "hat Fundstellen"
    PRODUCTS ||--o{ PRODUCT_STATUS_CHANGES : "Einstufung geändert"
    INBOUND_EMAILS ||--o{ PRODUCT_STATUS_CHANGES : "Regeln aus Mail"

    MANUFACTURER_RULES }o..o{ PRODUCTS : "gilt für (Marke oder Domain)"
    COIN_EVENTS }o..o| PRODUCTS : "ref bei scan"
    COIN_EVENTS }o..o| INBOUND_EMAILS : "ref bei email"
```

## Wie die Einstufung entsteht

Die Einstufung eines Produkts (`PRODUCTS.status`) wird nicht allein gespeichert, sondern bei jedem Laden aus diesen Daten
berechnet (siehe `REGELWERK.md`): Zutatenliste und Spurenhinweise des Produkts, `MANUFACTURER_CONFIRMATIONS`, das Logo
(`certified_label`), `MANUFACTURER_RULES` des Herstellers, die Freigabe (`released_at`) und das Datum der letzten Prüfung
(`info_updated_at`). Der gespeicherte Wert dient Abfragen in der Datenbank. Änderungen nach neuen Regeln stehen in
`PRODUCT_STATUS_CHANGES`.

## Hinweise

- **Rechte (Row Level Security):** Nutzer lesen alle Produkte, Bestätigungen, Fotos und Regeln, ändern aber nur eigene
  Anmerkungen. Produkte, Bestätigungen und Regeln ändern nur Admins (`app_admins`); eine Ausnahme sind Aussagen von Hersteller-Websites.
  Nutzer sehen von `INBOUND_EMAILS` nur ihre eigenen Mails, Admins alle. `USAGE_EVENTS`, `WEBSITE_FINDINGS`-Bewertungen und
  `PRODUCT_STATUS_CHANGES` sind für Admins.
- **Coins** vergibt nur die Datenbank (Trigger auf `PRODUCTS` und `INBOUND_EMAILS`); `COIN_EVENTS` ist je Nutzer, Grund und Referenz einmalig.
- **Nicht dargestellt:** die Ansichten `products_current` und `confirmations_due`, das Geheimnis für den Mail-Eingang
  (`private.inbound_config`) und der Speicherbereich `scan-photos` (Dateien zu `PRODUCT_PHOTOS.path`).
- Der Enum `gluten_status` enthält noch die alten Werte `unverified_gluten_free`, `may_contain_gluten` und `no_gluten_detected`;
  die App benutzt nur noch `verified_gluten_free`, `renew_gluten_free`, `unknown` und `contains_gluten`.
