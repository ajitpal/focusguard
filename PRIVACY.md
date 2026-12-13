# StudySentry — Privacy Policy

_Last updated: 13 December 2026 (version 1.6.0)_

StudySentry ("the extension") is a browser extension that helps a parent or guardian keep a child focused during study sessions. This policy explains what information the extension handles, why, and where it goes.

## Who sets it up

StudySentry is meant to be installed and set up by a **parent or guardian** on a child's browser. It does nothing until the parent opens *Parent settings*, reads the data notice, ticks the box to agree, and saves. The child is shown a notice on the goal page saying that the parent can see the sites, videos and searches opened during study time.

## What information is handled

While a study session is running (and only for the purposes below), the extension handles:

| Information | Why |
|---|---|
| Addresses (URLs) and domain names of pages opened in the browser | To decide whether a page is on the study list, warn about distractions (e.g. YouTube Shorts, games), and apply the parent's Allow/Block decisions |
| Titles of YouTube videos that are opened | To check whether a video matches the study goal and to list it in the parent's session report |
| Search terms typed into Google or YouTube search | To catch game or entertainment searches and to show the parent what was searched |
| The study goal, subject, duration, the child's own session report and any reason typed when asking for a page | To run the session, award points and rewards, and inform the parent |
| Points, streaks, badges, study plans and reward history | To show progress and motivate the child |
| Whether a study video or audio is playing, whether the study tab is visible and focused, how long ago the mouse or keyboard was used on the page, and the computer's idle/locked state (from the browser's `idle` API) | To count only real study time, to ask "Still studying?" when nobody seems to be at the computer, and to tell the parent about it. **What is typed is never read**; only the time of the last input is used |
| Changes the child makes to the session length, and the goal idea (template) chosen | To let the child adjust the time within the parent's limits and to inform the parent |
| Messages the child types on StudySentry's own Messages page, and the parent's text messages to the bot | To let the parent and child write to each other (optional, can be switched off in Parent settings) |
| Settings entered by the parent: child's first name or nickname, parent PIN (stored only as a SHA-256 hash), Telegram bot token and chat ID, allowed sites, blocked links, rewards | To configure the extension |

The extension does **not** read page content (other than the titles of YouTube videos), form fields, passwords, messages on websites, cookies or files. The only messages it handles are the ones written on its own Messages page and the parent's own messages to the bot.

## Where the information is stored

Everything is stored **locally in the browser** using the browser's extension storage (`chrome.storage.local`). StudySentry has **no servers, no accounts, no analytics and no advertising**.

**Optional points sharing between browsers on the same computer.** If the parent installs the optional helper from the `windows` folder, the extension copies the child's **points, streak, badges, levels and goal history** (not browsing history, URLs, video titles or searches) to one file on that computer, `%LOCALAPPDATA%\StudySentry\shared.json`, through the browser's native messaging feature. The other browsers on the same Windows account read the same file, so they show the same score. The helper is a small PowerShell script that only reads and writes that file and makes no network connections. The data in the file is signed with a key derived from the parent PIN so changes made outside StudySentry are detected. Removing the helper (`install-sync.ps1 -Uninstall -RemoveData`) deletes the file.

## When information leaves the browser

Only if the parent connects Telegram in *Parent settings*. In that case the extension sends messages **directly from the browser to the Telegram Bot API (api.telegram.org) over HTTPS**, to the parent's own bot chat. These messages can contain: the child's name as entered by the parent, the study goal, links and domain names opened, video titles, search terms, reasons the child typed, session summaries (including real study time and time paused), changes to the session length, missed "Still studying?" checks, points and reward information, and messages the child writes to the parent on StudySentry's Messages page. The extension also reads the parent's button taps (Allow, Block, Confirm reward) and, with messages switched on, the parent's text messages from the same bot chat (messages from any other chat are ignored), and marks them 👀 / 👍 when the child has seen them. Parent messages are kept only in the child's browser, at most the last 200.

Messages delivered to Telegram are then subject to [Telegram's privacy policy](https://telegram.org/privacy). The developer of StudySentry does not receive, see or store any of this information.

No information is sold, shared with third parties for any other purpose, used for advertising, or used to determine creditworthiness or for lending.

## Retention and deletion

- Session data is kept in the browser until it is overwritten by later sessions (history is capped, e.g. the last 300 progress entries).
- The parent can unblock links and redeem points in *Parent settings*.
- **Backups:** the parent can save a backup file of the points, streak, badges and study history (it contains goals and subjects, no settings, PIN or Telegram details). It is saved only to the computer's Downloads folder and is never uploaded anywhere.
- **Removing the extension deletes all of its stored data** from the browser. If the points-sharing helper was installed, its file is removed with `install-sync.ps1 -Uninstall -RemoveData`.
- Messages already sent to Telegram can be deleted in Telegram by the parent.

## Children

StudySentry is designed to be used by a parent or guardian to support their own child's studies. It collects only what is needed for the features described above, shows the child that the parent receives alerts, and sends information only to the parent's own Telegram chat.

## Security

The parent PIN is stored as a hash, not in plain text. All network traffic to Telegram uses HTTPS. The bot token is stored only in the browser's local extension storage.

## Changes

If this policy changes, the updated version will be published at this address with a new "Last updated" date.

## Contact

Questions or requests: open an issue at <https://github.com/ajitpal/focusguard/issues>.
