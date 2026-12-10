# HeyPocket Sync

HeyPocket Sync is an Obsidian plugin that copies [HeyPocket](https://heypocket.com) recording summaries into your vault as Markdown notes. One note per recording. Your own writing stays put.

The plugin id is `heypocket-sync`. That id is not used by the existing community plugins `pocket-sync` or `pocket-recordings`.

## What it does

- Lists your recordings from the Pocket public API and writes one Markdown note for each recording in the lookback window.
- Puts the summary, action items, and an optional transcript in a managed block. Text outside that block is not changed.
- Finds an existing note by its `heypocket_id` property anywhere in the vault, so a note you renamed or moved is updated in place.
- Skips a recording when `heypocket_updated` is unchanged. **Resync all** rewrites notes even when the timestamp matches.
- If two notes share the same `heypocket_id`, the plugin reports them and does not merge or overwrite either one.

## Install

This plugin is not in the community plugin directory yet. Until it is, install it by hand or with BRAT.

Obsidian 1.5.0 or later is required. Desktop and mobile are both supported.

### Manual

1. Download `main.js`, `manifest.json`, and `styles.css` from the latest GitHub release.
2. Create a folder named `heypocket-sync` in your vault's plugin directory: `<vault>/.obsidian/plugins/heypocket-sync/`.
3. Copy the three files into that folder.
4. Reload Obsidian and enable **HeyPocket Sync** under Settings, Community plugins.

In PowerShell, after you download the three files into the current directory:

```powershell
$pluginDir = "C:\path\to\vault\.obsidian\plugins\heypocket-sync"
New-Item -ItemType Directory -Force -Path $pluginDir
Copy-Item main.js, manifest.json, styles.css -Destination $pluginDir
```

A manual install does not update itself. Repeat these steps for each release.

### BRAT

1. Install the BRAT plugin from Obsidian community plugins.
2. Run **BRAT: Add a beta plugin** and enter `https://github.com/CornerstoneCode/heypocket-to-obsidian`.
3. Enable **HeyPocket Sync**.

BRAT installs from GitHub releases, so this works after the first release tag exists. To try the plugin before that, clone the repo and run `npm run build`, then copy `main.js`, `manifest.json`, and `styles.css` into the plugin folder.

### Community plugins

After the plugin is accepted into the Obsidian community directory, you will be able to install it from Settings, Community plugins. That submission is a later step and is not part of this repository yet.

## Pocket API key

1. Open the Pocket app.
2. Go to Settings, Developer, API keys.
3. Create a key. It starts with `pk_`.
4. In Obsidian, open Settings, HeyPocket Sync, and save the key.

On Obsidian 1.11.4 and later the key is stored in Obsidian secret storage and is not written to `data.json`. On older versions, secret storage is missing, so the key is saved in this plugin's `data.json` in plaintext. The settings page says which storage it is using.

## Settings

| Setting | Default | What it does |
| --- | --- | --- |
| API key | empty | Bearer token for the Pocket public API. |
| Folder | `HeyPocket` | Folder for new notes. Existing notes are not moved. |
| Filename pattern | `YYYY-MM-DD Title` | Name for new notes. Tokens: `YYYY`, `MM`, `DD`, `HH`, `mm`, `Title`. `HH` and `mm` are UTC. |
| Sync on startup | off | Sync once when the plugin loads. |
| Auto-sync interval (minutes) | `0` | `0` turns the timer off. |
| Include transcript | off | Adds a Transcript section. Run **Resync all** after changing this so older notes update. |
| Include action items | on | Adds checklist tasks. Run **Resync all** after changing this so older notes update. |
| How far back (days) | `30` | Passed as `start_date` on every sync. `0` fetches all history. |

Commands:

- **Sync now**: fetch the lookback window and write notes that are new or whose Pocket `updated_at` changed.
- **Resync all**: rewrite the managed block for every recording in that window.

There is also a microphone ribbon icon that runs **Sync now**.

The lookback is not a one-time import. The list API filters by recording date, not by "changed since last sync", so each sync only asks for recordings on or after that UTC date. Notes already in the vault are left alone when their recording falls outside the window. Set the value to `0` when you want the full history.

Changing **Include transcript** or **Include action items** does not change `updated_at`, so **Sync now** will not rewrite those notes. Use **Resync all**.

## Note format

```markdown
---
title: "Team Standup"
date: "2026-02-17"
duration: 1800
tags:
  - "heypocket"
  - "meeting"
heypocket_id: "rec_abc123"
heypocket_updated: "2026-02-18T12:00:05.000Z"
source: heypocket
---

<!-- heypocket:start -->
## Summary

Summary markdown from Pocket.

## Action items

- [ ] Ship v2 by Friday (due 2026-02-20)
- [x] Send the recap

## Transcript

**Alice:** Let's go over this week's priorities.
<!-- heypocket:end -->

Write anything you want here. The plugin will not change it.
```

- `date` is the UTC calendar date of `recording_at` (or `created_at` if the recording time is missing).
- `duration` is the recording length in seconds, which is how the Pocket webhook docs describe `duration`. The public recording schema types it as a number and does not label the unit.
- `tags` always includes `heypocket`, plus the recording's Pocket tag names. Tags already on the note are kept. Removing a tag in Pocket does not delete it from the note.
- The plugin rewrites only these properties: `title`, `date`, `duration`, `tags`, `heypocket_id`, `heypocket_updated`, and `source`. Other properties are left as they are.
- The transcript section is omitted unless **Include transcript** is on. The same is true for action items.

File names are sanitized: slashes, backslashes, and other characters that are illegal on Windows are removed, reserved device names are avoided, and very long names are shortened. If the target file name is already used by a different note, the recording id is appended. An existing HeyPocket note is never renamed by sync.

## Privacy and network

HeyPocket Sync talks only to `https://public.heypocketai.com`. It sends your API key in the `Authorization: Bearer pk_...` header on:

- `GET /api/v1/public/recordings`
- `GET /api/v1/public/recordings/{id}`

It does not call any other host. It does not send telemetry, analytics, or crash reports. Recording content is written only into your vault. The API key stays in Obsidian secret storage when that API is available, and otherwise in local plugin data.

## Development

Requirements: Node.js 22 and npm. These commands are the same in PowerShell, Command Prompt, and a Unix shell. Run them one at a time. Windows PowerShell 5.1 does not support `&&`.

```powershell
npm install
npm run lint
npm run typecheck
npm test
npm run build
```

`npm run dev` rebuilds `main.js` when source files change. Stop it with Ctrl+C.

`npm run build` typechecks, then writes a production `main.js` next to `manifest.json` and `styles.css`. `main.js` is gitignored. Release assets are produced by the tag workflow, which is not run from a normal push.

The code under `src/core` does not import Obsidian. The API client, note mapping, and sync planner can be reused by a future command line tool. `src/main.ts`, `src/settings.ts`, and `src/vault-sync.ts` are the Obsidian adapter. HTTP from the plugin uses Obsidian `requestUrl`, which works on mobile.

## Contributing

Issues and pull requests are welcome.

- Run lint, typecheck, tests, and build before opening a pull request.
- Do not commit API keys, `.env` files, or `data.json`.
- Keep network access limited to `https://public.heypocketai.com` with the user's own key.
- Do not add telemetry.

## License

[MIT](LICENSE). Copyright (c) 2026 Mike Gotfryd.
