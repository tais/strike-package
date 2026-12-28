# Strike Package: notes for working on the code

A browser game in Three.js: a realistic take on *Raptor: Call of the Shadows*. Six jets, three loads each, pods and engines to fit, six levels, a seven-day campaign where jets are earned, and an arcade mode.

- Play: https://tais.github.io/strike-package/
- What the player sees and how it plays: `README.md`. Read it first.
- Decisions, status and what comes next: `PLAN.md`.
- This file: the rules the owner has set, how the code fits together, and the traps that already cost time.

## Rules from the owner

These were decided while building. Don't change them without asking.

- **Realistic, no sci-fi.** Real jets, weapons and sensors. The one exception is the tanker drone, which also restocks and repairs.
- **Browser and Three.js.** No Electron or Tauri. If it ever goes native, it becomes a Godot game.
- **Everything is made in code:** aircraft, vehicles, textures and sound. No bought or binary models. Jets should look as close to the real ones as possible.
- **One set of controls.** WASD steers, Space fires the cannon, Shift is full throttle, and the right hand rests on J (aircraft), K (ground), L (flares and chaff) and H (next target). There used to be a second set around the arrow keys; the owner had it taken out. Pressing an arrow key only says which keys steer.
- **Simple in the middle of a fight.** Two weapon keys (J for aircraft, K for the ground) and the jet picks the weapon. One key for the next target (H) is there for who wants it, never needed: it works on the kind last fired at (`World.hand`), or on the other kind when there is nothing else to choose there. Touch a tanker and you are restocked at once. No menus, no long texts.
- **Few enemies, enough ammunition.** Lighter loads meet more tankers, and on Bomber intercept one comes when the jet runs low. Arcade mode is the exception the owner asked for: keep its crowds and triple loads out of the normal game.
- **Money only in the campaign.** You start with the basic jet (F-16V) and unlock the rest. Won missions can be flown again, and harder levels pay more. Weapons and repairs are only shown as a cost ("On Uncle Sam's tab"), never charged. Extras can be tried and handed back for the full price. Everywhere else all jets and extras are free.
- **Beast mode is never locked behind money.**
- **Newest version of each jet** (F-16V, F-15EX, F/A-18E). The F-14D is the classic, with the weapons it really carried.
- **The night level has its own look,** night vision that is always on. No key for it.
- **Stealth has to matter,** and a missile from behind must be beatable with a hard turn.
- **Keep the pace fast and the camera zoomed out.** Both were changed on request.
- **The menu fits without scrolling.** Whatever you add to it, check it in low windows too (see Testing).
- **Dark menus.** They were cream paper once, and that was too bright. The colours are at the top of `style.css`; the route map darkens itself in `ui/chart.ts`.
- **Ships stay in deep water.** They once sailed through islands. Fleet attack has no islands at all.
- **Fleet attack goes in stages, from the outside in, as attack runs.** Straight over the ships, two in line where it can, out of their range, and back. No tight circles around the fleet, and not away from the ships for long either: about 17 seconds. Its gatling guns spray and seldom hit, and its other weapons don't reach far.
- **Cruise missiles at our own fleet start in front of the jet,** on the way in to the ship that launches them. Far away you can't shoot them down.
- **A light, realistic load sinks the fleet in about four full loads** and five good passes. The heavier ones need about three.
- **Turns between runs are wide and fast,** and look natural: the jet banks into them, never slides sideways, and the camera stays right behind it.
- **Arcade ships must not sink from one full drop.** The big ones take several runs. Only a few small boats around them.
- **Not too much shooting.** Constant shell fire sounded like one endless gatling gun, so arcade bursts are half as long and twice as strong (`thin` in `world.ts`).
- **The beeps matter most.** Voices are backup: a pause between calls, and the missile call at most every 30 seconds.
- **No load without bombs where there is something on the ground** (`bombs()` in `sim/data.ts`). Only Bomber intercept allows it.
- **Tail guns only where the real bomber has one:** Tu-22M3 and Tu-95, not the Su-34 or Tu-160.
- **Names:** the game is Strike Package. Don't name the game or a level after the F-35, and don't bring back "Coastal strike".
- **Git:** commit and push only when asked. A push to `main` puts the game online.
- Keep replies short and plain.

## Commands

Needs Node.js 22.12 or newer.

| Command | What it does |
|---|---|
| `npm install` | Once, after cloning |
| `npm run dev` | Starts the game and reloads it on every change |
| `npm run typecheck` | Checks types. There is no other linter |
| `npm run balance` | Test pilots fly the missions, without graphics |
| `npm run standalone` | Rebuilds `play.html`, the version that runs by double-clicking |
| `npm run build` | Type check and the build that goes online, into `dist/` |

Before a commit: `npm run typecheck`, `npm run standalone`, then play or test what changed. `play.html` is generated but committed, so it goes stale if you skip that step.

Pushing to `main` runs `.github/workflows/pages.yml`, which builds and publishes the game.

## How it fits together

```
data/*.json  ->  src/sim/  ->  src/render/  +  src/ui/  +  src/audio.ts, src/radio.ts
 numbers          rules         picture        text         sound
```

- **`src/sim/`** is plain TypeScript without graphics or browser features, so Node runs it directly. `World` in `world.ts` is one flight: `step(dt, input)` moves it on and fills `world.events`.
- **`src/render/stage.ts`** reads the world and draws it. It never changes the world.
- **`src/main.ts`** holds the loop, the save and the modes: briefing, loading, flying, paused, debrief. It passes `world.events` to the picture, sound, radio and display.
- **`src/campaign.ts`**: `sortie()` gives the mission as it will be flown: `harder()` (`sim/ace.ts`) makes it tougher for Veteran and Ace, `orders()` fits it to the state of the war. `endDay()` closes a flight. `again()` is a mission already won, `rate()` what it pays now.
- **`src/hangar.ts`**: the campaign's money. Ticking an extra costs nothing, `pay()` at takeoff does, and `handBack()` returns it. `priceK` in `data/jets.json` unlocks a jet; `costK` is only what losing one costs Uncle Sam.
- **`src/sim/engines.ts`**: `wear()` says what a damaged engine does: smoke, quit or sputter, and `reheat()` how much of the afterburner is left. `World` uses it for the jet's speed (`p.out`, `p.weak`), `Stage.engines()` for the smoke of every aircraft. `ENGINES` in `models/index.ts` has the places of the enemies' engines, and `glows()` in `models/kit.ts` draws all nozzles of an aircraft as one thing and can put one out.
- **`src/sim/arcade.ts`**: `arcade()` fills a mission with more enemies, on top of `harder()`, and makes hits on our B-52s count for more with each level (`frail`), `arm()` and `toughen()` change the load and the jet. The rest of the game asks `mission.arcade`. Arcade flights never touch the budget or the campaign.
- **Loads:** `loadouts` in `data/jets.json` are sizes, each with up to three `mixes` (`air`, `even`, `ground`). `loaded(load, mix, mission)` in `sim/data.ts` gives the stores. It moves to another mix when the chosen one can't break the mission's hardened targets (`hardTargets`, `breaks`).
- **`src/sim/fleet.ts`** (`HULLS`): the enemy ships' sizes, guns, launchers and roofs, shared by the rules and `render/models/fleet.ts`. `stepWarship` in `world.ts` steams and shoots, `wound` takes their weapons out one by one, `launchAtFleet` sends cruise missiles, `stepFlightDeck` and `stepTakeoff` send up fighters.
- **`Rounds`** in `sim/route.ts`: a route of attack runs. The world has its own copy (`world.rounds`), drawn a few runs ahead. `plan()` is called every step with the ships still afloat and draws the rest again when a target has been passed or has sunk, even halfway through a turn. `add()` first looks for another ship straight ahead (`LINE`, a run with `on`), then tries turns left and right and takes the cheapest: a long enough run-in, away from ships of later stages, and preferably with a pair of ships in line. `passes()` are the runs behind a turnaround, which the tankers go by. `nominal()` in `missionMap()` only draws the map, as if every run sank its ship.
- **Turns of a circling route** (`Rounds`, and routes with a `loop`) build up and ease out over `EASE` metres, and `fast()` says where the jet opens the throttle (`p.rush`), limited in `world.ts` by `SWEEP`, or `SWING` on Fleet attack. After changing `EASE` or a turn of Convoy, its `loop.to` and the second turn's `s` have to be worked out again, or the figure of eight doesn't close.
- **How tough the ships are:** `tough` in the mission times `World.heavy`, which goes by the load: a little in the normal game, a lot in arcade mode. After changing `tough`, change the factor in `arcade.ts` the other way, or arcade changes with it.
- **The size of the menu:** a low window gets a tighter layout from the media queries at the end of `style.css`, and `fitMenu()` in `ui/screens.ts` works out the zoom from the size of the window, with room for the longest texts. The map takes what is left.
- **`src/sim/deck.ts`**: the sizes and places on the carrier, shared by the rules and the model. `World.deck` runs a launch or a landing. `ON_PATH` is how far off the glide path still counts, `ball()` in `ui/hud.ts` draws the help.

### Two sets of axes

This is the part that is easiest to get wrong.

- **The jet's axes:** x is right of the route, y is up, and ahead is **-z**. All of the simulation thinks this way. `world.anchor` is the distance flown along the route.
- **The map:** fixed, north is -z. The landscape, scorch marks, craters, wreckage and particles live here.
- `Frame` in `sim/route.ts` converts between them (`mapX`, `mapZ`, `localX`, `localZ`). It turns while the route bends.
- In the renderer, whatever moves goes in `stage.rig`, which carries the jet's axes over the map.

A mission file gives `x` and `s`: along the route when `placed` is `route`, or plain map positions when it is `map` (Convoy and Fleet attack).

### Code style

- Node runs the simulation by stripping types, so imports need the `.ts` ending. No enums and no constructor parameter properties.
- Shaders are written in TSL (`three/tsl`), never GLSL. They have to work in WebGPU and in WebGL 2.
- Short names, dense lines, and comments that say why in plain English.
- Text for players is short, plain and in sentence case.

## Adding things

A new jet or level also changes the counts in `README.md`, at the top of this file, and twice in `index.html`: that text is what a link preview shows.

**Enemy:** numbers in `data/enemies.json`, a model in `src/render/models/` and a line in `FACTORY` (`models/index.ts`). Aircraft also go in `AIR_KINDS` (`sim/data.ts`), and anything that needs level ground goes in `PADS` (`sim/map.ts`). Behaviour goes in `sim/world.ts`. If it shoots a gun at the jet, `FOES` in `audio.ts` says which one you hear. For aircraft `tail`, `jam` and `flares` in the JSON switch on a tail gun, radar jamming and random decoys. A fighter with `"close": true` in a raid stays beside the biggest bomber.

**Models:** measure, don't guess. Every aircraft was once drawn from memory, and they all came out looking like an F-22: wings and fins too far forward, fins too big, no frames in the glass. Now each is measured from a three-view drawing (Wikimedia Commons has one of nearly every type). Check a new shape from above, from the side and from the front beside its drawing. In `models/kit.ts`:
- `loft()` makes bodies from cross-sections, `foil()` makes a wing from cuts at its span, `framed()` puts the frame around the glass and `bend()` slants an intake.
- `slab()` makes a vehicle or a ship's bridge from its side view, `rod()` a beam between two points, and `painted()` lays the camouflage over the whole vehicle.
- `fine()` doubles the detail and is for the jet you fly only: up to 50,000 triangles. Enemies stay under about 12,000 for aircraft and 2,500 for vehicles. `coarse()` halves it, for the jets parked on the carrier.
- Weapons get their pylons by themselves: `pylons()` in `jets.ts` measures how far the wing is above them. If you move a wing, move the weapons in `HANGS`, `PODS` and `FITTED` along.

**Level:** a file in `data/missions/`, imported and listed in `MISSIONS` (`sim/data.ts`). It picks a `kind` (`strike`, `defend`, `intercept`, `escort`, `ships`), a `look` (`render/looks.ts`) and a terrain (`sim/terrain.ts`: coast, sea, mountain, valley). For the campaign, also add it to `GAIN` and `campaignMissions` (`campaign.ts`) and to `PINS` (`ui/theatre.ts`). Each load in `data/jets.json` can have a line about it under `on`. `pay` scales what the level earns. An `escort` level has `bombers` (places in the formation), `attacks` (groups of fighters by distance), `need` (how many must make it), `drop` (the middle of where they bomb) and `train` (where they close up into pairs, and the two lines they then fly). What the bombs should hit has to lie within about 30 metres of those lines. A raid with `swarm` sends that many drones. A `ships` level has `launches` (`every`: at least so many seconds between two), `flights`, `tough` and `route.laps`, one for each stage: `r` is the radius of the turns and `out` how far the jet flies on behind the last ship of a pass. Every ship has a `stage`. Two ships of one stage about 750 metres apart, north and south of each other, make a pair for one pass; keep at least 600 metres to the line of another stage. `launchWhenSeen` launches `HATCH` metres before the ship. The first ship lies straight ahead of the start, about 90 metres to the left of the line, because it steams in a circle. After moving ships or changing `laps`, put `length` (over the target of the sixth run) and the tankers' `s` (350 metres before a pass begins) right again, from the runs in `missionMap()`. `hunters` are who waits in the bends of a circling route.

**Jet:** `data/jets.json`, `JetId` (`sim/data.ts`), a shape in `render/models/jets.ts`, a sound in `audio.ts`, and `fits` in `data/extras.json`. In `jets.ts` it also needs, for every load and mix, a line in `HANGS` with as many weapons as the JSON says, and a line in `FITTED`, `MAKERS` and `PODS` (the arcade rockets). With `"carrier": true` it launches and lands on the ship. A new weapon needs a model in `makeMunition` (`enemies.ts`), a place in the list in `Stage.lay()`, and for ground weapons a place in `pickSurface()`. `"laser": true` draws the beam.

## Traps

**Speed**
- The graphics card prepares a program the first time it draws a new kind of thing, and that freezes the game for a moment. `Stage.lay()` therefore draws one of everything before takeoff. **Anything new that can first appear in mid-flight has to be added there,** or to `Landscape.samples()` if it belongs to the country.
- Ground, plants, roads, houses and water use the cheap lighting in `render/light.ts` (`matte()`, `wet()`). They fill the screen, so don't give them standard materials.
- Tiles of country are built in slices by a generator with a time limit per frame. Keep the `yield`s in anything heavy you add.
- `Stage.settle()` draws the opening view behind the loading screen until frames come on time. Without it Firefox froze for up to half a second right after takeoff, which felt like dead controls.
- Take models away with `release()` (`models/kit.ts`), not just `removeFromParent()`, or memory grows with every flight. The set made by `lay()` is kept on purpose: releasing it throws the prepared programs away.
- The shadow map is 4096 wide, or 2048 once sharpness has dropped (`Stage.shade()`). It moves in whole dots along the sun's axes, or edges crawl while flying. The sun stands to the side on purpose: from behind the camera, every shadow hides behind its own object.
- The game lowers its own sharpness when frames come late (`Stage.pace()`) and remembers it in the browser. Switch that off when you measure or compare pictures.

**Correctness**
- A wreck may only explode once (`down`). The ground under it shifts by a hair while the route bends, and it used to blow up again every frame: that was the gatling sound, together with a blast noise that tore 62 times a second.
- Shapes in `models/` go through `once()`. A turning radar that was merged anew for every ship left six shapes behind per flight.
- A sunk ship stays where it stopped while the others steam on in circles, so leave room: no two hulls may touch at any moment of the circle.
- Missiles with `cold` are thrown out first and light after 1.05 seconds (`stepCold`). Until then they can't steer or hit.
- `missionMap()` remembers maps by mission id and `variant`. If you change a mission in code, give it a new `variant` or you get the old map.
- The player's roll and pitch are only for show. How the jet flies comes from its speed sideways and up.
- Spawns are numbered by their order in the mission file, and the campaign saves those numbers. Reordering them moves the wrecks in a campaign that is already running.
- The save is in localStorage under `strike-package`. Nobody was playing yet, so there is no conversion of older saves: one without the basic jet is ignored and the player starts fresh. Once people play, renaming a jet or a mission will need one.
- Voices come from the computer (`speechSynthesis`), so they differ per browser and can't go through a radio filter. `quality()` in `radio.ts` ranks them by name and skips the joke voices a Mac lists next to the good ones. Only English voices may speak: first one on the computer itself, then one over the internet (Chrome and Edge bring those), then an old robot, and otherwise nobody (`voiceless`). Without a voice of our choice the browser takes the system's own, and on a Dutch Windows a Dutch voice read the calls.
- The sea is drawn by `waterMaterial()`: three crossing trains of waves, with `calm` for the mountain valley. More foam quickly looks like a gale.
- Clouds must never hide an enemy. Their strength is `cloud` in `looks.ts` times the factor in `Stage.drawClouds()`.
- The grain of the night look is laid out in whole pixels. Any other size gives a woven pattern on screen.
- Explosions are worked out sample by sample in `src/blast.ts`: `blast()` is the torn roar and `boom()` the deep bass under it, each with its own way out and limiter (`bang`, `deep`), because together the bass squashed the blast. `forge()` makes three of each size at the start. Two things the owner heard as wrong, and why: a bass note that falls in pitch is a drum, "something dropping on the ground", so nothing in there has a tone; and a sound that fades from the first instant is a thud, so a blast holds its strength for a moment. Earlier ones with bright noise and falling bits hissed like a whip. The owner asked for more bass twice and likes the B-52s' bombs, so all explosions follow those: dark, the boom well above the roar, and thunder that rolls away (`thunder`). `BOMB` is locked: leave it as it is. One explosion is one blow: `settle()` takes out every swell after the hit, the echoes in it come within a twentieth of a second, and the small fireballs that follow a big one (`later` in `stage.ts`) make no sound. All of those were heard as a second explosion. The bass is pushed until it bends, or small speakers play nothing of it.
- Each new explosion pushes the older ones down (`rolling` in `boom()`), and the more there are the softer they start (`crowd`). Without that a busy arcade fight becomes one rumble. When you compare loudness, weigh it as the ear does: most of what an explosion adds is bass, which hardly counts.
- Gun sounds come in two kinds, and the owner picked by ear which gun gets which. The M61 and all enemy guns are separate shots as in Whisper Mode (`GUNS`, `record()`, `shot()`), at about a third of the real pace. The F-35A and the A-10C run at the real pace and melt into one tear (`TEARS`, `reel()`, `open()`, `shut()`). Both follow `p.burst`, so they start and stop with the rounds, and both go round the compressor.
- The A-10C fires long bursts: 55 rounds in 0.85 seconds with 0.6 of rest. That is the same average as the 20 rounds it had before, so it didn't get stronger.
- Enemy guns are only heard when they shoot at you (`by` in the `gun` event), one at a time, for at most 0.9 seconds, and then 2.2 seconds of quiet (`foeGun`). That comes to 1 to 4% of a normal flight and 3 to 11% in arcade mode. Without those limits it is one endless gatling again.
- A launch is a woosh (`launch()`): air that swells, opens and closes again, without a crack at the front. The owner picked two by ear: `MISSILE`, deep and long, for real missiles (`big` in the `launch` event), and `ROCKET`, short and sharp, for the APKWS and most of what comes at you. An enemy's S-300, ship missiles and cruise missiles get the big one when their motor lights. A salvo gets softer the more missiles leave at once. Bomb releases, flares and the carrier do start hard (`knock()`, `slam()`), or they sound like puffs.
- A hit on the jet is a heavy shell striking it (`hit()`, `HOLE`): a snap, tearing skin and a blow, without any tone. The owner turned down a puff of hiss, a dull knock and a ring of metal that went ping.
- A radio call has no click and no hiss around it, only the voice. They went out while looking for a sound that ticked and hissed, which turned out to be the small explosion.
- Enemy tracers are long and thin (`drawBullets` in `stage.ts`). Short and thick with a glow on the nose, they looked like little missiles.
- No sound when a weapon locks: it went off 300 times in an arcade flight. The radar warning is how the owner wants it: slow beeps while searched, quicker ones when locked, very fast ones for a missile, and a constant tone in its last second (`World.breakNow`, the same moment TURN flashes). One sound at a time, however many there are, and the voice calls a missile once per attack. The B-52s' bombs have a sound of their own, `bomb()`: deep and slow, because 13 of them a second through `boom()` sounded like a rattle. The warnings go round the compressor (`alarm`), or the cannon pushes them down.
- The Su-34's glass is painted on its cockpit hump (`panes`, `glaze()` in `bombers.ts`), not a separate canopy. A normal pace is a rate of about 1; faster was too fast.

## Testing

### Balance

`npm run balance 10 0.25 all convoy` flies Convoy ten times with every jet and load at Training level. Use `1` instead of `0.25` for Combat. There are three pilots: `passenger` does nothing, `novice` is clumsy, `veteran` is good. Name a level instead of the number (`training`, `combat`, `veteran`, `ace`) to get its extra enemies too. After the level come the extras and the word `arcade`: `npm run balance 4 1 fa18e convoy none arcade`. A mix goes last, after `arcade` or `normal`: `... none normal air`. Every jet on every level takes a while, so run them side by side, one process per level and jet: six flights of two jets on all levels take about 20 seconds that way.

Expect this, from four to eight flights for each load, so a difference of 20 points can be chance:

- The passenger never wins.
- The veteran wins every flight on every level, at both levels of difficulty, with every mix.
- At Training the novice wins 75 to 100%, and nearly always 100%.
- On Fleet attack the veteran wins every flight at every level, also in arcade mode, in about two minutes (three to five in arcade). The novice takes two and a half to four, and wins 100% at Training and 67 to 100% at the other levels. In arcade mode the novice wins 33 to 100% at Combat, and 0 to 100% at Ace.
- At Combat the novice wins 50 to 100% on Convoy, 63 to 100% on Radar belt and 75 to 100% on Bomber intercept. Depot raid is 55 to 100%, except beast mode in the F-16V and F-35A (25 to 50%). B-52 escort is 67 to 100%, except beast mode (33 to 67%).
- At Veteran the veteran still wins every flight, except now and then in the A-10C on Bomber intercept. The novice wins about 90% on Radar belt and Bomber intercept, 60% on Convoy and B-52 escort, and 45% on Depot raid.
- At Ace the veteran wins nearly every flight. Beast mode loses one now and then on Depot raid, and in the A-10C on Bomber intercept. The F-14D's `fleet` load is too light for Convoy. The novice wins about 70% on Radar belt, 45% on Bomber intercept, 35% on Convoy, and rarely on B-52 escort and Depot raid.
- On Bomber intercept `onCall` in the mission file sets when a tanker comes by itself; calling at any number of shells makes the level too easy.
- In arcade mode the levels work the same way: at Ace the veteran wins everything but Convoy, and Bomber intercept in the A-10C (0 to 67%). `more` in a wave keeps arcade from doubling the extra tanks; doubled, nobody saved the convoy in the A-10C. On B-52 escort the veteran always wins, and the novice about 60% at Combat, 40% at Veteran and 5% at Ace.
- In arcade mode at Combat the veteran wins every flight of Depot raid, Radar belt, Bomber intercept and B-52 escort, and the novice about 33 to 100% (15 to 40% in the F-14D on Bomber intercept). On Convoy the veteran sometimes loses with beast loads, also without fighters: that is a flaw of the test pilot. Boats make Bomber intercept hard very quickly: with 96 instead of 33 the novice never won.

### In the browser

Open the dev server with `?test` and the game doesn't run by itself. `window.game` controls it instead, and the page title becomes `ready` when it can be used. `&seed=3` makes a flight repeatable and `&webgl` forces WebGL 2.

This flies to the first bend of Radar belt and draws it:

```js
const g = window.game;
Object.assign(g.save, { mission: 'radar-belt', jet: 'f35a', loads: {}, level: 'training', campaign: false });
g.stage.pace = () => {}; g.stage.renderer.setPixelRatio(1);
g.pilot('veteran'); g.fly();
while (g.mode === 'flying' && g.world.anchor < 3300) g.tick(1 / 30);
await new Promise(requestAnimationFrame); g.draw();
```

- `game.sound` plays any sound by itself, such as `sound.boom(2.6, 90)`. Compare loudness in a flight with the version before: in a busy arcade fight the total should stay the same.
- `setPilot((world) => input)` flies with your own code. `takeoff()` is the real button, with the loading step and the bill; `fly()` does it in one go and never pays.
- Three.js draws a scene only once per animation frame. Wait for a `requestAnimationFrame` before every `draw()`, or it does nothing and timings look far too good.
- A hidden browser pane pauses the game and stops its animation frames. For tests, put `Object.defineProperty(document, 'hidden', { get: () => false })` first, and keep the page in view when you time anything.
- To compare speed, draw a batch of frames back to back with `stage.renderer._nodes.nodeFrame.update()` before each `draw()`, then wait for the graphics card (`backend.device.queue.onSubmittedWorkDone()`). That repeats to about 1%. Timing single frames does not.
- To find mid-flight freezes, count calls to `gl.linkProgram` after takeoff. It should stay at zero in all six levels. WebGPU makes a pipeline or two late after certain flights, but those frames take no longer than others.
- For the menu, open it in windows such as 1440 by 780, 1366 by 640, 1280 by 720 and 1000 by 700, in all three modes, and go through all levels and jets. `#screen` should never have more `scrollHeight` than `clientHeight`. Fleet attack in the F-14D has the most text.
- For memory, fly each level a few times and compare `g.stage.renderer.info.memory`. It should stay level.

### Still open

Speed was measured on the owner's Mac with WebGPU in a Chromium browser: 4 to 6 ms a frame at 1280 by 800 and full sharpness. A Firefox without a window, with WebGL 2 at 2048 by 1280, takes 7 to 8 ms. Nobody has tried a gamepad. How the sound mix comes across needs the owner's ears. He plays in Firefox on a Mac, so test there first.

## Next

In no fixed order: a wingman you can send at a target, and bad weather. The new money rules, Veteran and Ace, engine damage, the explosion sounds, the new guns and launches, the drones, B-52 escort, the F-14D, the new landing help, the night look, the second graphics pass, the wider Convoy, Fleet attack, the new launches and the calmer radio still need the owner's playtest.
