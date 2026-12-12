# ioBroker Ring Live

<img src="admin/ring-live.png" alt="Ring Live" width="160">

Ring-Türklingeln und Kameras in ioBroker: Klingeltastendruck, Bewegung, Geräteinformationen und Schnappschüsse – mit direkter Anmeldung einschließlich 2FA in den Adaptereinstellungen.

**Öffentliche Vorschau 0.14.0.** Dies ist ein unabhängiges Community-Projekt. Es besteht keine Verbindung zu Ring/Amazon oder eine offizielle Freigabe durch diese Unternehmen. Die Installation erfolgt über die GitHub-Releases. Der Adapter ist noch nicht im ioBroker-Adapterverzeichnis oder auf npm veröffentlicht.

[English introduction](docs/README.en.md) · [Datenpunkte](docs/DATAPOINTS.md) · [Technik und Herkunft](docs/ARCHITECTURE.md) · [Änderungen](CHANGELOG.md) · [Mitwirken](CONTRIBUTING.md)

## Funktionen und Grenzen

- Klingel- und Bewegungsimpulse mit Prüfung auf wiederholte Ereignis-IDs.
- Anmeldung mit Ring-Konto und Bestätigungscode; kein manuelles Token-Kopieren notwendig.
- Verschlüsselte Sitzung mit automatischer Speicherung erneuerter Zugangstoken.
- Geräteinformationen, Akkustand und WLAN-Informationen, soweit Ring sie liefert.
- Kameraübersicht im ioBroker Admin, manuelle Schnappschüsse und optionales Ereignisbild-Archiv.
- Standardbilder sowie einzelne Bilder aus einem kurz gestarteten Livestream („HD“).
- Tages- und Kalenderwochenfilter sowie Auswahl und gemeinsames Löschen sichtbarer Bilder.
- Einstellbare Aufbewahrungszeit und gemeinsames Speicherlimit für Ereignisbilder.
- Kurze MP4-Aufnahmen mit Ton, manuell und optional bei Klingeln oder Bewegung; getrennte Speichergrenzen.

Der Empfangskern verwendet Teile des Open-Source-Projekts Ring-MQTT; Herkunft und Anpassungen sind dokumentiert.

Nicht implementiert sind dauerhafte Videoanzeige, Gegensprechen, Licht-/Sirenensteuerung, Intercom, Alarmgeräte und Standort-Modi. Das Vorhandensein entsprechender Klassen in übernommenen Quellen bedeutet keine ioBroker-Unterstützung.

Mit einer Battery Doorbell Plus wurden Klingeln, Bewegung, Neustarts, Anmeldung und Schnappschüsse praktisch erprobt. Weitere Modelle und andere Installationen benötigen Rückmeldungen. Eine erfolgreiche Geräteabfrage beweist noch keinen funktionierenden Push-Empfang.

## Voraussetzungen

- ioBroker mit Node.js **ab 22.19.0**, js-controller **ab 7.0.0**, Admin **ab 7.7.22**.
- Praktisch geprüft wurde eine Docker-Installation mit Node.js 24 und Admin 8.3.15. Docker ist keine Voraussetzung.
- Ring-Konto mit Zugriff auf die Kamera, aktivierter 2FA und funktionierendem Internetzugang. Einschränkungen des Ring-Kontos, des Geräts oder eines Tarifs können Bildfunktionen beeinflussen.
- Für HD-Bilder ist ein ausführbares FFmpeg erforderlich. Der Adapter prüft die vom Ring-Client bereitgestellte Binärdatei und danach `ffmpeg` im Systempfad. Unterdrückte npm-Installationsskripte oder nicht unterstützte Plattformen können dessen Verfügbarkeit verhindern. Klingelereignisse und Standardbilder benötigen diese HD-Funktion nicht.

Die angegebenen Mindestversionen sind Paketanforderungen, keine Zusage, dass jede Kombination bereits mit Hardware getestet wurde.

## Installation der Vorschau

1. Ein ioBroker-Backup einschließlich Instanzdaten und Systemkonfiguration erstellen.
2. Die Datei `iobroker.ring-live-0.14.0.tgz` aus einem freigegebenen GitHub-Release herunterladen.
3. Im ioBroker Admin die manuelle Adapterinstallation öffnen und das lokale Paket installieren. Falls keine Instanz angelegt wird, eine Instanz von `ring-live` hinzufügen.
4. Die Instanz starten, auch wenn noch keine Anmeldung gespeichert ist.
5. Die Einstellungen öffnen und sich wie unten beschrieben anmelden.

Die Node-Abhängigkeiten werden bei der Paketinstallation über npm aufgelöst. Ring-Konto, 2FA und gegebenenfalls FFmpeg sind die oben beschriebenen Voraussetzungen. Es gibt keinen automatischen Eingriff in andere Ring-Adapter oder Container.

Alternative für erfahrene Nutzer auf dem ioBroker-Host:

```bash
cd /opt/iobroker
npm install /absoluter/pfad/iobroker.ring-live-0.14.0.tgz
iobroker upload ring-live
# Nur wenn noch keine Instanz existiert:
iobroker add ring-live
```

Befehle mit dem für die eigene ioBroker-Installation vorgesehenen Benutzer ausführen. Im Docker-Betrieb muss der Paketpfad im Container erreichbar sein. Die Installation aus dem GitHub-Hauptzweig ist für reproduzierbare Tests nicht empfohlen.

## Anmeldung und 2FA

1. Einstellungen der gestarteten Instanz öffnen.
2. Ring-E-Mail und Passwort eingeben; das Ersetzen einer bisherigen Anmeldung bestätigen.
3. **Bei Ring anmelden** wählen.
4. Den angeforderten sechsstelligen Bestätigungscode eingeben und bestätigen.
5. Nach erfolgreicher Anmeldung startet der Empfang automatisch.

Passwort und Code werden nicht als Adaptereinstellungen gespeichert. Das zur weiteren Anmeldung notwendige Token wird verschlüsselt im Instanzdatenverzeichnis gespeichert. Eine vorhandene Sitzung wird erst nach erfolgreicher Anmeldung ersetzt. Bei einem normalen Update oder Neustart ist kein neues Token erforderlich.

Token-Erneuerungen, die Client-Identität und die letzten Ereignis-IDs bleiben über Neustarts erhalten. Zur Wiederherstellung wird auch das ursprüngliche ioBroker-Systemgeheimnis benötigt. Sicherungen der vorherigen verschlüsselten Sitzung entstehen bei einer erneuten Anmeldung; eine alte Sitzung kann von Ring inzwischen ungültig gemacht worden sein.

## Kameraübersicht und Bilder

**Ring-Kameras** erscheint bei den Apps in der Admin-Seitenleiste. Die persönliche Menüsortierung des Admin hat Vorrang.

- **Standard:** Ring-Schnappschuss. Das Bild kann älter als das Ereignis sein oder durch Ring vorübergehend blockiert werden.
- **HD / Livebild:** Ein Bild aus einem kurz gestarteten Livestream. Die tatsächlich gelieferte Auflösung wird gespeichert, ohne Hochskalieren und ohne garantierte Mindestgröße. Auch quadratische Bilder sind möglich. Dies kann mehr Akku, Netzwerk und kurzzeitig Rechenleistung benötigen.
- Ereigniszeit, bekannte Aufnahmezeit und Empfangszeit werden getrennt angezeigt. Eine unbekannte Aufnahmezeit wird nicht durch einen anderen Zeitstempel ersetzt.
- Die Kameraübersicht ist keine laufende Videoübertragung. Ihr regelmäßiges Aktualisieren löst keine Bildaufnahme aus.

### Ereignisarchiv

Das Archiv ist zunächst ausgeschaltet. In den Einstellungen Kameras für **Klingeln** und/oder **Bewegung** auswählen; HD kann je Kamera zugeschaltet werden.

Voreinstellungen: **7 Tage**, **250 MiB insgesamt**, **30 Sekunden Mindestabstand für Bewegungsbilder**. Einstellbar sind 1–365 Tage, 10–1000 MiB und 5–3600 Sekunden. Zusätzlich gilt eine Grenze von 1000 Ereignisbildern pro Instanz.

Die Bereinigung erfolgt beim Start, vor neuen Bildern und stündlich. Älteste Bilder werden zuerst entfernt. Ausschalten beendet neue Aufnahmen; bestehende Bilder unterliegen weiterhin den Grenzen. Einzelne Archivbilder lassen sich nach Bestätigung löschen. Manuelle Schnappschüsse sind vom Archiv getrennt und werden in zwei wechselnden Dateien gespeichert.

Bildabrufe laufen getrennt vom Klingelimpuls. Ein fehlgeschlagenes Bild soll einen Klingelimpuls nicht verzögern.

## Bilder nach Zeitraum filtern und gesammelt löschen

Im geöffneten Bereich **Ereignisbilder** „Alle Tage“, „Ein Tag“ oder „Eine Kalenderwoche“ wählen. Für Tag/Woche ein Datum angeben und **Zeitraum anzeigen** betätigen. Eine Kalenderwoche läuft von Montag bis Sonntag; maßgeblich sind Ereignisempfang und Zeitzone des anzeigenden Browsers. Der Filter gilt vor der Seiteneinteilung.

Bilder einzeln markieren oder alle auf der sichtbaren Seite auswählen. **Markierte löschen** entfernt nur diese Auswahl; **Alle angezeigten Bilder löschen** betrifft nur die sichtbare Seite (maximal 20 Bilder), nicht alle Treffer auf anderen Seiten. Der Dialog nennt die Anzahl. Es gibt keinen Papierkorb; Ring-Aufnahmen bleiben unverändert. Neu eintreffende Bilder werden nicht nachträglich in die Auswahl aufgenommen.

## Kurze Videoaufnahmen mit Ton (neu in 0.10.0)

In der Kameraseite **Videoaufnahmen mit Ton → Video aufnehmen** starten. Die fertige MP4 kann nach Abschluss mit den Browser-Bedienelementen abgespielt oder einzeln gelöscht werden. Es gibt kein automatisches Abspielen. Der Player zeigt nur gespeicherte Aufnahmen, kein permanentes Livebild. Die UI nennt, ob eine Tonspur enthalten ist; ihr Inhalt hängt vom Gerät ab.

Voreinstellung: **10 Sekunden**, **7 Tage**, **250 MiB** getrennt von den Bildern. Einstellbar: 5–30 Sekunden, 1–365 Tage, 50–2000 MiB. Zusätzlich maximal 25 MiB pro Clip und 200 Videos pro Instanz. FFmpeg wird benötigt. Video wird seit 0.10.1 mit gleichmäßigen Zeitstempeln auf 15 Bilder pro Sekunde neu als H.264 codiert; der empfangene Ton wird als AAC synchronisiert. Die Neuaufbereitung benötigt während der Aufnahme zusätzliche Rechenleistung. Der Adapter nimmt kein Mikrofon des Browsers auf.

Automatische Aufnahme ist zunächst aus. In den Einstellungen Kameras für Klingeln und/oder Bewegung auswählen. Ein Mindestabstand von 60 Sekunden (einstellbar 30–3600) und ein einzelner Aufnahmeplatz begrenzen die Last. Laufende Aufnahmen werden nicht verlängert. Bilder des Ereignisses werden zuerst abgerufen; das Video beginnt danach, ohne Vorlauf und eventuell verzögert. Ein weiterer HD-/Livestream-Abruf kann währenddessen `busy` melden. Klingelimpulse werden unabhängig ausgelöst.

Die Bereinigung erfolgt beim Start, vor neuen Videos und stündlich. Ausschalten beendet neue automatische Videos; bestehende Aufnahmen unterliegen weiter den Grenzen. Die Videoaufnahme ist noch experimentell. Aufnahmen wurden am Gerät erprobt; die jüngste Korrektur gegen Bildfehler wurde lokal geprüft und muss mit einer neuen Kameraaufnahme bestätigt werden.

## Fehler eingrenzen

- **Keine Anmeldung:** Instanz starten und in den Einstellungen anmelden. Nie Token, Passwort oder Codes in ein Issue kopieren.
- **Geräte vorhanden, aber keine Ereignisse:** `info.connection` bestätigt nur die Geräteabfrage. Ring-App, reale Tastendrücke, `info.pushReceived`, `info.receiverStatus` und Diagnosezähler vergleichen.
- **`PHONE_REGISTRATION_ERROR`:** Die Push-Registrierung hat einen Fehler gemeldet. Die Meldung allein beweist weder einen ungültigen Ring-Token noch eine Docker-Ursache; spätere Wiederholungen können erfolgreich sein. Keine produktive Sitzung vorschnell löschen.
- **Kein Bild:** Kamera-/Kontoeinschränkungen, Standardqualität und `Snapshot.status` prüfen. `ffmpegMissing` betrifft die HD-Funktion.
- **Archivproblem:** Speicherplatz und Schreibrechte prüfen. Bei unlesbarem Archivindex wird das Archiv angehalten, statt unkontrolliert Dateien zu löschen.

Für einen Fehlerbericht die Vorlage verwenden und nur relevante, bereinigte Ring-Live-Logs anfügen. Mehr Details: [Sicherheit und Datenschutz](SECURITY.md).

## Entwicklung und Quellen

```bash
npm ci
npm test
npm pack
```

Tests verwenden synthetische Daten und kein Ring-Konto. Die FFmpeg-Prüfung kann ohne passende Binärdatei übersprungen werden; dies ersetzt keinen Hardwaretest. Einzelheiten und Änderungen am übernommenen Kern stehen in [ARCHITECTURE.md](docs/ARCHITECTURE.md) und `vendor/ring-mqtt/PROVENANCE.json`.

Eigenständiger Code steht unter MIT. Übernommene Quellen behalten ihre Lizenzhinweise; siehe [THIRD-PARTY-NOTICES.txt](THIRD-PARTY-NOTICES.txt). Das Projektlogo wurde selbst erstellt; enthaltene Marken bleiben Eigentum ihrer jeweiligen Inhaber.

## Sicherheitsstand 0.9.4

Die ursprünglich gemeldeten Abhängigkeitsbefunde wurden durch `tar@8.1.2` und den API-kompatiblen Sicherheitsfork `@eggjs/ip@2.1.0` korrigiert. Ring-Client und Push-Empfänger bleiben auf ihren bisherigen Versionen. Die betroffenen Zweige einschließlich ihres Ring-Clients werden ohne plattformspezifische FFmpeg-Binärdateien mitgeliefert, damit npm in einer ioBroker-Installation keine alten Unterabhängigkeiten zurückholt. FFmpeg wird bei erlaubten Installationsskripten für das Zielsystem bezogen.

Am 04.12.2026 meldete `npm audit --omit=dev` sowohl im Quellprojekt als auch nach einer unabhängigen Paketinstallation **0 bekannte Schwachstellen**. Dies ist eine zeitgebundene Prüfung, keine Garantie gegen unbekannte Sicherheitsfehler. Details: [Abhängigkeitsprüfung](docs/DEPENDENCY_REVIEW.md).

### Wiedergabe in 0.10.1

Der Player bleibt bei Aktualisierungen erhalten; das Zuklappen des Videobereichs löst keine automatische Pause aus. „Video öffnen“ öffnet die Datei zusätzlich separat. Der Streamstart fordert begrenzt weitere Schlüsselbilder an, um nach anfänglich verlorenen Paketen schneller wieder ein vollständiges Bild zu erhalten. Vorhandene Aufnahmen werden nicht verändert; Verbesserungen der Codierung gelten nur für neue Aufnahmen.

### Einheitliche Kameraaktionen (0.10.2)

Schnappschuss, Zeitraumfilter und Bildauswahl verwenden dieselben drei Spalten und 48 Pixel hohe Bedienelemente. Schmale Ansichten ordnen die Elemente untereinander an. Aufnahmeaktionen sind blau, Öffnen und Navigation dezent und Löschaktionen rot umrandet. Leere Bildarchive zeigen keine Auswahl-/Löschknöpfe; Seitennavigation erscheint nur bei mehreren Seiten. Bild- und Videoaktionen stehen jeweils in einer gemeinsamen Zeile. Empfang und Medienaufnahme sind gegenüber 0.10.1 unverändert.

### Kompakte Bildkarten (0.10.3)

In der Galerie stehen Ereignisart und kurze Ereigniszeit direkt am Bild. Die Auswahl heißt „Auswählen“. Unter „Details“ bleiben vollständige Ereigniszeit, Bildaufnahme, Bildempfang, Quelle und Auflösung erhalten. Unbekannte Aufnahmezeiten bleiben ausdrücklich unbekannt; Hinweise auf ältere Bilder stehen ebenfalls dort. Geöffnete Details und markierte Bilder bleiben beim Aktualisieren derselben Einträge erhalten.

### Videopakete und Bildfehler (seit 0.10.4)

Der SDP/RTP-Eingang von FFmpeg verwendet eine Sortierwarteschlange mit 2048 Paketen und bis zu einer Sekunde Wartezeit auf verspätete Pakete. Für den FFmpeg-Socket werden 4 MiB Puffer angefordert; das Betriebssystem kann diese Größe begrenzen. Es werden weder NAS-weite Kernelparameter noch Firewall- oder Routereinstellungen geändert. Eine höhere Pufferung kann den Beginn einer Aufnahme etwas verzögern.

Unter `<Gerät>.Video.diagnostics` stehen nach einem Abruf ausschließlich numerische Paket-/Decoderzähler. Die Beobachtung verändert keine empfangenen Medienpakete. FFmpeg-Textausgaben werden nur flüchtig auf bekannte Fehlermuster geprüft und nicht gespeichert oder ausgegeben. Kamera-Namen, SDP, IPs, Schlüssel, Token und Bilddaten werden nicht in diesen Bericht übernommen. Die Zähler gelten für den letzten Videoabruf seit Adapterstart.

Lokaler Vergleich mit synthetischem Video über die echte StreamingSession- und UDP-Weiterleitung des festgeschriebenen Ring-Clients: Jede 15. Videonachricht wurde um 300 ms verzögert, jede 30. zusätzlich dupliziert. Die ursprüngliche Pufferung führte zu vermissten Paketen und Decoderfehlern; mit der Korrektur blieben beide Werte bei null. Das ist ein reproduzierbarer Test dieses Übertragungsschritts, noch kein Nachweis für eine fehlerfreie Aufnahme auf jeder Ring-Installation. Eine neue Aufnahme am Gerät ist erforderlich; alte Clips bleiben unverändert.

## Kamerabild-Widget (0.13.0)

Der Adapter liefert eine Web Component für unterstützte Visualisierungen mit: Kameraauswahl, gespeicherte Bilder, automatische Aktualisierung und optionale Standard-Schnappschuss-Taste. Einrichtung und Grenzen stehen in [WIDGETS.md](docs/WIDGETS.md).

## Videoarchiv-Widget (0.13.0)

Das mitgelieferte Widget **Ring Live – Videoarchiv** zeigt gespeicherte Aufnahmen mit Datum und Ereignisart. Native Videosteuerung mit Ton, Auswahl älterer Aufnahmen und optionales separates Öffnen. Kein automatischer Aufnahme- oder Wiedergabestart. Neue Einträge unterbrechen die gewählte Aufnahme nicht. Einrichtung: [Widgets](docs/WIDGETS.md).

### Videoanfang ab 0.13.0

Die Aufnahme wartet auf ein vollständig empfangenes Schlüsselbild. Doppelte, zu späte und unvollständige Video-Pakete werden vor dem Decoder behandelt. Der Start kann dadurch später erfolgen; ohne geeignetes Startbild wird keine erfolgreiche Aufnahme gespeichert. Alte Videos bleiben unverändert. Neue numerische Zähler stehen unter Video.diagnostics.

## Livevideo mit Ton (0.14.0)

In der Kameraseite **Live ansehen** wählen und mit **Live beenden** stoppen. Der Stream endet auch beim Verlassen oder Ausblenden der Seite und nach spätestens zwei Minuten. Ton wird von der Kamera empfangen; der Browser kann einen zusätzlichen Klick auf Wiedergabe verlangen. Es wird kein Mikrofon des Browsers geöffnet und keine Aufzeichnung gespeichert.

In VIS-2 steht das Widget **Ring Live – Livevideo mit Ton** bereit. Eine Ring-Live-Kamera auswählen; im Editor bleibt der Abruf deaktiviert. Das vorhandene Bild- und Videoarchiv-Widget bleibt erhalten.

Die Übertragung nutzt WebRTC mit den vorhandenen Abhängigkeiten, ohne weitere Container und ohne zusätzlichen HTTP-Server. Browser und ioBroker-Host müssen sich direkt über UDP erreichen können, üblicherweise im gleichen LAN. Es gibt keinen TURN-Relay oder automatisch eingerichtete Routerfreigaben. Docker-Bridge-Netze, Reverse-Proxys allein und entfernte Zugriffe garantieren diese Verbindung nicht. Der verwendete H.264-Profiltyp und Opus beziehungsweise PCMU müssen vom Browser unterstützt werden; bei abweichendem H.264-Profil wird bei vorhandenem FFmpeg für den Browser umgerechnet (höchstens 1280 × 720, 15 Bilder/s). Das benötigt während des Livestreams zusätzliche Rechenleistung. Ohne geeigneten Codec oder FFmpeg wird der Abruf abgelehnt.

Ein einzelner Liveabruf belegt den Medienplatz. Gleichzeitige HD-Schnappschüsse, Clips oder weitere Zuschauer melden `busy`; Klingelereignisse und Standardbilder laufen unabhängig weiter. Ohne Lebenszeichen des Players endet die Sitzung spätestens nach 20 Sekunden. SDP, ICE-Adressen und Sitzungsschlüssel werden nicht als Datenpunkte, Protokolle oder Dateien gespeichert. Die neue Funktion benötigt noch einen praktischen Test an einer Ring-Kamera.
