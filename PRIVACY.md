# Privacy

HeyPocket Sync runs inside your Obsidian app. The project has no servers and no backend. The maintainers do not receive, store, or see your recordings, notes, or API key.

## What stays on your device

- The plugin code runs in the Obsidian process on your computer or phone.
- Synced notes are written only into your vault, through Obsidian's vault API (`create` for new notes, `process` for updates).
- On Obsidian 1.11.4 and later, the API key is stored in Obsidian secret storage (`app.secretStorage`). The plugin settings file then stores the secret's name, not the key.
- On older Obsidian versions, secret storage is not available. The key is saved in this plugin's `data.json` on the device, in plaintext. The settings screen says so.
- If a saved key is moved into secret storage, it is removed from `data.json`.
- Error notices redact the key if it appears in an error string.
- The plugin keeps a small list in its own `data.json` that maps each recording id to the path of its note, so a note you moved out of the notes folder is still found. It holds recording ids and note paths only. It is updated when you rename or delete a note, each entry is checked against the note's own `heypocket_id` before it is used, and the plugin never lists your whole vault.
- People and threads are worked out on the device from the recordings already in the vault. The plugin writes person, thread, and tag notes, a Decisions note, and canvas files in the vault. It does not add a network call or an AI service.

## The only network calls

Each request is sent from your device, by Obsidian `requestUrl`, to `https://public.heypocketai.com`.

- `GET /api/v1/public/recordings`
- `GET /api/v1/public/recordings/{id}`

The request header is `Authorization: Bearer` plus the key you saved. The plugin does not send the key anywhere else. It does not call analytics, crash reporting, or update servers of its own.

HeyPocket, not this project, receives those API requests and returns your recordings. Their handling of that data is covered by Pocket's own terms and privacy policy.

## What this project does not do

- No telemetry.
- No analytics.
- No account with the plugin author.
- No copy of your vault is uploaded to the maintainers.
- No AI call, and no extra API key, for HeyPocket Mind Map.

## Where this is implemented

| Claim | Code |
| --- | --- |
| API host | `API_BASE_URL` in `src/core/types.ts` |
| Request paths and bearer header | `PocketClient` in `src/core/client.ts` |
| HTTP via Obsidian, not a backend | `obsidianRequest` in `src/vault-sync.ts` |
| Notes written only in the vault | `app.vault.create` and `app.vault.process` in `src/vault-sync.ts` |
| Secret storage, or plaintext fallback | `readSecret`, `writeSecret`, and `apiKeyDescription` in `src/settings.ts`; `saveSettings` and `migrateLegacyApiKey` in `src/main.ts` |
| Key redacted from notices | `redact` in `src/vault-sync.ts` |
| Moved notes found without a vault scan | `NoteIndex` in `src/core/note-index.ts`, `notesFromIndex` in `src/vault-sync.ts` |
| Mind map stays on the device | `src/core/mind-map.ts`; `applyMindMap` in `src/vault-sync.ts` |
