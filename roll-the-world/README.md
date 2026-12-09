# Roll the World

A playful 3D sandbox set in Bryant Park and the surrounding streets of New York. Start as a tiny colorful sculpture. Collect café clutter, park furniture, vehicles, and whole buildings as you grow.

This is the first playable prototype. It runs as a static web app. Open [the local game](http://localhost:8080/roll-the-world/) when this repository is served at port 8080.

## Controls

| Action | Keyboard and mouse |
| --- | --- |
| Forward and back | W / S or Up / Down arrows |
| Strafe left and right | A / D |
| Turn camera left and right | Left / Right arrows |
| Look around | Drag the mouse |
| Camera distance | Mouse wheel |
| Sprint | Hold Shift |
| Brake | Hold Space |
| Neighborhood map | M |
| Landmark journal | J |
| Recenter camera | C |
| Get unstuck while preserving progress | U |
| Pause, controls, and resume | Escape |
| Start again | R, then confirm |

Movement follows the camera. You can combine WASD strafing with arrow key camera turns. These are the default shortcuts. Change them in the pause menu's Settings tab.

### Controller

Connect a controller and press a button while the game tab is active. The intro and pause menu show the connected controller. Standard browser gamepad mappings are supported. Keyboard and mouse stay available while a controller is connected.

| Action | Controller |
| --- | --- |
| Move forward, back, and strafe | Left analog stick or d-pad |
| Look around | Right analog stick |
| Sprint | Hold RT or click and hold the left stick |
| Brake | Hold LT or the bottom face button, A / Cross |
| Camera closer / farther | Hold LB / RB |
| Neighborhood map | View / Select |
| Pause and resume | Menu / Start |
| Recenter camera | Right stick click, R3 |
| Start from intro | Bottom face button or Menu / Start |
| Navigate menus and map controls | Left stick or d-pad |
| Select a focused control | Bottom face button, A / Cross |
| Go back or close a panel | Right face button, B / Circle |
| Adjust a focused setting | Left / right on stick or d-pad |

Xbox button names are shown. PlayStation equivalents are R2 for RT, L2 for LT, L1 / R1 for LB / RB, Create or Share for View, and Options for Menu. Controller navigation covers the pause tabs, settings, map zoom, collection tracking, journal, and graphics recovery buttons. Keyboard rebinding asks for a physical keyboard key. A fresh roll opens a separate confirmation with the safe option focused first. Move to Start fresh and select it deliberately to reset. Menu or the right face button cancels that confirmation.

The clock counts up. There is no time limit. The goal is to collect the playable district at your own pace. Ground and streets remain available to roll on.

Progress saves in this browser every five seconds and when paused. Opening the game again offers to continue. Moving away from the game pauses the roll. Use R to start fresh with confirmation.

The original 6,130 collectible IDs are preserved. Existing saves carry their sculpture size, clock, and collected objects into this version. The new named collectibles are added to the remaining district total.

## Exploring Bryant Park

The café opens onto a terrace, picnic groups, a reading area, a neighborhood market, and a taxi queue. Small objects remain reproducible from the procedural seed. Named clusters and a trail of progressively larger objects provide routes into the district. Old scattered furniture is moved away from the new seating areas and clear walking aisles.

Open the neighborhood map with M to see eight optional collections and their numbered locations. These include the Bryant Park fountain and two stylized library lions. Collection progress follows the same saved objects as the district progress. There are no deadlines or required collection order.

Select a collection on the map to track it. The direction marker and distance help you find the next stop. Zoom the map with its plus and minus buttons. Find something I can collect locates an eligible remaining object. Nearby pickup guidance shows what is ready to roll and the size needed for larger objects.

Open the journal with J to see discovered landmarks, their real names, mapped heights, and bundled local notes. Street labels help place the sculpture in the neighborhood. The journal and map also open from the pause menu.

The fountain is positioned from the concentric paths in the saved map data. The café, market, activity clusters, and small props are authored game scenery. Decorative library step markings are shallow ground details. Whole buildings remain single collectibles.

An 88-object growth trail connects the café start to the first small buildings. It is checked against the actual map obstacles and the size needed for each pickup. Movement uses a fixed simulation step so rolling speed and collision behavior stay consistent across frame rates. The camera slides around obstructions, softly fades nearby blockers, and expands to fit tall pieces attached to the sculpture.

The sculpture retains important pickups and landmarks as it grows. Settled pieces merge into one colored mesh. Smaller older objects become a colorful surface layer. Its retained arrangement saves with your roll. Pickup sounds vary by material. Rolling sound changes with speed, size, and surface. All sound is generated locally in the browser.

## Settings and comfort

The pause menu has Adventure, Settings, and Controls tabs. Adventure includes camera recentering and a recovery action for getting unstuck. Controls shows the current keyboard shortcuts and controller layout.

Settings save locally on this device. Choose Auto, Low, Laptop, Medium, or High graphics and a 30 or 60 FPS target. A fresh installation starts with Laptop at 30 FPS. Laptop reduces resolution and distant detail and disables prop contact shadows and sun shadows. Existing saved choices are respected. Adjust camera sensitivity, vertical look direction, controller deadzone, sound volume, and controller vibration when supported. Reduced motion removes decorative motion. High contrast strengthens the interface and pickup highlights.

To change a keyboard shortcut, select its action and press the replacement key. A key already assigned to another action is rejected. Escape or the controller's back button cancels capture. Restore default shortcuts resets just the keyboard bindings.

Loading progress shows what the game is preparing. The intro offers another graphics option if startup has trouble. Graphics recovery provides WebGL 2, WebGPU, and reload choices. Progress remains in local storage when switching graphics options.

## Static and offline

All runtime code, data, icons, and dependencies live inside this folder. The game makes no live map requests and uses no external APIs. Three.js is vendored locally. Map data is prepared during development and shipped as a static asset.

The game includes a PWA manifest and a service worker scoped to this folder. Open it online once and let the full game pack finish caching before going offline or installing it for offline use. The initial pack includes the prepared district, game modules, local Three.js libraries, icons, and credits. It does not include the raw source snapshots or map preparation scripts. Installation availability depends on the browser. A small install button appears when the browser supports an installation prompt. The service worker tries the network first and uses cached files when offline, so ordinary development reloads receive current files. Uncached offline page addresses within the game folder return to its start page.

## Data and style

The district uses real geographic data with simplified colorful geometry. Small objects are placed procedurally with a fixed seed. The café interior and street clutter are fictional. Building heights use source values when available and estimates otherwise.

The compressed `data/source-*.json.gz` files are development source snapshots. They support map preparation and data review. The game reads only the prepared `data/district.json` pack and does not request or precache the raw snapshots. The `scripts/` folder is also for authoring only.

Map data attribution: © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright). Map data is available under the [Open Database License 1.0](./data/ODbL-1.0.txt). Building footprints and roof heights are supplemented by NYC Open Data, Office of Technology and Innovation, BUILDING dataset 5zhs-2jue. See [source details](./data/SOURCES.md) for the snapshot bounds, preparation steps, and limitations. The game links to a [local credits page](./credits.html).

## Rendering

The game defaults to the classic Three.js WebGL 2 renderer. This avoids expensive first-view shader construction in the node renderer on the tested laptop profile. A modern desktop browser and a hardware accelerated graphics context are required. Keyboard, mouse, and standard mapped gamepads are supported. Touch and phone tilt controls are planned for later versions.

For renderer verification, append `?renderer=webgpu` to opt into WebGPU with its node-based WebGL fallback. `?renderer=webgl-node` explicitly selects that fallback for comparison. `?renderer=classic` and the previous `?renderer=webgl` select classic WebGL 2. The graphics recovery menu can switch renderers without clearing progress.

The camera near plane follows the available clearance around the sculpture. The launcher uses a five meter near plane for stable distant surfaces. The far plane covers the district and the retained sculpture. This avoids spending most depth precision on empty space. Ground layers use consistent elevations and ordered depth offsets. Building generation removes covered parts, shared caps and duplicate triangles.

Fog and the far clipping distance follow the camera as the sculpture grows and the view zooms out. Nearby street views keep gentle distance haze. Wide city views keep the playable district clear.

Warm sunlight, cooler ambient light, shared contact shadows, and a subtle sculpture outline give the scene more contrast. Pickups arc into the sculpture with a short bounce and a small burst of geometric confetti. Nearby buildings have colorful awnings, storefronts, recessed roofs, parapets, and rooftop vents. The library and Bryant Park Hotel have distinct palettes. The Empire State Building includes a simplified crown and antenna up to its source height.

Prop instances are grouped into 128 meter neighborhood chunks and size bands. Compatible model parts merge into colored meshes. Distant props use simpler geometry, and tiny distant props are hidden below a screen size threshold. Buildings use simplified geometry without windows at distance, merged into neighborhood meshes. Detail changes use distance hysteresis to prevent repeated switching. Collected and camera hidden props are removed from their instance counts and restored through compact batches. Active bounds stay tight, and only changed matrix rows upload. The minimap rebuilds its background only when needed. Paused play stops rendering, hidden tabs skip scene work, and the intro renders at a reduced rate. These changes reduce geometry and idle work. Frame rate still depends on the browser and graphics hardware.

Instance buffers allocate when their variants are first needed. Near, far and shadow-casting variants are mutually exclusive. Medium and High use a bounded set of nearby shadow casters with a stabilized light camera. Large district views turn sun shadows off. The skyline compiles before Play becomes available. Your first Play prepares the street view with a progress indicator before movement begins. Frame pacing preserves its target across common display refresh rates. Auto quality responds to sustained slow frames. It only increases detail when measured GPU work and frame cadence show sustained headroom, and remembers levels that proved too slow.

### Repeatable motion checks

Open `?benchmark=launcher`, `?benchmark=cafe`, `?benchmark=park`, or `?benchmark=district` to show the diagnostic panel. These modes use a separate generated scene and never load or save your roll or settings. Press Play first for the three gameplay scenes, then Run motion check. Each check turns the camera for twelve seconds. Repeat uses the same route to compare the first turn with a warm turn. Keep the tab visible during a run.

Add `&quality=laptop&fps=60` to compare a fixed quality and frame target. Renderer parameters also work. The report records frame percentiles, long frames, animation callback cadence, render CPU time, available GPU timings, peak draw calls and triangles, and camera and quality snapshots. It flags runs where slow browser scheduling prevents a useful FPS comparison. The sculpture stays in place during a check. Export JSON saves the report locally. The district check accepts an optional `&radius=100` for larger sculpture coverage. Timing results describe the current browser and hardware, so compare identical routes and settings.

## Verification

Run these commands from this tool's folder with Node.js:

```sh
node --import ./tests/register-three.mjs --test tests/*.test.mjs
```

These check controller input, persisted settings, menu navigation and rebinding, camera visibility at different scales, building geometry and detail levels, curated placement and size progression, compact instance restoration, minimap caching, stable save IDs, and spatial queries across the district. The loader resolves Three.js to the local vendored module. Browser checks should also cover keyboard movement and turning, WebGPU, WebGL 2 fallback, controller connection and disconnection, pause menus, map collections, and a wide camera view after collecting buildings. Controller tests use simulated browser gamepad data.
