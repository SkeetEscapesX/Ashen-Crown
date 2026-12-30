using System.Collections.Generic;
using UnityEngine;

namespace AshenCrown
{
    /// <summary>
    /// Combines thousands of procedural trees, reeds and grass tufts into a few
    /// vertex-coloured meshes with sway weights for the wind foliage shader.
    /// </summary>
    public class FoliageMeshBuilder
    {
        private class Bucket
        {
            public Material mat;
            public List<Vector3> verts = new List<Vector3>(4096);
            public List<Vector3> norms = new List<Vector3>(4096);
            public List<Color> colors = new List<Color>(4096);
            public List<Vector2> uvs = new List<Vector2>(4096);
            public List<int> tris = new List<int>(8192);
        }

        private readonly List<Bucket> buckets = new List<Bucket>();

        private Bucket Get(Material mat)
        {
            for (int i = 0; i < buckets.Count; i++) if (buckets[i].mat == mat) return buckets[i];
            Bucket b = new Bucket { mat = mat };
            buckets.Add(b);
            return b;
        }

        public void AddTree(int kind, float x, float y, float z, float scale, float rot, Mulberry32 rng, Material barkMat, Material foliageMat)
        {
            if (barkMat != null)
            {
                Bucket trunk = Get(barkMat);
                float th = (kind == 0 ? 2.4f : kind == 2 ? 3.2f : 1.9f) * scale;
                float tr = (kind == 0 ? 0.16f : 0.19f) * scale;
                AppendCylinder(trunk, new Vector3(x, y, z), tr * 0.75f, tr * 1.25f, th, 6, new Color(0.0f, 0.5f, 0.85f));
            }
            if (foliageMat == null) return;
            Bucket fol = Get(foliageMat);
            Color baseCol = kind == 0 ? new Color(0.15f, 0.22f, 0.14f) : kind == 2 ? new Color(0.30f, 0.31f, 0.17f) : new Color(0.21f, 0.25f, 0.14f);
            float hueJitter = rng.NextFloat();
            if (kind == 0)
            {
                // Pine: layered dark cones
                int layers = 4;
                for (int l = 0; l < layers; l++)
                {
                    float t = l / (float)layers;
                    float baseY = y + (1.2f + t * 2.3f) * scale;
                    float radius = Mathf.Lerp(1.35f, 0.42f, t) * scale * (0.9f + rng.NextFloat() * 0.2f);
                    float height = Mathf.Lerp(1.6f, 1.1f, t) * scale;
                    Color c = Color.Lerp(baseCol, new Color(0.24f, 0.27f, 0.18f), hueJitter * 0.5f) * (0.9f + l * 0.03f);
                    AppendCone(fol, new Vector3(x, baseY, z), radius, height, 6, c, 0.25f + t * 0.75f);
                }
            }
            else if (kind == 2)
            {
                // Birch: pale airy canopy blobs
                int blobs = 3;
                for (int b = 0; b < blobs; b++)
                {
                    float a = b * 2.1f + rot;
                    Vector3 c = new Vector3(x + Mathf.Cos(a) * 0.55f * scale, y + (2.5f + b * 0.55f) * scale, z + Mathf.Sin(a) * 0.55f * scale);
                    AppendBlob(fol, c, new Vector3(0.95f, 0.75f, 0.95f) * scale, new Color(0.32f, 0.33f, 0.19f) * (0.85f + rng.NextFloat() * 0.25f), 0.6f + b * 0.12f);
                }
            }
            else
            {
                // Broadleaf: clustered dark crowns with autumn tint
                int blobs = 4;
                for (int b = 0; b < blobs; b++)
                {
                    float a = b * 1.7f + rot;
                    Vector3 c = new Vector3(x + Mathf.Cos(a) * 0.75f * scale, y + (2.0f + (b % 2) * 0.5f) * scale, z + Mathf.Sin(a) * 0.75f * scale);
                    Color ccol = Color.Lerp(baseCol, new Color(0.36f, 0.28f, 0.15f), hueJitter * 0.65f) * (0.85f + rng.NextFloat() * 0.3f);
                    AppendBlob(fol, c, new Vector3(1.1f, 0.85f, 1.1f) * scale, ccol, 0.5f + b * 0.1f);
                }
            }
        }

        public void AddGrassTuft(float x, float y, float z, float scale, float rot, Mulberry32 rng, Material mat, Color tint)
        {
            if (mat == null) return;
            Bucket b = Get(mat);
            for (int i = 0; i < 3; i++)
            {
                float a = rot + i * 1.05f;
                Vector3 right = new Vector3(Mathf.Cos(a), 0f, Mathf.Sin(a)) * 0.22f * scale;
                Vector3 up = Vector3.up * (0.45f * scale * (0.7f + rng.NextFloat() * 0.6f));
                Vector3 p0 = new Vector3(x, y, z);
                AddBlade(b, p0 - right, p0 + right, p0 + up, tint, 0.5f + rng.NextFloat() * 0.4f);
            }
        }

        public void AddReed(float x, float y, float z, float scale, float rot, Mulberry32 rng, Material mat)
        {
            if (mat == null) return;
            Bucket b = Get(mat);
            Color c = new Color(0.36f, 0.33f, 0.19f);
            for (int i = 0; i < 4; i++)
            {
                float a = rot + i * 0.9f;
                Vector3 right = new Vector3(Mathf.Cos(a), 0f, Mathf.Sin(a)) * 0.035f * scale;
                Vector3 up = Vector3.up * (1.0f * scale * (0.75f + rng.NextFloat() * 0.5f));
                Vector3 p0 = new Vector3(x + Mathf.Cos(a) * 0.15f, y, z + Mathf.Sin(a) * 0.15f);
                AddBlade(b, p0 - right, p0 + right, p0 + up, c, 0.85f);
            }
        }

        private void AddBlade(Bucket b, Vector3 left, Vector3 right, Vector3 top, Color col, float sway)
        {
            int start = b.verts.Count;
            Vector3 n = Vector3.Cross(right - left, top - left).normalized;
            if (n.y < 0f) n = -n;
            b.verts.Add(left); b.verts.Add(right); b.verts.Add(top);
            for (int i = 0; i < 3; i++) b.norms.Add(n);
            b.colors.Add(new Color(0f, col.g > 0f ? 0.5f : 0.5f, 0.8f, 1f));
            b.colors.Add(new Color(0f, 0.5f, 0.8f, 1f));
            b.colors.Add(new Color(sway, 0.5f, 0.9f, 1f));
            b.uvs.Add(new Vector2(0, 0)); b.uvs.Add(new Vector2(1, 0)); b.uvs.Add(new Vector2(0.5f, 1));
            b.tris.Add(start); b.tris.Add(start + 2); b.tris.Add(start + 1);
            // back face
            b.tris.Add(start); b.tris.Add(start + 1); b.tris.Add(start + 2);
        }

        private void AppendCylinder(Bucket b, Vector3 baseCenter, float rTop, float rBottom, float height, int sides, Color color)
        {
            int start = b.verts.Count;
            for (int i = 0; i <= sides; i++)
            {
                float a = (i / (float)sides) * Mathf.PI * 2f;
                float cx = Mathf.Cos(a), cz = Mathf.Sin(a);
                Vector3 n = new Vector3(cx, 0f, cz);
                b.verts.Add(baseCenter + new Vector3(cx * rBottom, 0f, cz * rBottom));
                b.verts.Add(baseCenter + new Vector3(cx * rTop, height, cz * rTop));
                b.norms.Add(n); b.norms.Add(n);
                b.colors.Add(color); b.colors.Add(color);
                b.uvs.Add(new Vector2(i / (float)sides, 0f)); b.uvs.Add(new Vector2(i / (float)sides, 1f));
            }
            for (int i = 0; i < sides; i++)
            {
                int a = start + i * 2, c = a + 1, b2 = a + 2, d = a + 3;
                b.tris.Add(a); b.tris.Add(c); b.tris.Add(b2);
                b.tris.Add(b2); b.tris.Add(c); b.tris.Add(d);
            }
        }

        private void AppendCone(Bucket b, Vector3 baseCenter, float radius, float height, int sides, Color color, float sway)
        {
            int start = b.verts.Count;
            Vector3 apex = baseCenter + Vector3.up * height;
            for (int i = 0; i <= sides; i++)
            {
                float a = (i / (float)sides) * Mathf.PI * 2f;
                float cx = Mathf.Cos(a), cz = Mathf.Sin(a);
                Vector3 p0 = baseCenter + new Vector3(cx * radius, 0f, cz * radius);
                Vector3 n = new Vector3(cx, 0.45f, cz).normalized;
                b.verts.Add(p0); b.norms.Add(n);
                b.colors.Add(new Color(Mathf.Min(1f, sway * 0.5f), 0.5f, 0.75f, 1f));
                b.uvs.Add(new Vector2(i / (float)sides, 0f));
                b.verts.Add(apex); b.norms.Add(n);
                b.colors.Add(new Color(Mathf.Min(1f, sway + 0.25f), 0.5f, 0.9f, 1f));
                b.uvs.Add(new Vector2(i / (float)sides, 1f));
            }
            for (int i = 0; i < sides; i++)
            {
                int a = start + i * 2, c = a + 1, b2 = a + 2, d = a + 3;
                b.tris.Add(a); b.tris.Add(b2); b.tris.Add(c);
                b.tris.Add(b2); b.tris.Add(d); b.tris.Add(c);
            }
        }

        private void AppendBlob(Bucket b, Vector3 center, Vector3 radii, Color color, float sway)
        {
            int segs = 7, rings = 5;
            int start = b.verts.Count;
            for (int r = 0; r <= rings; r++)
            {
                float phi = (r / (float)rings) * Mathf.PI;
                float y = Mathf.Cos(phi), rad = Mathf.Sin(phi);
                for (int s = 0; s <= segs; s++)
                {
                    float theta = (s / (float)segs) * Mathf.PI * 2f;
                    Vector3 n = new Vector3(Mathf.Cos(theta) * rad, y, Mathf.Sin(theta) * rad);
                    Vector3 jitter = new Vector3(
                        Mathf.Sin(s * 2.7f + r * 1.9f) * 0.12f,
                        Mathf.Cos(s * 1.9f + r * 2.3f) * 0.1f,
                        Mathf.Sin(s * 1.3f + r * 3.1f) * 0.12f);
                    b.verts.Add(center + Vector3.Scale(n + jitter * 0.4f, radii));
                    b.norms.Add(n);
                    b.colors.Add(new Color(sway, 0.5f + (n.y * 0.3f), 0.65f + n.y * 0.25f, 1f));
                    b.uvs.Add(new Vector2(s / (float)segs, 1f - r / (float)rings));
                }
            }
            int row = segs + 1;
            for (int r = 0; r < rings; r++)
            {
                for (int s = 0; s < segs; s++)
                {
                    int a = start + r * row + s, b2 = a + 1, c = a + row, d = c + 1;
                    b.tris.Add(a); b.tris.Add(c); b.tris.Add(b2);
                    b.tris.Add(b2); b.tris.Add(c); b.tris.Add(d);
                }
            }
        }

        public void Build(Transform parent, string name, Material fallbackFoliage)
        {
            GameObject root = new GameObject(name);
            root.transform.SetParent(parent, false);
            for (int i = 0; i < buckets.Count; i++)
            {
                Bucket b = buckets[i];
                if (b.verts.Count == 0) continue;
                Mesh mesh = new Mesh();
                mesh.name = name + "_" + i;
                mesh.indexFormat = UnityEngine.Rendering.IndexFormat.UInt32;
                mesh.SetVertices(b.verts);
                mesh.SetNormals(b.norms);
                mesh.SetColors(b.colors);
                mesh.SetUVs(0, b.uvs);
                mesh.SetTriangles(b.tris, 0);
                mesh.RecalculateBounds();
                GameObject go = new GameObject("Foliage" + i);
                go.transform.SetParent(root.transform, false);
                MeshFilter mf = go.AddComponent<MeshFilter>();
                mf.sharedMesh = mesh;
                MeshRenderer mr = go.AddComponent<MeshRenderer>();
                mr.sharedMaterial = b.mat != null ? b.mat : fallbackFoliage;
                mr.shadowCastingMode = UnityEngine.Rendering.ShadowCastingMode.On;
                mr.receiveShadows = true;
            }
        }
    }
}
