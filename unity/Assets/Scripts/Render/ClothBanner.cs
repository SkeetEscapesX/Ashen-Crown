using UnityEngine;

namespace AshenCrown
{
    /// <summary>
    /// Verlet cloth simulation for ragged heraldic banners hanging from clan longhouses,
    /// keeps and war hosts. Cloth flutters in the valley wind and tears over time.
    /// </summary>
    public class ClothBanner : MonoBehaviour
    {
        public const int Cols = 6;
        public const int Rows = 9;
        public float windStrength = 1f;
        public float tatter; // 0..1 ragged destruction over time
        public Color tint = Color.red;
        public Color dark = Color.black;
        public int heraldryStyle;
        public float tatterRate = 0.0015f;
        public bool rag;
        public bool isWarband;

        private Mesh mesh;
        private MeshRenderer rendererRef;
        private Vector3[] cur;
        private Vector3[] prev;
        private Vector3[] normals;
        private float width = 1.4f;
        private float height = 2.2f;
        private int lastTatterStep = -1;
        private Vector3[] lastWorldVertices;
        private bool initialised;
        private float age;

        public static ClothBanner Create(Transform parent, Vector3 localPos, Vector3 localEuler, float width, float height,
            Color tint, Color dark, int style, bool warband = false, float initialTatter = 0f)
        {
            GameObject go = new GameObject("ClothBanner");
            go.transform.SetParent(parent, false);
            go.transform.localPosition = localPos;
            go.transform.localRotation = Quaternion.Euler(localEuler);
            ClothBanner b = go.AddComponent<ClothBanner>();
            b.width = width; b.height = height; b.tint = tint; b.dark = dark; b.heraldryStyle = style;
            b.isWarband = warband; b.tatter = Mathf.Clamp01(initialTatter);
            b.rag = true;
            b.Build();
            return b;
        }

        private void Build()
        {
            int count = Cols * Rows;
            cur = new Vector3[count];
            prev = new Vector3[count];
            normals = new Vector3[count];
            for (int y = 0; y < Rows; y++)
            {
                for (int x = 0; x < Cols; x++)
                {
                    float u = x / (float)(Cols - 1);
                    float v = y / (float)(Rows - 1);
                    Vector3 p = new Vector3((u - 0.5f) * width + Mathf.Sin(v * 3f) * 0.04f, -0.12f - v * height, Mathf.Sin(u * 2.4f + v * 1.8f) * 0.06f + v * 0.05f);
                    cur[y * Cols + x] = p;
                    prev[y * Cols + x] = p;
                    normals[y * Cols + x] = Vector3.forward;
                }
            }
            mesh = new Mesh();
            mesh.name = "ClothMesh";
            mesh.MarkDynamic();
            mesh.indexFormat = UnityEngine.Rendering.IndexFormat.UInt16;
            mesh.vertices = cur;
            RebuildTriangles();
            mesh.RecalculateBounds();
            mesh.RecalculateNormals();
            MeshFilter mf = gameObject.AddComponent<MeshFilter>();
            mf.sharedMesh = mesh;
            rendererRef = gameObject.AddComponent<MeshRenderer>();
            Texture2D tex = MakeHeraldryTexture(tint, dark, heraldryStyle);
            Material mat = MaterialFactory.Pbr(tint, 0.18f, 0f, tex);
            if (mat.HasProperty("_Cull")) mat.SetFloat("_Cull", 0f);
            if (mat.HasProperty("_DoubleSidedEnable")) mat.SetFloat("_DoubleSidedEnable", 1f);
            mat.mainTextureScale = Vector2.one;
            rendererRef.sharedMaterial = mat;
            rendererRef.shadowCastingMode = UnityEngine.Rendering.ShadowCastingMode.On;
            initialised = true;
        }

        private void RebuildTriangles()
        {
            // Triangles for front and back (double-sided cloth), hiding the lower ragged rows as tatter grows.
            int maxTris = (Cols - 1) * (Rows - 1) * 2;
            int[] tris = new int[maxTris * 3 * 2];
            int t = 0;
            int tearRow = Mathf.FloorToInt(Rows * (1f - tatter * 0.72f));
            for (int y = 0; y < Rows - 1; y++)
            {
                for (int x = 0; x < Cols - 1; x++)
                {
                    if (y >= tearRow - 1) continue;
                    float edgeNoise = Mathf.Sin((x * 7.1f + y * 3.7f + tatter * 40f)) * 1.6f;
                    if (tatter > 0.15f && y >= tearRow - 2 && edgeNoise < -0.4f) continue;
                    int a = y * Cols + x, b = a + 1, c = a + Cols, d = c + 1;
                    // front
                    tris[t++] = a; tris[t++] = c; tris[t++] = b;
                    tris[t++] = b; tris[t++] = c; tris[t++] = d;
                    // back
                    tris[t++] = a; tris[t++] = b; tris[t++] = c;
                    tris[t++] = b; tris[t++] = d; tris[t++] = c;
                }
            }
            int[] outTris = new int[t];
            System.Array.Copy(tris, outTris, t);
            mesh.triangles = outTris;
        }

        public void SetHeraldry(Color newTint, Color newDark, int newStyle)
        {
            if (!initialised || rendererRef == null) return;
            tint = newTint; dark = newDark; heraldryStyle = newStyle;
            Texture2D tex = MakeHeraldryTexture(tint, dark, heraldryStyle);
            Material mat = rendererRef.sharedMaterial;
            if (mat == null) return;
            if (mat.HasProperty("_BaseColorMap")) mat.SetTexture("_BaseColorMap", tex);
            mat.mainTexture = tex;
            if (mat.HasProperty("_BaseColor")) mat.SetColor("_BaseColor", Color.white);
            if (mat.HasProperty("_Color")) mat.SetColor("_Color", Color.white);
        }

        private void Update()
        {
            if (!initialised || rendererRef == null || !rendererRef.enabled) return;
            float dt = Mathf.Min(0.033f, Time.deltaTime);
            age += dt;
            if (tatter < 1f && tatterRate > 0f) tatter = Mathf.Min(1f, tatter + dt * tatterRate * (0.7f + windStrength * 0.5f));
            int tStep = Mathf.FloorToInt(tatter * 24f);
            if (tStep != lastTatterStep)
            {
                lastTatterStep = tStep;
                RebuildTriangles();
            }
            Vector3 worldWind = new Vector3(
                Mathf.Sin(Time.time * 1.7f + transform.position.x * 0.3f) * 0.7f + Mathf.Sin(Time.time * 3.1f + 1.2f) * 0.3f,
                0f,
                Mathf.Cos(Time.time * 1.3f + transform.position.z * 0.25f) * 0.6f);
            worldWind *= windStrength * (0.35f + EnvironmentController.GlobalWind) * (isWarband ? 2.2f : 1f);
            Vector3 localWind = transform.InverseTransformDirection(worldWind);
            float damp = 0.985f;
            Vector3 gravity = new Vector3(0f, -3.8f, 0f);
            float dt2 = dt * dt;
            int count = cur.Length;
            for (int i = 0; i < count; i++)
            {
                int x = i % Cols, y = i / Cols;
                Vector3 pos = cur[i];
                Vector3 temp = pos;
                Vector3 vel = (pos - prev[i]) * damp;
                Vector3 force = gravity;
                if (y > 0)
                {
                    float flutter = Mathf.Sin(Time.time * 4.2f + y * 0.8f + x * 0.5f + transform.position.x);
                    force += localWind * (1f + flutter * 0.55f) * (y / (float)(Rows - 1));
                    force.z += localWind.x * flutter * 0.25f;
                }
                pos += vel + force * dt2 * 42f;
                if (y == 0)
                {
                    float u = x / (float)(Cols - 1);
                    pos = new Vector3((u - 0.5f) * width, -0.04f, Mathf.Sin(Time.time * 1.4f + u * 3f) * 0.02f);
                }
                prev[i] = temp;
                cur[i] = pos;
            }
            // distance constraints
            for (int iter = 0; iter < 2; iter++)
            {
                for (int y = 1; y < Rows; y++)
                {
                    for (int x = 0; x < Cols; x++)
                    {
                        int i = y * Cols + x;
                        int up = (y - 1) * Cols + x;
                        SolveConstraint(i, up, height / (Rows - 1));
                        if (x > 0) SolveConstraint(i, y * Cols + (x - 1), width / (Cols - 1));
                    }
                }
            }
            mesh.vertices = cur;
            // manual normals keep both cloth faces lit consistently even with duplicated windings
            for (int y = 0; y < Rows; y++)
            {
                for (int x = 0; x < Cols; x++)
                {
                    int i = y * Cols + x;
                    Vector3 right = cur[y * Cols + Mathf.Min(Cols - 1, x + 1)] - cur[y * Cols + Mathf.Max(0, x - 1)];
                    Vector3 down = cur[Mathf.Min(Rows - 1, y + 1) * Cols + x] - cur[Mathf.Max(0, y - 1) * Cols + x];
                    Vector3 n = Vector3.Cross(down, right);
                    if (n.sqrMagnitude < 0.00001f) n = Vector3.forward;
                    normals[i] = n.normalized;
                }
            }
            mesh.normals = normals;
            // only compute bounds occasionally to save cost
            if (Time.frameCount % 12 == 0) mesh.RecalculateBounds();
        }

        private void SolveConstraint(int a, int b, float rest)
        {
            Vector3 d = cur[b] - cur[a];
            float len = d.magnitude;
            if (len < 0.0001f) return;
            float diff = (len - rest) / len;
            int aRow = a / Cols, bRow = b / Cols;
            bool aPinned = aRow == 0, bPinned = bRow == 0;
            if (aPinned && bPinned) return;
            if (aPinned) cur[b] -= d * diff;
            else if (bPinned) cur[a] += d * diff;
            else { cur[a] += d * diff * 0.5f; cur[b] -= d * diff * 0.5f; }
        }

        /// <summary>Procedural heraldic cloth texture: Red Hand, Ash Ravens or Pale Stags.</summary>
        public static Texture2D MakeHeraldryTexture(Color tint, Color dark, int style)
        {
            const int W = 96, H = 160;
            Texture2D tex = new Texture2D(W, H, TextureFormat.RGBA32, false);
            Color[] px = new Color[W * H];
            Color bone = new Color(0.80f, 0.75f, 0.62f);
            Color blood = new Color(0.46f, 0.10f, 0.09f);
            for (int y = 0; y < H; y++)
            {
                for (int x = 0; x < W; x++)
                {
                    float u = x / (float)(W - 1), v = y / (float)(H - 1);
                    Color baseCol = Color.Lerp(dark * 0.8f, tint, Mathf.Clamp01(0.35f + v * 0.7f));
                    // weave lines and grime
                    float weave = ((x % 3 == 0) ? 0.04f : 0f) + ((y % 4 == 0) ? -0.03f : 0f);
                    float stain = Mathf.PerlinNoise(x * 0.09f, y * 0.07f) * 0.25f;
                    float edge = Mathf.Min(Mathf.Min(u, 1f - u), Mathf.Min(v, 1f - v));
                    if (edge < 0.09f) baseCol *= 0.55f;
                    baseCol += new Color(weave, weave, weave, 0) - new Color(stain, stain, stain, 0) * 0.5f;
                    bool emblem = false;
                    float cu = (u - 0.5f) * 2f, cv = v;
                    if (style == 0)
                    {
                        // Red Hand: crude blood-red hand print on dark cloth
                        if (Mathf.Abs(cu) < 0.28f && cv > 0.28f && cv < 0.62f) emblem = true;
                        if (Mathf.Abs(cu) < 0.24f && cv > 0.62f && cv < 0.74f) emblem = true;
                        for (int f = 0; f < 4; f++)
                        {
                            float fxp = -0.27f + f * 0.18f;
                            if (Mathf.Abs(cu - fxp) < 0.065f && cv > 0.72f && cv < 0.92f - (f == 0 || f == 3 ? 0.06f : 0f)) emblem = true;
                        }
                        if (Mathf.Abs(cu + 0.32f) < 0.06f && cv > 0.45f && cv < 0.66f) emblem = true;
                        if (emblem) baseCol = Color.Lerp(baseCol, blood, 0.85f);
                    }
                    else if (style == 1)
                    {
                        // Ash Ravens: pale raven sigil over charcoal feathers
                        float rv = (cv - 0.55f) / 0.16f;
                        if (Mathf.Abs(rv) < 1f && Mathf.Abs(cu) < 0.42f * (1f - Mathf.Abs(rv) * 0.55f)) emblem = true;
                        if (Mathf.Abs(cu - 0.16f) < 0.08f && cv > 0.4f && cv < 0.58f) emblem = true;
                        if (Mathf.Abs(cu + 0.2f) < 0.07f && cv > 0.62f && cv < 0.86f) emblem = true;
                        if (emblem) baseCol = Color.Lerp(baseCol, bone, 0.8f);
                        else if ((x + y) % 7 == 0) baseCol *= 0.72f;
                    }
                    else
                    {
                        // Pale Stags: antlers and a bleached stag skull on ochre cloth
                        if (Mathf.Abs(cu) < 0.16f && cv > 0.38f && cv < 0.68f) emblem = true;
                        for (int side = -1; side <= 1; side += 2)
                        {
                            float ax = cu - side * 0.22f;
                            if (cv > 0.62f && cv < 0.9f && Mathf.Abs(ax - side * (cv - 0.62f) * 0.5f) < 0.055f) emblem = true;
                            if (cv > 0.72f && cv < 0.83f && Mathf.Abs(ax - side * 0.24f) < 0.04f) emblem = true;
                        }
                        if (emblem) baseCol = Color.Lerp(baseCol, bone, 0.78f);
                    }
                    baseCol.a = 1f;
                    px[y * W + x] = baseCol;
                }
            }
            tex.SetPixels(px);
            tex.Apply();
            tex.wrapMode = TextureWrapMode.Clamp;
            return tex;
        }
    }
}
