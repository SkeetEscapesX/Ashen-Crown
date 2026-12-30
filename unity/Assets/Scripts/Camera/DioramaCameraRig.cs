using Cinemachine;
using UnityEngine;

namespace AshenCrown
{
    /// <summary>
    /// Cinemachine tilt-shift diorama rig: a virtual camera locked at a 45° isometric
    /// elevation with physical lens settings. Zooming transitions seamlessly from a
    /// high-altitude parchment map down to ground-level skirmishes; cinematic mode
    /// drifts between points of interest on its own.
    /// </summary>
    public class DioramaCameraRig : MonoBehaviour
    {
        public const float IsometricElevationDeg = 45f;
        public Camera cam;
        public CinemachineVirtualCamera vcam;
        public CinemachineTransposer transposer;
        public DioramaPostFx postFx;
        public Transform focusTransform;

        public float minDistance = 14f;
        public float maxDistance = 190f;
        public float defaultDistance = 54f;
        public bool cinematic = true;

        private float yaw = Mathf.PI * 0.25f;
        private float yawTarget = Mathf.PI * 0.25f;
        private float distance = 54f;
        private float distanceTarget = 54f;
        private Vector3 focus = new Vector3(6f, 0f, -64f);
        private Vector3 focusTarget = new Vector3(6f, 0f, -64f);
        private float cinematicTimer;
        private int cinematicIndex;
        private SimulationController sim;
        private Vector3 lastMouse;
        private bool draggingRotate, draggingPan;
        private Vector2 lastTouch0, lastTouch1;
        private float lastPinchDist;
        private bool touchActive;
        private float manualInputCooldown;

        public void Setup(Camera camera, SimulationController sim, Transform parent)
        {
            this.sim = sim;
            cam = camera;
            transform.SetParent(parent, false);

            focus = new Vector3(6f, 0f, -64f);
            focusTarget = focus;
            distance = defaultDistance;
            distanceTarget = defaultDistance;
            yaw = Mathf.PI * 0.25f;
            yawTarget = yaw;

            cam.usePhysicalProperties = true;
            cam.sensorSize = new Vector2(36f, 24f);
            cam.gateFit = Camera.GateFitMode.Vertical;
            cam.nearClipPlane = 0.35f;
            cam.farClipPlane = 650f;
            cam.allowHDR = true;
            cam.allowMSAA = false;
            cam.depthTextureMode |= DepthTextureMode.Depth;

            CinemachineBrain brain = cam.gameObject.AddComponent<CinemachineBrain>();
            brain.m_UpdateMethod = CinemachineBrain.UpdateMethod.LateUpdate;
            brain.m_BlendUpdateMethod = CinemachineBrain.BrainUpdateMethod.LateUpdate;

            GameObject focusGo = new GameObject("CameraFocus");
            focusGo.transform.SetParent(transform, false);
            focusGo.transform.position = focus;
            focusTransform = focusGo.transform;

            GameObject vcamGo = new GameObject("IsometricDioramaVCam");
            vcamGo.transform.SetParent(transform, false);
            vcam = vcamGo.AddComponent<CinemachineVirtualCamera>();
            vcam.Priority = 10;
            vcam.Follow = focusTransform;
            vcam.LookAt = focusTransform;
            vcam.m_Lens.FieldOfView = 36f;
            vcam.m_Lens.NearClipPlane = 0.35f;
            vcam.m_Lens.FarClipPlane = 650f;
            transposer = vcam.AddCinemachineComponent<CinemachineTransposer>();
            transposer.m_BindingMode = CinemachineTransposer.BindingMode.WorldSpace;
            transposer.m_FollowOffset = ComputeOffset();
            transposer.m_XDamping = 0.1f;
            transposer.m_YDamping = 0.1f;
            transposer.m_ZDamping = 0.1f;
            CinemachineComposer composer = vcam.AddCinemachineComponent<CinemachineComposer>();
            composer.m_TrackedObjectOffset = Vector3.up * 1.1f;
            composer.m_HorizontalDamping = 0.1f;
            composer.m_VerticalDamping = 0.1f;

            postFx = cam.gameObject.GetComponent<DioramaPostFx>();
            if (postFx == null) postFx = cam.gameObject.AddComponent<DioramaPostFx>();
            if (postFx.postMaterial == null) postFx.postMaterial = MaterialFactory.Custom("AshenPostFX", Color.white);

            cam.transform.position = focus + ComputeOffset();
            cam.transform.rotation = Quaternion.LookRotation(focus - cam.transform.position, Vector3.up);
            ApplyLens();
        }

        private Vector3 ComputeOffset()
        {
            float elev = IsometricElevationDeg * Mathf.Deg2Rad;
            float h = Mathf.Cos(elev) * distance;
            return new Vector3(Mathf.Sin(yaw) * h, Mathf.Sin(elev) * distance, Mathf.Cos(yaw) * h);
        }

        private void ApplyLens()
        {
            if (focusTransform != null) focusTransform.position = focus;
            if (transposer != null) transposer.m_FollowOffset = ComputeOffset();
            if (vcam != null)
            {
                // Long lens high above (map style), wider lens near the ground for skirmish vignettes
                float highT = Mathf.InverseLerp(100f, 185f, distance);
                float fov = Mathf.Lerp(38f, 26f, highT);
                vcam.m_Lens.FieldOfView = fov;
                cam.fieldOfView = fov;
            }
        }

        public void SetCinematic(bool on)
        {
            cinematic = on;
            if (on)
            {
                cinematicTimer = 0f;
                PickCinematicTarget(true);
            }
        }

        public void FocusOn(float x, float z, float dist = -1f)
        {
            focusTarget = new Vector3(Mathf.Clamp(x, -SimMath.WorldLimit + 3f, SimMath.WorldLimit - 3f), 0f, Mathf.Clamp(z, -SimMath.WorldLimit + 3f, SimMath.WorldLimit - 3f));
            if (dist > 0f) distanceTarget = Mathf.Clamp(dist, minDistance, maxDistance);
            cinematic = false;
        }

        public void ResetView()
        {
            yawTarget = Mathf.PI * 0.25f;
            distanceTarget = defaultDistance;
            focusTarget = new Vector3(6f, 0f, -64f);
            cinematic = false;
        }

        private void PickCinematicTarget(bool initial)
        {
            if (sim == null) return;
            Vector3 pick = new Vector3(6f, 0f, -64f);
            if (initial)
            {
                if (sim.clanMap.ContainsKey("stag"))
                {
                    Vector2 c = sim.clanMap["stag"].center;
                    pick = new Vector3(c.x + 2.5f, 0f, c.y - 2f);
                }
                distanceTarget = 46f;
            }
            else
            {
                // weigh warbands and busy seats as points of interest
                if (sim.warbands.Count > 0)
                {
                    Warband wb = sim.warbands[cinematicIndex % sim.warbands.Count];
                    pick = new Vector3(wb.x, 0f, wb.z);
                    distanceTarget = 40f;
                }
                else
                {
                    int owned = 0;
                    for (int i = 0; i < sim.holdings.Count; i++) if (!string.IsNullOrEmpty(sim.holdings[i].ownerClan)) owned++;
                    if (owned > 0)
                    {
                        int idx = cinematicIndex % owned;
                        for (int i = 0; i < sim.holdings.Count; i++)
                        {
                            if (string.IsNullOrEmpty(sim.holdings[i].ownerClan)) continue;
                            if (idx == 0) { pick = new Vector3(sim.holdings[i].x, 0f, sim.holdings[i].z); break; }
                            idx--;
                        }
                    }
                    distanceTarget = cinematicIndex % 3 == 0 ? 78f : 44f;
                }
                cinematicIndex++;
            }
            focusTarget = new Vector3(Mathf.Clamp(pick.x, -SimMath.WorldLimit + 4f, SimMath.WorldLimit - 4f), 0f, Mathf.Clamp(pick.z, -SimMath.WorldLimit + 4f, SimMath.WorldLimit - 4f));
        }

        public void UpdateRig(float dt, SimulationController sim)
        {
            this.sim = sim;
            HandleInput(dt);
            if (manualInputCooldown > 0f) manualInputCooldown -= dt;

            if (cinematic)
            {
                yawTarget += dt * 0.075f;
                cinematicTimer -= dt;
                if (cinematicTimer <= 0f)
                {
                    cinematicTimer = 15f + (sim != null ? sim.rand.NextFloat() * 8f : 4f);
                    PickCinematicTarget(false);
                }
            }

            // smooth zoom & camera movement
            yaw = Mathf.LerpAngle(yaw * Mathf.Rad2Deg, yawTarget * Mathf.Rad2Deg, 1f - Mathf.Exp(-dt * 3.2f)) * Mathf.Deg2Rad;
            distance = Mathf.Lerp(distance, distanceTarget, 1f - Mathf.Exp(-dt * 3.4f));
            focus = Vector3.Lerp(focus, focusTarget, 1f - Mathf.Exp(-dt * 2.8f));
            focus.y = 0f;
            ApplyLens();

            // tilt-shift & zoom-style post parameters
            if (postFx != null && sim != null)
            {
                float highT = Mathf.InverseLerp(105f, 175f, distance);
                postFx.parchment = Mathf.SmoothStep(0f, 1f, highT);
                postFx.focusDistance = Mathf.Max(4f, distance * 0.94f);
                postFx.dofRange = Mathf.Lerp(6f, 30f, Mathf.InverseLerp(18f, 100f, distance));
                postFx.dofStrength = Mathf.Lerp(1.15f, 0.25f, highT);
                postFx.tiltBlur = Mathf.Lerp(2.5f, 0.65f, highT);
                postFx.focusBand = Mathf.Lerp(0.24f, 0.14f, highT);
                postFx.focusY = 0.5f;
                postFx.night = sim.nightFactor;
                postFx.saturation = Mathf.Lerp(0.88f, 0.55f, postFx.parchment);
                postFx.exposure = Mathf.Lerp(1.04f, 0.96f, postFx.parchment);
            }
        }

        private void HandleInput(float dt)
        {
            // Mouse input (desktop)
            float scroll = Input.GetAxis("Mouse ScrollWheel");
            if (Mathf.Abs(scroll) > 0.0001f)
            {
                distanceTarget = Mathf.Clamp(distanceTarget - scroll * 26f, minDistance, maxDistance);
                if (cinematic && manualInputCooldown <= 0f) { cinematic = false; manualInputCooldown = 0.3f; }
            }
            if (Input.GetMouseButtonDown(1)) draggingRotate = true;
            if (Input.GetMouseButtonUp(1)) draggingRotate = false;
            if (Input.GetMouseButtonDown(2)) draggingPan = true;
            if (Input.GetMouseButtonUp(2)) draggingPan = false;
            if (draggingRotate)
            {
                float dx = Input.GetAxis("Mouse X");
                yawTarget += dx * 2.2f;
                if (cinematic && Mathf.Abs(dx) > 0.01f) { cinematic = false; manualInputCooldown = 0.2f; }
            }
            if (draggingPan)
            {
                float dx = -Input.GetAxis("Mouse X") * distance * 0.9f;
                float dz = -Input.GetAxis("Mouse Y") * distance * 0.9f;
                PanFocus(dx, dz);
                if (cinematic) cinematic = false;
            }
            // WASD / arrows keyboard panning
            float kx = (Input.GetKey(KeyCode.D) ? 1f : 0f) - (Input.GetKey(KeyCode.A) ? 1f : 0f);
            float kz = (Input.GetKey(KeyCode.W) ? 1f : 0f) - (Input.GetKey(KeyCode.S) ? 1f : 0f);
            if (kx != 0f || kz != 0f)
            {
                float sp = distance * 0.55f * dt * 3f;
                Vector3 fwd = new Vector3(Mathf.Sin(yaw), 0f, Mathf.Cos(yaw));
                Vector3 right = new Vector3(Mathf.Cos(yaw), 0f, -Mathf.Sin(yaw));
                PanFocus((-fwd.x * kz + right.x * kx) * sp, (-fwd.z * kz + right.z * kx) * sp);
                cinematic = false;
            }
            if (Input.GetKey(KeyCode.Q)) yawTarget += dt * 1.2f;
            if (Input.GetKey(KeyCode.E)) yawTarget -= dt * 1.2f;

            // Touch input: one-finger pan, pinch zoom, twist rotate
            if (Input.touchCount > 0)
            {
                if (Input.touchCount == 1)
                {
                    Touch t0 = Input.GetTouch(0);
                    if (t0.phase == TouchPhase.Moved)
                    {
                        Vector2 d = t0.deltaPosition;
                        PanFromScreenDelta(d);
                        if (cinematic && d.sqrMagnitude > 4f) cinematic = false;
                    }
                    touchActive = false;
                }
                else if (Input.touchCount >= 2)
                {
                    Touch t0 = Input.GetTouch(0), t1 = Input.GetTouch(1);
                    Vector2 p0 = t0.position, p1 = t1.position;
                    float dist = Vector2.Distance(p0, p1);
                    if (!touchActive)
                    {
                        touchActive = true;
                        lastPinchDist = dist;
                        lastTouch0 = p0; lastTouch1 = p1;
                    }
                    else
                    {
                        if (lastPinchDist > 10f && dist > 10f)
                        {
                            float ratio = lastPinchDist / dist;
                            distanceTarget = Mathf.Clamp(distanceTarget * ratio, minDistance, maxDistance);
                        }
                        Vector2 midDelta = ((p0 + p1) * 0.5f) - ((lastTouch0 + lastTouch1) * 0.5f);
                        PanFromScreenDelta(midDelta);
                        float a0 = Mathf.Atan2(t1.position.y - t0.position.y, t1.position.x - t0.position.x);
                        float a1 = Mathf.Atan2(lastTouch1.y - lastTouch0.y, lastTouch1.x - lastTouch0.x);
                        float da = Mathf.DeltaAngle(a1 * Mathf.Rad2Deg, a0 * Mathf.Rad2Deg) * Mathf.Deg2Rad;
                        yawTarget -= da * 0.8f;
                        lastPinchDist = dist;
                        lastTouch0 = p0; lastTouch1 = p1;
                        if (cinematic && (Mathf.Abs(ratio - 1f) > 0.01f || midDelta.sqrMagnitude > 4f)) cinematic = false;
                    }
                }
            }
            else touchActive = false;
        }

        private void PanFromScreenDelta(Vector2 delta)
        {
            float scale = distance * 0.0022f;
            Vector3 right = new Vector3(Mathf.Cos(yaw), 0f, -Mathf.Sin(yaw));
            Vector3 fwd = new Vector3(Mathf.Sin(yaw), 0f, Mathf.Cos(yaw));
            PanFocus((-right.x * delta.x - fwd.x * delta.y) * scale, (-right.z * delta.x - fwd.z * delta.y) * scale);
        }

        private void PanFocus(float dx, float dz)
        {
            focusTarget.x = Mathf.Clamp(focusTarget.x + dx, -SimMath.WorldLimit + 4f, SimMath.WorldLimit - 4f);
            focusTarget.z = Mathf.Clamp(focusTarget.z + dz, -SimMath.WorldLimit + 4f, SimMath.WorldLimit - 4f);
        }

        /// <summary>Ray-march the height field under a screen point (for selection and divine placement).</summary>
        public bool ScreenToGround(Vector3 screenPos, out Vector3 hit)
        {
            hit = Vector3.zero;
            if (cam == null) return false;
            Ray ray = cam.ScreenPointToRay(screenPos);
            float t = 0f;
            Vector3 p = ray.origin;
            float prevDiff = p.y - SimMath.HeightAt(p.x, p.z);
            for (int i = 0; i < 120; i++)
            {
                float step = Mathf.Max(0.4f, t * 0.03f + 0.5f);
                t += step;
                p = ray.origin + ray.direction * t;
                float h = SimMath.HeightAt(p.x, p.z);
                float diff = p.y - h;
                if (prevDiff > 0f && diff <= 0f)
                {
                    float lo = t - step, hi = t;
                    for (int k = 0; k < 12; k++)
                    {
                        float mid = (lo + hi) * 0.5f;
                        Vector3 pm = ray.origin + ray.direction * mid;
                        if (pm.y - SimMath.HeightAt(pm.x, pm.z) > 0f) lo = mid; else hi = mid;
                    }
                    float tt = (lo + hi) * 0.5f;
                    p = ray.origin + ray.direction * tt;
                    p.y = SimMath.GroundHeight(p.x, p.z);
                    if (Mathf.Sqrt(p.x * p.x + p.z * p.z) > SimMath.WorldLimit + 6f) return false;
                    hit = p;
                    return true;
                }
                prevDiff = diff;
                if (t > 520f) break;
            }
            return false;
        }
    }
}
