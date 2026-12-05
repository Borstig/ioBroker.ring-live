# Ring Live 0.10.5 — öffentliche Vorschau

Ring-Türklingeln und Kameras für ioBroker: Klingel- und Bewegungsereignisse, Bilder und kurze Videos mit Ton. Integrierte Anmeldung mit 2FA.

## Enthaltene Funktionen

- Klingel- und Bewegungsereignisse mit Erkennung wiederholter Ereignis-IDs.
- Anmeldung in den Adaptereinstellungen mit 2FA, verschlüsselter Sitzung und automatischer Token-Erneuerung.
- Geräteinformationen, Akkustand und WLAN-Informationen, soweit Ring sie bereitstellt.
- Kameraübersicht im Admin, Standard- und HD-Schnappschüsse sowie optionales Ereignisbild-Archiv.
- Tages- und Wochenfilter, Bildauswahl und gemeinsames Löschen.
- Kurze MP4-Aufnahmen mit Ton, manuell und optional bei Klingeln oder Bewegung.
- Einstellbare Aufbewahrungszeiten und Speichergrenzen für Bilder und Videos.

Der Empfangskern verwendet Teile des Open-Source-Projekts Ring-MQTT; Herkunft und Anpassungen sind dokumentiert.

## Installation

`iobroker.ring-live-0.10.5.tgz` herunterladen und über die manuelle Adapterinstallation im ioBroker Admin installieren. Anschließend die Instanz starten und in den Einstellungen bei Ring anmelden. Ein manuelles Kopieren von Token ist nicht erforderlich.

Voraussetzungen: Node.js ab 22.19.0, js-controller ab 7.0.0 und Admin ab 7.7.22. Für HD-Bilder und Videos wird FFmpeg benötigt. Weitere Einzelheiten stehen in der README.

## Vorschau und bekannte Grenzen

Klingeln, Bewegung, Anmeldung, Schnappschüsse und Neustarts wurden mit einer Battery Doorbell Plus praktisch getestet. Weitere Geräte und Installationen benötigen Rückmeldungen. Dauerhaftes Livevideo, Gegensprechen sowie die Steuerung von Alarmgeräten, Licht und Sirenen sind nicht enthalten.

Die Videoaufnahme ist noch experimentell. Die jüngste Korrektur gegen Bildfehler wurde in einem reproduzierbaren lokalen RTP-Test geprüft; die Bestätigung mit einer neuen Kameraaufnahme steht noch aus. Automatische Bild- und Videoarchive sind zunächst ausgeschaltet.

96 lokale Tests bestanden unter Node.js 22.19.0 und 24; auch die unabhängige Paketinstallation wurde geprüft. Die letzte Abhängigkeitsprüfung meldete keine bekannten Schwachstellen. Die öffentlichen GitHub-Prüfergebnisse stehen unter Actions.

Ring Live ist ein unabhängiges Community-Projekt und kein offizielles Produkt von Ring oder Amazon.
