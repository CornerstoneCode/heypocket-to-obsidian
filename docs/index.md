# HeyPocket to Obsidian, synced automatically.

HeyPocket Sync is a free, local-first Obsidian plugin. It turns every HeyPocket (Pocket AI) voice recording into a Markdown note with the summary, action items, and optional transcript, filed by local date, with decisions and action items first. Recurring meetings, projects found in your meeting titles, and the people you meet often each get their own note.

It is free and open source under the MIT license. It is not affiliated with or endorsed by HeyPocket or Obsidian.

Install it from the community directory: https://community.obsidian.md/plugins/heypocket-sync

## Quick start

1. Install the plugin. In Obsidian, open Settings, Community plugins, Browse, and search for HeyPocket Sync.
2. Add your key and name. Create an API key in the Pocket app under Settings, Developer, API keys, paste it into the plugin settings, and enter your name. The key stays on your device.
3. Run Sync now. Each recording becomes one note, filed by local date and time, and the next sync updates that same note. Completed action items stay checked, and unnamed speakers are labeled Speaker 1, Speaker 2, and so on.

Series, projects, and people notes are ready from the first sync. A meeting held under the same title on two or more days gets a series note with every occurrence and its open follow-ups. Projects are found in meeting titles, and people you meet often get notes with the meetings you shared and the items they own. One action items note lists what is overdue, what is yours, and what is with others, and HeyPocket Meetings.base gives you a table of every meeting. Vaults that already use HeyPocket Sync keep their current layout until they preview and choose to switch.

## Privacy

Your notes never touch our servers. We don't have any. The plugin runs inside Obsidian. The only connection is from your device to Pocket, with your own key.

## Frequently asked questions

### How do I sync HeyPocket recordings to Obsidian?

Install HeyPocket Sync from Settings, Community plugins, then create an API key in the Pocket app under Settings, Developer, API keys and paste it into the plugin settings. Run Sync now and each recording in your date range becomes one Markdown note in the folder you chose. After that, sync runs on startup and every 30 minutes by default.

### Is HeyPocket Sync free?

Yes. The plugin is free, open source, and released under the MIT license, with no paid tier. You still need a Pocket account and an API key, and Pocket sets the price of its own recorder and plans.

### Does HeyPocket Sync require a third-party server or a paid automation tool like Zapier?

No. The plugin runs inside Obsidian, and your device talks directly to Pocket's public API with your own key. There is no relay server, no Zapier or other automation account, and no telemetry.

### What data is imported from HeyPocket into Obsidian?

Each recording's title, date, duration, tags, summary, and action items are imported, along with the assignee and due date when Pocket provides them. The transcript, with speaker names, is included when you turn it on. Audio files are not downloaded.

### Does it work with Obsidian Bases, Graph View, and Daily Notes?

Yes. New installs get HeyPocket Meetings.base, a sortable table of every meeting with its date, type, series, projects, and people, and Graph View shows the links between meetings, series, projects, and people. Daily Notes links are one toggle away and add each day's meetings under a heading in that day's note.

### Will syncing again overwrite my edits or create duplicate notes?

No duplicates: notes are matched by recording id, and the plugin remembers where each note lives, so renaming or moving a note, or changing the notes folder, does not break the match. It never scans your whole vault. A sync rewrites only the managed block between the plugin's markers, plus a few properties it owns. Text you write outside that block, and your other properties, are left alone.

### Does HeyPocket Sync work on Obsidian Mobile?

Yes. The plugin is not desktop-only and works in Obsidian 1.5.0 or later on iOS and Android, with the same notes and settings as desktop. The status bar item is hidden on mobile because Obsidian hides it there.

### Does it work on the free Pocket plan?

The plugin saves whatever summaries, transcripts, and action items the Pocket API returns for your key. Pocket's free plan keeps summaries for a limited time, and the plugin cannot recreate a summary that Pocket no longer returns. Your account must be able to create an API key for sync to sign in.

Source and documentation: https://github.com/CornerstoneCode/heypocket-to-obsidian#readme
