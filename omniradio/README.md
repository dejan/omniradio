# Omni Radio — dial UI (PoC)

A next-gen UI concept for [Omni Radio](https://omniradio.app): the station picker is a
radial dial. Each segment is a preset station, its country sits outside the ring, and the
bars around it are the spectrum of what's playing.

```sh
cargo run --release      # in omniradio/api — the now-playing service on :8787
bun omniradio/serve.ts   # http://localhost:5555, forwards /api/ to it
```

- **Stations**: `stations.json` is copied from `omniradio/www/src/listen/` (generated from
  the app's `catalog.rs`). The dial starts with the web player's five default favorites;
  ★ in the station browser puts up to 8 on it.
- **Spectrum**: stations that allow cross-origin reads play through a Web Audio analyser,
  so the bars are the real audio (lows in the middle of the segment, highs at its edges).
  The rest play through a plain `<audio>` element the page can't read, with a simulated
  spectrum. A station that isn't a preset plays across the whole ring.
- **Track info**: every station's title from `/api/now-playing`, every 15 s. Hovering
  another preset previews what it's playing; titles you hear are kept under "Recently
  played", with Spotify/YouTube search links.
- **Keys**: space play/stop, ←/→ or scroll to tune, ↑/↓ volume, 1–8 presets, f adds or
  removes the current station, s opens the station browser.
