# Web host

Buzz in a browser. The page runs the same frontend as the desktop app; this
directory answers the commands that `src-tauri/` answers there. There is no
server of its own: the page talks to each community's relay directly.

```
pnpm web:dev      # develop
pnpm web:build    # static files in dist-web/
pnpm test:browser web-app.spec.mjs --no-deps
```

## What lives where

| Directory | Stands in for |
| --- | --- |
| `ipc/` | the Tauri command and event bridge the frontend calls |
| `identity/` | key custody: one key, sealed with a non-extractable AES key in IndexedDB |
| `relay/` | signed HTTP and socket access, and what may be signed |
| `media/` | the service worker that signs media reads, and ffmpeg's preparation of uploads |
| `pairing/` | NIP-AB "Pair mobile" |
| `platform/` | the few system calls a browser has an equivalent for |

Record formats shared with the development broker are imported from
`browser-host/`; product logic stays in `src/features/`.

## Serving it

A push to `master` publishes the build as the container image
`ghcr.io/<owner>/buzz-web`: the files of `dist-web/` under `/site`, and a
`version.json` naming the commit they come from
(`.github/workflows/master-ci.yml`).

Serve `dist-web/` over HTTPS at the root of its own origin:

- `index.html` and `buzz-sw.js` with `Cache-Control: no-cache`, so a reload gets
  the newest build; hashed files under `assets/` may be cached forever.
- An unknown path outside `assets/` and `__buzz-media/` answers `index.html`.
- `__buzz-media/` is answered by the service worker; the server answers 404.
- `__buzz-communities` is optional. See [Community directory](#community-directory).

A relay's CORS answer must allow the page's origin and the `Authorization`
request header. The Fetch standard wants that header listed by name; browsers
still accept a `*`. Nothing has to be exposed: a relay that names its origins
may hide `Content-Range`, so for a part of a video or audio file the media
worker asks the file's length with `HEAD` and states the range itself.

## Community directory

A deployment can tell the app which communities a person belongs to, so that
they need no invite link for each. When the app opens, the web host asks
`__buzz-communities` on its own origin with `GET` and a NIP-98 signature of the
person's key (`u` is that address). The app takes this answer and ignores any
other, so a server without a directory needs nothing:

```json
{ "communities": ["https://relay.example.org"] }
```

The answer must name only communities of the signer, and verify the signature
first. The app adds each listed community once per device and key, without
connecting to it, and never removes one. The relay still decides who is a
member.

## Limits

- The key is only as safe as the page's code. The build sets a content security
  policy that loads no third-party script; keep it that way.
- Local agents, huddles, the terminal, plugin installation, folders, reading a
  repository's code (it runs Git) and updates are desktop features.
- There is no Builderlab sign-in. Someone new makes a key in the browser and is
  asked to save it; clearing the site's data removes the only stored copy.
- Plugins can't make host requests or run programs. The marketplace reads its
  public index itself; GitHub panels show what GitHub answers without `gh`
  (public repositories, no merging); links get no preview card.
- Relay staff moderation (a relay's admin API) isn't reachable from the web.
- A relay that serves no thread windows still has its threads read, with
  ordinary queries (`src/features/relay/plain-thread.ts`): at most 500 replies,
  all at once. The desktop app shows an error there, and only the replies that
  reached it live.
- HEIC images convert only where the browser decodes them (Safari).
