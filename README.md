# Kingdom of Claude

A medieval kingdom that grows out of your Claude Code work. Every project you work on becomes a village, and the more
you work on it, the bigger it grows: a campfire becomes a hamlet, a walled town and finally a great city with a
cathedral and a castle. People walk the streets, carts travel between towns, and the seasons, weather and time of day
change with the real world. Leave it open beside you and watch your kingdom grow as you work.

It runs on your own computer and only counts your activity (sessions and how much work was done). It never reads or
copies what you or Claude wrote, and nothing is sent anywhere.

It works on **macOS and Windows** (and Linux), and you view it in any current browser: **Chrome, Edge, Safari or
Firefox**, on a computer or a phone.

## Gallery

All pictures are of a made-up kingdom, not of real projects.

The same walled city at noon in each season:

<table>
  <tr>
    <td width="50%"><img src="screenshots/gallery-spring.jpg" alt="A walled city in spring"><br>Spring</td>
    <td width="50%"><img src="screenshots/gallery-summer.jpg" alt="The same city in summer"><br>Summer</td>
  </tr>
  <tr>
    <td width="50%"><img src="screenshots/gallery-autumn.jpg" alt="The same city in autumn"><br>Autumn</td>
    <td width="50%"><img src="screenshots/gallery-winter.jpg" alt="The same city in winter"><br>Winter</td>
  </tr>
</table>

How a town grows, from a first house to the biggest city:

<table>
  <tr>
    <td width="20%"><img src="screenshots/gallery-size-1.jpg" alt="A lone first house"><br>A first house (about 2 buildings)</td>
    <td width="20%"><img src="screenshots/gallery-size-2.jpg" alt="A palisaded village"><br>A palisaded village (about 84)</td>
    <td width="20%"><img src="screenshots/gallery-size-3.jpg" alt="A walled town"><br>A walled town (about 209)</td>
    <td width="20%"><img src="screenshots/gallery-size-4.jpg" alt="A large town"><br>A large town (about 386)</td>
    <td width="20%"><img src="screenshots/gallery-size-5.jpg" alt="The biggest city"><br>The biggest city (about 582)</td>
  </tr>
</table>

<table>
  <tr>
    <td width="33%"><img src="screenshots/gallery-port.jpg" alt="A port city"><br>A port city, its harbour inside the walls</td>
    <td width="33%"><img src="screenshots/gallery-mountain.jpg" alt="A mountain town"><br>A mountain town with its keep</td>
    <td width="33%"><img src="screenshots/gallery-dusk.jpg" alt="A city at dusk"><br>A city at dusk, windows lit</td>
  </tr>
</table>

The kingdom map, zoomed out:

<table>
  <tr>
    <td width="50%"><img src="screenshots/gallery-kingdom-summer.jpg" alt="The kingdom map in summer"><br>Summer</td>
    <td width="50%"><img src="screenshots/gallery-kingdom-winter.jpg" alt="The kingdom map in winter"><br>Winter</td>
  </tr>
</table>

## What you'll see

- **A village for every project.** Each project gets its own town, laid out once and always the same; it never moves
  as it grows. Every session adds a house, and busier projects grow churches, taverns, workshops, town halls, walls,
  a keep, parks and fountains.
- **Every town is different.** Several street plans, plus port, river and mountain towns. Walls grow from a timber
  palisade to stone to a second ring, and a port grows from a jetty to a harbour with a lighthouse.
- **It's alive.** Townsfolk go about their day, crowds fill the market square, merchants and carts travel between
  towns, and woodcutters, miners and herders work the country. A town you're working in right now gets busier, with
  builders putting up its next building.
- **One land that fills up.** Mountains, rivers, roads and bridges stay put. Towns settle across the land in the order
  you started them, and when a province is full a new one opens beside it.
- **Seasons, weather and time.** The season follows today's date and the light follows your clock: rain, storms,
  snow and morning mist come and go, and at night windows and lamps light up.
- **Pennants** in a colour you choose fly over each walled town.

## Getting started

You need Python 3. A Mac already has it; on Windows, install it from [python.org](https://www.python.org/downloads/)
or the Microsoft Store. Download Kingdom of Claude and start it:

```bash
git clone <this repo> kingdom-of-claude && cd kingdom-of-claude
```

On a Mac:

```bash
python3 web/serve.py
```

On Windows (in PowerShell or Command Prompt):

```bat
py web\serve.py
```

Then open **http://127.0.0.1:8770/**. The first time, you found your kingdom: give it a name, pick what it counts
(Claude Code, and optionally Codex CLI, Gemini CLI or a local model), and choose whether to build it from your past
sessions or start from empty land. The first load takes about 20 seconds while the land is drawn; later loads are
quicker.

**Getting around:** drag to move, scroll or pinch to zoom, and click a town to go into it. Esc takes you back to the
map. The gear in the top left has the settings: how the seasons, time of day and weather behave, other kingdoms,
and an optional password.

## On your phone or other computers

By default only the computer running it can open the page. To see it on your own phone or laptop from anywhere, the
safest way is [Tailscale](https://tailscale.com) (free for personal use): install it on both, sign in to the same
account, and start the server with:

```bash
python3 web/serve.py --tailscale
```

(On Windows: `py web\serve.py --tailscale`.)

Then open the address it prints on your phone. Only your own devices can reach it.

You can also add a **password** under the gear → **Password**. Every device then has to sign in. The first password
must be set on the computer that runs the server. If you forget it, stop the server, delete `data/auth.json` and
start it again.

## Technical details

### Server options

- `--port 9000` changes the port.
- `--tailscale` listens on this machine's Tailscale address as well as on this machine. Open `http://<this-machine>:8770/`
  (its MagicDNS name, e.g. `http://my-mac.tail1234.ts.net:8770/`, or its `100.x.y.z` address; the server prints both).
  If Tailscale isn't connected yet when the server starts, it waits and starts listening once it connects. For HTTPS,
  leave the server as it is and run `tailscale serve --bg 8770` for `https://<this-machine>.<tailnet>.ts.net/`
  (HTTPS certificates must be turned on in the Tailscale admin console; `tailscale serve reset` stops it).
- `--trust-proxy` counts wrong passwords by the address a local proxy (such as `tailscale serve`) passes on, rather
  than all proxied visitors together. Use it only when such a proxy is in front of the server.
- `--lan` opens it to every device on your local network (`http://<your-mac>.local:8770/`). Anyone on that network can
  then see your project names and session counts, and over plain `http://` a password travels unencrypted, so prefer
  `--tailscale`.
- Other devices can look but not change anything: kingdoms are founded, renamed and edited on the computer that runs
  the server, or from another device once you have set a password and signed in with it.
- `--allow-host NAME` lets the page be opened under a name the server does not know (a router's name for the machine,
  a reverse proxy). The server only answers requests addressed to its own names and only takes changes from its own
  page, so other websites cannot reach it through your browser.

**Password.** The server keeps only a salted hash, in `data/auth.json`. Sign-ins last until the browser closes, or 30
days with "Keep me signed in"; changing or removing the password needs the current one and signs every device out.
Ten wrong tries lock that device out for a minute. The picture service needs no password: it signs its requests with a local key in
`data/auth-local.token`.

### Address options

- `#v=<project key>` opens a town (the key is the folder name under `~/.claude/projects/`); `#p=1` opens a province.
  The address keeps both up to date as you move.
- `?season=summer&hour=21.5` forces a season or time; `?season=winter>spring&tday=2` holds a day of the turn between
  two seasons (`tday` 1 to 3). F5 locks the next season and F6 steps through the times of day.
- `?weather=clear|wet|storm`, `?snow=0..1` and `?fog=0..1` hold the weather, snow depth and morning mist.
- `?zoom=1.3&cx=1354&cy=1000&ui=0` fixes the camera and hides the panels, for screenshots.
- Keys: arrow keys pan, PageUp and PageDown change province.

### How it updates and loads

The server runs the collector every 15 seconds and the page checks for news every 3 seconds, so towns update live.
Other machines (see `remotes` below) are polled once a minute over one kept SSH connection.

The page builds the whole scene on your device behind a loading screen. Painted ground is kept in the browser
(IndexedDB) square by square, and the land and each town's size in local storage, so later loads only redraw what
changed. A first visit downloads about 4 MB of pictures (WebP, with PNG beside them), only the current season's trees
among them. The far half of the map and the close-up detail load in the background.

### Start at login (optional)

**macOS.** `web/com.kingdomofclaude.web.plist` is a launchd template. This fills in your paths, installs it and starts it:

```bash
sed -e "s#__REPO__#$PWD#g" -e "s#__HOME__#$HOME#g" -e "s#__PYTHON__#$(command -v python3)#g" web/com.kingdomofclaude.web.plist > ~/Library/LaunchAgents/com.kingdomofclaude.web.plist && launchctl bootstrap gui/$(id -u) ~/Library/LaunchAgents/com.kingdomofclaude.web.plist
```

To start it with `--tailscale`, add `<string>--tailscale</string>` after the `serve.py` line in the template
before installing it. The log is `~/Library/Logs/kingdom-of-claude-web.log`. To turn it off:

```bash
launchctl bootout gui/$(id -u)/com.kingdomofclaude.web && rm ~/Library/LaunchAgents/com.kingdomofclaude.web.plist
```

**Windows.** Run this in PowerShell from the Kingdom of Claude folder. It puts a shortcut in your Startup folder that
starts the server without a window each time you sign in. For Tailscale, write the Arguments part as
``$s.Arguments = "`"$PWD\web\serve.py`" --tailscale"`` instead.

```powershell
$s = (New-Object -ComObject WScript.Shell).CreateShortcut("$env:APPDATA\Microsoft\Windows\Start Menu\Programs\Startup\Kingdom of Claude.lnk"); $s.TargetPath = (Get-Command pythonw).Source; $s.Arguments = "`"$PWD\web\serve.py`""; $s.WorkingDirectory = "$PWD"; $s.Save()
```

To turn it off, delete `Kingdom of Claude` from the Startup folder (Win+R, `shell:startup`).

### Pictures for other devices (optional)

The front address opens the full page, which builds the whole scene on each device (see [How it updates and loads](#how-it-updates-and-loads)). For
devices that should just look, run the picture service on the machine that serves the site. It keeps the kingdom
loaded in a hidden Chrome and saves pictures to `data/view/`: the whole map whenever it changes (checked every 15 seconds), the map in squares at
half size every 10 minutes, and each town at full size (every minute while it has live work, else every 20 minutes or
as soon as it changes). **`/view.html`** shows those pictures at once as one map: zooming in brings the closer
pictures in over it (drag, scroll or pinch to zoom, click a village to fly in). Needs Google Chrome or Microsoft Edge
(it finds either in its usual place; set `KV_CHROME` to the browser's path otherwise) and Node 22 or newer.

`/view.html` also asks the service for a live view: the full page streamed from a hidden tab, with the device's
drags, clicks and zooms played into it. It lags, takes as long to start as the page takes to load, and needs about
1.5 GB of memory and two cores per view on the serving machine (at most 2 at once), which is why the front address
draws on the device.

```bash
node web/render.mjs
```

To start it at login on a Mac, fill in the template as above (on Windows, make a second Startup shortcut the same
way, with `(Get-Command node).Source` as the target and `web\render.mjs` as the argument):

```bash
sed -e "s#__REPO__#$PWD#g" -e "s#__HOME__#$HOME#g" -e "s#__NODE__#$(command -v node)#g" web/com.kingdomofclaude.render.plist > ~/Library/LaunchAgents/com.kingdomofclaude.render.plist && launchctl bootstrap gui/$(id -u) ~/Library/LaunchAgents/com.kingdomofclaude.render.plist
```

Idle it uses a few percent of a core and about 1 GB of memory. In the pictures, people, smoke and water only move
when a new picture arrives. Its log is `~/Library/Logs/kingdom-of-claude-render.log`.

### What the collector reads (metadata only)

`collector/collect.py` scans `~/.claude/projects/*/**.jsonl`. From each line it reads only `type`, `timestamp`,
`isSidechain`, `cwd` (the working folder, to tell which project a session belongs to), the message's id, the token
counts in `message.usage`, and whether a user line is a tool result (so that only real prompts are counted). It never copies message text, prompts, tool output, titles (`customTitle`) or `lastPrompt`.
Byte offsets are saved in `data/collector-state.json`, so later runs read only new lines. The generated feed is
`data/activity.json`, and `data/growth.json` keeps how each project's totals grew (numbers only: a sample at most
every 5 minutes, the last 100). All of `data/` is git-ignored: never commit it.

- Git worktree folders (`…--claude-worktrees-…`) fold into their parent project.
- A session started in your home folder counts for the project it mostly worked in: a project folder
  that has sessions of its own, or else the top folder of a git repository. Only the rest stay in
  **Home**.
- Settings > Sessions and towns lists your sessions on this computer (when each ran, how long, how big; never what
  was said) and lets you put any of them in another town, or in the wilds. The choice is kept in `data/places.json`;
  pick Automatic to undo it.
- Scratch and tmp folders and `ssh-*` folders each become a **homestead** out in the wilds (one per session), with sizes only.
- "Tokens" means input + output + cache-creation tokens. Cache reads are left out.
- Other services, if a kingdom counts them, are read the same way (times, working folder and token counts only):
  Codex CLI from `~/.codex/sessions`, Gemini CLI from `~/.gemini/tmp`, and a local model from
  `~/.kingdom-of-claude/local/*.jsonl`, one file per session with lines like
  `{"timestamp": ..., "cwd": ..., "input_tokens": ..., "output_tokens": ...}` (Ollama's `prompt_eval_count` and
  `eval_count` work too). Their work joins the village of the project folder it was done in.

Run it by hand with `python3 collector/collect.py` (once) or `python3 collector/collect.py --loop 15`.

### Configure (`config/projects.json`)

Keys are folder names under `~/.claude/projects/` (your project's path with every non-alphanumeric character as `-`).

```json
{
  "rename":  { "-Users-me-code-my-app": "My App" },
  "hide":    ["-Users-me-code-secret-thing", "outskirts"],
  "remotes": [{ "name": "Laptop", "host": "me@laptop.local" }],
  "fold":    { "Laptop:-Users-me-clients-": "Laptop:-Users-me-clients" }
}
```

- `rename` gives a village a display name.
- `hide` takes a folder key, a display name, or `"outskirts"` to drop the homesteads.
  If the file goes missing or has a mistake in it, the last version that worked stays in force, so nothing hidden
  comes back by accident; to stop hiding anything, save `{}` in it.
- `remotes` lists other machines to include over SSH (key login, `python3` on the far side). Their projects merge into
  same-named villages here.
- `fold` folds every remote folder that starts with a prefix into one village, so sub-folder names never show.

The next collector run (within 15 s) picks up changes. Start from the blank `config/projects.example.json`:
copy it to `config/projects.json`, which git ignores, since it holds your own project names.

### Files

- `web/`: the browser version: `serve.py`, `index.html`, `village.js` (world, layout, ground, rendering) and `art3d.js`
  (the 3D art kit); `auth.js` is the optional password's settings and sign-out; `render.mjs` and `view.html` are the
  picture service and its viewer.
- `collector/collect.py`: the activity collector.
- `config/projects.json`: renames, hides, remotes and folds (copy `config/projects.example.json`; git ignores it).
- `data/`: generated feed, offsets, kingdoms and pictures (git-ignored).
- `assets/`: the painted textures, trees, animals and props in `assets/gen/`, and the villager sprite sheet.

### Contributing

Fork it, point it at your own Claude Code history and build. Before you push, check that `data/` holds no
generated files and that `config/projects.json` and any screenshots don't show project names you'd rather keep private.
