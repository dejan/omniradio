# Omni Radio — dial UI (PoC)

A next-gen UI concept for [Omni Radio](https://omniradio.app): the station picker is a
radial dial. Each segment is a preset station, its country sits outside the ring, and the
bars around it are the spectrum of what's playing.

```sh
bun omniradio/serve.ts   # http://localhost:5555
```

It's all client-side: `serve.ts` only serves the files (transpiling `nowplaying.ts` on the
way out), so any static host works once that file is built to JS.

- **Stations**: `stations.json` is copied from `omniradio/www/src/listen/` (generated from
  the app's `catalog.rs`), less the 52 stations whose track info a page can't read.
- **Presets**: the dial always has five, and the station that's on is always one of them:
  Radio Paradise, SomaFM Groove Salad, Jazz24, FM4 and KINK to begin with. A station
  picked in the station browser takes the place of the preset that's on; one that's on
  another preset swaps places with it. Presets, volume and the last five songs heard are
  kept in localStorage.
- **Spectrum**: stations that allow cross-origin reads play through a Web Audio analyser,
  so the bars are the real audio (lows in the middle of the segment, highs at its edges).
  The rest play through a plain `<audio>` element the page can't read, with a simulated
  spectrum.
- **Track info**: read in the page by `nowplaying.ts`, every 10 s for the station playing
  (each new title goes under "Recently played") and every 20 s for the presets. The app
  reads every station's ICY metadata, but a page can only read servers that allow it
  cross-origin, so each station uses the first source that works: its broadcaster's or
  host's now-playing API (Triton, SomaFM, laut.fm, Radiojar, Centova Cast, Qmusic/JOE,
  LISTEN.moe, Sveriges Radio), the stream's ICY metadata, Icecast's `status-json.xsl`, or
  Shoutcast's stats as JSONP. Stations none of these worked for were dropped from the
  catalog; one that stops working shows "no track info". `omni.np.methodOf(url)` in the
  console says which source a station uses.
  Hovering another preset previews what it's playing, and titles you hear are listed with
  Spotify/YouTube search links. The page sends no Referer, which SomaFM's streams refuse
  from other sites.
- **Themes**: Prism, Graphite, Paper, Amber, Phosphor and Midnight, picked from the list
  at the bottom right. Until one is picked it's Prism. Each theme is a few CSS variables (`--bg`, `--panel`, `--ink`,
  `--accent`); the dial reads them back and mixes its greys from them, and the station
  that's on is drawn in the accent.
- **Keys**: space play/stop, ←/→ or scroll to tune, ↑/↓ volume, 1–5 presets, p panel, s (shift-s back) steps through the
  spectrum's looks: Bars, Bars ring, Dots and Dots ring. The rings spread the spectrum of what's on around the whole dial (lows at its preset, highs
  opposite) instead of only across its preset.
- **App**: it's a PWA, so it can be installed from the browser (Add to Home Screen on iOS).
  `manifest.webmanifest` and the icons in `icons/` describe it, and `sw.js` caches the page,
  catalog and icons so the app opens offline (the streams still need a connection); it fetches
  from the network first, so changes show up on the next load. The title bar follows the theme.
