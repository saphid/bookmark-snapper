# Bookmark Snapper

**Every X bookmark, captured forever.** A Chrome extension and a small local app
that screenshot a tweet the moment you, or a friend, bookmark it on X.

**Website:** https://saphid.github.io/bookmark-snapper/ ·
**Download the extension:** [bookmark-snapper-extension.zip](https://github.com/saphid/bookmark-snapper/releases/latest/download/bookmark-snapper-extension.zip)

![The Bookmark Snapper gallery](docs/assets/app-light.jpg)

Tweets get edited, deleted and locked. Snapper keeps a picture of each one you
meant to come back to, in a gallery you can filter by person.

- **Instant.** Captured when you tap Bookmark, before the tweet can change.
- **Friends too.** Each friend installs the extension and picks a name.
- **Phone bookmarks.** Paste a tweet link into the gallery to capture it.
- **Private.** Screenshots are PNG files on your own computer. Nothing is uploaded.
- **No sign-in.** No X login, developer account or API key.

## Quick start

You need [Node.js 22.2 or newer](https://nodejs.org/) and Google Chrome.

```sh
git clone https://github.com/saphid/bookmark-snapper
cd bookmark-snapper
npm install
npm start                # then open http://127.0.0.1:7787
```

Then add the extension:

1. [Download the extension](https://github.com/saphid/bookmark-snapper/releases/latest/download/bookmark-snapper-extension.zip)
   and unzip it. You can also use the `extension/` folder, or the **Download
   extension** button in your gallery.
2. Open `chrome://extensions`, turn on **Developer mode**, click **Load unpacked**
   and pick the folder.
3. Open the extension's **Options**, type your name and click Save.
4. Bookmark a tweet on x.com. It appears in your gallery a few seconds later.
   Clicking the extension's toolbar icon opens the gallery.

## How it works

X keeps bookmarks private, so nobody's bookmarks can be read without their
consent. The extension watches for clicks on X's Bookmark button and sends the
tweet's ID to the Snapper app. The app opens the tweet's public embed
(`platform.twitter.com/embed/Tweet.html`) in headless Chrome, using
`playwright-core` and your installed Chrome, and saves a screenshot.

Data is written to `./data/bookmarks.jsonl` and `./data/shots/*.png`.
Captures still pending when the app stops are retried on the next start.

| env var         | default     | purpose                                  |
| --------------- | ----------- | ---------------------------------------- |
| `PORT`          | `7787`      | listen port                              |
| `HOST`          | `127.0.0.1` | set `0.0.0.0` to accept other machines   |
| `SNAPPER_TOKEN` | (none)      | password the extension and gallery need  |
| `SNAPPER_DATA`  | `./data`    | storage directory                        |

## Sharing with friends on other computers

Make your Snapper reachable from their computers, for example with
[Tailscale Serve](https://tailscale.com/kb/1312/serve), and start it with a
password: `SNAPPER_TOKEN=pick-something npm start`.

Each friend enters your address and the password in the extension's Options.
When they save an address that isn't on their own computer, Chrome asks them to
allow access to that one site. With a password set, bookmarks, screenshots and
the API need it. The gallery asks for it once, and a cookie remembers it.

## Limits

- Bookmarks are caught automatically only in desktop Chrome with the extension.
  For phone bookmarks, paste the tweet link into the gallery.
- Deleted, protected and age-restricted tweets can't be shown by the public
  embed. They show as "Couldn't capture", with a **Try again** button.
- If X changes its `data-testid="bookmark"` button, `extension/content.js` needs
  updating.

## API

- `POST /api/bookmark` `{tweetId, user, url?}` → `202` (queued) or `200 {duplicate:true}`
- `GET /api/bookmarks` returns every record as JSON.
- `GET /extension.zip` downloads the extension. `GET /api/info` returns `{tokenRequired}`.
  These and `/` are public because they hold no bookmark data.

## Project layout

- `extension/`: the Chrome extension (Manifest V3)
- `server.mjs`: the local app that takes screenshots and serves the gallery
- `public/index.html`: the gallery
- `docs/`: the GitHub Pages website

Not affiliated with X Corp. MIT licensed.
