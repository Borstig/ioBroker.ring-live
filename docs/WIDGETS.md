# Ring Live – Kamerabild als Web Component

Ab 0.11.1 liefert Ring Live das Widget **Ring Live – Kamerabild** mit. Es wird über `common.webComponents` registriert. Voraussetzung ist eine Visualisierung mit Unterstützung für ioBroker Web Components, bei VIS mindestens **1.6.1**; für VIS-2 mindestens **2.20.7**. Ältere Hosts können den Adapter weiter nutzen, bieten dieses Widget aber nicht an.

## Einrichtung

1. Ring Live 0.11.1 installieren und die Visualisierung beziehungsweise den Editor neu laden.
2. In VIS das Widget-Set **webcomponents** öffnen, in VIS-2 nach **Ring Live – Kamerabild** suchen.
3. Unter **Ring-Live-Kamera** das Geräteobjekt auswählen, zum Beispiel `ring-live.0.doorbell_123456` – keinen einzelnen Datenpunkt.
4. Als Bildquelle das neueste Bild, den manuellen Schnappschuss, das letzte Klingelbild oder das letzte Bewegungsbild auswählen.
5. Für VIS **Dateizugriff: VIS / Web** belassen. Nur bei Einbettung im ioBroker Admin **ioBroker Admin** wählen.

Der Web-Adapter muss die gespeicherten Dateien der Ring-Live-Instanz für den angemeldeten Benutzer bereitstellen. Es werden keine Zugriffsrechte geändert, keine öffentlichen Bildendpunkte angelegt und keine Zugangsdaten in URLs geschrieben. Die gewohnte Web-Anmeldung und die ioBroker-Dateiberechtigungen gelten. Ein Reverse-Proxy-Präfix wird aus der Adresse des Widget-Moduls übernommen.

## Verhalten

Das Widget zeigt bereits gespeicherte Bilder an. Es abonniert die Datenpunkte der ausgewählten Kamera und aktualisiert das Bild erst bei neuen Bilddaten. Es fragt die Ring-Kamera weder beim Öffnen noch in einem Zeitintervall ab.

Die optionale Taste fordert ein **Standardbild** an. Klingel- und Bewegungsbilder entstehen nur, wenn das Ereignisarchiv für diese Kamera im Adapter aktiviert ist. HD-Ereignisbilder werden mit ihrer gespeicherten Auflösung angezeigt. Es werden keine zusätzlichen HD-Streams gestartet. Im Bearbeitungsmodus ist die Taste deaktiviert.

Bei bekannter Aufnahmezeit steht **Aufgenommen** am Bild. Meldet Ring keine Aufnahmezeit, steht dort ausdrücklich **Empfangen**, mit der lokalen Speicherzeit. Eine unbekannte Aufnahmezeit wird nicht erfunden.

Titel, Zeit und Taste sind einzeln abschaltbar. Vollständige Darstellung oder randfüllender Zuschnitt sind wählbar. Farben folgen dem Host-Theme. Die Taste ist mit Tastatur bedienbar und hat einen sichtbaren Fokus. Ohne Bild oder bei fehlenden Dateirechten erscheint ein Hinweis.

## Prüfstand

Manifest und Registrierung werden gegen `@iobroker/web-components` 0.8.0 geprüft. Lokale DOM-Tests prüfen Abonnements, Kamerawechsel, Bildwechsel ohne Fokusverlust, Editor-Schutz und sichere Dateipfade. Der Test in einer echten VIS-/VIS-2-Installation steht noch aus. Das Kamerabild ist kein permanenter Livestream.

Entwickler: `npm ci`, `npm run build:widgets`, `npm run test:widgets`, `npm test`, `npm pack`. Die fertige Browserdatei liegt im Paket; Nutzer benötigen keine Build-Werkzeuge. Die Web-Component-Basisklasse wird mitgeliefert, ohne zusätzliche Laufzeit-Abhängigkeit des Empfangskerns.

Die Registrierung verwendet seit 0.11.1 bewusst einfache Manifest-Dateipfade: VIS-2 2.20.8 überspringt das neuere Objektformat. Diese Version wurde auf der Installation per MCP festgestellt; die Formatkorrektur wurde anhand ihres veröffentlichten Widget-Host-Codes geprüft.

## Videoarchiv-Widget ab 0.12.0

**Ring Live – Videoarchiv** erscheint in der Widget-Gruppe **Ring Live**. Kamera auswählen und **Dateizugriff: VIS / Web** belassen. Das Widget zeigt die bereits gespeicherten Aufnahmen dieser Kamera, bis zur Archivgrenze von 200 Einträgen, mit Ereignisart, Datum und Dauer. Eine native Auswahlliste wählt die Aufnahme. Der Videoplayer bietet Play/Pause, Lautstärke, Positionsregler und die vom Browser unterstützte Vollbildfunktion. **Video öffnen** öffnet die Datei bei Bedarf separat.

Es gibt kein automatisches Abspielen und keine automatische Aufnahme beim Öffnen. Ton wird nicht künstlich stummgeschaltet; ob hörbarer Ton enthalten ist, hängt von der Aufnahme und den Lautstärkeeinstellungen ab. Der Player verwendet `preload="none"` und keinen Poster-Download. Neue Aufnahmen unterbrechen eine laufende Wiedergabe nicht. Verschwindet die gewählte Aufnahme durch Löschung oder Ablauf, stoppt der Player und meldet das. Verlassen der Ansicht stoppt die Wiedergabe und gibt die Mediendatei frei. Der Editor lädt und spielt kein Video.

Das Widget liest nur `Video.archive` und die Kamerabezeichnung. Es benötigt keine neuen Admin-Nachrichten oder Zugangsdaten. Die Aufnahme- und Löschfunktionen des Admin bleiben unverändert. Die Zeitauswahl bezeichnet das auslösende Ereignis; `receivedAt` bleibt der getrennte lokale Speicherzeitpunkt. Titel, Tonspur-/Dauerinformation und Öffnen-Link sind optional.

Für diese Komponente muss Ring Live mindestens 0.12.0 installiert sein. VIS-2 2.20.8 bleibt durch die Manifest-Dateipfade unterstützt. Lokale DOM-Tests prüfen die stabile Wiedergabeauswahl, sichere Dateipfade, fehlende Schreib-/Play-Befehle und die Freigabe beim Verlassen. Die Wiedergabeprüfung im echten Browser am Ring-Gerät steht noch aus.

## Kompakte Bildquellen-Auswahl (0.12.1)

Optional lässt sich **Bildquelle im Widget auswählen** aktivieren. Dann steht über dem vorhandenen Bild genau eine Auswahlliste: **Neuestes**, **Klingeln**, **Bewegung**. Es kommen keine zusätzlichen Bildkacheln dazu. Bei fest eingestellter manueller Schnappschussquelle wird diese zusätzlich angeboten. Ein Wechsel liest nur bereits gespeicherte Bilder; die Wahl bleibt bei neuen Bildern erhalten. Im Editor ist die Auswahl deaktiviert. Die Schnappschuss-Taste wechselt bei aktivierter Auswahl auf Neuestes, damit der neue manuelle Abruf sichtbar wird. Bestehende Widgets behalten ohne Aktivierung ihr Layout. Videoaufnahmen oder deren Konfiguration werden dadurch nicht aktiviert.
