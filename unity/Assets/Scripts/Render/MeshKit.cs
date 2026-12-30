using System.Collections.Generic;
using UnityEngine;

namespace AshenCrown
{
    /// <summary>
    /// Lightweight procedural geometry builder: accumulates boxes, cylinders, cones,
    /// spheres and quads into per-material combined meshes so a whole building or
    /// props cluster renders in a handful of draw calls.
    /// </summary>
    public class MeshKit
    {
        private class Bucket
        {
            public Material mat;
            public List<Vector3> verts = new List<Vector3>(256);
            public List<Vector3> norms = new List<Vector3>(256);
            public List<Vector2> uvs = new List<Vector2>(256);
            public List<int> tris = new List<int>(512);
        }

        private readonly List<Bucket> buckets = new List<Bucket>();
        private Bucket Current(Material mat)
        {
            for (int i = 0; i < buckets.Count; i++) if (buckets[i].mat == mat) return buckets[i];
            Bucket b = new Bucket { mat = mat };
            buckets.Add(b);
            return b;
        }

        public MeshKit Box(Material mat, Vector3 center, Vector3 size, Vector3 euler = default(Vector3), bool castShadow = true)
        {
            Bucket b = Current(mat);
            Matrix4x4 m = Matrix4x4.TRS(center, Quaternion.Euler(euler), Vector3.one);
            AddBoxVertices(b, m, size);
            return this;
        }

        public MeshKit Cylinder(Material mat, Vector3 baseCenter, float radiusTop, float radiusBottom, float height, int sides = 8, Vector3 euler = default(Vector3), float tilt = 0f)
        {
            Bucket b = Current(mat);
            Matrix4x4 m = Matrix4x4.TRS(baseCenter, Quaternion.Euler(euler), Vector3.one);
            int start = b.verts.Count;
            for (int i = 0; i <= sides; i++)
            {
                float a = (i / (float)sides) * Mathf.PI * 2f;
                float cx = Mathf.Cos(a), cz = Mathf.Sin(a);
                Vector3 n = new Vector3(cx, 0f, cz);
                Vector3 v0 = new Vector3(cx * radiusBottom, 0f, cz * radiusBottom);
                Vector3 v1 = new Vector3(cx * radiusTop, height, cz * radiusTop);
                b.verts.Add(m.MultiplyPoint3x4(v0));
                b.verts.Add(m.MultiplyPoint3x4(v1));
                Vector3 wn = m.MultiplyVector(n).normalized;
                b.norms.Add(wn);
                b.norms.Add(new Vector3(wn.x, wn.y + (radiusTop < radiusBottom ? 0.35f : 0f), wn.z).normalized);
                b.uvs.Add(new Vector2(i / (float)sides, 0f));
                b.uvs.Add(new Vector2(i / (float)sides, 1f));
            }
            for (int i = 0; i < sides; i++)
            {
                int a = start + i * 2, c = a + 1, b2 = a + 2, d = a + 3;
                b.tris.Add(a); b.tris.Add(c); b.tris.Add(b2);
                b.tris.Add(b2); b.tris.Add(c); b.tris.Add(d);
            }
            return this;
        }

        public MeshKit Cone(Material mat, Vector3 baseCenter, float radius, float height, int sides = 8, Vector3 euler = default(Vector3))
        {
            return Cylinder(mat, baseCenter, 0.001f, radius, height, sides, euler);
        }

        public MeshKit Sphere(Material mat, Vector3 center, float radius, int segs = 10, Vector3 scale = default(Vector3))
        {
            if (scale == default(Vector3)) scale = Vector3.one;
            Bucket b = Current(mat);
            int rings = Mathf.Max(4, segs / 2);
            int start = b.verts.Count;
            for (int r = 0; r <= rings; r++)
            {
                float phi = (r / (float)rings) * Mathf.PI;
                float y = Mathf.Cos(phi), rad = Mathf.Sin(phi);
                for (int s = 0; s <= segs; s++)
                {
                    float theta = (s / (float)segs) * Mathf.PI * 2f;
                    Vector3 n = new Vector3(Mathf.Cos(theta) * rad, y, Mathf.Sin(theta) * rad);
                    Vector3 p = center + Vector3.Scale(n * radius, scale);
                    b.verts.Add(p);
                    b.norms.Add(n);
                    b.uvs.Add(new Vector2(s / (float)segs, 1f - r / (float)rings));
                }
            }
            int row = segs + 1;
            for (int r = 0; r < rings; r++)
            {
                for (int s = 0; s < segs; s++)
                {
                    int a = start + r * row + s, bb = a + 1, c = a + row, d = c + 1;
                    b.tris.Add(a); b.tris.Add(c); b.tris.Add(bb);
                    b.tris.Add(bb); b.tris.Add(c); b.tris.Add(d);
                }
            }
            return this;
        }

        public MeshKit Quad(Material mat, Vector3 a, Vector3 b, Vector3 c, Vector3 d)
        {
            Bucket bk = Current(mat);
            int start = bk.verts.Count;
            Vector3 n = Vector3.Cross(b - a, d - a).normalized;
            bk.verts.Add(a); bk.verts.Add(b); bk.verts.Add(c); bk.verts.Add(d);
            bk.norms.Add(n); bk.norms.Add(n); bk.norms.Add(n); bk.norms.Add(n);
            bk.uvs.Add(new Vector2(0, 0)); bk.uvs.Add(new Vector2(1, 0)); bk.uvs.Add(new Vector2(1, 1)); bk.uvs.Add(new Vector2(0, 1));
            bk.tris.Add(start); bk.tris.Add(start + 1); bk.tris.Add(start + 2);
            bk.tris.Add(start); bk.tris.Add(start + 2); bk.tris.Add(start + 3);
            return this;
        }

        public GameObject Build(Transform parent, string name, Vector3 localPos, Quaternion localRot, bool castShadow = true, bool receiveShadow = true)
        {
            GameObject root = new GameObject(name);
            root.transform.SetParent(parent, false);
            root.transform.localPosition = localPos;
            root.transform.localRotation = localRot;
            for (int i = 0; i < buckets.Count; i++)
            {
                Bucket b = buckets[i];
                if (b.verts.Count == 0) continue;
                if (b.verts.Count > 65000) b.tris.RemoveRange(65000 * 3, 0);
                Mesh mesh = new Mesh();
                mesh.name = name + "_" + i;
                if (b.verts.Count > 65000) mesh.indexFormat = UnityEngine.Rendering.IndexFormat.UInt32;
                mesh.SetVertices(b.verts);
                mesh.SetNormals(b.norms);
                mesh.SetUVs(0, b.uvs);
                mesh.SetTriangles(b.tris, 0);
                mesh.RecalculateBounds();
                GameObject go = new GameObject("Part" + i);
                go.transform.SetParent(root.transform, false);
                MeshFilter mf = go.AddComponent<MeshFilter>();
                mf.sharedMesh = mesh;
                MeshRenderer mr = go.AddComponent<MeshRenderer>();
                mr.sharedMaterial = b.mat;
                mr.shadowCastingMode = castShadow ? UnityEngine.Rendering.ShadowCastingMode.On : UnityEngine.Rendering.ShadowCastingMode.Off;
                mr.receiveShadows = receiveShadow;
            }
            return root;
        }

        private static void AddBoxVertices(Bucket b, Matrix4x4 m, Vector3 size)
        {
            Vector3 h = size * 0.5f;
            Vector3[] corners =
            {
                new Vector3(-h.x, -h.y, -h.z), new Vector3(h.x, -h.y, -h.z), new Vector3(h.x, h.y, -h.z), new Vector3(-h.x, h.y, -h.z),
                new Vector3(-h.x, -h.y, h.z), new Vector3(h.x, -h.y, h.z), new Vector3(h.x, h.y, h.z), new Vector3(-h.x, h.y, h.z)
            };
            int[,] faces =
            {
                { 0, 2, 1 }, { 0, 3, 2 }, // -Z
                { 4, 5, 6 }, { 4, 6, 7 }, // +Z
                { 0, 1, 5 }, { 0, 5, 4 }, // -Y
                { 3, 7, 6 }, { 3, 6, 2 }, // +Y
                { 0, 4, 7 }, { 0, 7, 3 }, // -X
                { 1, 2, 6 }, { 1, 6, 5 }  // +X
            };
            Vector3[] normals =
            {
                new Vector3(0, 0, -1), new Vector3(0, 0, 1), new Vector3(0, -1, 0), new Vector3(0, 1, 0),
                new Vector3(-1, 0, 0), new Vector3(1, 0, 0)
            };
            Vector3[] transformed = new Vector3[8];
            for (int i = 0; i < 8; i++) transformed[i] = m.MultiplyPoint3x4(corners[i]);
            for (int f = 0; f < 6; f++)
            {
                int start = b.verts.Count;
                int i0 = faces[f * 2, 0], i1 = faces[f * 2, 1], i2 = faces[f * 2, 2];
                int i3 = faces[f * 2 + 1, 2];
                Vector3 wn = m.MultiplyVector(normals[f]).normalized;
                Vector3[] quad = { transformed[i0], transformed[i1], transformed[i2], transformed[i3] };
                for (int q = 0; q < 4; q++)
                {
                    b.verts.Add(quad[q]);
                    b.norms.Add(wn);
                    b.uvs.Add(new Vector2(q == 1 || q == 2 ? 1f : 0f, q >= 2 ? 1f : 0f));
                }
                b.tris.Add(start); b.tris.Add(start + 1); b.tris.Add(start + 2);
                b.tris.Add(start); b.tris.Add(start + 2); b.tris.Add(start + 3);
            }
        }
    }
}
