# Plan

## Idea

Keep Raptor's loop (fly a mission, earn money, re-arm, fly again) and replace the sci-fi with how air combat really works.
Easy handling, realistic weapons and sensors. Single player, keyboard or gamepad, fictional conflict.

| Raptor | This game |
|---|---|
| Phase shields | Staying undetected, flares and chaff, damage to specific systems |
| Near-endless firepower | Real weapon loads |
| Enemies mostly on scripted paths | Radars, missile sites and fighters that react to what they detect |
| Cash per kill | A squadron budget: a wasteful win can lose money |
| 27 levels across three sectors | A campaign map where a destroyed radar stays destroyed |

## Decisions so far

- The game is called Strike Package: the military term for different aircraft sent out together on one mission.
- Three.js in the browser for now. If the game goes native later, it moves to Godot, not Electron or Tauri.
- Local only. Nothing is published or pushed to GitHub.
- Jets are modelled in code, as close to the real aircraft as possible. No bought models.
- Steering is the arrow keys only: turn, and climb or dive. Letter keys are for weapons and flares. Speed is only full throttle.
- Two weapon keys, one for aircraft and one for the ground. No weapon selection.
- Beast mode is never locked behind money. Pods, tanks and engines are bought once with the squadron budget.
- The route can bend and loop. The simulation keeps thinking in "ahead" and "to the side", and turns those axes over the map.
- Tanker drones restock and repair the jet in flight, more often for lighter loads. This is a deliberate exception to realism.
- Jets, weapons, enemies and missions live in `data/` as JSON, so they can be reused in Godot. The code itself would need rewriting.

## Jets

| Jet | Playstyle | Weakness | Status |
|---|---|---|---|
| F-35A | Stealth: pick your moment, strike, leave | Few weapons unless you give up stealth | Playable |
| F-16C | Nimble, and its HARM missiles kill radars from far away | Lightly built, visible to radar | Playable |
| F-15EX | Fast, tough, huge payload | Everyone sees it, and more fighters come | Playable |
| A-10C | Armoured, giant gun | Slow, weak against fighters | Playable |
| F/A-18E | All-rounder with carrier launches and landings | Master of nothing | Later |

## Levels

| Level | Job | Made for | Status |
|---|---|---|---|
| Depot raid | Cross the coast and hills, destroy two shelters | F-35A, F-16C | Playable |
| Convoy | Hold off five waves of armour in a desert valley | A-10C | Playable, needs playtesting |
| Radar belt | Night in the mountains, past or through a belt of radars and missile sites | F-35A, F-16C | Playable, needs playtesting |
| Bomber intercept | Stop six raids of bombers and their escorts before they launch at the fleet | F-15EX | Playable, needs playtesting |

## Build order

1. **Prototype (done):** one mission, the depot raid.
2. **More jets (done):** F-16C, F-15EX and A-10C, each with a beast mode.
3. **Convoy, bending routes and extras (done, needs playtesting).**
4. **Radar belt (done, needs playtesting):** night lighting, targeting camera, wreckage and craters.
5. **Sound (done, needs playtesting):** a different engine and gun for each jet, radio calls and cockpit warnings.
6. **Bomber intercept (done, needs playtesting).**
7. **Campaign (done, needs playtesting):** seven days, two of each jet, and every mission you win changes the others.
8. **Next, in no fixed order:** a wingman you can send at a target, weather, and the F/A-18E with carrier launches and landings (the carrier itself is already modelled).

## To settle before any public release

- Whether anyone else already uses the title Strike Package.
- Whether to use real aircraft names. Fine for a private project; get legal advice before selling.
