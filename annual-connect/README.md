# Global Field Kick Off — a living constellation of commitments

A wall of portraits and commitments that runs itself on a conference screen and can be explored by hand on a
laptop, tablet or phone, with the pages needed to collect the commitments and ship the finished wall.

## From entries to the internal wall

Three pages and one small backend collect the entries in the open; the finished wall is then frozen into a
folder and shipped as a plain nginx image with no backend at all.

| Page | Who uses it | What it does |
|---|---|---|
| `join.html` | Everyone, on their phone, no login | Name, vertical, commitment and a photo. The photo is cropped and shrunk in the browser and saved in the same record as the words, so nothing needs matching or cleaning later. A person can change their own entry from the same phone. |
| `index.html?k=…` | The organiser only | The wall, reading the database. New entries arrive within about twenty seconds; hidden ones leave. |
| `review.html` | The organiser, with a passcode | Hide, show, correct or remove entries; open and close entries; **Bake the wall**; delete everything. |

1. **Collect.** Deploy the collecting site (below) and share the link to `join.html`.
2. **Watch and review.** Open the private wall from the review page. Hide anything that should not be on a big screen.
3. **Bake.** On the review page, close entries and press **Bake the wall**. It downloads `wall-data.zip`: every
   entry that is not hidden, with its photos. No tokens, nothing hidden, nothing else.
4. **Ship.** In the Equinix copy of this repository, unzip `wall-data.zip` into `annual-connect/` (it makes
   `annual-connect/wall-data/`), then `git add -f annual-connect/wall-data`, commit, and push to Equinix Internal Git.
   The `Dockerfile` at the repository root builds the image.
5. **Clean up.** Once the internal wall is confirmed, press **Delete everything** on the review page.

**The baked folder holds real names and photos. It is ignored by git here so it cannot reach the public GitHub
repository by accident; `git add -f` is only for the Equinix copy.**

### Collecting on Cloudflare

The collecting site is one Cloudflare Worker (`../cloud/worker.js`) with one D1 database. It serves these pages
and answers `/api/*`. The free plan's database holds 500 MB, room for roughly 4,000 entries with photos.

```
cd cloud
npm install
npx wrangler login
npx wrangler d1 create gfko-wall           # copy the database_id it prints into wrangler.toml
npx wrangler deploy                        # prints the site address
npx wrangler secret put ADMIN_PASSCODE     # the review passcode
npx wrangler secret put WALL_KEY           # any long random word: it makes the wall link private
```

Then, at the address `wrangler deploy` printed:

- entry page: `/join.html` (this is the link, or QR code, to share)
- review page: `/review.html`
- private wall: `/?k=<WALL_KEY>` (the review page links to it)

Without `WALL_KEY` anyone who has the entry link could find the wall by removing `join.html` from the address.
With it, the plain address shows sample people only. The table is created on first use; there is nothing else to set up.

To run all of it on your own machine: put `ADMIN_PASSCODE=…` and `WALL_KEY=…` in `cloud/.dev.vars`, then
`npm run dev` in `cloud/` and open `http://localhost:8787/join.html`. **Testing → Add sample people** on the
review page fills the wall with fictional people so you can see it full; delete everything afterwards.

### The Docker image

```
docker build -t gfko-wall .                 # from the repository root, after unzipping the bake
docker run --rm -p 8080:80 gfko-wall        # http://localhost:8080
```

`nginx:stable-alpine`, port 80, health check at `/healthz`. The image holds the wall page, three.js, the font, the
music and the baked entries, and makes no request outside itself. It does not contain the entry or review pages.
The build stops if there is no baked data; `--build-arg SAMPLE=1` builds it with the sample people instead. If the
platform needs a non-root container, the two lines to change are noted at the top of the `Dockerfile`.

### Things to set before real use

- **Verticals.** `src/config.js` holds a placeholder list. Replace it with the real ones, in the order they should
  run along the stream. The stream is grouped by vertical, each reach as long as its share of the people.
- **The consent line** on the entry page, and the character limits, are in the same file.

### What the open entry page means

Anyone with the link can submit, as anyone. The server accepts plain text and a JPEG of limited size and nothing
else, entries can be closed, and there is a ceiling on the total, but there is no identity check. The review page
is the safeguard for the big screen. No email address is collected.

## Run it

No build step is required for development. Serve the folder with any static server and open `index.html`:

```
npx serve .          # or python3 -m http.server
```

`node tools/build.mjs` writes `dist/index.html`, the wall as a single self-contained file (scripts, three.js, the
font and the demo portrait pool inside it), and copies it to `/docs/index.html` at the repository root for GitHub
Pages. That copy only ever shows the sample people. The collecting site and the Docker image do not use this build;
they serve `index.html` and its folders as they are.

GitHub Pages: Settings → Pages → Source "Deploy from a branch" → branch `main`, folder `/docs`.
The page is then at `https://<owner>.github.io/<repository>/` and accepts the URL parameters below.

### URL parameters

| Parameter | Values | Meaning |
|---|---|---|
| `mode` | `guided` (default on large screens), `explore` (default on touch and narrow screens) | Guided display runs itself; personal exploration waits for the viewer. |
| `n` | `0`, `30`, `300` (default), `1000`, up to `1200` | Shows the sample people, this many of them. Validation sizes, not attendance claims. |
| `sample` | `1` | Shows the sample people even where real entries exist. |
| `k` | the wall key | On the collecting site, opens the private wall. |
| `dev` | `1` | Shows development controls: simulate an arrival, a surge of five, a shared intention, switch dataset size. Shift+D toggles them too. |
| `display` | `1` | Audience display mode: development controls are never available. |

Keyboard: `Escape` closes a promise or dialog, `/` opens search. "All commitments" is the accessible list view.

## What is real and what is simulated

- **Where the people come from.** The wall looks for baked entries beside the page (`wall-data/data.json`), then
  for the collecting site (`api/wall`), and shows the sample people only when it finds neither, as on GitHub Pages
  and in previews.
- **Sample data.** Every sample name and commitment is fictional and generated deterministically in `src/data.js`.
  "Simulate arrival" adds a fictional person locally. "Add sample people" on the review page stores the same
  fictional people in the database, for testing.
- **Real photos** arrive in colour and are shown in black and white by the wall, so they sit in the same room as
  everything else. The stored photo is untouched.
- **Portrait pool.** Twelve portraits, generated with an image model for this prototype, graded to one
  monochrome treatment. They are reused across the sample people with per-print mirroring and tonal
  variation, and the pool is disclosed here on purpose. No real staff photographs are used.
- **Themes** are assigned explicitly in the sample data. There is no live clustering. Related commitments
  in "A shared intention" share an assigned theme and are chosen by spatial proximity.

## Architecture

| File | Responsibility |
|---|---|
| `src/config.js` | The event name, the verticals, the limits and the consent line. |
| `src/source.js` | Chooses where the people come from: baked folder, collecting site, or sample. All three give the wall the same adapter. |
| `src/data.js` | The sample adapter. `createLocalAdapter()` exposes `list()`, `subscribe()`, `simulateArrival()`, `setEligible()`. |
| `src/join.js`, `join.html` | The entry page. |
| `src/review.js`, `review.html` | The review page and the bake. |
| `../cloud/worker.js` | The collecting site: API and database. |
| `../Dockerfile`, `../deploy/nginx.conf` | The finished wall as an image. |
| `src/layout.js` | Deterministic home positions from contribution id and theme. Stable across revisits, resizes and arrivals. |
| `src/sequencer.js` | Presentation state machine: `GUIDED_OVERVIEW`, `GUIDED_FOCUS`, `GUIDED_THEME`, `GUIDED_ARRIVAL`, `MANUAL_EXPLORE`, `MANUAL_FOCUS`, `PAUSED`. One timer at a time, fair rotation, arrival queue. Timing defaults live in `TIMING`. |
| `src/scene.js` | three.js rendering. One instanced draw call for all portraits (up to 2,000; real photos live on sheets of 800, made as needed, and the person on the stage gets their full-size photo), depth fade, dimming, occlusion handling, bounded camera tweens, viewpoint save and restore. |
| `src/app.js` | DOM wiring: the four views, search, list view, modes, input, reduced motion, development controls. |

The focused commitment is always real DOM text, never canvas, so it is readable, selectable and
available to assistive technology.

## The stream

A band of portraits rises small out of a planet horizon on the far left, runs across the frame and bends
forward toward the viewer on the right, where the prints are large, layered and softly out of focus at the
very front. Each person has a deterministic phase and offset in the stream; nothing is recalculated when it
moves. One shared progress value advances the whole procession; prints fade out past the viewer and re-enter
at the horizon, so the loop is seamless.

In guided view the stream advances slowly on its own (`STREAM_PERIOD` in `src/layout.js`). The mouse wheel, a
trackpad, a touch drag, or the left and right arrow keys move it forward and back with gentle easing and no
momentum; doing so takes manual control and pauses the guided sequence, and the stream then holds where you
leave it. Selecting a portrait stops the stream and brings that commitment forward; closing it restores the
exact position. "Resume guided view" restarts the automatic journey. Automatic features are drawn only from
the readable front of the stream. The camera stays broadly still.

## Choreography (branch `annual-connect-magic`)

Five moments layered on the stream. All of them use one extra per-print light channel and one horizon uniform;
none of them add particles or decoration.

- **Dawn.** On load the screen is dark except the horizon rim. The rim brightens, the prints come up along the
  stream from the horizon to the front, and the title and controls arrive last. Seven seconds on the guided display, four in personal exploration, none with reduced motion. `?dawn=0` skips it. The guided sequence
  starts when dawn ends. Development control: Replay dawn.
- **The travelling light.** A warm pulse leaves the horizon (which flares a little) and runs the length of the
  stream in about eleven seconds, once a minute or so while nothing is featured. Development control:
  Travelling light.
- **The crowd makes way.** When a promise is featured, the prints around it move aside so the chosen portrait
  has room, and close again on exit. Occlusion fading is kept for anything strictly in front.
- **The stage.** A featured promise no longer stops the stream or moves the camera. The chosen print lifts out
  of the flow onto a stage in front of the camera, right of centre (upper half on a phone), while the text
  takes the title's place on the left and the stream keeps flowing behind, quieter. Closing lowers the print
  back into its slot, wherever the stream has carried it. Shared intentions still frame the group in place.
- **The closing.** Shift+C, `?closing=1`, or the development control. The stream stops, every print lights in
  turn from the horizon to the front over nine seconds and stays faintly lit, and the title becomes
  "Our commitments. Made." Resume guided view ends it.

## Sound

The wall plays one piece of music, quietly, on a loop.

- **The track.** `assets/music/global-field-kick-off.mp3`: a three-minute instrumental generated with ElevenLabs
  Music v2.5 through Higgsfield. Prompt: "Uplifting, warm, cinematic instrumental for a conference installation
  about people making commitments together. A gentle piano motif over soft strings and a light pulsing synth,
  steady 84 bpm, hopeful and human, building slowly without ever becoming loud or dramatic. No vocals, no big
  drum hits. Soft beginning and soft ending so it can loop seamlessly." Check the licence terms of the generating
  account before using it at a public event.
- **Starting it.** Browsers do not allow sound to start by itself. The music begins at the first click, tap or
  key press anywhere on the page, and the page says so until then. **Sound** in the bottom row, or the **M** key,
  turns it off and on; turning it off is remembered. On the conference display the operator clicks once.
- **Behaviour.** A slow fade in and out, a breath across the loop point, a gentle lift during the closing, and a
  fade away when the page is hidden.
- **Changing it.** Replace the file, or list several in `TRACKS` at the top of `src/audio.js` to play them in
  turn. Level and fade times are constants in the same place.
- **If it cannot be played as a file.** The page decodes it and loops it through Web Audio. If that fails too, a
  built-in ambient bed, synthesised in the browser, plays instead and the page says so. It is a stand-in.
- **Deploying.** The build copies the track to `/docs/assets/music/`, beside the page. The single-file
  `dist/index.html` needs the same folder next to it wherever it is hosted. The preview build
  (`dist/artifact.html`, not committed) carries the track inside the page.

## The stream carries pictures only

No excerpts or names float over the stream. Words appear only when a person is brought forward. A shared
intention is shown as the group of portraits, connected and lit, under the theme's name.

## Motion contract (defaults, for tuning)

Overview gap 10–15 s · focus transition 2 s · reading time `max(12, 5 + words/2.5)` s · return 1.8 s ·
breathing interval 4.5 s · shared intention 16 s · arrival 11 s. Manual input always wins; automation
resumes only through "Resume guided view" or "Guided view".

## Not done yet

Event readiness on the actual display hardware: frame rate has only been checked in a software renderer, not on a
real graphics card with 1,500 people.
