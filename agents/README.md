# Übergabe an einen Agentenschwarm

Dieser Ordner enthält alles, damit ein eigener Agentenschwarm per API die
Weiterarbeit an SimplexityAI übernehmen kann: Fehlersuche (zuerst der Blackscreen
und das langsame Öffnen), die macOS-Oberfläche zu 100 %, weitere Optimierung, Vorschläge für Features und
unabhängige Reviews bis zum Produktiv-Release 6.0.0.

## Was drin ist

| Datei | Für wen | Inhalt |
|---|---|---|
| `MISSION.md` | alle Agenten | Ziel, Prioritäten, Spielregeln, **menschliche Freigaben**, Abbruchbedingungen |
| `CONTEXT.md` | alle Agenten | Aufbau der App, Änderungen 5.3.0 bis 5.3.3, dein Rechner, Messwerte, der Vorfall vom 29.11. 22:03 mit Log-Belegen |
| `RUNBOOK.md` | alle Agenten | Einrichten, isolierte Testinstanz, Messen, Bauen, Release, Installation bei dir |
| `BACKLOG.md` | Orchestrator | Aufgaben T-01 bis T-37 mit Abnahmekriterien |
| `ROLES.md` | deine Swarm-Konfiguration | sieben Rollen mit Systemprompt-Bausteinen und dem Review-Ablauf |
| `RELEASE_CHECKLIST.md` | Release-Manager | Definition of Done für 6.0.0 |
| `design/MACOS_UX.md` | Designer, alle UI-Arbeiten | macOS-Audit der heutigen Oberfläche (25 Befunde) und Zielbild; Aufnahmen des Ist-Zustands in `design/current/` |
| `swarm.json` | dein Swarm-Code | maschinenlesbare Konfiguration: Rollen, Modelle, Werkzeuge, Freigaben, Reihenfolge |

Dazu im Ordner `tools/` die Werkzeuge, mit denen die Agenten die App messen und
untersuchen können, ohne deine installierte App anzufassen:

- `dev-instance.sh`: isolierte Testinstanz starten und stoppen
- `main-eval.mjs`: Hauptprozess abfragen
- `cdp-eval.mjs`: Seiten abfragen
- `measure-startup.mjs`: Kaltstart und Öffnen aus dem Tray messen
- `measure-idle.sh`: CPU und Speicher messen

## So übergibst du

1. **Repo-Zugang:** Die Agenten brauchen einen Klon von `0n113/simplexity-ai-app` und ein GitHub-Token, das Branches pushen und Pull Requests öffnen darf. Für `main`, Tags und Releases sollte es **keine** Schreibrechte haben. Am einfachsten richtest du für `main` einen Branch-Schutz ein: Merge nur per Pull Request mit deiner Freigabe.
2. **Laufumgebung:** Linux mit Node 22.12 oder neuer, `npm ci` und ein Display. Für die Smoke-Tests reicht Xvfb, für Wayland-Tests braucht es eine Wayland-Sitzung. Den Vorfall T-01 kann nur dein Rechner nachstellen. Dafür fragen die Agenten dich mit einem fertigen Skript.
3. **Modelle:** In `swarm.json` steht für alle Rollen `claude-opus-5-5`. Für Prüfer und Ursachensuche ist der Aufwand `xhigh` eingestellt, sonst `high`. Willst du sparen, nimm für Engineer und QA `claude-sonnet-5-5`.
4. **Start-Prompt für den Orchestrator:** „Lies agents/MISSION.md und die dort genannten Dateien. Beginne mit T-01, T-02 und T-30. Lege agents/STATUS.md an und halte sie aktuell.“
5. **Deine Rolle:** Du bekommst gebündelte Fragen. Du mergst die Pull Requests, pushst die Tags und veröffentlichst die Releases. Und du führst die Skripte aus, die einen eingeloggten Perplexity-Zugang oder deinen Bildschirm brauchen.

## Was die Agenten nicht dürfen

Steht verbindlich in `MISSION.md` unter „Human gates“. Kurz gesagt:

- **Nicht ohne dich:** nach `main` mergen, Tags setzen, Releases veröffentlichen.
- **Nichts auf deinem Rechner außerhalb der Testinstanz:**
  - `~/Apps`
  - Autostart
  - .desktop-Dateien
  - Bridge
  - KDE-Einstellungen
- **Nur mit deiner Zustimmung:** neue Features und geänderte Standardeinstellungen.

## Stand bei der Übergabe

- **Version:** 5.3.3 ist veröffentlicht und bei dir installiert.
- **Offen:** der Blackscreen und das langsame erste Öffnen um 22:03.
  - Belegt ist: Eine Sekunde nach deinem Klick hat systemd die KDE-Oberfläche (plasmashell) neu gestartet, samt Startbildschirm.
  - Nicht geklärt ist, ob die App das ausgelöst hat.
  - In der Testinstanz war das Öffnen aus dem Tray unauffällig: etwa 1 Sekunde bis zum Fenster, 1,5 Sekunden bis zum ersten Bild, kein schwarzes Bild.
  - Details mit Log-Auszügen in `CONTEXT.md`.
