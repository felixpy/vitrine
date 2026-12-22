# Jade Capital

Open `/scenes/three-jade-capital` in a WebGPU browser. Each of the eleven cameras has a fixed position. Hold the left mouse button and drag to look around. Release to hold the view or select the current view again to recenter. The clouds, water and procession keep moving when you change the view.

Choose **Colonnade**, **Ascent**, **Wangyue** or **More views** on the view bar. On a small screen the camera button opens all eleven views. Left and right arrows and horizontal swipes step through them. Double-click or double-tap to advance. Press **T** for a cut every ten seconds. Select a view, drag the camera or press **T** again to stop automatic cuts. **C** opens the weather and camera controls, **M** toggles sound and **R** resets the scene. In the weather controls, move **Cloud drift** from 0× for still clouds to 3× for a brisk wind.

For a quick sighting, press **R**, then **2** within six seconds. Watch the Kun lift its head to the left of the stair. The near flipper sweeps back while the tail stays below the clouds. **R** then **0** opens on the dive. The two sightings share a 100-second circuit. Changing views mid-passage keeps the whale in the same place in the world. Under **C → Morning light**, **Whale starlight** controls the glow and **Whale translucency** controls how much of the sky comes through the skin. Set both to zero to inspect the underlying sculpt. The cloud bank still obscures it.

| Key | View         | What to look for                                                                               |
| --- | ------------ | ---------------------------------------------------------------------------------------------- |
| 1   | Colonnade    | A curving marble gallery, dragon spouts and two distant figures                                |
| 2   | Ascent       | A procession on the stair and the Kun rising through the clouds                                |
| 3   | Wangyue      | Three cranes crossing the sunlit moon gate                                                     |
| 4   | Falls        | Six streams falling from Mingquan and the bell on its terrace                                  |
| 5   | High court   | The west colonnade and double eaves of Taiwei                                                  |
| 6   | Gallery      | A red robe, stone balustrades and the reflection of the columns                                |
| 7   | Cangxing     | Sunlight through the armillary sphere in the top storey                                        |
| 8   | Yingxiao     | The passage open through the gate                                                              |
| 9   | South court  | The two wings of the gallery above the water court and its five bridges                        |
| 0   | Cloud sea    | The flukes slipping into the cloud sea beyond the southern approach                            |
| P   | Pine terrace | A wind-shaped pine rises through the clouds beyond the terrace, with Taiwei between its boughs |

## Construction

The [plan](../../src/scenes/three-jade-capital/layout.ts) spans a 36 km disc. Both ends of the 728 m gallery lead to side courts. A stair from each side descends to a canal crossed by five stone bridges. The main stair rises 223 m in 1,440 steps over 1.24 km. A bank of cloud crosses the upper flights. Beyond it, a 76.7 m terrace leads straight to Taiwei’s central doors.

- The five precincts contain 480 buildings. A [worker](../../src/scenes/three-jade-capital/masonry.worker.ts) builds shared indexed meshes while the main thread prepares the lighting and visitors. The renderer selects up to three levels of detail, batches repeated parts into instanced draws and refreshes static shadows on cuts. The gallery floor and canal reuse a wider reflected view while all four corners stay inside its border. A larger turn refreshes the reflection. [Raised barrel tiles and embossed end discs](../../src/scenes/three-jade-capital/roof-tiles.ts) follow the hips of prominent roofs. At distance the material filters each course across its projected width to keep the glazed ridges legible in grazing light.
- The stone [shader](../../src/scenes/three-jade-capital/mineral.ts) projects a 2.36 m swatch along three axes. The [finish](../../src/scenes/three-jade-capital/finish.ts) changes with carving, abrasion, standing water and proximity to the plinth. It passes floor roughness to the [reflection](../../src/scenes/three-jade-capital/polish.ts) in the opaque buffer’s alpha channel. The weight of each paving joint follows the screen footprint across it.
- [Cloud fields](../../src/scenes/three-jade-capital/cloud-field.ts) bake density, sunlight and secondary light into 3D textures. The low deck repeats without mirroring the sun. Tall columns and wind-sheared banks share a second volume. Each view [culls whole banks](../../src/scenes/three-jade-capital/cloud-banks.ts) before tracing rays through the ones in frame. Wind moves density and light together. The finest eddies fade as they shrink below a pixel.
- [Scattering](../../src/scenes/three-jade-capital/scattering.ts) stops at the first opaque surface. A rising current crosses the stair, roofs shadow the vapour and waterfalls fade into the moving cloud surface. High streaks and rippled clouds drift at different speeds above the city. The cloud spirit has its own density field.
- The [canal](../../src/scenes/three-jade-capital/river.ts) reflects the gate and bridges. The [springs](../../src/scenes/three-jade-capital/springs.ts) combine moving sheets of water, droplets and airborne spray. The wind and water in the Web Audio mix follow each camera. In Mingquan the toll arrives after the sound has travelled from the belfry.
- The [visitors](../../src/scenes/three-jade-capital/residents.ts) share two source meshes and three fitted costumes. Each camera admits only rear views smaller than 2% of the frame height. The closest silhouettes use a 13-joint rig with two-bone leg solves, moving hair and wind-driven hems. Smaller groups share instanced meshes. Walking and cloth motion are procedural.
- The [passage](../../src/scenes/three-jade-capital/passage.ts) carries the kilometre-long Kun just under the cloud tops. Its head and flukes break the surface at separate points along the route. [Spinal flexion](../../src/scenes/three-jade-capital/kun.ts) preserves the length of each segment. A [wake](../../src/scenes/three-jade-capital/wake.ts) lifts the nearby cloud bank. The skin samples the same moving vapour and stair mist as the city, stopping at the nearest opaque depth. The [red-crowned cranes](../../src/scenes/three-jade-capital/cranes.ts) share one instanced mesh and each has its own wingbeat, glides and bank angle.
- [Eight subpixel samples](../../src/scenes/three-jade-capital/temporal.ts) share one shutter cycle. Each frame replaces the sample at the same position from the previous cycle. During a turn, the renderer projects the current ray into each earlier view and excludes samples outside its frame. Cuts and resizes discard the entire history. The spray and cloud spirit use a shorter exposure.
- Reversed depth keeps the near balustrades and the distant roofs in the same pass. [Adaptive resolution](../../src/scenes/three-jade-capital/resolution.ts) starts with a 2,073,600 pixel budget. Sustained frame pressure reduces cloud samples first, then reduces the budget to 1,474,560 or 921,600 pixels. The geometry test caps packed architectural buffers at 100 MiB. Textures, render targets and driver allocations use additional memory.

## Assets and credits

The twelve runtime files in [public/assets/three-jade-capital](../../public/assets/three-jade-capital) total 9.51 MiB before transfer compression. The shipped files suffice to run the scene.

| File                 | Source and processing                                                                                                                                                                                                                                                                                  |
| -------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `court-lady.glb`     | Mint, [Chinese Woman in Hanfu](https://mint.gg/free-3d-models/chinese-woman-in-hanfu), CC0 1.0. The scene refits the sleeves and skirt and adds shoes, hair and accessories.                                                                                                                           |
| `court-official.glb` | Mint, [Chinese Emperor](https://mint.gg/free-3d-models/chinese-emperor), CC0 1.0. The scene adjusts the pose and colours and uses the footwear for all three costumes.                                                                                                                                 |
| `migration.glb`      | The Kun and red-crowned crane share a 263 KiB Draco file. See the sculpt credits below.                                                                                                                                                                                                                |
| `pine.glb`           | Original [cloud pine](pine.py). The trunk uses the colour, height, normal and roughness maps of [Pine Bark](https://polyhaven.com/a/pine_bark) by Dimitrios Savva, Poly Haven, [CC0](https://polyhaven.com/license).                                                                                   |
| `quarry.webp`        | The 2K colour map of ambientCG [Marble 026](https://ambientcg.com/view?id=Marble026), [CC0](https://docs.ambientcg.com/license/). The stone is beige. The shader preserves local colour variation and shifts the mean toward carved white marble.                                                      |
| `mineral.webp`       | NormalGL X and Y in red and blue, roughness in green, all from the same 2K Marble 026 set.                                                                                                                                                                                                             |
| `cloud-scroll.webp`  | [Hand-drawn ruyi clouds](cloud-scroll.mjs) on the marble shafts. Two repeats close around each column. Red and blue hold chisel slopes, green holds cavity shading. The stone grain continues through the relief.                                                                                      |
| `lacquer.webp`       | The red and blue channels use 1K [Lacquered Cherry Wood](https://polyhaven.com/a/lacquered_cherry_wood) greyscale colour and roughness by Jenelle van Heerden and Rico Cilliers, Poly Haven, CC0. Green stores the roughness of ambientCG [Metal 048 C](https://ambientcg.com/view?id=Metal048C), CC0. |
| `carvings.webp`      | Original Dreamina ImageMax 1.0 ornament study, reduced to a 2,048 × 2,048 WebP atlas. The four quadrants supply gilt dragons, a carved crane, painted beams and silk brocade.                                                                                                                          |
| `dragon.glb`         | Original [sculpt](dragon.ts) welded, weathered and shaded in Blender. One high and one reduced mesh share a file.                                                                                                                                                                                      |
| `shade.bin`          | Baked local visibility per vertex for the architecture and three fitted costumes. For architectural parts, 255 marks vertices whose incident triangles are all buried inside opaque solids.                                                                                                            |
| `sunlight.bin`       | Static solar depth for the near court and the wider city, packed into a 4,096 × 1,600 atlas.                                                                                                                                                                                                           |

The whale adapts [Humpback Whale](https://sketchfab.com/3d-models/humpback-whale-31793bc8d52b4f00bc0bad8302152df5) by [Gerrymax](https://sketchfab.com/gerrymax), [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). The [Blender script](migration.py) extracts and repairs the outer surface, reshapes the head, pleats and fins, reduces the mesh and adds skin pigmentation, occlusion and deformation masks. The crane adapts Mint’s [Red-Crowned Crane](https://mint.gg/free-3d-models/red-crowned-crane), CC0 1.0, with a new flight pose and rebuilt wing feathers. The compressed file carries the credits on both mesh nodes.

The court layout takes cues from the [Meridian Gate](https://www.dpm.org.cn/explore/building/236454.html), the bridges in front of the [Gate of Supreme Harmony](https://www.dpm.org.cn/explore/building/236439.html) and the roof of the [Hall of Supreme Harmony](https://www.dpm.org.cn/explore/building/236465.html). Roof colours start from the yellow, green and blue Lab values in [the Palace Museum’s study of Qing glazes, table 2](https://www.dpm.org.cn/Uploads/File/2020/02/19/u5e4cff4ea0a33.pdf#page=8), converted to sRGB with a D65 white point. Local tint, roughness and dirt vary with the firing and the shape of each tile. The plan, scale and surface ageing are fictional.

The cloud shape and lighting adapt techniques from [Lovis Odin’s Cloud Lab](https://github.com/lovisdotio/cloud-lab/tree/ca81df11147cdfc32b9a65cac83fc8c7dc6e5ba3) to Three.js TSL and WGSL. See the [MIT notice](cloud-lab-LICENSE.txt). [AnyWater](https://github.com/apekshik/anywater) informed the treatment of wave slopes and foam. The canal and waterfalls use independent shaders.

## Repacking the court models

Save the two original Mint models as `woman.glb` and `man.glb` in a separate source directory. Run the [packer](garment.mjs) after `pnpm install`.

```sh
node studio/three-jade-capital/garment.mjs "$source"
```

The packer keeps the original colour and normal JPEGs. The silk shader computes roughness and metalness, and the tailor regenerates vertex normals after fitting the garments. Meshopt preserves float32 positions, UVs and the order of the 16-bit indices. The packer decodes each GLB and compares these inputs with the originals before writing it. The browser and the offline bake use the same Three.js decoder.

## Repacking the textures

To reproduce the three finish textures, unpack Marble 026 (2K JPG) and Metal 048 C (1K JPG) and add the 1K JPG diffuse and roughness maps from Lacquered Cherry Wood to the same directory. The [packer](finishes.mjs) uses ImageMagick with WebP support. It does not require network access.

```sh
node studio/three-jade-capital/finishes.mjs "$source" public/assets/three-jade-capital
node studio/three-jade-capital/cloud-scroll.mjs
```

## Rebuilding the bakes

Run from the repository root after `pnpm install`. The scripts were exercised with Node 22.22 and Blender 5.3. Set `BLENDER` to your Blender executable. Temporary geometry and the optional content-addressed cache stay outside the repository.

```sh
work=$(mktemp -d)
job=studio/three-jade-capital
node --experimental-strip-types "$job/rough-cut.mjs" "$work/dragon.bin"
"$BLENDER" --background --factory-startup --python-exit-code 1 \
  --python "$job/carve.py" -- "$work/dragon.bin"
node --experimental-strip-types "$job/parts.mjs" "$work/parts.bin"
"$BLENDER" --background --factory-startup --python-exit-code 1 \
  --python "$job/occlusion.py" -- "$work/parts.bin" --cache "$work/shade"
node --experimental-strip-types "$job/sunlight.mjs"
```

Rebuild the dragon after sculpt changes. Rebuild local visibility after changing the positions, normals or vertex order of a fitted costume or architectural part. Rebuild sunlight after changing the architecture, placement or solar direction. The [depth codec](../../src/scenes/three-jade-capital/sun-depth.ts) predicts each 16-bit sample from its neighbours and stores only nonzero differences before gzip compression. The renderer restores the high and low bytes in the red and green channels.

To rebuild the pine, put the 1K JPG maps `pine_bark_diff_1k.jpg`, `pine_bark_disp_1k.jpg`, `pine_bark_nor_gl_1k.jpg` and `pine_bark_arm_1k.jpg` in `"$source"`. The height map displaces the trunk. The two pines share the same meshes and emerge from local cloud banks beyond the terraces. Up close, the wind moves 2,780 instances of a single needle spray. From Wangyue the whole tree draws as one 6,547-triangle mesh.

```sh
"$BLENDER" --background --factory-startup --python-exit-code 1 \
  --python "$job/pine.py" -- "$source"
```

To rebuild the animals, place the [source humpback GLB](https://huggingface.co/datasets/allenai/objaverse/resolve/main/glbs/000-098/31793bc8d52b4f00bc0bad8302152df5.glb) in `"$source"` as `31793bc.glb` alongside Mint’s [red-crowned-crane.glb](https://mint.gg/free-3d-models/download/red-crowned-crane.glb).

```sh
"$BLENDER" --background --factory-startup --python-exit-code 1 \
  --python studio/three-jade-capital/migration.py -- "$source"
```

## Verification

The [asset tests](../../tests/jade-capital-assets.test.ts) compare the decoded mesh streams, both sampled JPEGs per model and the full solar depth atlas against fingerprints from the original assets. A change in packing alone should preserve these fingerprints.

Run `pnpm exec vitest run tests/jade-*.test.ts` for the paths over the rendered geometry, bake coverage, cloud seams and profile separation, tile courses, gait, whale depth at both cloud limits, crane instancing, camera framing, controls, audio placement and adaptive resolution. Check all eleven views in Chrome with the HUD on at wide and narrow aspect ratios. In particular, watch the stair fade into the clouds and the moon gate frame the sun as you change the cloud level.

Run `node studio/three-jade-capital/check-wind.mjs` with the local server running. Set `PREVIEW_BASE_URL` if the server uses a different address. The test opens Chrome and holds the simulation clock for eight frames. It checks the same cloud patch through all eight sampling phases in each of the eleven views. The pixels must match exactly at rest and change after three seconds of wind.

The stage action `getCamera` returns the current shot and framing. `getCapital` reports visible sections, submitted visitors, the whale position and crane count under `wildlife`, the pixel budget, quality tier, draw calls and triangles. Counts include auxiliary passes and can rise briefly on a cut. A submitted visitor can still be hidden by architecture or cloud.

With the local server running, refresh the gallery media after visual changes.

```sh
node scripts/capture-previews.mjs three-jade-capital
node scripts/capture-previews.mjs three-jade-capital --social
cp public/previews/three-jade-capital.webp docs/previews/three-jade-capital.webp
```
