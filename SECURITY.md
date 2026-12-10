# Security

## Reporting a vulnerability

Report security issues through GitHub private vulnerability reporting:

https://github.com/CornerstoneCode/heypocket-to-obsidian/security/advisories/new

Do not open a public issue for a suspected vulnerability. Do not include your Pocket API key, vault files, or recording contents.

If you cannot use private advisories, contact the maintainer through the GitHub profile on this repository and say that you have a security report. Wait for a private channel before sending details.

## Scope

This repository is the HeyPocket Sync Obsidian plugin. It has no server to patch. A vulnerability would be a problem in the plugin code that runs on your device, such as writing outside the intended note, leaking the API key into a note, or sending the key to an unexpected host.

The HeyPocket API itself is operated by Pocket. Issues in that service should go to Pocket.

## Handling

The maintainer will acknowledge a report, confirm or reject it against the code, and ship a fix in a release when a fix is required. There is no bug-bounty program.
