# Orca Mascots

A shared office for your team's coding agents. Every agent running in a dev's Orca shows up on one web page as the animated Claude mascot at its own desk: typing while it works, wandering the office with a `?` when it's waiting on you, celebrating when a turn ends, and dozing off when there's nothing to do. Each dev's agents wear that dev's colour.

It has two parts:

- **The server** (`server/`) collects reports from every dev's Orca and serves the office page. Node standard library only, nothing to install.
- **The Orca plugin** (this repo's root) runs in each dev's Orca and sends the server their agents' state.

## 1. Run the server (once, for the team)

With Docker Compose:

```sh
git clone https://github.com/RosaliePerron/orca-mascots.git && cd orca-mascots
echo TOKEN=some-shared-secret > .env
docker compose up -d --build      # same command to update after a git pull
```

Or with Node 18+:

```sh
TOKEN=some-shared-secret PORT=8787 node server/server.mjs
```

Open `http://<host>:8787`. The token stops anyone else from posting to the server, but the page itself has no login, so keep it on your internal network or VPN.

Colours go out in the order devs first report, and are kept in a state file (`/data` in Docker, `~/.orca-mascots-instances.json` or `STATE_FILE` otherwise). Delete it to reset them.

Old browsers, like the Chrome 63 in a 2019 Samsung TV, get `legacy.js`: the same page bundled down to Chrome 63 by esbuild in the Dockerfile's first stage, with a few polyfills (`server/legacy/`). The page picks it where `Array.prototype.at` is missing. Running the server with Node instead of Docker, build it once (and again after changing the page): `npx esbuild@0.24.2 server/legacy/entry.js --bundle --format=iife --target=chrome63 --tsconfig-raw={} --outfile=server/public/legacy.js`. Without it, old browsers get an empty office.

To see the page without any Orca, run `node server/demo.mjs [server-url]` (with `TOKEN` set if the server has one). It adds three fake devs that cycle through every state, except two agents held still so the rooms fill: `web · dark mode` idles (chill room after a minute) and `infra · terraform` works non-stop (war room after thirty).

## 2. Join the office (each dev)

You need Orca 1.4.259 or later.

```sh
orca plugin install RosaliePerron/orca-mascots@main
```

Orca shows what the plugin can access and a fingerprint. Run the same command again with `--approve <fingerprint>`.

`@main` makes the plugin follow this repo's `main` branch, so `orca plugin update rosalieperron.mascots` picks up new versions. Installed without it, the plugin is pinned to the commit it was installed from and `update` says so: run the install command above once more to follow `main`.

Then open **Settings → Plugins → Orca Mascots** in Orca:

| Setting | |
| --- | --- |
| Dashboard server URL | e.g. `http://mascots.internal:8787`. Empty sends nothing. |
| Server token | the server's `TOKEN` |
| Your name on the dashboard | set it: Orca doesn't pass plugins your OS user name, so left empty you show up as `dev` |
| Share agent titles | off by default: the page shows only the agent kind (`claude`, `codex`…). Turned on, it shows the workspace and tab title, which often name the ticket you're on. |

Agents in Orca's native Claude chat show up too, next to the ones in terminals. Orca keeps every chat a workspace ever had, so a chat shows while it's working or waiting on you, then for 30 minutes after its last turn. Orca runs no tool hooks for chats, so a chat's mascot gets no subagents and doesn't pick up `AskUserQuestion` (its status still shows when it waits on you).

The status bar shows `Mascots: N` once it's reporting, `offline` if the server can't be reached or rejects the token, and `off` with no server URL. Your mascots appear on the page within about 20 seconds.

Your usage % comes from the `orca` CLI. If your chip shows `–`, run `orca account list --json | grep -m2 usedPercent` in an Orca terminal. Two numbers mean it works. `command not found` means the CLI isn't on the PATH Orca starts with. No `usedPercent` lines mean Orca sees no Claude sign-in on this machine. In a WSL terminal Orca refuses that command; the bridge reads the usage from Windows instead (see below).

If the settings don't show up in Orca, write them to the plugin's settings file instead. On Linux it's `~/.config/orca/plugins-data/rosalieperron.mascots/settings.json`. Orca reads that file each time the plugin asks for its settings, so they apply on the next heartbeat:

```json
{ "serverUrl": "http://mascots.internal:8787", "token": "some-shared-secret", "name": "your-name" }
```

### Agents in WSL (or another runtime the plugin can't see)

When Orca's desktop app runs on Windows and your agents run in its WSL runtime, the plugin installs on the Windows side, where Orca gives plugins neither those agents nor their status events, and the WSL runtime doesn't run plugins. You show up with no mascots. Run the bridge in WSL instead, next to the agents (Node 18+, nothing to install):

```sh
SERVER_URL=http://mascots.internal:8787 TOKEN=some-shared-secret NAME=your-name node bridge/bridge.mjs
```

It reads `orca agent list --json` every 3 seconds and reports like the plugin. Give it the same name as your plugin and the dashboard shows you once, with the bridge's agents and the higher usage of the two. `SHARE_TITLES=1` shows the agent's tab title, without the workspace name. Orca still lists an agent after its terminal closes, so the bridge sends only agents in live terminals, and idle ones only from worktrees that are open (not greyed out in Orca's sidebar) and used in the last 24 hours (`ACTIVE_HOURS`); an agent working or waiting on you always shows. It sends the same fields as the plugin, usage included (read from `orca account list` every minute), minus subagents, which the CLI doesn't give. Turns always end happy, since the CLI doesn't say how a turn ended.

Orca's CLI in WSL refuses `orca account list`, since the desktop app manages that runtime's accounts. There the bridge reads your usage from Orca's Windows CLI instead, the `orca.exe` under `resources\bin` in a running Orca's folder or in its default install folder, and keeps it only when Orca gives it for this distro (or for WSL without naming a distro, which Orca reads in Windows' default one). It says once, in its output, where it reads the usage from or why it can't. If it finds no `orca.exe`, point it at yours: `ORCA_USAGE_CLI=/mnt/c/Users/you/AppData/Local/Programs/orca/resources/bin/orca.exe`.

### What leaves your machine

Your dashboard name, a random id for your Orca, and two numbers: the percent of your Claude plan's 5-hour session and of its week that you've used. Not the account's email, plan or spend, which come with them. For each agent: its kind (or its title, if you turn that on), whether it's working or waiting on you, how its last turn ended, and its subagents' state, keyed by opaque terminal, chat session and tool-call ids. Never prompts, code, file names, or session titles.

## The office

- **Leaderboard.** The header's legend maps each colour to its dev, ranked by how much of their Claude plan's 5-hour session they've used. Reports under the same name are one dev: their agents add up, in the colour of the first one seen, and the usage shown is the highest they report. Hover a chip for that dev's weekly usage and agents. The percents are the ones Orca shows for your Claude account, read every minute from `orca account list --json`, so the plugin needs the `orca` CLI on the PATH Orca starts with. A dev on an older plugin, without the CLI, or on Windows (where the plugin can't run the CLI's `.cmd`; run the bridge in WSL) shows `–` and ranks last.
- **Fits the screen.** The office takes the page's full width and the window's height, so a TV shows it all without scrolling; **Fullscreen** in the header hides the browser's bars too (Esc leaves it). When the pods don't fit, the whole office zooms out.
- **Desks.** Each dev's agents huddle in one pod, with the dev's name over it and empty floor between pods, so you find your own at a glance. A pod keeps a spare desk, so an agent coming or going doesn't reshuffle the office; an agent keeps its desk while it's running (until the window resizes, the office zooms, or a pod outgrows its room).
- **Rooms.** In a column on the right of the office, the chill room at the back and the war room in front, each through its own door in the wall. An agent that hasn't worked for a minute walks to the **chill room** (where it dozes off after two). One that has been working for thirty minutes walks to the **war room**: a stretch of work carries on through pauses between turns, and only a pause long enough for the chill room starts it over. Waiting on you counts as a pause, and beats both rooms: it comes out to wander with its `?`. When its turn ends, it reacts where it is and walks back to its desk. The server keeps these clocks, so opening the page doesn't reset them. Change `CHILL_AFTER` and `WAR_AFTER` in `server/public/floor.js` to tune them. `?at=` (below) moves the clocks too: an hour ahead, every idle agent is in the chill room and every busy one in the war room; a time in the past empties both.
- **Windows.** The light follows the sun in Québec City, worked out on the page, so it works offline. The server fetches the weather from [Open-Meteo](https://open-meteo.com) (no API key) every 10 minutes: clouds, rain, snow, fog and thunderstorms show in the windows and dim the room, and the ceiling lamps come on when it's dark. Change `PLACE` in `server/server.mjs` for your city. To preview, add `?at=2026-12-12T23:30-05:00` and/or `?weather=73` (a WMO weather code) to the page URL.
- **Seasons.** The office dresses for the date in its city: string lights, Santa hats on the monitors and a tree in the chill room from December 1 to Epiphany, then snowflakes and hot chocolate in winter (from Jan 7), blossoms and tulips in spring (Mar 20), bunting and lemonade in summer (Jun 21), leaves and pumpkins in autumn (Sep 22). The dates are in `skinOf` in `server/public/sky.js`, the looks in `SKINS` in `app.js`. Preview one with `?skin=holidays`, `winter`, `spring`, `summer` or `autumn`, or with `?at=`.

The mascot is the one from the [Claude mascot mod](https://github.com/RosaliePerron/Claude-mascot), drawn on a canvas. Orca tells plugins less than Claude Code tells a mod, so some of its states never trigger here:

| Mod state | Here |
| --- | --- |
| working, waiting on you (`?`) | yes: agent status `working` / `blocked` / `waiting`, and `AskUserQuestion` calls |
| (new here) waiting on you: gets up from its desk and wanders the office with its `?` until you answer, then walks back | from the same statuses |
| done: happy, or shaking on a failed or interrupted turn | yes: from the turn's outcome |
| subagents get their own mascot, which enters, celebrates and leaves | yes: from `Agent` / `Task` tool calls (not in Orca's native chat, which runs no tool hooks) |
| idle wandering, falling asleep after 2 min, reacting to clicks | yes (on the page) |
| typing / watching the prompt, deep thinking, consulting the advisor, a failed tool call | no: Orca exposes no signal for them |

## Develop

```sh
orca plugin validate . && orca plugin test .   # worker test + server test
node --test server/*.test.mjs server/legacy/*.test.mjs bridge/*.test.mjs  # page, server, polyfill and bridge tests
orca plugin types . && tsc -p .                # type-check the worker
orca plugin dev load .                         # prints the --approve fingerprint
```

`server/public/critter.js` is a copy of the mascot mod's `hooks/critter.tsx`. Copy changes over from the mod rather than reworking them here.
