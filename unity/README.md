# Ashen Crown — Unity Port

The Unity 2022.3 LTS port of Ashen Crown: an autonomous medieval valley simulation
(same Clans, Holdings, Feuds, Warbands, Economy, Faith, Tech and Divine Hands as the web
build at the repository root) rebuilt with a CK3-style dynastic layer and a grimdark
Warhammer-flavoured HDRP-ready rendering stack.

The web version stays untouched at the repository root (`index.html`, `js/`, `styles.css`).
This Unity project lives entirely under `unity/`.

## Opening the Project

1. Install **Unity 2022.3.40f1 LTS** with Windows/Mac/Linux Build Support (or newer 2022.3 LTS).
2. Open the `unity/` folder from Unity Hub. The package manifest installs:
   * `com.unity.cinemachine` 2.10.1
   * `com.unity.render-pipelines.high-definition` 14.0.11
   * `com.unity.ugui` 1.0.0 and the standard built-in modules
3. On first import, `Assets/Editor/AshenCrownSetup.cs` creates `Assets/Scenes/Valley.unity`
   (a single `AshenGame` object), applies Linear colour space and 1920×1080 defaults, and
   registers the scene in Build Settings. You can recreate it any time with
   **Ashen Crown > Create Valley Scene**.
4. Open `Assets/Scenes/Valley.unity` and press **Play**. The entire world is generated
   procedurally at runtime — terrain, river, ~880 trees, 20 holdings, 3 clan seats, 38
   founder agents, structures, banners, UI. No prefabs or imported art are required.

`AshenBootstrap` (`RuntimeInitializeOnLoadMethod`) also spawns `AshenGame` automatically, so
pressing Play in *any* scene starts the simulation.

## Rendering Pipelines

* **Default — Built-in Render Pipeline (works immediately, zero setup):** hand-written shaders
  in `Assets/Resources/Shaders/`:
  * `AshenTerrainPOM.shader` — layered dead grass / rock / mud / snow, parallax occlusion
    mapping over a procedural + stamped wagon-rut height field, standing-water puddles that
    reflect the sky, global wetness + snow cover.
  * `AshenWater.shader` — flowing depth-faded river with foam, Fresnel sky reflection and
    winter freeze-over.
  * `AshenSkybox.shader` — procedural overcast cloud deck with sun/moon glow, stars and
    lightning strikes.
  * `AshenFoliage.shader` — vertex-colour wind sway and seasonal dry tint.
  * `AshenPostFX.shader` + `DioramaPostFx.cs` — tilt-shift diorama blur, depth of field,
    pseudo-SSAO, bloom, cold film grade, vignette, grain, and the high-altitude parchment
    war-map transition.
  * Dynamic skybox GI: `EnvironmentController` drives a real-time sun/moon, trilight ambient,
    exponential fog, rain/snow/mist/embers particles and `DynamicGI.UpdateEnvironment()`.
* **HDRP (optional, for full SSGI + physical sky + volumetric fog):** full configuration in
  `Assets/Settings/HDRP/AshenCrown_HDRP_Spec.md`, plus the menu
  **Ashen Crown > Configure HDRP Grimdark Volume (best effort)** which builds a Volume profile
  with Physically Based Sky, SSGI, volumetric fog, fixed overcast exposure, ACES grade and DoF.
  `MaterialFactory` detects an active HDRP asset and automatically switches all generated
  materials to `HDRP/Lit` (plus physical lux/lumen light units); the built-in post stack
  steps aside for HDRP's Volume stack.

## Visual Direction (Concept Reference)

Gloomy overcast river camp: lead-grey clouds, cold fog in the basin, dead frosted grass,
churned mud with wagon ruts and sky-mirroring puddles, spiked timber palisades, smouldering
fires with grey smoke, ragged heraldic banners. Clan aesthetics:

* **Red Hand** — spiked timber, rough iron executioner blades, blood-dyed war mantles.
* **Ash Ravens** — dark crow-feather cloaks, carved bone talismans, obsidian daggers.
* **Pale Stags** — weathered wicker effigies, bleached stag-skull helms with antlers, mossy
  standing rune stones.

The default camera opens in cinematic mode on the Pale Stags seat beside the river; all 20
holdings have tattered cloth banners that fray over time.

## Architecture

```
Assets/
  Editor/AshenCrownSetup.cs        first-run scene + player settings + HDRP volume tool
  Resources/Shaders/               Ashen built-in pipeline shaders
  Settings/HDRP/AshenCrown_HDRP_Spec.md
  Scripts/
    AshenBootstrap.cs              runtime scene bootstrap
    AshenGame.cs                   orchestrator, input, selection, divine powers
    Core/                          SimulationController(.Agents), AgentBrain, NeuralAgent,
                                   SimData, SimMath — 15 Hz fixed-step simulation
    Dynasty/                       BloodlineSystem, MentalBreakSystem, CharacterWearSystem
    Camera/DioramaCameraRig.cs     Cinemachine 45° tilt-shift diorama rig
    Render/                        Environment, WorldBuilder, SettlementRenderer,
                                   PeopleRenderer, ResourceRenderer, RealmOverlay,
                                   ClothBanner, FireFx, MeshKit, MeshCache, MaterialFactory,
                                   DioramaPostFx, FoliageMeshBuilder
    UI/AshenUI.cs                  runtime uGUI HUD, Realm/Chronicle panels, inspector, god bar
```

### Core simulation (exact requirements met)

* **Deterministic fixed 15 Hz tick** — `SimulationController.Advance(renderDt, speed)`
  accumulates render time and runs `StepFixed(1/15f)` zero or more times per frame; render
  framerate is fully decoupled. All randomness uses the deterministic `Mulberry32` PRNG.
* **Neural agents** — `NeuralAgent` + `AgentBrain`: **18 senses** (food, hunger, cold, fear,
  pain, health, water, shelter, crowd, kin, threat, dark, fire, wealth, faith, season, etc.),
  **10-node recurrent hidden layer** with recurrent context, **tanh** activations, **8 action
  outputs**, and Hebbian eligibility traces with reward reinforcement. Arrays are pre-allocated:
  no per-tick GC allocations in the brain.
* **Living valley** — 20 holdings (3 clan seats + 17 wild/claimable), clans, chief succession,
  taxes, warbands, feuds with truces, tech eras, markets, royal/Crown autonomous building and
  recruiting, famine, plague, drought, bounty, monolith and smite powers.

### Dynasty (CK3-style)

* `BloodlineSystem` — children blend both parents' neural bias weights and genome (physical
  traits, aptitudes, susceptibilities) plus a chance to inherit a parent's coping trait.
* `MentalBreakSystem` — sustained Fear near max, Pain or Hunger thresholds trigger breaks that
  permanently assign **Flagellant**, **Paranoid**, **Reclusive** or **Berserk** coping traits;
  traits bias the brain and change behaviour/visuals.
* `CharacterWearSystem` — dynamic mud splatter (weather + work), blood and battle-scar decals
  scaled by injury, and hair greying with age; read by `PeopleRenderer`.

### Camera & controls

* Mouse: **WASD** pan, **middle-drag** pan, **right-drag** orbit, **Q/E** rotate,
  **mouse wheel** zoom (14 m ground-level → 190 m parchment map), **left click** select an
  agent, structure or holding.
* Touch: one-finger drag pans, two-finger drag pans, pinch zooms, twist rotates.
* **Space** pause/resume, **1 / 2 / 4** sim speed, **R** realm overlay (borders, banners,
  holding labels), **C** cinematic auto-camera, **Esc** cancel placement / deselect.
* UI: top bar (clock, speed, Realm/Chronicle/Map/Cinematic), inspector with vitality, hunger,
  cold and fear bars, divine hands bar (Plague, Drought, Bounty, Monolith, Smite) with
  cooldown readouts, toasts and placement hints.

## Notes / Limitations

* This Unity project was authored outside a Unity editor and has **not yet been compiled or
  run**; open it in Unity 2022.3 LTS and let the console report any first-import fix-ups.
* Built-in pipeline mode is the tested-by-design default and needs no setup. HDRP mode is
  configuration-driven (see the HDRP spec); SSGI requires an HDRP asset plus the Volume
  overrides documented there.
* `Library/`, `Temp/`, `Logs/`, `UserSettings/` are ignored via `unity/.gitignore`.
