# Sicherheit und Datenschutz

## Vertrauliche Meldungen

Bitte keine Zugangsdaten, Schwachstellendetails mit ausnutzbaren Geheimnissen oder private Bilder in öffentliche Issues stellen. Wenn das Repository veröffentlicht ist und GitHub Private Vulnerability Reporting aktiviert wurde, dessen **Security → Report a vulnerability** verwenden. Ist diese Funktion noch nicht verfügbar, ein Issue nur mit der Bitte um einen vertraulichen Meldeweg eröffnen; keine technischen Geheimnisse anhängen. Es gibt derzeit keine zugesagte Reaktionsfrist.

## Welche Daten verarbeitet werden

Zur Anmeldung werden E-Mail, Passwort und Bestätigungscode vorübergehend verarbeitet und an Ring übertragen. Der Adapter speichert Passwort und Code nicht als Einstellungen. Das erneuerbare Sitzungstoken und die Client-Identität werden mit dem ioBroker-Systemgeheimnis verschlüsselt im Instanzdatenverzeichnis gespeichert. Bei neuer Anmeldung bleibt gegebenenfalls eine verschlüsselte Sicherungsdatei der vorherigen Sitzung zurück.

Verschlüsselung schützt nicht vor einem Angreifer mit Zugriff auf ioBroker und dessen Systemgeheimnis. Backups entsprechend schützen. Bilder und Videos einschließlich empfangener Tonspur liegen im ioBroker-Dateispeicher; die Zugriffsrechte und Transportverschlüsselung des ioBroker Admin gelten auch für deren Anzeige. Der Adapter startet keine eigenen öffentlichen HTTP-Endpunkte und sendet keine eigene Telemetrie an den Projektbetreiber.

## Vor Logs und Fehlerberichten entfernen

- Passwort, 2FA-Code, Refresh-/Access-Token, Push-Token und Schlüssel.
- Sitzung-/State-Dateien, ioBroker-Systemgeheimnis und komplette Docker-Inspects mit Umgebungswerten.
- E-Mail-Adresse, Standort-/Geräte-/MAC-Adressen, öffentliche IPs und private Kamerabilder/-videos mit Ton, soweit nicht ausdrücklich benötigt und freigegeben.

Diagnoseberichte des Adapters sind gefiltert; Anhänge trotzdem vor dem Senden selbst prüfen. `session.json`, `ring-state.json`, `iobroker.json`, `.env` und Bildarchive nicht hochladen.

## Unterstützte Version

Für Sicherheitskorrekturen ist vorerst nur der aktuelle öffentliche Vorschauzweig vorgesehen. Abhängigkeiten sind festgeschrieben und müssen bewusst geprüft und aktualisiert werden. Bekannte Befunde stehen im jeweiligen Freigabeprotokoll. Ein grüner Testlauf ersetzt keine Sicherheitsprüfung der Cloud-Dienste oder aller transitiven Pakete.
