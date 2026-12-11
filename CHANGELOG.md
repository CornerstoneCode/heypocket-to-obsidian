# Changelog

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
