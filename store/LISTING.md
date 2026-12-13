# Store listing — copy & paste

Package to upload: **`StudySentry-1.6.0.zip`** (same file for Chrome Web Store and Microsoft Edge Add-ons; Brave users install from the Chrome Web Store).

---

## Basic details

**Name** (from the package): `StudySentry — Kids Study Focus with Parent Alerts`

**Summary / short description** (from the package, 116 characters):
> Goal-first study sessions that count only real study time, warn on Shorts & games, and send parents Telegram alerts.

**Category:** Chrome Web Store → *Productivity › Education* (Edge → *Education*)

**Language:** English

**Homepage / support URL:** https://github.com/ajitpal/focusguard

**Privacy policy URL:** https://github.com/ajitpal/focusguard/blob/main/PRIVACY.md
_(works once the repository is pushed and public — see the note at the end)_

---

## Detailed description

```
StudySentry helps kids finish what they sat down to study — and keeps parents in the loop, from their phone.

Kids get distracted by YouTube Shorts, games and endless scrolling the moment they open a study video. StudySentry puts a clear goal first, gently interrupts distractions, and lets a parent decide what's allowed — with Telegram alerts and one-tap buttons.

HOW IT WORKS
• Goal first: every time the browser opens, your child picks a ready-made goal idea for the subject and fills in the blanks ("Maths – Chapter 6, questions 1 to 10"), or writes one. Random letters and off-topic goals are refused.
• Real study time only: the timer runs while a study video is playing in a visible tab or your child is working on a study page, and pauses otherwise. Walk away with a video playing and a "Still studying?" check stops the timer and tells you.
• Adjustable time: not sure how long the video is? Your child can change the session time a few times (within your limits) — you're told on Telegram and can undo it.
• Live timer: a small countdown floats on every page, and the toolbar icon shows minutes left.
• Study sites work normally: YouTube videos, Google, Wikipedia, Khan Academy, NCERT and any sites you add.
• Distractions get a reminder: YouTube Shorts, Playables games, Trending, game or meme searches and off-topic sites show a full-screen reminder of the goal and pause the video. Ignored, the page is blocked after a countdown.
• Parents decide from their phone: you get a Telegram message the moment it happens — tap Allow now, Always allow, or Block. Blocked links stay blocked until your child asks and you approve.
• See every new link: optional messages for each new site, YouTube video (with title) and search, each with a Block button.
• Fair self-unlocks: your child can explain why they need a page (a limited number of times per session); you see the reason and can still block it.

MOTIVATION THAT WORKS
• Points for study minutes, finished goals and distraction-free sessions, plus streaks, levels and badges.
• Finish a goal, spin for a random reward from your list — free time, "go outside and play", a snack, bonus points. You confirm on Telegram before it's given; "not finished yet" means no points.
• On Windows, an optional helper shares points between Chrome, Edge and Brave on the same PC.
• Optional pocket-money value for points, with a simple "redeem" button for parents.

STUDY SMARTER
• Exam planner: enter the exam date and topics; big topics are split into 2–3 sessions and spread out before the exam.
• Spaced repetition: reviews come back 1, 3, 7, 14 and 30 days after a topic is learned, with a final revision the day before the exam.
• Big goals get a "split it into two sessions" suggestion, and every session shows a study tip (active recall, Feynman technique, Pomodoro…).

PRIVACY
• Set up by a parent, with a clear data notice and consent before anything starts. Your child sees a notice that you receive alerts.
• No accounts, no servers, no analytics, no ads. Data stays in the browser; alerts go straight from the browser to YOUR own Telegram bot over HTTPS.
• Parent settings are protected by a PIN.

SET UP IN 5 MINUTES
1. Create a free Telegram bot with @BotFather and press Start in it.
2. Open StudySentry's Parent settings, read and accept the data notice, set a PIN, paste the bot token and tap "Find my chat".
3. Send a test message — done.

Tip: for the strongest setup on Windows, give your child a Standard (non-admin) account so the extension can't be removed.

StudySentry is not affiliated with YouTube, Google or Telegram.
```

---

## Graphics (all in this `store` folder)

| Field | File |
|---|---|
| Store icon 128×128 | `store-icon-128.png` (also inside the package) |
| Screenshots 1280×800 (upload in this order) | `screenshot-1-warning.png`, `screenshot-2-parent-alerts.png`, `screenshot-3-goal-and-plan.png`, `screenshot-4-reward.png`, `screenshot-5-exam-planner.png` |
| Small promo tile 440×280 (required) | `promo-small-440x280.png` |
| Marquee promo tile 1400×560 (optional) | `promo-marquee-1400x560.png` |
| Edge store logo (300×300) | `edge-logo-300.png` |
| Spare screenshots | `screenshot-extra-timer.png`, `screenshot-extra-progress.png` |

---

## Privacy practices tab (Chrome Web Store)

**Single purpose description**
```
StudySentry helps a parent keep their child focused during self-set study sessions: it asks for a study goal, counts only real study time, warns about and blocks distracting pages (such as YouTube Shorts and games) during the session, lets the parent allow or block pages via their own Telegram bot, and motivates the child with points, rewards and a spaced-repetition study planner.
```

**Permission justifications**

- `storage`
```
Stores the parent's settings (allowed sites, rewards, PIN hash, Telegram bot details), the current study session, parent decisions (allowed/blocked links), points, streaks and study plans locally in the browser.
```
- `tabs`
```
Reads the address of the active tab to decide whether it is on the study list, redirects a tab to the goal page or the blocked page, closes a page the parent blocked from Telegram, and opens the end-of-session page when the timer finishes.
```
- `alarms`
```
Ends the study session when its study time is reached (or closes it after a long time with no study), updates the minutes-left badge on the toolbar icon every minute, periodically checks the parent's Telegram bot for Allow/Block button taps, and refreshes the optional points sharing between browsers.
```
- `idle`
```
Checks whether the computer is in use, idle or locked during a study session, so the study timer only counts real study time and the child can be asked "Still studying?" when a video plays with nobody at the computer. Only the idle/active/locked state is read; no keystrokes or input content.
```
- `nativeMessaging`
```
Optional: if the parent installs StudySentry's helper on Windows, the extension exchanges the child's points, streak, badges and goal history with it so that Chrome, Edge and Brave on the same computer show the same score. The helper only reads and writes one local file and makes no network connections. Nothing is sent if the helper isn't installed.
```
- Host permission `<all_urls>`
```
The child can open any website during a study session, so the content script must run on all http/https pages to show the goal timer, the distraction reminder and the "is this video for your goal?" check, to read the page address and YouTube video titles, and to tell whether a study video is playing and when the page was last used (time of last mouse/keyboard input only — not what was typed) so only real study time counts. It is also used to call the Telegram Bot API (api.telegram.org) to deliver alerts to the parent's own bot. No page content other than the page/video title is read.
```

**Remote code:** No, I am not using remote code.

**Data usage — what the extension handles** (tick these):
- ☑ **Personally identifiable information** — the child's first name/nickname entered by the parent (included in alerts)
- ☑ **Web history** — addresses of pages opened during study sessions
- ☑ **User activity** — searches typed into Google/YouTube, reasons the child types, session reports, whether a study video is playing and whether the mouse/keyboard was used recently (timing only)
- ☑ **Website content** — titles of YouTube videos opened
- ☑ **Personal communications** (from 1.6) — messages the child writes to the parent on StudySentry's Messages page, and the parent's messages shown to the child
- ☐ Health, financial and payment information, authentication information, location — not handled

**Certifications** (tick all three):
- ☑ I do not sell or transfer user data to third parties, outside of the approved use cases
- ☑ I do not use or transfer user data for purposes that are unrelated to my item's single purpose
- ☑ I do not use or transfer user data to determine creditworthiness or for lending purposes

---

## Microsoft Edge Add-ons (Partner Center)

Same package and texts. Edge asks for: description (use the detailed description), short description (the summary), category *Education*, privacy policy URL, store logo (`edge-logo-300.png`), screenshots (same 1280×800 files) and the small promo tile. Registration for Edge Add-ons is free.

---

## Before you submit — checklist

1. **Push the repo and make it public** (or host `PRIVACY.md` anywhere public) so the privacy policy URL opens without signing in. If you want the code private, put the privacy policy on a public page instead (e.g. GitHub Pages or a Google Site) and use that URL.
2. **Chrome Web Store developer account:** one-time registration fee (I believe US$5 — check the current amount on the registration page) and identity/contact verification.
3. Upload `StudySentry-1.6.0.zip`, fill in the Store listing and Privacy practices tabs from this file, set **Visibility** (Public, or Unlisted if only you will install it).
4. Review usually takes a few days; extensions that use `<all_urls>` and send browsing data can get an in-depth review and may take longer.
