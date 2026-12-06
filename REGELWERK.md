# Regelwerk: Einstufung, Prüfabfolge, Freigabe

Stand: 6.12.2026, **umgesetzt** in `app/src/lib/classify.ts`. Teil A ist das Regelwerk, so wie es Ulf Valentin vorgegeben hat.
Teil B hält die Entscheidungen fest, die bei der Umsetzung getroffen wurden. Änderungen am Regelwerk zuerst hier eintragen.

---

## Teil A: Soll-Regelwerk (Vorgabe)

### Die vier Stufen

| Stufe | Name | Farbe |
|---|---|---|
| 1 | **Sicher glutenfrei** | grün |
| 2 | **Glutenfrei – bitte erneuern** | orange |
| 3 | **Nicht sicher bewertbar** | blaugrau |
| 4 | **Gluten** | rot |

### Stufe 1: Sicher glutenfrei (grün)

Allgemein, für alle Fälle von Stufe 1:

- Alle Angaben gelten **nur, wenn keine Zutat enthalten ist, die von Natur aus Gluten enthält**.
- Sie sind **6 Monate gültig**. Danach fällt das Produkt auf **Stufe 2**.

Die Fälle:

- **1a** Bestätigung des Herstellers auf Anfrage
- **1b** Zertifizierungslogo auf der Packung
- **1c** Es werden Spuren von anderen Lebensmitteln aufgeführt, aber nicht von Gluten
- **1d** Keine Gluten-Zutat, kein Spurenhinweis und Hersteller-Regel „Spuren immer ausgewiesen“

### Stufe 2: Glutenfrei – bitte erneuern (orange)

Das Produkt wurde schon einmal als glutenfrei (Stufe 1) eingestuft, aber das ist **mehr als 6 Monate her**.
Dann muss erneut ein **Scan / Foto** erfolgen.

### Stufe 3: Nicht sicher bewertbar (blaugrau)

- **3a** Eine andere Quelle nennt Gluten-Zutaten, die in der gewählten Liste fehlen
- **3b** Zutatenliste unsicher gelesen
- **3c** Keine Zutatenliste

### Stufe 4: Gluten (rot)

- **4a** Glutenhaltige Zutat in der Zutatenliste
- **4b** Spurenhinweis mit Gluten in der Zutatenliste, oder der Hersteller hat Glutenfreiheit abgelehnt

### Freigabe durch Admins

- Die Freigabe durch einen Admin erfolgt **nur bei 1c und 1d**.
- 1a und 1b brauchen keine Freigabe durch einen Admin.

### Hinweis statt „Vorläufig glutenfrei“

- „Vorläufig glutenfrei: finale Prüfung steht aus“ **entfällt**.
- Stattdessen erscheint der Hinweis: **„Neues Produkt, Überprüfung ausstehend.“**

---

## Teil B: Entscheidungen bei der Umsetzung

Bestätigt am 6.12.2026 („Übergreifend ja“, mit den Ergänzungen unten).

- **Prüfreihenfolge in der App** (die erste zutreffende Regel gilt): 4a (Gluten-Zutat) → 3a (Quelle widerspricht) →
  4b (Absage des Herstellers) → 1a/1b gültig → 4b (Spurenhinweis mit Gluten) → Stufe 2 (abgelaufen) → 3b (Liste unsicher) →
  3c (keine Liste) → 1c/1d → Stufe 3 (saubere Liste, aber nichts bestätigt).
- **Saubere Zutatenliste ohne Logo, Bestätigung, Spurenhinweis oder Regel** gehört in **Stufe 3** („Nicht sicher bewertbar“,
  Hinweis: Hersteller hat nicht bestätigt).
- **Aussage „glutenfrei“ auf der Hersteller-Website** zählt als **1a** (keine Freigabe). Sie zählt nur von der genauen
  Produktseite des Herstellers, bei einer Einschränkung („Spuren“, „kann“, „nicht“ …) zählt sie nicht. Admins können die
  Fundstelle auf der Produktseite mit „Stimmt“ / „Stimmt nicht“ bewerten. Das ist keine Freigabe, sondern Lernen für spätere
  Suchen („Stimmt nicht“ nimmt die Bestätigung zurück).
- **Aussage für das Sortiment** zählt als **1a**. Gilt sie nur für **einen Teil des Sortiments**, wird die Produktreihe als
  Regel hinterlegt (Stichwörter im Produktnamen) und bei **jedem Scan neu geprüft**: Die Regel gilt nur, wenn Hersteller
  (Domain oder Marke) und Produktname passen. Die Regel gilt 6 Monate ab dem Datum der Mail.
- **Gluten-Zutat**: Zutaten, die als glutenfrei gekennzeichnet sind („glutenfreie Weizenstärke“), zählen **nicht** als
  Gluten-Zutat. Alle anderen glutenhaltigen Zutaten führen zu Stufe 4, auch bei Bestätigung oder Logo.
- **Stufe 4** heißt „Gluten“ (rot), die Unterzeile nennt den Grund. „Spuren von Gluten möglich“ als eigene Stufe entfällt.
- **Freigabe nur bei 1c und 1d**: Bis zur Freigabe zeigt das Produkt Stufe 3 mit dem Hinweis **„Neues Produkt,
  Überprüfung ausstehend“**. Produkte von Admins gelten beim Anlegen sofort als freigegeben. Bei Produkten von Nutzern gibt
  ein Admin auf der Produktseite oder unter „Zur Freigabe“ (E-Mail-Seite) frei.
- **6 Monate** laufen bei 1a ab dem Datum der Bestätigung, bei 1b, 1c und 1d ab dem Tag der letzten Prüfung des Produkts.
  Danach: **Stufe 2**.
- **1c** zählt jeden Spurenhinweis ohne Gluten (z. B. „Kann Spuren von Milch enthalten“). Das Risiko, dass das Gluten in
  derselben Fabrik nicht ausschließt, ist bekannt; die Freigabe durch einen Admin bleibt deshalb Pflicht.

## Einstufung von Hand festlegen und Absagen von Websites

- **Admins** können ein Produkt nachträglich **als glutenfrei** (zählt wie 1a, 6 Monate, nur ohne glutenhaltige Zutat) oder **als nicht
  glutenfrei** (Stufe 4 „Gluten“) festlegen, immer mit **Grund und Quelle** (Karte „Einstufung festlegen“ auf der Produktseite).
  Die Festlegung kann entfernt werden.
- **Absagen auf der Hersteller-Website** (z. B. FAQ: „… kann kein Gluten garantiert werden“) findet die Suche selbst: Sie durchsucht
  alle Websites von der Packung samt FAQ-Seiten, auch wenn die Aussage nur die Marke nennt. Eine Absage zählt wie eine Absage des
  Herstellers (Stufe 4) und geht einer Aussage „glutenfrei“ vor.

## Hersteller-Regeln aus Mails (Gruppen und Ausnahmen)

Herstelleraussagen sind sehr verschieden („alle Produkte“, „nur Monogewürze außer …“, „Mischungen, wenn keine glutenhaltige
Zutat enthalten ist“). Die KI wandelt sie beim Lesen der Mail in **Regeln** um, eine je Produktgruppe. Der Admin prüft und
ändert sie vor dem Speichern. Jede Regel hat:

- **Gruppe/Bezeichnung** (z. B. „Monogewürze“) und das **wörtliche Zitat**,
- **Aussage des Herstellers:** `glutenfrei` oder `nicht glutenfrei` (Spuren möglich / keine Zusage, z. B. eine rote Farbkategorie). Bei „nicht glutenfrei“ gelten passende Produkte als **Stufe 4**.
- **Art:** `alle`, `mono` (nur Produkte mit **einer** Zutat) oder `mischung` (mehrere Zutaten),
- **Wörter im Produktnamen**, an denen die Gruppe erkennbar ist (leer = nicht eingeschränkt),
- **Ausnahmen:** Produkte, für die der Hersteller Glutenfreiheit **nicht** zusichert,
- **Datum** der Mail (6 Monate gültig) und der Hersteller (Domain oder Marke).

Bei **jedem Scan** wird geprüft: Passt Hersteller und Produktgruppe, und steht das Produkt nicht auf der Ausnahmeliste?
Dann gilt **1a**, sofern keine glutenhaltige Zutat enthalten ist (sonst Stufe 4). Steht das Produkt auf der Ausnahmeliste,
gilt **4b** („Hersteller nennt dieses Produkt als Ausnahme“); eine eigene Bestätigung oder ein Logo für genau dieses
Produkt geht vor. Ohne Zutatenliste kann bei `mono`/`mischung` keine Regel greifen.

**Neubewertung:** Sobald Regeln gespeichert, geändert oder gelöscht werden, werden **alle Produkte** in der Datenbank neu bewertet. Bei Regeln aus einer Mail werden außerdem **alle Produkte dieses Herstellers** (Marke oder Domain passt, auch „Fuchs“ zu „Fuchs Gruppe“) für Admins **zum Prüfen markiert**, auch wenn sich ihre Einstufung nicht ändert: mit Hinweis auf die Mail, einer Zusammenfassung der Regeln und der Angabe, welche Regel für das Produkt gilt oder warum nicht (z. B. „keine Zutatenliste“). Ändert sich die
Einstufung eines Produkts, wird das für Admins gekennzeichnet („Einstufung geändert“ in der Datenbank-Liste, Karte mit
„alt → neu“ und Grund auf der Produktseite), bis ein Admin das Produkt angesehen hat. Nach dem Speichern der Regeln zeigt die
E-Mail-Seite die Liste der geänderten Produkte.

## Teil C: Technische Umsetzung

- Einstufungen (`GlutenStatus`): `verified_gluten_free` (1), `renew_gluten_free` (2), `unknown` (3), `contains_gluten` (4).
  Die alten Werte `unverified_gluten_free` und `may_contain_gluten` gibt es nicht mehr.
- Datenbank: Migration `supabase/migrations/20261213000000_regelwerk_stufen.sql` (neuer Enum-Wert, Spalten
  `released_at`/`released_by` mit Trigger, Spalten `scope`/`scope_terms` an `manufacturer_rules`).
- Regeln mit Ausnahmen und Mono/Mischung: `20261215000000_regeln_ausnahmen.sql`; Aussage glutenfrei/nicht glutenfrei: `20261216000000_regel_aussage.sql`; Kennzeichnung geänderter Einstufungen: `20261217000000_status_changes.sql`; Mail und Zusammenfassung am Hinweis: `20261218000000_status_changes_mail.sql`; Absagen von Websites: `20261219000000_website_absage.sql`.
- Weiter nötig: `20261210000000` bis `20261212000000` und `20261214000000` (Coins, Sortiment-Regeln, Fundstellen, alle Mails).
