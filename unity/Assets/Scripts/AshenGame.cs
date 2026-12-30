using UnityEngine;
using UnityEngine.EventSystems;

namespace AshenCrown
{
    /// <summary>
    /// Orchestrates the living valley: fixed-step simulation, renderers, Cinemachine
    /// diorama camera, weather/GI environment, divine hands and runtime UI.
    /// </summary>
    public class AshenGame : MonoBehaviour
    {
        public SimulationController sim;
        public DioramaCameraRig rig;
        public EnvironmentController env;
        public WorldBuilder world;
        public ResourceRenderer resourceRenderer;
        public SettlementRenderer settlementRenderer;
        public RealmOverlay realmOverlay;
        public PeopleRenderer peopleRenderer;
        public AshenUI ui;
        public Camera mainCamera;

        public int Speed { get; private set; }
        public string PlacementHint { get; private set; }
        public NeuralAgent SelectedAgent { get; private set; }
        public Structure SelectedStructure { get; private set; }
        public Holding SelectedHolding { get; private set; }

        private int desiredSpeed = 1;
        private DivinePower pendingPower = DivinePower.None;
        private bool overlayVisible;
        private Vector2 pressPos;
        private float pressTime;
        private bool pressActive;
        private bool configured;

        private void Start()
        {
            if (configured) return;
            configured = true;
            Application.targetFrameRate = 60;
            QualitySettings.shadows = ShadowQuality.All;
            QualitySettings.shadowDistance = 150f;
            QualitySettings.shadowCascades = 4;
            QualitySettings.shadowResolution = ShadowResolution.High;
            QualitySettings.anisotropicFiltering = AnisotropicFiltering.Enable;
            QualitySettings.vSyncCount = 1;
            Speed = desiredSpeed;
            PlacementHint = "";

            sim = new SimulationController();
            sim.Initialize(1379);

            // main camera
            GameObject camGo = new GameObject("AshenCrownCamera");
            camGo.tag = "MainCamera";
            mainCamera = camGo.AddComponent<Camera>();
            mainCamera.clearFlags = CameraClearFlags.Skybox;
            mainCamera.backgroundColor = new Color(0.2f, 0.22f, 0.24f);
            mainCamera.allowHDR = true;
            camGo.AddComponent<AudioListener>();
            rig = camGo.AddComponent<DioramaCameraRig>();

            // world first so environment can drive terrain & water materials
            GameObject worldGo = new GameObject("World");
            world = worldGo.AddComponent<WorldBuilder>();
            world.Build(sim, transform);

            GameObject envGo = new GameObject("Environment");
            env = envGo.AddComponent<EnvironmentController>();
            env.Setup(transform, sim, world.terrainMat, world.waterMat, world.foliageMat);
            RigLighting();

            GameObject resGo = new GameObject("Resources");
            resourceRenderer = resGo.AddComponent<ResourceRenderer>();
            resourceRenderer.Setup(sim, transform);

            GameObject settleGo = new GameObject("Settlements");
            settlementRenderer = settleGo.AddComponent<SettlementRenderer>();
            settlementRenderer.Setup(sim, transform);

            GameObject overlayGo = new GameObject("RealmOverlay");
            realmOverlay = overlayGo.AddComponent<RealmOverlay>();
            realmOverlay.Setup(sim, transform);
            overlayVisible = false;
            realmOverlay.SetVisible(false);

            GameObject peopleGo = new GameObject("People");
            peopleRenderer = peopleGo.AddComponent<PeopleRenderer>();
            peopleRenderer.Setup(sim, transform);

            rig.Setup(mainCamera, sim, transform);
            rig.SetCinematic(true);

            GameObject uiGo = new GameObject("UI");
            ui = uiGo.AddComponent<AshenUI>();
            ui.Setup(this, sim, rig);
        }

        private void RigLighting()
        {
            RenderSettings.ambientMode = UnityEngine.Rendering.AmbientMode.Trilight;
            RenderSettings.ambientSkyColor = new Color(0.28f, 0.31f, 0.35f);
            RenderSettings.ambientEquatorColor = new Color(0.22f, 0.23f, 0.23f);
            RenderSettings.ambientGroundColor = new Color(0.08f, 0.075f, 0.065f);
        }

        private void Update()
        {
            if (!configured || sim == null) return;
            float dt = Time.deltaTime;
            sim.Advance(dt, Speed);
            env.UpdateEnvironment(dt, sim, mainCamera);
            resourceRenderer.Sync();
            settlementRenderer.Sync(dt);
            realmOverlay.Sync();
            peopleRenderer.Sync(dt);
            rig.UpdateRig(dt, sim);
            HandleKeyboard();
            HandlePointer();
            UpdateSelection();
            ui.UpdateHud(dt);
        }

        private void HandleKeyboard()
        {
            if (Input.GetKeyDown(KeyCode.Space))
            {
                if (Speed == 0) SetSpeed(desiredSpeed <= 0 ? 1 : desiredSpeed);
                else { desiredSpeed = Speed; SetSpeed(0); }
            }
            if (Input.GetKeyDown(KeyCode.Alpha1)) SetSpeed(1);
            if (Input.GetKeyDown(KeyCode.Alpha2)) SetSpeed(2);
            if (Input.GetKeyDown(KeyCode.Alpha4)) SetSpeed(4);
            if (Input.GetKeyDown(KeyCode.R)) ToggleRealmOverlay();
            if (Input.GetKeyDown(KeyCode.C)) rig.SetCinematic(!rig.cinematic);
            if (Input.GetKeyDown(KeyCode.Escape))
            {
                if (pendingPower != DivinePower.None) CancelPlacement();
                else ClearSelection();
            }
            if (Input.GetMouseButtonDown(1) && pendingPower != DivinePower.None) CancelPlacement();
        }

        private void HandlePointer()
        {
            if (Input.GetMouseButtonDown(0))
            {
                pressPos = Input.mousePosition;
                pressTime = Time.time;
                pressActive = true;
            }
            if (Input.GetMouseButtonUp(0) && pressActive)
            {
                pressActive = false;
                if ((Input.mousePosition - pressPos).sqrMagnitude < 100f && Time.time - pressTime < 0.45f)
                    if (!IsPointerOverUi()) HandleClick(Input.mousePosition);
            }
            if (Input.touchCount == 1)
            {
                Touch t = Input.GetTouch(0);
                if (t.phase == TouchPhase.Began) { pressPos = t.position; pressTime = Time.time; pressActive = true; }
                else if (t.phase == TouchPhase.Ended && pressActive)
                {
                    pressActive = false;
                    if ((t.position - pressPos).sqrMagnitude < 100f && Time.time - pressTime < 0.4f && !IsPointerOverUi())
                        HandleClick(t.position);
                }
                else if (t.phase == TouchPhase.Moved && (t.position - pressPos).sqrMagnitude > 400f) pressActive = false;
            }
        }

        private bool IsPointerOverUi()
        {
            if (EventSystem.current == null) return false;
            if (Input.touchCount > 0) return EventSystem.current.IsPointerOverGameObject(Input.GetTouch(0).fingerId);
            return EventSystem.current.IsPointerOverGameObject();
        }

        private void HandleClick(Vector3 screenPos)
        {
            if (pendingPower != DivinePower.None)
            {
                Vector3 hit;
                if (rig.ScreenToGround(screenPos, out hit))
                {
                    if (pendingPower == DivinePower.Monolith) sim.PowerMonolith(hit.x, hit.z);
                    else if (pendingPower == DivinePower.Smite) sim.PowerSmite(hit.x, hit.z);
                    CancelPlacement();
                }
                return;
            }
            // pick agents first by screen proximity
            NeuralAgent bestAgent = null;
            float bestPx = 36f * 36f;
            float bestPx2 = 60f * 60f;
            for (int i = 0; i < sim.agents.Count; i++)
            {
                NeuralAgent a = sim.agents[i];
                if (a.dead) continue;
                Vector3 wp = new Vector3(a.x, a.y + 1.1f, a.z);
                Vector3 sp = mainCamera.WorldToScreenPoint(wp);
                if (sp.z <= 0f) continue;
                float dx = sp.x - screenPos.x, dy = sp.y - screenPos.y;
                float d2 = dx * dx + dy * dy;
                float limit = bestAgent == null ? bestPx : bestPx2;
                if (d2 < limit) { bestPx2 = limit; bestAgent = a; }
            }
            if (bestAgent != null)
            {
                SelectAgent(bestAgent);
                return;
            }
            Vector3 groundHit;
            if (!rig.ScreenToGround(screenPos, out groundHit)) { ClearSelection(); return; }
            Structure bestS = null;
            float bestSD = 5f;
            for (int i = 0; i < sim.structures.Count; i++)
            {
                Structure s = sim.structures[i];
                if (s.destroyed) continue;
                float r = 2.4f + StructureRadius(s.type);
                float d = SimMath.Dist(s.x, s.z, groundHit.x, groundHit.z);
                if (d < r && d < bestSD) { bestSD = d; bestS = s; }
            }
            if (bestS != null) { SelectStructure(bestS); return; }
            Holding bestH = null;
            float bestHD = 6.5f;
            for (int i = 0; i < sim.holdings.Count; i++)
            {
                float d = SimMath.Dist(sim.holdings[i].x, sim.holdings[i].z, groundHit.x, groundHit.z);
                if (d < bestHD) { bestHD = d; bestH = sim.holdings[i]; }
            }
            if (bestH != null) SelectHolding(bestH);
            else ClearSelection();
        }

        private float StructureRadius(string type)
        {
            StructureInfo info;
            return StructureDefs.TryGetValue(type, out info) ? info.radius : 2.2f;
        }

        public void SelectAgent(NeuralAgent a) { SelectedAgent = a; SelectedStructure = null; SelectedHolding = null; }
        public void SelectStructure(Structure s) { SelectedStructure = s; SelectedAgent = null; SelectedHolding = null; }
        public void SelectHolding(Holding h) { SelectedHolding = h; SelectedAgent = null; SelectedStructure = null; }
        public void ClearSelection() { SelectedAgent = null; SelectedStructure = null; SelectedHolding = null; }

        private void UpdateSelection()
        {
            if (SelectedAgent != null && SelectedAgent.dead) SelectedAgent = null;
            if (SelectedStructure != null && SelectedStructure.destroyed) SelectedStructure = null;
            if (SelectedAgent != null) peopleRenderer.SetSelected(SelectedAgent.Position);
            else if (SelectedStructure != null) peopleRenderer.SetSelected(new Vector3(SelectedStructure.x, 0f, SelectedStructure.z));
            else if (SelectedHolding != null) peopleRenderer.SetSelected(new Vector3(SelectedHolding.x, 0f, SelectedHolding.z));
            else peopleRenderer.SetSelected(null);
        }

        public void SetSpeed(int v)
        {
            Speed = v;
            if (v > 0) desiredSpeed = v;
        }

        public void ToggleRealmOverlay()
        {
            overlayVisible = !overlayVisible;
            realmOverlay.SetVisible(overlayVisible);
        }

        public void UsePower(DivinePower p)
        {
            if (p == DivinePower.Monolith || p == DivinePower.Smite)
            {
                if (sim.HasCooldown(p == DivinePower.Monolith ? "monolith" : "smite")) return;
                pendingPower = p;
                PlacementHint = p == DivinePower.Monolith ? "Click the valley floor to place the Black Obelisk (Esc cancels)" : "Click the valley floor to call down lightning (Esc cancels)";
                ClearSelection();
                return;
            }
            if (p == DivinePower.Plague) sim.PowerPlague();
            else if (p == DivinePower.Drought) sim.PowerDrought();
            else if (p == DivinePower.Bounty) sim.PowerBounty();
        }

        private void CancelPlacement()
        {
            pendingPower = DivinePower.None;
            PlacementHint = "";
        }
    }
}
