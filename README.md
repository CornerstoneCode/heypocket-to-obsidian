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

Every recording in your date range (the last 30 days by default) becomes a note, and a notice reports the result, for example `HeyPocket Sync: synced 12 recordings (12 new).` New installs also get person and topic hubs, Graph View links, and Bases tables right away. Sync then runs on startup and every 30 minutes, and both can be changed.

## See it in Obsidian

The screenshots were taken in Obsidian 1.15.1 with HeyPocket Sync 1.3.0. The vault is a sample with made-up people and meetings.

### People and the topics they discuss

![Obsidian person hub note for Maya Lin created by HeyPocket Sync, listing the topics she discusses with recording counts, such as Mobile Redesign in 3 recordings and API Performance in 2, her frequent collaborators, and her open action items, beside a local graph of her people and topics and her linked recordings](https://raw.githubusercontent.com/CornerstoneCode/heypocket-to-obsidian/main/docs/screenshots/person-hub.png)

Open any person and see the topics from every recording they were part of, ranked by how often they come up, the people they meet with most, and the action items they own. Topic notes list the people who discuss them, so the correlation works in both directions.

### Mind Map canvas

![HeyPocket Mind Map canvas in Obsidian with framed columns for People, Recordings, and Topics, joined by edges from each voice recording to its speakers and topics](https://raw.githubusercontent.com/CornerstoneCode/heypocket-to-obsidian/main/docs/screenshots/mind-map-canvas.png)

People, recordings, and topics sit in separate framed columns on a native Obsidian canvas. Each recording is a file node, so any note opens straight from the map.

### Graph View

![Obsidian Graph View of synced HeyPocket recordings with people in amber, topics in violet, and recordings in blue, showing which people share which topics](https://raw.githubusercontent.com/CornerstoneCode/heypocket-to-obsidian/main/docs/screenshots/graph-view.png)

Graph View shows your whole vault at once. People who share a topic end up close together.

### Obsidian Bases tables

![HeyPocket Recordings.base and HeyPocket People.base open in Obsidian Bases, listing seven synced voice recordings with Name, Date, Duration, Tags, and Updated columns, and four people with recording counts, top topics, frequent collaborators, open action items, and last meeting date](https://raw.githubusercontent.com/CornerstoneCode/heypocket-to-obsidian/main/docs/screenshots/bases-view.png)

`HeyPocket Recordings.base` lists every synced recording with its date, duration, tags, and last update. `HeyPocket People.base` and `HeyPocket Topics.base` do the same for people and topics, with meeting counts, top topics, collaborators, and open action items. Sort, filter, and group them like any Base.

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

The people and topics mind map is on for new installs. It reads the speakers, tags, and topics already in your recordings and links them with wikilinks, so Graph View connects people to the topics they discuss. Person hubs list their related topics, frequent collaborators, and the open action items that are actually theirs. Topic hubs list their related people and a timeline of recent meetings with a one-line takeaway on that topic. Speaker aliases turn a generic label such as `Speaker 1` into a real person: `Speaker 1 = People/Maya Lin` makes your own `People/Maya Lin` note the person hub, so there is never a second Maya Lin note. Hub sections live between HeyPocket markers, and anything you write around them stays yours.

### Obsidian Bases and Daily Notes integration

- **Bases.** `HeyPocket Recordings.base` gives you a sortable table of every recording, on by default. With the mind map on, `HeyPocket People.base` and `HeyPocket Topics.base` sit next to it, so you can sort people by recordings or open action items and topics by their latest meeting.
- **Daily Notes.** Link each day's recordings under a heading you choose. The link is added once and the rest of the daily note stays as you wrote it.
- **Action items rollup.** One note gathers open tasks, grouped by recording, newest first, with a link back to each source note.
- **Canvas.** The mind map is written as a native Obsidian canvas file.

### Local-first privacy and idempotent sync

- **Local-first.** The plugin has no servers and no telemetry. Notes are written only to your vault, and the only network requests go from your device to Pocket's public API with your own key.
- **Idempotent.** Notes are matched by recording id, so a note you rename or move in Obsidian still updates and a re-run never creates a duplicate. The plugin never scans your whole vault.
- **Your writing is safe.** The plugin updates only its own managed block. Anything you write outside it is left alone, and tasks you check off in Obsidian stay checked on the next sync.

### Mobile and desktop compatibility

HeyPocket Sync is not desktop-only. It uses Obsidian's own request API, so the same plugin runs on Windows, macOS, Linux, iOS, and Android with Obsidian 1.5.0 or later. Settings wrap cleanly on narrow screens, and a vault shared through Obsidian Sync or iCloud stays free of duplicate notes and conflict copies. See [Multi-device sync](#multi-device-sync).

## Frequently asked questions

### How do I sync HeyPocket recordings to Obsidian?

Install HeyPocket Sync from **Settings**, **Community plugins**, then create an API key in the Pocket app under **Settings**, **Developer**, **API keys** and paste it into the plugin settings. Run **Sync now** and each recording in your date range becomes one Markdown note in the folder you chose. After that, sync runs on startup and every 30 minutes by default.

### Is HeyPocket Sync free?

Yes. The plugin is free, open source, and released under the MIT license, with no paid tier. You still need a Pocket account and an API key, and Pocket sets the price of its own recorder and plans.

### Does HeyPocket Sync require a third-party server or a paid automation tool like Zapier?

No. The plugin runs inside Obsidian, and your device talks directly to Pocket's public API with your own key. There is no relay server, no Zapier or other automation account, and no telemetry.

### What data is imported from HeyPocket into Obsidian?

Each recording's title, date, duration, tags, summary, and action items are imported, along with the assignee and due date when Pocket provides them. The transcript, with speaker names, is included when you turn it on. Audio files are not downloaded.

### Does it work with Obsidian Bases, Canvas, Graph View, and Daily Notes?

Yes. Bases tables, Graph View links, and the mind map canvas are on for new installs, and Daily Notes links are one toggle away. The plugin can write `HeyPocket Recordings.base`, `HeyPocket People.base`, and `HeyPocket Topics.base` tables for Bases, a mind map canvas for Canvas, wikilinks that connect people, topics, and recordings in Graph View, and links to each day's recordings in your daily note. Opening the canvas requires the core Canvas plugin to be enabled.

### Will syncing again overwrite my edits or create duplicate notes?

No duplicates: notes are matched by recording id, and the plugin remembers where each note lives, so renaming or moving a note, or changing the notes folder, does not break the match. It never scans your whole vault. A sync rewrites only the managed block between the plugin's markers, plus a few properties it owns. Text you write outside that block, and your other properties, are left alone. Tasks you check off inside the block stay checked, and a note whose content would not change is not written again.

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

Settings open with **Quick setup** (API key, notes folder, Sync now and Resync all), then **Features** and **Schedule and date range**. Options that depend on a toggle stay hidden until you turn it on, and only the date input your date range needs is shown. The custom note template, sync filters and tags, speaker aliases, and file naming sit on a separate **Advanced** page. On Obsidian versions before 1.13, Advanced is a collapsible section that starts closed.

<details>
<summary>All settings and defaults</summary>

| Setting | Default | What it does |
| --- | --- | --- |
| API key | empty | Bearer token for the Pocket public API. |
| Notes folder | `HeyPocket` | Folder for new notes. Renamed or moved notes stay where they are and are updated in place, including after you change this setting. The action items rollup and the mind map read only this folder, so keep recording notes inside it. |
| People and topics mind map | on | Person and topic hubs, Graph View links, and an optional canvas. On for new installs. An install that saved settings before 1.3.0 keeps its saved choice. |
| Add Graph View links to notes | on | Adds a Connections section and writes person and topic hubs. Run **Resync all** after changing this. |
| Generate Obsidian Canvas | on | Writes the canvas after each sync. The file is written again only when the map changes. |
| Canvas max recordings | `40` | How many of the most recent recordings to place on the canvas. |
| Mind map folder | `HeyPocket/Mind Map` | Folder for generated hub notes and the canvas file. |
| Generate Obsidian Bases views | on | Writes `HeyPocket Recordings.base` in the notes folder, plus `HeyPocket People.base` and `HeyPocket Topics.base` when the mind map is on. Turning it off leaves existing files alone. An install that saved settings before 1.3.0 keeps its saved choice. |
| Include action items | on | Adds checklist tasks. Run **Resync all** after changing this. |
| Include transcript | off | Adds a Transcript section. Run **Resync all** after changing this. People hubs do not need it. With the mind map on, the sync asks Pocket for the speaker list even when this is off. |
| Maintain action items rollup note | off | Rewrites the rollup with open tasks, grouped by recording, newest first. |
| Action items rollup path | `HeyPocket/HeyPocket Action Items.md` | Replaced on each rebuild. |
| Link recordings in Daily Notes | off | Adds `- [[note\|title]]` under the heading in that day's daily note. Existing links stay put. |
| Daily Notes heading | `## Conversations` | Heading that receives those links. |
| Daily Notes folder | empty | Overrides the core Daily Notes folder. Blank uses that plugin's folder and format, or the vault root and `YYYY-MM-DD`. |
| Sync on startup | on | Sync once after the workspace is ready. |
| Auto-sync interval (minutes) | `30` | `0` turns the timer off. |
| Date range | Last 30 days | All time, Last 7 days, Last 30 days, Last 90 days, a custom number of days, or since a date. Passed as `start_date` on every sync. An upgrade keeps your saved window. |
| Custom days | `30` | Shown when the date range is a custom number of days. `0` fetches all history. |
| Since date | empty | `YYYY-MM-DD`. Shown when the date range is since a date. |
| Custom note template | empty | Markdown layout for the note body. Empty keeps the built-in layout. See [Custom note templates](#custom-note-templates). |
| Minimum duration (seconds) | `0` | Recordings shorter than this are left out and counted in the sync summary. `0` syncs every recording. |
| Include tags | empty | Comma-separated. When set, only recordings with one of these tags sync. |
| Exclude tags | empty | Comma-separated. A matching tag skips the recording, even if it is also included. |
| Use Obsidian Tasks due-date format | off | Due dates use `📅 YYYY-MM-DD`. |
| Speaker aliases | empty | One `Pocket name = vault note` mapping per line. The transcript links to that note, and with the mind map on, that note becomes the person hub. |
| Note path template | `{{date}} {{title}}` | Tokens: `{{year}}`, `{{month}}`, `{{day}}`, `{{date}}`, `{{title}}`, `{{id}}`. Slashes add folders. A saved `YYYY-MM-DD Title` pattern is copied here on upgrade. |

</details>

**Test connection** sits on the API key row. It calls the list endpoint with `limit=1` and reports the connection, `pagination.total`, and `x-ratelimit-remaining` / `x-ratelimit-limit` when Pocket sends them.

When a manual sync, or a sync that changed something, finishes, a notice reports the result, for example `HeyPocket Sync: synced 12 recordings (12 new, 3 unchanged).`

Commands: **Sync now**, **Resync all**, **Rebuild HeyPocket Bases view**, **Rebuild HeyPocket action items**, and **Rebuild HeyPocket Mind Map**. A microphone ribbon icon runs Sync now. The status bar shows `HeyPocket: syncing...`, `HeyPocket: synced 8:30 AM`, or `HeyPocket: sync failed`. Click it to sync. Obsidian hides that item on mobile.

The Bases file has three tables: All Recordings and Recordings with Tags, both sorted by date descending, and Longest First, sorted by the numeric duration. Columns are the file name, date, duration, tags, and the last update time, with display names Name, Date, Duration, Tags, and Updated. Duration reads as `46m` or `1h 12m`, and Updated reads as `2026-12-10 09:04` in your local time. The notes keep the raw `duration` seconds and `heypocket_updated` values in frontmatter. The Duration column shows text, so clicking its header sorts alphabetically. Use the Longest First table, or add the `duration` property as a column, for a numeric sort. The filter is `source == "heypocket"` plus a non-empty `heypocket_id`, so mind map hub notes stay out of the table.

`HeyPocket People.base` matches `type == "heypocket-person"` or `heypocket_hub == "person"`, so generated hubs and your own alias notes each show up once. It has three tables: All People sorted by recording count, People with Open Action Items, and Recently Active People. Columns are Person, Recordings, Top topics, Frequent collaborators, Open action items, and Last meeting. `HeyPocket Topics.base` matches `type == "heypocket-topic"` or `heypocket_hub == "topic"` and has All Topics and Recent Topics, with Topic, Recordings, Key people, and Latest meeting columns. Both read the properties the plugin writes on each hub note.

The list API filters by recording date, not by "changed since last sync". Notes already in the vault are left alone when their recording falls outside the date range or below the minimum duration.

## How a sync works

1. The plugin lists your recordings from Pocket, limited to the date range.
2. Tag filters and the minimum duration leave out recordings you do not want. Those cost no further requests.
3. It fetches details for recordings that are new or whose last update changed.
4. It creates or updates one Markdown note per recording, matched by `heypocket_id`, first in the notes folder and then at the path the plugin remembers for notes you moved out of it.

**Sync now** skips notes whose `heypocket_updated` is unchanged. **Resync all** rewrites the managed block even when the timestamp matches, and still leaves a note untouched when its content would not change. If two notes share an id, both are left unchanged and the duplicate is reported.

## Custom note templates

The **Custom note template** setting replaces the layout inside the managed block. Frontmatter is always written by the plugin, so properties, Bases, and idempotent sync keep working. A template that starts with its own frontmatter has that part ignored. Leave the setting empty to keep the built-in layout. **Use starter template** fills in a template that matches it, without the transcript, so choosing it never turns transcripts on. Add a `## Transcript` heading with `{{transcript}}` when you want one.

| Placeholder | Value |
| --- | --- |
| `{{title}}` | Recording title. |
| `{{date}}` | Recording date, `YYYY-MM-DD` in UTC. |
| `{{duration}}` | Readable length, such as `46m` or `1h 5m`. |
| `{{summary}}` | The Pocket summary as Markdown. |
| `{{action_items}}` | Checklist tasks, one per line. |
| `{{people}}` | Named speakers. Aliased speakers, and mind map hubs when graph links are on, become wikilinks. |
| `{{topics}}` | Topics from the summary, exactly as the Connections section lists them, linked to mind map hubs when graph links are on. |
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

Keep an `## Action items` heading above `{{action_items}}` so the action items rollup and person hubs find open tasks. Settings show a warning under the template when either one is missing. Unknown placeholders are left as typed, and settings list them. Run **Resync all** after you change the template so existing notes pick it up.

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
- A speaker alias such as `Mike G = People/Mike Gotfryd` or `Speaker 1 = People/Maya Lin` links that speaker to the note you already have. The transcript uses a wikilink. Without an alias, the name stays plain text. In the mind map, that note becomes the person hub. See [Speaker aliases and your own people notes](#speaker-aliases-and-your-own-people-notes).

File names drop characters that are illegal on Windows. New notes use the note path template inside the folder you chose. If the target name is already used by a different note, the recording id is appended. An existing note is not renamed.

## HeyPocket Mind Map

The people and topics mind map is on for new installs. An install that saved settings before 1.3.0 keeps its saved choice, so an upgrade never changes your notes on its own. It uses only Obsidian's graph and canvas. Writing the canvas file does not require the core Canvas plugin to be enabled, and sync still finishes if that plugin is off. You need the core Canvas plugin enabled to open the canvas.

Three kinds of links are taken from each recording:

- **People.** Named speakers from the transcript and from the recording's speaker list. Generic labels such as `SPEAKER_00`, `Speaker 1`, and `Me` are skipped unless a speaker alias names them. The same name with different capitalization is one person. A speaker alias maps the speaker to one canonical person, so `Speaker 1 = People/Maya Lin` and `Maya = People/Maya Lin` both land on your `People/Maya Lin` note.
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

The first time a person, topic, or tag appears, the plugin creates a hub note under `HeyPocket/Mind Map/People`, `Topics`, or `Tags`. The note has a type of `heypocket-person`, `heypocket-topic`, or `heypocket-tag`, and person and topic hubs also carry `heypocket_hub`. It does not set `source` to heypocket. A person note lists the topics that show up in the same recordings, and a topic note lists the people, each as a wikilink with a recording count. That gives Graph View a direct link between people and topics.

Person and topic hubs keep their generated sections between `<!-- heypocket:person-hub:start -->` and `<!-- heypocket:person-hub:end -->` (or the `topic-hub` markers). Write anything you like above or below them: every sync and **Rebuild HeyPocket Mind Map** refreshes the counts, topics, collaborators, action items, timelines, and Bases properties inside the markers and leaves the rest of the note, including your own properties, as you wrote it. A hub from 1.2.x that you never edited is upgraded in place. A 1.2.x hub you edited has no markers yet, so it is left alone. Delete it and run **Rebuild HeyPocket Mind Map** to get a fresh one.

### Speaker aliases and your own people notes

A speaker alias that points at a note path, such as `Speaker 1 = People/Maya Lin`, makes `People/Maya Lin.md` the person hub. The plugin writes its managed block and its `heypocket_hub`, `recording_count`, `last_meeting`, `top_topics`, `collaborators`, and `open_action_items` properties into that note, and creates the note if it does not exist yet. Everything else in the note stays yours, including properties such as `type` or `aliases`. No second `Maya Lin` note is created under the mind map folder, so Quick Switcher, Graph View, the canvas, and `HeyPocket People.base` all show one Maya Lin. If an older generated hub for that person still holds only generated content, it moves to the trash. A bare alias such as `Speaker 1 = Maya Lin` only names the speaker and keeps a generated hub.

A person hub has these sections:

- **Topics.** Topics from the recordings this person is in, with recording counts.
- **Frequent collaborators.** Other people from the same recordings, with a meeting count, most frequent first.
- **Open action items.** Unchecked items, only from recordings this person was in. **Assigned or mentioned** lists items whose Pocket assignee is this person, or that name them in full (or by a multi-word speaker alias). A first name on its own never assigns an item, so "Mark the milestone complete" or "Will review the budget" never lands on Mark or Will, and "Maya to book the room" is not split between two people named Maya. **Unassigned, from shared recordings** lists items with no owner from the same recordings, labeled as such. The `open_action_items` property counts only the assigned list. Each item links to its source recording and date. Check an item off in the recording note and it leaves the hub on the next sync or rebuild.

A topic hub has a **People** section and a **Timeline of recent meetings**, newest first, with the date, a link to the recording, the people in it, and the first sentence of its summary.

Hub notes also carry properties for Bases: `recording_count` and `last_meeting` on both, plus `top_topics`, `collaborators`, and `open_action_items` on person hubs and `key_people` on topic hubs. Run **Resync all** after turning graph links on so existing recording notes pick up the section. Turn the mind map off and run **Resync all** to remove it.

### Canvas

With **Generate Obsidian Canvas** on, sync writes `HeyPocket/Mind Map/HeyPocket Mind Map.canvas`. Recordings are file nodes, so you can open the note from the canvas. People sit in a column on the left, recordings in the center, and topics on the right. Tags sit in their own lane under the recordings, so those edges do not cut across the people and topic cards. People and topics are ordered by the recordings they connect to, which keeps an edge short and horizontal. Each column has a group frame. Edges connect each recording to its people, tags, and topics.

Only the most recent recordings are placed on the canvas. The default cap is 40, so a large vault stays readable. When graph links are on, hub notes are still created for links that fall outside that cap.

The canvas file is generated. The next sync, or **Rebuild HeyPocket Mind Map**, writes it again only when the map changes. Copy the file first if you want to keep a layout you arranged by hand.

**Rebuild HeyPocket Mind Map** refreshes hub notes, alias notes, and the canvas from the notes already in the vault. It does not call Pocket.

## Privacy and network

**Network use.** The plugin makes network requests only to the Pocket API at `https://public.heypocketai.com`, using your own Pocket API key, to list and read your recordings. It needs a Pocket account and an API key you create in the Pocket app. It sends nothing to the maintainers or to any other service.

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
