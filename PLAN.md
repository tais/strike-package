# Plan

## Idea

Keep Raptor's loop (fly a mission, earn money, re-arm, fly again) and replace the sci-fi with how air combat really works.
Easy handling, realistic weapons and sensors. Single player, keyboard or gamepad, fictional conflict.

| Raptor | This game |
|---|---|
| Phase shields | Staying undetected, flares and chaff, damage to specific systems |
| Near-endless firepower | Real weapon loads |
| Enemies mostly on scripted paths | Radars, missile sites and fighters that react to what they detect |
| Cash per kill | Cash per kill, in the campaign. Weapons and repairs are on Uncle Sam |
| 27 levels across three sectors | A campaign map where a destroyed radar stays destroyed |

## Decisions so far

- The game is called Strike Package: the military term for different aircraft sent out together on one mission.
- Three.js in the browser for now. If the game goes native later, it moves to Godot, not Electron or Tauri.
- The code is public on GitHub, and every push to `main` puts the game online with GitHub Pages.
- Jets are modelled in code, as close to the real aircraft as possible. No bought models.
- One set of controls. Steer with WASD: turn, and climb or dive. The right hand rests on H, J, K and L for weapons and flares. No arrow keys. Speed is only full throttle.
- Two weapon keys, one for aircraft and one for the ground (J and K). No weapon selection. One more key (H) goes to the next target, for who wants to choose.
- Each load comes mostly for aircraft, mostly for the ground, or mixed. A mix that can't destroy the target is topped up with bombs.
- Tail guns only on the bombers that really have one: the Tu-22M3 and the Tu-95.
- Each jet is the newest version of its kind. The F-14D is the exception, for the classic lovers, with the weapons it really carried.
- Landing on the carrier is mostly about height, which nobody can see from above. So the game shows gates, a box and the key to press.
- The night level looks like night vision goggles, always on, without a key.
- Few enemies and real loads in the normal game. Arcade mode is the exception: crowds, triple loads and a score, kept apart from the budget and the campaign.
- Money only counts in the campaign. It starts with a basic jet, the F-16V, and the rest is unlocked by flying. Won missions can be flown again, and a harder level pays more. Pods, tanks and engines are paid at takeoff and handed back for the full price, so trying things out is free. What weapons and repairs cost is shown, never charged: paying for them made good flying a loss.
- Everywhere else every jet and extra is free. Beast mode is never locked behind money.
- The route can bend and loop. The simulation keeps thinking in "ahead" and "to the side", and turns those axes over the map.
- Fleet attack goes in stages, and every pass is an attack run straight over ships that are still afloat, two in line where it can. In between, the jet sweeps around in one wide, fast turn, out of their range, and is back within about 17 seconds.
- Missiles at our own fleet are only launched right in front of the jet. Launched far away there was nothing you could do about them.
- The menus fit in the window without scrolling, from about 900 by 600 pixels.
- An engine below half its health has no afterburner. With two engines the other one still gives a smaller boost.
- The ships' gatling guns spray: plenty of tracer, few hits.
- The warning beeps come before the voices. Calls have a pause between them.
- A load without anything for the ground is only offered where there is nothing on the ground to hit.
- Tanker drones restock and repair the jet in flight, more often for lighter loads. This is a deliberate exception to realism. On Bomber intercept one also comes when you run low, because two missiles don't stop a whole raid.
- Jets, weapons, enemies and missions live in `data/` as JSON, so they can be reused in Godot. The code itself would need rewriting.

## Jets

| Jet | Playstyle | Weakness | Status |
|---|---|---|---|
| F-35A | Stealth: pick your moment, strike, leave | Few weapons unless you give up stealth | Playable |
| F-16V | Nimble, and its HARM missiles kill radars from far away. The basic jet of the campaign | Lightly built, visible to radar | Playable |
| F-15EX | Fast, tough, huge payload | Everyone sees it, and more fighters come | Playable |
| A-10C | Armoured, giant gun | Slow, weak against fighters | Playable |
| F/A-18E | All-rounder with carrier launches and landings | Master of nothing | Playable |
| F-14D | Swing wings, Phoenix missiles that reach furthest, laser bombs, and the carrier | Every radar sees it | Playable, needs playtesting |

## Levels

| Level | Job | Made for | Status |
|---|---|---|---|
| Depot raid | Cross the coast and hills, destroy two shelters | F-35A, F-16V | Playable |
| Convoy | Hold off five waves of armour in a desert valley | A-10C | Playable, needs playtesting |
| Radar belt | Night in the mountains, past or through a belt of radars and missile sites | F-35A, F-16V | Playable, needs playtesting |
| Bomber intercept | Stop six raids of bombers and a swarm of drones before they reach the fleet | F-15EX, F-14D | Playable, needs playtesting |
| Fleet attack | Sink a carrier group in three stages, from the outside in | F/A-18E | Playable, needs playtesting |
| B-52 escort | Keep four B-52s alive on the way to an enemy airfield | F-15EX, F/A-18E | Playable, needs playtesting |

## Build order

1. **Prototype (done):** one mission, the depot raid.
2. **More jets (done):** F-16 (now the F-16V), F-15EX and A-10C, each with a beast mode.
3. **Convoy, bending routes and extras (done, needs playtesting).**
4. **Radar belt (done, needs playtesting):** night lighting, targeting camera, wreckage and craters.
5. **Sound (done, needs playtesting):** a different engine and gun for each jet, radio calls and cockpit warnings.
6. **Bomber intercept (done, needs playtesting).**
7. **Campaign (done, needs playtesting):** seven days, a few of each jet, and every mission you win changes the others.
8. **F/A-18E (done, needs playtesting):** catapult launch in Depot raid, landing in Bomber intercept.
9. **Arcade mode (first version, needs playtesting):** the same levels with crowds of enemies, chains and scores.
10. **Graphics pass (done):** leafier trees, marked roads, sea foam, smoke lit by the sun and more contrast. It costs at most 0.4 ms a frame on the Mac it was measured on.
11. **Mixes, bigger raids and bangs (done, needs playtesting):** three mixes for each load, Su-34s and a Tu-160 with escorts, more to hit in the air and on the ground in arcade mode, keys for the next target, sharper shadows, new explosions and better voices.
12. **Money and unlocking, Ace, drones, B-52 escort, F-16V and F-14D, laser, night vision and clearer landings (done, needs playtesting).**
13. **Second graphics pass (done):** a sea with real waves, whitecaps and breakers, torn clouds, ship wakes, water columns, more detail in grass, rock and desert, and airfields with taxiways, parked jets on concrete, hangars and a tower. It costs nothing measurable: 7 to 8 ms a frame before and after in Firefox. The freeze right after takeoff is gone too.
14. **Better models (done):** all jets, enemy aircraft, bombers, vehicles and warships rebuilt, the aircraft from measured drawings. The jet you fly has the most detail, and its weapons hang on real pylons. It costs at most about 0.2 ms a frame.
15. **Damage you can see, tougher levels (done, needs playtesting):** engines that smoke and quit, new explosion sounds, Veteran and a harder Ace that also work in arcade mode, the camera a tenth further out, no more sound when a weapon locks, and radar warnings that beep like in a real jet. Heavy smoke from eight aircraft at once costs about 0.4 ms a frame.
16. **Fleet attack, a wider Convoy and real missile launches (done, needs playtesting):** a sixth level with five ships that take several passes, a Convoy that crosses the attackers head-on with fighters and helicopters in the bends, Russian missiles in their own shapes that leave the launcher straight up, less shell fire in arcade mode, and calmer radio.
17. **Real gun sounds (done, needs playtesting):** cannons picked by ear, longer bursts for the A-10C, missiles and rockets that woosh, heavy hits on the jet, explosions that blast and roll with a deep boom, enemy guns you hear when they shoot at you, sharper bomb releases and carrier landings, and enemy tracers that no longer look like little missiles.
18. **Next, in no fixed order:** a wingman you can send at a target, and weather.

## Still to settle

- Whether anyone else already uses the title Strike Package.
- Whether to use real aircraft names. Get legal advice before selling.
