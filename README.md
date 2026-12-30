# Exp Tracker

A personal expense tracker that runs in the phone's browser and installs like an app, on **Android** and on **iPhone**.
Everything stays on your phone. Nothing is sent anywhere, except a request for exchange rates if you choose a home currency.

Open it here: https://ashir-mansuri.github.io/expense-tracker/

![Month, Activity, Insights and Plan in the iOS 27 theme](readme-screens.png)

*Month, Activity, Insights and Plan in the iOS 27 theme, in Marigold. All amounts in the pictures are made-up examples.*

## Contents
1. [Install it on an Android phone](#install-it-on-an-android-phone)
2. [Install it on an iPhone](#install-it-on-an-iphone)
3. [Your first five minutes](#your-first-five-minutes)
4. [The box: add or ask anything](#the-box-add-or-ask-anything)
5. [Getting around](#getting-around)
6. [Insights](#insights)
7. [Themes and glass](#themes-and-glass)
8. [What it can do](#what-it-can-do)
9. [Plan a savings goal](#plan-a-savings-goal)
10. [Backups: save, restore, move to a new phone](#backups-save-restore-move-to-a-new-phone)
11. [Keeping your data safe](#keeping-your-data-safe)
12. [Updating the app](#updating-the-app)
13. [If something goes wrong](#if-something-goes-wrong)
14. [Files and credits](#files-and-credits)

## Install it on an Android phone

![The app at Android phone size, in Fern](readme-android.png)

Use **Chrome**. It is on almost every Android phone and installs web apps properly.

1. Open **Chrome** and go to https://ashir-mansuri.github.io/expense-tracker/ . Wait until the Month screen has fully appeared. Do this the first time with internet switched on, so the app can save itself for use without internet.
2. Tap the **three dots** (⋮) at the top right of Chrome.
3. Tap **Install app**. On some phones it says **Add to home screen** instead. If you see both, choose *Install app*.
4. A box appears. Tap **Install** (or **Add**). If your phone then asks where to put the icon, tap **Add** again, or touch and hold the icon and drop it on your home screen.
5. Go to your home screen or the app drawer and open the app. It opens full screen, with no Chrome address bar. That is the installed app.
6. Optional: tap the **gear** on Month, then *Security*, switch on **Require a PIN to open**, and read [Backups](#backups-save-restore-move-to-a-new-phone) so you know how to save your data.

Good to know on Android
- **Samsung Internet:** open the menu, tap **Add page to**, then **Home screen**. (The names can vary a little between Samsung versions.)
- **Edge:** three dots, then **Add to phone**.
- **Firefox:** it can only add a plain shortcut, not an installed app, so use Chrome.
- On Android, Chrome and the installed app use the **same saved data**. Opening the site in Chrome later shows the same entries.
- The words on the menu depend on the phone and the Chrome version. If you cannot find *Install app*, look for *Add to home screen*.
- Your data lives inside Chrome on this phone. **Clearing Chrome's site data, or removing the app, can delete it.** Save a backup first.
- Add a **bank statement**: download it from your bank's app or website as Excel or CSV (a PDF that is not a photo also works). In the app, hold the **+** button and choose *Add a bank statement*, then pick the file from **Downloads**.

## Install it on an iPhone

1. Open the site in **Safari** (it has to be Safari for this).
2. Tap the **Share** button (the square with an arrow).
3. Scroll down and tap **Add to Home Screen**. If you do not see it, scroll to the bottom of the sheet, tap *Edit Actions*, and switch it on.
4. Tap **Add**.
5. Open the app from the home screen.

Good to know on iPhone
- An iPhone home-screen app keeps its **own separate storage**, apart from Safari. Anything you entered while using the site inside Safari does not appear in the home-screen app. To bring it over, save a backup in Safari and restore it in the home-screen app (see Backups).
- Save backups to **Files** or **iCloud Drive**.

## Your first five minutes

1. **Add something by typing.** On Month, in the box *Add or ask anything*, write `coffee 120` or `paid 1,200 electricity`. The app shows what it understood underneath. Tap **Add** to save it.
2. **Or add your bank statement.** Hold the **+** button and choose *Add a bank statement*. The app checks the file against your bank's running balance, so nothing is missed or counted twice. Rows you already have are left out. One tap undoes a whole import.
3. **Ask it something.** In the same box, write `how much on groceries this month?`
4. **Set budgets.** Write `groceries budget 10,000`, or open **Plan** and tap *Edit* next to Budgets.
5. **Save a backup.** The gear on Month, then *Backup and export*, then *Save full backup*.

![Adding by hand, the + shortcuts, checking a statement, and saving a backup](readme-add-import.png)

*Adding by hand, the shortcuts that grow out of the + button, checking a statement before it is added, and saving a backup.*

## The box: add or ask anything

The box on Month understands what you type, paste or dictate with the microphone on your keyboard. It works on the phone, without internet, and no outside service is used. Nothing is saved until you tap the button, and everything you add can be undone.

![The box: ideas to ask, an answer with a chart, a payment that repeats, and a split](readme-box.png)

*Ideas to ask, an answer with a chart, a payment that repeats, and a split with two people.*

| Write this | It does this |
| --- | --- |
| `coffee 120, auto 80` | Adds both, each with its category |
| `120+45+30 lunch` or `1200/3 dinner` | Works out the sum first |
| `rent 24,000 every month` | Adds it and repeats it every month (or every week) |
| `lunch 250 yesterday from cash #office` | Sets the day, the account and a tag |
| `split dinner 1200 with Ravi and Meena` | Adds your payment and remembers who owes you |
| `lent Ravi 500`, `Ravi paid me back 300` | Keeps the list of who owes you |
| `move 5,000 from HDFC to cash` | Moves money between two of your accounts |
| `groceries budget 12,000` | Sets a monthly budget (`remove groceries budget` takes it off) |
| `save 60,000 for a laptop by June` | Starts a savings goal and shows what it needs each month |
| A pasted bank SMS | Finds the amount, the shop, the date and the category |

Questions it can answer:

- **How much:** `groceries last month`, `swiggy this year`, `spending since 1 December`, `payments over 5,000 this month`, `#trip this year`
- **Compare:** `food vs last month`, `groceries October vs November`
- **Where it went:** `where did my money go last month?`, `biggest payments this year`, `how many times did I use Uber?`, `average monthly spending`
- **Can I:** `can I spend 3,000?`, `how much can I spend a day?`, `is my shopping budget ok?`
- **What I have:** `balance`, `how much in cash?`, `who owes me?`, `what bills are due?`, `how much did I save last month?`

Every part of an entry shows as a small button under the box: category, day, money in or out, account, repeat. Tap one to change it. Under an answer, *See all* opens Activity with exactly those payments. While you type, the box offers names from your own list, with the usual amount when it is always the same.

### The small AI in it

A small neural network, made for this app, works out what you mean. It is part of the app (about 200 KB), runs on the phone, needs no internet and answers at once.

- **English, and Gujarati in English letters**, however you spell it: `aa mahine ketlo kharcho thayo?`, `gaya mahine petrol ma ketla gaya`, `petrol na 500 aapya`, `ravi ne 500 udhar aapya`. Gujarati script works too. It answers in the language you ask in.
- **Questions that need thought:** `why did I spend more?` / `kharcho kem vadhyo?`, `where can I cut?` / `kya ghatadi saku?`, `how much will I spend by the end of the month?`, `anything unusual?`, `how do I save 60,000 in 6 months?` / `6 mahina ma 60000 kevi rite bachavu?`
- **It follows on:** after a question, just write `and last month?` or `ane petrol ma?`
- **It learns:** `what do you know about me?` / `mara vishe su jane che?` shows what it has worked out from your entries. Teach it a word with `ghughra means food`. If it reads you wrong, tap *Not this?* and pick what you meant; it remembers. All of this stays on the phone and goes into your backup.
- **It never makes up a figure.** The network only reads the words. The amounts are worked out from your entries. It cannot chat about other things, and says so.

## Getting around

- **Four sections** in a floating bar at the bottom: **Month**, **Activity**, **Insights** and **Plan**. Tap the section you are already in to jump back to the top.
- **Month** opens with what is left, what is safe to spend a day, and a bar for every day. **Drag along the bars** and the amount and the list follow your finger. Drag the big amount sideways, or tap the month's name, to change the month.
- **Activity** is every payment by day, with search and filters. Swipe a payment to the left to delete it.
- **Plan** is everything that looks ahead: budgets, the next 14 days of bills, savings goals, who owes you, and accounts.
- **The gear on Month** opens Settings: appearance, security, currency, statements, reminders, backup.
- **The round + button** adds an expense. **Touch and hold it** for the other ways: money in, move between accounts, someone owes me, add a bank statement. You can keep your finger down, slide onto a choice and let go. On a computer, right-click it or press Shift+F10.
- **Everything else opens on top.** To go back, tap the arrow at the top left, **swipe right from anywhere on the screen**, use your phone's back gesture or button, or press Escape on a keyboard. A swipe can be caught halfway and pulled back.
- **Forms slide up from the bottom.** Drag one down, or flick it, to close it without saving.
- **On a wide screen** the bottom bar becomes a sidebar with an *Add transaction* button, and Month has two columns.

![Month on a computer, in Cobalt](readme-laptop.png)

*Month on a computer, in Cobalt.*

If your phone is set to *reduce transparency*, all glass turns solid. If it is set to *reduce motion*, the sliding and growing become short fades, and every gesture still has a button that does the same. The app also works with a keyboard and with screen readers.

## Insights

Three pages. Swipe between them or tap their names.

- **Overview:** this month as a line against your usual month, with the range it is heading for. Hold and drag on the chart to read any day. *All spending* or *Day to day* (without rent and other fixed payments). Below it, *What stands out* lists only what is really different from your usual.
- **Spending:** how your income flows into each category, every category against its usual, and a calendar of the month. Tap a category for its own page, with its months, its places and its largest payments.
- **Trends:** the last months, repeating payments (with price rises and ones that stopped), *What if you spent less* with a slider, the year in review and the monthly report.

## Themes and glass

The gear on Month, then *Appearance*.

- **iOS 27** is the default: a wallpaper in your colour with glass boxes, bars and buttons over it. A slider from **Clear** to **Tinted** sets how much shows through. Slide it to Tinted if anything is hard to read.
- **Solid** is plain and flat, with a block of your colour behind the month.
- **Automatic, Light or Dark.** Automatic follows your phone.
- **Six colours:** Marigold, Cobalt, Lagoon, Fern, Vermilion and Rose.

![Marigold, Cobalt, Lagoon in dark, Fern, Vermilion and Rose in dark](readme-looks.png)

*Marigold, Cobalt, Lagoon in dark, Fern, Vermilion and Rose in dark.*

![Glass at Clear, in the middle and at Tinted, and the Solid theme](readme-glass.png)

*Glass at Clear, in the middle (dark) and at Tinted, and the Solid theme.*

In Chrome, Edge, Samsung Internet and other Chromium browsers, the bottom bar and the + button also bend what is behind their edges, like the rim of a lens. Safari (every iPhone browser) and Firefox cannot do this yet, so there the glass keeps its blur and its bright rim without the bend.

## What it can do
- **The box** on Month: add, split, repeat, move, budget, plan and ask, by typing. See [above](#the-box-add-or-ask-anything).
- **Bank statements** (Excel, CSV, PDF or pasted text). The phone reads the file, checks it against the bank's running balance, groups rows by payee, learns the names you teach it, skips rows you already have, and can undo the whole import.
- **Who owes me:** it keeps the list, marks it off when they pay (also partly), spots a matching payment in your list, and can draft a reminder.
- **Budgets** with optional rollover, **recurring entries**, safe to spend, month forecast, alerts for unusual spending, repeating-payment detection, savings goals with a monthly plan, upcoming bills.
- **Accounts** with transfers (also between currencies), split transactions, tags, receipt photos, one home currency with daily rates.
- **Reports and exports:** year in review, monthly report (Insights, *Trends*, then **PDF**; choose **Save as PDF** as the printer), Excel and CSV export, full backup and restore.
- **Privacy:** PIN lock, optional passphrase that scrambles the saved data, password-protected backups.

## Plan a savings goal
A goal answers one question: **what do I need to save each month to get there by a date?**

The quick way is the box on Month: `save 90,000 for a laptop by June`. The full form is in **Plan**, under *Savings goals*.

![The goal plan, with made-up amounts](readme-goal-plan.png)

*The goal form with its plan. Made-up amounts.*

1. Give the goal a **name** and a **target**.
2. Optional: **Already saved**. Money you already have for this goal that is not in the app.
3. Pick a **deadline**, or tap *3, 4, 6 or 12 months* to count from today.
4. Optional: **Extra income you expect**, such as a bonus (once) or a new client (every month). Add only money on top of what you earn now.
5. Read **Your plan**. It is worked out for you and changes as you fill in the boxes: what to save and earn each month, what you earn and spend now, and whether that is enough.
6. Tap **Save**.

Good to know:
- The plan needs a few months of entries to know what you earn and spend. Until then it only shows how much to save each month.
- Expected income only feeds the plan. It never changes your balance. When the money arrives, add it as a normal entry.
- With no deadline, the plan estimates the month you would finish at your usual pace.
- Money you keep is counted **once**. When you have several goals at the same time, it is shared out between them and never counted for two.
- Your goals are included in a backup.

## Backups: save, restore, move to a new phone

Your data lives only in this browser on this phone. A backup file is your safety net.

**Save a backup**
1. The gear on Month, then *Backup and export*, then **Save full backup**.
2. Choose **Protect it with a password** (recommended) or **Save a plain file**. A plain file can be opened by anyone who gets it. A forgotten password cannot be recovered.
3. **Android:** the file goes to your **Downloads** folder and Chrome shows a "Download complete" notice. Open **Files by Google**, go to *Downloads*, tap the file, and use *Share* or *Save to Drive* to keep a copy in the cloud.
4. **iPhone:** Safari saves the file and the app reminds you to use **Save to Files**. Open the file, tap Share, then *Save to Files*, and choose iCloud Drive.

**Restore a backup**
1. The gear on Month, then *Backup and export*, then **Restore from backup**.
2. Choose the file (on Android look in *Downloads*, on iPhone in *Files*).
3. If the file has a password, type it. The app checks the file row by row and tells you if anything was left out.

**Move to a new phone, or from iPhone to Android (or back):** save a backup on the old phone, send it to yourself (Drive, iCloud, email), install the app on the new phone, then restore it there.

Do this regularly. The app reminds you when it has been a while.

## Keeping your data safe
- Backups can be saved with a password (AES-256, made in the browser). A plain backup, a CSV and an Excel file are readable by anyone who gets them, and the app says so before saving.
- The gear, then *Security*, then *Lock saved data with a passphrase* (off by default) scrambles the data stored on the phone, receipt photos included. The passphrase is asked each time the app opens. If it is forgotten the data cannot be recovered, so keep a backup.
- The **PIN** is a screen lock (4 to 6 digits). It is not encryption, and it cannot be recovered if forgotten.
- A restored backup is checked row by row. Damaged rows are left out and counted.
- Text in CSV files that starts with = + - or @ is saved with a leading apostrophe so a spreadsheet never runs it as a formula.
- If the saved data on the phone cannot be read, a copy is put aside, a banner offers to save it to a file, and nothing is overwritten.
- Anything still waiting to be saved is written when the app is closed or sent to the background.
- A statement whose rows do not add up to the bank's balance column asks for a second confirmation before anything is added.
- Possible repeats are only matched when the bank references agree, or when neither side has one.
- The page carries a Content Security Policy that allows only the app's own files and the two exchange-rate services. (GitHub Pages cannot send headers, so the policy is set in the page itself.)

## Updating the app
The app lives in the GitHub repository `ashir-mansuri/expense-tracker`, shown on the web through GitHub Pages.

1. On github.com open the repository, then **Add file**, then **Upload files**.
2. Drag in the new or changed files (all files go in the one flat folder, with no subfolders). Keep the same file names; GitHub replaces the old ones. Do not type or edit a file name: GitHub treats `Store.js` and `store.js` as two different files, and the app only finds the all-lowercase names.
3. Tap **Commit changes**. Wait a minute or two for GitHub Pages to publish.
4. On the phone, open the app **twice** (close it fully between the two). The first open fetches the new files, the second shows them. The gear, then *About and privacy*, shows the version number.

## If something goes wrong

- **The app still shows the old version.** Close it completely (swipe it away) and open it again, twice. On Android you can also open the site in Chrome and pull down to refresh.
- **The box did not understand me.** Use fewer words, with one amount per entry and commas between entries. For a question, start with *how much*, or end with a question mark.
- **Something is hard to read on the glass.** The gear, then *Appearance*, and slide Glass to Tinted, or choose Solid.
- **Everything looks solid although iOS 27 is chosen.** *Reduce transparency* is on in your phone's accessibility settings.
- **A screen looks empty or does nothing, or the version looks wrong.** Check the file list on GitHub. Every file name must be exactly as in the table below, all lowercase. If one starts with a capital letter, open it, tap the pencil, correct the name at the top and commit.
- **My entries disappeared.** First check you are in the same place you used before. On iPhone, Safari and the home-screen app do not share data. Then restore your latest backup.
- **No "Install app" in Chrome.** Look for *Add to home screen*. Make sure the page has fully loaded, and that you are in Chrome rather than inside another app's built-in browser.
- **The file will not import.** Use the Excel or CSV version of the statement from your bank. A PDF that is a photo of a page cannot be read.
- **I forgot the passphrase or the backup password.** It cannot be recovered. That is what keeps the data private.

## Files and credits
Everything sits in one flat folder, so it can be uploaded to GitHub with *Add file, Upload files*.

| File | What it is |
| --- | --- |
| `index.html`, `app.js`, `app.css` | The app and its look |
| `entry.js`, `quick.js`, `ask.js` | The box on Month: `quick.js` reads what you want to add, `ask.js` answers questions, `entry.js` shows both |
| `brain.js`, `brain-model.js`, `think.js` | The small AI: `brain.js` runs the network, `brain-model.js` is what it has learned, `think.js` answers why, where to cut, month end, plans and habits |
| `analytics.js`, `insight.js`, `insightui.js`, `charts.js` | The figures, and the Insights screens |
| `nav.js`, `motion.js`, `glass.js` | Getting around, springs and gestures, and the glass lens |
| `store.js`, `schema.js`, `vault.js` | Saving, checking backups, passphrase lock |
| `importui.js`, `statement.js`, `reader.js`, `xlsx.js` | Bank statement import |
| `owed.js`, `categorize.js`, `rates.js`, `receipts.js`, `sheets.js` | Who owes me, categories, exchange rates, receipt photos, old Excel files |
| `icons.js`, `catstyle.js` | Icons (Phosphor), and the colour and icon of each category |
| `prepaint.js` | Sets the colours before the first paint so there is no flash |
| `sw.js` | Lets the app work without internet. Its version is `et-v22`; raise it whenever any file changes so phones pick up the new copy |
| `manifest.webmanifest`, `icon-*.png`, `apple-touch-icon.png` | What the phone needs to install it |
| `inter-*.woff`, `inter-license.txt` | Inter, the one font of the app |
| `readme-*.png` | The pictures in this file |
| `pdf.min.mjs`, `pdf.worker.min.mjs` | pdf.js, used only to read text PDFs on the phone |
| `package.json`, `package-lock.json`, `oxlint.config.ts`, `.gitignore` | Only for checking the code on a computer (`npm install`, then `npm run lint`, using Cloudflare's Oxlint rules). The app does not use them |

Credits: pdf.js 6.2.108 by Mozilla (Apache License 2.0, https://github.com/mozilla/pdf.js). Inter by The Inter Project Authors (SIL Open Font License 1.1, see `inter-license.txt`). Icons from Phosphor (MIT License, https://phosphoricons.com). Everything else is original to this project.

Version 6.1.0 (web). A small AI on the phone that understands English and Gujarati typed in English letters, follows on from your last question, explains and advises, and learns from what you correct.

Version 6.0.0 (web). A new design, new Insights, and a box that answers questions; your saved entries stay as they are.
- **Design:** four sections (Month, Activity, Insights, Plan), an iOS 27 glass theme that is on by default, a Solid theme, light and dark, and six colours.
- **Insights:** this month against your usual, what stands out, how money flows, a page for each category, price rises in repeating payments, and *What if you spent less*.
- **The box:** ask questions, repeat, move, budget and plan by typing, with every part of an entry one tap away.
- **29 fixes** in how amounts, statements, backups, accounts, repeating payments, debts and goals are counted. Among them: `1,200` is read as twelve hundred everywhere, two goals no longer count the same money, a deleted account keeps the other account's balance right, and a paused repeat does not add the months it was paused.
- No longer used, and safe to delete from the repository: `geist-*`, `nunito-*`, `display-*`, `jetbrains-mono-*` and `readme-obsidian.png`.

Version 5.0.0 (web). A new design system and six themes, with glass over any of them.

Version 4.0.0 (web). A floating bottom bar, a + button with shortcuts, swipe back from anywhere, and Insights in three pages.

Version 3.7.0 (web). One design for all looks, one colour and icon per category, a sidebar on computers.

Version 3.6.1 (web). The goal planner.
