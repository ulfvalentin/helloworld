# Regelwerk: Einstufung, Prüfabfolge, Freigabe

Stand: 6.12.2026. **Teil A** ist das Soll-Regelwerk, so wie es Ulf Valentin vorgegeben hat. Teil B zeigt, wo die App
heute (Commit `e072136`) davon abweicht. Teil C sind offene Fragen, die vor der Umsetzung geklärt werden müssen.
Dieses Dokument ist die Grundlage für spätere Änderungen an `app/src/lib/classify.ts`.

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

## Teil B: Abweichungen der heutigen App vom Soll

| Thema | Soll | Heute |
|---|---|---|
| Anzahl Stufen | 4 Stufen (mit Unterfällen) | 5 Einstufungen (`verified_gluten_free`, `unverified_gluten_free`, `may_contain_gluten`, `contains_gluten`, `unknown`) |
| Gluten-Zutat bei Stufe 1 | Stufe 1 gilt nicht, wenn eine von Natur aus glutenhaltige Zutat enthalten ist | Eine gültige Bestätigung oder ein Logo gelten **auch bei Gluten-Zutaten** (mit Hinweis, z. B. „glutenfreie Weizenstärke“) |
| 1a Herstellerbestätigung | zählt ohne Admin-Freigabe | zählt erst nach Admin-Freigabe (Absagen sofort) |
| 1b Logo | zählt ohne Admin-Freigabe, 6 Monate gültig | zählt (nur Admins setzen den Haken), **ohne Ablauf** |
| 1c Spuren anderer Lebensmittel, nicht Gluten | Stufe 1, mit Admin-Freigabe | Ergebnis „Nicht bestätigt“, nur ein Hinweis auf den Spurenhinweis |
| 1d Regel „Spuren immer ausgewiesen“ | Stufe 1, mit Admin-Freigabe, 6 Monate | Stufe 1 ohne Freigabe pro Produkt, **ohne Ablauf** |
| Ablauf nach 6 Monaten | Stufe 2 „Glutenfrei – bitte erneuern“ (orange) | fällt auf „Nicht bestätigt“ (blaugrau), Hinweis „Bestätigung abgelaufen“ |
| Stufe 3 | Quelle widerspricht / Liste unsicher / keine Liste | wie Soll (heute `unknown`, Farbe neutral) |
| Keine Gluten-Zutat, keine Bestätigung, kein Spurenhinweis | **nicht geregelt** (siehe Teil C, Frage 1) | „Nicht bestätigt: keine Gluten-Zutaten gefunden“ |
| Stufe 4a | Gluten | „Enthält Gluten“ (rot) |
| Stufe 4b Spuren mit Gluten / Absage | Stufe 4 (rot) | „Spuren von Gluten möglich“ (orange), eigene Stufe |
| „Vorläufig glutenfrei“ | entfällt, Hinweis „Neues Produkt, Überprüfung ausstehend“ | vorhanden (wartende Herstellerangabe aus Mail oder Website) |
| Aussage „glutenfrei“ auf der Hersteller-Website | **nicht geregelt** (siehe Teil C, Frage 2) | wartende Bestätigung, Admin gibt auf der Produktseite frei |
| Sortiment-Aussage („alle Produkte glutenfrei“) | **nicht geregelt** (siehe Teil C, Frage 3) | zählt wie eine Herstellerbestätigung, 6 Monate |

## Teil C: Offene Fragen (vor der Umsetzung klären)

1. **Lücke:** Ein Produkt hat eine saubere Zutatenliste, aber weder Logo, noch Bestätigung, noch Spurenhinweis, noch Regel.
   In welche Stufe kommt es? Vorschlag: **Stufe 3 „Nicht sicher bewertbar“** mit Hinweis „Hersteller hat nicht bestätigt“.
2. **Aussage auf der Hersteller-Website** („Es ist glutenfrei.“): Zählt sie als **1a** (dann ohne Freigabe),
   oder entfällt sie als eigener Weg?
3. **Sortiment-Aussage** („alle unsere Produkte sind glutenfrei“, z. B. aus einer Mail): Gilt sie als **1a**?
4. **Was sehen Nutzer vor der Freigabe bei 1c und 1d?** Vorschlag: bis zur Freigabe **Stufe 3** plus Hinweis
   „Neues Produkt, Überprüfung ausstehend“, nach der Freigabe Stufe 1.
5. **Wer gibt 1c und 1d frei?** Vorschlag: Admins auf der Produktseite („Stimmt – freigeben“ / „Stimmt nicht“).
   Gilt ein Produkt, das ein Admin selbst scannt und speichert, sofort als freigegeben?
6. **Ab wann zählen die 6 Monate bei 1b, 1c und 1d?** Vorschlag: ab Datum der letzten Prüfung bzw. Freigabe.
7. **Name der Stufe 4:** Ein gemeinsamer Name für 4a und 4b (z. B. „Gluten“), mit Unterzeile, die den Grund nennt.
8. **Zu 1c (Risiko, bewusst nur zur Kenntnis):** Ein Hinweis wie „Kann Spuren von Milch enthalten“ schließt
   Gluten in derselben Fabrik nicht aus. Vorschlag: nur Aussagen zählen, die ausdrücklich Allergene nennen, und
   die Freigabe durch einen Admin bleibt Pflicht (so vorgegeben).
