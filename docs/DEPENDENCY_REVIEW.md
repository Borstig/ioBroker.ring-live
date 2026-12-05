# Abhängigkeitsprüfung – 04.12.2026

## Ergebnis für 0.9.4

`npm audit --omit=dev --json` meldet **0 bekannte Schwachstellen**, sowohl im Quellprojekt als auch nach Installation des gepackten Adapters in ein unabhängiges leeres npm-Projekt. `npm ls` bestätigt dort den korrigierten Baum ohne ungültige Abhängigkeiten. Dies ist eine zeitgebundene Datenbankprüfung und keine Garantie gegen unbekannte Schwachstellen.

## Befunde und Korrekturen

Die ursprünglichen sechs High-Paketmeldungen bezogen sich auf zwei Ursachen und deren übergeordnete Abhängigkeiten:

| Ursprung | Vorher | Korrektur |
| --- | --- | --- |
| IP-Klassifizierung in `ip` | `ip@2.0.1` über `werift` | `@eggjs/ip@2.1.0` unter dem kompatiblen Namen `ip` |
| Archivextraktion in `tar` | `tar@7.5.24` über FFmpeg-Installer | `tar@8.1.2` |

Der IP-Befund betrifft fehlerhafte Einstufung spezieller Adressen durch `isPublic` ([Advisory](https://github.com/advisories/GHSA-2p57-rm9w-gvfp)). Die untersuchten WebRTC-Aufrufe verwenden `isLoopback`, `isV4Format`, `toBuffer` und `toString`, nicht `isPublic`. Trotzdem wird das ungepflegte Paket ersetzt. Der [Sicherheitsfork](https://github.com/eggjs/node-ip) behält diese APIs bei und korrigiert die Adressprüfung. Regressionstests prüfen die im Advisory genannten Eingaben sowie IPv4/IPv6- und STUN-Rundläufe.

`tar` wird vom FFmpeg-Installer zum Entpacken heruntergeladener Programme verwendet. Dieser Pfad ist erreichbar und deshalb relevant. [Node-tar 8.1.2](https://github.com/isaacs/node-tar/releases/tag/v8.1.2) benötigt Node >=22, was zu den Adapteranforderungen passt. Die verwendeten `tar.x`-Optionen wurden mit synthetischen Archiven geprüft; ein Symlink-Ausbruch wird verhindert. Zudem wurde die tatsächliche Installation des plattformspezifischen FFmpeg und dessen JPEG-Encoding geprüft.

## Erhalt des Empfangskerns

`@tsightler/ring-client-api@14.3.1-beta.0`, `@eneris/push-receiver@4.3.1` und `werift@0.22.9` bleiben unverändert. Nur die beiden Abhängigkeitsdeklarationen für `ip` und `tar` werden beim Packen nachvollziehbar angepasst. Die ursprünglichen Ring-MQTT-Quelldateien bleiben unverändert; ihre Provenienztests bestehen.

## Installation statt nur Quellprojekt geprüft

npm-Overrides allein reichten nicht: Eine erste unabhängige Installation holte alte transitive Pakete zurück. Deshalb werden der Ring-Client und die korrigierten Zweige gebündelt. Die anschließende neue Paketinstallation verwendet ausschließlich den korrigierten Baum; keine Host-Binärdatei oder FFmpeg-Downloadcache wird mitgeliefert. Das Zielsystem installiert seine eigene FFmpeg-Version, sofern Installationsskripte erlaubt sind.

## Validierung und verbleibende Grenze

- 91 Tests unter Node.js 22.19.0 und Node.js 24 bestanden.
- 91 Tests des unabhängig installierten Pakets bestanden, einschließlich FFmpeg-Bildverarbeitung.
- Audit des Quellprojekts und der unabhängigen Paketinstallation: 0 Befunde.
- Keine Installation oder Konfigurationsänderung auf dem produktiven NAS vorgenommen.
- 0.9.4 wurde inzwischen vom Nutzer mit Klingeln/Telefon, Bewegung, Bildern und Neustarts bestätigt. Für die Galerie-/Videoerweiterung 0.10.0 steht der Hardwaretest noch aus.

## Erweiterungsstand 0.10.0 (05.12.2026)

Keine neuen npm-Abhängigkeiten für Filter, Sammellöschen oder Video. Die Sicherheitskorrekturen werden unverändert mitgeliefert. 91 lokale Tests bestehen; die neue Oberfläche wurde mit künstlichen Bildern und einem synthetischen Video im Browser geprüft.
