# Schulkontakt-Manager

Akquise-Werkzeug für die telefonische Schulansprache: Überblick über alle
kontaktierten Schulen, Status-Pipeline, Wiedervorlagen und eine Call-Ansicht,
in der Gespräche direkt protokolliert werden.

Keine Tabelle, sondern eine Kartenübersicht: jede Schule ist anklickbar und
öffnet die Gesprächsansicht mit Telefonnummer, Ergebnis-Buttons und Verlauf.

## Starten

Es gibt keinen Build-Schritt und keine Abhängigkeiten – reines HTML, CSS und
JavaScript.

```
index.html im Browser öffnen
```

Alternativ über einen lokalen Server (z. B. `python3 -m http.server`) oder als
GitHub Page aus diesem Repository.

## Funktionen

**Übersicht**

- Kartenliste statt Tabelle, farbcodiert nach Status (linker Rand + Badge)
- Kennzahlen oben: Schulen, Anrufe gesamt, Zusagen, Conversion-Rate
  (Zusagen / Anrufe), heute fällig, überfällig
- Schnellfilter: Alle · Heute fällig · Überfällig · Offen · Zusagen
  (die Kacheln „Heute fällig“ und „Überfällig“ sind ebenfalls anklickbar)
- Volltextsuche über Name, Ort, Telefon, Ansprechpartner, Notizen und Verlauf
  (`Strg` + `K`)
- Sortierung nach Wiedervorlage, Status, letztem Kontakt, Name oder Ort

**Call-Ansicht** (Klick auf eine Karte)

- Telefonnummer groß, als `tel:`-Link wählbar, mit Kopieren-Button
- Gesprächstimer: Dauer wird beim Protokollieren automatisch mitgeschrieben
- Sechs Ergebnis-Buttons – ein Klick setzt Status, den letzten Kontakt auf
  heute, schlägt eine passende Wiedervorlage vor und schreibt den Verlaufseintrag:

  | Ergebnis | Status | Wiedervorlage |
  |---|---|---|
  | 📵 Nicht erreicht | Nicht erreicht | +2 Tage |
  | 💬 Erstgespräch geführt | Erstgespräch | +7 Tage |
  | 📨 Unterlagen verschickt | Unterlagen raus | +7 Tage |
  | ⏳ Rückmeldung offen | Rückmeldung ausstehend | +5 Tage |
  | ✅ Zusage | Zusage | entfällt |
  | ❌ Absage | Absage | entfällt |

- Status auch direkt über die Pipeline setzbar (Wechsel landen im Verlauf)
- Wiedervorlage per Datumsfeld oder Schnellwahl (heute, +1 T, +3 T, +1 W, +2 W)
- Gesprächsnotizen mit Zeitstempel im Verlauf (`Strg` + `Enter` speichert),
  dazu ein Feld für dauerhafte Notizen zur Schule
- `Esc` schließt, Klick auf den Hintergrund ebenfalls

**Daten**

- Backup als JSON, Liste als CSV (Semikolon + BOM, öffnet direkt in Excel);
  der CSV-Export enthält genau die gerade gefilterte Auswahl
- Import führt JSON-Backups zusammen: bekannte IDs werden aktualisiert,
  unbekannte ergänzt
- Beispieldaten-Button im Leerzustand zum Ausprobieren

## Status-Pipeline

1. Noch nicht kontaktiert
2. Nicht erreicht (Sekretariat/Mailbox)
3. Erstgespräch geführt
4. Unterlagen verschickt
5. Termin/Rückmeldung ausstehend
6. Zusage ✅
7. Absage ❌

## Datenhaltung

Alle Daten liegen ausschließlich im `localStorage` des Browsers (Schlüssel
`schulkontakt.v1`) – nichts wird an einen Server gesendet. Das heißt auch:

- Die Daten hängen an Browser und Gerät und werden nicht synchronisiert.
- Beim Leeren der Browserdaten sind sie weg.

Deshalb regelmäßig über **Backup** ein JSON sichern.

## Dateien

```
index.html          Aufbau der Seite und Formulare
assets/styles.css   Gestaltung, Statusfarben, Hell-/Dunkelmodus
assets/app.js       Datenhaltung, Filter, Kennzahlen, Call-Ansicht
```

Hell- und Dunkelmodus richten sich nach der Systemeinstellung.
