# StudySentry (FocusGuard) — study focus for your child's PC

> **Store name: StudySentry.** "FocusGuard" was the working name; the repository keeps it. Ready-to-upload store package, screenshots, listing text and privacy policy are in [`store/`](store/LISTING.md) and [`PRIVACY.md`](PRIVACY.md).

> **After updating from an older copy:** open **Parent settings**, read the new data notice, tick "I agree" and **Save**. StudySentry stays switched off until a parent agrees.

## What's new in 1.6: messages with your child

- **Write to your child from Telegram, and they can answer.** Whatever you send to the bot pops up as a small card on the page your child is looking at, with **👍 Got it** and **✍️ Reply**. Your child can also write to you any time from the toolbar popup (**💬 Message …**), with quick answers like "Coming!" and "Can I have 10 more minutes?". Their messages arrive in your bot chat as *💬 Name: …*.
- **Two children on two computers? Replies go to the right one.** Use the same bot and chat ID on both computers and give each its own child's name. Then:
  - **Reply** (swipe left on the message, or press and hold → Reply) to a child's message or alert, and only that child sees your answer.
  - To start a new message to one child, begin with `@Name` or `/to Name`, for example `@Diya please come downstairs`. `@all` goes to everyone.
  - A message that is neither a reply nor starts with a name goes to **every** child using the bot (with one child, that's simply your child).
- **You can see when it's read.** Your message gets 👀 when your child has seen it and 👍 when they tap "Got it".
- Settings: Parent settings → *Telegram alerts* → *Messages* (on by default, and "What your child calls you", e.g. Papa).

## What's new in 1.5.1

- **Add or restore points.** If his points went missing after an update or a re-install, open Parent settings → *Rewards & points* → **Add or restore points**, type the number of points (and his streak, if that was lost too) and press **Add points**. They count toward his level unless you untick the box, show in his history as "Added by parent", and you get a Telegram message. With points sharing on, they reach the other browsers too.
- **Backup and restore.** **Save a backup file** puts his points, level, streak, badges and history in a file in your Downloads folder. **Restore** puts them back from that file. Save a backup before every update.

## What's new in 1.5 (from your son's feedback)

- **He can change the time during a session.** He often doesn't know how long a video is until he finds it. The floating timer and the toolbar popup now have −5 / +5 / +10 / +15 buttons, and on a YouTube video a **"Fit this video"** button sets the time to what's left of the video. Limits (Parent settings → *Study timer*): at most 3 changes per session and at most 2 hours in total, and he can't go below the time he has already studied. **Every change is sent to you on Telegram with an ↩️ Undo button.**
- **The timer only counts real study.** Time counts while a study video is actually *playing* in a tab he can see, or while he is using a study page (scrolling, typing, clicking). It pauses when the video is paused, the tab is hidden or minimised, a warning is on screen, a non-study page is open, or the PC is locked. The timer turns grey and says why (for example "Paused — video stopped").
- **"Play a video and walk away" is caught.** If nobody touches the mouse or keyboard for 5 minutes during a video (3 minutes on a reading page), he's asked **"Still studying?"**. If nobody taps "I'm here" within a minute, the time since he was last seen is taken off, the video is paused, and you get a Telegram message. If no study is counted for 30 minutes, the session closes by itself. All these numbers are in Parent settings.
- **"Not finished yet" now means no points.** When you tap ❌ *Not finished yet*, he gets **0 points**, and the session's minutes no longer count in his history. (Before, he still got the study-time points.) Also, if you **block** a video or site he was on, the minutes he spent on it are taken off the session's study time.
- **Points are shared across Chrome, Edge and Brave** on the same laptop, once you install a small helper (see *Share points across browsers* below). Use the same parent PIN in every browser.
- **Goal ideas instead of random words.** The goal page offers ready-made goals for the chosen subject, such as *"Maths – practice exercises: Chapter ___, questions ___ to ___"*. He taps one and fills in the blanks. Goals that look like keyboard-mashing ("asdf jkl"), repeated words, or that have nothing to do with studying are refused. You get told how many goals were refused before the one he started with. You can edit the list in Parent settings → *Goal ideas*.

FocusGuard is a browser extension for Chrome, Edge and Brave. Here is what your son sees:

1. **Every time a browser opens, he sets a goal first.** He can't browse until he writes what he'll finish (for example "Science Ch 4 exercise Q1–Q10"), picks the subject, and chooses how long (20 min to 2 hours).
2. **Study sites work normally.** That includes YouTube, Google, Wikipedia, Khan Academy, NCERT, Byju's, PW, Desmos and the other sites on your list.
3. **If he opens YouTube Shorts, Playables (games), Gaming, Trending, YouTube Music, or any site that isn't on the list:**
   - A full-screen reminder covers the page, pauses the video and shows his goal with a countdown.
   - **At the same moment, you get a Telegram message** with what he's opening (the link, with a preview) and two buttons: **✅ Allow** and **⛔ Block**.
   - If you tap **Allow**, the page opens for him right away, even if it was already blocked. If you tap **Block**, it stays blocked for the rest of the session.
   - If nobody decides, the page is blocked when the countdown ends. Your message then says so, and you can still tap Allow later.
   - He can also tap **Back to studying**, or write a reason ("I need this for study"). His first 2 reasons each session open the page right away, and you get the reason with the same buttons, so you can still Block it. After that, his reason only *asks* you, and the page stays closed until you tap Allow. You can change the number in settings, or set it to "Never".
4. **YouTube video check.** If a video's title has nothing to do with his goal, he's asked: *"Is this video for your goal?"* Every video title he opens goes into your report.
5. **When the study time is done,** you get a Telegram summary: goal, real study minutes vs. clock time, how long the timer was paused, any "Still studying?" checks he missed, time changes, number of distractions, sites he asked for, and the list of YouTube videos. He also reports how it went (Finished / Partly / Not yet), and you get that too.
6. **Shorts and Playables are hidden** on YouTube's home page and sidebar, so there's less to tempt him.
7. **Game and fun searches are caught too.** A Google or YouTube search like "snake game", "minecraft funny" or "memes" gets the same warning. Normal study searches aren't interrupted. You can edit the word list in settings.
8. **YouTube's embed player is closed as a loophole.** Opening a video through `youtube.com/embed/...` turns it into a normal YouTube page, so all the checks apply.
9. **You see every new link.** You get a Telegram message the first time he opens each new site, each YouTube video (with its title) and each search. Every message has a **⛔ Block** button.
10. **Your blocks last.** Anything you block closes on his screen within a few seconds and **stays blocked in every future session**. To open it again he has to tap **Ask for approval** and write why. You then get **✅ Allow now** (this session only), **✅ Always allow**, or **⛔ Block**. If you say no, he sees "Your parent said no".
11. **Optional strict mode for videos.** In settings, choose "Every new video waits for my approval". Each new YouTube video is then held until you tap Allow, and your message shows its title. Videos you "Always allow" play straight away next time.
12. **You choose what counts as a distraction.** In settings, the "Distractions" list catches things even on allowed sites (for example `youtube.com/playables`). Add a line for anything else you want caught.

You can unlock free browsing at any time (for 15 min to 2 hours) with your PIN. The unlock is at the bottom of the goal page.

### Motivation: timer, points, rewards and study planning

- **Live timer.** A small countdown floats in the corner of every page ("⏱ 23:41 left"). It only runs while he is studying (see *What's new in 1.5*) and turns grey with the reason when it's paused. Click it to see the goal, his points and his streak, and to change the time. The toolbar icon also shows minutes left (blue while counting, grey while paused).
- **Points.** He gets points for:
  - +1 per minute studied
  - +50 for finishing the goal (+20 if partly)
  - +20 for no distractions
  - +10 for a spaced review
  - a bonus for studying several days in a row
  - −5 for each page that had to be blocked

  He also gets **levels** (Starter → Learner → Focused → …) and **badges** (first goal, 3- and 7-day streaks, zero-distraction session…). Everything shows on his **My progress** page.
- **Random reward.** When he taps "Finished", a reward wheel spins and picks one reward from your list, never the same one twice in a row. Examples: "15 min free time", "Go outside and play for 20 minutes", "Ask for your favourite snack", "Bonus +25 points". **You confirm on Telegram** ("Yes, give the reward" / "Not finished yet") before he gets it. "Not finished yet" gives no points at all. That way "Finished" can't just be a shortcut to free time. Free-time rewards unlock browsing for that long, with a green "🎉 Free time" timer, and then the goal page comes back.
- **Pocket money (optional).** Set how much 100 points are worth in Parent settings. His balance then shows in ₹. When you pay out, use **Redeem** in Parent settings.
- **Plan for an exam.** He enters the exam date and his topics, sized Small / Medium / Large. FocusGuard then:
  - splits big topics into 2–3 sessions (read & notes → practice → self-test)
  - spreads the sessions over the days before the exam
  - adds a final revision the day before
  - schedules **spaced repetition** reviews (1, 3, 7, 14 and 30 days after he finishes a topic), which help him remember it for the exam

  Each day the goal page shows **Today's plan** with Start buttons, reviews first.
- **Big goals get split.** If he types something like "Revise the full chapter 6", FocusGuard suggests splitting it: Part 1 now, Part 2 later today, then a review.
- **A study tip** (active recall, Feynman technique, Pomodoro…) appears on the goal page each time.

---

## Step 1 — Create the Telegram bot (5 minutes, on your phone)

1. In Telegram, search for **@BotFather**, open it and send `/newbot`.
2. Pick a name (for example "Aarav Study Alerts") and a username ending in `bot`.
3. BotFather replies with a **token** that looks like `123456789:AAH...`. Keep it handy.
4. Open your new bot (BotFather gives you a link), press **Start**, and send it "hi".

## Step 2 — Install the extension in all three browsers

Do this on your son's PC, once per browser:

| Browser | Open this address | Then |
|---|---|---|
| Chrome | `chrome://extensions` | Turn on **Developer mode** (top right) → **Load unpacked** → choose the `extension` folder |
| Edge | `edge://extensions` | Turn on **Developer mode** (left side) → **Load unpacked** → choose the `extension` folder |
| Brave | `brave://extensions` | Turn on **Developer mode** (top right) → **Load unpacked** → choose the `extension` folder |

The settings page opens on its own after the first install. Fill it in:
- Your son's name and a **parent PIN** (keep it secret from him).
- Paste the bot token → **Find my chat** → **Save settings** → **Send test message**. A message should arrive on your phone.
- Check the list of allowed websites and add his school or coaching sites.

Each browser keeps its own settings, so repeat the setup in Edge and Brave. **Use the same parent PIN in all three** (points sharing needs it).

### Updating from an older version

First save a backup (Parent settings → *Rewards & points* → **Save a backup file**). Then replace the files **in the same `extension` folder** the browser already loads (or pull the new version with git), and on each browser's extensions page press the **↻ reload** button on the StudySentry card. Settings, points and history are kept.

**Don't remove StudySentry and load it again, and don't load a copy from a different folder.** For an unpacked extension the browser treats either as a new extension with empty storage, so points, settings and history start from zero. If that already happened, use **Restore** with your backup, or **Add or restore points** to put his points back by hand. Version 1.5 adds two permissions, `idle` (is the PC in use?) and `nativeMessaging` (talk to the points-sharing helper). As far as I know neither shows a warning, but if a browser asks, accept it.

### Share points across browsers (optional, 2 minutes)

Chrome, Edge and Brave each keep their own data, so without this he has three separate scores. The helper in the `windows` folder keeps one small file on the laptop (`%LOCALAPPDATA%\StudySentry\shared.json`) that all three browsers read and write.

1. Sign in to **your son's Windows account** (the helper is installed per Windows user).
2. Open PowerShell (no admin needed) and run:
   ```powershell
   cd C:\Projects\Study-profile\FocusGuard\windows
   Set-ExecutionPolicy -Scope Process Bypass
   .\install-sync.ps1
   ```
   It finds StudySentry in each browser by itself and tests the helper. If it can't find it, copy the extension ID from Parent settings → *Share points across browsers* in each browser and run `.\install-sync.ps1 -ExtensionIds <id1>,<id2>`.
3. Reload StudySentry in each browser and press **Sync now** in Parent settings. The status line should say "Working".

`.\install-sync.ps1 -Test` checks the helper; `.\install-sync.ps1 -Uninstall` removes it. The helper only reads and writes that one file and never uses the internet. The shared data is signed with your parent PIN, so if someone edits the file by hand, StudySentry ignores the edit and tells you on Telegram. If the helper stops working (for example someone removes it), points still count in each browser and you get one Telegram message a day.

If the IDs change (for example you move the `extension` folder or install from the Web Store), run the installer again.

Also pin the extension to the toolbar (puzzle-piece icon → pin). That way he can see the time left.

## Step 3 — Make it stick (important: his account is an administrator)

At this point the extension works, but **an administrator account can remove anything**. That includes this extension, Developer mode, and any policy. To make it last:

**a) Make his Windows account a Standard user.** This is the most important step.
1. Create your own admin account: *Settings → Accounts → Other users → Add account*. Give it a password he doesn't know.
2. Sign in with your account once. Then go to *Settings → Accounts → Other users → (his account) → Change account type → Standard User*.
3. Sign out and test that his account works.

Don't change his account to Standard until your admin account exists and you have signed in with it. Otherwise you could lock yourself out of admin rights.

**b) Run the lock-down script** from your admin account. Right-click Start → *Terminal (Admin)*, then:
```powershell
cd C:\Projects\Study-profile\FocusGuard\windows
Set-ExecutionPolicy -Scope Process Bypass
.\lockdown.ps1
```
This turns off Incognito/InPrivate/Brave Tor windows, Guest mode, and adding new browser profiles. The extension doesn't run in any of those, so they would be easy ways around it. `.\lockdown.ps1 -Undo` reverses it.

**c) Optional: make the extension impossible to remove.** As far as I know, on a home PC (not joined to a company domain) Chrome and Edge only allow *force-installed* extensions that come from the Chrome Web Store. Please verify this with Google's Chrome Enterprise policy documentation, because I'm not 100% certain of the current rules. The route I'd expect to work:
1. Upload the `extension` folder (zipped) to the Chrome Web Store developer dashboard as an **Unlisted** item. Google charges a one-time developer fee (I believe about US$5, but check the current price) and reviews the item, which can take a few days.
2. Run `.\lockdown.ps1 -ExtensionId <the 32-letter ID from the store>`. This force-installs it in Chrome, Edge and Brave, and also turns off DevTools.
3. Remove the "Load unpacked" copies.

**d) Other browsers.** A Standard user can sometimes still install a browser just for his own account (Firefox can be installed this way, for example). One way to catch this is Microsoft Family Safety: add him as a child account and use its app limits. I haven't tested how well that works alongside this setup. Also, if a whole study day goes by with no "started studying" message on your phone, that's your cue to check.

---

## Messages you will get on Telegram

- ▶️ *started studying*: goal, subject, planned time
- 🔗 *opened khanacademy.org* / 🎬 *is watching: "video title"* / 🔎 *searched: "…"*: every new link, with **⛔ Block**
- 🙋 *asks to open … (you blocked it)*: his reason, with **Allow now / Always allow / Block**
- ⚠️ *is trying to open …*: the link, with **Allow now / Always allow / Block** buttons, as soon as the warning appears
- 📝 *opened … saying it's for study*: his reason, with **Allow / Block** buttons
- 🎬 *says this video is for study*: the off-goal video title, with **Allow / Block** buttons
- ✅ *Session time over* or ⏹️ *ended EARLY*: the full summary, including your decisions and the video list
- 🗒️ *his own report*: Finished / Partly / Not yet, plus his note
- 🔓 *free browsing unlocked with your PIN*
- 🎯 *says he FINISHED his goal*: what he'd earn, with **Yes, give the reward / Not finished yet**
- 📅 *made a study plan for …*: his exam plan
- 💰 *you redeemed … points*
- 💬 *Name: …*: a message your child wrote to you. Reply to it to answer that child.

You can see and undo your blocks under **Blocked links** in Parent settings, with an Unblock button for each. If the new-link messages are too many, switch off "Message me about every new site…" in settings. Warnings and approval requests still come through.

## If no Telegram message arrives

1. Open the extension's **Parent settings**. Under Telegram there's a status line: "Last Telegram message sent OK" or "FAILED: reason". The popup also shows a red warning when sending fails.
2. The most common causes:
   - The token or chat ID wasn't **saved** after "Find my chat".
   - The bot was never started (open it in Telegram and press **Start**).
   - It was only set up in one browser. Each browser (Chrome, Edge, Brave) needs the token and chat ID entered once.
3. After you tap a button, the PC picks it up within about 5 seconds while he's using the browser. When the browser is in the background, it checks every 30 seconds. Your messages to your child arrive within about 30 seconds.
4. **A message to your child didn't arrive?** It reaches a computer only while its browser is running. If one child's browser stays closed for more than about 10 minutes while the other child's computer is on, that message can be missed: send it again. If your chat with the bot is a **group**, Telegram only passes on replies and `/to Name …` messages to the bot, so use those.

## Tested scenarios

The `tests` folder holds two kinds of automated test:

- **`node tests/unit_tests.js`** runs the real background code with a fake browser and a fake helper shared by "Chrome", "Edge" and "Brave". It checks the goal ideas and random-text check, real-study-time counting, "Still studying?", time changes and Undo, "Not finished yet" giving 0 points, blocked-video minutes being removed, and points sharing (including two browsers earning points at once, a hand-edited file and a removed helper), and adding or restoring points from a backup. Needs only Node.js.
- **`node tests/chat_tests.js`** checks the 1.6 messages with several fake computers sharing one fake Telegram bot: who gets a reply, `@Name`, `/to Name`, `@all`, plain messages, replies to older alerts, the 👀 / 👍 receipts, the card and the Messages page, limits on what the child can send, and switching messages off.
- **Browser tests** run the extension in a real Chromium browser, with fake versions of YouTube, Google and Telegram, and play both your son (including trying to get around it) and you tapping the buttons: `run_tests.py` (blocking and alerts), `run_tests_rewards.py` (timer, rewards, planner) and `run_tests_15.py` (the 1.5 features). To run them: `pip install playwright`, then `python -m playwright install chromium`, then `sh prepare.sh` and the `python run_tests*.py` files from the `tests` folder. They run on Linux or WSL; I haven't checked them on plain Windows.

The Windows helper (`windows\studysentry-host.ps1`, `install-sync.ps1`) can only be tested on Windows: `install-sync.ps1 -Test` does that.

## Limitations

- **What the study timer can't tell:** it knows a study video is playing in a visible tab and whether the mouse or keyboard was used, but not whether he is actually *looking*. A mouse jiggler, a weight on a key or someone else moving the mouse would look like him. Audio playing in a hidden tab doesn't count (by design), and counting is accurate to about 5 seconds. The "Still studying?" check, the Telegram alerts and the video list in your summary are the backstop.
- **Points sharing** only works after the helper is installed in his Windows account, and all browsers must use the same parent PIN. With administrator rights he could remove the helper (you'd get a daily Telegram message) or, with real effort, read the PIN hash from the browser's files and fake the shared file. Making his account a Standard user (Step 3) closes most of this.
- **The goal check** catches keyboard-mashing, repeated words and goals with no study words, but a determined child can still type a real-sounding goal he doesn't mean. Your "Yes, give the reward / Not finished yet" tap is the real check.

- YouTube changes its page design often. If Shorts start showing again on the home page, the hiding rules in `youtube.css` need updating. Opening a Short is still caught either way, because that check uses the web address.
- The "is this video for your goal?" check matches keywords between the title and his goal. It's a nudge, not a judge. The video list in your summary is the real check.
- Google search, Wikipedia and on-topic YouTube are open by design, so he can still drift slowly *within* study sites. The video titles in your summary are how you spot that.
- The search-word list catches common game and fun searches, not every possible one.
- The extension only covers browsers. Games and desktop apps are outside it. Windows Family Safety screen-time limits can cover those.
- It works best if he knows how it works. You might set it up together and agree that "I need this for study" is fine to use honestly.
