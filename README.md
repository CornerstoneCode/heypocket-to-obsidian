<p>
  <img src="docs/logo.svg" width="48" height="48" alt="HeyPocket Sync mark: a green square with a small note">
</p>

# HeyPocket Sync

HeyPocket Sync copies summaries, action items, and optional transcripts from HeyPocket (Pocket AI) voice recordings into your Obsidian vault as Markdown notes.

HeyPocket Mind Map is optional. When you turn it on, those notes link to the people, tags, and topics in them, and Obsidian can open the same links on a canvas. The map is built on your device. It does not call an AI service and it does not need another key.

The plugin id is `heypocket-sync`. It is free, MIT licensed, and not in the Obsidian community directory yet.

HeyPocket Sync is not affiliated with or endorsed by HeyPocket or Obsidian. HeyPocket, Pocket, and Obsidian are trademarks of their respective owners.

[![CI](https://github.com/CornerstoneCode/heypocket-to-obsidian/actions/workflows/ci.yml/badge.svg)](https://github.com/CornerstoneCode/heypocket-to-obsidian/actions/workflows/ci.yml)
[![MIT license](https://img.shields.io/github/license/CornerstoneCode/heypocket-to-obsidian)](LICENSE)
[![GitHub release](https://img.shields.io/github/v/release/CornerstoneCode/heypocket-to-obsidian?display_name=tag)](https://github.com/CornerstoneCode/heypocket-to-obsidian/releases)

## See it in Obsidian

These screenshots were taken in Obsidian 1.15.1 with HeyPocket Sync 1.2.2. The vault is a sample with made-up people and meetings.

### People and the topics they discuss

<img src="docs/screenshots/person-hub.png" width="1440" alt="A person hub note for Maya Lin in Obsidian. It lists her topics with recording counts, such as Mobile Redesign in 3 recordings and API Performance in 2, next to a local graph and the recordings that mention her.">

Each person hub lists the topics that come up in the recordings they are part of, with a count for each. The local graph shows the same links, so you can see what someone works on across meetings without searching.

### Mind map canvas

<img src="docs/screenshots/mind-map-canvas.png" width="1440" alt="The HeyPocket Mind Map canvas with three framed columns: People on the left, Recordings in the center, and Topics on the right, joined by edges.">

People, recordings, and topics sit in their own columns. Each edge joins a recording to the people and topics in it. Recordings are file nodes, so a note opens from the canvas.

### Graph View

<img src="docs/screenshots/graph-view.png" width="1440" alt="Obsidian Graph View with people in amber, topics in violet, and recordings in blue, showing which people share which topics.">

Graph View shows the whole vault at once. People who share a topic end up close together. The colors are Graph View groups, one each for people, topics, and recordings, set in the graph settings.

### Recordings table

<img src="docs/screenshots/bases-view.png" width="1440" alt="HeyPocket Recordings.base open in Obsidian Bases, listing seven recordings with Name, Date, Duration, Tags, and Updated columns.">

`HeyPocket Recordings.base` lists every synced recording with its date, duration, tags, and last update. Hub notes stay out of the table.

### A synced note

<img src="docs/screenshots/synced-note.png" width="1440" alt="A synced recording note in Obsidian with frontmatter properties, a summary organized by topic, and action items with owners and due dates.">

One note per recording, with properties, the summary, and action items. The next sync updates the same note.

## Install

Obsidian 1.5.0 or later. Desktop and mobile.

### Manual

1. Download `main.js`, `manifest.json`, and `styles.css` from the latest GitHub release.
2. Create `<vault>/.obsidian/plugins/heypocket-sync/`.
3. Copy the three files into that folder.
4. Reload Obsidian and enable HeyPocket Sync under Settings, Community plugins.

PowerShell, after the three files are in the current directory:

```powershell
$pluginDir = "C:\path\to\vault\.obsidian\plugins\heypocket-sync"
New-Item -ItemType Directory -Force -Path $pluginDir
Copy-Item main.js, manifest.json, styles.css -Destination $pluginDir
```

A manual install does not update itself.

### BRAT

1. Install BRAT from community plugins.
2. Run **BRAT: Add a beta plugin** and enter `https://github.com/CornerstoneCode/heypocket-to-obsidian`.
3. Enable HeyPocket Sync.

BRAT installs from GitHub releases, so a published release tag has to exist first. To try the plugin before that, clone the repo, run `npm run build`, and copy the three files into the plugin folder.

### Community directory

Not listed yet. After it is accepted, install it from Settings, Community plugins. The directory entry uses the manifest name and description, which cannot contain the words Obsidian or plugin. This README is where that wording lives.

The downloads badge stays out of the header until `heypocket-sync` exists in `community-plugin-stats.json`. Paste this after listing:

```markdown
[![Obsidian downloads](https://img.shields.io/badge/dynamic/json?url=https%3A%2F%2Fraw.githubusercontent.com%2Fobsidianmd%2Fobsidian-releases%2Fmaster%2Fcommunity-plugin-stats.json&query=%24%5B%27heypocket-sync%27%5D.downloads&label=downloads)](https://community.obsidian.md/plugins/heypocket-sync)
```

## API key

1. Open the Pocket app.
2. Go to Settings, Developer, API keys.
3. Create a key. It starts with `pk_`.
4. In Obsidian, open Settings, HeyPocket Sync, and save the key.

On Obsidian 1.11.4 and later the key is stored in Obsidian secret storage and is not written to `data.json`. On older versions it is saved in this plugin's `data.json` in plaintext. The settings page says which one is in use.

## Privacy

The plugin runs entirely inside Obsidian. It has no servers and no backend. It collects no telemetry or analytics. The only network requests go from your device to `https://public.heypocketai.com` with your key. Synced notes are written only to your vault. The maintainers never see or store your recordings, notes, or key.

Details, with the code that implements each claim: [PRIVACY.md](PRIVACY.md).

To report a vulnerability, use GitHub private security advisories. See [SECURITY.md](SECURITY.md). Do not include your API key.

## How a sync works

1. The plugin lists recordings from `GET /api/v1/public/recordings`, optionally limited by a UTC start date.
2. It fetches details for recordings that are new or whose `updated_at` changed.
3. It creates or updates one Markdown note. Existing notes are matched by `heypocket_id` anywhere in the vault.

**Sync now** skips notes whose `heypocket_updated` is unchanged. **Resync all** rewrites the managed block even when the timestamp matches. If two notes share an id, both are left unchanged and the duplicate is reported.

## Example note

<img src="docs/images/example-note.png" alt="Rendered Markdown note with frontmatter, a summary, action items, and a short transcript. This is a static render of the note format, not a screenshot of Obsidian.">

The image is a static render of the note format below. It is not a screenshot from Obsidian.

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

- `date` is the UTC calendar date of `recording_at`, or `created_at` if the recording time is missing.
- `duration` is the number returned by the API. Pocket's webhook docs describe that number as seconds. The public recording schema does not label the unit.
- `tags` always includes `heypocket`, plus the recording's tag names. Tags already on the note are kept.
- These properties are rewritten: `title`, `date`, `duration`, `tags`, `heypocket_id`, `heypocket_updated`, and `source`. Other properties are left as they are.
- Transcript and action items are omitted when those settings are off.
- Current recordings use Pocket's `actions` list (`label`, assignee, due date, and completion). Older recordings use `actionItems` with `title` and optional subtasks. A completed item is `- [x]`. Incomplete is `- [ ]`. Completion is `isCompleted`, `is_completed`, or a status of `DONE` or `COMPLETED`.
- An assignee or due date is appended when Pocket sends one, for example `(Dana, due 2026-03-01)`. With **Use Obsidian Tasks due-date format** on, that due date is written as `📅 2026-03-01` instead.
- A transcript speaker name from Pocket is kept. A raw label such as `SPEAKER_00` or `SPEAKER_01` is written as `Speaker 1` or `Speaker 2`.
- A speaker alias such as `Mike G = People/Mike Gotfryd` links that speaker to the note you already have. The transcript uses a wikilink. Without an alias, the name stays plain text. A mind map link for an unmapped speaker points at `HeyPocket/Mind Map/People/` instead of copying a mapped person into a second note.

File names drop characters that are illegal on Windows. New notes use the note path template inside the folder you chose. If the target name is already used by a different note, the recording id is appended. An existing note is not renamed.

## Settings

<img src="docs/images/settings.png" alt="Static render of the original HeyPocket Sync settings rows: API key, folder, filename pattern, sync on startup, auto-sync interval, include transcript, include action items, how far back, Sync now, and Resync all.">

The image is an earlier static render of the main settings rows. HeyPocket Mind Map and the 1.2.0 rows are in the table below. The API key control in the image is the password field used when Obsidian secret storage is unavailable. On Obsidian 1.11.4 and later that row is Obsidian's secret picker, and the description says the key is not written to `data.json`. The purple button is how Obsidian draws a call-to-action button. This is not a screenshot of the Obsidian app.

| Setting | Default | What it does |
| --- | --- | --- |
| API key | empty | Bearer token for the Pocket public API. |
| Folder | `HeyPocket` | Folder for new notes. Existing notes are not moved. |
| Note path template | `{{date}} {{title}}` | Tokens: `{{year}}`, `{{month}}`, `{{day}}`, `{{date}}`, `{{title}}`, `{{id}}`. Slashes add folders. A saved `YYYY-MM-DD Title` pattern is copied here on upgrade. |
| Include tags | empty | Comma-separated. When set, only recordings with one of these tags sync. |
| Exclude tags | empty | Comma-separated. A matching tag skips the recording, even if it is also included. |
| Sync on startup | on | Sync once after the workspace is ready. |
| Auto-sync interval (minutes) | `30` | `0` turns the timer off. |
| Include transcript | off | Adds a Transcript section. Run **Resync all** after changing this. |
| Include action items | on | Adds checklist tasks. Run **Resync all** after changing this. |
| How far back (days) | `30` | Passed as `start_date` on every sync. `0` fetches all history. |
| Link recordings in Daily Notes | off | Adds `- [[note\|title]]` under the heading in that day's daily note. Existing links stay put. |
| Daily Notes heading | `## Conversations` | Heading that receives those links. |
| Daily Notes folder | empty | Overrides the core Daily Notes folder. Blank uses that plugin's folder and format, or the vault root and `YYYY-MM-DD`. |
| Maintain action items rollup note | off | Rewrites the rollup with open tasks, grouped by recording, newest first. |
| Action items rollup path | `HeyPocket/HeyPocket Action Items.md` | Replaced on each rebuild. |
| Use Obsidian Tasks due-date format | off | Due dates use `📅 YYYY-MM-DD`. |
| Speaker aliases | empty | One `Pocket name = vault note` mapping per line. Mapped people link to that note instead of a new people hub. |
| Generate Obsidian Bases view | off | Writes `HeyPocket Recordings.base` in the notes folder. Turning it off leaves an existing file alone. |
| Enable HeyPocket Mind Map | off | Local links for people, tags, and topics, plus an optional canvas. Existing notes stay unchanged until you turn it on. |
| Mind map folder | `HeyPocket/Mind Map` | Folder for hub notes and the canvas file. |
| Add Graph View links to notes | on | Adds a Connections section when the mind map is on. Run **Resync all** after changing this. |
| Generate Obsidian Canvas | on | Writes the canvas after each sync when the mind map is on. The file is written again only when the map changes. |
| Canvas max recordings | `40` | How many of the most recent recordings to place on the canvas. |

**Test connection** sits on the API key row. It calls the list endpoint with `limit=1` and reports the connection, `pagination.total`, and `x-ratelimit-remaining` / `x-ratelimit-limit` when Pocket sends them.

Commands: **Sync now**, **Resync all**, **Rebuild HeyPocket Bases view**, **Rebuild HeyPocket action items**, and **Rebuild HeyPocket Mind Map**. A microphone ribbon icon runs Sync now. The status bar shows `HeyPocket: syncing...`, `HeyPocket: synced 8:30 AM`, or `HeyPocket: sync failed`. Click it to sync. Obsidian hides that item on mobile.

The Bases file has two tables, All Recordings and Recordings with Tags, sorted by date descending. Columns are the file name, date, duration, tags, and `heypocket_updated`, with display names Name, Date, Duration, Tags, and Updated. The filter is `source == "heypocket"` plus a non-empty `heypocket_id`, so mind map hub notes stay out of the table.

The list API filters by recording date, not by "changed since last sync". Notes already in the vault are left alone when their recording falls outside the window.

## HeyPocket Mind Map

HeyPocket Mind Map is off by default. Turn it on in settings when you want it. It uses only Obsidian's graph and canvas. Writing the canvas file does not require the core Canvas plugin to be enabled, and sync still finishes if that plugin is off. You need the core Canvas plugin enabled to open the canvas.

Three kinds of links are taken from each recording:

- **People.** Named speakers from the transcript `speakerName` field and from the recording's speaker list. Generic labels such as `SPEAKER_00`, `Speaker 1`, and `Me` are skipped. The same name with different capitalization is one person. A speaker alias links that person to a note you already have, and the plugin does not create a second hub for them.
- **Tags.** The recording's Pocket tags.
- **Topics.** Up to five per recording. Headings at `##` and `###` come first, then a phrase that shows up more than once in the title and the summary. Boilerplate headings such as Summary, Action items, Overview, Key takeaways, Transcript, and Next steps are skipped. Different capitalization of the same topic uses one Title Case name, so the wikilink and the hub file match. Acronyms stay uppercase, including API, Q1, B2B, CI/CD, and APIs. A repeated single word is skipped when it already sits inside a multi-word topic, and generic words such as Launch, Review, and Update are not turned into topics. If a recording already has two multi-word topics, it is not padded with extra single words.

### Graph links

With **Add Graph View links to notes** on, the managed block includes a Connections section:

```markdown
## Connections

People: [[HeyPocket/Mind Map/People/Alice|Alice]]
Tags: [[HeyPocket/Mind Map/Tags/meeting|meeting]]
Topics: [[HeyPocket/Mind Map/Topics/Key Decisions|Key Decisions]]
```

The first time a person, topic, or tag appears, the plugin creates a hub note under `HeyPocket/Mind Map/People`, `Topics`, or `Tags`. The note has a type of `heypocket-person`, `heypocket-topic`, or `heypocket-tag`. It does not set `source` to heypocket. A person note lists the topics that show up in the same recordings, and a topic note lists the people, each as a wikilink with a recording count. That gives Graph View a direct link between people and topics. A hub note that still contains only the generated text is refreshed when those links change. A hub note you have added to is left alone. A speaker alias keeps pointing at the note you named, including after **Rebuild HeyPocket Mind Map**, and does not add a second people hub. Run **Resync all** after turning graph links on so existing recording notes pick up the section. Turn the mind map off and run **Resync all** to remove it.

### Canvas

With **Generate Obsidian Canvas** on, sync writes `HeyPocket/Mind Map/HeyPocket Mind Map.canvas`. Recordings are file nodes, so you can open the note from the canvas. People sit in a column on the left, recordings in the center, and topics on the right. Tags sit in their own lane under the recordings, so those edges do not cut across the people and topic cards. People and topics are ordered by the recordings they connect to, which keeps an edge short and horizontal. Each column has a group frame. Cards keep 60px of vertical space so a file title does not cover the card above it. Edges connect each recording to its people, tags, and topics. Recordings are teal (`#108474`), topics are purple (`#A88BFA`), tags are cyan (`#6FBFB4`), and people are slate (`#5E7480`).

Only the most recent recordings are placed on the canvas. The default cap is 40, so a large vault stays readable. When graph links are on, hub notes are still created for links that fall outside that cap.

The canvas file is generated. The next sync, or **Rebuild HeyPocket Mind Map**, writes it again only when the map changes. Copy the file first if you want to keep a layout you arranged by hand.

**Rebuild HeyPocket Mind Map** refreshes missing hub notes and the canvas from the notes already in the vault. It does not call Pocket.

## Questions

### How do I sync HeyPocket to Obsidian?

Install the plugin, create a Pocket API key under Settings, Developer, API keys, save it in the plugin settings, and run Sync now. Each recording in the lookback window becomes one Markdown note in the folder you chose (default HeyPocket).

### Is it free?

The plugin is free and released under the MIT license. It does not charge you. You still need a Pocket account and an API key. Pocket's device price and Pocket Pro subscription are set by Pocket, not by this project.

### Does it work on mobile?

Yes. `isDesktopOnly` is false, and HTTP uses Obsidian `requestUrl`, which the mobile app supports. You need Obsidian 1.5.0 or later. HeyPocket Mind Map uses the same vault files on mobile. It does not add a network call.

### Does HeyPocket Mind Map send my notes anywhere?

No. People, tags, and topics are read from the recording Pocket already returned and from the notes in your vault. The plugin writes wikilinks and a canvas file. It does not call an AI service for the map, and it does not need another API key.

### Does it work on the free Pocket plan?

This plugin does not check your Pocket plan. It writes whatever summaries, transcripts, and action items the public API returns for your key. Pocket's product page describes a free plan that keeps summaries for 30 days and a paid plan that keeps them for longer. If Pocket no longer returns a summary, this plugin cannot recreate it. Creating a personal API key is documented in the Pocket app under Settings, Developer, API keys. Pocket's plan table also lists organization API keys on a higher tier. If your account cannot create a key, sync cannot sign in.

### How is this different from Pocket's built-in sync?

Pocket's device sync sends audio from the recorder to the Pocket app. This plugin copies the summary, action items, and optional transcript into Markdown notes in your vault. Pocket also offers its own Obsidian connection. This repository is a separate implementation.

## Other ways to get Pocket notes into Obsidian

| Option | What the public page says |
| --- | --- |
| Pocket device sync | Sends audio from the recorder to the Pocket app, which produces transcripts, summaries, and action items. [Product page](https://heypocket.com/pages/home) |
| Pocket Sync | Community plugin that syncs Pocket AI conversations and daily highlights into Markdown notes. A Pocket moderator wrote in April 2026 that an official connection could be added from Pocket Settings, Connections, or from Obsidian. [Thread](https://community.heypocket.com/t/pocket-dictations-to-obsidian-plugin/1680), [listing](https://community.obsidian.md/plugins/pocket-sync) |
| Pocket Recordings | Community listing: recordings as notes, with transcripts, summaries, action items, and mind maps. [Listing](https://community.obsidian.md/plugins/pocket-recordings) |
| Manual export or Web Clipper | Community members have described exporting one summary at a time, or clipping a shared Pocket page. [Export](https://community.heypocket.com/t/automating-export-summary-in-pocket-to-obsidian/764), [clipper](https://community.heypocket.com/t/obsidian-web-clipper-share-template/534) |

## Network

Requests go only to `https://public.heypocketai.com`:

- `GET /api/v1/public/recordings`
- `GET /api/v1/public/recordings/{id}`

The header is `Authorization: Bearer` and your key. No other host. No telemetry.

A 429 waits for `Retry-After` when Pocket sends one. Otherwise it waits until `x-ratelimit-reset` (Unix seconds), and never longer than 60 seconds. If neither header is usable, it backs off and retries.

## Development

Node.js 22 and npm. Run each command on its own. Windows PowerShell 5.1 does not support `&&`.

```powershell
npm install
npm run lint
npm run typecheck
npm test
npm run build
```

`npm run dev` rebuilds `main.js` while you edit. Stop it with Ctrl+C.

`npm run build` typechecks, then writes `main.js`. That file is gitignored. Pushing a tag that exactly matches the `version` in `manifest.json` (for example `1.2.0`, with no `v` prefix) publishes a GitHub release and attaches `main.js`, `manifest.json`, and `styles.css` when those files exist. The release notes are the matching section of `CHANGELOG.md`. If that section is missing, the workflow falls back to generated notes.

`src/core` does not import Obsidian. `src/main.ts`, `src/settings.ts`, and `src/vault-sync.ts` are the Obsidian adapter.

The docs site is [cornerstonecode.github.io/heypocket-to-obsidian](https://cornerstonecode.github.io/heypocket-to-obsidian/). Source is `docs/index.html`.

## Contributing

See [CONTRIBUTING.md](CONTRIBUTING.md). Do not include API keys, `.env` files, or `data.json`.

## License

[MIT](LICENSE). Copyright (c) 2026 Mike Gotfryd.
