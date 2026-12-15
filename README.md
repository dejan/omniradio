<p align="center">
  <img src="omniradio/icons/icon-192.png" width="96" alt="Omni Radio icon">
</p>

<h1 align="center">Omni Radio</h1>

<p align="center">
  Internet radio on a dial: stations from around the world, with what's playing on each.<br>
  <a href="https://omniradio.app"><b>Listen at omniradio.app</b></a>
</p>

<p align="center">
  <a href="media/omni-radio-ad.mp4"><img src="media/omni-radio-ad.gif" width="300" alt="Omni Radio ad: the dial builds itself, tunes from station to station and ends on omniradio.app"></a><br>
  <sub><a href="media/omni-radio-ad.mp4">Watch the ad with sound</a></sub>
</p>

Remember turning a radio dial until something good came on? This is that,
for radio stations from all over the world. Keep your five favourites on the
dial and flick between them. When a song grabs you, it's already in your list,
so you can look it up later. It runs in any browser and installs like an app,
and there's nothing to sign up for.

## Highlights

- **A radio dial.** Your five favourite stations sit around the dial as
  presets. Turn it with the arrow keys, a scroll or a swipe, or press 1–5 to
  jump straight to one.
- **Stations from around the world.** About 140 stations from 39 countries,
  from Radio Paradise and SomaFM to FM4, KINK and Jazz24. Search for one and
  it takes the place of the preset that's on.
- **See what's playing.** The dial shows the artist and song on the station
  you're listening to. Hover another preset to see what's on there without
  switching.
- **Never lose a song.** Every song you hear goes into **Recently played**,
  with Spotify and YouTube links and a copy button, so you can find it later.
- **An app of its own.** Install it from your browser (or **Add to Home
  Screen** on iPhone and iPad) and it opens in its own window, even offline.
  The streams still need a connection.

<p align="center">
  <img src="media/app.png" width="420" alt="Omni Radio installed as an app, playing 99 Luftballons by Nena on Radio Paradise, with recently played songs below the dial">
</p>

## Themes

Ten of them, picked from the button at the top right.

<table>
  <tr><td align="center"><img src="media/themes/cobalt.png" width="150" alt="Omni Radio in the Cobalt theme"><br><sub>Cobalt</sub></td><td align="center"><img src="media/themes/lemon.png" width="150" alt="Omni Radio in the Lemon theme"><br><sub>Lemon</sub></td><td align="center"><img src="media/themes/prism.png" width="150" alt="Omni Radio in the Prism theme"><br><sub>Prism</sub></td><td align="center"><img src="media/themes/graphite.png" width="150" alt="Omni Radio in the Graphite theme"><br><sub>Graphite</sub></td><td align="center"><img src="media/themes/noir.png" width="150" alt="Omni Radio in the Noir theme"><br><sub>Noir</sub></td></tr>
  <tr><td align="center"><img src="media/themes/amber.png" width="150" alt="Omni Radio in the Amber theme"><br><sub>Amber</sub></td><td align="center"><img src="media/themes/phosphor.png" width="150" alt="Omni Radio in the Phosphor theme"><br><sub>Phosphor</sub></td><td align="center"><img src="media/themes/midnight.png" width="150" alt="Omni Radio in the Midnight theme"><br><sub>Midnight</sub></td><td align="center"><img src="media/themes/paper.png" width="150" alt="Omni Radio in the Paper theme"><br><sub>Paper</sub></td><td align="center"><img src="media/themes/sage.png" width="150" alt="Omni Radio in the Sage theme"><br><sub>Sage</sub></td></tr>
</table>

## Get started

1. Open [omniradio.app](https://omniradio.app).
2. Press **space**, or tap the middle of the dial, to start playing.
3. Turn the dial to another station, or open the station list below it and
   search for one.

To install it, use your browser's **Install** button in the address bar, or
**Share → Add to Home Screen** on iPhone and iPad.

## Keys and gestures

| Do this | Keyboard | Touch |
| --- | --- | --- |
| Play or stop | <kbd>space</kbd> | tap the middle |
| Change station | <kbd>←</kbd> <kbd>→</kbd> or scroll | swipe sideways or tap a station |
| Jump to a preset | <kbd>1</kbd>–<kbd>5</kbd> | tap a station |
| Volume | <kbd>↑</kbd> <kbd>↓</kbd> | the speaker button |
| Show or hide the panel | <kbd>p</kbd> | the arrow at the bottom right |

Your presets, volume, theme and play time are kept in your browser, on your
device. There's no account and no server of ours storing anything.

## For developers

Omni Radio is a single page with no build step: `omniradio/serve.ts` serves
the files and transpiles `nowplaying.ts` on the way out. Run it with
[Bun](https://bun.sh):

```bash
git clone https://github.com/dejan/omniradio.git
cd omniradio
bun omniradio/serve.ts   # http://localhost:5555
```

Any static host works once `nowplaying.ts` is built to JS.

### How it works

- **Stations.** `omniradio/stations.json` comes from the main Omni Radio
  app's catalog (`catalog.rs`), less the stations whose track info a page
  can't read.
- **Track info.** `nowplaying.ts` checks every 10 s for the station that's on
  and every 20 s for the presets. A page can only read servers that allow
  cross-origin requests, so each station uses the first source that works:
  its broadcaster's now-playing API (Triton, SomaFM, laut.fm, Radiojar,
  Centova Cast, Qmusic/JOE, LISTEN.moe, Sveriges Radio), the stream's ICY
  metadata, Icecast's `status-json.xsl`, or Shoutcast's stats as JSONP.
  Stations where none worked were left out. `omni.np.methodOf(url)` in the
  console shows which source a station uses. The page sends no Referer,
  because SomaFM's streams refuse other sites.
- **Spectrum.** Stations that allow cross-origin reads play through a Web
  Audio analyser, so the bars are the real audio. The rest play through a
  plain `<audio>` element with a simulated spectrum.
- **Presets.** There are always five, and the station that's on is always one
  of them. A station picked from the list replaces the preset that's on, and
  one that's already a preset swaps places with it. Presets, volume and the
  last songs heard are kept in localStorage, and play time per stream URL is
  kept under `omniradio.plays`.
- **Themes.** Each theme is a few CSS variables (`--bg`, `--panel`, `--ink`,
  `--accent`). The dial reads them back and mixes its greys from them, and the
  station that's on is drawn in the accent colour.
- **App.** `manifest.webmanifest` and `icons/` describe the PWA, and `sw.js`
  caches the page, catalog and icons. It fetches from the network first, so
  changes show up on the next load.
- **Social card.** Links to the site unfurl with `og.png`, drawn by
  `social/card.html`. Run `bun run card` to render it again with headless
  Chrome.
- **The ad.** The middle of the ad is footage of the real app in Cobalt, filmed
  in headless Chrome at 9:16 with a stepped clock and stand-in streams and song
  titles; the bars are driven by the ad's own soundtrack. `media/omni-radio-ad.html` adds the intro, captions, keys and end
  card around it, and `renderWithApp(t, frame)` draws each frame for the video.
  Opened on its own, it plays a drawn version of the dial instead.

### Deploy

Pushes to `main` that change `omniradio/` run
`.github/workflows/deploy.yml`. It builds `omniradio/Dockerfile` (nginx
serving the files, with `nowplaying.ts` transpiled to JS under the same name),
pushes the image to GHCR and applies `omniradio/deploy/` to the cluster at
omniradio.app. The repo needs the `KUBE_CONFIG` and `GHCR_PULL_TOKEN`
secrets.

## Credits

- [cuelume](https://github.com/danielwh2/cuelume) by Daniel Belyi for the
  interface sounds (`omniradio/vendor/cuelume.js`, MIT, see
  `omniradio/vendor/cuelume.LICENSE`).
- Every station belongs to its broadcaster. Omni Radio only plays their public
  streams.

## License

Copyright © 2026 [Dejan Simic](https://github.com/dejan).

Omni Radio is free software, licensed under the
[GNU Affero General Public License v3.0 or later](LICENSE). You may use,
study, share and change it, but if you run a modified version on a server,
you must offer its source to the people using it.
