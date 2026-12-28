# Strike Package

A modern take on the loop from *Raptor: Call of the Shadows*: fly, fight, get paid, re-arm. Real jets and weapons, no sci-fi.
Six jets, three weapon loads each in up to three mixes, pods and engines to fit, six levels, a campaign where you earn your jets and an arcade mode. See [PLAN.md](PLAN.md) for what comes next.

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
| Turn | A, D | Left stick |
| Climb, dive | W, S | Left stick |
| Full throttle | Shift | LT |
| Cannon | Space | RT |
| Hit the locked aircraft | J | A |
| Hit the locked ground target | K | X |
| Flares and chaff | L | B |
| Next target | H | Y |
| Pause | Esc | Menu |
| Sound on or off | M | |
| Radio on or off | V | |

Left hand on WASD, right hand on H, J, K and L. Next target switches the kind you last fired at, aircraft or ground, or the other kind if there is nothing else to choose there.

## Campaign

Switch between Campaign, Single missions and Arcade at the top of the briefing. The campaign gives you seven days to destroy the depot, and every flight at a mission you haven't won yet takes one.

- You start with the F-16V and $5 million. The other jets cost between $12 million (A-10C) and $60 million (F-35A), and stay yours in every later campaign.
- You earn money for what you destroy, more for winning a mission, and $10 million for winning the campaign. Combat pays one and a half times as much as Training, Veteran twice as much and Ace two and a half times.
- Missions you have won can be flown again for money. That takes no day. At the same or an easier level it pays half; at a harder one you get the full rate.
- Weapons, fuel and repairs cost you nothing. The debrief shows what they cost Uncle Sam.
- Pods, tanks and engines are paid at takeoff. Take one off again and you get all your money back, so you can try anything.
- What you destroy on the ground stays destroyed. Jets you lose are gone: there are three F-16Vs and two of each other jet.
- Winning Radar belt means no early warning and half the fighters everywhere else.
- Winning Bomber intercept gives you one more tanker everywhere else.
- Winning Fleet attack clears the enemy ships from the way to the depot. Ships you sink stay sunk, also if you lose.
- Winning Convoy silences two missile sites at the depot.
- Winning B-52 escort means no fighters or attack helicopters on the way to the depot.
- You can go for the depot on day one. It is just much harder.
- Turning back from the pause screen also costs a day.

In single missions and arcade mode every jet and every extra is free.

## Pilot levels

- **Training:** hits do a quarter of the damage, and tips appear as you fly.
- **Combat:** full damage.
- **Veteran:** more fighters, and they shoot sooner.
- **Ace:** the most fighters and missile sites, the quickest crews, and hits do a quarter more damage.

All four also work in arcade mode, where the B-52s you escort take less punishment with every level.

## Arcade

The same six levels with far more enemies, three times the weapons and pods of guided rockets, with the laser that steers them. You play for points, so the budget and the campaign stay as they are.

- Hold a weapon key and the jet keeps firing, one shot for each new target.
- It is busy in the air and on the ground: about 50 aircraft and 170 ground targets on Depot raid, 50 and 150 on B-52 escort, 30 and 170 on Radar belt, 100 (half of them drones) and 90 on Bomber intercept, up to 20 and 40 on Convoy, and a few patrol boats and two corvettes around the ships on Fleet attack, which take several runs with everything you carry.
- Kills within four seconds of each other form a chain, and a chain multiplies your score, up to eight times.
- The best score for each level is kept in the browser.

## Levels

- **Radar belt:** night in snowy mountains, seen through night vision goggles. Slip through or fight past a belt of missile sites, and destroy two long-range radars and a command bunker. Twice the valley splits in two around a ridge: pick a side.
- **Bomber intercept:** dusk over open sea. Seven raids head for your carrier group, from quick Su-34s to Tu-22s, Tu-95s, a swarm of 24 Shahed drones and a Tu-160 with its own Su-35s, and each bomber launches a missile when its countdown ends. The last ten seconds count down in big numbers at the top. A launched missile can still be shot down. The fleet survives three hits, and every four drones that get through count as one.
- **B-52 escort:** early morning. Four B-52s fly to an enemy airfield, and Su-35s slip in behind them to use their guns. Shoot them off, and race ahead to take out the missile sites on the way. Before the airfield they close up into two pairs, one behind the other. If at least two bombers make it, they carpet bomb it while you watch.
- **Depot raid:** cross the coast and the hills and destroy two missile shelters. The route bends over the map on the way.
- **Fleet attack:** morning on the northern sea, against a carrier, a battlecruiser, two destroyers and a missile submarine. You make attack runs: straight over the ships, out of their range, around in one wide, fast turn, and back. First the two destroyers, then the cruiser and the submarine, then the carrier. The first four lie in pairs, so one pass covers two, and you keep coming back until they have sunk: about five good passes with three or four full loads, and tankers on the way. They fire missiles straight up out of the deck, flak and gatling guns, and fighters take off from the carrier until you wreck its deck. The cruiser and the submarine launch at your own fleet as you come in on them, right in front of you, with a countdown: shoot those missiles down, because the fleet survives three hits.
- **Convoy:** five friendly vehicles are stuck in a desert valley. The route flies a wide figure of eight over them while tanks, gun trucks and helicopters close in ahead of you, in five waves, and fighters and attack helicopters wait for you in the bends. You win if any vehicle is left, and every one saved pays extra.

The route turns by itself. You move left and right of it, and up and down.

## How it plays

- **Jets:** the F-35A hides, the F-16V hunts radars, the F-15EX carries the most missiles, the F/A-18E does a bit of everything, the F-14D reaches furthest with its Phoenix missiles and sweeps its wings back when it speeds up, the A-10C takes hits and has the biggest gun. Every jet has a beast mode.
- **Carrier:** the F/A-18E and F-14D start Depot raid from the catapult and end Bomber intercept with a landing. The jet comes down by itself: you only steer it through the gates. Off the path, the screen says what is wrong and which key to press, for example TOO HIGH and the down key. The third wire pays the most, and missing the ship costs nothing.
- **Loads:** pick a size, then what it is mostly for: aircraft, the ground, or both. If a mix has too few bombs to destroy the target, you get more of them. Only on Bomber intercept can you fly without any.
- **Weapons:** one key hits aircraft, one hits the ground. The jet picks the target and the right weapon, and saves the big bombs for the shelters. Want another target? H switches to the next one.
- **Stealth:** the red rings on the display show where each radar can see you right now. Weapons under the wings and open bay doors make them grow, and hills block them. Fighters don't know where you are until a radar finds you. Kills made unseen in a stealthy jet pay extra.
- **Warning beeps:** slow beeps mean a radar is searching for you, quicker ones that it has you locked, and very fast ones that a missile is on its way. When they turn into one constant tone, the missile is about to hit: turn hard and drop flares.
- **Launches:** long-range missiles and the ones from ships are thrown straight up, tip over and only then light their engine. That second is your warning.
- **Missiles:** a steady turn doesn't help. When TURN flashes, throw the stick hard left or right and the missile overshoots. Another key drops flares and chaff together. Except in the A-10, full throttle outruns heat seekers fired from behind.
- **Height:** low hides you behind terrain but puts you in range of guns. High is out of reach of guns and gives bombs more range.
- **Night:** guns and shoulder-launched missiles have to spot you by eye, so in the dark they notice you later, unless your afterburner is lit.
- **Chain reactions:** fuel tanks and loaded launchers blow up a moment later and take whatever is beside them along.
- **Laser:** guided rockets and the F-14D's laser bombs follow a laser from your jet. You see it as a thin red beam. A real one is invisible without night vision.
- **Targeting camera:** the F-35A, and any jet with a targeting pod, shows an infrared picture of the target until the weapon hits.
- **Bombers:** a Su-34 or Tu-22M3 falls to one AIM-120, a Tu-95 needs two and a Tu-160 four. The Tu-22M3 and Tu-95 have a gun in the tail that covers a cone right behind them. The Su-34 jams your radar, so locking takes longer, and may turn on you after its launch. All of them drop flares and chaff now and then, which can cost you a missile.
- **Fighters:** a Su-35 flying straight at you fires a short burst from its cannon. Don't stay in front of it.
- **Voices:** the jet warns you ("Missile incoming!"), once for each attack and at most every half minute, and the controller calls out what matters. There is a pause between calls that only urgent ones break, so the beeps come first. They use the voices built into your computer, and the game picks the best one it finds. On a Mac you can download far better ones for free: look for the system voice in the Accessibility settings, and get an English voice marked Premium or Enhanced, such as Ava, Zoe or Evan. Restart the browser afterwards. The voices are always English. If your computer has no English voice, Chrome and Edge use one over the internet; in Firefox the voices stay off until you add English speech in the Windows settings (Time & language, Speech).
- **Engine damage:** with two engines, one starts to smoke below 75% hull. Below 50% it quits and the jet is slower, and below 25% the other one smokes too. A single engine keeps running, but smokes more and more and sputters below 25%. An engine that is badly hurt also loses its afterburner: with two engines one side goes below 75%, which leaves a much smaller boost, and the other below 25%. A single engine loses it below 50%. A tanker gets a dead engine going again. Enemy aircraft smoke in the same way.
- **Restocking:** fly into a tanker drone (blue) and you instantly get back weapons, cannon rounds, flares and fuel. It also fixes the engine, radar and controls and restores half the hull. Lighter loads meet more of them. On Bomber intercept one also comes to you when your missiles are gone and your shells are half spent, and on Fleet attack when you are out of bombs.
- **Extras:** pods, tanks and engines. In the campaign, targeting and jamming pods can be shared between jets; the rest is per jet. Anything hung outside costs some stealth and turning.
- **Beast mode:** every station full. It is never locked behind money.

## Where things are

| Path | What it holds |
|---|---|
| `data/` | Jets, weapons, enemies and the mission, as plain JSON. Change numbers here. |
| `src/sim/` | The rules: flight, radar, missiles, enemies. No graphics, so it can be tested on its own. |
| `src/render/` | Everything you see. The aircraft are modelled in code in `src/render/models/`. |
| `src/ui/` | Briefing, cockpit display and debrief. |
| `src/campaign.ts` | What carries over between the days of the campaign. |
| `src/hangar.ts` | The campaign's money: unlocking jets, and paying for extras. |
| `src/audio.ts`, `src/radio.ts` | All sound, made on the fly, and the spoken calls. |
| `tools/` | Test pilots that fly the mission automatically. |

`npm run balance` flies the mission many times with each load and prints how often each pilot wins.
`npm run balance 40 0.25` does the same at Training level, and `npm run balance 40 1 f16v` flies only one jet. Add a level and extras like this: `npm run balance 40 1 a10c convoy sniper,tanks`. For arcade mode: `npm run balance 10 1 fa18e convoy none arcade`. Instead of the number for damage you can name a pilot level: `npm run balance 10 ace f16v convoy`. A mix goes last: `npm run balance 10 1 f16v convoy none normal air`.

`npm run build` makes a finished copy in `dist/` that any plain web server can host.

## Not exact on purpose

- The tanker is modelled on the MQ-25, which only passes fuel. Getting weapons and repairs from it is invented, and a real F-35A refuels through a boom instead of a hose.
- Distances and speeds are compressed so a fight fits on the screen.
- Weapon prices, radar ranges and signatures are rounded game values, not published figures.
- Uprated A-10 engines and the Tamur valley are made up. The other extras are real, but some are not in service yet on that jet, such as the F-35's new engine core.
- Vehicles drive faster than real ones, to match the compressed distances.
- Aircraft are drawn larger than life next to the landscape.
- The enemy ships on Fleet attack sail far too close together, and a real submarine would dive.
- Arcade loads are three times what the jets can really carry, and the F-14D never carried guided rockets.
- The F-14D left service in 2006, and its Phoenix missile in 2004. They are here because it's an F-14.
- A real Tu-160 would launch from far outside the range of any fighter. Here it comes close enough to stop.
