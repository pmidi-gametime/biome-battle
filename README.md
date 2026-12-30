# BIOME BATTLES — Toy-Box Battle Sandbox

A 3D browser battle sandbox built with Three.js where you paint armies across a tabletop diorama and watch them clash with unique unit mechanics.

## Features
- **Battle-Draw Setup**: Click and drag on the left half for **Team A (Blue)** or right half for **Team B (Red)**, with brush sizes, eraser, undo, clear field, and quick matchup presets.
- **12 Playable Units**:
  - **Animals**: Ants (burrow destructible Ant Hills & drag fallen enemies home to hatch reinforcements), Cats (skittish, swirling dust clouds, cornered fury), Rats (fast breeders with glowing red eyes when attacking), Ape (silverback ground-pound powerhouse).
  - **Army**: Roman Legion (shield wall formation), Modern Soldier (3-round AR-15 bursts & kiting), WWII Flamethrower (fire cone, lingering burn DoT, volatile fuel backpack), Tank (explosive shells, heavy armor, ammo-rack death explosion).
  - **Mythical Creatures**: T-Rex (devouring jaw chomp & seismic stomp), Unicorn (blazing horn charge & rainbow blood), Zombie (fearless infection & resurrection), Cyclops (lead-aimed boulders & sweeping giant club).
- **Morale System**: Overwhelmed living units panic and flee until they rally.
- **Broadcast Camera**: Calm high-level overview with quick angle presets (`Auto`, `Wide`, `Action`, `Hero`, `Top`).

## Static Hosting (Render / GitHub Pages / Netlify)
Zero build step required—Three.js is bundled locally under `vendor/`.
- **Build Command**: *(leave empty)*
- **Publish Directory**: `.`

## Local Development
```bash
python3 -m http.server 8765 --bind 127.0.0.1
```
Then open `http://127.0.0.1:8765/`.
