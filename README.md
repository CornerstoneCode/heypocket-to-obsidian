# HeyPocket Sync for Obsidian

**Sync HeyPocket (Pocket AI) voice recordings into Obsidian as Markdown notes, filed by date and organized by recurring meeting, project, and person, with decisions and action items up front and one list of everything still open.**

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
2. In Obsidian, open **Settings**, **HeyPocket Sync**, and paste the key into **API key**. Select **Test connection** to check it.
3. Enter **Your name** as Pocket shows it when you speak, for example `Maya Lin`. This is optional and sync works without it, but with it your own meetings link to the people you met and items Pocket assigns to "me" are assigned to you.
4. Choose the folder for your notes. The default is `HeyPocket`.
5. Run **Sync now** from the command palette, the microphone ribbon icon, or the status bar.

Every recording in your date range (the last 30 days by default) becomes a note, and a notice reports the result, for example `HeyPocket Sync: synced 12 recordings (12 new).` New installs use the structured layout: meeting notes filed by local date and time, a series note for each recurring meeting, project notes found in your meeting titles, people notes for the people you meet often, one action items note, and a Bases table. Sync then runs on startup and every 30 minutes, and both can be changed.

## See it in Obsidian

The screenshots were taken in Obsidian 1.15.1. The vault is a sample with made-up people, products, and meetings.

### Meeting notes and the action items note

![A HeyPocket meeting note in Obsidian with its date, duration, project, and people on one line, then decisions and action items, beside the HeyPocket Action Items note listing overdue items with owners, due dates, and links back to each meeting](https://raw.githubusercontent.com/CornerstoneCode/heypocket-to-obsidian/main/docs/screenshots/structured-meeting.png)

Each meeting note opens with when it happened, the series or project it belongs to, and who was there. Decisions and action items come first, then open questions and the summary. The action items note gathers every open item in one place: overdue first, then yours, then everyone else's.

### Series and projects

![A HeyPocket series note for Daily Standup listing each occurrence in date order with open follow-ups, beside a project note for Orion listing its meetings, open follow-ups, and recent decisions](https://raw.githubusercontent.com/CornerstoneCode/heypocket-to-obsidian/main/docs/screenshots/structured-series-project.png)

A meeting that repeats under the same title becomes a series, with every occurrence in order and the follow-ups still open. A name that keeps coming up in different meeting titles, such as a product or a customer, becomes a project with its meetings, open follow-ups, and recent decisions.

### People

![A HeyPocket people note for Alex Rivera listing the meetings Alex attended, newest first, beside the series note for a recurring one on one](https://raw.githubusercontent.com/CornerstoneCode/heypocket-to-obsidian/main/docs/screenshots/structured-person.png)

People you meet often get a note with every meeting you shared and the items they own.

### Switching an existing vault

![The Switch to structured notes preview in Obsidian, showing how many meeting notes move, how many older generated notes are archived, and example moves from the old file names to the new dated paths](https://raw.githubusercontent.com/CornerstoneCode/heypocket-to-obsidian/main/docs/screenshots/structured-switch.png)

Vaults that already use the classic layout keep it until you choose to switch. The preview shows what moves before anything changes.

## Features

### What gets synced

- **Summary.** The summary Pocket generated for the recording, as Markdown.
- **Action items.** A checklist with completed items checked, plus the assignee and due date when Pocket provides them. Due dates can use the Obsidian Tasks format.
- **Transcript.** Optional, with speaker names. Unnamed speakers appear as Speaker 1, Speaker 2, and so on. In the structured layout each transcript has its own note.
- **Properties.** Title, date, duration, tags, recording id, and last update time, written as frontmatter.
- **Filters and filing.** Include and exclude tags choose which recordings sync. A date range imports all time, the last 7, 30, or 90 days, or everything since a date you pick. A minimum duration leaves out accidental pocket recordings. A path template with year, month, day, date, title, and id files each note into the folders you want.
- **Custom note templates.** In the classic layout, lay out the note body your way with `{{title}}`, `{{date}}`, `{{duration}}`, `{{summary}}`, `{{action_items}}`, `{{people}}`, `{{threads}}`, `{{tags}}`, and `{{transcript}}`. Leave it empty to keep the built-in layout.

### Series, projects, and people

The structured layout is on for new installs. It reads only meeting titles and the speakers Pocket names, so the links it draws are ones you can check at a glance.

- **Meetings by date.** Each note is saved as `Meetings/YYYY/YYYY-MM/YYYY-MM-DD HHmm Title.md` in your local time zone. Titles become safe file names, so `1:1 Jordan / Alex` is saved as `1-1 Jordan and Alex`.
- **Series.** A meeting held under the same title on two or more days, such as Daily Standup or a weekly one on one, gets a series note listing every occurrence in order and the follow-ups still open.
- **Projects.** A name that recurs at the start of meeting titles, or an acronym or CamelCase name in them, on two or more days and across different meetings becomes a project note. Projects come from titles only, never from summary text. Nothing needs to be set up, and you can add aliases or names to ignore.
- **People.** A named speaker you meet in three or more meetings gets a people note with your shared meetings and the items they own. Generic labels such as Speaker 1 never do, you never get a note for yourself, and you can hide anyone.
- **Action items.** Owners come only from the assignee Pocket gives each item. Items assigned to you show as Me. Due dates use the Obsidian Tasks format.
- **One action items note.** Overdue, Mine, and Others, as plain checkboxes. Check an item there and the next sync checks it in its meeting note too.
- **Clean summaries.** Empty template sections, attendee lists, and None lines are left out, and recordings with no summary and no action items are skipped.
- **Transcripts on the side.** When transcripts are on, each one is saved under `Transcripts` and linked from its meeting note.

Generated content lives between HeyPocket markers, and anything you write around it stays yours. Every meeting note has a **My notes** heading for that.

The [classic layout](#classic-layout) is still available for vaults that use it.

### Obsidian Bases and Daily Notes integration

- **Bases.** `HeyPocket Meetings.base` gives you a sortable table of every meeting with its date, type, series, projects, and people, on by default. In the classic layout, `HeyPocket Recordings.base` does the same. With people and threads on, `HeyPocket People.base` and `HeyPocket Threads.base` sit next to it, so you can sort people by meetings or open action items and threads by their latest meeting.
- **Daily Notes.** Link each day's recordings under a heading you choose. The link is added once and the rest of the daily note stays as you wrote it.
- **Action items note.** One note gathers every open item: overdue, yours, and everyone else's, each with a link back to its meeting.
- **Canvas.** In the classic layout, the overview and each person focus map are native Obsidian canvas files.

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

Yes. New installs get `HeyPocket Meetings.base` for Bases and Graph View links between meetings, series, projects, and people, and Daily Notes links are one toggle away. In the classic layout, the plugin can write `HeyPocket Recordings.base`, `HeyPocket People.base`, and `HeyPocket Threads.base` tables for Bases, an overview canvas and person focus maps for Canvas, wikilinks that connect people, threads, and recordings in Graph View, and links to each day's recordings in your daily note. Opening the canvas requires the core Canvas plugin to be enabled.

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
4. In Obsidian, open Settings, HeyPocket Sync, and paste the key into **API key** under Quick setup.

There is one field and no secret ID to choose. On Obsidian 1.11.4 and later, a pasted key is saved in Obsidian secret storage as `heypocket-api-key` and is never written to `data.json`. On older versions, which have no secret storage, it is saved in this plugin's `data.json` in plaintext. The field shows whether a key is saved without showing the key, and leaving it blank never clears a saved key. A key saved in plaintext by an older version moves into secret storage on the next start.

If you already keep the key in an Obsidian secret, link it under **Advanced**, **API key secret**, **Use an existing secret**. A secret linked by 1.3.x keeps working with no change.

### Settings

Settings open with **Quick setup** (API key, your name, notes folder, Sync now and Resync all), then **Note layout**, **Features** and **Schedule and date range**. Options that depend on a toggle stay hidden until you turn it on, and only the date input your date range needs is shown. The custom note template, sync filters and tags, project and people rules, thread rules, an existing API key secret, speaker aliases, and file naming sit on a separate **Advanced** page. On Obsidian versions before 1.13, Advanced is a collapsible section that starts closed.

<details>
<summary>All settings and defaults</summary>

| Setting | Default | What it does |
| --- | --- | --- |
| API key | empty | Bearer token for the Pocket public API. Saved in Obsidian secret storage when available. |
| Your name | empty | Recommended, never required. Your name as Pocket shows it when you speak. You get no person note, your meetings link to the people you met, and items assigned to "me" are assigned to you. |
| Notes folder | `HeyPocket` | Folder for new notes. Renamed or moved notes stay where they are and are updated in place, including after you change this setting. The action items rollup and the mind map read only this folder, so keep recording notes inside it. |
| Note layout | Structured notes | New installs use structured notes. A vault that saved settings before 1.5.0 keeps the classic layout until you select **Preview switch**. |
| People and threads | off | Classic layout only. Person and thread notes, the Decisions note, Graph View links, and an optional overview canvas. An install that saved settings before 1.5.0 keeps its saved choice. |
| Add Graph View links to notes | on | Classic layout only. Adds a Connections section and writes person and thread notes. |
| Overview canvas | on | Classic layout only. Writes the overview canvas after each sync. The file is written again only when the overview changes. |
| Overview window in days | `90` | Classic layout only. The canvas shows threads from meetings in this many days before your newest recording. |
| Mind map folder | `HeyPocket/Mind Map` | Classic layout only. Folder for person, thread, and tag notes, the Decisions note, and the canvas files. |
| Generate Obsidian Bases views | on | Writes `HeyPocket Meetings.base` in the structured layout. In the classic layout, writes `HeyPocket Recordings.base` in the notes folder, plus `HeyPocket People.base` and `HeyPocket Threads.base` when people and threads are on. Turning it off leaves existing files alone. An install that saved settings before 1.3.0 keeps its saved choice. |
| Include action items | on | Adds checklist tasks. Run **Resync all** after changing this. |
| Include transcript | off | Adds the transcript: its own note under `Transcripts` in the structured layout, a Transcript section in the classic layout. Run **Resync all** after changing this. People notes do not need it. With people and threads on, the sync asks Pocket for the speaker list even when this is off. |
| Maintain action items rollup note | on for new installs | Structured layout: every open item as Overdue, Mine, and Others, and items checked there are checked in their meeting notes on the next sync. Classic layout: open tasks and open questions grouped by recording, newest first. Off for vaults that saved settings before 1.5.0 until they switch. |
| Action items rollup path | `HeyPocket/HeyPocket Action Items.md` | Replaced on each rebuild. |
| Link recordings in Daily Notes | off | Adds `- [[note\|title]]` under the heading in that day's daily note. Existing links stay put. |
| Daily Notes heading | `## Conversations` | Heading that receives those links. |
| Daily Notes folder | empty | Overrides the core Daily Notes folder. Blank uses that plugin's folder and format, or the vault root and `YYYY-MM-DD`. |
| Sync on startup | on | Sync once after the workspace is ready. |
| Auto-sync interval (minutes) | `30` | `0` turns the timer off. |
| Date range | Last 30 days | All time, Last 7 days, Last 30 days, Last 90 days, a custom number of days, or since a date. Passed as `start_date` on every sync. An upgrade keeps your saved window. |
| Custom days | `30` | Shown when the date range is a custom number of days. `0` fetches all history. |
| Since date | empty | `YYYY-MM-DD`. Shown when the date range is since a date. |
| Custom note template | empty | Classic layout only. Markdown layout for the note body. Empty keeps the built-in layout. See [Custom note templates](#custom-note-templates). |
| Minimum duration (seconds) | `0` | Recordings shorter than this are left out and counted in the sync summary. `0` syncs every recording. |
| Include tags | empty | Comma-separated. When set, only recordings with one of these tags sync. |
| Exclude tags | empty | Comma-separated. A matching tag skips the recording, even if it is also included. |
| Use Obsidian Tasks due-date format | off | Classic layout only. Due dates use `📅 YYYY-MM-DD`. Structured notes always do. |
| Meetings per thread | `3` | Classic layout only. A name becomes a thread when at least this many meetings mention it. |
| Maximum threads | `15` | Classic layout only. At most this many thread notes, ranked by how many meetings mention them. |
| Ignore terms | empty | Classic layout only. Names that never become threads, one per line or comma-separated, such as your company name. |
| Use an existing secret | empty | Links an Obsidian secret you already saved instead of pasting the key. Obsidian 1.11.4 and later. |
| Speaker aliases | empty | One `Pocket name = vault note` mapping per line. The transcript links to that note, and with people and threads on, that note becomes the person note. |
| Note path template | `{{date}} {{title}}` | Classic layout only. Tokens: `{{year}}`, `{{month}}`, `{{day}}`, `{{date}}`, `{{title}}`, `{{id}}`. Slashes add folders. A saved `YYYY-MM-DD Title` pattern is copied here on upgrade. |

| Meetings before a people note | `3` | Structured layout. A named speaker gets a people note after this many meetings with you. |
| No people note for | empty | Structured layout. Names that never get a people note, one per line. They still show in meeting notes. |
| Project names | empty | Structured layout. Optional `Title text = project name` lines, such as `Harbor = Blue Harbor rebuild`. |
| Never a project | empty | Structured layout. Words or names in meeting titles that never become a project, one per line. |
</details>

**Test connection** sits on the API key row. It calls the list endpoint with `limit=1` and reports the connection, `pagination.total`, and `x-ratelimit-remaining` / `x-ratelimit-limit` when Pocket sends them. It waits out a short rate limit or a temporary Pocket error, up to 30 seconds, before it reports.

When a manual sync, or a sync that changed something, finishes, a notice reports the result, for example `HeyPocket Sync: synced 12 recordings (12 new, 3 unchanged).` If the API key is missing, a manual sync tells you to add it instead. A missing name never stops a sync; the plugin only suggests adding it.

Commands: **Sync now**, **Resync all**, **Rebuild HeyPocket Bases view**, **Rebuild HeyPocket action items**, **Rebuild HeyPocket Mind Map**, and **Open HeyPocket focus map for this person**. A microphone ribbon icon runs Sync now. The status bar shows `HeyPocket: syncing...`, `HeyPocket: synced 8:30 AM`, or `HeyPocket: sync failed`. Click it to sync. Obsidian hides that item on mobile.

The Recordings base has three tables: All Recordings and Recordings with Tags, both sorted by date descending, and Longest First, sorted by the numeric duration. Columns are the file name, date, duration, tags, and the last update time, with display names Name, Date, Duration, Tags, and Updated, and All Recordings adds Meeting type. Duration reads as `46m` or `1h 12m`, and Updated reads as `2026-12-10 09:04` in your local time. The notes keep the raw `duration` seconds and `heypocket_updated` values in frontmatter. The Duration column shows text, so clicking its header sorts alphabetically. Use the Longest First table, or add the `duration` property as a column, for a numeric sort. The filter is `source == "heypocket"` plus a non-empty `heypocket_id`, so person and thread notes stay out of the table.

`HeyPocket People.base` matches `type == "heypocket-person"` or `heypocket_hub == "person"`, so generated person notes and your own alias notes each show up once. It has three tables: All People sorted by meeting count, People with Open Action Items, and Recently Active People. Columns are Person, Recordings, Top threads, Frequent collaborators, Open action items, and Last meeting. `HeyPocket Threads.base` matches thread notes and has All Threads and Recent Threads, with Thread, Meetings, Key people, and Latest meeting columns. Both read the properties the plugin writes on each note.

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
| `{{people}}` | Named speakers other than you. Aliased speakers, and people with a person note when graph links are on, become wikilinks. |
| `{{threads}}` | Threads in the recording, exactly as the Connections section lists them, linked to thread notes when graph links are on. |
| `{{topics}}` | Same as `{{threads}}`. Kept so templates written for 1.3 keep working. |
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

Keep an `## Action items` heading above `{{action_items}}` so the action items rollup and person notes find open tasks. Settings show a warning under the template when either one is missing. Unknown placeholders are left as typed, and settings list them. Run **Resync all** after you change the template so existing notes pick it up.

## Multi-device sync

HeyPocket Sync is safe to run on several devices that share one vault through Obsidian Sync, iCloud, or another file sync service.

- **No shared state file.** Each note carries its own `heypocket_id` and `heypocket_updated` properties. There is no sync database that two devices could overwrite.
- **Same path, same bytes.** A recording renders to the same path and the same content on every device, so two devices that sync the same recording write one identical file.
- **No-op syncs write nothing.** A note, daily note link, Bases file, or canvas whose content would not change is not written again, so sync services see no change and make no conflict copies.
- **Late arrivals are adopted.** Before it creates a note, the plugin checks the target path. A note another device already delivered there, even one Obsidian has not indexed yet, is updated in place instead of copied.
- **One sync at a time.** A sync that starts while another is running on the same device is skipped.

To keep traffic low, you can turn on **Sync on startup** and auto-sync on one main device and run **Sync now** by hand on the others.

## Structured layout

New installs use this layout. Everything lives in the notes folder:

```text
HeyPocket/
  HeyPocket Action Items.md
  HeyPocket Meetings.base
  Meetings/2026/2026-12/2026-12-08 1000 Orion go or no go.md
  Series/Daily Standup.md
  Projects/Orion.md
  People/Maya Lin.md
  Transcripts/2026/2026-12/2026-12-08 1000 Orion go or no go transcript.md
```

A meeting note keeps its frontmatter short: `title`, `date`, `duration_min`, `meeting_type`, `attendees`, `projects`, `series`, `tags`, `heypocket_id`, `heypocket_updated`, and `source`. The body reads:

```markdown
**Tue 2026-12-08, 10:00, 45 min.** Project: [[HeyPocket/Projects/Orion|Orion]].
With [[HeyPocket/People/Maya Lin|Maya Lin]], [[HeyPocket/People/Alex Rivera|Alex Rivera]].

## Decisions
- Orion beta is a go for February 2.

## Action items
- [ ] Plan the Orion beta webinar (Alex Rivera) 📅 2026-12-15

## Open questions
- Do we announce Orion pricing before or after the beta?

## Summary
...

## My notes
```

Links use the full note path, so they read the same on every sync and never churn. Notes are matched by recording id, so renaming or moving a note is safe. Your own text, extra properties, and checked items are kept.

Sync is incremental. After the first sync, each run asks Pocket for the last week of changes, fetches only new or changed recordings (at most 200 per run), and writes each note as soon as it arrives, so a large history fills in over a few runs without hitting rate limits.

### Switching from the classic layout

Vaults that saved settings before 1.5.0 keep the classic layout. To switch, open **Settings**, **HeyPocket Sync**, **Note layout**, and select **Preview switch**, or run **Switch to structured notes** from the command palette. The preview shows how many notes move and a few example moves. Nothing changes until you select **Switch now**.

- Meeting notes are matched by recording id and moved into `Meetings/YYYY/YYYY-MM`. Links to them from your own notes are updated.
- Your text outside the HeyPocket markers, extra properties, and checked items are kept.
- The mind map folder, the classic Bases files, and the old rollup move to `HeyPocket/Archive/Classic layout YYYY-MM-DD`. Nothing is deleted.
- A full sync then rewrites each note in the new format and creates the series, project, and people notes.

### Classic layout

The sections below describe the classic layout: notes named by a path template, with people and threads, a Decisions note, a canvas, and Connections sections. It stays exactly as it was for vaults that use it.

## Recording note format

```markdown
---
title: "Team Standup"
date: "2026-02-17"
duration: 1800
meeting_type: "Project team meeting"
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
- `meeting_type` is the Pocket summary template, such as Technical meeting or Sales discovery call. It is left out when Pocket picked the template automatically.
- These properties are rewritten: `title`, `date`, `duration`, `meeting_type`, `tags`, `heypocket_id`, `heypocket_updated`, and `source`. Other properties are left as they are.
- Transcript and action items are omitted when those settings are off.
- A completed action item is written as `- [x]` and an open one as `- [ ]`.
- An assignee or due date is appended when Pocket sends one, for example `(Dana, due 2026-03-01)`. An item Pocket assigns to "me" gets your name, a `SPEAKER_01` style label gets that speaker's name, and a placeholder such as `Other` is dropped. With **Use Obsidian Tasks due-date format** on, that due date is written as `📅 2026-03-01` instead.
- A transcript speaker name from Pocket is kept. A raw label such as `SPEAKER_00` or `SPEAKER_01` is written as `Speaker 1` or `Speaker 2`.
- A speaker alias such as `Jordan L = People/Jordan Lee` or `Speaker 1 = People/Maya Lin` links that speaker to the note you already have. The transcript uses a wikilink. Without an alias, the name stays plain text. In the mind map, that note becomes the person hub. See [Speaker aliases and your own people notes](#speaker-aliases-and-your-own-people-notes).

File names drop characters that are illegal on Windows. New notes use the note path template inside the folder you chose. If the target name is already used by a different note, the recording id is appended. An existing note is not renamed.

## HeyPocket Mind Map

People and threads are on for new installs. An install that saved settings before 1.3.0 keeps its saved choice, so an upgrade never turns them on by itself. They use only Obsidian's graph and canvas. Writing a canvas file does not require the core Canvas plugin to be enabled, and sync still finishes if that plugin is off. You need the core Canvas plugin enabled to open a canvas.

Three kinds of links are taken from each recording:

- **People.** Named speakers from the transcript and the recording's speaker list, except you. Generic labels such as `SPEAKER_00`, `Speaker 1`, and `Other` are skipped unless a speaker alias names them. The same name with different capitalization is one person. A first name joins a full name when only one person in your vault has that first name, so `Maya` and `Maya Lin` are one person. A speaker alias maps the speaker to one canonical person, so `Speaker 1 = People/Maya Lin` and `Maya = People/Maya Lin` both land on your `People/Maya Lin` note.
- **Tags.** The recording's Pocket tags.
- **Threads.** Names that recur across meetings. Pocket summary headings come from its meeting templates and repeat in every meeting, so they are not used. Threads come from the summary text instead: capitalized names in the middle of a sentence, CamelCase names, and acronyms, such as a product, a system, a customer, or a project. Common words and a built-in list of everyday terms are skipped, and so are people's names. A name becomes a thread when at least **Meetings per thread** meetings mention it (three by default). Once you have ten or more meetings, a name in more than 60 percent of them is background rather than a thread, unless two or more meeting titles name it. A name that opens a sentence, as in "Orion is on schedule.", links the meeting to an existing thread but never starts one. At most **Maximum threads** names (15 by default) become threads, ranked by how many meetings mention them. Add your company name, or any other word that is everywhere, to **Ignore terms**.

### Graph links

With **Add Graph View links to notes** on, the managed block includes a Connections section:

```markdown
## Connections

People: [[HeyPocket/Mind Map/People/Maya Lin|Maya Lin]], Ravi Shah
Threads: [[HeyPocket/Mind Map/Threads/Orion Launch|Orion Launch]], [[HeyPocket/Mind Map/Threads/Kestrel API|Kestrel API]]
Tags: [[HeyPocket/Mind Map/Tags/meeting|meeting]]
```

A person gets a note under `HeyPocket/Mind Map/People` once you have met them in two or more meetings, once they own an open action item, or when a speaker alias names them. Everyone else stays plain text on the People line, like Ravi Shah above, so a one-time guest does not add a note. Threads get notes under `Threads`, and tags under `Tags`. The notes have a type of `heypocket-person`, `heypocket-thread`, or `heypocket-tag`, and person and thread notes also carry `heypocket_hub`.

A person note has these sections:

- **Threads.** Threads from the meetings this person was in, with meeting counts.
- **Frequent collaborators.** Other people from the same meetings, with a meeting count, most frequent first.
- **Open action items.** Unchecked items, only from meetings this person was in. **Assigned or mentioned** lists items whose Pocket assignee is this person, or that name them in full (or by a multi-word speaker alias). A first name on its own never assigns an item, so "Mark the milestone complete" or "Will review the budget" never lands on Mark or Will. **Unassigned, from shared recordings** lists items with no owner from the same meetings, labeled as such. The `open_action_items` property counts only the assigned list. Each item links to its source recording and date. Check an item off in the recording note and it leaves the person note on the next sync or rebuild.

A thread note has a **People** section, a **Timeline of recent meetings** with the date, a link to the recording, the people in it, and the first sentence about that thread, and the **Decisions** made in those meetings.

Generated sections sit between `<!-- heypocket:person-hub:start -->` and `<!-- heypocket:person-hub:end -->` (or the `topic-hub` markers on thread notes). Write anything you like above or below them. Every sync and **Rebuild HeyPocket Mind Map** refreshes the content inside the markers and the Bases properties, `recording_count`, `last_meeting`, `top_threads`, `collaborators`, `open_action_items`, and `key_people`, and leaves the rest of the note, including your own properties, as you wrote it. A person or thread note that no longer qualifies, and that holds only generated content, moves to the trash. One you edited is kept.

`HeyPocket Decisions.md` in the mind map folder lists the decisions from each meeting, newest first, with a link to the meeting and its threads. A file of that name that you wrote yourself is never replaced.

### Speaker aliases and your own people notes

A speaker alias that points at a note path, such as `Speaker 1 = People/Maya Lin`, makes `People/Maya Lin.md` the person note. The plugin writes its managed block and its `heypocket_hub`, `recording_count`, `last_meeting`, `top_threads`, `collaborators`, and `open_action_items` properties into that note, and creates the note if it does not exist yet. Everything else in the note stays yours, including properties such as `type` or `aliases`. No second `Maya Lin` note is created under the mind map folder. If an older generated note for that person still holds only generated content, it moves to the trash. A bare alias such as `Speaker 1 = Maya Lin` only names the speaker.

### Overview canvas

With **Overview canvas** on, sync writes `HeyPocket/Mind Map/HeyPocket Mind Map.canvas`. It shows up to eight threads from the last **Overview window in days** (90 by default, counted back from your newest recording), as columns of four per row. Each column lists the thread's five latest meetings, newest first, with the date, the meeting type, the people, and the key decision or open question, and a final card counts older meetings. The layout is the same on every device and every run, and the cards are wide enough to read on a phone. With no threads yet, it shows your latest meetings instead.

The canvas file is generated. The next sync, or **Rebuild HeyPocket Mind Map**, writes it again only when the overview changes. Copy the file first if you want to keep a layout you arranged by hand.

### Person focus map

Open a person note, or your own note that a speaker alias points at, and run **Open HeyPocket focus map for this person**. The plugin writes `HeyPocket/Mind Map/Focus/<name>.canvas` and opens it: the person in the middle with their meeting count and the people they work with most, the threads they come up in on the left, and their open items, recent decisions, and latest meetings on the right. Run it again to refresh it.

**Rebuild HeyPocket Mind Map** refreshes person and thread notes, alias notes, the Decisions note, the Connections sections, and the overview canvas from the notes already in the vault. It does not call Pocket.

### Upgrading from 1.3

The first sync or rebuild after the upgrade moves your vault from topics to threads, once:

- Topic notes under `HeyPocket/Mind Map/Topics` that hold only generated content move to the trash. A topic note you edited is kept as it is.
- Each recording note's Connections section is rewritten with People and Threads. Nothing outside the managed block changes.
- The canvas is replaced with the overview canvas, and `HeyPocket Topics.base` moves to the trash unless you edited it. `HeyPocket Threads.base` takes its place.
- A person note for yourself, a note for a first name that belongs to a full name, and notes for people you met only once move to the trash when they hold only generated content.

Updating keeps your saved API key and keeps syncing with no action needed. Optionally set **Your name** after upgrading, then run **Resync all** once so existing notes get `meeting_type` and action items assigned to your name instead of "me" or a speaker label. Checked items stay checked. Later syncs change nothing when nothing in Pocket changed.

## Privacy and network

**Network use.** The plugin makes network requests only to the Pocket API at `https://public.heypocketai.com`, using your own Pocket API key, to list and read your recordings. It needs a Pocket account and an API key you create in the Pocket app. It sends nothing to the maintainers or to any other service.

The plugin runs entirely inside Obsidian. It has no servers and no backend, and it collects no telemetry or analytics. The maintainers never see or store your recordings, notes, or key. Details, with the code that implements each claim, are in [PRIVACY.md](PRIVACY.md).

Requests go only to `https://public.heypocketai.com`:

- `GET /api/v1/public/recordings`
- `GET /api/v1/public/recordings/{id}`

The header is `Authorization: Bearer` and your key. No other host. No telemetry.

Requests run one at a time. A 429 waits for the time Pocket names, from `Retry-After` (seconds or an HTTP date) or `x-ratelimit-reset`, then repeats the same request. Without either, the wait doubles from one second up to 60 seconds, with a little randomness. A 502, 503, or 504 is retried the same way, honoring `Retry-After`. A sync you start waits up to 10 minutes in total, and a startup or scheduled sync up to 30 minutes. If the limit lasts longer, the sync keeps every note it already fetched, and the next sync continues with the recordings that are left, because notes are matched by recording id. Waits of five seconds or more show a short notice, and turning the plugin off ends a wait at once. A 401 or 403 stops the sync with a clear message. When `x-ratelimit-remaining` drops to 2 or less, the plugin also waits for the reset, at most 60 seconds, before the next request.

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
