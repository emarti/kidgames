# Race — plan

The design decisions are summarized in `docs/race_LLM.md`.

## Phases
- [x] 1. Scaffold + wiring:
  - server host/sim/tracks and `server.js` registration
  - `Dockerfile` stage + gateway copy
  - Caddy redirect + WebSocket proxy
  - landing card
  - Lightsail restart + boot scripts
  - client menu → play
- [x] 2. Race flow: grid → 3-2-1 countdown (all ready / Start now) → racing → finished podium → Race Again; per-player pause parking; late join at the start line.
- [x] 3. Obstacles: flying cones, bumps (0.2 s air), slingshot launcher, tunnels (silhouettes + headlights), Monaco corner speed caps.
- [x] 4. Items: visible per-lane pickups (first come, 4 s respawn), Item button, solar / fire / rain, catch-up bonus.
- [x] 5. Car types (civic, semi, bumper car, hot dog) and colors (blue, red, silver, gold, yellow), gentle bump, optional bots.
- [x] 6. Tracks (Speedway Oval, Monaco), minimap, parallax, synth SFX, docs.

## Next / after playtest
- [ ] Third track (TBD with the user).
- [ ] Tune speeds, lap length (about 20 s per lap now; `SPEED_SCALE` 1.65 → ~60 s for 3 laps), catch-up strength, bot difficulty.
- [x] Default lap count is 3 (options 3/5/7).
- [x] Continuous steering (cars can sit between lanes), half-speed cruise with no input, semi fastest and all cars close in stats.
