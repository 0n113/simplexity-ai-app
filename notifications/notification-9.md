# SimplexityAI v5.3.0 — No more crashing tabs 🛠️

This version is about stability. Tabs used to run out of memory on long threads and crash; that limit is gone, and a tab that crashes for any other reason now reloads itself.

---

## What's Fixed

- **Crashing tabs**: the 256 MB memory cap per tab is removed, and crashed tabs recover on their own.
- **Autostart on Linux**: *Autostart* in Settings now actually works.
- **Announcement links** no longer open twice.

## Lighter on your machine

- Updated to Electron 45.
- Less background work while Perplexity streams an answer.
- About 240 MB less memory for the tray icon on Linux.

Full notes: https://github.com/0n113/simplexity-ai-app/releases
