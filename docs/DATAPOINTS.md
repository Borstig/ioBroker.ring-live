# Datenpunkte

Präfix: `ring-live.<Instanz>`. Geräte heißen `doorbell_<Ring-ID>` beziehungsweise `camera_<Ring-ID>`. Die Beispiele verwenden bewusst eine fiktive ID.

## Ereignisse

| Relativer Datenpunkt | Bedeutung |
| --- | --- |
| `doorbell_<ID>.press` | Bestätigter Klingelimpuls, ungefähr eine Sekunde |
| `doorbell_<ID>.lastEventId` | Zuletzt verarbeitete Klingel-ID als Text |
| `doorbell_<ID>.lastReceived` | Lokale Empfangszeit, Unix-Millisekunden |
| `<Gerät>.motion` | Bestätigter Bewegungsimpuls, ungefähr eine Sekunde |
| `<Gerät>.lastMotionEventId` | Zuletzt verarbeitete Bewegungs-ID als Text |
| `<Gerät>.lastMotionReceived` | Lokale Empfangszeit, Unix-Millisekunden |

Die Impulse nicht als dauerhafte Zustände interpretieren. Ereignis-IDs bleiben Text, um große IDs ohne Zahlenrundung zu erhalten.

## Geräteinformationen

Unter `<Gerät>.Info`: `kind`, `model`, `description`, `battery_percentage`, `second_battery_percentage`, `wifi_name`, `latest_signal_strength` (dBm), `latest_signal_category`, `firmware`, `external_connection`, `hasBattery`, `hasLight`, `hasSiren`.

Dies sind zuletzt gelieferte Informationen; fehlende Werte bleiben unbekannt. Fähigkeitsmerkmale sind keine Steuerbefehle. Die vorhandenen Health-Abfragen des übernommenen Kerns werden beobachtet, ohne dafür einen zusätzlichen Abfragezyklus einzuführen.

## Manuelle Schnappschüsse

Unter `<Gerät>.Snapshot`:

| Feld | Bedeutung |
| --- | --- |
| `request` | `true` mit `ack: false` schreiben, um ein Standardbild anzufordern |
| `status` | Abrufstatus, zum Beispiel `ready`, `blocked`, `offline` oder `ffmpegMissing` |
| `url`, `file` | Relative Admin-Dateiadresse beziehungsweise ioBroker-Dateipfad |
| `moment` | Bildaufnahmezeit laut Ring, soweit bekannt |
| `receivedAt` | Lokale Empfangszeit des Bildes |
| `quality` | `standard` oder `hd` (Livebildquelle) |
| `width`, `height` | Tatsächliche Pixelmaße |

Ein fehlgeschlagener Abruf ersetzt nicht das vorherige gültige Bild. Zwei wechselnde Dateien begrenzen den manuellen Bildspeicher.

## Archiv / VIS

`<Gerät>.Archive.count` zählt die gültigen gespeicherten Bilder. Die Gruppen `Archive.latest`, `Archive.doorbell` und `Archive.motion` enthalten jeweils:

| Feld | Bedeutung |
| --- | --- |
| `available` | Passendes Bild vorhanden |
| `url`, `file` | Adresse beziehungsweise Dateipfad des neuesten passenden Bildes |
| `kind` | `ding` oder `motion` |
| `eventAt` | Lokale Empfangszeit des auslösenden Ereignisses |
| `capturedAt` | Bildaufnahmezeit laut Ring, sonst `null` |
| `receivedAt` | Lokale Empfangszeit des Bildes |
| `quality` | `standard` oder `hd` |
| `width`, `height` | Tatsächliche Pixelmaße |

Alle Archivpunkte sind schreibgeschützt. Erst nach Speicherung werden neue URLs veröffentlicht. Löschung, Ablauf und Neustart aktualisieren sie; ohne Bild werden URL/Datei leer, `available` falsch und Zeiten/Maße `null`. Lesen löst keine Bildaufnahme aus.

## Diagnose

| Datenpunkt | Bedeutung |
| --- | --- |
| `info.connection` | Ring-Geräte geladen; kein Nachweis funktionierender Push-Zustellung |
| `info.pushReceived` | Seit Start ein Klingelereignis empfangen |
| `info.motionReceived` | Seit Start ein Bewegungsereignis empfangen |
| `info.pushStatus` | Empfangsphase, z. B. `waiting`, `originalReady`, `received`, `runtimeFailed` |
| `info.receiverStatus`, `info.receiverLastSignal` | Status des Push-Empfängers |
| `info.receiverMessageCount` | Entschlüsselte Nachrichten vor der Ring-Verarbeitung |
| `info.decryptErrorCount` | Gemeldete Entschlüsselungsfehler |
| `info.registrationRetryCount` | Fehlgeschlagene Push-Registrierungsversuche |
| `info.rawPushCount`, `info.notificationCount` | Nachrichten-/Benachrichtigungszähler |
| `info.lastNotificationKind` | Zuletzt verarbeitete Ereignisart |
| `info.pushNetwork` | Diagnose der Push-Adressfamilie |
| `info.registration` | Gefilterter Registrierungsbericht als JSON ohne Token oder Push-Schlüssel |

Zähler beginnen beim Start neu. Wiederholte Zustellungen können gezählt werden, obwohl die Ereignis-ID-Prüfung einen zweiten Impuls verhindert.

## Kurze Videos (0.10.0)

Unter `<Gerät>.Video`: `request` (`true`, `ack: false`) startet eine manuelle Aufnahme mit der eingestellten Dauer; `status` meldet zum Beispiel `recording`, `saved`, `busy` oder `ffmpegMissing`. `url` zeigt das neueste noch aufbewahrte Video; `receivedAt` ist der lokale Speicherzeitpunkt. `duration` ist die tatsächliche MP4-Dauer in Sekunden, `hasAudio` zeigt eine enthaltene Tonspur. Ein abgelehnter Abruf ersetzt die vorherige gültige Aufnahme nicht. Bei Löschung/Ablauf werden die Metadaten auf die vorherige gültige Aufnahme zurückgesetzt oder geleert.

### Video-Paketzähler (0.10.4)

`<Gerät>.Video.diagnostics` ist ein schreibgeschützter JSON-Zustand für den letzten Abruf seit Start:

- `packets`, `forwarded`, `sendErrors`: beobachtete Eingangs-/Weiterleitungsversuche und Socketfehler.
- `duplicates`, `outOfOrder`: doppelte beziehungsweise nachträglich eingetroffene Sequenznummern.
- `gaps`, `recovered`, `unrecovered`: erkannte Sequenzlücken und später nachgelieferte Pakete. `unrecovered` ist eine Schätzung am Aufnahmeende; noch unterwegs befindliche Pakete und das begrenzte Beobachtungsfenster sind zu berücksichtigen. Keine Aussage über die Zeit vor dem ersten Paket.
- `keyFrames`: erkannte IDR-Schlüsselbilder.
- `ffmpegMissed`, `decoderErrors`, `jitterOverruns`, `delayFlushes`, `bufferLimited`: Zähler bekannter FFmpeg-Meldungen. Eine begrenzte Puffergröße allein beweist keinen Paketverlust.

Es werden keine Sequenznummern, SSRCs, RTP-Zeitstempel, Videoinhalte, Netzwerkadressen oder Zugangsdaten ausgegeben. Rohzähler können wiederholte Zustellungen zählen. Fehlende beziehungsweise null Zähler beweisen für sich allein keine sichtbare Bildqualität.

### Videoarchiv für Widgets (0.12.0)

`<Gerät>.Video.archive` ist ein schreibgeschützter JSON-Zustand: `{ "version": 1, "available": true, "entries": [...] }`. Pro Kamera enthält er höchstens 200 vorhandene Einträge innerhalb der Aufbewahrungszeit, neueste zuerst. Einträge enthalten nur `file` (ioBroker-Dateipfad mit Instanzpräfix), `eventAt`, `receivedAt`, `kind` (`ding`, `motion`, `manual`), `duration` und `hasAudio`. Keine Ring-URL, Token, Schlüssel oder Videoinhalte.

Speicherung, Wiederherstellung, Löschung und Bereinigung aktualisieren die Liste. Ist das Archiv nicht verfügbar, ist `available` falsch und `entries` leer. Lesen löst keine Aufnahme aus. Es gelten die Datenpunkt-Leserechte; für das Abspielen zusätzlich die Dateirechte und Anmeldung des Web- beziehungsweise Admin-Hosts.

### Sauberer Videoanfang (0.13.0)

Video.diagnostics enthält zusätzlich gateDuplicates (vor FFmpeg entfernte Doppelpakete), gateLate (zu spät verworfene Pakete), gateDroppedFrames (nicht freigegebene Bilder), gateKeyFrames (Freigaben ab vollständig empfangenem IDR), gateResyncs (Rücksetzungen bei Quell-/Pufferwechsel) und gateStartMs (Wartezeit bis zum ersten freigegebenen Bild). Auch diese Angaben sind ausschließlich begrenzte numerische Zähler, keine Bilddaten oder Zugangsdaten. Die bisherigen Roh-Paketzähler können weiterhin Übertragungsverluste zeigen, selbst wenn der lokale Decoder keine beschädigten Bilder mehr erhält.
