# Contributing

Thanks for helping HeyPocket Sync. The plugin copies HeyPocket (Pocket AI) recording summaries into Obsidian as Markdown notes.

## Before you open a pull request

Run these one at a time. They work in PowerShell, Command Prompt, and a Unix shell. Windows PowerShell 5.1 does not support `&&`.

```powershell
npm install
npm run lint
npm run typecheck
npm test
npm run build
```

## Boundaries

- Do not commit API keys, `.env` files, `data.json`, or vault notes.
- Do not paste an API key into an issue, pull request, or screenshot.
- Keep network access limited to `https://public.heypocketai.com` with the user's own key.
- Do not add telemetry or analytics.
- Do not copy code from other Pocket or Obsidian plugins. Use the public Pocket API docs for request and response shapes.
- Plugin id stays `heypocket-sync`. The manifest `name` and `description` cannot contain the words Obsidian or plugin. Those words belong in the README, not in `manifest.json`.

## Docs

User-facing behavior changes should update `README.md`, `docs/index.md`, `docs/index.html`, `llms.txt`, and `llms-full.txt` so the answers stay the same everywhere.
