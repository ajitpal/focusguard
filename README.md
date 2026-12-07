# StudySentry (FocusGuard) — study focus for your child's PC

> **Store name: StudySentry.** "FocusGuard" was the working name; the repository keeps it. Ready-to-upload store package, screenshots, listing text and privacy policy are in [`store/`](store/LISTING.md) and [`PRIVACY.md`](PRIVACY.md).

> **After updating from an older copy:** open **Parent settings**, read the new data notice, tick "I agree" and **Save**. StudySentry stays switched off until a parent agrees.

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
5. **When time runs out,** you get a Telegram summary: goal, minutes planned vs. actual, number of distractions, sites he asked for, and the list of YouTube videos. He also reports how it went (Finished / Partly / Not yet), and you get that too.
6. **Shorts and Playables are hidden** on YouTube's home page and sidebar, so there's less to tempt him.
7. **Game and fun searches are caught too.** A Google or YouTube search like "snake game", "minecraft funny" or "memes" gets the same warning. Normal study searches aren't interrupted. You can edit the word list in settings.
8. **YouTube's embed player is closed as a loophole.** Opening a video through `youtube.com/embed/...` turns it into a normal YouTube page, so all the checks apply.
9. **You see every new link.** You get a Telegram message the first time he opens each new site, each YouTube video (with its title) and each search. Every message has a **⛔ Block** button.
10. **Your blocks last.** Anything you block closes on his screen within a few seconds and **stays blocked in every future session**. To open it again he has to tap **Ask for approval** and write why. You then get **✅ Allow now** (this session only), **✅ Always allow**, or **⛔ Block**. If you say no, he sees "Your parent said no".
11. **Optional strict mode for videos.** In settings, choose "Every new video waits for my approval". Each new YouTube video is then held until you tap Allow, and your message shows its title. Videos you "Always allow" play straight away next time.
12. **You choose what counts as a distraction.** In settings, the "Distractions" list catches things even on allowed sites (for example `youtube.com/playables`). Add a line for anything else you want caught.

You can unlock free browsing at any time (for 15 min to 2 hours) with your PIN. The unlock is at the bottom of the goal page.

### Motivation: timer, points, rewards and study planning

- **Live timer.** A small countdown floats in the corner of every page ("⏱ 23:41 left"). Click it to see the goal, his points and his streak. The toolbar icon also shows minutes left.
- **Points.** He gets points for:
  - +1 per minute studied
  - +50 for finishing the goal (+20 if partly)
  - +20 for no distractions
  - +10 for a spaced review
  - a bonus for studying several days in a row
  - −5 for each page that had to be blocked

  He also gets **levels** (Starter → Learner → Focused → …) and **badges** (first goal, 3- and 7-day streaks, zero-distraction session…). Everything shows on his **My progress** page.
- **Random reward.** When he taps "Finished", a reward wheel spins and picks one reward from your list, never the same one twice in a row. Examples: "15 min free time", "Go outside and play for 20 minutes", "Ask for your favourite snack", "Bonus +25 points". **You confirm on Telegram** ("Yes, give the reward" / "Not finished yet") before he gets it. That way "Finished" can't just be a shortcut to free time. Free-time rewards unlock browsing for that long, with a green "🎉 Free time" timer, and then the goal page comes back.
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

Each browser keeps its own settings, so repeat the setup in Edge and Brave.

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

You can see and undo your blocks under **Blocked links** in Parent settings, with an Unblock button for each. If the new-link messages are too many, switch off "Message me about every new site…" in settings. Warnings and approval requests still come through.

## If no Telegram message arrives

1. Open the extension's **Parent settings**. Under Telegram there's a status line: "Last Telegram message sent OK" or "FAILED: reason". The popup also shows a red warning when sending fails.
2. The most common causes:
   - The token or chat ID wasn't **saved** after "Find my chat".
   - The bot was never started (open it in Telegram and press **Start**).
   - It was only set up in one browser. Each browser (Chrome, Edge, Brave) needs the token and chat ID entered once.
3. After you tap a button, the PC picks it up within about 5 seconds while he's using the browser. When the browser is in the background, it checks every 30 seconds.

## Tested scenarios

The `tests` folder holds an automated test. It runs the extension in a real Chromium browser, with fake versions of YouTube, Google and Telegram, and plays both your son (including trying to get around it) and you tapping Allow/Block. All 87 checks pass (`run_tests.py` for blocking and alerts, `run_tests_rewards.py` for the timer, rewards and planner). If you want to run it yourself: `pip install playwright`, then `python -m playwright install chromium`, then run `sh prepare.sh` and `python run_tests.py` (and `python run_tests_rewards.py`) from the `tests` folder. It runs on Linux or WSL; I haven't checked it on plain Windows.

## Limitations

- YouTube changes its page design often. If Shorts start showing again on the home page, the hiding rules in `youtube.css` need updating. Opening a Short is still caught either way, because that check uses the web address.
- The "is this video for your goal?" check matches keywords between the title and his goal. It's a nudge, not a judge. The video list in your summary is the real check.
- Google search, Wikipedia and on-topic YouTube are open by design, so he can still drift slowly *within* study sites. The video titles in your summary are how you spot that.
- The search-word list catches common game and fun searches, not every possible one.
- The extension only covers browsers. Games and desktop apps are outside it. Windows Family Safety screen-time limits can cover those.
- It works best if he knows how it works. You might set it up together and agree that "I need this for study" is fine to use honestly.
