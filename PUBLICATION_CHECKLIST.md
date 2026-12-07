# Lokaler Prüfstand 0.13.0

Video-Startschutz mit begrenzter Paketwarteschlange, vollständigem IDR und Audio-Vorlauf ergänzt. Klingel- und Widgetcode unverändert. 101 Backend- und 8 Widgettests unter Node.js 22 und 24 erfolgreich; unabhängige Paketinstallation und Abhängigkeitsprüfung ohne bekannte Befunde. Nutzer bestätigte am 07.12.2026 mehrere neue Videoaufnahmen ohne Bildfehler. Die folgenden Abschnitte dokumentieren frühere Prüfstände.

# Lokaler Prüfstand 0.12.0

Videoarchiv-Widget und begrenzte, schreibgeschützte Archivmetadaten ergänzt. Aufnahme- und Klingeltransport unverändert. Praktische Wiedergabeprüfung steht aus. Noch kein neues GitHub-Release.

# Lokaler Prüfstand 0.11.0

- Kamerabild-Widget: vier lokale Tests, offizielles Manifest und Registrierung geprüft.
- Empfang und Medienmodule gegenüber 0.10.5 unverändert; 96 Regressionstests bestanden.
- Praktischer VIS-/VIS-2-Test noch ausstehend.
- 0.11.0 lokal vorbereitet, noch nicht auf GitHub veröffentlicht.

# Veröffentlichung: Prüfstand und nächste Schritte

Stand: 05.12.2026. **Für die öffentliche GitHub-Vorschau vorbereitet; noch nicht auf npm veröffentlicht.**

## Vorgesehene Veröffentlichung

- Konto: `Borstig` (angemeldetes GitHub-Konto).
- Repository-Vorschlag: `ioBroker.ring-live`.
- Beschreibung: „Ring-Türklingeln und Kameras für ioBroker: Klingel- und Bewegungsereignisse, Bilder und kurze Videos mit Ton. Integrierte Anmeldung mit 2FA.“
- Erste Freigabe: **0.10.5 als Pre-release**, Tag `v0.10.5`.
- Repository-URLs in den Paketmetadaten beziehen sich auf diesen Vorschlag; vor abweichender Namenswahl ändern.
- Kein automatischer npm-Publish und keine automatische Aufnahme in die ioBroker-Adapterliste.

## Lokal erledigt

- [x] Getrennte, bereinigte Repository-Fassung ohne installierte Abhängigkeiten im Quellarchiv.
- [x] README mit Installation, 2FA, Grenzen, Bildern und Archiv.
- [x] Englische Einführung, Datenpunktreferenz, Architektur und Quellenherkunft.
- [x] MIT-Lizenz, Herkunftsnachweise und selbst erstelltes Projektlogo.
- [x] Changelog, Release-Entwurf, Mitwirk- und Sicherheitshinweise.
- [x] GitHub-Fehler-/Wunschvorlagen, PR-Vorlage und CI für Node 22.19/24.
- [x] Frische Installation mit `npm ci` aus dem festgeschriebenen Shrinkwrap.
- [x] 96 Tests unter Node.js 24 bestanden, keine übersprungen.
- [x] 96 Tests unter Node.js 22.19.0 bestanden, keine übersprungen.
- [x] Admin-Konfiguration gegen das Schema von Admin 8.3.15 geprüft.
- [x] Lokale Dokumentationslinks geprüft.
- [x] Prüfung auf bekannte persönliche Host-/Geräte-/Kontodaten und Schlüsseldateien ohne Treffer; keine Sitzungs- oder Bildarchive eingepackt. Dies ersetzt keine abschließende manuelle Durchsicht.
- [x] Ring-MQTT-Quellen und Ereignis-ID-Prüfung erhalten; Galerie und begrenzte Videofunktion ergänzt.
- [x] npm-Abhängigkeitsprüfung durchgeführt und korrigiert: Quelle und unabhängige Paketinstallation ohne bekannte Befunde; auch die 96 Tests im installierten Paket bestehen.

## Vor öffentlicher Freigabe entscheiden / prüfen

- [x] Projektlogo selbst erstellt; vom Nutzer bestätigt.
- [x] Sechs ursprüngliche Paketbefunde korrigiert: Audit in Quelle und unabhängiger Paketinstallation jeweils 0; Details in `docs/DEPENDENCY_REVIEW.md`.
- [x] Repository-Name, öffentliche Sichtbarkeit und erste Vorabveröffentlichung vom Nutzer freigegeben.
- [ ] Nach Erstellung GitHub-CI ausführen und deren tatsächliches Ergebnis prüfen.
- [ ] GitHub Private Vulnerability Reporting aktivieren, bevor dieser Meldeweg als verfügbar gilt.
- [ ] Neues Paket auf einer Installation testen: Start/Anmeldung, Klingeln, Bewegung, Neustart, Bildabruf, Datumsfilter, Sammellöschen und Videos mit Ton. Die bisherige Hardware-Erfahrung ersetzt keinen Test des neu verpackten Pakets.

## Danach separat möglich

- [ ] Weitere Modelle und Plattformen testen; unterstützte Geräte konkret dokumentieren.
- [ ] npm-Namensverfügbarkeit, Maintainer und Veröffentlichungszugang klären.
- [ ] Aktuelle ioBroker-Repository-Anforderungen und Adapter-Checker-Ergebnisse bearbeiten, bevor eine Aufnahme beantragt wird.
- [ ] Eine stabile Version erst nach diesen Prüfungen auszeichnen.

Das öffentliche Repository ist unter https://github.com/Borstig/ioBroker.ring-live vorgesehen. Die Freigabe erfolgt als getestetes Pre-release. Die produktive NAS-Konfiguration wird dabei nicht verändert.

Die Vorgängerversion 0.9.4 wurde vom Nutzer am 05.12.2026 mit Klingeln/Telefon, Bewegung, Standard-/HD-Bildern sowie nach mehreren Adapter- und ioBroker-Neustarts bestätigt. Für 0.10.0 ist der neue Hardwaretest ausdrücklich noch offen.

0.10.1 wurde lokal mit zwölfsekündiger Wiedergabe, fünfsekündiger Echtzeit-FFmpeg-Aufnahme, normalisierter MP4-Decodierung und beibehaltenen Playern geprüft. Die Ursachen für den frühen Stopp in der konkreten Admin-Einbettung sind noch nicht abschließend isoliert; der Gerätetest der Korrekturen bleibt offen.

0.10.2 übernimmt das vom Nutzer bestätigte Dreispaltenraster und die vereinheitlichten Aktionen. Empfangs- und Aufnahmecode bleiben unverändert.

0.10.3 groups secondary image metadata under expandable details while retaining the complete original timestamps.

0.10.5 enthält eine gezielte RTP-Pufferkorrektur und numerische Videodiagnose. Der lokale Vergleich belegt den Umgang mit verzögerten Paketen; eine neue echte Ring-Aufnahme muss die Verbesserung am NAS bestätigen.
