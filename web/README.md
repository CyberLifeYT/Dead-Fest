# Dead-Fest Web

The Dead-Fest game as a website, sharing the Android app's Firebase: the same accounts and data,
played live alongside the app. There's no Wheel of Fate. One Android phone in Termux serves the site.

- **Hosting it:** [HOSTING.md](HOSTING.md)
- **Decisions and what replaced the Wheel:** [`docs/WEB.md`](../docs/WEB.md)

| Path | What it is |
|---|---|
| `shared/` | The game rules: the economy, the catalogue (shop, scratch prizes, achievements, the app's weekly challenge draw) and death evidence moderation. Ported from the Android domain code. |
| `public/js/fb.js` | The data layer: the app's own Firestore transactions and writes (`FirebaseRepository.kt` + `MainViewModel.kt`), so the existing security rules accept them. |
| `public/` | The site: plain ES modules, no build step, with the vendored Firebase SDK. The admin console only loads for admins. |
| `server/` | The phone's tiny static server (`node:http`), and the API logic shared with Netlify (`guard-core.js`, `netlify-api.js`, `netlify-edge.js`). |
| `netlify/` | Netlify's Function and Edge Function wrappers. The build is `npm run build` (into `dist/`); see `../netlify.toml`. |
| `termux/` | The phone side: the installer, the `deadfest` command and the boot script. |
| `tools/export-firestore.mjs` | A full backup of the Firebase data (`deadfest backup`). |

```
npm start               # http://localhost:8787  (add ?emulator to use the local Firebase emulators)
npm test                # unit tests: the Android economy suite ported, weekly draw parity, hosting
npm run test:emulator   # every web action against the Firestore + Auth emulators with the real rules
```
