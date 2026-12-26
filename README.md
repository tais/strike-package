# Strike Package

A modern take on the loop from *Raptor: Call of the Shadows*: fly, fight, get paid, re-arm. Real jets and weapons, no sci-fi.
Four jets, three weapon loads each, pods and engines to buy, four levels and a campaign that links them. See [PLAN.md](PLAN.md) for what comes next.

## Play it

In your browser: https://tais.github.io/strike-package/

Or download `play.html` and double-click it. It needs nothing else, not even the internet.
Money, extras and the campaign are saved in the browser, separately for each of the two.

## Work on it

You need Node.js 22.12 or newer.

```
npm install
npm run dev
```

The game opens in your browser and reloads as you change files. Run `npm run standalone` to rebuild `play.html` after a change.

Every push to `main` builds the game and puts it online (`.github/workflows/pages.yml`). This needs one setting, once: Settings, Pages, Source: GitHub Actions.

Add `?webgl` to the address to force the older WebGL 2 graphics, for example if something looks wrong.

## Controls

| Action | Keyboard | Gamepad |
|---|---|---|
| Turn | Left, right arrow | Left stick |
| Climb, dive | Up, down arrow | Left stick |
| Cannon | Space | RT |
| Hit the locked aircraft | F | A |
| Hit the locked ground target | G | X |
| Flares and chaff | C | B |
| Next ground target | T | Y |
| Full throttle | Shift | LT |
| Pause | Esc | Menu |
| Sound on or off | M | |
| Radio on or off | V | |

## Campaign

Switch between Campaign and Single missions at the top of the briefing. The campaign gives you seven days to destroy the depot, and every flight takes one.

- What you destroy on the ground stays destroyed. Jets you lose are gone: you start with two of each.
- Winning Radar belt means no early warning and half the fighters everywhere else.
- Winning Bomber intercept gives you one more tanker everywhere else and clears the enemy ships from the way to the depot.
- Winning Convoy silences two missile sites at the depot.
- You can go for the depot on day one. It is just much harder.
- Turning back from the pause screen also costs a day.

## Levels

- **Radar belt:** night in snowy mountains. Slip through or fight past a belt of missile sites, and destroy two long-range radars and a command bunker. Twice the valley splits in two around a ridge: pick a side.
- **Bomber intercept:** dusk over open sea. Six raids of bombers head for your carrier group, and each bomber launches a missile when its countdown ends. A launched missile can still be shot down. The fleet survives three hits.
- **Depot raid:** cross the coast and the hills and destroy two missile shelters. The route bends over the map on the way.
- **Convoy:** five friendly vehicles are stuck in a desert valley. The route flies a figure of eight over them while tanks, gun trucks and helicopters close in, in five waves. You win if any vehicle is left, and every one saved pays extra.

The route turns by itself. You move left and right of it, and up and down.

## How it plays

- **Jets:** the F-35A hides, the F-16C hunts radars, the F-15EX carries the most missiles, the A-10C takes hits and has the biggest gun. Every jet has a beast mode.
- **Weapons:** F hits aircraft, G hits the ground. The jet picks the right weapon and saves the big bombs for the shelters.
- **Stealth:** the red rings on the display show where each radar can see you right now. Weapons under the wings and open bay doors make them grow, and hills block them. Fighters don't know where you are until a radar finds you. Kills made unseen in a stealthy jet pay extra.
- **Missiles:** a steady turn doesn't help. When TURN flashes, throw the stick hard left or right and the missile overshoots. C drops flares and chaff together. Except in the A-10, full throttle outruns heat seekers fired from behind.
- **Height:** low hides you behind terrain but puts you in range of guns. High is out of reach of guns and gives bombs more range.
- **Night:** guns and shoulder-launched missiles have to spot you by eye, so in the dark they notice you later, unless your afterburner is lit.
- **Chain reactions:** fuel tanks and loaded launchers blow up a moment later and take whatever is beside them along.
- **Targeting camera:** the F-35A, and any jet with a Sniper pod, shows an infrared picture of the target until the weapon hits.
- **Bombers:** a Tu-22M3 falls to one AIM-120, a Tu-95 needs two. Their tail guns cover a cone right behind them.
- **Voices:** the jet warns you ("Missile, six o'clock"), the controller calls out what matters. They use the voices built into your computer.
- **Restocking:** fly into a tanker drone (blue) and you instantly get back weapons, cannon rounds, flares and fuel. It also fixes the engine, radar and controls and restores half the hull. Lighter loads meet more of them.
- **Extras:** buy a pod, tank or engine once and it is yours. Targeting and jamming pods can be shared between jets; the rest is per jet. Anything hung outside costs some stealth and turning.
- **Money:** you pay for what you fire and for repairs. Beast mode is never locked, extras are.

## Where things are

| Path | What it holds |
|---|---|
| `data/` | Jets, weapons, enemies and the mission, as plain JSON. Change numbers here. |
| `src/sim/` | The rules: flight, radar, missiles, enemies. No graphics, so it can be tested on its own. |
| `src/render/` | Everything you see. The aircraft are modelled in code in `src/render/models/`. |
| `src/ui/` | Briefing, cockpit display and debrief. |
| `src/campaign.ts` | What carries over between the days of the campaign. |
| `src/audio.ts`, `src/radio.ts` | All sound, made on the fly, and the spoken calls. |
| `tools/` | Test pilots that fly the mission automatically. |

`npm run balance` flies the mission many times with each load and prints how often each pilot wins.
`npm run balance 40 0.25` does the same at Training level, and `npm run balance 40 1 f16c` flies only one jet. Add a level and extras like this: `npm run balance 40 1 a10c convoy sniper,tanks`.

`npm run build` makes a finished copy in `dist/` that any plain web server can host.

## Not exact on purpose

- The tanker is modelled on the MQ-25, which only passes fuel. Getting weapons and repairs from it is invented, and a real F-35A refuels through a boom instead of a hose.
- Distances and speeds are compressed so a fight fits on the screen.
- Weapon prices, radar ranges and signatures are rounded game values, not published figures.
- Uprated A-10 engines and the Tamur valley are made up. The other extras are real, but some are not in service yet on that jet, such as the F-35's new engine core.
- Vehicles drive faster than real ones, to match the compressed distances.
- Aircraft are drawn larger than life next to the landscape.
