# HeyPocket to Obsidian, synced automatically.

HeyPocket Sync is a free, local-first Obsidian plugin. It turns every HeyPocket (Pocket AI) voice recording into a Markdown note with the summary, action items, and optional transcript, then links the people you meet and the threads that run through your meetings.

It is free and open source under the MIT license. It is not affiliated with or endorsed by HeyPocket or Obsidian.

Install it from the community directory: https://community.obsidian.md/plugins/heypocket-sync

## Quick start

1. Install the plugin. In Obsidian, open Settings, Community plugins, Browse, and search for HeyPocket Sync.
2. Add your key and name. Create an API key in the Pocket app under Settings, Developer, API keys, paste it into the plugin settings, and enter your name. The key stays on your device.
3. Run Sync now. Each recording becomes one note, and the next sync updates that same note. Completed action items stay checked, and unnamed speakers are labeled Speaker 1, Speaker 2, and so on.

People and threads are ready from the first sync. The products, customers, and projects that recur across your meetings become thread notes with timelines and decisions, people you meet often get notes with the action items they own, and an overview canvas shows your top threads at a glance, with Bases tables of recordings, people, and threads. You can also link the day in your daily note or gather open tasks on one page.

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

### Does it work with Obsidian Bases, Canvas, Graph View, and Daily Notes?

Yes. Bases tables, Graph View links, and the overview canvas are on for new installs, and Daily Notes links are one toggle away. The plugin can write HeyPocket Recordings.base, HeyPocket People.base, and HeyPocket Threads.base tables for Bases, an overview canvas and person focus maps for Canvas, wikilinks that connect people, threads, and recordings in Graph View, and links to each day's recordings in your daily note. Opening the canvas requires the core Canvas plugin to be enabled.

### Will syncing again overwrite my edits or create duplicate notes?

No duplicates: notes are matched by recording id, and the plugin remembers where each note lives, so renaming or moving a note, or changing the notes folder, does not break the match. It never scans your whole vault. A sync rewrites only the managed block between the plugin's markers, plus a few properties it owns. Text you write outside that block, and your other properties, are left alone.

### Does HeyPocket Sync work on Obsidian Mobile?

Yes. The plugin is not desktop-only and works in Obsidian 1.5.0 or later on iOS and Android, with the same notes and settings as desktop. The status bar item is hidden on mobile because Obsidian hides it there.

### Does it work on the free Pocket plan?

The plugin saves whatever summaries, transcripts, and action items the Pocket API returns for your key. Pocket's free plan keeps summaries for a limited time, and the plugin cannot recreate a summary that Pocket no longer returns. Your account must be able to create an API key for sync to sign in.

Source and documentation: https://github.com/CornerstoneCode/heypocket-to-obsidian#readme
