using System.Collections.Generic;
using UnityEngine;

namespace AshenCrown
{
    /// <summary>Shared cheat primitives for articulated characters, props and weapons.</summary>
    public static class MeshCache
    {
        private static Mesh _cube, _sphere, _cylinder, _cone, _quad;
        private static readonly Dictionary<string, Mesh> cache = new Dictionary<string, Mesh>();

        public static Mesh Cube
        {
            get
            {
                if (_cube == null) _cube = BuildBox(Vector3.one);
                return _cube;
            }
        }

        public static Mesh Quad
        {
            get
            {
                if (_quad == null)
                {
                    Mesh m = new Mesh();
                    m.vertices = new[] { new Vector3(-0.5f, -0.5f, 0f), new Vector3(0.5f, -0.5f, 0f), new Vector3(0.5f, 0.5f, 0f), new Vector3(-0.5f, 0.5f, 0f) };
                    m.normals = new[] { Vector3.back, Vector3.back, Vector3.back, Vector3.back };
                    m.uv = new[] { new Vector2(0, 0), new Vector2(1, 0), new Vector2(1, 1), new Vector2(0, 1) };
                    m.triangles = new[] { 0, 1, 2, 0, 2, 3, 0, 2, 1, 0, 3, 2 };
                    m.RecalculateBounds();
                    _quad = m;
                }
                return _quad;
            }
        }

        public static Mesh Sphere
        {
            get
            {
                if (_sphere == null) _sphere = BuildSphere(12, 8, 0.5f);
                return _sphere;
            }
        }

        public static Mesh Cylinder
        {
            get
            {
                if (_cylinder == null) _cylinder = BuildCylinder(0.5f, 0.5f, 1f, 8);
                return _cylinder;
            }
        }

        public static Mesh Cone
        {
            get
            {
                if (_cone == null) _cone = BuildCylinder(0.02f, 0.5f, 1f, 8);
                return _cone;
            }
        }

        public static Mesh TaperedCylinder(float topRadius, float bottomRadius, float height, int sides = 6)
        {
            string key = "cyl_" + topRadius + "_" + bottomRadius + "_" + height + "_" + sides;
            Mesh m;
            if (cache.TryGetValue(key, out m)) return m;
            m = BuildCylinder(topRadius, bottomRadius, height, sides);
            cache[key] = m;
            return m;
        }

        private static Mesh BuildBox(Vector3 size)
        {
            Mesh m = new Mesh();
            Vector3 h = size * 0.5f;
            Vector3[] v =
            {
                new Vector3(-h.x, -h.y, -h.z), new Vector3(h.x, -h.y, -h.z), new Vector3(h.x, h.y, -h.z), new Vector3(-h.x, h.y, -h.z),
                new Vector3(-h.x, -h.y, h.z), new Vector3(h.x, -h.y, h.z), new Vector3(h.x, h.y, h.z), new Vector3(-h.x, h.y, h.z)
            };
            int[] t =
            {
                0, 2, 1, 0, 3, 2, 4, 5, 6, 4, 6, 7, 0, 1, 5, 0, 5, 4,
                3, 7, 6, 3, 6, 2, 0, 4, 7, 0, 7, 3, 1, 2, 6, 1, 6, 5
            };
            m.vertices = v;
            m.triangles = t;
            m.RecalculateNormals();
            m.RecalculateBounds();
            return m;
        }

        private static Mesh BuildSphere(int segs, int rings, float radius)
        {
            Mesh m = new Mesh();
            List<Vector3> verts = new List<Vector3>();
            List<Vector3> norms = new List<Vector3>();
            List<int> tris = new List<int>();
            for (int r = 0; r <= rings; r++)
            {
                float phi = (r / (float)rings) * Mathf.PI;
                float y = Mathf.Cos(phi), rad = Mathf.Sin(phi);
                for (int s = 0; s <= segs; s++)
                {
                    float theta = (s / (float)segs) * Mathf.PI * 2f;
                    Vector3 n = new Vector3(Mathf.Cos(theta) * rad, y, Mathf.Sin(theta) * rad);
                    verts.Add(n * radius);
                    norms.Add(n);
                }
            }
            int row = segs + 1;
            for (int r = 0; r < rings; r++)
            {
                for (int s = 0; s < segs; s++)
                {
                    int a = r * row + s, b = a + 1, c = a + row, d = c + 1;
                    tris.Add(a); tris.Add(c); tris.Add(b);
                    tris.Add(b); tris.Add(c); tris.Add(d);
                }
            }
            m.SetVertices(verts);
            m.SetNormals(norms);
            m.SetTriangles(tris, 0);
            m.RecalculateBounds();
            return m;
        }

        private static Mesh BuildCylinder(float topR, float bottomR, float height, int sides)
        {
            Mesh m = new Mesh();
            List<Vector3> verts = new List<Vector3>();
            List<Vector3> norms = new List<Vector3>();
            List<int> tris = new List<int>();
            for (int i = 0; i <= sides; i++)
            {
                float a = (i / (float)sides) * Mathf.PI * 2f;
                float cx = Mathf.Cos(a), cz = Mathf.Sin(a);
                Vector3 n = new Vector3(cx, 0f, cz);
                verts.Add(new Vector3(cx * bottomR, 0f, cz * bottomR));
                verts.Add(new Vector3(cx * topR, height, cz * topR));
                norms.Add(n); norms.Add(n);
            }
            for (int i = 0; i < sides; i++)
            {
                int a = i * 2, c = a + 1, b = a + 2, d = a + 3;
                tris.Add(a); tris.Add(c); tris.Add(b);
                tris.Add(b); tris.Add(c); tris.Add(d);
            }
            m.SetVertices(verts);
            m.SetNormals(norms);
            m.SetTriangles(tris, 0);
            m.RecalculateBounds();
            return m;
        }
    }
}
