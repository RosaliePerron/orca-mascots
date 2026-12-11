# Orca Mascots

A shared office for your team's agents. Each dev installs the Orca plugin. It reports their agents to one server, and the server's web page shows every agent as the animated Claude mascot at its desk. Each Orca gets its own colour.

- **Plugin** (this folder): an Orca `trusted-worker` with no panel. It follows agent status events and tool calls, and posts every agent's mood to the server (on each change, and every 20 s as a heartbeat). A status bar item shows `Mascots: N`, `offline` or `off`.
- **Server** (`server/`): Node stdlib only, no install. It takes reports, assigns colours, and streams the state to the page over SSE.
- **Page** (`server/public/`): one open-plan office that every Orca's agents share, each at a desk scattered somewhere on the floor (the same spot while it stays); each Orca's agents wear its colour. The header's legend maps each colour to its dev, ranked by tokens used today (hover a chip for the exact count and its agents). The mascot engine is a copy of the mascot mod's `hooks/critter.tsx` (same sprite, rules and animations), drawn on a canvas.

## Run the server

```sh
TOKEN=some-shared-secret PORT=8787 node server/server.mjs
```

Open `http://<host>:8787`. `TOKEN` is optional, but without it anyone who can reach the port can post. The page itself has no auth, so put it on your internal network or VPN. Colours are given out in the order Orcas first report. The order is kept in `~/.orca-mascots-instances.json` (or `STATE_FILE`); delete it to reset.

Or with Docker, keeping the colour order in a volume:

```sh
docker build -t orca-mascots .
docker run -d --name orca-mascots --restart unless-stopped -p 8787:8787 -e TOKEN=some-shared-secret -v orca-mascots:/data orca-mascots
```

To try the page without any Orca, run `node server/demo.mjs`. It adds three fake devs that cycle through every state.

The office's windows and lighting follow Québec City. The page works out the sun's height there for dawn, day, dusk and night, so the clock and light work even offline. The server fetches the current weather from [Open-Meteo](https://open-meteo.com) every 10 minutes, with no API key: clouds, rain, snow, fog and thunderstorms show in the windows and dim the room, and the ceiling lamps come on when it's dark enough. The city is `PLACE` in `server/server.mjs`. To preview other times or weather, add `?at=2026-12-12T23:30-05:00` and/or `?weather=73` (a WMO weather code) to the page URL.

## Install the plugin (each dev)

```sh
orca plugin install <owner>/orca-mascots      # or a git URL, or this folder's path
```

Orca prints what the plugin can access and a fingerprint. Re-run the same command with `--approve <fingerprint>`. Updating from a version without the token ranking asks for approval again, for the new `history:read` access.

The token count is the sum of `totalTokens` over the sessions in Orca's Agent Session History that were active since local midnight, read every minute. Only that one number is sent, never a session's title or id. A session active today counts whole, its earlier days included; subagent transcripts are not counted, and what a token includes depends on the agent (Claude, Codex…). A dev on an older plugin or Orca shows `–`, ranked last. Then go to Orca **Settings → Orca Mascots** and set:

| Setting | |
| --- | --- |
| Dashboard server URL | e.g. `http://mascots.internal:8787` |
| Server token | the server's `TOKEN` |
| Your name on the dashboard | defaults to your OS user name |
| Share agent titles | off by default: the page shows only the agent kind (`claude`, `codex`…). Turned on, it shows the workspace name and tab title, which often name the ticket or task you're on. |

## What crosses over from the mascot mod

Orca tells plugins less than Claude Code tells a mod, so some states are never triggered:

| Mod state | Here |
| --- | --- |
| working, waiting on you (`?`) | yes: agent status `working` / `blocked` / `waiting`, and `AskUserQuestion` calls |
| (new here) waiting on you: gets up from its desk and wanders the office with its `?` until you answer, then walks back | from the same statuses |
| done: happy, or shaking on a failed or interrupted turn | yes: from the turn's outcome |
| subagents get their own mascot, which enters, celebrates and leaves | yes: from `Agent` / `Task` tool calls |
| idle wandering, falling asleep after 2 min, reacting to clicks | yes (on the page) |
| typing / watching the prompt, deep thinking, consulting the advisor, a failed tool call | no: Orca exposes no signal for them |

## Develop

```sh
orca plugin validate . && orca plugin test .   # worker test + server test
tsc -p .                                         # after `orca plugin types .`
orca plugin dev load .                           # prints the --approve fingerprint
```
