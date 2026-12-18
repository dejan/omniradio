# Omni Radio

[Stylish internet radio](https://dejan.github.io/omniradio/) delivered as PWA (installable on your desktop). It's completely free without any ads and without tracking.

<p align="center"><img src="media/omni-radio.gif" width="240" alt="Omni Radio tuning through its five presets with the spectrum bars jumping, the recently played list filling up, then switching between the Lemon, Prism, Noir and Paper themes"></p>

## Features

- **Stations.** About 140 stations from 39 countries, searchable by name. The
  list can be sorted A–Z or by how long you've listened to each one.
- **Now playing.** Artist and title for the station that's on and for the
  other presets, read from the stations every 10–20 seconds.
- **Recently played.** The songs you've heard, with the time and station, and
  links to search for each one on Spotify or YouTube or copy its title.
- **Install.** It's a PWA, so it can be installed from the browser (or added
  to the Home Screen on iPhone and iPad).
- **Local only.** Presets, volume, theme, history and play time are stored in
  the browser. There's no account.

## Themes

<table>
  <tr><td align="center"><img src="media/themes/cobalt.png" width="150" alt="Omni Radio in the Cobalt theme"><br><sub>Cobalt</sub></td><td align="center"><img src="media/themes/lemon.png" width="150" alt="Omni Radio in the Lemon theme"><br><sub>Lemon</sub></td><td align="center"><img src="media/themes/prism.png" width="150" alt="Omni Radio in the Prism theme"><br><sub>Prism</sub></td><td align="center"><img src="media/themes/graphite.png" width="150" alt="Omni Radio in the Graphite theme"><br><sub>Graphite</sub></td><td align="center"><img src="media/themes/noir.png" width="150" alt="Omni Radio in the Noir theme"><br><sub>Noir</sub></td></tr>
  <tr><td align="center"><img src="media/themes/amber.png" width="150" alt="Omni Radio in the Amber theme"><br><sub>Amber</sub></td><td align="center"><img src="media/themes/phosphor.png" width="150" alt="Omni Radio in the Phosphor theme"><br><sub>Phosphor</sub></td><td align="center"><img src="media/themes/midnight.png" width="150" alt="Omni Radio in the Midnight theme"><br><sub>Midnight</sub></td><td align="center"><img src="media/themes/paper.png" width="150" alt="Omni Radio in the Paper theme"><br><sub>Paper</sub></td><td align="center"><img src="media/themes/sage.png" width="150" alt="Omni Radio in the Sage theme"><br><sub>Sage</sub></td></tr>
</table>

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
- **Reconnecting.** A station that was playing and drops (an error, the
  stream ending, or 15 s stuck buffering) is tuned in again after 1, 3, 8
  and 20 s, and right away when the browser comes back online. A station
  that never started shows "no signal" straight away.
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

### Deploy

Pushes to `main` that change `omniradio/` run `.github/workflows/pages.yml`,
which publishes the site to GitHub Pages. It builds `nowplaying.ts` to
`nowplaying.js` (Pages would serve a `.ts` file as video, which a browser won't
load as a module) and points `index.html` and `sw.js` at it. Every path in the
page is relative, so it works at `dejan.github.io/omniradio/` and at the root
of the custom domain set under **Settings › Pages**.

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
