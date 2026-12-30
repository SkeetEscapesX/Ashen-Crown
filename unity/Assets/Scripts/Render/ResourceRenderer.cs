using System.Collections.Generic;
using UnityEngine;

namespace AshenCrown
{
    /// <summary>
    /// Renders the simulation's resource nodes (woodland, forage, ore, standing stones,
    /// the fallen Black Obelisk) and the valley's wandering animals.
    /// </summary>
    public class ResourceRenderer : MonoBehaviour
    {
        private SimulationController sim;
        private readonly Dictionary<int, GameObject> views = new Dictionary<int, GameObject>();
        private readonly Dictionary<int, GameObject> animalViews = new Dictionary<int, GameObject>();
        private Material barkMat, leafMat, leafDryMat, berryMat, grainMat, stoneMat, ironMat, clayMat, runeMat, monolithMat;
        private Material animalBoar, animalDeer, animalOx, boneMat;
        private Texture2D softTex;
        private int lastResourceCount = -1;

        public void Setup(SimulationController sim, Transform parent)
        {
            this.sim = sim;
            transform.SetParent(parent, false);
            barkMat = MaterialFactory.Pbr(new Color(0.17f, 0.13f, 0.09f), 0.12f, 0f);
            leafMat = MaterialFactory.Pbr(new Color(0.16f, 0.22f, 0.13f), 0.2f, 0f);
            leafDryMat = MaterialFactory.Pbr(new Color(0.33f, 0.27f, 0.14f), 0.2f, 0f);
            berryMat = MaterialFactory.Pbr(new Color(0.34f, 0.10f, 0.15f), 0.3f, 0f);
            grainMat = MaterialFactory.Pbr(new Color(0.52f, 0.42f, 0.2f), 0.24f, 0f);
            stoneMat = MaterialFactory.Pbr(new Color(0.34f, 0.33f, 0.31f), 0.22f, 0f);
            ironMat = MaterialFactory.Pbr(new Color(0.2f, 0.19f, 0.2f), 0.42f, 0.55f);
            clayMat = MaterialFactory.Pbr(new Color(0.34f, 0.23f, 0.17f), 0.17f, 0f);
            runeMat = MaterialFactory.Emissive(new Color(0.3f, 0.75f, 0.72f), 2.4f);
            monolithMat = MaterialFactory.Pbr(new Color(0.045f, 0.048f, 0.06f), 0.55f, 0.15f);
            animalBoar = MaterialFactory.Pbr(new Color(0.19f, 0.14f, 0.11f), 0.25f, 0f);
            animalDeer = MaterialFactory.Pbr(new Color(0.36f, 0.28f, 0.19f), 0.25f, 0f);
            animalOx = MaterialFactory.Pbr(new Color(0.32f, 0.27f, 0.21f), 0.25f, 0f);
            boneMat = MaterialFactory.Pbr(new Color(0.72f, 0.68f, 0.58f), 0.3f, 0f);
            softTex = MaterialFactory.WispTexture(64);
        }

        public void Sync()
        {
            if (sim == null) return;
            if (lastResourceCount != sim.resources.Count)
            {
                lastResourceCount = sim.resources.Count;
            }
            for (int i = 0; i < sim.resources.Count; i++)
            {
                ResourceNode n = sim.resources[i];
                GameObject go;
                if (!views.TryGetValue(n.id, out go) || go == null)
                {
                    go = BuildResourceView(n);
                    if (go != null) views[n.id] = go;
                }
                if (go != null)
                {
                    bool show = n.alive && n.amount > 0.02f;
                    if (go.activeSelf != show) go.SetActive(show);
                }
            }
            for (int i = 0; i < sim.animals.Count; i++)
            {
                Animal an = sim.animals[i];
                GameObject go;
                if (!animalViews.TryGetValue(an.id, out go) || go == null)
                {
                    go = BuildAnimalView(an);
                    if (go != null) animalViews[an.id] = go;
                }
                if (go == null) continue;
                bool show = an.alive;
                if (go.activeSelf != show) go.SetActive(show);
                if (show)
                {
                    go.transform.position = new Vector3(an.x, an.y, an.z);
                    go.transform.rotation = Quaternion.Euler(0f, an.facing * Mathf.Rad2Deg, 0f);
                }
            }
        }

        private GameObject BuildResourceView(ResourceNode n)
        {
            MeshKit kit = new MeshKit();
            float s = n.scale;
            if (n.kind == "tree") BuildTreeForResource(kit, n);
            else if (n.kind == "berry")
            {
                kit.Sphere(leafMat, new Vector3(0f, 0.45f, 0f), 0.62f * s, 7, new Vector3(1.1f, 0.7f, 1.1f));
                kit.Sphere(leafMat, new Vector3(0.45f * s, 0.35f, 0.3f * s), 0.45f * s, 6, new Vector3(1.1f, 0.75f, 1.1f));
                kit.Sphere(berryMat, new Vector3(-0.25f * s, 0.6f, 0.28f * s), 0.16f * s, 5);
                kit.Sphere(berryMat, new Vector3(0.3f * s, 0.55f, -0.25f * s), 0.14f * s, 5);
                kit.Cylinder(barkMat, Vector3.zero, 0.05f, 0.07f, 0.35f, 5);
            }
            else if (n.kind == "grain")
            {
                for (int i = 0; i < 5; i++)
                {
                    float a = i * 1.257f;
                    Vector3 p = new Vector3(Mathf.Cos(a) * 0.45f * s, 0f, Mathf.Sin(a) * 0.45f * s);
                    kit.Cylinder(grainMat, p, 0.03f, 0.05f, 0.7f * s, 4, new Vector3(5f * Mathf.Cos(a), 0f, 5f * Mathf.Sin(a)));
                    kit.Cone(grainMat, p + Vector3.up * 0.55f * s, 0.12f * s, 0.3f * s, 5);
                }
            }
            else if (n.kind == "stone")
            {
                kit.Box(stoneMat, new Vector3(0f, 0.32f * s, 0f), new Vector3(0.95f, 0.62f, 0.8f) * s, new Vector3(6f, 24f, 4f));
                kit.Box(stoneMat, new Vector3(0.45f * s, 0.2f * s, 0.25f * s), new Vector3(0.55f, 0.38f, 0.5f) * s, new Vector3(-5f, 60f, 10f));
            }
            else if (n.kind == "iron")
            {
                kit.Box(stoneMat, new Vector3(0f, 0.26f * s, 0f), new Vector3(0.85f, 0.52f, 0.78f) * s, new Vector3(4f, 10f, 3f));
                kit.Box(ironMat, new Vector3(0.1f * s, 0.52f * s, 0f), new Vector3(0.42f, 0.25f, 0.35f) * s, new Vector3(20f, 35f, 10f));
                kit.Box(ironMat, new Vector3(-0.3f * s, 0.36f, 0.24f * s), new Vector3(0.24f, 0.15f, 0.2f) * s, new Vector3(40f, 12f, 22f));
            }
            else if (n.kind == "clay")
            {
                kit.Sphere(clayMat, new Vector3(0f, 0.12f * s, 0f), 0.5f * s, 7, new Vector3(1.2f, 0.3f, 1.1f));
                kit.Sphere(clayMat, new Vector3(0.35f * s, 0.1f * s, 0.2f * s), 0.3f * s, 6, new Vector3(1.1f, 0.3f, 1f));
            }
            else if (n.kind == "runestone" || n.kind == "monolith")
            {
                if (n.isMonolith)
                {
                    kit.Cylinder(monolithMat, new Vector3(0f, -0.2f, 0f), 0.55f, 0.85f, 4.6f, 5, new Vector3(0f, 20f, 0f));
                    kit.Cone(monolithMat, new Vector3(0f, 4.2f, 0f), 0.55f, 0.9f, 5);
                    // glowing rune strips
                    for (int i = 0; i < 4; i++)
                    {
                        kit.Box(runeMat, new Vector3(0.32f * Mathf.Cos(i * 1.4f), 1.0f + i * 0.75f, 0.32f * Mathf.Sin(i * 1.4f)), new Vector3(0.035f, 0.45f, 0.035f), new Vector3(0f, i * 35f, 15f), false);
                    }
                }
                else
                {
                    kit.Cylinder(stoneMat, new Vector3(0f, -0.1f, 0f), 0.38f, 0.62f, 2.9f, 5, new Vector3(2f, n.phase * 40f, 1.5f));
                    kit.Cone(stoneMat, new Vector3(0f, 2.7f, 0f), 0.42f, 0.5f, 5);
                    kit.Box(runeMat, new Vector3(0.08f, 1.5f, 0.42f), new Vector3(0.05f, 0.55f, 0.03f), new Vector3(0f, 0f, 12f), false);
                    kit.Box(runeMat, new Vector3(0.02f, 1.85f, 0.42f), new Vector3(0.3f, 0.04f, 0.03f), new Vector3(0f, 0f, 38f), false);
                    // mossy patches
                    kit.Sphere(leafMat, new Vector3(-0.2f, 0.35f, 0.25f), 0.28f, 5, new Vector3(1.1f, 0.35f, 1.1f));
                }
            }
            else
            {
                kit.Cylinder(barkMat, Vector3.zero, 0.06f, 0.08f, 0.6f * s, 5);
            }
            GameObject root = kit.Build(transform, n.kind, new Vector3(n.x, n.y, n.z), Quaternion.Euler(0f, n.phase * 57f, 0f));
            return root;
        }

        private void BuildTreeForResource(MeshKit kit, ResourceNode n)
        {
            float s = Mathf.Max(0.9f, n.scale * 1.35f);
            bool autumn = n.id % 5 == 0;
            bool pine = n.id % 3 == 0;
            float trunkH = (pine ? 2.6f : 2.1f) * s;
            kit.Cylinder(barkMat, Vector3.zero, 0.16f * s, 0.23f * s, trunkH, 6);
            Material leaves = autumn ? leafDryMat : leafMat;
            if (pine)
            {
                for (int l = 0; l < 4; l++)
                {
                    float t = l / 4f;
                    kit.Cone(leaves, new Vector3(0f, (1.35f + t * 2.4f) * s, 0f), Mathf.Lerp(1.5f, 0.5f, t) * s, Mathf.Lerp(1.7f, 1.0f, t) * s, 6, new Vector3(0f, l * 30f, 0f));
                }
            }
            else
            {
                kit.Sphere(leaves, new Vector3(0f, 2.5f * s, 0f), 1.15f * s, 7, new Vector3(1.1f, 0.85f, 1.1f));
                kit.Sphere(leaves, new Vector3(0.75f * s, 2.15f * s, 0.3f * s), 0.78f * s, 6, new Vector3(1.05f, 0.85f, 1.05f));
                kit.Sphere(leaves, new Vector3(-0.65f * s, 2.25f * s, -0.35f * s), 0.72f * s, 6, new Vector3(1.05f, 0.85f, 1.05f));
                kit.Sphere(leaves, new Vector3(0f, 3.15f * s, -0.2f * s), 0.7f * s, 6, new Vector3(1f, 0.8f, 1f));
            }
        }

        private GameObject BuildAnimalView(Animal an)
        {
            MeshKit kit = new MeshKit();
            Material bodyMat = an.kind == "boar" ? animalBoar : an.kind == "deer" ? animalDeer : animalOx;
            float scale = an.kind == "ox" ? 1.15f : an.kind == "boar" ? 0.72f : 0.95f;
            kit.Sphere(bodyMat, new Vector3(0f, 0.72f * scale, 0f), 0.5f * scale, 7, new Vector3(1.35f, 0.85f, 0.8f));
            kit.Sphere(bodyMat, new Vector3(0f, 0.86f * scale, 0.55f * scale), 0.3f * scale, 6);
            if (an.kind == "deer" || an.kind == "ox")
            {
                kit.Box(boneMat, new Vector3(0.12f * scale, 1.18f * scale, 0.55f * scale), new Vector3(0.05f, 0.35f, 0.05f), new Vector3(-18f, 0f, 18f));
                kit.Box(boneMat, new Vector3(-0.12f * scale, 1.18f * scale, 0.55f * scale), new Vector3(0.05f, 0.35f, 0.05f), new Vector3(-18f, 0f, -18f));
            }
            for (int i = 0; i < 4; i++)
            {
                float lx = (i % 2 == 0 ? 0.26f : -0.26f) * scale;
                float lz = (i < 2 ? 0.36f : -0.36f) * scale;
                kit.Cylinder(bodyMat, new Vector3(lx, 0f, lz), 0.07f * scale, 0.09f * scale, 0.48f * scale, 5);
            }
            return kit.Build(transform, an.kind, new Vector3(an.x, an.y, an.z), Quaternion.Euler(0f, an.facing * Mathf.Rad2Deg, 0f));
        }
    }
}
