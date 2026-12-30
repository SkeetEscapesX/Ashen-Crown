using System.Collections.Generic;
using UnityEngine;

namespace AshenCrown
{
    /// <summary>
    /// Renders every soul as an articulated, animated figurine with clan aesthetics
    /// (Red Hand bloody mantles, Ash Raven feather cloaks &amp; bone talismans, Pale Stag
    /// antler-skull helms and wicker tokens), dynamic mud/scar/blood wear decals, hair
    /// graying, coping-trait markers, weapons, shields and carried war banners.
    /// </summary>
    public class PeopleRenderer : MonoBehaviour
    {
        private SimulationController sim;
        private Material skinBase, leather, bootMat, ironMat, woodMat, boneMat, clothBase, obsidianMat, bloodMat, mudMat, scarMat, paintMat;
        private Transform selectionRing;
        private Material selectionMat;

        private class AgentView
        {
            public GameObject root;
            public Transform torso, head, armL, armR, legL, legR, hairT;
            public Material matTunic, matHair, matSkin;
            public GameObject weaponObj, shieldObj, helmObj, cloakObj, bannerObj;
            public readonly List<Transform> mudDecals = new List<Transform>();
            public readonly List<Transform> scarDecals = new List<Transform>();
            public readonly List<Transform> bloodDecals = new List<Transform>();
            public CopingTrait trait;
            public string factionKey;
            public Color baseHair;
            public float hairTimer;
            public float heightScale = 1f;
            public bool built;
        }

        private readonly Dictionary<int, AgentView> views = new Dictionary<int, AgentView>();

        public void Setup(SimulationController sim, Transform parent)
        {
            this.sim = sim;
            transform.SetParent(parent, false);
            skinBase = MaterialFactory.Pbr(new Color(0.62f, 0.50f, 0.40f), 0.22f, 0f);
            leather = MaterialFactory.Pbr(new Color(0.16f, 0.12f, 0.08f), 0.16f, 0f);
            bootMat = MaterialFactory.Pbr(new Color(0.09f, 0.075f, 0.06f), 0.12f, 0f);
            ironMat = MaterialFactory.Pbr(new Color(0.2f, 0.2f, 0.22f), 0.5f, 0.75f);
            woodMat = MaterialFactory.Pbr(new Color(0.2f, 0.14f, 0.09f), 0.14f, 0f);
            boneMat = MaterialFactory.Pbr(new Color(0.74f, 0.69f, 0.58f), 0.24f, 0f);
            clothBase = MaterialFactory.Pbr(new Color(0.18f, 0.16f, 0.14f), 0.12f, 0f);
            obsidianMat = MaterialFactory.Pbr(new Color(0.03f, 0.03f, 0.045f), 0.8f, 0.2f);
            bloodMat = MaterialFactory.Pbr(new Color(0.28f, 0.04f, 0.04f), 0.3f, 0f);
            mudMat = MaterialFactory.Pbr(new Color(0.14f, 0.105f, 0.07f), 0.28f, 0f);
            scarMat = MaterialFactory.Pbr(new Color(0.62f, 0.46f, 0.42f), 0.3f, 0f);
            paintMat = MaterialFactory.Pbr(new Color(0.42f, 0.08f, 0.06f), 0.2f, 0f);

            selectionMat = MaterialFactory.Emissive(new Color(1f, 0.78f, 0.35f), 2.6f);
            GameObject ring = new GameObject("SelectionRing");
            ring.transform.SetParent(transform, false);
            MeshFilter mf = ring.AddComponent<MeshFilter>();
            mf.sharedMesh = MeshCache.Cylinder;
            MeshRenderer mr = ring.AddComponent<MeshRenderer>();
            mr.sharedMaterial = selectionMat;
            mr.shadowCastingMode = UnityEngine.Rendering.ShadowCastingMode.Off;
            ring.transform.localScale = new Vector3(1.5f, 0.04f, 1.5f);
            ring.SetActive(false);
            selectionRing = ring.transform;
        }

        public void SetSelected(Vector3? pos)
        {
            if (selectionRing == null) return;
            bool on = pos.HasValue;
            if (selectionRing.gameObject.activeSelf != on) selectionRing.gameObject.SetActive(on);
            if (on)
            {
                Vector3 p = pos.Value;
                p.y = SimMath.GroundHeight(p.x, p.z) + 0.08f;
                selectionRing.position = p;
                float pulse = 1.3f + Mathf.Sin(Time.time * 4f) * 0.08f;
                selectionRing.localScale = new Vector3(pulse, 0.035f, pulse);
            }
        }

        public void Sync(float dt)
        {
            if (sim == null) return;
            for (int i = 0; i < sim.agents.Count; i++)
            {
                NeuralAgent a = sim.agents[i];
                AgentView v;
                bool has = views.TryGetValue(a.id, out v);
                if (a.dead)
                {
                    if (has && v.root.activeSelf) v.root.SetActive(false);
                    continue;
                }
                string faction = (a.isGuard ? "G" : a.royalTroop ? "R" : a.warbandId > 0 ? "W" : "C") + "|" + a.clan + "|" + (a.unitType ?? "") + "|" + (a.weapon ?? "");
                if (!has || v.root == null || v.trait != a.copingTrait || v.factionKey != faction)
                {
                    if (has && v.root != null) Destroy(v.root);
                    v = BuildView(a, faction);
                    views[a.id] = v;
                }
                if (!v.root.activeSelf) v.root.SetActive(true);
                Animate(a, v, dt);
            }
        }

        private Transform AddPart(Transform parent, Mesh mesh, Material mat, Vector3 localPos, Vector3 localScale, Vector3 localEuler, bool castShadow = true)
        {
            GameObject go = new GameObject("Part");
            go.transform.SetParent(parent, false);
            go.transform.localPosition = localPos;
            go.transform.localRotation = Quaternion.Euler(localEuler);
            go.transform.localScale = localScale;
            MeshFilter mf = go.AddComponent<MeshFilter>();
            mf.sharedMesh = mesh;
            MeshRenderer mr = go.AddComponent<MeshRenderer>();
            mr.sharedMaterial = mat;
            mr.shadowCastingMode = castShadow ? UnityEngine.Rendering.ShadowCastingMode.On : UnityEngine.Rendering.ShadowCastingMode.Off;
            mr.receiveShadows = true;
            return go.transform;
        }

        private static readonly Color[] HairColors =
        {
            new Color(0.10f, 0.08f, 0.06f), new Color(0.22f, 0.15f, 0.09f), new Color(0.36f, 0.28f, 0.16f),
            new Color(0.42f, 0.19f, 0.10f), new Color(0.14f, 0.13f, 0.13f), new Color(0.30f, 0.22f, 0.14f)
        };

        private AgentView BuildView(NeuralAgent a, string factionKey)
        {
            AgentView v = new AgentView();
            v.factionKey = factionKey;
            v.trait = a.copingTrait;
            v.built = true;
            Clan clan = sim.clanMap.ContainsKey(a.clan) ? sim.clanMap[a.clan] : sim.clans[0];
            Color skinTone = Color.Lerp(new Color(0.58f, 0.45f, 0.35f), new Color(0.72f, 0.58f, 0.46f), Mathf.Clamp01(a.genome.height * 0.8f + 0.1f));
            if (a.wearMud > 0.3f) skinTone = Color.Lerp(skinTone, new Color(0.34f, 0.27f, 0.2f), 0.25f);
            v.matSkin = MaterialFactory.Pbr(skinTone, 0.22f, 0f);
            Color hairCol = HairColors[Mathf.Abs(a.id * 7) % HairColors.Length];
            v.baseHair = hairCol;
            v.matHair = MaterialFactory.Pbr(hairCol, 0.2f, 0f);
            Color tunicCol = a.royalTroop ? Color.Lerp(clan.tint, new Color(0.35f, 0.3f, 0.18f), 0.35f) : (a.isGuard ? Color.Lerp(clan.dark, clan.tint, 0.35f) : Color.Lerp(clan.dark, new Color(0.25f, 0.2f, 0.15f), 0.45f));
            if (a.copingTrait == CopingTrait.Flagellant) tunicCol = Color.Lerp(tunicCol, new Color(0.36f, 0.32f, 0.26f), 0.5f);
            v.matTunic = MaterialFactory.Pbr(tunicCol, 0.14f, 0f);

            GameObject root = new GameObject("Agent_" + a.id + "_" + a.name);
            root.transform.SetParent(transform, false);
            v.root = root;
            float scale = 0.98f + (a.genome.height - 0.5f) * 0.12f;
            if (a.female) scale *= 0.94f;
            v.heightScale = scale;
            root.transform.localScale = new Vector3(scale, scale, scale);

            // torso & belt
            v.torso = AddPart(root.transform, MeshCache.Cube, v.matTunic, new Vector3(0f, 1.02f, 0f), new Vector3(0.42f, 0.58f, 0.25f), Vector3.zero);
            AddPart(v.torso, MeshCache.Cube, leather, new Vector3(0f, -0.25f, 0f), new Vector3(1.04f, 0.14f, 1.06f), Vector3.zero);
            AddPart(v.torso, MeshCache.Cylinder, leather, new Vector3(0f, 0.22f, 0.14f), new Vector3(0.9f, 0.08f, 0.9f), new Vector3(90f, 0f, 0f));
            // neck & head
            AddPart(v.torso, MeshCache.Cylinder, v.matSkin, new Vector3(0f, 0.31f, 0f), new Vector3(0.16f, 0.12f, 0.16f), Vector3.zero);
            v.head = AddPart(root.transform, MeshCache.Sphere, v.matSkin, new Vector3(0f, 1.52f, 0f), new Vector3(0.3f, 0.34f, 0.3f), Vector3.zero);
            v.hairT = AddPart(v.head, MeshCache.Sphere, v.matHair, new Vector3(0f, 0.1f, -0.03f), new Vector3(1.02f, 0.72f, 1.03f), Vector3.zero);

            // arms & hands
            v.armL = AddPart(root.transform, MeshCache.Cube, v.matTunic, new Vector3(-0.27f, 1.24f, 0f), new Vector3(0.13f, 0.4f, 0.14f), Vector3.zero);
            v.armL.localPosition = new Vector3(-0.27f, 1.25f, 0f);
            AddPart(v.armL, MeshCache.Cube, v.matTunic, new Vector3(0f, -0.38f, 0f), new Vector3(1f, 0.9f, 1f), Vector3.zero);
            AddPart(v.armL, MeshCache.Sphere, v.matSkin, new Vector3(0f, -0.86f, 0f), new Vector3(0.24f, 0.24f, 0.24f), Vector3.zero);
            v.armR = AddPart(root.transform, MeshCache.Cube, v.matTunic, new Vector3(0.27f, 1.25f, 0f), new Vector3(0.13f, 0.4f, 0.14f), Vector3.zero);
            AddPart(v.armR, MeshCache.Cube, v.matTunic, new Vector3(0f, -0.38f, 0f), new Vector3(1f, 0.9f, 1f), Vector3.zero);
            AddPart(v.armR, MeshCache.Sphere, v.matSkin, new Vector3(0f, -0.86f, 0f), new Vector3(0.24f, 0.24f, 0.24f), Vector3.zero);

            // legs & boots (pivot at hips)
            v.legL = AddPart(root.transform, MeshCache.Cube, leather, new Vector3(-0.12f, 0.62f, 0f), new Vector3(0.16f, 0.62f, 0.17f), Vector3.zero);
            AddPart(v.legL, MeshCache.Cube, bootMat, new Vector3(0f, -0.95f, 0.03f), new Vector3(1.05f, 0.25f, 1.4f), Vector3.zero);
            v.legR = AddPart(root.transform, MeshCache.Cube, leather, new Vector3(0.12f, 0.62f, 0f), new Vector3(0.16f, 0.62f, 0.17f), Vector3.zero);
            AddPart(v.legR, MeshCache.Cube, bootMat, new Vector3(0f, -0.95f, 0.03f), new Vector3(1.05f, 0.25f, 1.4f), Vector3.zero);

            // clan aesthetics
            if (a.clan == "red")
            {
                // blood-dyed war mantle draped over the shoulders
                Transform mantle = AddPart(v.torso, MeshCache.Cube, bloodMat, new Vector3(0f, 0.3f, -0.04f), new Vector3(1.16f, 0.2f, 1.14f), Vector3.zero);
                AddPart(v.torso, MeshCache.Cube, bloodMat, new Vector3(0.22f, -0.05f, -0.17f), new Vector3(0.36f, 0.7f, 0.06f), new Vector3(4f, 0f, 3f));
                v.cloakObj = mantle.gameObject;
            }
            else if (a.clan == "ash")
            {
                // dark crow-feather cloak + bone talisman + obsidian dagger on belt
                v.cloakObj = AddPart(v.torso, MeshCache.Cube, clothBase, new Vector3(0f, -0.15f, -0.2f), new Vector3(1.12f, 1.2f, 0.08f), new Vector3(7f, 0f, 0f)).gameObject;
                for (int i = 0; i < 4; i++)
                    AddPart(v.cloakObj.transform, MeshCache.Cone, clothBase, new Vector3(-0.35f + i * 0.23f, -0.1f - (i % 2) * 0.12f, -0.1f), new Vector3(0.22f, 0.55f, 0.22f), new Vector3(180f + 10f, 0f, -8f + i * 5f), false);
                AddPart(v.torso, MeshCache.Cylinder, boneMat, new Vector3(0.18f, 0.1f, 0.16f), new Vector3(0.25f, 0.34f, 0.25f), new Vector3(15f, 0f, 18f));
                AddPart(v.torso, MeshCache.Cone, obsidianMat, new Vector3(-0.2f, -0.22f, 0.17f), new Vector3(0.22f, 0.46f, 0.22f), new Vector3(15f, 0f, -12f));
            }
            else
            {
                // Pale Stags: fur/wicker mantle & antler skull helm on the head
                v.cloakObj = AddPart(v.torso, MeshCache.Cube, MaterialFactory.Pbr(new Color(0.23f, 0.19f, 0.12f), 0.1f, 0f), new Vector3(0f, -0.06f, -0.19f), new Vector3(1.1f, 0.85f, 0.09f), new Vector3(8f, 0f, 0f)).gameObject;
                AddPart(v.torso, MeshCache.Cylinder, wickerMat, new Vector3(0f, 0.08f, -0.16f), new Vector3(0.2f, 0.42f, 0.2f), new Vector3(12f, 0f, 22f));
                // stag skull helm & antlers
                GameObject helm = new GameObject("StagHelm");
                helm.transform.SetParent(v.head, false);
                helm.transform.localPosition = new Vector3(0f, 0.12f, 0f);
                AddPart(helm.transform, MeshCache.Sphere, boneMat, new Vector3(0f, 0.08f, 0.02f), new Vector3(0.92f, 0.82f, 1.02f), Vector3.zero);
                for (int side = -1; side <= 1; side += 2)
                {
                    AddPart(helm.transform, MeshCache.TaperedCylinder(0.045f, 0.065f, 0.42f), boneMat, new Vector3(side * 0.2f, 0.2f, 0f), new Vector3(1f, 1f, 1f), new Vector3(0f, 0f, -side * 38f));
                    AddPart(helm.transform, MeshCache.TaperedCylinder(0.03f, 0.045f, 0.34f), boneMat, new Vector3(side * 0.4f, 0.5f, 0f), new Vector3(1f, 1f, 1f), new Vector3(0f, 0f, -side * 62f));
                    AddPart(helm.transform, MeshCache.TaperedCylinder(0.025f, 0.04f, 0.28f), boneMat, new Vector3(side * 0.22f, 0.42f, 0f), new Vector3(1f, 1f, 1f), new Vector3(0f, 0f, side * 12f));
                }
                v.helmObj = helm;
            }
            // Iron helmets for guards & royal troops
            if ((a.isGuard || a.royalTroop) && a.clan != "stag")
            {
                v.helmObj = AddPart(v.head, MeshCache.Sphere, ironMat, new Vector3(0f, 0.1f, 0f), new Vector3(0.95f, 0.72f, 0.98f), Vector3.zero).gameObject;
                AddPart(v.head, MeshCache.Cube, ironMat, new Vector3(0f, 0.34f, -0.05f), new Vector3(0.15f, 0.25f, 0.62f), Vector3.zero, false);
            }
            // Coping trait visible markers
            if (a.copingTrait == CopingTrait.Paranoid || a.copingTrait == CopingTrait.Reclusive)
            {
                AddPart(v.head, MeshCache.Sphere, clothBase, new Vector3(0f, 0.12f, -0.07f), new Vector3(1.08f, 1.05f, 1.05f), Vector3.zero, false);
            }
            if (a.copingTrait == CopingTrait.Flagellant)
            {
                for (int i = 0; i < 3; i++)
                    AddPart(v.torso, MeshCache.Cube, boneMat, new Vector3(0.1f * (i - 1), 0.08f - i * 0.14f, 0.14f), new Vector3(0.38f, 0.06f, 0.05f), new Vector3(0f, 0f, i * 22f - 20f), false);
            }
            if (a.copingTrait == CopingTrait.Berserk)
            {
                AddPart(v.head, MeshCache.Cube, paintMat, new Vector3(0f, 0.12f, 0.15f), new Vector3(0.24f, 0.045f, 0.03f), new Vector3(0f, 0f, 12f), false);
                AddPart(v.armR, MeshCache.Cube, paintMat, new Vector3(0f, -0.45f, 0.07f), new Vector3(0.14f, 0.05f, 0.03f), Vector3.zero, false);
            }
            // Weapon
            string weapon = a.weapon;
            if (string.IsNullOrEmpty(weapon) && (a.isGuard || a.royalTroop)) weapon = "spear";
            if (!string.IsNullOrEmpty(weapon))
            {
                GameObject w = new GameObject("Weapon");
                w.transform.SetParent(v.armR, false);
                w.transform.localPosition = new Vector3(0f, -0.82f, 0.05f);
                if (weapon == "spear")
                {
                    AddPart(w.transform, MeshCache.TaperedCylinder(0.03f, 0.035f, 2.2f), woodMat, new Vector3(0f, -0.8f, 0f), new Vector3(1f, 1f, 1f), Vector3.zero);
                    AddPart(w.transform, MeshCache.Cone, ironMat, new Vector3(0f, 1.38f, 0f), new Vector3(0.16f, 0.38f, 0.16f), Vector3.zero);
                }
                else if (weapon == "sword")
                {
                    AddPart(w.transform, MeshCache.Cube, ironMat, new Vector3(0f, 0.45f, 0f), new Vector3(0.075f, 0.95f, 0.025f), Vector3.zero);
                    AddPart(w.transform, MeshCache.Cube, ironMat, new Vector3(0f, -0.02f, 0f), new Vector3(0.34f, 0.06f, 0.06f), Vector3.zero);
                    AddPart(w.transform, MeshCache.Cylinder, leather, new Vector3(0f, -0.2f, 0f), new Vector3(0.09f, 0.24f, 0.09f), Vector3.zero);
                }
                else if (weapon == "axe")
                {
                    AddPart(w.transform, MeshCache.TaperedCylinder(0.028f, 0.032f, 1.15f), woodMat, new Vector3(0f, -0.35f, 0f), new Vector3(1f, 1f, 1f), Vector3.zero);
                    AddPart(w.transform, MeshCache.Cube, ironMat, new Vector3(0.11f, 0.62f, 0f), new Vector3(0.3f, 0.32f, 0.045f), new Vector3(0f, 0f, 8f));
                }
                else if (weapon == "bow")
                {
                    AddPart(w.transform, MeshCache.TaperedCylinder(0.022f, 0.025f, 1.25f), woodMat, new Vector3(0f, -0.3f, 0f), new Vector3(1f, 1f, 1f), new Vector3(0f, 0f, 14f));
                    AddPart(w.transform, MeshCache.Cube, boneMat, new Vector3(0.12f, 0.25f, 0f), new Vector3(0.015f, 1.2f, 0.015f), new Vector3(0f, 0f, 14f), false);
                }
                else
                {
                    AddPart(w.transform, MeshCache.TaperedCylinder(0.05f, 0.075f, 0.85f), woodMat, new Vector3(0f, -0.3f, 0f), new Vector3(1f, 1f, 1f), Vector3.zero);
                }
                v.weaponObj = w;
            }
            // Shield for guards / royal troops / warriors
            if (a.isGuard || a.royalTroop || a.warbandId > 0)
            {
                GameObject sh = new GameObject("Shield");
                sh.transform.SetParent(v.armL, false);
                sh.transform.localPosition = new Vector3(-0.05f, -0.45f, 0.1f);
                sh.transform.localRotation = Quaternion.Euler(0f, 0f, 90f);
                AddPart(sh.transform, MeshCache.Cylinder, MaterialFactory.Pbr(Color.Lerp(clan.tint, clan.dark, 0.5f), 0.2f, 0f), Vector3.zero, new Vector3(0.58f, 0.07f, 0.58f), Vector3.zero);
                AddPart(sh.transform, MeshCache.Cylinder, ironMat, new Vector3(0f, 0.06f, 0f), new Vector3(0.2f, 0.05f, 0.2f), Vector3.zero, false);
                v.shieldObj = sh;
            }
            // Warband/royal standard bearer
            if ((a.warbandId > 0 && a.warbandId > 0) || (a.royalTroop && a.unitType == "levy"))
            {
                // leader detection at runtime: mark holder if first in warband list
                bool holder = a.royalTroop;
                if (!holder && a.warbandId > 0)
                {
                    for (int wi = 0; wi < sim.warbands.Count; wi++)
                    {
                        if (sim.warbands[wi].id == a.warbandId && sim.warbands[wi].leaderId == a.id) { holder = true; break; }
                    }
                }
                if (holder)
                {
                    GameObject pole = new GameObject("BannerPole");
                    pole.transform.SetParent(root.transform, false);
                    pole.transform.localPosition = new Vector3(-0.34f, 0.6f, -0.12f);
                    AddPart(pole.transform, MeshCache.TaperedCylinder(0.045f, 0.06f, 3.1f), woodMat, Vector3.zero, new Vector3(1f, 1f, 1f), Vector3.zero);
                    AddPart(pole.transform, MeshCache.Cone, ironMat, new Vector3(0f, 3.1f, 0f), new Vector3(0.13f, 0.4f, 0.13f), Vector3.zero);
                    int style = a.clan == "red" ? 0 : a.clan == "ash" ? 1 : 2;
                    ClothBanner cb = ClothBanner.Create(pole.transform, new Vector3(0.06f, 3.05f, 0f), new Vector3(0f, 0f, 0f), 1.15f, 1.75f, a.royalTroop ? new Color(0.66f, 0.52f, 0.24f) : clan.tint, a.royalTroop ? new Color(0.2f, 0.14f, 0.05f) : clan.dark, style, true, 0.1f);
                    cb.windStrength = 1.2f;
                    v.bannerObj = cb.gameObject;
                }
            }

            // Wear decals — procedural mud splatters, scars and blood
            for (int i = 0; i < 5; i++)
            {
                Transform d = AddPart(v.legL != null ? (i < 2 ? v.legL : v.torso) : v.torso, MeshCache.Sphere, mudMat,
                    new Vector3(i % 2 == 0 ? -0.16f : 0.18f, i < 2 ? -0.35f - i * 0.2f : -0.25f + i * 0.1f, 0.1f + (i % 3) * 0.03f),
                    new Vector3(0.36f, 0.3f, 0.12f), new Vector3(0f, 0f, i * 24f), false);
                d.gameObject.SetActive(false);
                v.mudDecals.Add(d);
            }
            for (int i = 0; i < 3; i++)
            {
                Transform d = AddPart(v.torso, MeshCache.Cube, scarMat, new Vector3(i == 0 ? 0.05f : -0.1f + i * 0.07f, i == 0 ? 0.12f : -0.05f, 0.135f), new Vector3(0.22f, 0.025f, 0.02f), new Vector3(0f, 0f, 24f - i * 22f), false);
                d.gameObject.SetActive(false);
                v.scarDecals.Add(d);
            }
            for (int i = 0; i < 2; i++)
            {
                Transform d = AddPart(v.torso, MeshCache.Sphere, bloodMat, new Vector3(i == 0 ? 0.14f : -0.12f, 0.02f + i * 0.12f, 0.13f), new Vector3(0.28f, 0.24f, 0.1f), Vector3.zero, false);
                d.gameObject.SetActive(false);
                v.bloodDecals.Add(d);
            }
            return v;
        }

        private Material wickerMat
        {
            get
            {
                if (wickerCache == null) wickerCache = MaterialFactory.Pbr(new Color(0.33f, 0.26f, 0.14f), 0.1f, 0f);
                return wickerCache;
            }
        }
        private Material wickerCache;

        private void Animate(NeuralAgent a, AgentView v, float dt)
        {
            if (v == null || v.root == null) return;
            // smooth position & facing
            Vector3 target = new Vector3(a.x, a.y, a.z);
            float k = 1f - Mathf.Exp(-dt * 20f);
            v.root.transform.position = Vector3.Lerp(v.root.transform.position, target, k);
            Quaternion targetRot = Quaternion.Euler(0f, a.facing * Mathf.Rad2Deg, 0f);
            v.root.transform.rotation = Quaternion.Slerp(v.root.transform.rotation, targetRot, k);
            // child growth
            float ageScale = 1f;
            if (a.age < 16f) ageScale = Mathf.Lerp(0.45f, 0.95f, Mathf.Clamp01(a.age / 16f));
            float sc = v.heightScale * ageScale;
            v.root.transform.localScale = new Vector3(sc, sc, sc);

            // hair graying & wear decals (procedural character wear)
            v.hairTimer -= dt;
            if (v.hairTimer <= 0f)
            {
                v.hairTimer = 0.5f + (a.id % 5) * 0.07f;
                Color hair = Color.Lerp(v.baseHair, new Color(0.72f, 0.72f, 0.7f), a.hairGray);
                if (v.matHair.HasProperty("_BaseColor")) v.matHair.SetColor("_BaseColor", hair);
                if (v.matHair.HasProperty("_Color")) v.matHair.SetColor("_Color", hair);
                for (int i = 0; i < v.mudDecals.Count; i++)
                {
                    bool show = a.wearMud > 0.08f + i * 0.11f;
                    if (v.mudDecals[i].gameObject.activeSelf != show) v.mudDecals[i].gameObject.SetActive(show);
                    if (show)
                    {
                        float m = Mathf.Clamp01(a.wearMud * 1.3f - i * 0.08f);
                        v.mudDecals[i].localScale = new Vector3(0.36f * m, 0.3f * m, 0.12f * m);
                    }
                }
                for (int i = 0; i < v.scarDecals.Count; i++)
                {
                    bool show = a.wearScars > 0.12f + i * 0.2f;
                    if (v.scarDecals[i].gameObject.activeSelf != show) v.scarDecals[i].gameObject.SetActive(show);
                }
                for (int i = 0; i < v.bloodDecals.Count; i++)
                {
                    bool show = a.wearBlood > 0.1f + i * 0.15f;
                    if (v.bloodDecals[i].gameObject.activeSelf != show) v.bloodDecals[i].gameObject.SetActive(show);
                }
            }

            // procedural animation
            float t = Time.time;
            bool walking = a.moving && a.walkSpeed > 0.05f;
            float swing = walking ? Mathf.Sin(a.phase) * Mathf.Clamp(a.walkSpeed * 22f, 12f, 46f) : 0f;
            float armSwing = walking ? Mathf.Sin(a.phase + Mathf.PI) * 22f : 0f;
            float legLX = swing, legRX = -swing, armLX = armSwing, armRX = -armSwing;
            float torsoLean = walking ? 6f : 0f;
            float torsoY = 0f;
            float headLook = 0f;
            switch (a.action)
            {
                case ActionKind.Build:
                case ActionKind.Craft:
                    armRX = -55f + Mathf.Sin(t * 7f + a.id) * 28f;
                    armLX = -35f + Mathf.Sin(t * 7f + a.id + 0.7f) * 18f;
                    torsoLean = 18f; break;
                case ActionKind.Gather:
                case ActionKind.Forage:
                    legLX = -28f; legRX = 26f; torsoLean = 22f;
                    armRX = -58f + Mathf.Sin(t * 5f + a.id) * 16f; armLX = -46f + Mathf.Cos(t * 5f + a.id) * 14f; break;
                case ActionKind.Rest:
                    torsoY = -0.32f; legLX = -68f; legRX = -68f; armLX = -24f; armRX = -24f; torsoLean = 6f; break;
                case ActionKind.Socialize:
                    armRX = -22f + Mathf.Sin(t * 3f + a.id) * 16f; headLook = Mathf.Sin(t * 0.9f + a.id) * 14f; break;
                case ActionKind.Attack:
                    armRX = -78f + Mathf.Sin(t * 9f + a.id) * 42f; torsoLean = 12f; break;
                case ActionKind.Flee:
                    armRX = -38f; armLX = -34f; torsoLean = 14f; break;
                case ActionKind.Tend:
                    // guards and royal troops march with upright bearing
                    if (walking) { legLX = swing; legRX = -swing; armLX = -12f; armRX = -22f; }
                    else { legLX = 0f; legRX = 0f; armLX = -8f; armRX = -18f; }
                    torsoLean = 2f; break;
                default:
                    if (!walking) { armLX = Mathf.Sin(t * 1.1f + a.id) * 3f; armRX = -4f; }
                    break;
            }
            if (v.torso != null)
            {
                v.torso.localPosition = new Vector3(0f, 1.02f + torsoY, 0f);
                v.torso.localRotation = Quaternion.Euler(torsoLean, 0f, 0f);
            }
            if (v.head != null) v.head.localRotation = Quaternion.Euler(headLook * 0.2f, headLook, 0f);
            if (v.legL != null) v.legL.localRotation = Quaternion.Euler(legLX, 0f, 0f);
            if (v.legR != null) v.legR.localRotation = Quaternion.Euler(legRX, 0f, 0f);
            if (v.armL != null) v.armL.localRotation = Quaternion.Euler(armLX, 0f, 4f);
            if (v.armR != null) v.armR.localRotation = Quaternion.Euler(armRX, 0f, -4f);
        }
    }
}
