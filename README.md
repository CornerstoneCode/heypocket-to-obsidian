[![CI](https://github.com/CornerstoneCode/heypocket-to-obsidian/actions/workflows/ci.yml/badge.svg)](https://github.com/CornerstoneCode/heypocket-to-obsidian/actions/workflows/ci.yml)
[![MIT license](https://img.shields.io/github/license/CornerstoneCode/heypocket-to-obsidian)](LICENSE)
[![GitHub release](https://img.shields.io/github/v/release/CornerstoneCode/heypocket-to-obsidian?display_name=tag)](https://github.com/CornerstoneCode/heypocket-to-obsidian/releases)

# Sync HeyPocket recordings to Obsidian

HeyPocket Sync copies summaries, action items, and optional transcripts from HeyPocket (Pocket AI) voice recordings into your Obsidian vault as Markdown notes.

It is a free, open source community plugin (`heypocket-sync`) for meeting notes and voice notes. One note per recording. Text you write outside the managed block stays put. The plugin is not in the Obsidian community directory yet.

## What it does

- Syncs HeyPocket recordings through the public API at `public.heypocketai.com`.
- Writes a Markdown note with the summary, checklist action items, and an optional transcript.
- Finds an existing note by its `heypocket_id` property anywhere in the vault, so a renamed or moved note updates in place.
- Skips a recording when `heypocket_updated` is unchanged. **Resync all** rewrites notes even when the timestamp matches.
- If two notes share the same `heypocket_id`, the plugin reports them and does not merge or overwrite either one.
- Runs on desktop and mobile. Network calls use Obsidian `requestUrl`.

## Example note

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

Screenshots of the settings tab are not in the repo yet. The block above is the note shape the plugin writes.

- `date` is the UTC calendar date of `recording_at` (or `created_at` if the recording time is missing).
- `duration` is the recording length in seconds, which is how the Pocket webhook docs describe `duration`. The public recording schema types it as a number and does not label the unit.
- `tags` always includes `heypocket`, plus the recording's Pocket tag names. Tags already on the note are kept. Removing a tag in Pocket does not delete it from the note.
- The plugin rewrites only these properties: `title`, `date`, `duration`, `tags`, `heypocket_id`, `heypocket_updated`, and `source`. Other properties are left as they are.
- The transcript section is omitted unless **Include transcript** is on. The same is true for action items.

File names are sanitized: slashes, backslashes, and other characters that are illegal on Windows are removed, reserved device names are avoided, and very long names are shortened. If the target file name is already used by a different note, the recording id is appended. An existing HeyPocket note is never renamed by sync.

## Install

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

After the plugin is accepted into the Obsidian community directory, you will be able to install it from Settings, Community plugins. That submission is a later step.

The in-app directory entry uses the manifest `name` and `description`. Those fields cannot contain the words Obsidian or plugin, so the directory text says HeyPocket, Pocket AI, voice recordings, summaries, transcripts, and action items. This README is where the Obsidian wording lives.

After the plugin is listed, you can add a downloads badge. The stats file is `community-plugin-stats.json` in `obsidianmd/obsidian-releases`, and `pocket-sync` is stored as `downloads` on that plugin's object. The badge is omitted here until `heypocket-sync` exists in that file, because a missing key would render a broken image.

```markdown
[![Obsidian downloads](https://img.shields.io/badge/dynamic/json?url=https%3A%2F%2Fraw.githubusercontent.com%2Fobsidianmd%2Fobsidian-releases%2Fmaster%2Fcommunity-plugin-stats.json&query=%24%5B%27heypocket-sync%27%5D.downloads&label=downloads)](https://community.obsidian.md/plugins/heypocket-sync)
```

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

## FAQ

### How do I sync HeyPocket to Obsidian?

Install this plugin, create a Pocket API key under Settings, Developer, API keys, save it in the plugin settings, and run **Sync now**. Each recording in the lookback window becomes one Markdown note in the folder you chose (default `HeyPocket`).

### Is it free?

The plugin is free and released under the MIT license. It does not charge you. You still need a Pocket account and an API key. Pocket's device price and Pocket Pro subscription are set by Pocket, not by this project.

### Does it work on mobile?

Yes. `isDesktopOnly` is false, and HTTP uses Obsidian `requestUrl`, which the mobile app supports. You need Obsidian 1.5.0 or later.

### Does it work on the free Pocket plan?

This plugin does not check your Pocket plan. It writes whatever summaries, transcripts, and action items the public API returns for your key. Pocket's product page describes a free plan that keeps summaries for 30 days and a paid plan that keeps them for longer. If Pocket no longer returns a summary, this plugin cannot recreate it. Pocket's developer docs tell you to create a personal API key in the app under Settings, Developer, API keys. Pocket's plan table also lists organization API keys on a higher tier. If your account cannot create a key, sync cannot sign in.

### How is this different from Pocket's built-in sync?

Pocket's device sync sends audio from the recorder to the Pocket app. This plugin is a later step: it copies the summary, action items, and optional transcript into Markdown notes in your Obsidian vault. Pocket also offers its own Obsidian connection. This repository is a separate open source implementation. See the comparison below.

## Other ways to get Pocket notes into Obsidian

These are separate projects. Descriptions below match their public pages, not a review of how well they work.

| Option | What it does | Where to read more |
| --- | --- | --- |
| Pocket device sync | Sends audio from the Pocket recorder to the Pocket app, which then makes transcripts, summaries, and action items. | [Pocket product page](https://heypocket.com/pages/home) |
| Pocket's Obsidian connection | A Pocket community moderator wrote in April 2026 that an official Obsidian plugin had shipped and could be added from Pocket Settings, Connections, on desktop and web, or from Obsidian. The community plugin Pocket Sync says it syncs Pocket AI conversations and daily highlights into Markdown notes. | [Community thread](https://community.heypocket.com/t/pocket-dictations-to-obsidian-plugin/1680) and [Pocket Sync](https://community.obsidian.md/plugins/pocket-sync) |
| Pocket Recordings | The community listing says it syncs recordings into conversation and insight notes, with transcripts, summaries, action items, and mind maps. | [Pocket Recordings](https://community.obsidian.md/plugins/pocket-recordings) |
| Manual export or Web Clipper | Pocket community members have described exporting one summary at a time, or clipping a shared Pocket page with the Obsidian Web Clipper. | [Export thread](https://community.heypocket.com/t/automating-export-summary-in-pocket-to-obsidian/764) and [Web Clipper template](https://community.heypocket.com/t/obsidian-web-clipper-share-template/534) |
| HeyPocket Sync (this repo) | One Markdown note per recording, written from the public API, with your own text kept outside a managed block. Not in the community directory yet. | This README |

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

The code under `src/core` does not import Obsidian. The API client, note mapping, and sync planner can be reused by a future command line tool. `src/main.ts`, `src/settings.ts`, and `src/vault-sync.ts` are the Obsidian adapter.

A static page for a future docs site is in `docs/index.html`. Publishing it is a repository setting, and this project does not turn that on.

## Contributing

See [CONTRIBUTING.md](CONTRIBUTING.md). Please do not include API keys, `.env` files, or `data.json` in issues or pull requests.

## License

[MIT](LICENSE). Copyright (c) 2026 Mike Gotfryd.
