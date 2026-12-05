# Mitwirken

Danke für nachvollziehbare Fehlerberichte und kleine, gezielte Änderungen.

1. Node.js gemäß `package.json` installieren und `npm ci` ausführen.
2. `npm test` ausführen; Tests dürfen kein echtes Ring-Konto und keine produktive Sitzung benötigen.
3. Bei Änderungen am Empfang Registrierung, Token-Rotation, Neustart und Duplikatprüfung erhalten. Einen echten Hardwaretest getrennt dokumentieren.
4. Bei UI-Änderungen Tastaturbedienung, sichtbaren Fokus, schmale Ansichten und ehrliche Bildzeit-/Auflösungsangaben prüfen.
5. Keine persönlichen Daten, Bilder oder Sitzungen committen. Neue Abhängigkeiten begründen und Lizenzhinweise erhalten.

Übernommene Dateien nicht stillschweigend als eigenen Code ausgeben. Herkunft und Anpassungen in `vendor/ring-mqtt/PROVENANCE.json`, Tests und `THIRD-PARTY-NOTICES.txt` nachvollziehen. Laufzeitänderungen separat von Dokumentationsänderungen halten.

Ein Pull Request soll Problem, Änderung und ausgeführte Prüfungen nennen. Weitere Modelle bitte mit Modellkennung, Versionen und getrennten Ergebnissen für Klingeln, Bewegung und Bilder melden. Keine vertraulichen Ring-Antworten anhängen.

## Freigabe

Versionen in `package.json`, `io-package.json` und `npm-shrinkwrap.json` synchron halten, Changelog aktualisieren, saubere Installation und Tests durchführen. `npm pack --dry-run` und Archivinhalt prüfen. Ein GitHub-Release wird ausdrücklich als Vorabversion markiert. npm-Veröffentlichung und Aufnahme in das ioBroker-Adapterverzeichnis sind getrennte Schritte und werden nicht automatisch durch diese CI ausgeführt.

Nach `npm ci` werden die korrigierten Unterabhängigkeiten durch `npm pack` reproduzierbar gebündelt. Bei einem abgebrochenen Packvorgang `node scripts/restore-bundle.cjs` ausführen. Bei Änderungen am Build auch die Installation des Tarballs in einem unabhängigen npm-Projekt prüfen.
