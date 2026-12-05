# Changelog

## 0.10.5 — Neues Logo

- Vom Nutzer bereitgestelltes Logo für Adapter und Ring-Kameras übernommen.

## 0.10.4 — Video-Paketpuffer und Diagnose

- Größere Sortierwarteschlange und Wartezeit für verspätete RTP-Pakete am FFmpeg-Eingang.
- Pufferanforderung pro Medienprozess, ohne NAS-weite Netzwerkeinstellungen zu ändern.
- Passive und gefilterte Paket-/Decoderzähler unter `Video.diagnostics`.
- Integrationstest mit echter UDP-Weiterleitung und absichtlich verspäteten sowie doppelten Paketen.
- Keine Änderung am Ring-Konto, Push-Empfang oder an alten Aufnahmen; Ring-Hardwaretest der Korrektur steht aus.

## 0.10.3 — Kompakte Bildkarten

- Ereignis und kurze Uhrzeit statt mehrfach wiederholter Zeitangaben direkt am Bild.
- Aufnahme-/Empfangszeit, Quelle, Auflösung und Bildhinweise unter „Details“.
- Kurze Auswahlbeschriftung mit vollständigem zugänglichem Namen.
- Geöffnete Bilddetails bei Listenaktualisierung erhalten.

## 0.10.2 — Einheitliche Kameraaktionen

- Die ersten drei Bedienreihen unter dem Kameranamen auf gleiche Spaltenbreiten und Höhen ausgerichtet.
- Aufnahmeaktionen, Öffnen, Navigation und Löschen visuell unterschieden.
- Leere Archive und einseitige Listen von unnötigen Bedienelementen befreit.
- Bild-/Videoaktionen einheitlich gruppiert; schmale Ansichten geprüft.
- Keine Änderung am Empfang oder an der Videoaufnahme.

## 0.10.1 — Videowiedergabe und Streamstart

- Videoplayer bei Aktualisierungen nicht mehr austauschen oder automatisch beim Zuklappen pausieren.
- Direkten Link zum separaten Öffnen einer Videoaufnahme ergänzen.
- Neue Videos mit normalisierten Zeitstempeln, 15 Bildern/s, H.264 und synchronisiertem AAC-Ton codieren.
- Schlüsselbilder während des Streamstarts begrenzt erneut anfordern; Timer beim Beenden aufräumen.
- Echtzeit-FFmpeg-Test für die neue Aufnahmekonfiguration ergänzen; bestehende Aufnahmen bleiben unverändert.

## 0.10.0 — Galerie und kurze Videos

- Bilder vor der Seiteneinteilung nach lokalem Tag oder Montag–Sonntag-Woche filtern.
- Native Auswahlkästchen, Sammellöschen ausdrücklich ausgewählter oder sichtbarer Bilder mit Anzahl und Bestätigung.
- Kurze MP4-Aufnahmen mit empfangenem Ton, Wiedergabe und Einzellöschung.
- Optionale Ereignisvideos nach dem Bildabruf, standardmäßig aus; eigene Aufbewahrung, Mengen-/Größenlimits und begrenzte Parallelität.
- Neue Video-Datenpunkte; Klingelimpulse bleiben vom Medienabruf getrennt.
- Ring-Hardwaretest dieser Erweiterung steht noch aus.

## 0.9.4 — Sicherheitskorrekturen

- Verwundbares `ip` durch den API-kompatiblen Sicherheitsfork `@eggjs/ip@2.1.0` ersetzt.
- FFmpeg-Installer verwendet `tar@8.1.2`.
- Korrigierten Ring-Abhängigkeitsbaum portabel gebündelt; keine Host-FFmpeg-Binärdateien im Paket.
- Regressionstests für Adress-/STUN-Verarbeitung und Archivextraktion ergänzt.
- Fremdes Ring-App-Symbol durch ein eigenes Klingelsymbol ersetzt.
- VIS-Anleitung und Klingelautomations-Beispiele aus den READMEs entfernt.


## 0.9.3 — Veröffentlichungsvorbereitung

- Erste öffentliche Vorschau vorbereitet; noch nicht veröffentlicht.
- Nutzeranleitung, englische Einführung, Datenpunktreferenz, Architektur und Quellenherkunft ergänzt.
- Installations-, Backup-, Sicherheits- und Mitwirkhinweise sowie GitHub-Vorlagen und CI ergänzt.
- Persönliche Hostadressen und Geräte-IDs aus der Dokumentation entfernt.
- Laufzeitverhalten gegenüber 0.9.2 unverändert.

## 0.9.0–0.9.2 — Lokale Entwicklung

- Archiv-Bildadressen und Metadaten für VIS, Wiederherstellung und Aktualisierung nach Löschung/Ablauf.
- Ring-Symbol für Adapter und Kameraeintrag.

## 0.8.0–0.8.6 — Lokale Entwicklung

- Livebild-Schnappschüsse mit tatsächlicher Quellauflösung, Qualitätswahl und zurückhaltenderen Logs.
- Einheitliche Bildmetadaten, verbesserte Bedienelemente und blaue Kameraoberfläche.
- Konfigurationsschema und Behandlung quadratischer Livebilder korrigiert.

## 0.7.0–0.7.1 — Lokale Entwicklung

- Optionales Ereignisbild-Archiv mit Aufbewahrung, Speichergrenzen, Mindestabstand und Einzellöschung.

## 0.3.0–0.6.5 — Lokale Entwicklung

- Admin-Anmeldung mit 2FA, Geräteinformationen, Standard-Schnappschüsse und Kameraübersicht.
- Verbesserungen an Einstellungen und Sitzungsverwaltung.

## 0.1.0–0.2.3 — Lokale Entwicklung

- Empfangsprototypen, übernommener Ring-MQTT-Kern, eigene Anmeldung, verschlüsselte Sitzung und Ereignis-ID-Prüfung.

Die früheren Versionsbereiche beschreiben lokale Entwicklungsstände, keine nachträglich veröffentlichten GitHub-Releases.
