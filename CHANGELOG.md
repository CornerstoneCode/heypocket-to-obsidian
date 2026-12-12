# Changelog

## Unreleased (planned 1.4.0)

- Custom note templates. An optional Markdown template lays out the note body with `{{title}}`, `{{date}}`, `{{duration}}`, `{{summary}}`, `{{action_items}}`, `{{people}}`, `{{topics}}`, `{{tags}}`, and `{{transcript}}`. Frontmatter is still written by the plugin. An empty template keeps the built-in layout, so existing notes do not change.
- Tasks you check off in Obsidian stay checked when the note syncs again, with the built-in layout or a template.
- Date range setting: all time, the last 7, 30, or 90 days, a custom number of days, or since a date. An upgrade keeps the saved lookback window.
- Minimum duration setting leaves out short accidental recordings before any detail request. The sync summary reports how many were left out, and how many fell outside the date range.
- Multi-device safety for Obsidian Sync and iCloud. A note whose content would not change is not written again, a daily note that already has the link is not touched, and a note another device delivered to the target path is updated in place instead of copied, even before Obsidian indexes it.
- Settings with a text area wrap under their label on narrow screens, with larger touch targets and a 16px font on mobile so iOS does not zoom.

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
