# Ashen Crown — HDRP Grimdark Rendering Spec

This document is the authoritative visual and pipeline configuration for the Unity 2022.3 LTS
port of Ashen Crown. The project ships **running out of the box on the Built-in Render Pipeline**
with hand-written shaders (terrain POM, water, foliage wind, procedural overcast skybox, and a
tilt-shift DoF/SSAO/bloom/grade post stack). When you switch the project to **HDRP**, the C#
renderers automatically use `HDRP/Lit` PBR materials and the custom post stack steps aside, and
the settings below produce the Warhammer-grade grimdark look.

## 1. Target Mood (Concept Reference)

A grim, overcast medieval river camp:

* flat, lead-grey cloud deck with no visible blue sky; cold smoky haze hugging the valley floor
* wet, churned mud and cart ruts with standing water that mirrors the grey sky
* dead, frosted grass, bare thorny trees, and dark spruce on the ridges
* rough timber palisades with sharpened, blooded stakes; ragged heraldic banners
* smouldering cook fires with low orange embers and thick, slow grey smoke
* low saturation, crushed shadows, faint cold rim light; warm firelight is the only saturated hue
* Pale Stags figures in bleached stag-skull helms with antlers; Red Hand in spiked iron and blood
  mantles; Ash Ravens in black feather cloaks with bone talismans and obsidian blades

## 2. Enabling HDRP

1. Open the project in **Unity 2022.3.40f1** (Packages manifest already includes
   `com.unity.render-pipelines.high-definition` 14.0.11 and `com.unity.cinemachine` 2.10.1).
2. `Assets > Create > Rendering > HDRP Asset` (name it `AshenCrown_HDRP`). In the HDRP Asset:
   * **Rendering > Color Buffer Format**: R16G16B16A16
   * **Rendering > Lit Shader Mode**: Deferred Only (or Both)
   * **Lighting > Shadow > Max Shadow Requests**: 16, **Directional Shadow Count**: 2 (sun + moon),
     **Shadow Atlas Resolution**: 4096+ (use 8192 for the 190 m valley to keep palisade stakes crisp)
   * **Lighting > Screen Space Global Illumination**: enabled (if the toggle exists in your HDRP
     version; SSGI is primarily driven per-volume below)
   * **Lighting > Volumetric Lighting**: enabled, max fog distance 700
   * **Lighting > Screen Space Reflection**: enabled (for puddles and the river; also allow it in
     Frame Settings)
   * **Post-processing > Custom Post Process Order**: leave default (we use Volume overrides)
3. Assign the asset in **Project Settings > Graphics > Scriptable Render Pipeline Settings** and in
   **Project Settings > Quality** for the active quality level.
4. Enter Play mode once so HDRP creates its Global Settings, or create
   `Assets > Create > Rendering > HDRP Global Settings` if prompted.
5. Run menu **Ashen Crown > Configure HDRP Grimdark Volume (best effort)**. It writes
   `Assets/Settings/HDRP/AshenCrown_GrimdarkVolume.asset` and adds an `AshenGlobalVolume` to the
   open scene. Then verify/tune the values below by hand (override names are stable in HDRP 14;
   the menu script uses reflection and silently skips any field name that differs).
6. In **Frame Settings** (camera + HDRP Default Settings) ensure: **Lighting > Screen Space Global
   Illumination**, **Screen Space Reflection**, **Volumetric Fog**, **Depth of Field**, **Motion Blur:
   Off**, **Decals: On**, **SSAO: On**.

> Built-in shaders (`Assets/Resources/Shaders/Ashen*.shader`) are CG surface shaders for the
> Built-in Render Pipeline. With an HDRP asset active, `MaterialFactory` automatically switches to
> `HDRP/Lit`; the terrain will not have parallax occlusion mapping until the terrain is given an
> HDRP/Lit material (it supports Height Map + Pixel Displacement natively — assign a
> tiled mud/grass height map and enable **Height Map > Pixel Displacement** with amplitude ~0.12 m
> to get the same churned ruts).

## 3. Volume Overrides (Global Volume, priority 10)

| Override | Setting | Value | Purpose |
|---|---|---|---|
| Visual Environment | Sky Type | Physically Based Sky | overcast atmosphere |
| Visual Environment | Sky Ambient Mode | Dynamic | sky-driven ambient |
| Visual Environment | Wind Orientation / Speed | 210° / 16 | cloth banners + foliage sway |
| Physically Based Sky | Aerosol Density | 0.085 | thick haze, pale horizon |
| Physically Based Sky | Aerosol Anisotropy | 0.62 | heavy forward scattering near sun |
| Physically Based Sky | Color Saturation | -0.28 | lead-grey, no blue sky |
| Physically Based Sky | Horizon Tint | #8F9496 | flat grey horizon |
| Physically Based Sky | Zenith Tint | #575E68 | darkened cloud deck |
| Physically Based Sky | Ground Tint | #33332B | dark earth bounce |
| Global Illumination (SSGI) | Enable | On | bounce light in palisade courtyards, longhouse interiors and between figures |
| Global Illumination (SSGI) | Quality | High (2) | crisp contact bounce |
| Fog | Enabled | On | depth haze |
| Fog | Enable Volumetric Fog | On | smoke shafts, god rays through palisades |
| Fog | Mean Free Path | 90 | visibility ~150 m, valley reads as a diorama |
| Fog | Base Height / Max Height | 6 / 70 | fog pools in the river basin |
| Fog | Color / Albedo | #5C666E / #9EA3A8 | cold grey fog, neutral lit |
| Exposure | Mode | Fixed | never auto-brighten the gloom |
| Exposure | Fixed Exposure | 11.4 EV100 | overcast daylight |
| Exposure | Compensation | +0.35 | slight lift so details stay legible on phone screens |
| Tonemapping | Mode | ACES | cinematic highlight roll-off on fires |
| Color Adjustments | Contrast | +14 | crushed, heavy grade |
| Color Adjustments | Saturation | -24 | near-monochrome palette |
| Color Adjustments | Color Filter | #E0EBFF | cold blue-grey cast |
| Bloom | Intensity / Threshold / Scatter | 0.32 / 0.95 / 0.58 | ember and lightning bloom only |
| Vignette | Intensity / Smoothness | 0.4 / 0.42 | diorama lens falloff |
| Depth of Field | Mode / Focus Distance / Far Focus End / Far Max Blur | Manual / 42 / 160 / 1.4 | tilt-shift miniature feel, transitions to ground-level with the Cinemachine rig |
| Shadows Midtones Highlights | Shadows / Highlights | #6B707A / #8F8A80 | cool shadows, cold-warm split |

### Lighting Rig

The `EnvironmentController` drives two real-time directional lights:

* **Sun**: 125,000 lux peak scaled down to ~45,000 lux under overcast weather, colour
  6000–5200 K shifting to 3800 K at dusk; soft shadows; **Affect Physically Based Sky** enabled.
* **Moon**: 120–450 lux, cold blue (0.62, 0.72, 1.0), soft shadows, takes over at night.
* Under heavy rain/fog the sun is dimmed and fog density eased upward at runtime; `DioramaPostFx`
  reads the same weather values for the Built-in path.

## 4. Materials & Shaders

### Built-in path (default, zero setup)

* `AshenTerrainPOM.shader` — layered dead grass / rock / mud / snow with a 12-step parallax
  occlusion mapping loop over a procedural height field plus `_RutMap` (wagon ruts stamped along
  roads and settlement yards). Standing water collects in low height values and reflects the
  overcast sky (`_AshenSkyColor`), wetness and snow blend globally.
* `AshenWater.shader` — depth-faded river with flow-scrolled normals, foam at banks, sky Fresnel
  reflection, sun glints, freezes over in winter.
* `AshenSkybox.shader` — procedural overcast cloud deck with sun/moon glow, stars and lightning.
* `AshenFoliage.shader` — vertex-colour wind sway, dry-season tinting.
* `AshenPostFX.shader` — tilt-shift blur, pseudo-SSAO, bloom, grade, grain, vignette and the
  seamless parchment-map transition at high altitude.

### HDRP path

* `MaterialFactory.Pbr` creates `HDRP/Lit` materials (BaseColor, Smoothness, Metallic, emission).
* Terrain: use an HDRP Lit material with **Height Map** (pixel displacement) and a mud/rut
  height texture for the POM churned ground; roughness ~0.82, with a second Layer Mask or Decal
  for puddles (HDRP Decal Projector with roughness 0.04 and normal map, or the built-in water
  shader replaced by HDRP/Lit transparent with smoothness 0.96).
* Water: HDRP/Lit transparent, Base Color #1A2628, Smoothness 0.95, refraction + SSR.
* Character wear (mud splatter, blood, battle-scar decals, greying hair) is driven by
  `CharacterWearSystem` and rendered by `PeopleRenderer` using decal quads that scale with the
  wear values; in HDRP these can be swapped to Decal Projectors without changing the simulation.

## 5. Cloth & Banners

`ClothBanner` runs a 6×9 verlet cloth grid per hanging banner (longhouses, keeps, markets, and
all 20 holding banner poles). Banners are pinned at the top and tatter over time — torn cells
are dropped and the mesh rebuilt with holes. Heraldry textures are generated procedurally:

* **Red Hand** — blood-red field, black hand print, spiked-iron border
* **Ash Ravens** — charcoal field, pale raven sigil, bone-white trim
* **Pale Stags** — bone field, dark stag skull and antlers, moss-green trim

Wind comes from `EnvironmentController.GlobalWind`, which is also pushed into the HDRP Visual
Environment wind override so HDRP cloth and particle systems align.

## 6. Camera (Cinemachine Tilt-Shift Diorama)

`DioramaCameraRig` builds a `CinemachineBrain` + `CinemachineVirtualCamera` at runtime:

* locked **45° isometric elevation** (`CinemachineTransposer`, WorldSpace binding) with a
  `CinemachineComposer` aimed 1.1 m above the focus point
* physical camera (36×24 mm sensor, vertical gate fit) with lens breathing from 26 mm at
  map altitude to 38 mm at ground level
* zoom range 14 m (ground-level skirmish) → 190 m (parchment war-map styling)
* cinematic auto-orbit + POI cuts between warbands, owned holdings and clan seats
* tilt-shift blur band, DoF, parchment blend, night factor and grain pushed each frame to the post
  stack (Built-in) or mirrored in the HDRP Depth of Field override

## 7. Performance Notes

Target 60 fps on desktop GPU, 30+ fps on mid-range laptop. The forest is drawn as a handful of
combined static meshes (~880 trees + 2400 grass/reed cards) and the settlements are combined per
structure, so draw calls stay low even with 96 agents and 20 holdings. The fixed simulation runs
at 15 Hz decoupled from render framerate; HDRP SSGI at High quality on a 1080p buffer with fog is
the main GPU cost — drop SSGI quality to Medium on integrated GPUs.
