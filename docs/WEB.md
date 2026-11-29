# Dead-Fest Web: decisions and design

The web version of Dead-Fest lives in `web/`. It's a full port of the Android app (v2.1.3) without the
Wheel of Fate, served from one Android phone running Termux. The owner's setup guide is
[`web/HOSTING.md`](../web/HOSTING.md).

## Decision 1: same Firebase, same data and accounts as the Android app

The web version reads and writes **the Android app's own Firebase project**. It uses the same
accounts (one email and password for both), the same coins, deaths, levels, titles, seasons,
gallery and chat, live. Android and web players are in one game at once, so there's nothing to move.

The owner chose this over a separate database on the phone. The trade-offs, as recorded:

- **No migration.** Everything is shared, live, from day one.
- **The economy works like the app's.** Each player's browser runs the same Firestore transactions as
  the app, and the security rules check them. A separate server could have been the sole authority;
  sharing the database means keeping the app's model.
- **It needs internet** (the data lives at Google), like the app.
- **The phone serves the site only.** It hands every survivor's browser the pages; it holds no game
  data.

Every write is the app's own write (`FirebaseRepository.kt`, orchestrated like `MainViewModel.kt`):
the same fields, the same transactions, the same feed lines, alerts and achievements. So the
existing `firestore.rules` accept them unchanged, and an Android player sees exactly what a web
player did. This is proven against the real rules in the emulator (`npm run test:emulator`).

## Decision 2: survivors reach it over the LAN plus Tailscale

- **Same Wi-Fi:** `http://<phone-ip>:8787`.
- **Friends anywhere:** Tailscale (free, private, nothing exposed to the internet).
- **Optional:** a Cloudflare Tunnel for a public `https://` link with nothing to install.

A public domain pointing at the phone was rejected: it needs router port-forwarding, and mobile
networks usually block incoming connections (CGNAT). The steps are in
[`web/HOSTING.md`](../web/HOSTING.md).

## No Wheel of Fate, on shared accounts

The Android app still has the Wheel, so the web version must leave the app's data valid while never
showing or using the Wheel itself.

| Wheel dependency | Web version |
|---|---|
| Wheel screen, spin animation, wheel items, the admin **Wheel** module | **Not in the web version.** It never reads `wheelItems` or `wheelEnabled`. |
| **Penalty spins on death** (Forced Spin Protocol) | **A web death never adds a spin**: it's the app's death transaction with the protocol switch off. Spins already on an account are left as they are. |
| **Forced Spin Protocol switch** | In the admin **Global** module as **"Android app adds death penalties"**. Switching it off makes the Android app stop adding them too, so both apps play by the same rules. |
| **Bankruptcy Level 2 escape** ("clear every penalty spin and have coins") | The app's rule, unchanged. With no spins (the web never adds any) it ends as soon as the balance is above 0. Spins left over from the app are cleared by an admin: **Clear penalties** on the player, or **Clear them for everyone** in Global. The survivor sees a plain explanation instead of a Wheel. |
| **Lucky Coin** ("doubles your next Wheel win") | Doubles your next **scratch card coin win** on the web, then is used up. |
| **Lucky Strike** / **Jackpot** achievements | Same ids. On the web they're earned from scratch cards. |
| **"Spin the Wheel 10 / 25 times"** weekly challenges | The web draws the app's exact four challenges for the week, using a port of Kotlin's random generator, checked against the app for 159 weeks. It shows them without the Wheel one, so a web player sees three that week. Progress and claims are shared with the app. |
| Spin XP settings, the "spins" in the live ticker setting, the Field Manual's Wheel text | Not shown on the web. |
| Team Progress and dashboard **Spins due** | Replaced by **Bankrupt** counts. |

## What's better than the Android app

- **Performance Mode** (Settings, or automatic on phones with 2 GB of memory or less, or 2 CPU cores
  or fewer):
  - no animations, transitions, blur, glows or ambient background;
  - countdowns update once a minute;
  - **no live listeners**: the data is read every 30 s instead, and only what the open screen needs.
- **Data saver** (automatic when the browser reports a slow or metered connection):
  - the chat and feed are shorter, and the gallery shows fewer pictures;
  - full pictures only when tapped;
  - no cover art or videos;
  - reads every 60 s.
- **Fewer reads always:** live mode listens only to what's on screen, plus survivors, settings,
  your alerts and the newest chat line.
- **Settings the app doesn't have:**
  - per-kind notifications;
  - theme, density, text size and a 24-hour clock;
  - reduce motion;
  - data saver;
  - how often to check for updates (live, 15 s, 30 s, 1 min, 5 min or manual);
  - per-screen toggles.

  Every setting has a sensible default.
- **Responsive** from a 320 px phone to a desktop monitor.
- **The same design:** ember on ink, the skull, the five themes, and the fixed semantic colours
  (amber = currency, green = success).

## Removing and banning people

| Admin action | Where it's enforced | Reaches the Android app? | How someone gets around it |
|---|---|---|---|
| **Ban account** | Firestore rules: a `bans/{uid}` document makes every rule treat them as signed out | Yes | A new email address and a new account |
| **Delete account** | Deletes the profile (coins, deaths, progress) and frees the handle. "Also ban" is on by default | Yes, with the ban | Without a ban, signing in again starts them over |
| **Block IP** | The phone server refuses to serve the site to that address | No | Another network (mobile data, a VPN) |
| **Block device** | The phone server refuses a browser's device cookie | No | Clearing cookies or another browser |

- The **sign-in itself** (the Firebase Authentication account) can only be deleted from the
  Firebase console (Authentication → Users) or with a server holding an admin key. Putting an admin
  key on the phone would hand it full control of the project, so it isn't done. A ban makes the
  sign-in useless anyway.
- The phone server learns each survivor's address and device when they sign in on the website
  (`POST /api/seen`, proven with their Firebase ID token). It keeps the last 12 per survivor in
  `web/data/guard.json`, along with the blocks. Admins see it under **Admin → Bans**. Behind the
  Cloudflare tunnel the real address comes from `CF-Connecting-IP`. Proxy headers are trusted only
  from the phone itself.
- An admin can't ban themselves, and can't block their own address or device, or the phone.
- **Admin → Sessions** and each player's **Devices & IPs** tab come from the same log. For each
  sign-in on the website, the server records:
  - the device type (phone, tablet, PC, console, TV), OS and browser, worked out from the user agent;
  - the page they're on, screen size, language, time zone and connection type;
  - whether the site is installed as an app.

  The browser sends a check-in on sign-in, on page changes (at most every 20 s) and every 2 minutes
  while the tab is visible. Values are trimmed and checked by the server, and only ever displayed.
  Accounts seen from the same browser or the same IP are flagged as possible other accounts. The
  Field Manual tells players what admins can see.
- **Admin → Players → a player:** an Activity tab (their feed lines and deaths by sector), an Edit
  tab (display name, title, bio, level, XP, streak, insulation tier, Shield, Lucky Coin, Insurance,
  ration upgrade), and Message (lands in their Alerts on the web and in the app). The player list
  filters, sorts, searches by IP and exports a CSV.
- **Account bans need the updated `firestore.rules` deployed.** Until then, banning shows
  "permission denied", and IP and device blocks still work.

## Known limits

- **The economy is as trustworthy as the app's.** Clients run the transactions; the rules allow it.
  The rules also let any signed-in player change other players' **coins**. That's how the Mutual
  Survival Reward pays everyone, and it's the same for the Android app. Closing it needs the
  economy on a server (Cloud Functions, which need the paid Blaze plan) or a redesign of the
  reward. That's a decision for the owner.
- **Phone notifications** (outside the browser) need an `https://` address, so they work over a
  Cloudflare Tunnel. Over the home Wi-Fi or Tailscale (`http://`), notifications show inside the
  site.
- **Death evidence** is viewed and moderated on the web exactly as in the app. The Xbox Death
  Detector keeps uploading to the same Firebase, so nothing changes for it.
