# HeyPocket Sync for Obsidian

**Sync HeyPocket (Pocket AI) voice recordings into Obsidian as Markdown notes, with summaries, action items, transcripts, and a people and topics knowledge graph.**

HeyPocket Sync is a free, MIT-licensed Obsidian plugin for anyone who records meetings, calls, and ideas with a HeyPocket (Pocket AI) voice recorder and keeps their knowledge in Obsidian. Each recording becomes one Markdown note in your vault, and every later sync updates that same note. The plugin runs entirely inside Obsidian on your device, with no relay server, no subscription, and no automation service in between.

[![Install from Obsidian Community Plugins](https://img.shields.io/badge/Install-Obsidian%20Community%20Plugins-7c3aed)](https://community.obsidian.md/plugins/heypocket-sync)
[![CI](https://github.com/CornerstoneCode/heypocket-to-obsidian/actions/workflows/ci.yml/badge.svg)](https://github.com/CornerstoneCode/heypocket-to-obsidian/actions/workflows/ci.yml)
[![MIT license](https://img.shields.io/github/license/CornerstoneCode/heypocket-to-obsidian)](LICENSE)
[![GitHub release](https://img.shields.io/github/v/release/CornerstoneCode/heypocket-to-obsidian?display_name=tag)](https://github.com/CornerstoneCode/heypocket-to-obsidian/releases)

## Install from Obsidian Community Plugins

1. In Obsidian, open **Settings**, then **Community plugins**, and select **Browse**.
2. Search for **HeyPocket Sync**, or open the [HeyPocket Sync page in the community directory](https://community.obsidian.md/plugins/heypocket-sync).
3. Select **Install**, then **Enable**.

Requires Obsidian 1.5.0 or later on desktop or mobile.

## Quick start

1. In the Pocket app, open **Settings**, **Developer**, **API keys**, and create a key. It starts with `pk_`.
2. In Obsidian, open **Settings**, **HeyPocket Sync**, and paste the key.
3. Choose the folder for your notes. The default is `HeyPocket`.
4. Run **Sync now** from the command palette, the microphone ribbon icon, or the status bar.

Every recording in your lookback window (30 days by default) becomes a note. Sync then runs on startup and every 30 minutes, and both can be changed.

## See it in Obsidian

The screenshots were taken in Obsidian 1.15.1 with HeyPocket Sync 1.2.2. The vault is a sample with made-up people and meetings.

### People and the topics they discuss

![Obsidian person hub note for Maya Lin created by HeyPocket Sync, listing the topics she discusses with recording counts, such as Mobile Redesign in 3 recordings and API Performance in 2, beside a local graph and linked recordings](https://raw.githubusercontent.com/CornerstoneCode/heypocket-to-obsidian/main/docs/screenshots/person-hub.png)

Open any person and see the topics from every recording they were part of, ranked by how often they come up. Topic notes list the people who discuss them, so the correlation works in both directions.

### Mind Map canvas

![HeyPocket Mind Map canvas in Obsidian with framed columns for People, Recordings, and Topics, joined by edges from each voice recording to its speakers and topics](https://raw.githubusercontent.com/CornerstoneCode/heypocket-to-obsidian/main/docs/screenshots/mind-map-canvas.png)

People, recordings, and topics sit in separate framed columns on a native Obsidian canvas. Each recording is a file node, so any note opens straight from the map.

### Graph View

![Obsidian Graph View of synced HeyPocket recordings with people in amber, topics in violet, and recordings in blue, showing which people share which topics](https://raw.githubusercontent.com/CornerstoneCode/heypocket-to-obsidian/main/docs/screenshots/graph-view.png)

Graph View shows your whole vault at once. People who share a topic end up close together.

### Obsidian Bases table

![HeyPocket Recordings.base open in Obsidian Bases, listing seven synced voice recordings with Name, Date, Duration, Tags, and Updated columns](https://raw.githubusercontent.com/CornerstoneCode/heypocket-to-obsidian/main/docs/screenshots/bases-view.png)

`HeyPocket Recordings.base` lists every synced recording with its date, duration, tags, and last update. Sort, filter, and group it like any Base.

### Structured recording notes

![Synced HeyPocket recording note in Obsidian with frontmatter properties, a summary organized by topic, and action items with owners and due dates](https://raw.githubusercontent.com/CornerstoneCode/heypocket-to-obsidian/main/docs/screenshots/synced-note.png)

One note per recording, with properties, the summary, and action items that carry owners and due dates.

## Features

### What gets synced

- **Summary.** The summary Pocket generated for the recording, as Markdown.
- **Action items.** A checklist with completed items checked, plus the assignee and due date when Pocket provides them. Due dates can use the Obsidian Tasks format.
- **Transcript.** Optional, with speaker names. Unnamed speakers appear as Speaker 1, Speaker 2, and so on.
- **Properties.** Title, date, duration, tags, recording id, and last update time, written as frontmatter.
- **Filters and filing.** Include and exclude tags choose which recordings sync. A date range imports all time, the last 7, 30, or 90 days, or everything since a date you pick. A minimum duration leaves out accidental pocket recordings. A path template with year, month, day, date, title, and id files each note into the folders you want.
- **Custom note templates.** Lay out the note body your way with `{{title}}`, `{{date}}`, `{{duration}}`, `{{summary}}`, `{{action_items}}`, `{{people}}`, `{{topics}}`, `{{tags}}`, and `{{transcript}}`. Leave it empty to keep the built-in layout.

### People and Topics knowledge graph

HeyPocket Mind Map is optional and off until you turn it on. It reads the speakers, tags, and topics already in your recordings and links them with wikilinks, so Graph View connects people to the topics they discuss. Person hubs list their related topics, topic hubs list their related people, and each link shows a recording count. Speaker aliases point a Pocket name at a note you already have, so no duplicate people notes appear.

### Obsidian Bases and Daily Notes integration

- **Bases.** An optional `HeyPocket Recordings.base` file gives you a sortable table of every recording.
- **Daily Notes.** Link each day's recordings under a heading you choose. The link is added once and the rest of the daily note stays as you wrote it.
- **Action items rollup.** One note gathers open tasks, grouped by recording, newest first, with a link back to each source note.
- **Canvas.** The mind map is written as a native Obsidian canvas file.

### Local-first privacy and idempotent sync

- **Local-first.** The plugin has no servers and no telemetry. Notes are written only to your vault, and the only network requests go from your device to Pocket's public API with your own key.
- **Idempotent.** Notes are matched by recording id anywhere in your vault, so a renamed or moved note still updates and a re-run never creates a duplicate.
- **Your writing is safe.** The plugin updates only its own managed block. Anything you write outside it is left alone, and tasks you check off in Obsidian stay checked on the next sync.

### Mobile and desktop compatibility

HeyPocket Sync is not desktop-only. It uses Obsidian's own request API, so the same plugin runs on Windows, macOS, Linux, iOS, and Android with Obsidian 1.5.0 or later. Settings wrap cleanly on narrow screens, and a vault shared through Obsidian Sync or iCloud stays free of duplicate notes and conflict copies. See [Multi-device sync](#multi-device-sync).

## Frequently asked questions

### How do I sync HeyPocket recordings to Obsidian?

Install HeyPocket Sync from **Settings**, **Community plugins**, then create an API key in the Pocket app under **Settings**, **Developer**, **API keys** and paste it into the plugin settings. Run **Sync now** and each recording in your lookback window becomes one Markdown note in the folder you chose. After that, sync runs on startup and every 30 minutes by default.

### Is HeyPocket Sync free?

Yes. The plugin is free, open source, and released under the MIT license, with no paid tier. You still need a Pocket account and an API key, and Pocket sets the price of its own recorder and plans.

### Does HeyPocket Sync require a third-party server or a paid automation tool like Zapier?

No. The plugin runs inside Obsidian, and your device talks directly to Pocket's public API with your own key. There is no relay server, no Zapier or other automation account, and no telemetry.

### What data is imported from HeyPocket into Obsidian?

Each recording's title, date, duration, tags, summary, and action items are imported, along with the assignee and due date when Pocket provides them. The transcript, with speaker names, is included when you turn it on. Audio files are not downloaded.

### Does it work with Obsidian Bases, Canvas, Graph View, and Daily Notes?

Yes, and each one is optional. The plugin can write a `HeyPocket Recordings.base` table for Bases, a mind map canvas for Canvas, wikilinks that connect people, topics, and recordings in Graph View, and links to each day's recordings in your daily note. Opening the canvas requires the core Canvas plugin to be enabled.

### Will syncing again overwrite my edits or create duplicate notes?

No duplicates: notes are matched by recording id anywhere in your vault, so renaming or moving a note does not break the match. A sync rewrites only the managed block between the plugin's markers, plus a few properties it owns. Text you write outside that block, and your other properties, are left alone. Tasks you check off inside the block stay checked, and a note whose content would not change is not written again.

### Does HeyPocket Sync work on Obsidian Mobile?

Yes. The plugin is not desktop-only and works in Obsidian 1.5.0 or later on iOS and Android, with the same notes and settings as desktop. The status bar item is hidden on mobile because Obsidian hides it there.

### Does it work on the free Pocket plan?

The plugin saves whatever summaries, transcripts, and action items the Pocket API returns for your key. Pocket's free plan keeps summaries for a limited time, and the plugin cannot recreate a summary that Pocket no longer returns. Your account must be able to create an API key for sync to sign in.

## Configuration

### API key

1. Open the Pocket app.
2. Go to Settings, Developer, API keys.
3. Create a key. It starts with `pk_`.
4. In Obsidian, open Settings, HeyPocket Sync, and save the key.

On Obsidian 1.11.4 and later the key is stored in Obsidian secret storage and is not written to `data.json`. On older versions it is saved in this plugin's `data.json` in plaintext. The settings page says which one is in use.

### Settings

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
| Date range | Last 30 days | All time, Last 7 days, Last 30 days, Last 90 days, a custom number of days, or since a date. Passed as `start_date` on every sync. An upgrade keeps your saved window. |
| How far back (days) | `30` | Used when the date range is a custom number of days. `0` fetches all history. |
| Since date | empty | `YYYY-MM-DD`. Used when the date range is since a date. |
| Minimum duration (seconds) | `0` | Recordings shorter than this are left out and counted in the sync summary. `0` syncs every recording. |
| Custom note template | empty | Markdown layout for the note body. Empty keeps the built-in layout. See [Custom note templates](#custom-note-templates). |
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

The list API filters by recording date, not by "changed since last sync". Notes already in the vault are left alone when their recording falls outside the date range or below the minimum duration.

## How a sync works

1. The plugin lists your recordings from Pocket, limited to the date range.
2. Tag filters and the minimum duration leave out recordings you do not want. Those cost no further requests.
3. It fetches details for recordings that are new or whose last update changed.
4. It creates or updates one Markdown note per recording, matched by `heypocket_id` anywhere in the vault.

**Sync now** skips notes whose `heypocket_updated` is unchanged. **Resync all** rewrites the managed block even when the timestamp matches, and still leaves a note untouched when its content would not change. If two notes share an id, both are left unchanged and the duplicate is reported.

## Custom note templates

The **Custom note template** setting replaces the layout inside the managed block. Frontmatter is always written by the plugin, so properties, Bases, and idempotent sync keep working. A template that starts with its own frontmatter has that part ignored. Leave the setting empty to keep the built-in layout. **Use starter template** fills in a template that matches it.

| Placeholder | Value |
| --- | --- |
| `{{title}}` | Recording title. |
| `{{date}}` | Recording date, `YYYY-MM-DD` in UTC. |
| `{{duration}}` | Readable length, such as `46m` or `1h 5m`. |
| `{{summary}}` | The Pocket summary as Markdown. |
| `{{action_items}}` | Checklist tasks, one per line. |
| `{{people}}` | Named speakers. Aliased speakers, and mind map hubs when graph links are on, become wikilinks. |
| `{{topics}}` | Topics from the summary, linked to mind map hubs when graph links are on. |
| `{{tags}}` | Pocket tags as inline tags, such as `#meeting`. |
| `{{transcript}}` | Transcript with speaker names. Using it fetches the transcript even when **Include transcript** is off. |

```markdown
# {{title}}

Recorded {{date}} ({{duration}}) with {{people}}

## Summary

{{summary}}

## Action items

{{action_items}}
```

Keep an `## Action items` heading above `{{action_items}}` so the action items rollup finds open tasks. Unknown placeholders are left as typed. Run **Resync all** after you change the template so existing notes pick it up.

## Multi-device sync

HeyPocket Sync is safe to run on several devices that share one vault through Obsidian Sync, iCloud, or another file sync service.

- **No shared state file.** Each note carries its own `heypocket_id` and `heypocket_updated` properties. There is no sync database that two devices could overwrite.
- **Same path, same bytes.** A recording renders to the same path and the same content on every device, so two devices that sync the same recording write one identical file.
- **No-op syncs write nothing.** A note, daily note link, Bases file, or canvas whose content would not change is not written again, so sync services see no change and make no conflict copies.
- **Late arrivals are adopted.** Before it creates a note, the plugin checks the target path. A note another device already delivered there, even one Obsidian has not indexed yet, is updated in place instead of copied.
- **One sync at a time.** A sync that starts while another is running on the same device is skipped.

To keep traffic low, you can turn on **Sync on startup** and auto-sync on one main device and run **Sync now** by hand on the others.

## Recording note format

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
- `duration` is the length value Pocket returns for the recording.
- `tags` always includes `heypocket`, plus the recording's tag names. Tags already on the note are kept.
- These properties are rewritten: `title`, `date`, `duration`, `tags`, `heypocket_id`, `heypocket_updated`, and `source`. Other properties are left as they are.
- Transcript and action items are omitted when those settings are off.
- A completed action item is written as `- [x]` and an open one as `- [ ]`.
- An assignee or due date is appended when Pocket sends one, for example `(Dana, due 2026-03-01)`. With **Use Obsidian Tasks due-date format** on, that due date is written as `📅 2026-03-01` instead.
- A transcript speaker name from Pocket is kept. A raw label such as `SPEAKER_00` or `SPEAKER_01` is written as `Speaker 1` or `Speaker 2`.
- A speaker alias such as `Mike G = People/Mike Gotfryd` links that speaker to the note you already have. The transcript uses a wikilink. Without an alias, the name stays plain text. A mind map link for an unmapped speaker points at `HeyPocket/Mind Map/People/` instead of copying a mapped person into a second note.

File names drop characters that are illegal on Windows. New notes use the note path template inside the folder you chose. If the target name is already used by a different note, the recording id is appended. An existing note is not renamed.

## HeyPocket Mind Map

HeyPocket Mind Map is off by default. Turn it on in settings when you want it. It uses only Obsidian's graph and canvas. Writing the canvas file does not require the core Canvas plugin to be enabled, and sync still finishes if that plugin is off. You need the core Canvas plugin enabled to open the canvas.

Three kinds of links are taken from each recording:

- **People.** Named speakers from the transcript and from the recording's speaker list. Generic labels such as `SPEAKER_00`, `Speaker 1`, and `Me` are skipped. The same name with different capitalization is one person. A speaker alias links that person to a note you already have, and the plugin does not create a second hub for them.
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

With **Generate Obsidian Canvas** on, sync writes `HeyPocket/Mind Map/HeyPocket Mind Map.canvas`. Recordings are file nodes, so you can open the note from the canvas. People sit in a column on the left, recordings in the center, and topics on the right. Tags sit in their own lane under the recordings, so those edges do not cut across the people and topic cards. People and topics are ordered by the recordings they connect to, which keeps an edge short and horizontal. Each column has a group frame. Edges connect each recording to its people, tags, and topics.

Only the most recent recordings are placed on the canvas. The default cap is 40, so a large vault stays readable. When graph links are on, hub notes are still created for links that fall outside that cap.

The canvas file is generated. The next sync, or **Rebuild HeyPocket Mind Map**, writes it again only when the map changes. Copy the file first if you want to keep a layout you arranged by hand.

**Rebuild HeyPocket Mind Map** refreshes missing hub notes and the canvas from the notes already in the vault. It does not call Pocket.

## Privacy and network

The plugin runs entirely inside Obsidian. It has no servers and no backend, and it collects no telemetry or analytics. The maintainers never see or store your recordings, notes, or key. Details, with the code that implements each claim, are in [PRIVACY.md](PRIVACY.md).

Requests go only to `https://public.heypocketai.com`:

- `GET /api/v1/public/recordings`
- `GET /api/v1/public/recordings/{id}`

The header is `Authorization: Bearer` and your key. No other host. No telemetry.

A 429 waits for `Retry-After` when Pocket sends one. Otherwise it waits until `x-ratelimit-reset` (Unix seconds), and never longer than 60 seconds. If neither header is usable, it backs off and retries.

To report a vulnerability, use GitHub private security advisories. See [SECURITY.md](SECURITY.md). Do not include your API key.

## Alternative installation methods

### Manual

1. Download `main.js`, `manifest.json`, and `styles.css` from the latest GitHub release.
2. Create `<vault>/.obsidian/plugins/heypocket-sync/`.
3. Copy the three files into that folder.
4. Reload Obsidian and enable HeyPocket Sync under **Settings**, **Community plugins**.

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

## Links

- [Project website](https://cornerstonecode.github.io/heypocket-to-obsidian/)
- [Community directory page](https://community.obsidian.md/plugins/heypocket-sync)
- [Changelog](CHANGELOG.md) and [releases](https://github.com/CornerstoneCode/heypocket-to-obsidian/releases)
- [Contributing](CONTRIBUTING.md)

HeyPocket Sync is not affiliated with or endorsed by HeyPocket or Obsidian. HeyPocket, Pocket, and Obsidian are trademarks of their respective owners.

## License

[MIT](LICENSE). Copyright (c) 2026 Mike Gotfryd.
