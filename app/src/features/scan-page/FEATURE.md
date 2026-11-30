# Feature: Scan-Seite

Die **Scan-Seite** ist die Seite, die nach dem Scan erscheint: Einstufung mit Begründung, Produkt, Zutaten, Hinweise,
Prüfschritte und „In Datenbank speichern“. (Der Bildschirm davor, auf dem man Fotos aufnimmt, heißt „Scan-Bildschirm“
und liegt in `src/components/Scanner.tsx`.)

## Ablauf einer Prüfung
Unten auf **Prüfen** tippen startet `runCheck` (`src/lib/runCheck.ts`). **Jede Prüfung durchläuft alle Schritte**, auch wenn
das Foto gut lesbar ist – der Abgleich lebt davon, mehrere Quellen zu vergleichen:

| # | Schritt | Was passiert |
| --- | --- | --- |
| 1 | **Barcode: Produkt bestimmen** | Barcode vom Foto/Live-Scan/eingetippt; eindeutige Bezeichnung aus eurer Datenbank, sonst aus **Open Food Facts** (gekennzeichnet) |
| 2 | **Zutaten vom Foto lesen** | **Bild-KI** (`/api/read-label`, Google Gemini – kostenloses Kontingent; optional Claude) liest Produkt, Marke, Hersteller, Barcode-Ziffern, Zutatenliste und Spurenhinweis wörtlich; unsichere Stellen werden markiert. Ohne KI (nicht eingerichtet, nicht angemeldet, Fehler): Texterkennung im Browser (Tesseract) |
| 3 | **Hersteller- und Markenseite durchsuchen** | Websuche nach Marke + Produktname (`/api/product-info`: Gemini mit Google-Suche, sonst Tavily, sonst DuckDuckGo). Rangfolge der Treffer: Markenseite (Marke/Produkt im Domainnamen) → Adresse von der Verpackung (oft Vertriebspartner) → Online-Händler → Supermarkt (z. B. REWE). Deutsche Seiten zuerst; Seiten anderer Länder zählen nie als „dasselbe Produkt“. Eine zweite passende Seite wird zum Vergleich mitgeliefert |
| 4 | **Open Food Facts ergänzen** | Zutaten, Allergene und Spuren laut Open Food Facts – füllt Lücken, immer als „laut Open Food Facts“ gekennzeichnet |
| 5 | **Quellen abgleichen** | Zutatenlisten vergleichen, Liste wählen, Hinweise und Produktangaben zusammenstellen |

Sind auf dem Strichcode keine Ziffern lesbar, werden die von der Bild-KI (bzw. Texterkennung) gelesenen Ziffern nachgeschlagen.
Der Fortschritt steht live auf dem Scan-Bildschirm (`CheckProgress`), das Ergebnis jeder Quelle danach unter „So wurde geprüft“
(`CheckSteps`). Ein Fehler einer Quelle stoppt die Prüfung nicht und wird dort benannt.

`runCheck` sammelt die Rohdaten (`CheckContext`) und ruft `assembleDraft` auf. „Hersteller-Website prüfen“ auf der Seite ruft
`assembleDraft` mit der neuen Antwort erneut auf, ohne die Fotos nochmal zu lesen.

## Abgleich (`src/lib/reconcile.ts`)
- **Rangfolge der Quellen (Vorgabe):** 1. Erklärung des Herstellers – Bestätigung per E-Mail (macht „Sicher glutenfrei“) und
  Hersteller-Website (nachweislich dasselbe Produkt), 2. **Verpackung** (gut gelesenes Foto, auch Name/Marke), dann Händlerseite,
  Open Food Facts, eure Datenbank; nicht eindeutige Herstellerseite und unsicheres Foto zuletzt. Nennt eine nicht gewählte
  Liste (auch die Verpackung) Gluten, lautet die Einstufung „Unbekannt“.
- **Glutenfrei-Logo:** Die Bild-KI sucht gezielt nach der durchgestrichenen Ähre samt Lizenznummer. Mit lesbarer Nummer ist der
  Haken „Zertifizierungslogo“ gesetzt (abwählbar) und die Nummer steht als Notiz; ohne Nummer gibt es nur einen Hinweis zum Prüfen.
- **Vergleich** (`ingredientsCompare.ts`): Zutaten ohne Klammern, Prozente, Endungen; kleine Tippfehler der Texterkennung
  zählen als gleich. Abweichungen erscheinen als Hinweis („Hersteller-Website nennt zusätzlich …“).
- **Gluten:** Nennt eine Quelle Gluten-Getreide, das in der angezeigten Liste fehlt, gibt es eine Warnung, und die Einstufung
  beachtet sie. Dafür steht die Liste jeder weiteren Quelle als Zeile `Quelle <Name>: <Zutaten>` im gespeicherten
  Rohtext (`label_text`, siehe `labelText.ts`); `classify()` liest diese Zeilen (`where: 'quelle'`).
- Die eigene Datenbank wird verglichen (Rezeptur geändert?), zählt aber nicht für die Gluten-Suche (alter Stand).

## Aufbau der Seite (von oben nach unten)
| Bereich | Inhalt | Datei |
| --- | --- | --- |
| **Einstufung** | Hinweisfeld mit Icon und Status (kein Button: Streifen links), darunter „Warum?“ mit den gefundenen Wörtern | `components/Verdict.tsx` |
| **Produkt** | Produkt, Hersteller (Marke und Firma) und Barcode, jeweils mit der Quelle; „nicht erkannt“, wenn keine Quelle es kennt | `ProductSummary.tsx` |
| **Zutaten** | Vollständige Aufzählung im Hinweiskasten-Design, mit Quelle und Abgleich-Ergebnis; Buttons „Zutaten korrigieren“ und „Hersteller-Website prüfen“; Haken für das Zertifizierungslogo | `IngredientsSection.tsx`, `ScanPage.tsx` |
| **Hinweise** | Warnungen und Infos: Unterschiede zwischen Quellen, Spuren, Allergene, Labels, Aussagen der Hersteller-Website | `Notes.tsx` |
| **So wurde geprüft** | Die Quellen und der Abgleich mit ihrem Ergebnis (nicht beim Bearbeiten eines gespeicherten Produkts) | `CheckSteps.tsx` |
| **Produkt bearbeiten** | Name, Hersteller/Marke, Barcode, eingeklappter Rohtext, Speichern/Abbrechen | `ScanPage.tsx` |

## Regeln
- **Zutatenliste zeigt nur Zutaten**, vollständig: Kochanweisung, Lagerhinweise, Nährwerte, Fußnoten und Spurenhinweise werden
  entfernt (`parseIngredients` in `textClean.ts`); Spuren stehen unter „Hinweise“. Die Foto-Liste behält auch mittelsichere Wörter.
- **Unsicheres Foto** (weniger als 90 % sicher gelesene Wörter, `TRUSTED_QUALITY`) ohne bessere Quelle: rotes X mit „Fotos schwer
  lesbar, die Zutaten sind unsicher“ und drei Bulletpoints, darunter die gelesene Liste als „unsicher“. Gleiches Design bei „Keine
  Zutaten gefunden“. Liefert eine andere Quelle die Zutaten, steht die Liste von dort.
- **Gluten-Schluss nur aus der Zutatenliste:** Verpackungstext, Werbeaussagen („glutenfrei“), Zubereitung und Open-Food-Facts-Tags
  entscheiden nichts (sie erscheinen unter „Hinweise“). Spuren zählen nur, wenn sie in der Zutatenliste stehen. Nennt die Liste einer
  anderen Quelle Gluten, die gewählte aber nicht, lautet die Einstufung **Unbekannt** mit Hinweis auf den Widerspruch.
- **Fotos hinzufügen:** immer möglich (auch nach einem reinen Barcode-Scan); fehlt die Zutatenliste oder ist sie unsicher gelesen, steht der Kasten „Weitere Fotos hinzufügen“ oben. Die Prüfung läuft mit
  allen bisherigen und den neuen Fotos erneut (bereits gelesene Fotos werden nicht neu gelesen); eingegebene Angaben bleiben.
- **Häkchen:** Jeder beendete Prüfschritt zeigt ein ✓ (das Ergebnis steht im Text); nur ein Fehler zeigt ein ✗.
- Eine unsichere Liste ergibt höchstens **Unbekannt**; gefundene Gluten-Wörter und Spurenhinweise zählen trotzdem. Hat der Nutzer die
  Zutaten korrigiert, gilt sie als verlässlich. Eine unsichere, nicht korrigierte Liste wird nicht als `ingredients_text` gespeichert.
- **Produktangaben** stammen aus der eigenen Datenbank, Open Food Facts, der Verpackung (Bild-KI) und der Hersteller-Website
  (Name nur bei nachweislich gleichem Produkt). Sind alle leer, steht „nicht erkannt“ – nichts wird erfunden.

## Wichtige Dateien
`ScanPage.tsx`, `IngredientsSection.tsx`, `ProductSummary.tsx`, `Notes.tsx`, `CheckSteps.tsx` (hier);
`components/Verdict.tsx`, `components/CheckProgress.tsx`;
`lib/runCheck.ts` (Ablauf, `assembleDraft`), `lib/reconcile.ts`, `lib/ingredientsCompare.ts`, `lib/labelText.ts`, `lib/classify.ts`,
`lib/textClean.ts`, `lib/manufacturer.ts`, `lib/openFoodFacts.ts`, `lib/labelReader.ts`, `api/product-info.ts`, `api/read-label.ts`.

## Tests
`runCheck.test.ts` (Ablauf mit nachgestellten Quellen), `ingredientsCompare.test.ts`, `classify.test.ts`, `textClean.test.ts`.
Ausführen: `npm test`.

## Beim Ändern beachten
- Neue Quelle: in `runCheck.ts` sammeln, in `assembleDraft` einordnen, in `STEP_LABELS`/`SOURCE_NAME` benennen.
- Texte und Aussehen der Einstufung stehen zentral in `STATUS_META` (`classify.ts`).
- Icons nur über `src/components/icons.tsx`; Regeln in `public/brand/BRAND.md` (Abschnitt „Icons“).
