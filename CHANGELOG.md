# Changelog

## 1.6.0 - 2026-12-22

### Added
- Native Obsidian JSON Canvas visual maps built automatically on sync (and on demand via the "Rebuild HeyPocket visual maps" command), with zero third-party plugins required:
  - `HeyPocket Relationship Map.canvas`: colored group containers for Projects and Customers (green), Key People (purple), and Recurring Series (yellow), with clickable note links, horizontal shared-people bridge labels, and directional meeting count arrows.
  - `HeyPocket Overview Tree.canvas`: a top-down curved-edge tree branching from the workspace into Projects and Customers, Key People, and Recurring Series with transcript counts, open action items, and latest meeting links.
- Top-level `HeyPocket Threads.base` combining **All Threads**, **Recent Threads**, and **Key People** views with `Transcripts` counts, latest meeting dates, key people, and open action items.
- Opt-in **Apply HeyPocket graph colors** setting and command that merges Projects, Series, People, Meetings, and Action Items color groups into Obsidian Graph View without overwriting existing user color groups.

### Changed
- Separated high-signal views from raw synced data: `HeyPocket Threads.base`, `HeyPocket Action Items.md`, `HeyPocket Relationship Map.canvas`, and `HeyPocket Overview Tree.canvas` sit at the top of the sync folder while meeting notes, transcripts, hubs, and raw Recordings and People tables live inside `All data/`.
- Existing classic vaults (1.2.2 through 1.5.0) and 1.5.0 structured vaults automatically restructure once on upgrade into the `All data/` visual workspace layout, keeping saved API keys, user edits, checked action items, and wikilinks intact while archiving previous hub files under `All data/Archive/`.

### Fixed
- Links in your own notes are rewritten after the upgrade even when Obsidian has not finished building its link index at startup, which could leave a link in a note inside the sync folder pointing at the old place. Links inside archived canvases are updated too.
- Relationship Map arrows from Key People down to Recurring Series no longer cross, and their labels no longer overlap each other or the group titles.
- When the notes folder is not HeyPocket, the default action items note now lives inside that folder instead of a separate HeyPocket folder.

## 1.5.0 - 2026-12-16

### Structured notes

- New installs get a structured layout built for busy calendars. Each meeting is saved as `Meetings/YYYY/YYYY-MM/YYYY-MM-DD HHmm Title.md`, named by the local date and time it happened.
- Meeting notes open with when it happened, the series or project, and who was there, then decisions, action items, open questions, and the summary. A **My notes** heading below the managed block is yours.
- A meeting held under the same title on two or more days gets a series note with every occurrence in order and the follow-ups still open.
- Projects are found in meeting titles only, never in summary text. A name needs to recur on two or more days across different meetings. Optional project names and a never-a-project list are in Advanced settings, and nothing needs to be set up.
- People you meet in three or more meetings get a people note with your shared meetings and the items they own. Generic labels such as Speaker 1 never do, and a hide list is in Advanced settings.
- One action items note lists Overdue, Mine, and Others as plain checkboxes with Obsidian Tasks dates. Check an item there and the next sync checks it in its meeting note. Owners come only from the assignee Pocket gives each item.
- Transcripts, when turned on, get their own note under `Transcripts`, linked from the meeting note.
- `HeyPocket Meetings.base` lists every meeting with its type, series, projects, and people.
- Empty template sections, attendee lists, and None lines are left out of summaries. Recordings with no summary and no action items are skipped.
- Titles become safe file names, so `1:1 Jordan / Alex` is saved as `1-1 Jordan and Alex`.

### Sync at scale

- After the first sync, each run asks Pocket only for the last week of changes and fetches only new or changed recordings, at most 200 per run.
- Each note is written as soon as it is fetched, so a long history fills in over a few runs and an interrupted sync keeps what it wrote.
- Links use full note paths, so a sync with nothing new in Pocket changes nothing in the vault.

### Fixes

- Note dates and file names now use your local time zone. A meeting late in the evening was filed under the next day, the UTC date. This applies to both layouts.

### Switching from the classic layout

- Vaults that saved settings before 1.5.0 keep the classic layout. Nothing changes until you choose to switch.
- **Preview switch** under **Note layout**, or the **Switch to structured notes** command, shows how many notes move and example moves before anything changes.
- Notes are matched by recording id and moved, and links to them from your own notes are updated. Your text, extra properties, and checked items are kept.
- The mind map folder, the classic Bases files, and the old rollup move to `HeyPocket/Archive/Classic layout YYYY-MM-DD`. Nothing is deleted.
- Saved connections and keys are untouched. Updating from 1.4.3, 1.4.2, 1.4.1, 1.3.x, or 1.2.x needs no action.

## 1.4.3 - 2026-12-14

### Rate limits and outages

- When HeyPocket answers 429 (too many requests), the sync now waits the time HeyPocket names, from `Retry-After` (seconds or a date) or `x-ratelimit-reset`, and then carries on with the same recording. Before, a 429 was retried only a few times, never waited longer than 60 seconds, and then the recording was skipped.
- Without a named time, the wait doubles from one second up to 60 seconds, with a little randomness so devices do not retry in step.
- A 502, 503, or 504 is handled the same way, honoring `Retry-After` when HeyPocket sends it.
- A sync you start waits up to 10 minutes in total. Startup and scheduled syncs wait up to 30 minutes. If the limit lasts longer, the sync keeps every note it already fetched, says how many recordings are waiting, and the next sync continues from there. Notes are matched by recording id, so nothing is duplicated.
- Waits of five seconds or more show a short notice, for example "HeyPocket asked us to slow down, resuming in 45s." Scheduled syncs show it once.
- Turning the plugin off, or closing Obsidian, ends a wait immediately.
- A 401 or 403 stops the sync at once with a clear message. Before, a rejected key was tried again for every recording.
- Test connection also waits out a short 429 (up to 30 seconds) before reporting.
- A `x-ratelimit-reset` that is a small number is read as seconds from now. Before, it was read as a Unix time long past, which meant no wait at all.
- Saved connections and keys are untouched. Updating from 1.4.2, 1.4.1, 1.3.x, or 1.2.x needs no action.

## 1.4.2 - 2026-12-14

### Upgrade fix

- Updating from 1.3.x or 1.2.x to 1.4.0 or 1.4.1 stopped syncing. Your API key was kept, but those versions would not sync until **Your name** was filled in, so startup and scheduled syncs stopped without a message and **Sync now** asked for a name. 1.4.2 removes that requirement. Sync runs again on the next start with the key you already saved, with nothing to change in settings.
- **Your name** is now optional. Without it, notes sync as they did in 1.3.x, and the plugin shows one short tip at startup suggesting you add it.
- The API key is looked up in every place an earlier version could have saved it: the linked secret, the key in plugin data, and the `heypocket-api-key` secret. A key linked on another device, or a link cleared with **None** in 1.4.1, no longer leaves the plugin without a key when `heypocket-api-key` still holds one.
- Moving an old plaintext key into secret storage never overwrites a different key already saved there, and the plaintext copy is removed only after the secret reads back with the same key.

### Testing

- New upgrade tests load the plugin data and secret storage that 1.2.2 and 1.3.2 leave behind, and the state a vault stuck on 1.4.1 is in, and check that the startup sync runs with the same key and no user action.

## 1.4.1 - 2026-12-14

### Directory review fixes

- **Use an existing secret** under Advanced is now a dropdown of the secrets saved in Obsidian, instead of the secret picker component. It lists the same secrets, and a secret linked by an earlier version stays selected. This keeps the plugin installable on Obsidian 1.5.0 and later while meeting the community directory check for newer APIs.
- Generated notes that the mind map retires now always go to the trash through Obsidian's file manager, which respects your "Deleted files" preference.

## 1.4.0 - 2026-12-13

### Threads replace topics

- Topics came from summary headings, and Pocket's meeting templates put the same headings, such as Project Updates or Agenda Overview, in every meeting. Threads come from the summary text instead: the products, systems, customers, and projects that recur across meetings. A name becomes a thread when at least three meetings mention it, at most 15 threads are kept, and once you have ten or more meetings a name in more than 60 percent of them is treated as background, unless two or more meeting titles name it. A built-in list of everyday terms and people's names never become threads, and **Ignore terms** under Advanced takes your own, such as your company name.
- Thread notes live under `HeyPocket/Mind Map/Threads` with a People section, a timeline of recent meetings, and the decisions made in them. `HeyPocket Threads.base` replaces `HeyPocket Topics.base`, and the `{{threads}}` template placeholder joins `{{topics}}`, which keeps working.

### People

- **Your name** is a required field in Quick setup. You no longer get a person note for yourself, items Pocket assigns to "me" carry your name, and a `SPEAKER_01` style assignee becomes that speaker's name. Sync shows a clear prompt when the name is missing. The plugin never guesses it.
- A person gets a note after two or more meetings, when they own an open action item, or when a speaker alias names them. Everyone else stays plain text on the People line.
- A first name joins the full name when only one person in the vault has it, so `Maya` and `Maya Lin` are one person.

### Overview canvas, focus maps, and decisions

- The canvas is now a small overview: up to eight threads from the last 90 days, each a column with its five latest meetings and the key decision or open question from each one. It is the same on every run and readable on a phone.
- **Open HeyPocket focus map for this person** builds a canvas for the person note you have open with their threads, open items, recent decisions, and latest meetings.
- `HeyPocket Decisions.md` collects the decisions from every meeting, newest first. A note of that name that you wrote is never replaced.
- Open questions appear in the action items rollup, and the Pocket summary template is saved as `meeting_type`, also shown in the Recordings base.

### Reliability

- A 502, 503, or 504 from Pocket is retried with growing waits, honoring `Retry-After`. If Pocket is still unavailable, the sync stops with "HeyPocket is temporarily unavailable. Try again in a few minutes." Test connection retries the same way.
- When `x-ratelimit-remaining` drops to 2 or less, the next request waits for the reset, at most 60 seconds. Requests still run one at a time.

### API key

- One API key field. A pasted key is saved in Obsidian secret storage as `heypocket-api-key`, with no secret ID to choose, and never in `data.json`. Linking an existing secret moved to Advanced, and a secret linked by 1.3.x keeps working. Plaintext in `data.json` is only used on Obsidian versions without secret storage.

### Upgrade notes

- Enter **Your name** in Quick setup first. Sync waits for it.
- The first sync or **Rebuild HeyPocket Mind Map** after the upgrade runs a one time migration. Topic notes that hold only generated content, an unedited `HeyPocket Topics.base`, your own person note, first name duplicates, and notes for people you met once move to the trash. Topic notes and bases you edited are kept. Each recording note's Connections section is rewritten once with People and Threads, the canvas is replaced with the overview, and nothing outside the managed blocks changes. Later syncs change nothing unless Pocket changed.
- Run **Resync all** once after the upgrade so existing notes get `meeting_type` and action items assigned to your name instead of "me" or a speaker label. Checked items stay checked.
- **Canvas max recordings** is replaced by **Overview window in days**.

## 1.3.2 - 2026-12-13

### Releases

- A release is now built as a draft. The workflow attests main.js, manifest.json, and styles.css, uploads all three to the draft, checks that every asset is attached with the digest it built and that every attestation verifies, and only then publishes. A release is never public with assets missing, so the Obsidian directory cannot scan a half finished release.

### Vault access

- Sync no longer lists every Markdown file in the vault. A note that you move out of the notes folder is found through a saved list of recording ids and note paths. The plugin keeps the list current when you rename, move, or delete a note, and checks each entry against the note's own heypocket_id before using it. A missing or mismatched entry is dropped and the note is created again in the notes folder. Notes that you moved out of the notes folder before this version are not in the list yet, so move such a note once more, or sync it before moving it, to have it tracked.

## 1.3.1 - 2026-12-12

### Fixes

- People hubs now work out of the box. With Include transcript off, which is the default, the sync skipped the transcript request, and Pocket sends the speaker list only with the transcript, so every recording came back without speakers and no person hubs or People rows appeared. Whenever the mind map, graph links, or a custom template that uses `{{people}}` is on, the sync now asks Pocket for the speaker list. The note still has no Transcript section unless Include transcript is on, and the note keeps its People links, so Rebuild HeyPocket Mind Map keeps the same people. Notes you synced with 1.3.0 do not have these links yet. Run **Resync all** once to add them.
- The Mind Map canvas no longer points at hub files by a different letter case. When two recordings spelled the same topic, tag, or person with different capitalization, the canvas could name a file that differs from the real hub by one letter, which shows a missing file on case-sensitive systems. The hub planner and the canvas now share one spelling for each hub, the same one whatever order recordings arrive in, and a hub that already exists keeps its existing file name.

## 1.3.0 - 2026-12-12

### New installs work out of the box

- The people and topics mind map, Graph View links, and the Bases views are on for new installs, so the first sync produces person hubs, topic hubs, and the Recordings, People, and Topics tables. The transcript stays off and the canvas stays on. An install that saved settings before 1.3.0 keeps every saved choice.
- When a sync finishes, a notice reports the result, for example `HeyPocket Sync: synced 12 recordings (12 new, 3 unchanged).` Recordings left out by the minimum duration or the date range are counted in the same notice.

### Settings

- Settings open with a Quick setup group: API key with Test connection, notes folder, and Sync now with Resync all. Features and Schedule and date range follow.
- Options that depend on a toggle stay hidden until you turn it on, such as the canvas options under the mind map and the heading and folder under Daily Notes.
- One date range control. The custom number of days or the since date appears only when that range is selected.
- The custom note template, sync filters and tags, speaker aliases, and file naming move to an Advanced page. On Obsidian versions before 1.13, Advanced is a collapsible section that starts closed, styled for desktop and mobile.

### People and topics

- Person hubs list frequent collaborators with meeting counts, and topic hubs show a timeline of recent meetings, newest first, with the date, the people, and a one-line takeaway taken from what the summary says about that topic.
- Person hubs list only action items that belong to that person: the Pocket assignee, or the full name, or a multi-word speaker alias. A first name on its own never assigns an item, so an item that starts with "Mark" or "Will" no longer lands on Mark or Will, and two people who share a first name are not mixed up. Only recordings the person was in are considered. Items with no owner from those recordings appear under a clearly labeled Unassigned heading and are not counted in `open_action_items`. A task you check off in the recording note leaves the person hub on the next sync, even while Pocket still lists it as open.
- Hub notes carry `recording_count`, `last_meeting`, `top_topics`, `collaborators`, `open_action_items`, and `key_people` properties, and `HeyPocket People.base` and `HeyPocket Topics.base` are written next to `HeyPocket Recordings.base`.
- Person and topic hubs keep their generated content between `heypocket:person-hub` or `heypocket:topic-hub` markers. Text you add around the markers, and properties you add, are kept on every refresh. Unedited 1.2.x hubs are upgraded in place. Edited 1.2.x hubs are left alone.

### Speaker aliases

- A speaker alias that points at a note, such as `Speaker 1 = People/Maya Lin`, makes that note the person hub. The plugin writes its managed block and its properties into `People/Maya Lin.md`, creates the note when it is missing, and leaves everything else in the note as you wrote it. No second Maya Lin note is created in the mind map folder, and a generated hub left over from 1.2.x that holds only generated content moves to the trash.
- The People base matches `type == "heypocket-person"` or `heypocket_hub == "person"`, so your alias notes show up next to generated hubs, once each. The Topics base uses the same rule for topics.
- An alias added after a note was written is picked up by **Rebuild HeyPocket Mind Map** without a resync.

### Custom note templates

- An optional Markdown template lays out the note body with `{{title}}`, `{{date}}`, `{{duration}}`, `{{summary}}`, `{{action_items}}`, `{{people}}`, `{{topics}}`, `{{tags}}`, and `{{transcript}}`. Frontmatter is still written by the plugin. An empty template keeps the built-in layout, so existing notes do not change.
- The starter template has no transcript, so choosing it never turns transcripts on.
- Settings warn as you type when `## Action items` or `{{action_items}}` is missing, since the rollup and person hubs read open tasks from that section, and list any unknown placeholders.
- `{{topics}}` lists the same topics, in the same order, as the Connections section.
- Tasks you check off in Obsidian stay checked when the note syncs again, with the built-in layout or a template.

### Filters and multi-device sync

- Date range setting: all time, the last 7, 30, or 90 days, a custom number of days, or since a date. An upgrade keeps the saved lookback window.
- Minimum duration setting leaves out short accidental recordings before any detail request.
- Multi-device safety for Obsidian Sync and iCloud. A note whose content would not change is not written again, a daily note that already has the link is not touched, and a note another device delivered to the target path is updated in place instead of copied, even before Obsidian indexes it.
- Notes are looked up in the notes folder first. The rest of the vault is read only when a recording is missing there, so a moved note is still found without scanning a large vault on every sync.
- Settings with a text area wrap under their label on narrow screens, with larger touch targets and a 16px font on mobile so iOS does not zoom.

### Maintenance

- Development dependencies are updated to clear moderate security advisories in Vitest and minimatch. These packages are used only to build and test the plugin and are not part of the installed plugin.

## 1.2.2

- HeyPocket Recordings.base sets column names with `note.date`, `note.duration`, `note.tags`, and `note.heypocket_updated`, so Obsidian Bases shows Date, Duration, Tags, and Updated.
- Topic names keep acronyms, including API, Q1 through Q4, B2B, CI/CD, UI/UX, and plurals such as APIs, KPIs, OKRs, PRs, and SDKs.
- Fallback topics skip generic single words such as First, Rate, Launch, and Update, and skip a word that is already part of a multi-word topic. A recording that already has two multi-word topics is not padded with weak single words.
- The mind map canvas places People, Recordings, and Topics in separate columns, with Tags in a lane under the recordings. People and topics sit near the recordings they share. Each column has a group frame, and cards keep 60px of vertical space so file titles do not collide.
- Person hub notes list related topics, and topic hub notes list related people, with wikilinks and recording counts. A generated hub note is refreshed when those links change. A hub note you have edited is left alone. Hub notes still stay out of the recordings base.

## 1.2.1

- Mind map hub notes no longer set `source` to heypocket. HeyPocket Recordings.base also requires a non-empty `heypocket_id`, so hub notes stay out of the recordings table.
- Rebuilding the mind map, or syncing again when nothing changed, keeps a speaker alias on the real note. A vault scan does not create a second people hub for that alias.
- The mind map canvas is the same after a sync and after a rebuild. An unchanged canvas file is left as it is.
- Each recording contributes at most five topics. People, topic, and tag hubs sit in a compact grid, with hubs that appear in more recordings placed first.
- Topic names use one Title Case form, so `Open questions` and `Open Questions` share a hub file and the same wikilink.

## 1.2.0

- Test connection checks the saved API key against Pocket and reports the recording count and the remaining rate limit.
- The status bar shows syncing, synced with the local time, or sync failed. Click it to sync.
- Daily notes can list that day's recordings under a heading you choose. A link is added once, and the rest of the note stays as you wrote it.
- An optional Bases file, HeyPocket Recordings.base, lists notes whose source is heypocket.
- An optional rollup note gathers open action items, grouped by recording, newest first, with a link back to each note.
- Due dates can use the Obsidian Tasks calendar format.
- Speaker aliases point a Pocket name at a note you already have. The transcript and the HeyPocket Mind Map use that note instead of a new people hub.
- New notes can use a path template with year, month, day, date, title, and id, including folders.
- Include tags and exclude tags decide which recordings sync.
- A published release copies its notes from this file.

## 1.1.0

- HeyPocket Mind Map is off until you turn it on.
- When it is on, each recording can link people, tags, and topics, and the plugin can write a canvas of the most recent recordings.
- Hub notes are created only when they are missing. Rebuild HeyPocket Mind Map refreshes the canvas and any missing hubs without calling Pocket.

## 1.0.0

- First release of HeyPocket Sync.
- Each Pocket recording becomes a Markdown note with a summary, action items, and an optional transcript.
- Notes are matched by heypocket_id anywhere in the vault, so a renamed note still updates.
- Text outside the managed block is left alone.
- Sync now, Resync all, a ribbon icon, and a lookback window. Use 0 days to fetch the full history.
