using System.Collections.Generic;
using UnityEngine;

namespace AshenCrown
{
    /// <summary>
    /// Builds the valley terrain (height field + POM wagon-rut map), the winding river,
    /// framing cliffs and northern crags, and a dense combined-mesh forest and grassland.
    /// </summary>
    public class WorldBuilder : MonoBehaviour
    {
        public Material terrainMat;
        public Material waterMat;
        public Material foliageMat;
        public Material barkMat;
        public Material rockMat;
        public Material grassMat;
        public GameObject waterObject;

        private const float TerrainSpan = 300f;

        public void Build(SimulationController sim, Transform parent)
        {
            transform.SetParent(parent, false);
            BuildTerrain();
            BuildWater();
            BuildCliffs(sim);
            BuildVegetation(sim);
        }

        private void BuildTerrain()
        {
            int res = 190;
            float half = TerrainSpan * 0.5f;
            int vertCount = (res + 1) * (res + 1);
            Vector3[] verts = new Vector3[vertCount];
            Vector2[] uvs = new Vector2[vertCount];
            for (int z = 0; z <= res; z++)
            {
                for (int x = 0; x <= res; x++)
                {
                    float wx = -half + (x / (float)res) * TerrainSpan;
                    float wz = -half + (z / (float)res) * TerrainSpan;
                    int idx = z * (res + 1) + x;
                    verts[idx] = new Vector3(wx, SimMath.HeightAt(wx, wz), wz);
                    uvs[idx] = new Vector2((wx + half) / TerrainSpan, (wz + half) / TerrainSpan);
                }
            }
            int[] tris = new int[res * res * 6];
            int t = 0;
            for (int z = 0; z < res; z++)
            {
                for (int x = 0; x < res; x++)
                {
                    int a = z * (res + 1) + x, b = a + 1, c = a + (res + 1), d = c + 1;
                    tris[t++] = a; tris[t++] = c; tris[t++] = b;
                    tris[t++] = b; tris[t++] = c; tris[t++] = d;
                }
            }
            Mesh mesh = new Mesh();
            mesh.name = "ValleyTerrain";
            mesh.indexFormat = UnityEngine.Rendering.IndexFormat.UInt32;
            mesh.vertices = verts;
            mesh.uv = uvs;
            mesh.triangles = tris;
            mesh.RecalculateNormals();
            mesh.RecalculateBounds();

            terrainMat = MaterialFactory.Custom("AshenTerrainPOM", new Color(0.25f, 0.26f, 0.19f));
            if (terrainMat != null)
            {
                Texture2D rutMap = BuildRutMap();
                if (terrainMat.HasProperty("_RutMap")) terrainMat.SetTexture("_RutMap", rutMap);
                if (terrainMat.HasProperty("_PomDepth")) terrainMat.SetFloat("_PomDepth", 0.16f);
                if (terrainMat.HasProperty("_RutStrength")) terrainMat.SetFloat("_RutStrength", 0.9f);
            }
            GameObject go = new GameObject("Terrain");
            go.transform.SetParent(transform, false);
            MeshFilter mf = go.AddComponent<MeshFilter>();
            mf.sharedMesh = mesh;
            MeshRenderer mr = go.AddComponent<MeshRenderer>();
            mr.sharedMaterial = terrainMat;
            mr.shadowCastingMode = UnityEngine.Rendering.ShadowCastingMode.On;
            mr.receiveShadows = true;
        }

        /// <summary>Wagon ruts, churned yards and worn tracks painted into a POM height control map.</summary>
        private Texture2D BuildRutMap()
        {
            const int size = 256;
            float[] map = new float[size * size];
            float half = TerrainSpan * 0.5f;

            // Tracks between clan hearths and their holdings, the crossing and each other.
            Vector2[] hubs = new Vector2[]
            {
                new Vector2(-58f, 46f), new Vector2(-76f, 28f), new Vector2(64f, 10f), new Vector2(82f, 20f),
                new Vector2(6f, -64f), new Vector2(22f, -80f), new Vector2(0f, 0f), new Vector2(-26f, 7f), new Vector2(7f, 3f),
                new Vector2(-55f, -44f), new Vector2(-77f, -1f), new Vector2(-35f, -76f), new Vector2(-17f, -36f),
                new Vector2(-35f, -3f), new Vector2(-18f, 39f), new Vector2(-40f, 79f), new Vector2(16f, -43f),
                new Vector2(22f, 42f), new Vector2(64f, -43f), new Vector2(44f, 4f), new Vector2(66f, 35f), new Vector2(43f, 74f), new Vector2(84f, -5f)
            };
            for (int i = 0; i < hubs.Length; i++)
            {
                for (int j = i + 1; j < hubs.Length; j++)
                {
                    float d = Vector2.Distance(hubs[i], hubs[j]);
                    if (d < 44f || (i < 6 && j < 6) || (i == 6 || j == 6))
                    {
                        StampLine(map, size, half, hubs[i], hubs[j], 1.0f);
                    }
                }
            }
            for (int i = 0; i < hubs.Length; i++) StampDisc(map, size, half, hubs[i], 4.4f, 1.15f);

            // riverbank churned clay
            for (float z = -120f; z <= 120f; z += 2.2f)
            {
                float rx = SimMath.RiverX(z);
                StampDisc(map, size, half, new Vector2(rx - 2.2f, z), 1.2f, 0.35f);
                StampDisc(map, size, half, new Vector2(rx + 2.2f, z), 1.2f, 0.35f);
            }
            Texture2D tex = new Texture2D(size, size, TextureFormat.RGBA32, false);
            Color[] px = new Color[size * size];
            for (int y = 0; y < size; y++)
            {
                for (int x = 0; x < size; x++)
                {
                    float v = Mathf.Clamp01(map[y * size + x] + (Mathf.PerlinNoise(x * 0.08f, y * 0.08f) - 0.5f) * 0.12f);
                    px[y * size + x] = new Color(v, v, v, 1f);
                }
            }
            tex.SetPixels(px);
            tex.Apply();
            tex.wrapMode = TextureWrapMode.Clamp;
            tex.filterMode = FilterMode.Bilinear;
            return tex;
        }

        private void StampLine(float[] map, int size, float half, Vector2 a, Vector2 b, float strength)
        {
            float dist = Vector2.Distance(a, b);
            int steps = Mathf.Max(1, Mathf.CeilToInt(dist / 0.7f));
            for (int s = 0; s <= steps; s++)
            {
                Vector2 p = Vector2.Lerp(a, b, s / (float)steps);
                float wobble = (Mathf.PerlinNoise(p.x * 0.12f, p.y * 0.12f) - 0.5f) * 1.6f;
                Vector2 side = new Vector2(-(b.y - a.y), b.x - a.x).normalized * wobble;
                StampDisc(map, size, half, p + side, 1.5f, strength * 0.9f);
                StampDisc(map, size, half, p - side * 0.45f + new Vector2(0.5f, -0.4f), 1.0f, strength * 0.45f);
            }
        }

        private void StampDisc(float[] map, int size, float half, Vector2 worldPos, float radius, float strength)
        {
            float u = (worldPos.x + half) / TerrainSpan;
            float v = (worldPos.y + half) / TerrainSpan;
            float rr = radius / TerrainSpan;
            int minX = Mathf.Clamp(Mathf.FloorToInt((u - rr) * size) - 1, 0, size - 1);
            int maxX = Mathf.Clamp(Mathf.CeilToInt((u + rr) * size) + 1, 0, size - 1);
            int minY = Mathf.Clamp(Mathf.FloorToInt((v - rr) * size) - 1, 0, size - 1);
            int maxY = Mathf.Clamp(Mathf.CeilToInt((v + rr) * size) + 1, 0, size - 1);
            for (int y = minY; y <= maxY; y++)
            {
                for (int x = minX; x <= maxX; x++)
                {
                    float dx = (x / (float)size - u) * TerrainSpan;
                    float dz = (y / (float)size - v) * TerrainSpan;
                    float d = Mathf.Sqrt(dx * dx + dz * dz) / radius;
                    if (d >= 1f) continue;
                    float value = (1f - d * d) * strength;
                    int idx = y * size + x;
                    if (value > map[idx]) map[idx] = value;
                }
            }
        }

        private void BuildWater()
        {
            int segsZ = 170;
            int segsX = 4;
            float width = 15f;
            float zMin = -142f, zMax = 142f;
            List<Vector3> verts = new List<Vector3>();
            List<Vector2> uv = new List<Vector2>();
            List<Vector2> uv2 = new List<Vector2>();
            List<int> tris = new List<int>();
            for (int zi = 0; zi <= segsZ; zi++)
            {
                float z = Mathf.Lerp(zMin, zMax, zi / (float)segsZ);
                float rx = SimMath.RiverX(z);
                for (int xi = 0; xi <= segsX; xi++)
                {
                    float t = xi / (float)segsX;
                    float x = rx + (t - 0.5f) * width;
                    float depth = Mathf.Max(0f, SimMath.WaterY - SimMath.HeightAt(x, z));
                    verts.Add(new Vector3(x, SimMath.WaterY, z));
                    uv.Add(new Vector2(t, z / 12f));
                    uv2.Add(new Vector2(Mathf.Min(2.6f, depth), 0f));
                }
            }
            int row = segsX + 1;
            for (int zi = 0; zi < segsZ; zi++)
            {
                for (int xi = 0; xi < segsX; xi++)
                {
                    int a = zi * row + xi, b = a + 1, c = a + row, d = c + 1;
                    tris.Add(a); tris.Add(c); tris.Add(b);
                    tris.Add(b); tris.Add(c); tris.Add(d);
                }
            }
            Mesh mesh = new Mesh();
            mesh.name = "RiverWater";
            mesh.SetVertices(verts);
            mesh.SetUVs(0, uv);
            mesh.SetUVs(1, uv2);
            mesh.SetTriangles(tris, 0);
            mesh.RecalculateNormals();
            mesh.RecalculateBounds();
            waterMat = MaterialFactory.Custom("AshenWater", new Color(0.1f, 0.16f, 0.17f));
            GameObject go = new GameObject("River");
            go.transform.SetParent(transform, false);
            MeshFilter mf = go.AddComponent<MeshFilter>();
            mf.sharedMesh = mesh;
            MeshRenderer mr = go.AddComponent<MeshRenderer>();
            mr.sharedMaterial = waterMat;
            mr.shadowCastingMode = UnityEngine.Rendering.ShadowCastingMode.Off;
            mr.receiveShadows = true;
            waterObject = go;
        }

        private void BuildCliffs(SimulationController sim)
        {
            rockMat = MaterialFactory.Pbr(new Color(0.26f, 0.25f, 0.23f), 0.22f, 0f);
            Material rockDark = MaterialFactory.Pbr(new Color(0.16f, 0.155f, 0.145f), 0.18f, 0f);
            MeshKit kit = new MeshKit();
            Mulberry32 rng = new Mulberry32(4471);
            // outer ring of broken rim cliffs
            float ringBase = SimMath.WorldRadius * 0.92f;
            int cliffCount = 150;
            for (int i = 0; i < cliffCount; i++)
            {
                float a = (i / (float)cliffCount) * Mathf.PI * 2f + (rng.NextFloat() - 0.5f) * 0.1f;
                float rad = ringBase + rng.NextFloat() * 15f;
                float x = Mathf.Cos(a) * rad, z = Mathf.Sin(a) * rad;
                if (SimMath.IsWater(x, z)) continue;
                float h = 2.2f + rng.NextFloat() * 4.5f;
                float y = SimMath.HeightAt(x, z) - 0.4f;
                Material m = rng.NextFloat() < 0.55f ? rockMat : rockDark;
                kit.Box(m, new Vector3(x, y + h * 0.4f, z), new Vector3(2.2f + rng.NextFloat() * 2.6f, h, 2.0f + rng.NextFloat() * 2.2f), new Vector3((rng.NextFloat() - 0.5f) * 0.35f, rng.NextFloat() * 6.28f, (rng.NextFloat() - 0.5f) * 0.35f));
                kit.Cone(m, new Vector3(x + (rng.NextFloat() - 0.5f) * 1.2f, y + h * 0.75f, z + (rng.NextFloat() - 0.5f) * 1.2f), 1.5f + rng.NextFloat(), 1.8f + rng.NextFloat() * 1.8f, 5, new Vector3(0f, rng.NextFloat() * 6.28f, 0f));
            }
            // northern crags
            for (int i = 0; i < 85; i++)
            {
                float a = rng.NextFloat() * 6.28f, rad = Mathf.Sqrt(rng.NextFloat()) * 30f;
                float x = SimMath.NorthernCrags.x + Mathf.Cos(a) * rad, z = SimMath.NorthernCrags.y + Mathf.Sin(a) * rad;
                float hgt = SimMath.HeightAt(x, z);
                if (hgt < 0.75f || SimMath.IsWater(x, z)) continue;
                float h = 1.8f + rng.NextFloat() * 3.4f;
                Material m = rng.NextFloat() < 0.5f ? rockMat : rockDark;
                kit.Box(m, new Vector3(x, hgt + h * 0.35f - 0.2f, z), new Vector3(1.4f + rng.NextFloat() * 1.9f, h, 1.2f + rng.NextFloat() * 1.6f), new Vector3((rng.NextFloat() - 0.5f) * 0.4f, rng.NextFloat() * 6.28f, (rng.NextFloat() - 0.5f) * 0.4f));
            }
            // scattered boulders and roadside stones
            for (int i = 0; i < 240; i++)
            {
                float a = rng.NextFloat() * 6.28f, rad = 8f + rng.NextFloat() * 88f;
                float x = Mathf.Cos(a) * rad, z = Mathf.Sin(a) * rad;
                if (SimMath.IsWater(x, z) || Mathf.Abs(x - SimMath.RiverX(z)) < 2.8f) continue;
                float s = 0.35f + rng.NextFloat() * 0.9f;
                Material m = rng.NextFloat() < 0.5f ? rockMat : rockDark;
                kit.Box(m, new Vector3(x, SimMath.GroundHeight(x, z) + s * 0.18f, z), new Vector3(s * 1.4f, s, s * 1.2f), new Vector3(rng.NextFloat() * 0.5f, rng.NextFloat() * 6.28f, rng.NextFloat() * 0.5f));
            }
            kit.Build(transform, "CliffsAndCrags", Vector3.zero, Quaternion.identity);
        }

        private void BuildVegetation(SimulationController sim)
        {
            foliageMat = MaterialFactory.Custom("AshenFoliage", new Color(0.22f, 0.25f, 0.16f));
            if (foliageMat != null)
            {
                if (foliageMat.HasProperty("_Color")) foliageMat.SetColor("_Color", new Color(0.18f, 0.21f, 0.13f));
                if (foliageMat.HasProperty("_DryColor")) foliageMat.SetColor("_DryColor", new Color(0.34f, 0.27f, 0.15f));
                if (foliageMat.HasProperty("_WindStrength")) foliageMat.SetFloat("_WindStrength", 0.55f);
            }
            barkMat = MaterialFactory.Pbr(new Color(0.16f, 0.125f, 0.09f), 0.12f, 0f);
            grassMat = MaterialFactory.Custom("AshenFoliage", new Color(0.32f, 0.30f, 0.19f));
            if (grassMat != null) grassMat = new Material(grassMat);

            FoliageMeshBuilder builder = new FoliageMeshBuilder();
            // dense woodland clusters and scattered trees across the valley
            Mulberry32 rng = new Mulberry32(9921);
            int treeTarget = 880;
            int placed = 0, tries = 0;
            while (placed < treeTarget && tries < treeTarget * 12)
            {
                tries++;
                float a = rng.NextFloat() * 6.28f;
                float rad = Mathf.Sqrt(rng.NextFloat()) * (SimMath.WorldLimit - 4f);
                float x = Mathf.Cos(a) * rad, z = Mathf.Sin(a) * rad;
                if (SimMath.IsWater(x, z) || SimMath.HeightAt(x, z) < 0.48f || Mathf.Abs(x - SimMath.RiverX(z)) < 3.6f) continue;
                if (TooCloseToSettlement(sim, x, z, 6.5f)) continue;
                float density = Mathf.PerlinNoise(x * 0.035f + 5f, z * 0.035f + 2f);
                if (rng.NextFloat() > density * 1.35f + 0.1f) continue;
                int kind = rng.NextFloat() < (z < -20f ? 0.62f : 0.36f) ? 0 : rng.NextFloat() < 0.7f ? 1 : 2;
                float scale = 0.85f + rng.NextFloat() * 0.85f;
                builder.AddTree(kind, x, SimMath.GroundHeight(x, z), z, scale, rng.NextFloat() * 6.28f, rng, barkMat, foliageMat);
                placed++;
            }
            // grass tufts & reeds
            for (int i = 0; i < 2400; i++)
            {
                float a = rng.NextFloat() * 6.28f;
                float rad = Mathf.Sqrt(rng.NextFloat()) * (SimMath.WorldLimit - 2f);
                float x = Mathf.Cos(a) * rad, z = Mathf.Sin(a) * rad;
                if (SimMath.IsWater(x, z) || SimMath.HeightAt(x, z) < 0.35f) continue;
                bool nearRiver = Mathf.Abs(x - SimMath.RiverX(z)) < 6.5f;
                if (nearRiver) builder.AddReed(x, SimMath.GroundHeight(x, z), z, 0.8f + rng.NextFloat() * 0.7f, rng.NextFloat() * 6.28f, rng, grassMat);
                else builder.AddGrassTuft(x, SimMath.GroundHeight(x, z), z, 0.45f + rng.NextFloat() * 0.55f, rng.NextFloat() * 6.28f, rng, grassMat, rng.NextFloat() < 0.35f ? new Color(0.4f, 0.33f, 0.17f) : new Color(0.23f, 0.27f, 0.15f));
            }
            builder.Build(transform, "ForestAndGrass", foliageMat);
        }

        private bool TooCloseToSettlement(SimulationController sim, float x, float z, float pad)
        {
            for (int i = 0; i < sim.holdings.Count; i++)
                if (SimMath.Dist(sim.holdings[i].x, sim.holdings[i].z, x, z) < pad + 3f) return true;
            for (int i = 0; i < sim.structures.Count; i++)
            {
                Structure s = sim.structures[i];
                if (SimMath.Dist(s.x, s.z, x, z) < pad) return true;
            }
            return false;
        }
    }
}
