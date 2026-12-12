# Architektur und Herkunft

## Datenweg

```text
Ring / Push-Dienst
       │
       ▼
separater Node-Unterprozess
  @tsightler/ring-client-api + übernommene Ring-MQTT-Geräteverarbeitung
       │ privater Node-IPC-Kanal
       ▼
ioBroker-Hauptprozess
  verschlüsselte Sitzung → Ereignis-ID-Prüfung → Datenpunkte / Automationen
                          └→ begrenzte Bildwarteschlange → ioBroker-Dateispeicher
```

Der Unterprozess isoliert die Singletons des ursprünglichen Laufzeitkerns. Es wird keine MQTT-Verbindung aufgebaut. Eine interne Kompatibilitätsvariable heißt weiterhin `mqttConnected`; sie ermöglicht den übernommenen Wartungs-/Veröffentlichungspfad und bezeichnet hier keinen Brokerstatus.

## Übernommene Quellen

Basis: [Ring-MQTT 5.9.3](https://github.com/tsightler/ring-mqtt/tree/v5.9.3), Commit `d28fdbd56a850d57cce2fdf43a438033e78f1e6b`. `vendor/ring-mqtt/PROVENANCE.json` enthält Herkunft, Dateiliste, ursprüngliche Git-Blob-Prüfsummen und Anpassungen. Tests vergleichen die erhaltenen Originalquellen damit. Veränderte Konfigurations-/Medienmodule werden getrennt von erhaltenen Originaldateien dokumentiert.

Direkte Ring-Abhängigkeit: `@tsightler/ring-client-api@14.3.1-beta.0`; Push-Empfänger: `@eneris/push-receiver@4.3.1` im festgeschriebenen Abhängigkeitsbaum. Diese Versionen sind bewusst reproduzierbar festgelegt. Sie sind keine Behauptung, dass dies langfristig die einzigen funktionierenden Versionen sind.

Die Konfiguration liegt im Speicher des Unterprozesses; Sitzung und Token-Rotation werden im Hauptprozess persistiert. Der ursprüngliche Snapshot-Automatismus, MQTT/Home-Assistant-Ausgabe und go2rtc werden nicht gestartet. Für Bilder gibt es eigene begrenzte Anfragen und eine kurzlebige FFmpeg-Verarbeitung für Livebilder.

Der Push-Socket wird gezielt auf IPv4 begrenzt. Diagnose-Hooks beobachten Registrierung und Zustellung, übertragen aber nur erlaubte Statusfelder und Zähler. Dies ist eine Anpassung dieses Projekts, keine nachgewiesene allgemeine Lösung für alle Ring-Installationen.

## Sitzung und Ereignisse

Token-Rotationen werden serialisiert und atomar verschlüsselt gespeichert und anschließend gegenüber dem Unterprozess bestätigt. Ein erzwungener Abbruch kann eine noch nicht übertragene Rotation verlieren. Die Entschlüsselung benötigt das ursprüngliche ioBroker-Systemgeheimnis.

Die letzten je 128 Klingel- und Bewegungs-IDs werden vor Ausgabe des Impulses persistiert. Damit werden Wiederholungen innerhalb dieses gespeicherten Fensters auch nach einem Neustart unterdrückt; dies ist keine unbegrenzte Exactly-once-Garantie.

Archivbilder liegen im ioBroker-Dateispeicher unter der jeweiligen Instanz. Der lokale Archivindex wird atomar gespeichert. Alter, Dateigröße, Anzahl, Pfade und Bilddaten werden begrenzt. Ein beschädigter Index hält das Archiv an. Unbekannte Bildaufnahmezeiten bleiben unbekannt.

## Einordnung des ursprünglichen Empfangsproblems

In einer Installation lieferte Ring-MQTT Klingelereignisse, während der damalige ioBroker-Ring-Adapter und mehrere frühe Testvarianten keine Ereignisse lieferten. Der hier verwendete vollständige Laufzeitpfad mit eigener Anmeldung und zusammengehöriger gespeicherter Client-Identität funktionierte schließlich.

Damit ist **nicht bewiesen**, dass Docker, Node.js, IPv6, ein auf einem Mac erzeugtes Token oder eine einzelne Bibliotheksversion die Ursache war. Mehrere isolierte Vergleiche konnten diese Vermutungen nicht bestätigen. Dieses Projekt dokumentiert einen funktionierenden Ansatz, keinen abschließend isolierten Fehler im anderen Adapter.

## Sicherheitskorrekturen und reproduzierbare Paketierung (0.9.4)

`werift@0.22.9` bleibt unverändert; seine `ip`-Abhängigkeit verwendet den API-kompatiblen Sicherheitsfork `@eggjs/ip@2.1.0`. `ffmpeg-for-homebridge@2.2.2` verwendet `tar@8.1.2`. Die Standardauflösung der Quelldateien wird zunächst durch gezielte npm-Overrides gesteuert. Da Overrides eines installierten Unterpakets im übergeordneten ioBroker-Projekt nicht gelten, werden der festgeschriebene Ring-Client und die betroffenen Zweige im Installationspaket mitgeliefert.

Vor dem Packen werden nur die beiden Abhängigkeitsdeklarationen der installierten Pakete angepasst. Deren JavaScript-Implementierungen werden nicht verändert. `prepare-bundle.cjs` prüft die tatsächlichen Versionen und entfernt vorübergehend lokale FFmpeg-Binärdateien und den Downloadcache aus dem Packbaum; `restore-bundle.cjs` stellt sie nach dem Packen wieder her. Bei unterbrochenem Packvorgang diesen Wiederherstellungsbefehl manuell ausführen. Die temporäre Zustandsdatei wird nicht gepackt.

Eine unabhängige Installation des Tarballs wird geprüft, weil ein grüner Audit nur im Entwicklungsverzeichnis die spätere ioBroker-Auflösung nicht belegt. Tests prüfen STUN-Adresskodierung für IPv4/IPv6, Beispiele aus dem IP-Advisory, FFmpeg-kompatible Archivextraktion und die Begrenzung von Symlink-Ausbrüchen. Ein Hardwaretest der neuen Abhängigkeitskombination bleibt erforderlich.

## Video-RTP-Puffer und Diagnose (0.10.4)

Der Ring-Client reicht empfangene RTP-Pakete an lokale FFmpeg-UDP-Eingänge weiter. Die Zusatzoptionen werden pro Videoaufnahme an den vorhandenen SDP-Demuxer übergeben; es gibt keinen neuen Server, keinen alternativen Ring-Login und keine Veränderung am Ereignis-/Push-Empfang. Die direkte H.264/AAC-Aufbereitung aus 0.10.1 bleibt bestehen.

Der passive Beobachter zählt Sequenzlücken und Wiederholungen in begrenzten Fenstern pro SSRC. Er hält keine Video-Payloads. Ein temporärer Hook auf `FfmpegProcess.writeStdin` hängt nur für den zum aktuellen Ausgabepfad gehörenden FFmpeg-Prozess einen Fehlerzähler an dessen stderr. Hooks und Subscriptions werden am Aufnahmeende wieder entfernt. Nur festgelegte begrenzte Zahlenwerte passieren den privaten IPC-Kanal und werden in ioBroker veröffentlicht.

Die Integrationstests verwenden einen synthetischen H.264-/PCMU-Sender, echte UDP-Sockets und die vorhandene `StreamingSession`. Sie benötigen kein Ring-Konto. Die Vergleichsgruppe verwendet die bisherige Pufferung; die Testgruppe dieselben absichtlich verzögerten/duplizierten Pakete und die korrigierten Pufferoptionen. Der Test belegt den Umgang mit später eintreffenden Paketen, nicht automatisch die tatsächliche Verlustursache eines NAS.

Primärquellen: [FFmpeg-SDP/RTP-Implementierung, Version 8.0](https://github.com/FFmpeg/FFmpeg/blob/n8.0/libavformat/rtsp.c) und [Ring-MQTT-Dokumentation des früheren Werift-Videowegs](https://github.com/tsightler/ring-mqtt/wiki/Video-Streaming/6ba851021435dc3ce2176672cbc6871efbaee6bd).

## Video-Startschutz (0.13.0)

Eine Aufnahme bekommt einen lokalen VideoStartGate vor der RTP-Weiterleitung an FFmpeg. Er entfernt doppelte oder bereits überholte Video-RTP-Pakete, sortiert bis zu 750 ms verspätete Pakete und prüft zusammenhängende H.264-Zugriffseinheiten mit Single-NAL, STAP-A und FU-A (RFC 6184, nicht verschachtelter Modus). Der erste empfangene Frame dient nur als Grenzmarkierung. Freigegeben wird nach 500 ms Empfänger-Anlaufzeit erst ein vollständig empfangenes IDR mit bekannten SPS/PPS. Fehlende Fragmente oder unbekannte Bildanfänge werden nicht an den Decoder weitergereicht. Nach Verlust eines Referenzbilds wartet das Video erneut auf ein vollständiges IDR, statt abhängige Bilder beschädigt zu codieren. Schlüsselbild-Anforderungen sind zeitlich und zahlenmäßig begrenzt.

Nur im lokalen UDP-Zweig wird eine lückenlose eigene RTP-Sequenzfolge verwendet: verworfene Duplikate oder Frames sollen FFmpeg nicht als einen Umlauf mit 65535 fehlenden Paketen erscheinen. Die Eingangsbuffer werden nicht verändert. Originale Ring-/WebRTC-Ereignisse und Klingelimpulse sind davon getrennt. Eingangs-SDP wird nicht protokolliert; nur SPS/PPS-NALs von jeweils höchstens 8 KiB dürfen kurzzeitig im Speicher liegen.

Die Grenzen sind 2 MiB/2048 Pakete für die Sortierwarteschlange, 2 MiB für ein Bild und 128 KiB/200 Pakete beziehungsweise zwei Sekunden für den Audio-Vorlauf. Ton vor dem ersten akzeptierten Bild wird verworfen; dessen passende Empfangszeit wird beim gemeinsamen Start berücksichtigt. Danach bleibt Ton kontinuierlich. Stop/Timeout entfernt sämtliche Timer, Buffer und Hooks. Die Aufnahmedauer zählt ab den freigegebenen Medien, ohne nachträglichen festen Sekundenschnitt; fehlt ein Startbild, wird keine erfolgreiche Aufnahme behauptet. FFmpeg erhält zusätzlich strenge Fehlererkennung ohne Bildfehler-Verdeckung.

Der reproduzierbare Test nutzt die echte festgeschriebene StreamingSession, echten UDP-Transport und FFmpeg. Im ersten IDR fehlt absichtlich ein Fragment; außerdem kommen um 300 ms verspätete Pakete und um 1100 ms verspätete Duplikate. Die Baseline meldet Decoderfehler, der geschützte Weg muss ohne solche Fehler beginnen und eine vollständige Aufnahme mit Ton liefern. Ein neuer Ring-/NAS-Hardwaretest bleibt erforderlich.

Quellen: https://www.rfc-editor.org/rfc/rfc6184.html und https://ffmpeg.org/ffmpeg-codecs.html (err_detect).


## Receive-only live video (0.14.0)

`LiveVideo` owns at most one ephemeral peer in the existing Ring worker. Browser offers contain exactly one recvonly audio and one recvonly video section, no data channels; signaling is bounded at 64 KiB. Codec filtering compensates for the pinned werift MIME-only matcher: an explicitly compatible H.264 profile/packetization and the Ring-selected Opus or PCMU codec survive. When only a baseline browser profile matches, FFmpeg re-encodes video only to at most 720p/15 fps and forwards RTP through a loopback-only UDP socket; camera audio remains Opus/PCMU. Without FFmpeg or a compatible profile, startup fails explicitly. This fallback uses additional CPU but no persistent media files. VideoStartGate forwards a complete IDR with parameter sets and bounded reordered packets; timestamps remain unchanged. The local peer's RTP sender assigns its own SSRC and payload type. Browser RTCP feedback requests Ring keyframes at most once per second, with a four-second periodic recovery request.

The main adapter accepts only the three live commands from Admin, web or VIS-2 adapter origins with a known camera, a per-viewer random owner ID and per-session random key for lease/stop. IPC responses resolve separate bounded request maps rather than awaiting camera work in the notification queue. The worker reserves the media slot synchronously and rejects competing HD/video/live calls; standard snapshots and push reception are unchanged.

A start deadline, connection deadline, 20-second heartbeat lease and 120-second absolute limit close peer, gate and Ring call. Late start completions stop their Ring call. The browser closes tracks/peer/timers on hide, page exit, widget detach, camera change and edit mode. All signaling and media remain ephemeral; there are no live URLs, files, states, logs, microphone permissions or external signaling/relay services. ICE uses local candidates only; reachability and codec support remain explicit limits.
