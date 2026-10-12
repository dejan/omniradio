// Song titles straight from the stations, in the browser — no now-playing service.
//
// The app (audio/icy.rs) reads every station's ICY metadata, but a web page can only
// read servers that allow it cross-origin, and asking for ICY takes an
// `Icy-MetaData` header, which makes the browser send a CORS preflight that most
// stream servers refuse. So each station gets the first of these that works:
//
//  1. Its broadcaster's or host's own now-playing API, where that has CORS
//     (`PROVIDERS`: Triton, SomaFM, laut.fm, Radiojar, Centova Cast, Qmusic/JOE,
//     LISTEN.moe's WebSocket, Sveriges Radio).
//  2. ICY in-band metadata, as the app reads it: `icy-metaint` audio bytes, then a
//     length byte and a `StreamTitle='…';` block, then disconnect. Where the server
//     allows the header but hides `icy-metaint`, the title is found by scanning for
//     it. A redirecting URL is first resolved with a plain request, as browsers
//     don't follow redirects with a preflight.
//  3. Icecast's /status-json.xsl, matched to the stream's mount.
//  4. Shoutcast v2's /stats as JSONP (it takes a `callback`), which loads as a
//     script and so needs no CORS. It runs in a sandboxed frame, so the server's
//     script can't reach the page.
//
// Stations whose servers allow none of these get no title.

const REFRESH_MS = 20_000;
/** The station being listened to is polled more often, so its title follows song changes closely. */
const REFRESH_PLAYING_MS = 10_000;
/** How long a station that gave nothing waits before its methods are tried again. */
const RETRY_NONE_MS = 10 * 60_000;
/** Fetches in flight at once; browsers allow 6 connections per host, and a playing station uses one. */
const CONCURRENCY = 3;
const TIMEOUT_MS = 10_000;

type Method =
  | { kind: "api"; provider: Provider; url: string }
  | { kind: "icy"; url: string }
  | { kind: "status"; url: string; mount: string }
  | { kind: "shoutcast"; url: string }
  | { kind: "none"; at: number };

export class NowPlaying {
  /** Song titles by stream URL. */
  readonly titles: Record<string, string> = {};
  private methods = new Map<string, Method>();
  private fetched = new Set<string>();
  private lastFetch = new Map<string, number>();
  private watched: string[] = [];
  private playing: string | undefined;
  private queue: string[] = [];
  private running = 0;

  constructor(private onChange: () => void) {
    setInterval(() => this.schedule(), 1000);
  }

  /**
   * Polls these stations right away and then every 20 s, and `playing` (if any)
   * every 10 s, ahead of the others.
   */
  watch(urls: string[], playing?: string) {
    this.playing = playing;
    this.watched = [...new Set(playing ? [playing, ...urls] : urls)];
    this.schedule();
  }

  /** Fetches a station again now, e.g. when tuning in, retrying it even if nothing worked before. */
  refresh(url: string) {
    this.lastFetch.delete(url);
    if (this.methods.get(url)?.kind === "none") this.methods.delete(url);
    this.schedule();
  }

  /** Whether a station has had a fetch finish, title or not. */
  isKnown(url: string) {
    return this.fetched.has(url);
  }

  /** How the station's title is read, for debugging: a provider's name, icy, status, shoutcast or none. */
  methodOf(url: string) {
    const method = this.methods.get(url);
    return method?.kind === "api" ? method.provider.name : method?.kind;
  }

  private schedule() {
    const now = Date.now();
    for (const url of this.watched) {
      if (this.queue.includes(url)) continue;
      const last = this.lastFetch.get(url);
      if (last !== undefined && now - last < (url === this.playing ? REFRESH_PLAYING_MS : REFRESH_MS)) continue;
      this.lastFetch.set(url, now);
      if (url === this.playing) this.queue.unshift(url); else this.queue.push(url);
    }
    while (this.running < CONCURRENCY && this.queue.length) {
      const url = this.queue.shift()!;
      this.running++;
      this.fetch(url)
        .catch(() => undefined)
        .then((title) => {
          this.running--;
          const changed = !this.fetched.has(url) || (title !== undefined && this.titles[url] !== title);
          this.fetched.add(url);
          if (title !== undefined) this.titles[url] = title;
          if (changed) this.onChange();
          this.schedule();
        });
    }
  }

  private async fetch(url: string): Promise<string | undefined> {
    const known = this.methods.get(url);
    if (known && known.kind !== "none") {
      const title = await run(known).catch(() => null);
      // null: the method stopped working (an expired redirect token, say); find another.
      if (title !== null) return title;
    } else if (known?.kind === "none" && Date.now() - known.at < RETRY_NONE_MS) {
      return undefined;
    }
    for await (const method of candidates(url)) {
      const title = await run(method).catch(() => null);
      if (title === null) continue;
      this.methods.set(url, method);
      return title;
    }
    // Keep a method that worked before: when everything fails at once, it's more
    // likely the network than the station.
    if (!known || known.kind === "none") this.methods.set(url, { kind: "none", at: Date.now() });
    return undefined;
  }
}

/** The ways to read a station's title, most direct first. */
async function* candidates(url: string): AsyncGenerator<Method> {
  const stream = new URL(url);
  for (const provider of PROVIDERS) {
    const api = provider.api(stream);
    if (api) yield { kind: "api", provider, url: api };
  }
  yield { kind: "icy", url };
  const landed = await resolveRedirect(url);
  if (landed && landed !== url) yield { kind: "icy", url: landed };
  const target = new URL(landed ?? url);
  yield { kind: "status", url: `${target.origin}/status-json.xsl`, mount: target.pathname };
  const sid = /sid=(\d+)/.exec(url)?.[1] ?? "1";
  yield { kind: "shoutcast", url: `${target.origin}/stats?json=1&sid=${sid}&callback=${JSONP_CALLBACK}` };
}

/**
 * The title from `method`: a string, undefined when it works but nothing is on
 * (between songs, or a station that never sends titles), or null/throws when it
 * doesn't work from here.
 */
async function run(method: Method): Promise<string | undefined | null> {
  switch (method.kind) {
    case "api": return method.provider.read(method.url);
    case "icy": return icyTitle(method.url);
    case "status": return statusTitle(method.url, method.mount);
    case "shoutcast": {
      const stats = await jsonp(method.url);
      return typeof stats?.songtitle === "string" ? stats.songtitle.trim() || undefined : null;
    }
    case "none": return undefined;
  }
}

// --- Now-playing APIs ------------------------------------------------------------

interface Provider {
  name: string;
  /** The API URL for a stream it serves, or undefined for streams it doesn't. */
  api(stream: URL): string | undefined;
  /** As `run`: null when the API doesn't know the station. */
  read(api: string): Promise<string | undefined | null>;
}

/** GETs `url`; null for an error status. */
async function get(url: string): Promise<Response | null> {
  const res = await fetch(url, { signal: AbortSignal.timeout(TIMEOUT_MS), cache: "no-store" });
  return res.ok ? res : null;
}

/**
 * GETs JSON from `url`; null for an error status or anything else. Some servers
 * answer every path with their stream, which would otherwise be read until the timeout.
 */
async function getJson(url: string): Promise<any> {
  const res = await get(url);
  if (!res?.headers.get("content-type")?.includes("json")) {
    void res?.body?.cancel();
    return null;
  }
  return res.json();
}

const lastSegment = (u: URL) => u.pathname.split("/").filter(Boolean).pop();
const q = encodeURIComponent;

const PROVIDERS: Provider[] = [
  {
    // StreamTheWorld streams refuse the ICY preflight. `METRO` for
    // …/livestream-redirect/METRO.mp3 or 12345.live.streamtheworld.com/METRO_SC.
    name: "triton",
    api(u) {
      if (!u.hostname.endsWith("streamtheworld.com")) return;
      const mount = lastSegment(u)?.replace(/\.\w+$/, "").replace(/_SC$/, "");
      return mount && `https://np.tritondigital.com/public/nowplaying?mountName=${q(mount)}&numberToFetch=1&eventType=track`;
    },
    async read(api) {
      const res = await get(api);
      if (!res) return null;
      const doc = new DOMParser().parseFromString(await res.text(), "text/xml");
      const info = doc.querySelector("nowplaying-info");
      if (!info) return null;   // an unknown mount answers with an empty list
      const prop = (name: string) => info.querySelector(`property[name="${name}"]`)?.textContent ?? "";
      return joinTitle(prop("track_artist_name"), prop("cue_title"));
    },
  },
  {
    // SomaFM's streams answer 403 to browsers asking for ICY. `groovesalad` for ice1.somafm.com/groovesalad-128-mp3.
    name: "somafm",
    api(u) {
      const channel = u.hostname.endsWith("somafm.com") && lastSegment(u)?.replace(/-\d+-\w+$/, "");
      return channel ? `https://somafm.com/songs/${q(channel)}.json` : undefined;
    },
    async read(api) {
      const json = await getJson(api);
      if (!json) return null;
      const song = json.songs?.[0];
      return song ? joinTitle(song.artist ?? "", song.title ?? "") : undefined;
    },
  },
  {
    // stream.laut.fm/lounge or lounge.stream.laut.fm/lounge.
    name: "lautfm",
    api(u) {
      const station = u.hostname.endsWith("stream.laut.fm") && lastSegment(u);
      return station ? `https://api.laut.fm/station/${q(station)}/current_song` : undefined;
    },
    async read(api) {
      const song = await getJson(api);
      if (!song) return null;
      return joinTitle(song.artist?.name ?? "", song.title ?? "");
    },
  },
  {
    // stream.radiojar.com/<station>.
    name: "radiojar",
    api(u) {
      const station = u.hostname === "stream.radiojar.com" && lastSegment(u);
      return station ? `https://www.radiojar.com/api/stations/${q(station)}/now_playing/` : undefined;
    },
    async read(api) {
      const song = await getJson(api);
      if (!song) return null;
      return joinTitle(song.artist ?? "", song.title ?? "");
    },
  },
  {
    // Centova Cast hosts serve streams at /proxy/<account> and its stream info with CORS.
    name: "centova",
    api(u) {
      const account = /^\/proxy\/([^/?]+)/.exec(u.pathname)?.[1];
      return account && `${u.origin}/external/rpc.php?m=streaminfo.get&username=${q(account)}&charset=&mountpoint=&rid=${q(account)}`;
    },
    async read(api) {
      const json = await getJson(api);
      if (json?.type !== "result") return null;
      const info = json.data?.[0];
      return joinTitle(info?.track?.artist ?? "", info?.track?.title ?? "") ?? (info?.song?.trim() || undefined);
    },
  },
  {
    // DPG Media's stations share an API; its last play is the current one unless it has ended.
    name: "qmusic",
    api(u) {
      if (!/qmusic|joe\.be|triple-it\.nl/.test(u.hostname)) return;
      const site = u.href.includes("joe") ? "joe.be"
        : /qmusicbe|qmusic\.be/.test(u.href) ? "qmusic.be"
        : u.hostname.includes("qmusic") ? "qmusic.nl" : undefined;
      return site && `https://api.${site}/2.4/tracks/plays?limit=1&next=false`;
    },
    async read(api) {
      const json = await getJson(api);
      if (!json) return null;
      const track = json.played_tracks?.[0];
      if (!track) return undefined;
      const ends = Date.parse(track.played_at) + (track.duration ?? 0) * 1000 + 60_000;
      return ends > Date.now() ? joinTitle(track.artist?.name ?? "", track.title ?? "") : undefined;
    },
  },
  {
    // LISTEN.moe announces each song over a WebSocket, which needs no CORS.
    name: "listenmoe",
    api(u) {
      if (u.hostname !== "listen.moe") return;
      return `wss://listen.moe/${u.pathname.startsWith("/kpop") ? "kpop/" : ""}gateway_v2`;
    },
    read(api) {
      return new Promise((resolve) => {
        const ws = new WebSocket(api);
        const finish = (title: string | undefined | null) => { clearTimeout(timer); ws.close(); resolve(title); };
        const timer = setTimeout(() => finish(null), TIMEOUT_MS);
        ws.onerror = () => finish(null);
        ws.onmessage = (e) => {
          let msg;
          try { msg = JSON.parse(String(e.data)); } catch { return; }
          if (msg?.op !== 1 || !msg.d?.song) return;   // op 0 is the welcome; op 1 the track
          const song = msg.d.song;
          finish(joinTitle((song.artists ?? []).map((a: { name?: string }) => a.name).filter(Boolean).join(", "), song.title ?? ""));
        };
      });
    },
  },
  {
    // sverigesradio.se/topsy/direkt/164-hi-mp3 is channel 164.
    name: "sr",
    api(u) {
      const channel = u.hostname === "sverigesradio.se" && /\/direkt\/(\d+)/.exec(u.pathname)?.[1];
      return channel ? `https://api.sr.se/api/v2/playlists/rightnow?channelid=${channel}&format=json` : undefined;
    },
    async read(api) {
      const json = await getJson(api);
      if (!json) return null;
      const song = json.playlist?.song;
      return song ? joinTitle(song.artist ?? "", song.title ?? "") : undefined;
    },
  },
];

// --- Shoutcast JSONP ---------------------------------------------------------------

const JSONP_CALLBACK = "omniradioStats";

/**
 * Loads `src` as a JSONP script in a sandboxed, opaque-origin frame and resolves
 * with what it passes to the callback. The frame reports back by postMessage, and
 * failing loads, scripts that never call back and timeouts reject.
 */
function jsonp(src: string): Promise<any> {
  return new Promise((resolve, reject) => {
    const frame = document.createElement("iframe");
    frame.sandbox.add("allow-scripts");
    frame.hidden = true;
    const finish = (settle: () => void) => {
      clearTimeout(timer);
      removeEventListener("message", onMessage);
      frame.remove();
      settle();
    };
    const onMessage = (e: MessageEvent) => {
      if (e.source !== frame.contentWindow) return;
      finish(() => (e.data?.ok ? resolve(e.data.value) : reject(new Error("JSONP failed"))));
    };
    const timer = setTimeout(() => finish(() => reject(new Error("JSONP timed out"))), TIMEOUT_MS);
    addEventListener("message", onMessage);
    const attr = src.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;");
    // The callback runs while the script executes, before its load event; a load
    // without a callback (not Shoutcast, or not JSONP) reports failure.
    frame.srcdoc = `<script>function ${JSONP_CALLBACK}(v) { parent.postMessage({ ok: true, value: JSON.parse(JSON.stringify(v)) }, "*"); }<\/script>`
      + `<script src="${attr}" onload="parent.postMessage({ ok: false }, '*')" onerror="parent.postMessage({ ok: false }, '*')"><\/script>`;
    document.body.append(frame);
  });
}

// --- ICY -----------------------------------------------------------------------

async function icyTitle(url: string): Promise<string | undefined | null> {
  const abort = new AbortController();
  const timer = setTimeout(() => abort.abort(), TIMEOUT_MS);
  try {
    // Throws a TypeError when the preflight or the response's CORS headers say no.
    const res = await fetch(url, { headers: { "Icy-MetaData": "1" }, signal: abort.signal, cache: "no-store" });
    if (!res.ok || !res.body) return null;
    const metaint = Number(res.headers.get("icy-metaint"));
    if (!(metaint > 0 && metaint <= 1 << 20)) return await scanForTitle(res.body.getReader());
    const reader = new ByteReader(res.body.getReader());
    // Servers often send an empty block first; give it a few tries, as the app does.
    for (let i = 0; i < 3; i++) {
      await reader.skip(metaint);
      const length = (await reader.read(1))[0] * 16;
      if (!length) continue;
      const title = parseStreamTitle(await reader.read(length));
      if (title !== undefined) return title;
    }
    return undefined;
  } finally {
    clearTimeout(timer);
    abort.abort();
  }
}

/**
 * For servers that send ICY metadata but don't expose `icy-metaint` to the page
 * (Radio Paradise, radio.co, laut.fm…): without it the blocks can't be cut out of
 * the audio, but the title can still be found by looking for `StreamTitle='`.
 * Gives up (null) after a few blocks' worth at the most common interval, 16000.
 */
async function scanForTitle(reader: ReadableStreamDefaultReader<Uint8Array>): Promise<string | undefined | null> {
  const LIMIT = 100_000;
  const key = new TextEncoder().encode("StreamTitle='");
  let buf = new Uint8Array(0);
  let seen = 0;
  while (seen < LIMIT) {
    const { value, done } = await reader.read();
    if (done) return null;
    seen += value.length;
    // Keep a tail of the previous chunk in case the key straddles two; a block is at most 255 × 16 bytes.
    const next = new Uint8Array(Math.min(buf.length, 4080) + value.length);
    next.set(buf.subarray(buf.length - Math.min(buf.length, 4080)));
    next.set(value, next.length - value.length);
    buf = next;
    const at = indexOf(buf, key);
    if (at < 0) continue;
    const end = indexOf(buf, new TextEncoder().encode("';"), at);
    // Wait for the rest of the block, unless it's already longer than a block can be.
    if (end < 0 && buf.length - at < 4080) continue;
    return parseStreamTitle(buf.subarray(at, end < 0 ? at + 4080 : end + 2));
  }
  return null;
}

function indexOf(hay: Uint8Array, needle: Uint8Array, from = 0): number {
  outer: for (let i = from; i <= hay.length - needle.length; i++) {
    for (let j = 0; j < needle.length; j++) if (hay[i + j] !== needle[j]) continue outer;
    return i;
  }
  return -1;
}

/** Extracts the `StreamTitle` from an ICY metadata block. */
export function parseStreamTitle(block: Uint8Array): string | undefined {
  let raw: string;
  try {
    raw = new TextDecoder("utf-8", { fatal: true }).decode(block);
  } catch {
    raw = new TextDecoder("latin1").decode(block);   // older servers send Latin-1
  }
  const key = "StreamTitle='";
  const start = raw.indexOf(key);
  if (start < 0) return undefined;
  const rest = raw.slice(start + key.length);
  let end = rest.indexOf("';");
  if (end < 0) end = rest.indexOf("'");
  if (end < 0) end = rest.length;
  return rest.slice(0, end).replaceAll("\0", "").trim() || undefined;
}

/** Exact-size reads over a byte stream. */
class ByteReader {
  private buf: Uint8Array = new Uint8Array(0);
  constructor(private reader: ReadableStreamDefaultReader<Uint8Array>) {}

  async read(n: number): Promise<Uint8Array> {
    while (this.buf.length < n) {
      const { value, done } = await this.reader.read();
      if (done) throw new Error("stream ended");
      const next = new Uint8Array(this.buf.length + value.length);
      next.set(this.buf);
      next.set(value, this.buf.length);
      this.buf = next;
    }
    const out = this.buf.subarray(0, n);
    this.buf = this.buf.subarray(n);
    return out;
  }

  async skip(n: number) {
    while (n > 0) {
      if (!this.buf.length) {
        const { value, done } = await this.reader.read();
        if (done) throw new Error("stream ended");
        this.buf = value;
      }
      const k = Math.min(n, this.buf.length);
      this.buf = this.buf.subarray(k);
      n -= k;
    }
  }
}

/** Where `url` redirects to, when its server lets the page see (a plain GET, no preflight). */
async function resolveRedirect(url: string): Promise<string | undefined> {
  const abort = new AbortController();
  const timer = setTimeout(() => abort.abort(), TIMEOUT_MS);
  try {
    const res = await fetch(url, { signal: abort.signal, cache: "no-store" });
    return res.url || undefined;
  } catch {
    return undefined;
  } finally {
    clearTimeout(timer);
    abort.abort();
  }
}

// --- Icecast status ------------------------------------------------------------

interface IcecastSource { listenurl?: string; title?: string; artist?: string }

async function statusTitle(url: string, mount: string): Promise<string | undefined | null> {
  const json = await getJson(url);
  const raw = json?.icestats?.source;
  const sources: IcecastSource[] = Array.isArray(raw) ? raw : raw ? [raw] : [];
  const source = sources.find((s) => {
    try { return new URL(s.listenurl ?? "").pathname === mount; } catch { return false; }
  });
  if (!source) return null;
  return joinTitle(source.artist ?? "", String(source.title ?? ""));
}

// -------------------------------------------------------------------------------

/** "Artist - Title", as ICY titles read, so the page splits them all alike. */
function joinTitle(artist: string, title: string): string | undefined {
  artist = artist.trim(); title = title.trim();
  if (!title) return artist || undefined;
  return artist && !title.includes(" - ") ? `${artist} - ${title}` : title;
}
