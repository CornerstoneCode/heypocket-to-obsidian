# Sync HeyPocket recordings to Obsidian

HeyPocket Sync copies summaries, action items, and optional transcripts from HeyPocket (Pocket AI) voice recordings into your Obsidian vault as Markdown notes.

It is free and MIT licensed. The plugin id is `heypocket-sync`. It is not affiliated with or endorsed by HeyPocket or Obsidian. Source: https://github.com/CornerstoneCode/heypocket-to-obsidian

## How it works

1. Create a Pocket API key under Settings, Developer, API keys.
2. Save it in Obsidian. On 1.11.4 and later it is stored in secret storage. Older versions store it in plugin data on the device.
3. Run Sync now. Each recording in the lookback window becomes one note.

## Privacy

The plugin runs inside Obsidian. It has no servers and no telemetry. Requests go only to https://public.heypocketai.com. Notes are written only to the vault. Maintainers do not see user data. See PRIVACY.md in the repository.

## Questions

### How do I sync HeyPocket to Obsidian?

Install this plugin, create a Pocket API key under Settings, Developer, API keys, save it in the plugin settings, and run Sync now. Each recording in the lookback window becomes one Markdown note in the folder you chose (default HeyPocket).

### Is it free?

The plugin is free and released under the MIT license. It does not charge you. You still need a Pocket account and an API key. Pocket's device price and Pocket Pro subscription are set by Pocket, not by this project.

### Does it work on mobile?

Yes. isDesktopOnly is false, and HTTP uses Obsidian requestUrl, which the mobile app supports. You need Obsidian 1.5.0 or later.

### Does it work on the free Pocket plan?

This plugin does not check your Pocket plan. It writes whatever summaries, transcripts, and action items the public API returns for your key. Pocket's product page describes a free plan that keeps summaries for 30 days and a paid plan that keeps them for longer. If Pocket no longer returns a summary, this plugin cannot recreate it. Pocket's developer docs tell you to create a personal API key in the app under Settings, Developer, API keys. Pocket's plan table also lists organization API keys on a higher tier. If your account cannot create a key, sync cannot sign in.

### How is this different from Pocket's built-in sync?

Pocket's device sync sends audio from the recorder to the Pocket app. This plugin is a later step: it copies the summary, action items, and optional transcript into Markdown notes in your Obsidian vault. Pocket also offers its own Obsidian connection. This repository is a separate open source implementation.
