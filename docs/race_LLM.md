# Race — LLM notes

Race is a kid-friendly, side-scrolling arcade kart race for up to 4 players (humans plus optional computer cars). Each closed track is "unrolled" into a side-view road with 3 lanes. A minimap shows the real shape (an oval or Monaco). It is a **soft race**: there are real 1st–4th places, but everyone finishes and sees the podium/fireworks, and trailing cars get a small catch-up speed bonus.

Planning checklist: `race/PLAN.md`.

## Where things live

Server:
- `apps/ws/src/games/race.js` — room host (rooms, message routing, 50 ms tick, full-state broadcast)
- `apps/ws/src/games/race_sim.js` — authoritative rules, physics, items, bots, `clientState()` compact view
- `apps/ws/src/games/race_tracks.js` — track data (Daytona-style oval, Monaco). **Add new tracks here.**
- `apps/ws/src/games/race_sim.test.js` — `node:test` suite (run inside Docker; see Verification)

Client (`race/client/`, Vite + Phaser, everything drawn with Graphics, with no image or audio files):
- `src/net.js` — WebSocket client (`gameId: 'race'`). Keeps a server clock offset (`serverNow()`) so the client can evaluate server timestamps such as `airUntil` and `knockedAt`.
- `src/game/scenes/PlayScene.js`:
  - camera that follows the local car (anchored at 30% of the screen width)
  - extrapolation and smoothing of car positions
  - input
  - setup/pause overlay, waiting banner and podium
  - SFX event detection from state diffs
- `src/game/render/background.js` — sky and parallax layers per theme (`speedway`, `harbor`)
- `src/game/render/road.js`:
  - road surface, lane dashes, kerbs, start/finish, corner signs, bumps
  - lane objects: cones, item pickups, slingshots
  - tunnels (a dark back layer and a front portal)
- `src/game/render/cars.js` — `drawCar(g, type, x, groundY, k, color, opts)` for `civic`, `semi`, `bumper`, `hotdog`. Supports silhouette and headlights for tunnels.
- `src/game/render/effects.js` — sunbeam (solar), flames and speed lines (fire/slingshot), rain cloud, shadow, `Confetti`
- `src/game/render/hud.js` — lap/place, held item, minimap, countdown lights, off-screen rival arrows, `TextPool`
- `src/game/audio/sfx.js` — Web Audio synth:
  - engine hum
  - one-shots: boing, bump, twang, whoosh, sparkle, wah-wah, pickup, beeps, fanfare
  - On by default (`localStorage race:soundsEnabled`)

Infrastructure: static route `/games/race/`, WebSocket `/games/race/ws`. Race is wired into `Dockerfile`, `infra/caddy/Caddyfile`, `infra/site/games/index.html`, and both Lightsail scripts.

## Protocol

Handshake: `{ type: "hello", gameId: "race", protocol: 1 }`.

Client → server:
- `create_room`, `join_room { roomId }`, `get_rooms`
- `pause`, `resume` — per player. In the `grid` phase, `resume` means "ready".
- `start_now` — marks the sender ready and starts the countdown right away (grid only)
- `restart` — "Race Again" / "New Race". Returns everyone to the grid and re-pauses humans so the setup screen shows.
- `select_car { carType }`, `select_color { color }`
- `select_track { trackId }`, `set_laps { laps }` — **only in the `grid` phase**
- `add_bot { carType?, color?, difficulty? }`, `remove_bot { playerId? }`, `configure_bot { playerId, carType?, color?, difficulty? }`
- `input { gas, brake, steer: -1|0|1, item?: true, seq }`:
  - `gas`, `brake` and `steer` are held state, resent on change and every 300 ms.
  - `item` is a one-shot edge event.

Server → client:
- `room_joined { roomId, playerId, staticState, state }`. `staticState` contains all track definitions, colors, car types, lap options and timings.
- `state { state }`. This is a compact `clientState()` sent every tick (20 Hz) while the phase is not `grid`, and after every state-changing message. It is about 2 KB with 3 cars.
- `room_list { rooms }`, `error { message }`

## Model

- Position: `dist` is the total distance from the start line, in world units (top speed is about 520 u/s; a car is 120 u long).
  - `s = mod(dist, lapLength)` is the position on the current lap.
  - `lap = floor(dist / lapLength)` is the number of completed laps.
  - The grid is at negative `dist`.
  - A car finishes at `dist >= laps * lapLength`.
- Track features use lap position `s`. Crossing tests use `crossing(from, to, f, L)`, which handles wrap-around.
- `lane` is **continuous**, `0` (far, top of the screen) through `2` (near). The road paints 3 lanes, but holding Up/Down slides the car at `STEER_SPEED` (4 lanes/s × the car's `steer`), and it stops wherever it is let go. Contact uses distances: a cone is hit within `CONE_HIT` (0.4) of its lane, so a car between lanes slips past cones; items and slingshots catch within `PICKUP_HIT` (0.5) of their lane; cars touch within `CAR_WIDTH` (0.6). The client predicts its own steering from local input and smooths everyone's `lane`.
- Phases:
  - `grid` → `countdown` (3 s) → `racing` → `finished`.
  - The countdown starts when every connected human is ready, or when anyone sends `start_now`. Bots always count as ready.
  - The race ends when every connected, unpaused car has finished, or 45 s after the first finisher.
- Places: finished cars rank by `finishOrder`; everyone else ranks by `dist`.

## Gameplay rules (current tuning in `race_sim.js` constants)

- **Speed**: `SPEED_SCALE` (1.65) multiplies every speed, acceleration, braking rate, corner cap and bot look-ahead together, so the whole game can be sped up or slowed down in one place. At 1.65 a 3-lap race takes about 60 s. The client's `BASE_MAX_SPEED` (engine pitch) mirrors it, and the camera anchors the player's car at 22% of the screen width so more road shows ahead.

- **Controls**:
  - Right = gas, Left = brake (no reverse), Up/Down = steer (held).
  - Hands off, a car cruises at half speed (`CRUISE_FRAC` 0.5) and never stops on its own; gas goes up to full speed; brake slows to a stop while held.
  - The Item button (Space/X on a keyboard) uses the held item.
  - P/Esc pauses. Touch uses the shared D-pad with `nativeTouchDirections: true`, plus a big round ITEM button at the bottom left.
- **Car types**: deliberately very similar (`CAR_TYPES`; top speeds within 3%).
  - civic (hatchback): the fastest (top +1.5%) and quickest to accelerate (+3%)
  - hotdog and bumper: the baseline (the bumper pushes a bit harder in bumps)
  - semi: the slowest (top −1.5%), slowest to accelerate (−3%), heavier in bumps, kicks cones farther
- **Colors**: blue, red, silver, gold, yellow. These are race-specific and differ from Maze's palette.
- **Cones**: just for fun. A cone flies off spinning (the client animates it from `knockedAt`, `knockVx`, `knockVy` and `knockSpin`) and there is no penalty. Cones respawn after 6 s. Airborne cars skip cones.
- **Bumps**: span all lanes. The car is airborne for 0.2 s (`airUntil`) and cannot steer in the air.
- **Slingshot ("fling")**: lane-specific. The car is held at the slingshot for 0.4 s (the client draws it pulled back on a stretched band), then launched at ×1.9 speed for 1.2 s.
- **Tunnels**: visual only. A dark cut-away arch; cars inside render as silhouettes with headlight beams and tail lights.
- **Corners** (Monaco): soft speed caps. Cars ease down to the cap and never crash. Fire and slingshot boosts ignore caps. The oval's banked turns are kerbs and banners only.
- **Items**:
  - Pickups are visible: each item spot has one item per lane (shuffled at race start).
  - First come, first served; a taken slot respawns after 4 s.
  - A car holds one item at a time and can't pick up another while holding one.
  - Effects:
    - `solar`: a sunbeam on the car and ×1.25 max speed for 3 s.
    - `fire`: flames out the back, an instant jump to at least 1.5× base speed, and ×1.8 max speed for 1.2 s.
    - `rain`: a rain cloud over every *other* car (bots included), ×0.6 max speed for 3 s.
- **Catch-up**: up to +10% max speed, scaling with the gap to the leader (full bonus at a quarter-lap behind). Players only; computer cars never get it.
- **Car contact**: a gentle bump in the same lane. Cars are pushed apart, weighted by `mass × push`. The rear car slows about 15% (300 ms cooldown).
- **Pause**: per player. The car parks (speed 0, drawn ghosted), keeps its spot, and is ignored for collisions and race end.
- **Late join**: the player spawns at the start line in the middle lane, sees "JOIN THE RACE!", and races as soon as they press Go.
- **Bots**: off by default; added with +/− in setup. Every computer car has a 5% top-speed penalty (`BOT_SPEED_MULT` 0.95) so players win; difficulty only changes how quickly they react. They brake for corners, dodge cones, steer toward items and slingshots, and use items 0.5–2 s after pickup. A leading bot holds onto a rain cloud.

## Practical editing guidance

- Read `race/PLAN.md` first.
- Do not run host `npm` or `node`. Run tests in Docker:
  - `docker run --rm -v "$PWD/apps/ws":/app -w /app node:20-slim node --test src/games/race_sim.test.js`
  - or `docker compose run --rm games-backend npm test`
- Do not run browser automation unless asked; the user playtests on the iPad.
- When adding the third track:
  - Add a `TRACK_DEFS` entry with `points` (the minimap outline; `corner`, `tunnelStart` and `tunnelEnd` vertex flags place zones consistently).
  - Give it a `theme`, and add a background theme in `background.js` if the theme is new.
  - The setup screen lists tracks from `staticState.trackIds` automatically; the "??? soon" button is a placeholder.

## Common pitfalls

- Forgetting that `connected: true` can mean a bot. Check `bot` before applying client input.
- Comparing car positions with raw `dist` for on-screen placement. Use the wrapped lap position (`view.sx(mod(dist, L))`) so lapped cars draw at their physical spot.
- Using `Date.now()` on the client for server timestamps. Use `net.serverNow()`.
- Broadcasting the raw sim state. Always go through `Sim.clientState()`.
- Letting `select_track` or `set_laps` change mid-race (the sim rejects it outside `grid`).
