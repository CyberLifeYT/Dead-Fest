# Hosting Dead-Fest's website

There are two ways to host the site. Both serve the same site against the same Firebase.

- **Netlify (recommended):** free, always on, `https://` (so phone notifications and "install as
  app" work), nothing to keep plugged in. See [Netlify](#netlify) below.
- **Your own phone in Termux:** the rest of this page.

## Netlify

1. In Netlify: **Add new site → Import an existing project → GitHub**, and pick the `Dead-Fest`
   repository and the branch to publish.
2. Leave **Base directory**, **Build command** and **Publish directory** empty: the repository's
   `netlify.toml` sets them (base `web`, `npm run build`, publish `dist`). Deploy.
3. In the [Firebase console](https://console.firebase.google.com/) (project `dead-fest-b4fc2`),
   **Authentication → Settings → Authorized domains**: add the Netlify address (for example
   `dead-fest.netlify.app`, and your own domain if you add one). Email sign-in links need this.
   If the API key is restricted to certain websites in Google Cloud, add the address there too.
4. Optional: in Netlify, **Site configuration → Environment variables**, set `THEGAMESDB_KEY` to use
   your own TheGamesDB key for game requests (the app's key is used otherwise).

What runs where on Netlify:

| Part | Netlify feature |
|---|---|
| The site (`public/` + `shared/`, built into `dist/` by `tools/build-netlify.mjs`) | Static hosting |
| Game lookup, the "seen" log, admin IP/device bans (`/api/*`) | A Function (`netlify/functions/api.mjs`) |
| Device cookie and blocking banned IPs/devices before a page loads | An Edge Function (`netlify/edge-functions/guard.mjs`) |
| The ban list and the "seen" log | Netlify Blobs (store `deadfest-guard`) |

The phone and Netlify keep separate ban lists and "seen" logs. Account bans live in Firebase, so
they work on both (and in the Android app) once `firestore.rules` is deployed.

# Run Dead-Fest's website from your phone

The web version of Dead-Fest is the same game as the Android app: **same accounts, same coins and
deaths, live**. Survivors sign in with their usual email and password, and Android and web players
play together. One Android phone serves the website to everyone's browser; the game data stays in
the app's Firebase, so the phone holds nothing that can be lost.

You need an Android phone that can stay plugged in (an old one is fine), with internet, and about
15 minutes.

## 1. Install three free apps on the server phone

Get Termux and Termux:Boot from **F-Droid** (f-droid.org) or their GitHub releases, not the Play
Store version of Termux.

1. **Termux**: runs the website.
2. **Termux:Boot**: starts it again after a restart. **Open it once**, then close it.
3. **Tailscale** (Play Store): lets friends outside your house reach it. See step 3.

In Android **Settings → Apps → Termux → Battery**, choose **Unrestricted**, and the same for
Termux:Boot. On Xiaomi, Huawei, Oppo or Samsung, also allow Termux in "auto-start" or "sleeping apps".

## 2. Install Dead-Fest (one command)

Open Termux and run:

```
pkg install -y git && git clone https://github.com/CyberLifeYT/Dead-Fest.git ~/Dead-Fest && bash ~/Dead-Fest/web/termux/install.sh
```

When it finishes, it shows the address, for example `http://192.168.1.50:8787`. It runs by itself
from then on and restarts if it ever stops.

## 3. Let survivors in

- **Same Wi-Fi:** open the address `deadfest address` shows.
- **Friends anywhere (Tailscale, free and private):**
  1. Sign in to Tailscale on the server phone.
  2. At login.tailscale.com → **Machines**, **Share** the phone, or **Invite** your friends.
  3. Each friend installs Tailscale and opens `http://<the phone's Tailscale name>:8787`.
- **A public link with nothing to install (optional):**
  1. Run `pkg install cloudflared`.
  2. Run `cloudflared tunnel --url http://localhost:8787`.
  3. Share the `https://` link it prints. It changes each time unless you set up your own domain.

Everyone signs in with **their Dead-Fest app email and password**, or with the **Email link**
tab: Firebase emails a one-time sign-in link, so no password is needed. **Forgot password?**
emails a reset link, and **Create a survivor** makes a new account. Admins can also make an
account for someone under **Admin → Players → Add a survivor**. In the browser, **Add to Home
screen** gives them an icon.

**One-time Firebase setup for email links** (in the [Firebase console](https://console.firebase.google.com/), project `dead-fest-b4fc2`):

1. **Authentication → Sign-in method → Email/Password:** turn on **Email link (passwordless sign-in)**.
2. **Authentication → Settings → Authorized domains:** add each address people open the site at
   (your Tailscale name, the Cloudflare `trycloudflare.com` host, or your own domain).
   `localhost` is there already.

Until both are done, the Email link tab says which step is missing. Password sign-in and reset
emails work without them.

Firebase pauses password sign-in on an account after several wrong passwords in a row. That's
Firebase's own protection, and it can't be switched off from the site. The sign-in screen offers
an email link or a password reset instead, so nobody has to sit and wait.

**Bans:** admins can ban or delete an account from that player's page under **Admin → Players**,
and block IP addresses or devices under **Admin → Bans**. Account bans need the updated
`firestore.rules` deployed (`firebase deploy --only firestore:rules`). IP and device blocks only
stop the website loading, not the Android app. The details are in [`docs/WEB.md`](../docs/WEB.md).

## 4. Everyday commands (in Termux)

| Command | What it does |
|---|---|
| `deadfest status` | Is it running and answering? |
| `deadfest address` | The address to open |
| `deadfest logs` | The latest server log |
| `deadfest restart` | Restart it |
| `deadfest update` | Get the newest version and restart |
| `deadfest backup` | Save a full copy of the game data. It asks for an admin login and saves to Internal storage → DeadFest → backups. |

## 5. Cheap phones and weak signals

Each survivor's **Settings → Performance** has two switches. Both switch on by themselves on
low-memory phones and slow connections.

- **Performance Mode:**
  - no animations or blur;
  - countdowns once a minute;
  - checks for news every 30 seconds instead of staying connected.
- **Data saver:**
  - smaller lists, thumbnails only, no videos;
  - checks every 60 seconds.

## Troubleshooting

- **Can't reach the site:**
  - the server phone must be on and on the same Wi-Fi (or Tailscale);
  - run `deadfest status`;
  - check Termux's battery setting is **Unrestricted**.
- **It stopped after a reboot:** open Termux:Boot once, then reboot again.
- **"Permission denied" when doing something:** the Firestore rules in the Firebase console must be
  the ones from this repo (`firestore.rules`).
