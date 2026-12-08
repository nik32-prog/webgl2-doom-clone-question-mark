# webgl2-doom-clone-question-mark
Trying to make a DOOM-inspired game in WebGL2.

Version 0.0.2

## Controls

- Drag to look; use the arrow keys to turn.
- Move with WASD or the on-screen joystick.
- Press **1** or **2**, scroll the mouse wheel, or tap **SWITCH** to switch weapons.
- Press **E**, left-click, or tap **FIRE** to shoot visible bullets toward the crosshair. Shots have a 250 ms cooldown; headshots deal double damage.
- Press Space, or tap **JUMP**, to jump; press again in midair to double-jump.
- Press **P** to pause/resume or **Q** to return to the main menu.

Night Demon enemies chase the player, with a new one spawning every 10 seconds up to 15 active enemies. Rifle shots deal 2 damage; Magiaz shots deal 1. Hits produce red cube particles.

The arena has two traversable ramps and a raised central platform, parallax and normal-mapped ground, textured wet-rock walls, an equirectangular cloudy sky, and animated rain. Rain drops currently disappear at the ground without splashes.

Scene textures and models preload one at a time during browser idle periods while the menu is open. Audio initializes first; choosing **New Game** shows progress while any remaining assets load.

Walking and demon-hit effects use the supplied squelch sample, with separate trim and volume settings. Rendering shaders, room geometry, and weapon model loading live in separate scripts; game-view styles are separated from the menu styles.

The Options menu has Low, Medium, High, and Ultra quality presets, plus advanced toggles for specular lighting, parallax bump mapping, point lights, and ambient lights.

The active [Night Demon](https://opengameart.org/content/night-demon) model is by Morgan Strauss (uploaded by nubux), licensed under [CC BY 3.0](https://creativecommons.org/licenses/by/3.0/). The retained Quaternius demon model is from [Ultimate Monsters](https://quaternius.com/packs/ultimatemonsters.html), released under CC0.
