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

- `index.html` with `Cache-Control: no-store`, since a browser brings a tab
  back from its cache without asking, and `buzz-sw.js` with `no-cache`; hashed
  files under `assets/` may be cached forever.
- Keep the files under `assets/` of older builds for a while, for the tabs that
  still run them. When one is missing all the same and the page served is
  another build, the tab loads that build, once (`stale-build.ts`).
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

## Calls with an agent

A deployment can offer spoken calls with an agent in a channel. The web app
shows nothing of this unless its own origin answers `__buzz-voice/v1/places`,
so a server without such a service needs nothing. The service and the agent are
not part of this repository; this is what the page expects of them.

Both requests carry a NIP-98 signature of the person's key (`u` is the address,
`payload` the SHA-256 of a body), which the service must verify. Every answer
is JSON and is not cached.

`GET __buzz-voice/v1/places` lists where this person can call an agent. Somebody
who may not call gets an empty list, not an error.

```json
{ "places": [{ "relay": "https://relay.example.org",
               "channel": "6f70656e-0000-4000-8000-0000000000aa",
               "agent": { "pubkey": "<64 hex>", "name": "Bee" },
               "rests_until": 1798799400 }],
  "minutes_left": 60 }
```

An entry is one agent in one channel, so a channel with several agents has
several entries, and the answer has at most 100. `relay` is the community's
origin without a trailing slash. `rests_until`, in seconds, is only there while
the agent cannot answer; the page says until when and offers no call to it.
While a call with the agent goes on, an entry may also say so with
`"call": { "started": 1798790400, "people": ["<64 hex>"] }`, and the page says
who is in it. `minutes_left` is how long this person may still talk today.

`POST __buzz-voice/v1/join` with `{"relay": "…", "channel": "…"}` answers with a
ticket for a [LiveKit](https://livekit.io) room, which the service has made.
Where the channel has several entries, the body also names the one that is
wanted, as `"agent": "<64 hex>"`; where it has one, the field is left out, and a
service that knows only one agent for a channel can stay as it is:

```json
{ "call": "<uuid>", "room": "<name>", "identity": "<pubkey>:<32 hex>",
  "started": 1798790400, "url": "wss://live.example.org", "token": "<jwt>",
  "deadline": 1798790520,
  "agent": { "pubkey": "<64 hex>", "name": "Bee" }, "minutes_left": 60 }
```

`deadline` is 120 seconds after the ticket was made. A refusal is
`{"error": "<code>"}` with `bad_request`, `bad_signature`, `not_allowed`,
`notice_needed`, `no_agent_here`, `too_large`, `full`, `too_many_requests`,
`no_minutes_left` or `not_ready`; any other code reads as `not_ready`.

In the room, who somebody is starts with their pubkey, before the colon. The
agent is the participant with the ticket's pubkey; it publishes its voice as a
microphone and says in the attribute `lk.agent.state` whether it is
`listening`, `thinking` or `speaking`. The page publishes a microphone. It
shows captions from the text streams of the topic `lk.transcription` (attributes
`lk.segment_id`, `lk.transcription_final`).

The agent tells the page the rest in text streams of the topic `meeting.events`,
one JSON object each. The page takes them from the agent only and ignores what
it does not know:

| `type` | Fields | Means |
| --- | --- | --- |
| `card` | `message` | The message in the channel that stands for the call |
| `activity` | `text` or null | What the agent does while it says nothing |
| `board` | `rev`, `message`, `shown` | The board has changed; its content is in that message |
| `pointer` | `rev`, `target`, `seen` | What the agent is talking about on the board |
| `trouble` | `part` (`hearing`, `voice`, `mind`, `record`), `over`, `until`? | A part does not work, or works again |
| `ending` | `in` (seconds or null), `why` (`day`, `quiet`, `stopped`, `trouble`) | The call ends in so many seconds; null: it does not |
| `out` | `why` (`elsewhere`, `not_allowed`) | This page has to leave |

The page calls these RPC methods of the agent: `meeting.stop` (empty: stop this
answer), `meeting.silence` (`{"on": true}`: no more sound) and `meeting.shown`
(`{"rev": 1, "ok": true, "places": ["A"]}` or `{"rev": 1, "ok": false,
"error": "…"}`: what the page made of a board).

The build's content security policy allows the `wss:` address of the ticket.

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
