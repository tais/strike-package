# Strike Package: notes for working on the code

A browser game in Three.js: a realistic take on *Raptor: Call of the Shadows*. Four jets, three loads each, pods and engines to buy, four levels and a seven-day campaign.

- Play: https://tais.github.io/strike-package/
- What the player sees and how it plays: `README.md`. Read it first.
- Decisions, status and what comes next: `PLAN.md`.
- This file: the rules the owner has set, how the code fits together, and the traps that already cost time.

## Rules from the owner

These were decided while building. Don't change them without asking.

- **Realistic, no sci-fi.** Real jets, weapons and sensors. The one exception is the tanker drone, which also restocks and repairs.
- **Browser and Three.js.** No Electron or Tauri. If it ever goes native, it becomes a Godot game.
- **Everything is made in code:** aircraft, vehicles, textures and sound. No bought or binary models. Jets should look as close to the real ones as possible.
- **Arrow keys steer, and nothing else does.** Letters are for weapons and systems, Space fires the cannon, Shift is full throttle. No WASD.
- **Simple in the middle of a fight.** Two weapon keys (F for aircraft, G for the ground) and the jet picks the weapon. Touch a tanker and you are restocked at once. No menus, no long texts.
- **Few enemies, enough ammunition.** Lighter loads meet more tankers.
- **Beast mode is never locked behind money.** Extras are.
- **Stealth has to matter,** and a missile from behind must be beatable with a hard turn.
- **Keep the pace fast and the camera zoomed out.** Both were changed on request.
- **Ships stay in deep water.** They once sailed through islands.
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
- **`src/campaign.ts`**: `orders()` changes a mission to fit the state of the war, `endDay()` closes a flight.

### Two sets of axes

This is the part that is easiest to get wrong.

- **The jet's axes:** x is right of the route, y is up, and ahead is **-z**. All of the simulation thinks this way. `world.anchor` is the distance flown along the route.
- **The map:** fixed, north is -z. The landscape, scorch marks, craters, wreckage and particles live here.
- `Frame` in `sim/route.ts` converts between them (`mapX`, `mapZ`, `localX`, `localZ`). It turns while the route bends.
- In the renderer, whatever moves goes in `stage.rig`, which carries the jet's axes over the map.

A mission file gives `x` and `s`: along the route when `placed` is `route`, or plain map positions when it is `map` (Convoy).

### Code style

- Node runs the simulation by stripping types, so imports need the `.ts` ending. No enums and no constructor parameter properties.
- Shaders are written in TSL (`three/tsl`), never GLSL. They have to work in WebGPU and in WebGL 2.
- Short names, dense lines, and comments that say why in plain English.
- Text for players is short, plain and in sentence case.

## Adding things

**Enemy:** numbers in `data/enemies.json`, a model in `src/render/models/` and a line in `FACTORY` (`models/index.ts`). Aircraft also go in `AIR_KINDS` (`sim/data.ts`), and anything that needs level ground goes in `PADS` (`sim/map.ts`). Behaviour goes in `sim/world.ts`.

**Level:** a file in `data/missions/`, imported and listed in `MISSIONS` (`sim/data.ts`). It picks a `kind` (`strike`, `defend`, `intercept`), a `look` (`render/looks.ts`) and a terrain (`sim/terrain.ts`: coast, sea, mountain, valley). For the campaign, also add it to `GAIN` and `campaignMissions` (`campaign.ts`) and to `PINS` (`ui/theatre.ts`). Each load in `data/jets.json` can have a line about it under `on`.

**Jet:** `data/jets.json`, `JetId` (`sim/data.ts`), a shape in `render/models/jets.ts`, a sound in `audio.ts`, two of them in `newWar` (`campaign.ts`), and `fits` in `data/extras.json`.

## Traps

**Speed**
- The graphics card prepares a program the first time it draws a new kind of thing, and that freezes the game for a moment. `Stage.lay()` therefore draws one of everything before takeoff. **Anything new that can first appear in mid-flight has to be added there,** or to `Landscape.samples()` if it belongs to the country.
- Ground, plants, roads, houses and water use the cheap lighting in `render/light.ts` (`matte()`, `wet()`). They fill the screen, so don't give them standard materials.
- Tiles of country are built in slices by a generator with a time limit per frame. Keep the `yield`s in anything heavy you add.
- Take models away with `release()` (`models/kit.ts`), not just `removeFromParent()`, or memory grows with every flight. The set made by `lay()` is kept on purpose: releasing it throws the prepared programs away.
- The game lowers its own sharpness when frames come late (`Stage.pace()`) and remembers it in the browser. Switch that off when you measure or compare pictures.

**Correctness**
- `missionMap()` remembers maps by mission id and `variant`. If you change a mission in code, give it a new `variant` or you get the old map.
- The player's roll and pitch are only for show. How the jet flies comes from its speed sideways and up.
- Spawns are numbered by their order in the mission file, and the campaign saves those numbers. Reordering them moves the wrecks in a campaign that is already running.
- The save is in localStorage under `strike-package`. `main.ts` also reads the older name `f35-prototype`; keep that.
- Voices come from the computer (`speechSynthesis`), so they differ per browser. A normal pace is a rate of about 1; faster was too fast.

## Testing

### Balance

`npm run balance 10 0.25 all convoy` flies Convoy ten times with every jet and load at Training level. Use `1` instead of `0.25` for Combat. There are three pilots: `passenger` does nothing, `novice` is clumsy, `veteran` is good.

Expect this, from ten flights each, so a difference of 10 to 20 points can be chance:

- The passenger never wins.
- The veteran wins every flight of Depot raid, Convoy and Radar belt, at both levels.
- The novice wins 70 to 100% at Training and mostly 50 to 100% at Combat on those three.
- Bomber intercept is uneven. The F-35A does badly there with small bombs (veteran 0 to 20%) and in beast mode (10 to 60%), while the A-10C wins every flight, though the level is meant for the F-15EX. Nobody has looked into why yet.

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

- `setPilot((world) => input)` flies with your own code. `takeoff()` is the real button, with the loading step; `fly()` does it in one go.
- Three.js draws a scene only once per animation frame. Wait for a `requestAnimationFrame` before every `draw()`, or it does nothing and timings look far too good.
- To find mid-flight freezes, count calls to `gl.linkProgram` after takeoff. It should stay at zero in all four levels.
- For memory, fly each level a few times and compare `g.stage.renderer.info.memory`. It should stay level.

### Still open

So far speed was only measured without a real graphics card, and nobody has tried a gamepad. How the sound mix comes across needs the owner's ears. He plays in Firefox on a Mac, so test there first.

## Next

In no fixed order: a wingman you can send at a target, bad weather, and the F/A-18E with carrier takeoffs and landings (the carrier is already modelled).
