# Ring Live 0.13.0 — Sauberer Videoanfang

Video beginnt erst ab einem vollständig empfangenen Schlüsselbild. Doppelte und zu spät eintreffende Video-RTP-Pakete werden vor FFmpeg abgefangen; unvollständige Bilder und danach unbrauchbare Referenzbilder werden verworfen. Ein begrenzter Audio-Vorlauf berücksichtigt den gemeinsamen Start. Es werden keine festen Sekunden aus einer fertigen Aufnahme geschnitten.

Der Aufnahmestart kann später erfolgen. Ohne geeignetes Startbild wird die Aufnahme als fehlgeschlagen gemeldet. Die Ursache verlorener Funk-/Netzwerkpakete wird damit nicht automatisch beseitigt; zusätzliche Diagnosezähler zeigen die gefilterten Daten.

Klingelerkennung, Kamerawidgets, Anmeldung und globale NAS-Netzwerkeinstellungen bleiben unberührt. Die kompakte Bildquellen-Auswahl aus 0.12.1 ist enthalten. Nur neue Aufnahmen können profitieren; alte Clips bleiben unverändert. Am 07.12.2026 bestätigte der Nutzer mehrere neue Videoaufnahmen mit dieser Version ohne Bildfehler.

Veröffentlichung als GitHub-Vorschau; weiterhin nicht auf npm oder im ioBroker-Adapterverzeichnis.
