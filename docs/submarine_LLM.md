# Submarine — LLM notes

Submarine is a soft PvP hunt-and-evade game for up to 6 players. Players choose a role (`submarine` or `destroyer`) and a team (`orange`, `gray`, `blue`, `yellow`, `water`). The current implementation supports room flow, per-player setup/pause overlay selection, server-authoritative movement/weapons, single-screen arena rendering, shared touch D-pad controls, submarine bubbles, clear-mode readable wakes/trails, low-visibility passive sonar, range-limited active sonar pulses, submarine upward missiles, decorative ocean-floor/sea-life world hooks, side wrapping, room-wide weapon reload and movement-speed settings, kill counts, automatic 20-kill veteran submarine upgrades, and optional server-side computer players.

## Current implementation status

- Implemented: Phase 0 paths/planning, Phase 1 placeholder scaffold, Phase 2 first playable movement, Phase 3 weapons/forgiving hits, Phase 4 setup/team switching, Phase 5 clear visibility baseline, Phase 6 low visibility/passive sonar, Phase 7 active sonar, Phase 8 decorative world content, the post-Phase-8 fog/sonar/missile tuning pass, Phase 9 optional computer control, and the post-Phase-9 polish/settings pass.
- Not implemented yet: gameplay terrain collision/hazards, scoring, richer bot difficulty tuning, and post-playtest content phases.
- Planning source of truth: `submarine/PLAN.md`.

## Where things live

Server:
- `apps/ws/src/games/submarine.js` — WebSocket room host and message routing
- `apps/ws/src/games/submarine_sim.js` — authoritative placeholder state and state mutation

Client:
- `submarine/client/src/net.js` — WebSocket client; waits for `hello_ack` before flushing queued messages
- `submarine/client/src/game/scenes/BootScene.js`
- `submarine/client/src/game/scenes/MenuScene.js`
- `submarine/client/src/game/scenes/PlayScene.js`
- Shared controls package: `packages/touch-controls/`

Infrastructure:
- Static route: `/games/submarine/`
- WebSocket route: `/games/submarine/ws`

## Core loop

- Host tick: every 50ms.
- Server calls `Sim.step(state, now)` at 20 Hz and sends compact client-specific snapshots at 10 Hz while play is active. Paused rooms send only in response to state-changing messages.
- `step()` increments `state.tick`, applies movement/firing for non-paused connected players, clamps or wraps vehicles depending on room settings, advances weapons, handles hits/resets, and updates transient effects.
- Immutable world/team metadata is sent once in `room_joined.staticState`; recurring snapshots omit it and all server-only player/bot fields.
- Clients render authoritative snapshots with velocity-based extrapolation capped at 200ms and send sequenced intent only.

## Protocol

Handshake:
- `{ type: "hello", gameId: "submarine", protocol: 1 }`

Lobby / room messages:
- `create_room`
- `join_room { roomId }`
- `get_rooms`

Setup/control:
- `pause`
- `resume`
- `restart`
- `select_role { role: "submarine" | "destroyer" }` (`boat` and `ship` are accepted as legacy aliases for `destroyer`)
- `select_team { team: "orange" | "gray" | "blue" | "yellow" | "water" }`
- `select_visibility { mode: "clear" | "low" }`
- `set_fog { enabled: boolean }` (compatibility helper; maps to `clear`/`low`)
- `set_wrap { enabled: boolean }` (compatibility helper; the setup UI no longer exposes this and rooms default to wrap on)
- `set_bubbles { enabled: boolean }` (compatibility helper; the setup UI no longer exposes this and rooms default to bubbles on)
- `set_reload { ms: 2000 | 5000 | 10000 }`
- `set_speed { mode: "fast" | "slow" }`
- `add_bot { role, team?, difficulty?, playerId? }`
- `remove_bot { playerId? }`
- `configure_bot { playerId, role?, team?, difficulty? }`

Gameplay input:
- `input { throttle, turn, dive, fire, torpedo?, altFire, sonar }`

Current movement controls:
- `throttle`: `-1..1`, horizontal side-view movement intent (`-1` left, `1` right)
- `turn`: currently reserved/ignored; heading follows horizontal motion
- `dive`: `-1..1`, submarine depth/ballast intent (`-1` rise toward periscope depth, `1` dive/down); destroyers ignore depth and stay surface-only
- `fire`: implemented as the primary weapon. Submarines fire horizontal torpedoes and destroyers drop depth charges. Torpedoes reset enemy submarines only; they should not hit destroyers.
- `torpedo`: accepted as a compatibility alias for submarine primary weapon input; `fire` remains the wire-compatible field.
- `altFire`: implemented for submarines only; launches an upward missile that rises toward the surface. It can hit enemy submarines while rising and explodes near the surface against enemy vessels. Destroyers ignore it.
- `sonar`: implemented; rising edge fires an active sonar pulse if ready. Active sonar briefly reveals in-range targets to the pinger's whole team and reveals the pinger to enemy teams that have a player in range.

Client controls:
- Keyboard: arrow keys or WASD for complete movement: left/right move horizontally, up rises toward periscope depth, down dives; Space fires the primary weapon; `X` launches submarine upward missile; `Q` or `E` fires active sonar. Setup/pause overlay shortcuts are `1` Submarine, `2` Destroyer, `3-7` team colors (Orange, Gray, Blue, Yellow, Water), `F` fog, `Enter` resume, and `P`/`Esc` pause.
- Touch: shared `@games/touch-controls` D-pad + pause button for movement/pause; D-pad left/right move horizontally, up/down controls submarine depth. Phaser enables four active pointers, and held directions are tracked independently so horizontal and vertical buttons can be held together for diagonal movement; opposite presses cancel and each release clears only its own direction. Submarine opts into the shared controls' native directional-touch path: it maps current canvas bounds from native touch coordinates, uses a 12px hit slop and 40px edge margin, and sends direction presses/releases immediately instead of waiting for the frame-based input throttle. This avoids stale Phaser hit bounds and edge-touch loss on older iPad Safari. Pause and right-side Torpedo/Charge, Sonar, and Missile buttons retain their Phaser handlers.
- Setup overlay: start/pause menu selects Submarine/Destroyer, team color, fog on/off, weapon reload time (`2 s` default, `5 s`, `10 s`), and optional computer player slots.

Server to client:
- `hello_ack { gameId }`
- `room_joined { roomId, playerId, staticState, snapshot }`
- `room_list { rooms }`
- `snapshot { snapshot }`
- `error { message }`

Snapshot privacy:
- Low-visibility snapshots are personalized. Teammates and exact enemy contacts include vessel kinematics; ping/shadow contacts include only server-quantized and jittered approximate positions; hidden enemies are omitted.
- Enemy bubbles and out-of-range enemy sonar rings are omitted on the wire. Readable weapons and hit effects remain shared gameplay cues.
- Client input includes a monotonic `seq`; snapshots include `inputAcks`.

## State shape

See `docs/STATE.md` for shared conventions.

Submarine state fields:
- `tick`
- `paused`, `reasonPaused`
- `settings`: `{ wrapX, showBubbles, reloadMs, speedMode }`; `wrapX` and `showBubbles` default on, `reloadMs` defaults to `2000`, and `speedMode` defaults to `"fast"`. Slow mode scales all vessel acceleration and maximum movement speeds to 60% without changing weapon or sonar movement.
- `visibilityMode`: `"low"` by default. In `"low"`, clients render vessels through the team-shared passive-sonar mask; clear mode remains available from setup/pause.
- `world`: `{ w, h, waterlineY, vehicleLength, floor, scenery }`; current default is a single-screen `1800x1200` arena. `floor` contains deterministic decorative ridges, vents, and volcanoes plus `collision: false` and `hazards: false`. `scenery` contains decorative sea life only.
- `teams`: `["orange", "gray", "blue", "yellow", "water"]`; Water submarine solid body colors use a `0.2` alpha multiplier, with their dark outline, structural lines, and propeller/engine rendered at `0.5`; all Water submarine strokes are `1px`. Water destroyers use `0.3`. Local markers and non-vessel gameplay cues retain normal readability.
- `roles`: `["submarine", "destroyer"]`
- `teamColors`: team name to hex color
- `players[1..6]`: `{ id, connected, bot, botDifficulty, botMode, botTargetId, botWaypointX, botWaypointY, botNextThinkAt, paused, role, team, color, killCount, x, y, vx, vy, heading, resettingUntil, respawnHidden, fireReadyAt, sonarReadyAt, missileReadyAt, lastFireInput, lastSonarInput, lastAltFireInput, input }`
- `bubbles`: transient submarine bubble objects
- `torpedoes`, `depthCharges`, `missiles`: active server-authoritative weapon objects. Server hit checks use elongated hull geometry so hits match the longer side-view vessel shapes. Torpedoes wrap horizontally when Wrap is on and expire after traveling `0.75 * world.w`.
- `hitEffects`: transient star/fireworks hit effect objects
- `pulses`: active sonar pulse objects, including `{ id, owner, team, x, y, bornAt, lifeMs, revealUntil, maxRadius }`; clients render pulse rings only for the pinger's team or local enemies inside pulse range.
- `visibility`: full-state visibility mask. Current strategy broadcasts full state plus `visibility.teams[team].contacts[playerId] = { strength, level }`; clients use the local player's team mask to render hidden/ping/shadow/exact contacts in low visibility.

## Design decisions

- Boats are strictly surface-only once movement is implemented.
- Ordinary pause/resume is per-player. One paused human opens their own setup overlay but does not freeze other players, bots, weapons, effects, or scenery.
- Player-facing role label is Destroyer, not Boat. The server keeps `boat` as an accepted alias.
- Submarines should move faster at periscope depth than deep underwater. Current horizontal acceleration and max speed are about 30% faster than the earlier v1 tuning; passive sonar normalizes submarine speed against those higher max speeds.
- Submarine depth changes create bubbles, especially when rising/blowing ballast. Diving from periscope depth is intentionally faster than it used to be.
- Do not add separate Surface/Dive buttons. Up/down arrows or D-pad control depth, and rising stops at periscope depth rather than true surfacing.
- Destroyers sit at the surface with hull straddling/below the waterline and military superstructure above it. Submarines cannot fully surface; their hull stays below the water and only the periscope/mast reaches the surface.
- Submarines and destroyers are drawn as longer side-view silhouettes, roughly 50% wider than the first placeholder vessels. Submarines have a rounded nose and a visible stern propeller, not triangle fins on both ends.
- Submarine rendering uses `SUBMARINE_SILHOUETTE_STYLE` in `PlayScene.js`. The default `la_class` style uses LA-class-inspired minimalist cues: forward sail, tighter bow, stern planes, and a small stern propulsor. Set it to `classic` to restore the earlier symmetric ellipse silhouette.
- Hits trigger a star/fireworks win sound and Snake-style rainbow firework effect around the target, then reset that player after 3 seconds. Infinite lives.
- Same-team weapons do not reset teammates in v1.
- In low visibility, passive sonar is always on and shared within each team. Contacts are based on target speed/noise and distance; stopped vessels vanish at range regardless of depth, fast movement is louder, and very close stopped enemies remain vague pings for playability.
- At periscope depth, submarines and destroyers visually spot each other out to about half the screen width, and that reveal is shared with the whole team. Destroyers visually spot other destroyers out to about two-thirds of the screen width.
- Destroyers are louder than submarines at the same speed. Submarine listeners get a small passive range advantage.
- Active sonar is available to everyone and is range-limited: it reveals in-range targets to the pinger's whole team, and reveals the pinger to enemy teams that have a player in range.
- Active sonar rings should not be a global giveaway; enemy clients outside pulse range should not render the pulse ring.
- Current active sonar tuning: about 9.5s cooldown, 2.5s reveal window, 1.8s visual pulse lifetime, and a 420 world-unit submarine radius. Destroyer active sonar uses a 30% larger radius.
- Primary weapon and submarine upward missile reloads use the room-wide `settings.reloadMs` value: 2, 5, or 10 seconds.
- Enemy resets credit the attacking player or bot with one kill. At 20 kills that player's submarine automatically becomes a veteran submarine: 50% longer, 15% taller, 30% faster in all movement axes, and receives 30% shorter torpedo and missile reloads. It can ram smaller enemy submarines, while teammates and equal-sized submarines remain non-colliding.
- In Fast mode, ordinary torpedoes move at `120` world units per second and veteran torpedoes move at `165`. Weapon movement remains independent of the room movement-speed scale, so Slow currently uses the same torpedo speeds. The launch speed remains constant after firing regardless of depth.
- Keep the hand-set submarine horizontal caps (`179` at the shallow ceiling and `108` deep) separate from calculations of the attainable force/friction equilibrium. Do not replace these tuning caps with derived values.
- Submarine horizontal physics are depth-interpolated across the entire 90-unit band that the game classifies as periscope depth. With `surface = 1 - clamp((y - 324) / 90, 0, 1)`, the simulation uses `acceleration = lerp(99, 172, surface) * scale`, `velocityCap = lerp(108, 179, surface) * scale`, and then updates `vx = clamp((vx + throttle * acceleration * 0.05) * 0.955, -velocityCap, velocityCap)`. Fast mode contributes a scale of `1`; veteran status multiplies the scale by `1.3`.
- At full throttle, the force/friction equilibrium is `0.955 * acceleration * 0.05 / (1 - 0.955)`, and the attainable speed is the smaller of that equilibrium and the depth-interpolated cap. A Fast veteran submarine at `y ~= 393` has an attainable speed of about `160.06`, slightly below its `165` torpedo. Across the full region called periscope depth (`y = 324..414`), Fast veteran attainable speed ranges from about `232.7` at the shallow ceiling to `136.57` at the deep edge; therefore "periscope depth" alone does not identify one speed.
- Kill counts persist through respawns and role changes but reset on room Restart. The veteran upgrade is derived from submarine role plus `killCount >= 20`.
- Depth charges inherit some horizontal ship velocity on drop, then horizontal drift damps out while vertical speed approaches terminal sink speed.
- Submarine upward missile is a separate `altFire` weapon. It rises to the surface, can reset enemy submarines on the way up, and can reset enemy vessels in its smaller surface blast; teammates are ignored.
- Hit regeneration respawns the target at a random role-appropriate location. Regenerated vessels set `respawnHidden: true`, suppressing enemy passive/visual detection until they move, fire, or use sonar; teammates and active sonar can still reveal them.
- Teammates use the exact same team color; same-team vessels may use alpha differences for readability. Water submarine solid body colors apply a `0.2` alpha multiplier, while their dark outline, lines, and engine use `0.5`; Water destroyers use `0.3`.
- The local destroyer can have a thin white outline. Do not draw a white circle/ellipse around submarines.
- World edges wrap horizontally by default; when `settings.wrapX` is false through compatibility messages, submarines and destroyers use hard side bounds. Torpedoes also wrap in wrap mode, but depth charges, missiles, sonar pulses, bubbles, hit effects, scenery, and sea life do not wrap.
- `settings.showBubbles` controls whether new submarine ballast/depth bubbles are created through compatibility messages. Existing wake/trail readability effects are separate. In fog mode, bubbles are visible only to the owner's team; in clear mode, bubbles are visible to everyone.
- The ocean floor, vents, volcano, fish schools, larger fish, dolphin/whale silhouettes, and crab are visual-only scenery. They do not collide, damage, push, hide, score, or affect sonar.
- Clear baseline renders every connected player and projectile for everyone. Same-team vessels share the exact team color and use alpha differences for readability.
- Optional bots consume ordinary player slots, are marked with `bot: true`, and are off by default. Human joins prefer empty slots, then replace the lowest-numbered bot slot if needed.
- Default bot difficulty is `easy`; `normal` is still accepted for compatibility.
- Bots generate server-side `input` before normal movement and reuse the same movement, weapon, sonar, visibility, hit, and reset systems as humans.
- Current bot behavior is intentionally simple: destroyers patrol/search/chase submarines, drop depth charges, use sonar while searching, and dodge upward missiles; submarines patrol depth bands, chase submarines with torpedoes, move under destroyers for upward missiles, use sonar while searching, and evade depth charges. Cross-role attacks deliberately have a small reaction hesitation so destroyer-vs-submarine and submarine-vs-destroyer bots are slightly less effective, without weakening submarine-vs-submarine torpedo behavior.
- In low visibility, bots use their team's contact strengths and should not perfectly target hidden enemies at range.

## Practical editing guidance

- Read `submarine/PLAN.md` before making changes.
- Movement, weapons, clear-mode readability, speed/event-driven low-visibility masking, range-limited active sonar, upward submarine missile, decorative floor/sea-life rendering, optional wrapping/bubble settings, and optional bots are implemented. Server-authoritative terrain collision and active hazards belong to later phases.
- Do not run browser/game tests unless the user explicitly asks; the user will test gameplay manually.
- Do not run host `npm` or `node`; use Docker-only checks when needed.
- Older-iPad D-pad hardening is intentionally enabled only by Submarine. The shared `nativeTouchDirections` option defaults off so other games keep their existing controls. Native direction touches release on touch end/cancel, window blur, visibility loss, and scene shutdown; Submarine also coalesces viewport resize events and refreshes Phaser canvas bounds after Safari layout settles.

## Common pitfalls

- Treating active sonar as global; it is now range-limited and team-shared.
- Reintroducing passive base visibility for stopped vessels; stopped targets should vanish at range.
- Forgetting `altFire` is submarine-only; destroyers ignore it.
- Reintroducing shared/global pause for ordinary pause/resume; pause is local to the player except the initial start overlay metadata.
- Renaming the wire field `fire` outright; keep `fire` compatibility even though the submarine-facing UI says Torpedo.
- Treating decorative sea life as gameplay objects; scenery does not interact.
- Reintroducing reset/appearing circles around vessels; hits already have fireworks and reset state should not add a giveaway ring.
- Letting depth charges, missiles, sonar pulses, bubbles, hit effects, scenery, or sea life wrap around the sides; only vessels and torpedoes should wrap.
- Letting bots use perfect hidden-player knowledge in low fog; they should act from team-shared contacts.
- Forgetting that `connected: true` can mean a human or a bot; check `bot: true` before accepting client input or removing computer players.
- Treating Phase 8 floor scenery as gameplay terrain; movement still uses flat hard bounds.
- Diverging UI role labels from the plan: user-facing role labels should be `Submarine` and `Destroyer`.
- Forgetting that team visibility is shared within a team in the future low-visibility model.
- Making torpedoes/depth charges too punishing; later weapons should be slow, readable, and avoidable.
