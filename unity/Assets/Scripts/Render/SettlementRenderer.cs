using System.Collections.Generic;
using UnityEngine;

namespace AshenCrown
{
    /// <summary>
    /// Builds detailed grimdark medieval settlements: clan longhouses, keeps, palisades,
    /// forges, shrines, farms and markets from procedural geometry, complete with
    /// hearth smoke, torchlight, clan effigies and ragged heraldic cloth banners.
    /// </summary>
    public class SettlementRenderer : MonoBehaviour
    {
        private SimulationController sim;
        private class View
        {
            public GameObject root;
            public int version;
            public bool built;
            public int level;
            public float progress;
        }
        private readonly Dictionary<int, View> views = new Dictionary<int, View>();
        private readonly List<GameObject> decor = new List<GameObject>();
        private Material wood, woodDark, timber, plaster, thatch, thatchDark, stone, stoneDark, moss, iron, metalDark;
        private Material ember, emberHot, smokeTexMat, clothRed, clothDark, bone, wicker, goldTrim, crownStone, obsidian;
        private Texture2D wisp;
        private float syncTimer;
        private bool longhousesBuilt;

        public void Setup(SimulationController sim, Transform parent)
        {
            this.sim = sim;
            transform.SetParent(parent, false);
            wood = MaterialFactory.Pbr(new Color(0.22f, 0.16f, 0.11f), 0.16f, 0f);
            woodDark = MaterialFactory.Pbr(new Color(0.11f, 0.085f, 0.06f), 0.14f, 0f);
            timber = MaterialFactory.Pbr(new Color(0.19f, 0.14f, 0.10f), 0.18f, 0f);
            plaster = MaterialFactory.Pbr(new Color(0.36f, 0.32f, 0.25f), 0.13f, 0f);
            thatch = MaterialFactory.Pbr(new Color(0.27f, 0.22f, 0.13f), 0.1f, 0f);
            thatchDark = MaterialFactory.Pbr(new Color(0.15f, 0.13f, 0.09f), 0.08f, 0f);
            stone = MaterialFactory.Pbr(new Color(0.27f, 0.26f, 0.24f), 0.2f, 0f);
            stoneDark = MaterialFactory.Pbr(new Color(0.15f, 0.145f, 0.14f), 0.18f, 0f);
            moss = MaterialFactory.Pbr(new Color(0.15f, 0.21f, 0.11f), 0.12f, 0f);
            iron = MaterialFactory.Pbr(new Color(0.17f, 0.17f, 0.19f), 0.45f, 0.72f);
            metalDark = MaterialFactory.Pbr(new Color(0.09f, 0.09f, 0.10f), 0.5f, 0.65f);
            ember = MaterialFactory.Emissive(new Color(1f, 0.42f, 0.10f), 3.2f);
            emberHot = MaterialFactory.Emissive(new Color(1f, 0.72f, 0.28f), 4.2f);
            bone = MaterialFactory.Pbr(new Color(0.72f, 0.67f, 0.55f), 0.22f, 0f);
            wicker = MaterialFactory.Pbr(new Color(0.34f, 0.27f, 0.15f), 0.1f, 0f);
            goldTrim = MaterialFactory.Pbr(new Color(0.62f, 0.50f, 0.25f), 0.55f, 0.65f);
            crownStone = MaterialFactory.Pbr(new Color(0.30f, 0.29f, 0.27f), 0.24f, 0f);
            obsidian = MaterialFactory.Pbr(new Color(0.03f, 0.03f, 0.045f), 0.78f, 0.25f);
            clothRed = MaterialFactory.Pbr(new Color(0.3f, 0.07f, 0.06f), 0.12f, 0f);
            clothDark = MaterialFactory.Pbr(new Color(0.1f, 0.1f, 0.13f), 0.12f, 0f);
            wisp = MaterialFactory.WispTexture(96);
            smokeTexMat = MaterialFactory.Unlit(new Color(0.5f, 0.52f, 0.54f, 0.28f));
            if (smokeTexMat.HasProperty("_MainTex")) smokeTexMat.SetTexture("_MainTex", wisp);
        }

        public void Sync(float dt)
        {
            if (sim == null) return;
            if (!longhousesBuilt)
            {
                longhousesBuilt = true;
                BuildLonghouses();
            }
            syncTimer -= dt;
            if (syncTimer > 0f) return;
            syncTimer = 0.25f;
            // remove destroyed/missing
            List<int> stale = null;
            foreach (KeyValuePair<int, View> kv in views)
            {
                bool exists = false;
                for (int i = 0; i < sim.structures.Count; i++)
                    if (sim.structures[i].id == kv.Key && !sim.structures[i].destroyed) { exists = true; break; }
                if (!exists)
                {
                    if (stale == null) stale = new List<int>();
                    stale.Add(kv.Key);
                }
            }
            if (stale != null)
            {
                for (int i = 0; i < stale.Count; i++)
                {
                    View v = views[stale[i]];
                    if (v.root != null) Destroy(v.root);
                    views.Remove(stale[i]);
                }
            }
            for (int i = 0; i < sim.structures.Count; i++)
            {
                Structure s = sim.structures[i];
                if (s.destroyed) continue;
                View v;
                bool need = false;
                if (!views.TryGetValue(s.id, out v) || v.root == null) need = true;
                else if (v.version != s.version || v.built != s.built || v.level != s.level) need = true;
                else if (!s.built && Mathf.Abs(v.progress - s.progress) > 0.08f) need = true;
                if (!need) continue;
                if (v != null && v.root != null) Destroy(v.root);
                GameObject root = BuildStructureView(s);
                views[s.id] = new View { root = root, version = s.version, built = s.built, level = s.level, progress = s.progress };
            }
        }

        // ------------------------------------------------------------------
        // Great clan longhouses (the heart of every seat)
        // ------------------------------------------------------------------
        private void BuildLonghouses()
        {
            for (int ci = 0; ci < 3; ci++)
            {
                Clan c = sim.clans[ci];
                if (c.hidden) continue;
                BuildLonghouse(c);
            }
        }

        private void BuildLonghouse(Clan c)
        {
            MeshKit kit = new MeshKit();
            float w = 6.4f, d = 3.0f, wallH = 2.15f;
            // stone footings
            kit.Box(stoneDark, new Vector3(0f, 0.16f, 0f), new Vector3(w + 0.5f, 0.32f, d + 0.5f));
            // timber frame & plastered walls
            kit.Box(plaster, new Vector3(0f, 0.32f + wallH * 0.5f, 0f), new Vector3(w, wallH, d));
            for (int i = -3; i <= 3; i++)
            {
                float x = i * (w / 6f);
                kit.Box(timber, new Vector3(x, 0.32f + wallH * 0.5f, d * 0.5f + 0.02f), new Vector3(0.16f, wallH, 0.1f));
                kit.Box(timber, new Vector3(x, 0.32f + wallH * 0.5f, -d * 0.5f - 0.02f), new Vector3(0.16f, wallH, 0.1f));
            }
            kit.Box(timber, new Vector3(0f, 0.36f + wallH, 0f), new Vector3(w + 0.6f, 0.18f, d + 0.4f));
            // steep thatched roof
            for (int side = -1; side <= 1; side += 2)
            {
                float slopeAngle = side * 38f;
                kit.Box(thatch, new Vector3(0f, wallH + 1.28f, 0f + side * 1.08f), new Vector3(w + 1.1f, 0.18f, 2.7f), new Vector3(slopeAngle, 0f, 0f));
                kit.Box(thatchDark, new Vector3(0f, wallH + 1.2f, side * 1.4f), new Vector3(w + 1.15f, 0.07f, 2.3f), new Vector3(slopeAngle, 0f, 0f));
            }
            kit.Cylinder(woodDark, new Vector3(-w * 0.5f - 0.6f, wallH + 2.28f, 0f), 0.11f, 0.11f, w + 1.2f, 6, new Vector3(0f, 0f, 90f));
            // gable carvings & crossed beams
            for (int side = -1; side <= 1; side += 2)
            {
                float gx = side * (w * 0.5f + 0.22f);
                kit.Box(timber, new Vector3(gx, wallH + 1.2f, 0f), new Vector3(0.14f, 0.14f, 3.1f), new Vector3(0f, 0f, side * 45f));
                kit.Box(timber, new Vector3(gx, wallH + 1.2f, 0f), new Vector3(0.14f, 0.14f, 3.1f), new Vector3(0f, 0f, -side * 45f));
                kit.Box(timber, new Vector3(gx + side * 0.12f, wallH + 2.35f, 0f), new Vector3(0.12f, 0.65f, 0.12f));
            }
            // door & dark windows glowing faintly
            kit.Box(woodDark, new Vector3(0.6f, 1.35f, d * 0.5f + 0.06f), new Vector3(1.0f, 1.9f, 0.09f));
            kit.Box(stoneDark, new Vector3(0.6f, 0.25f, d * 0.5f + 0.25f), new Vector3(1.4f, 0.2f, 0.6f));
            for (int i = -2; i <= 2; i++)
            {
                if (i == 0) continue;
                kit.Box(ember, new Vector3(i * 1.05f, 1.45f, d * 0.5f + 0.055f), new Vector3(0.36f, 0.34f, 0.02f), Vector3.zero, false);
            }
            // smoke hole & ridge totem + clan effigies
            kit.Box(woodDark, new Vector3(0f, wallH + 2.42f, 0f), new Vector3(0.7f, 0.6f, 0.7f));
            AddClanTotems(kit, c.id, new Vector3(-w * 0.5f - 0.75f, 0f, 0f), 1.4f);
            // shields on the front wall
            for (int i = 0; i < 3; i++)
            {
                kit.Cylinder(i == 1 ? iron : woodDark, new Vector3(-1.8f + i * 0.9f, 1.35f, d * 0.5f + 0.1f), 0.32f, 0.32f, 0.07f, 8, new Vector3(90f, 0f, 0f));
            }
            GameObject root = kit.Build(transform, "Longhouse_" + c.id, new Vector3(c.center.x, SimMath.GroundHeight(c.center.x, c.center.y), c.center.y), Quaternion.Euler(0f, 14f, 0f));
            decor.Add(root);
            // ragged heraldic banners (dynamic cloth) hung from the longhouse gable
            int style = c.id == "red" ? 0 : c.id == "ash" ? 1 : 2;
            ClothBanner.Create(root.transform, new Vector3(w * 0.5f + 0.18f, wallH + 2.25f, 0f), new Vector3(0f, 90f, 0f), 1.1f, 2.4f, c.tint, c.dark, style, false, 0.12f);
            ClothBanner.Create(root.transform, new Vector3(-w * 0.5f + 0.5f, wallH + 2.2f, d * 0.5f + 0.15f), new Vector3(0f, 0f, 0f), 0.95f, 2.0f, c.tint, c.dark, style, false, 0.18f);
            AddFire(root.transform, new Vector3(2.4f, 0.1f, d * 0.5f + 1.25f), 1.2f, true);
            AddSmoke(root.transform, new Vector3(0f, wallH + 2.6f, 0f), 0.9f);
        }

        private void AddClanTotems(MeshKit kit, string clanId, Vector3 pos, float scale)
        {
            if (clanId == "red")
            {
                // Red Hand: spiked posts, rough iron executioner blade, blood-dyed mantles
                kit.Cylinder(timber, pos, 0.11f * scale, 0.14f * scale, 2.4f * scale, 6);
                for (int i = 0; i < 4; i++)
                    kit.Cone(iron, pos + new Vector3(0.15f * (-1 + i * 0.7f) * scale, 1.65f * scale + (i % 2) * 0.3f, 0f), 0.1f * scale, 0.7f * scale, 4, new Vector3(0f, 0f, -25f + i * 16f));
                kit.Box(iron, pos + new Vector3(0f, 1.05f * scale, 0.2f * scale), new Vector3(0.42f * scale, 1.25f * scale, 0.06f * scale), new Vector3(0f, 0f, 12f));
                kit.Box(clothRed, pos + new Vector3(0.42f * scale, 1.0f * scale, 0.06f), new Vector3(0.28f * scale, 1.5f * scale, 0.04f), new Vector3(0f, 0f, -5f), false);
                kit.Box(clothRed, pos + new Vector3(-0.42f * scale, 0.9f * scale, 0.04f), new Vector3(0.22f * scale, 1.35f * scale, 0.04f), new Vector3(0f, 0f, 6f), false);
            }
            else if (clanId == "ash")
            {
                // Ash Ravens: carved bone talismans, obsidian daggers, crow-feather fetishes
                kit.Cylinder(timber, pos, 0.1f * scale, 0.12f * scale, 2.2f * scale, 6);
                for (int i = 0; i < 3; i++)
                {
                    float y = (1.1f + i * 0.34f) * scale;
                    kit.Box(bone, pos + new Vector3(0f, y, 0.12f), new Vector3(0.34f * scale, 0.09f * scale, 0.09f * scale), new Vector3(0f, 0f, i % 2 == 0 ? 18f : -18f));
                    kit.Cylinder(bone, pos + new Vector3(0.2f * scale, y - 0.22f * scale, 0f), 0.045f * scale, 0.055f * scale, 0.45f * scale, 5, new Vector3(0f, 0f, 15f));
                }
                kit.Cone(obsidian, pos + new Vector3(0.42f * scale, 1.35f * scale, 0.12f), 0.11f * scale, 0.72f * scale, 4);
                for (int i = 0; i < 6; i++)
                    kit.Box(clothDark, pos + new Vector3(-0.35f * scale + i * 0.12f * scale, (1.55f - i * 0.07f) * scale, 0.05f), new Vector3(0.07f * scale, 0.55f * scale, 0.02f), new Vector3(0f, 0f, 15f - i * 6f), false);
            }
            else
            {
                // Pale Stags: wicker effigy and mossy rune stone with antlers
                kit.Cylinder(stone, pos, 0.34f * scale, 0.48f * scale, 1.9f * scale, 5);
                kit.Sphere(moss, pos + new Vector3(0.16f * scale, 0.55f * scale, 0.18f * scale), 0.3f * scale, 5, new Vector3(1.2f, 0.5f, 1.1f));
                kit.Box(ember, pos + new Vector3(0f, 1.15f * scale, 0.36f * scale), new Vector3(0.06f, 0.4f * scale, 0.03f), new Vector3(0f, 0f, 12f), false);
                // wicker antler effigy
                Vector3 w = pos + new Vector3(0.9f * scale, 0f, 0.2f);
                kit.Cylinder(wicker, w, 0.11f * scale, 0.14f * scale, 1.6f * scale, 5);
                kit.Cylinder(wicker, w + new Vector3(0f, 1.2f * scale, 0f), 0.1f * scale, 0.12f * scale, 0.5f * scale, 5);
                for (int side = -1; side <= 1; side += 2)
                {
                    kit.Cylinder(wicker, w + new Vector3(side * 0.12f * scale, 1.5f * scale, 0f), 0.05f * scale, 0.07f * scale, 0.7f * scale, 4, new Vector3(0f, 0f, -side * 32f));
                    kit.Cylinder(wicker, w + new Vector3(side * 0.35f * scale, 1.95f * scale, 0f), 0.035f * scale, 0.045f * scale, 0.5f * scale, 4, new Vector3(0f, 0f, -side * 55f));
                }
                // bleached skull
                kit.Sphere(bone, w + new Vector3(0f, 1.78f * scale, 0.1f), 0.16f * scale, 6, new Vector3(0.9f, 1.15f, 1f));
            }
        }

        // ------------------------------------------------------------------
        // Structure recipes
        // ------------------------------------------------------------------
        private GameObject BuildStructureView(Structure s)
        {
            MeshKit kit = new MeshKit();
            string clanId = s.clan;
            bool royal = s.royal;
            Material wallWood = royal ? crownStone : stone;
            if (!s.built)
            {
                // construction site: scaffolding, stone footings, partial timber
                float pr = Mathf.Clamp01(s.progress);
                kit.Box(stoneDark, new Vector3(0f, 0.18f + pr * 0.5f, 0f), new Vector3(2.6f + pr * 1.2f, 0.35f + pr * 1.2f, 2.4f + pr));
                for (int i = 0; i < 4; i++)
                {
                    float sx = (i % 2 == 0 ? -1.7f : 1.7f), sz = (i < 2 ? -1.5f : 1.5f);
                    kit.Cylinder(timber, new Vector3(sx, 0f, sz), 0.08f, 0.1f, 2.8f, 5);
                }
                kit.Box(timber, new Vector3(0f, 2.65f, -1.5f), new Vector3(3.5f, 0.09f, 0.09f));
                kit.Box(timber, new Vector3(0f, 2.65f, 1.5f), new Vector3(3.5f, 0.09f, 0.09f));
                kit.Box(timber, new Vector3(-1.7f, 2.65f, 0f), new Vector3(0.09f, 0.09f, 3.0f));
                kit.Box(woodDark, new Vector3(1.1f, 0.35f, 1.0f), new Vector3(0.9f, 0.4f, 0.6f));
                kit.Cylinder(wood, new Vector3(-1.2f, 0.2f, 1.0f), 0.32f, 0.32f, 0.5f, 7);
                GameObject site = kit.Build(transform, "Site_" + s.type, new Vector3(s.x, s.y, s.z), FacingRotation(s));
                return site;
            }

            switch (s.type)
            {
                case "campfire":
                    BuildCampfire(kit);
                    break;
                case "workshop":
                    BuildWorkshop(kit);
                    break;
                case "farm":
                    BuildFarm(kit, s);
                    break;
                case "corral":
                    BuildCorral(kit);
                    break;
                case "kiln":
                    BuildKiln(kit);
                    break;
                case "forge":
                    BuildForge(kit);
                    break;
                case "wall":
                    BuildPalisade(kit, clanId);
                    break;
                case "shrine":
                    BuildShrine(kit, clanId);
                    break;
                case "keep":
                    BuildKeep(kit, clanId, royal, s.level);
                    break;
                case "market":
                    BuildMarket(kit, clanId, royal);
                    break;
                case "bridge":
                    BuildBridge(kit);
                    break;
                case "frontier_market":
                    BuildFrontierMarket(kit);
                    break;
                case "stone_circle":
                    BuildStoneCircle(kit);
                    break;
                default:
                    kit.Box(stoneDark, new Vector3(0f, 1f, 0f), new Vector3(2f, 2f, 2f));
                    break;
            }

            GameObject root = kit.Build(transform, s.type + "_" + s.id, new Vector3(s.x, s.y, s.z), FacingRotation(s));

            // cloth banners, fires and smoke
            if (s.type == "keep" || (s.type == "market" && !royal))
            {
                Clan c = null;
                if (clanId != null) sim.clanMap.TryGetValue(clanId, out c);
                if (c != null)
                {
                    int style = c.id == "red" ? 0 : c.id == "ash" ? 1 : 2;
                    Vector3 mount = s.type == "keep" ? new Vector3(0f, 5.2f + (s.level > 1 ? 1.2f : 0f), 2.2f) : new Vector3(1.6f, 2.6f, 0f);
                    ClothBanner.Create(root.transform, mount, Vector3.zero, 1.05f, 2.1f, c.tint, c.dark, style, false, Mathf.Clamp01(sim.time * 0.0015f + s.id * 0.043f));
                }
            }
            if (s.type == "campfire") AddFire(root.transform, new Vector3(0f, 0.15f, 0f), 1.1f, false);
            else if (s.type == "forge") { AddFire(root.transform, new Vector3(0.2f, 0.85f, 0.2f), 0.85f, false); AddSmoke(root.transform, new Vector3(1.1f, 2.7f, 0f), 0.8f); }
            else if (s.type == "kiln") { AddFire(root.transform, new Vector3(0f, 0.5f, 1.0f), 0.7f, false); AddSmoke(root.transform, new Vector3(0f, 2.3f, 0f), 0.75f); }
            else if (s.type == "keep" || royal) { AddFire(root.transform, new Vector3(0f, 1.3f, 2.45f), 0.9f, false); AddSmoke(root.transform, new Vector3(0f, 5.0f + (s.level > 1 ? 1.2f : 0f), 0f), 1.1f); }
            else if (s.type == "shrine" || s.type == "stone_circle") { AddFire(root.transform, new Vector3(0f, 0.35f, 1.1f), 0.7f, false); }
            else if (s.type == "bridge") { AddFire(root.transform, new Vector3(-5.5f, 1.5f, 1.65f), 0.7f, false); AddFire(root.transform, new Vector3(5.5f, 1.5f, -1.65f), 0.7f, false); }
            else if (s.type == "frontier_market") { AddFire(root.transform, new Vector3(0f, 0.4f, 1.2f), 0.8f, false); }
            return root;
        }

        private Quaternion FacingRotation(Structure s)
        {
            // face settlement centres / clan seat for doors & banners
            float tx = 0f, tz = 0f;
            if (s.clan != null && sim.clanMap.ContainsKey(s.clan)) { tx = sim.clanMap[s.clan].center.x; tz = sim.clanMap[s.clan].center.y; }
            else if (s.holdId != null && sim.holdingMap.ContainsKey(s.holdId)) { tx = sim.holdingMap[s.holdId].x; tz = sim.holdingMap[s.holdId].z; }
            else { tx = 0f; tz = 0f; }
            float dx = tx - s.x, dz = tz - s.z;
            if (Mathf.Abs(dx) + Mathf.Abs(dz) < 0.5f) return Quaternion.Euler(0f, (s.id * 47f) % 360f, 0f);
            return Quaternion.Euler(0f, Mathf.Atan2(dx, dz) * Mathf.Rad2Deg, 0f);
        }

        private void BuildCampfire(MeshKit kit)
        {
            for (int i = 0; i < 8; i++)
            {
                float a = i * 0.785f;
                kit.Box(stoneDark, new Vector3(Mathf.Cos(a) * 0.9f, 0.14f, Mathf.Sin(a) * 0.9f), new Vector3(0.42f, 0.26f, 0.34f), new Vector3(0f, a * 57f, 8f));
            }
            kit.Cylinder(woodDark, new Vector3(-0.4f, 0.08f, 0.1f), 0.1f, 0.13f, 1.1f, 6, new Vector3(18f, 0f, 74f));
            kit.Cylinder(woodDark, new Vector3(0.4f, 0.08f, -0.1f), 0.1f, 0.13f, 1.1f, 6, new Vector3(-22f, 20f, 70f));
            kit.Cylinder(woodDark, new Vector3(0.1f, 0.08f, 0.4f), 0.09f, 0.12f, 1.0f, 6, new Vector3(-68f, 40f, 12f));
            kit.Cone(ember, new Vector3(0f, 0.15f, 0f), 0.38f, 0.55f, 6);
            kit.Cone(emberHot, new Vector3(0.05f, 0.2f, -0.04f), 0.22f, 0.72f, 5);
            kit.Cone(ember, new Vector3(-0.08f, 0.16f, 0.08f), 0.18f, 0.6f, 5, new Vector3(0f, 40f, 6f));
        }

        private void BuildWorkshop(MeshKit kit)
        {
            kit.Box(woodDark, new Vector3(0f, 0.12f, 0f), new Vector3(3.0f, 0.24f, 2.6f));
            for (int i = 0; i < 4; i++)
            {
                float px = (i % 2 == 0 ? -1.3f : 1.3f), pz = (i < 2 ? -1.0f : 1.0f);
                kit.Cylinder(timber, new Vector3(px, 0.2f, pz), 0.11f, 0.14f, 2.1f, 5);
            }
            kit.Box(timber, new Vector3(0f, 2.3f, -1.0f), new Vector3(3.0f, 0.13f, 0.13f));
            kit.Box(timber, new Vector3(0f, 2.3f, 1.0f), new Vector3(3.0f, 0.13f, 0.13f));
            for (int i = 0; i < 6; i++)
                kit.Box(thatch, new Vector3(-1.25f + i * 0.5f, 2.55f, 0f), new Vector3(0.52f, 0.1f, 2.7f), new Vector3(0f, 0f, i % 2 == 0 ? 7f : -7f));
            kit.Box(wood, new Vector3(0f, 0.85f, -0.25f), new Vector3(1.9f, 0.16f, 0.85f));
            kit.Box(woodDark, new Vector3(0f, 0.45f, -0.25f), new Vector3(1.7f, 0.7f, 0.12f));
            kit.Box(iron, new Vector3(0.55f, 0.98f, -0.25f), new Vector3(0.34f, 0.16f, 0.22f));
            kit.Cylinder(wood, new Vector3(-1.0f, 0.24f, 0.85f), 0.22f, 0.22f, 0.5f, 7);
            kit.Cylinder(wood, new Vector3(-0.45f, 0.24f, 0.95f), 0.2f, 0.2f, 0.42f, 7);
            kit.Box(woodDark, new Vector3(1.05f, 0.3f, 0.85f), new Vector3(0.9f, 0.5f, 0.55f));
            kit.Box(iron, new Vector3(0.0f, 1.15f, -0.25f), new Vector3(0.9f, 0.05f, 0.07f), new Vector3(0f, 0f, 34f));
        }

        private void BuildFarm(MeshKit kit, Structure s)
        {
            // tilled rows with grain / winter stubble
            bool winter = sim != null && sim.seasonIndex == 3;
            Material cropMat = winter ? thatchDark : grainMat;
            for (int r = 0; r < 6; r++)
            {
                float z = -2.1f + r * 0.82f;
                kit.Box(stoneDark, new Vector3(0f, 0.08f, z), new Vector3(4.6f, 0.16f, 0.55f));
                for (int c = 0; c < 7; c++)
                {
                    kit.Cylinder(cropMat, new Vector3(-1.9f + c * 0.63f, 0.14f, z), 0.03f, 0.06f, 0.5f + ((r * 7 + c * 3) % 4) * 0.08f, 4, new Vector3(6f * Mathf.Sin(r + c), 0f, 5f * Mathf.Cos(r * c)));
                }
            }
            // scarecrow
            kit.Cylinder(timber, new Vector3(1.9f, 0f, -1.5f), 0.06f, 0.08f, 1.9f, 5);
            kit.Box(timber, new Vector3(1.9f, 1.45f, -1.5f), new Vector3(1.15f, 0.08f, 0.08f));
            kit.Box(plaster, new Vector3(1.9f, 1.22f, -1.5f), new Vector3(0.45f, 0.55f, 0.18f));
            kit.Sphere(thatch, new Vector3(1.9f, 1.72f, -1.5f), 0.19f, 5);
            // fence posts & baskets
            for (int i = 0; i < 5; i++)
            {
                kit.Cylinder(timber, new Vector3(-2.3f + i * 1.15f, 0f, 2.5f), 0.06f, 0.08f, 0.9f, 5);
                kit.Box(woodDark, new Vector3(-2.3f + i * 1.15f + 0.55f, 0.62f, 2.5f), new Vector3(1.12f, 0.07f, 0.07f));
            }
            kit.Cylinder(wood, new Vector3(-1.8f, 0.12f, 2.0f), 0.25f, 0.2f, 0.34f, 6);
        }

        private void BuildCorral(MeshKit kit)
        {
            for (int i = 0; i < 16; i++)
            {
                float a = (i / 16f) * Mathf.PI * 2f;
                Vector3 p = new Vector3(Mathf.Cos(a) * 2.9f, 0f, Mathf.Sin(a) * 2.2f);
                kit.Cylinder(timber, p, 0.06f, 0.08f, 1.05f, 5);
                if (i % 2 == 0)
                {
                    Vector3 q = new Vector3(Mathf.Cos(a + 0.39f) * 2.9f, 0f, Mathf.Sin(a + 0.39f) * 2.2f);
                    kit.Box(woodDark, (p + q) * 0.5f + Vector3.up * 0.75f, new Vector3(0.07f, 0.07f, Vector3.Distance(p, q)), new Vector3(0f, Mathf.Atan2(q.x - p.x, q.z - p.z) * Mathf.Rad2Deg, 0f));
                    kit.Box(woodDark, (p + q) * 0.5f + Vector3.up * 0.38f, new Vector3(0.07f, 0.07f, Vector3.Distance(p, q)), new Vector3(0f, Mathf.Atan2(q.x - p.x, q.z - p.z) * Mathf.Rad2Deg, 0f));
                }
            }
            kit.Box(stoneDark, new Vector3(0f, 0.24f, -1.8f), new Vector3(1.3f, 0.42f, 0.52f));
            kit.Box(wood, new Vector3(0.1f, 0.46f, -1.8f), new Vector3(1.1f, 0.08f, 0.36f));
            kit.Sphere(thatch, new Vector3(-1.2f, 0.28f, 1.0f), 0.42f, 6, new Vector3(1.3f, 0.55f, 1.1f));
            kit.Sphere(thatch, new Vector3(1.1f, 0.26f, 1.15f), 0.36f, 6, new Vector3(1.3f, 0.55f, 1.1f));
        }

        private void BuildKiln(MeshKit kit)
        {
            kit.Box(stoneDark, new Vector3(0f, 0.2f, 0f), new Vector3(2.4f, 0.4f, 2.4f));
            kit.Cylinder(stone, new Vector3(0f, 0.4f, 0f), 0.85f, 1.15f, 1.45f, 8);
            kit.Sphere(stoneDark, new Vector3(0f, 1.55f, 0f), 0.82f, 7, new Vector3(1f, 0.55f, 1f));
            kit.Cylinder(stoneDark, new Vector3(0f, 1.85f, 0f), 0.32f, 0.42f, 0.6f, 6);
            kit.Box(ember, new Vector3(0f, 0.62f, 1.08f), new Vector3(0.55f, 0.5f, 0.1f), Vector3.zero, false);
            kit.Cylinder(wood, new Vector3(-1.15f, 0.2f, 0.6f), 0.24f, 0.24f, 0.45f, 6);
            kit.Cylinder(wood, new Vector3(-1.12f, 0.2f, 0.1f), 0.22f, 0.22f, 0.4f, 6);
        }

        private void BuildForge(MeshKit kit)
        {
            kit.Box(stoneDark, new Vector3(0f, 0.12f, 0f), new Vector3(3.2f, 0.24f, 2.8f));
            kit.Box(stone, new Vector3(0f, 0.85f, -0.4f), new Vector3(1.9f, 1.5f, 1.4f));
            kit.Box(stoneDark, new Vector3(0f, 1.65f, -0.4f), new Vector3(2.1f, 0.2f, 1.6f));
            kit.Cylinder(stoneDark, new Vector3(0.65f, 1.75f, -0.4f), 0.32f, 0.42f, 1.35f, 6);
            kit.Box(ember, new Vector3(0f, 0.95f, 0.33f), new Vector3(0.9f, 0.36f, 0.12f), Vector3.zero, false);
            kit.Box(emberHot, new Vector3(0.05f, 0.92f, 0.36f), new Vector3(0.5f, 0.2f, 0.06f), Vector3.zero, false);
            kit.Box(iron, new Vector3(0.25f, 0.86f, 0.9f), new Vector3(0.5f, 0.25f, 0.3f));
            kit.Box(woodDark, new Vector3(0.25f, 0.48f, 0.9f), new Vector3(0.45f, 0.5f, 0.4f));
            kit.Box(iron, new Vector3(0.2f, 1.15f, 0.9f), new Vector3(1.05f, 0.07f, 0.08f));
            kit.Cylinder(wood, new Vector3(-1.2f, 0.24f, 0.8f), 0.22f, 0.22f, 0.42f, 6);
            kit.Cylinder(woodDark, new Vector3(-1.25f, 0.24f, 0.25f), 0.18f, 0.18f, 0.36f, 6);
            kit.Box(stoneDark, new Vector3(-1.25f, 0.55f, 1.0f), new Vector3(0.35f, 0.55f, 0.35f));
        }

        private void BuildPalisade(MeshKit kit, string clanId)
        {
            int stakes = 15;
            for (int i = 0; i < stakes; i++)
            {
                float t = (i / (float)(stakes - 1) - 0.5f) * 6.2f;
                float zOff = Mathf.Sin(i * 1.7f) * 0.14f;
                float h = 2.1f + ((i * 5) % 4) * 0.16f;
                kit.Cylinder(timber, new Vector3(t, 0f, zOff), 0.16f, 0.21f, h, 5, new Vector3(0f, i * 31f, 0f));
                kit.Cone(timber, new Vector3(t, h, zOff), 0.2f, 0.55f, 5);
                kit.Box(stoneDark, new Vector3(t, 0.16f, zOff), new Vector3(0.46f, 0.32f, 0.44f));
            }
            kit.Box(woodDark, new Vector3(0f, 0.95f, 0.17f), new Vector3(6.3f, 0.15f, 0.12f));
            kit.Box(woodDark, new Vector3(0f, 1.75f, 0.17f), new Vector3(6.3f, 0.15f, 0.12f));
            if (clanId == "red")
            {
                for (int i = 0; i < 7; i++)
                    kit.Cone(iron, new Vector3(-2.8f + i * 0.95f, 2.15f, 0.26f), 0.09f, 0.7f, 4, new Vector3(30f, 0f, 0f));
            }
        }

        private void BuildShrine(MeshKit kit, string clanId)
        {
            int stones = 6;
            for (int i = 0; i < stones; i++)
            {
                float a = (i / (float)stones) * Mathf.PI * 2f;
                float h = 1.4f + (i % 2) * 0.55f;
                kit.Cylinder(i % 2 == 0 ? stone : stoneDark, new Vector3(Mathf.Cos(a) * 2.0f, 0f, Mathf.Sin(a) * 2.0f), 0.24f, 0.38f, h, 5, new Vector3(0f, i * 22f, 2f));
                if (clanId == "stag")
                {
                    kit.Box(ember, new Vector3(Mathf.Cos(a) * 2.0f + 0.02f, h * 0.62f, Mathf.Sin(a) * 2.0f + 0.32f), new Vector3(0.05f, 0.36f, 0.02f), new Vector3(0f, i * 40f, 18f), false);
                    kit.Sphere(moss, new Vector3(Mathf.Cos(a) * 2.0f, 0.35f, Mathf.Sin(a) * 2.0f), 0.28f, 5, new Vector3(1.1f, 0.4f, 1.1f));
                }
            }
            kit.Cylinder(timber, new Vector3(0f, 0f, 0f), 0.09f, 0.12f, 2.6f, 6);
            kit.Box(woodDark, new Vector3(0f, 2.2f, 0f), new Vector3(1.2f, 0.09f, 0.09f));
            kit.Box(plaster, new Vector3(0f, 1.8f, 0.12f), new Vector3(0.5f, 0.8f, 0.05f));
            kit.Box(stoneDark, new Vector3(0f, 0.25f, 0f), new Vector3(0.9f, 0.5f, 0.9f));
            kit.Box(ember, new Vector3(0f, 0.62f, 0f), new Vector3(0.34f, 0.2f, 0.34f), Vector3.zero, false);
            AddClanTotems(kit, clanId, new Vector3(-1.4f, 0f, 1.3f), 0.75f);
        }

        private void BuildKeep(MeshKit kit, string clanId, bool royal, int level)
        {
            Material stoneMat = royal ? crownStone : stone;
            float baseSize = royal ? 4.4f : 3.6f;
            float height = 4.4f + (level - 1) * 1.2f + (royal ? 0.8f : 0f);
            // stone plinth
            kit.Box(stoneDark, new Vector3(0f, 0.3f, 0f), new Vector3(baseSize + 1.2f, 0.6f, baseSize + 1.2f));
            // donjon tower
            kit.Box(stoneMat, new Vector3(0f, height * 0.5f + 0.5f, 0f), new Vector3(baseSize, height, baseSize));
            // battlements
            for (int i = 0; i < 4; i++)
            {
                float a = i * 90f;
                float sx = i == 0 ? 0f : i == 2 ? 0f : (i == 1 ? baseSize * 0.5f : -baseSize * 0.5f);
                float sz = i == 1 || i == 3 ? 0f : (i == 0 ? baseSize * 0.5f : -baseSize * 0.5f);
                for (int k = -2; k <= 2; k++)
                {
                    Vector3 p = new Vector3(sx + (i == 1 || i == 3 ? k * baseSize * 0.22f : 0f), height + 0.72f, sz + (i == 0 || i == 2 ? k * baseSize * 0.22f : 0f));
                    kit.Box(stoneMat, p, new Vector3(0.42f, 0.55f, 0.42f));
                }
            }
            // corner turrets for higher levels / royal keep
            if (level >= 2 || royal)
            {
                for (int i = 0; i < 4; i++)
                {
                    float sx = (i % 2 == 0 ? -1f : 1f) * (baseSize * 0.5f + 0.3f);
                    float sz = (i < 2 ? -1f : 1f) * (baseSize * 0.5f + 0.3f);
                    kit.Cylinder(stone, new Vector3(sx, 0.4f, sz), baseSize * 0.2f, baseSize * 0.24f, height + 1.4f, 7);
                    kit.Cone(thatchDark, new Vector3(sx, height + 1.8f, sz), baseSize * 0.26f, 1.35f, 7);
                }
            }
            // door, arrow slits & torches
            kit.Box(woodDark, new Vector3(0f, 1.35f, baseSize * 0.5f + 0.05f), new Vector3(1.15f, 1.95f, 0.14f));
            kit.Box(iron, new Vector3(0f, 1.45f, baseSize * 0.5f + 0.14f), new Vector3(1.28f, 0.14f, 0.05f));
            for (int r = 0; r < 2; r++)
                for (int i = -1; i <= 1; i++)
                    kit.Box(woodDark, new Vector3(i * baseSize * 0.26f, 2.5f + r * 1.25f, baseSize * 0.5f + 0.04f), new Vector3(0.16f, 0.52f, 0.06f));
            // torch bracket
            kit.Box(woodDark, new Vector3(baseSize * 0.5f + 0.2f, 1.7f, baseSize * 0.35f), new Vector3(0.55f, 0.1f, 0.1f));
            kit.Cone(ember, new Vector3(baseSize * 0.5f + 0.48f, 1.8f, baseSize * 0.35f), 0.16f, 0.45f, 5);
            // banner pole on the roof
            kit.Cylinder(woodDark, new Vector3(0f, height + 1.0f, 0f), 0.075f, 0.1f, 3.0f, 5);
            AddClanTotems(kit, clanId, new Vector3(-baseSize * 0.5f - 0.8f, 0.2f, baseSize * 0.2f), 0.95f);
            if (clanId == "red")
            {
                for (int i = 0; i < 5; i++)
                    kit.Cone(iron, new Vector3(-baseSize * 0.5f + i * (baseSize * 0.25f), height + 1.05f, baseSize * 0.5f), 0.11f, 0.75f, 4, new Vector3(28f, 0f, 0f));
                kit.Box(clothRed, new Vector3(baseSize * 0.5f + 0.04f, height * 0.62f, 0f), new Vector3(0.06f, 2.3f, 0.85f), Vector3.zero, false);
            }
            else if (clanId == "ash")
            {
                for (int r = 0; r < 3; r++)
                    for (int i = -2; i <= 2; i++)
                        kit.Box(clothDark, new Vector3(i * 0.36f, height * 0.28f + r * 0.16f, baseSize * 0.5f + 0.16f + r * 0.02f), new Vector3(0.09f, 0.55f, 0.03f), new Vector3(12f, 0f, i * 5f), false);
                kit.Cylinder(bone, new Vector3(baseSize * 0.5f + 0.25f, 2.4f, -baseSize * 0.25f), 0.08f, 0.1f, 0.75f, 5);
                kit.Cylinder(bone, new Vector3(baseSize * 0.5f + 0.25f, 2.85f, -baseSize * 0.25f), 0.06f, 0.07f, 0.5f, 5, new Vector3(0f, 0f, 70f));
            }
            else if (clanId == "stag")
            {
                Vector3 w = new Vector3(baseSize * 0.5f + 0.6f, 0.1f, baseSize * 0.3f);
                kit.Cylinder(wicker, w, 0.14f, 0.18f, 2.0f, 6);
                kit.Cylinder(wicker, w + Vector3.up * 1.45f, 0.13f, 0.15f, 0.55f, 6);
                for (int side = -1; side <= 1; side += 2)
                {
                    kit.Cylinder(wicker, w + Vector3.up * 1.85f + Vector3.right * side * 0.14f, 0.05f, 0.075f, 0.85f, 4, new Vector3(0f, 0f, -side * 32f));
                    kit.Cylinder(wicker, w + Vector3.up * 2.35f + Vector3.right * side * 0.42f, 0.035f, 0.05f, 0.55f, 4, new Vector3(0f, 0f, -side * 55f));
                }
                kit.Sphere(bone, w + Vector3.up * 2.2f, 0.19f, 6, new Vector3(0.9f, 1.15f, 1f));
                kit.Sphere(moss, new Vector3(-baseSize * 0.5f - 0.1f, 0.5f, baseSize * 0.5f + 0.05f), 0.55f, 6, new Vector3(0.9f, 0.5f, 0.5f));
            }
        }

        private void BuildMarket(MeshKit kit, string clanId, bool royal)
        {
            kit.Box(stoneDark, new Vector3(0f, 0.08f, 0f), new Vector3(4.2f, 0.16f, 3.4f));
            for (int i = 0; i < 4; i++)
            {
                float sx = (i % 2 == 0 ? -1.55f : 1.55f), sz = (i < 2 ? -1.1f : 1.1f);
                kit.Cylinder(timber, new Vector3(sx, 0.1f, sz), 0.07f, 0.09f, 2.0f, 5);
            }
            kit.Box(thatch, new Vector3(0f, 2.2f, 0f), new Vector3(3.8f, 0.12f, 2.9f), new Vector3(0f, 0f, 2f));
            kit.Box(wood, new Vector3(0f, 0.88f, -0.7f), new Vector3(2.8f, 0.14f, 0.9f));
            kit.Box(woodDark, new Vector3(0f, 0.45f, -0.7f), new Vector3(2.6f, 0.75f, 0.5f));
            kit.Cylinder(goldTrim, new Vector3(-0.9f, 1.2f, -0.7f), 0.2f, 0.24f, 0.36f, 6);
            kit.Cylinder(goldTrim, new Vector3(-0.35f, 1.2f, -0.7f), 0.18f, 0.22f, 0.32f, 6);
            kit.Box(iron, new Vector3(0.35f, 1.08f, -0.7f), new Vector3(0.42f, 0.16f, 0.26f));
            kit.Box(clothDark, new Vector3(0.95f, 1.05f, -0.7f), new Vector3(0.46f, 0.12f, 0.34f));
            kit.Box(wood, new Vector3(1.45f, 0.36f, 0.9f), new Vector3(0.7f, 0.72f, 0.7f));
            kit.Cylinder(woodDark, new Vector3(-1.4f, 0.14f, 1.0f), 0.27f, 0.23f, 0.62f, 7);
            if (royal)
            {
                kit.Box(goldTrim, new Vector3(0f, 0.18f, 1.55f), new Vector3(4.3f, 0.1f, 0.18f));
                kit.Box(goldTrim, new Vector3(0f, 0.18f, -1.55f), new Vector3(4.3f, 0.1f, 0.18f));
            }
        }

        private void BuildBridge(MeshKit kit)
        {
            for (int i = 0; i < 13; i++)
                kit.Box(i % 2 == 0 ? wood : woodDark, new Vector3(-6f + i, 0.56f, 0f), new Vector3(0.86f, 0.14f, 4.6f), new Vector3(0f, i % 2 == 0 ? 2f : -2f, 0f));
            for (int side = -1; side <= 1; side += 2)
            {
                float sz = side * 1.6f;
                kit.Box(woodDark, new Vector3(0f, 0.33f, sz), new Vector3(12.8f, 0.22f, 0.22f));
                kit.Box(wood, new Vector3(0f, 0.75f, sz), new Vector3(12.8f, 0.24f, 0.16f));
                for (int x = -6; x <= 6; x += 2)
                {
                    kit.Cylinder(wood, new Vector3(x, 0.3f, sz), 0.12f, 0.16f, 1.8f, 5);
                    kit.Box(stoneDark, new Vector3(x, 0.1f, sz), new Vector3(0.36f, 0.22f, 0.36f));
                }
            }
            kit.Cylinder(woodDark, new Vector3(-5.9f, 0f, 1.35f), 0.12f, 0.16f, 2.8f, 6);
            kit.Cylinder(woodDark, new Vector3(5.9f, 0f, -1.35f), 0.12f, 0.16f, 2.8f, 6);
        }

        private void BuildFrontierMarket(MeshKit kit)
        {
            kit.Box(stoneDark, new Vector3(0f, 0.08f, 0f), new Vector3(6.6f, 0.16f, 5.4f));
            for (int s = -1; s <= 1; s += 2)
            {
                for (int i = 0; i < 4; i++)
                    kit.Cylinder(timber, new Vector3(s * 2.2f + (i % 2 == 0 ? -0.7f : 0.7f), 0.1f, -2.0f + (i / 2) * 1.6f), 0.07f, 0.09f, 2.1f, 5);
                kit.Box(thatch, new Vector3(s * 2.2f, 2.25f, -1.1f), new Vector3(1.9f, 0.1f, 2.4f), new Vector3(0f, 0f, s * 4f));
                kit.Box(wood, new Vector3(s * 2.2f, 0.9f, -1.2f), new Vector3(1.7f, 0.13f, 1.0f));
                kit.Cylinder(goldTrim, new Vector3(s * 2.2f - 0.35f, 1.2f, -1.2f), 0.2f, 0.23f, 0.34f, 6);
                kit.Box(clothDark, new Vector3(s * 2.2f + 0.45f, 1.05f, -1.2f), new Vector3(0.44f, 0.14f, 0.34f));
            }
            kit.Cylinder(woodDark, new Vector3(0f, 0f, 2.4f), 0.08f, 0.11f, 4.0f, 6);
            kit.Box(plaster, new Vector3(0f, 3.4f, 2.42f), new Vector3(0.07f, 1.25f, 0.75f));
            kit.Box(goldTrim, new Vector3(0f, 4.1f, 2.42f), new Vector3(0.07f, 0.07f, 0.85f));
            kit.Cylinder(stoneDark, new Vector3(0f, 0.26f, 0.3f), 0.52f, 0.62f, 0.5f, 8);
            kit.Cone(ember, new Vector3(0f, 0.55f, 0.3f), 0.38f, 0.6f, 6);
            kit.Box(wood, new Vector3(2.6f, 0.36f, 2.1f), new Vector3(0.86f, 0.72f, 0.78f));
            kit.Cylinder(woodDark, new Vector3(3.0f, 0.14f, -0.4f), 0.27f, 0.23f, 0.62f, 7);
        }

        private void BuildStoneCircle(MeshKit kit)
        {
            kit.Cylinder(stoneDark, new Vector3(0f, 0.1f, 0f), 2.9f, 3.15f, 0.2f, 12);
            int n = 11;
            for (int i = 0; i < n; i++)
            {
                float a = (i / (float)n) * Mathf.PI * 2f + 0.2f;
                float rad = 2.55f;
                float h = 1.75f + (i % 3) * 0.46f;
                Vector3 p = new Vector3(Mathf.Cos(a) * rad, 0.14f, Mathf.Sin(a) * rad);
                kit.Cylinder(i % 2 == 0 ? stone : stoneDark, p, 0.27f, 0.4f, h, 5, new Vector3(0f, i * 24f, 0.03f));
                if (i % 2 == 0)
                {
                    kit.Box(ember, p + new Vector3(Mathf.Cos(a) * (rad - 0.3f) * 0.5f, h * 0.62f, Mathf.Sin(a) * (rad - 0.3f) * 0.5f), new Vector3(0.05f, 0.44f, 0.025f), new Vector3(0f, Mathf.PI * 0.5f - a, 0.18f), false);
                    kit.Sphere(moss, p + new Vector3(0f, 0.42f, 0f), 0.3f, 5, new Vector3(1.1f, 0.45f, 1.1f));
                }
            }
            // dolmen arch
            kit.Box(stone, new Vector3(-1.15f, 1.6f, -1.1f), new Vector3(0.75f, 3.0f, 0.55f), new Vector3(0f, 14f, 1f));
            kit.Box(stone, new Vector3(1.15f, 1.6f, -1.1f), new Vector3(0.75f, 3.0f, 0.55f), new Vector3(0f, 14f, -1f));
            kit.Box(stoneDark, new Vector3(0f, 3.28f, -1.1f), new Vector3(3.3f, 0.46f, 0.72f), new Vector3(0f, 14f, 0f));
            kit.Box(ember, new Vector3(0f, 2.45f, -0.85f), new Vector3(0.24f, 0.6f, 0.05f), new Vector3(0f, 14f, 12f), false);
            kit.Box(stoneDark, new Vector3(0f, 0.3f, 0.1f), new Vector3(0.98f, 0.24f, 0.98f));
            kit.Box(stone, new Vector3(0f, 0.6f, 0.1f), new Vector3(0.58f, 0.34f, 0.58f));
            kit.Box(goldTrim, new Vector3(0f, 0.82f, 0.1f), new Vector3(0.36f, 0.14f, 0.36f));
            kit.Cylinder(stoneDark, new Vector3(-1.85f, 0.3f, 1.35f), 0.2f, 0.28f, 0.55f, 6);
            kit.Cone(ember, new Vector3(-1.85f, 0.62f, 1.35f), 0.22f, 0.5f, 5);
            kit.Cylinder(stoneDark, new Vector3(1.5f, 0.3f, 1.65f), 0.2f, 0.28f, 0.55f, 6);
            kit.Cone(ember, new Vector3(1.5f, 0.62f, 1.65f), 0.22f, 0.5f, 5);
        }

        // ------------------------------------------------------------------
        // Fires & smoke
        // ------------------------------------------------------------------
        private void AddFire(Transform parent, Vector3 localPos, float scale, bool strong)
        {
            GameObject go = new GameObject("FireLight");
            go.transform.SetParent(parent, false);
            go.transform.localPosition = localPos + Vector3.up * 0.5f;
            Light l = go.AddComponent<Light>();
            l.type = LightType.Point;
            l.color = new Color(1f, 0.52f, 0.2f);
            l.intensity = strong ? 2.4f : 1.8f;
            l.range = (strong ? 12f : 8f) * scale;
            l.shadows = LightShadows.None;
            FireFx flick = go.AddComponent<FireFx>();
            flick.fireLight = l;
            flick.baseIntensity = l.intensity;
            flick.range = l.range;
            flick.seed = parent.position.x * 0.17f + parent.position.z * 0.11f;
        }

        private void AddSmoke(Transform parent, Vector3 localPos, float scale)
        {
            GameObject go = new GameObject("Smoke");
            go.transform.SetParent(parent, false);
            go.transform.localPosition = localPos;
            ParticleSystem ps = go.AddComponent<ParticleSystem>();
            ps.Stop(true, ParticleSystemStopBehavior.StopEmittingAndClear);
            var main = ps.main;
            main.loop = true;
            main.playOnAwake = false;
            main.startLifetime = new ParticleSystem.MinMaxCurve(5f, 9f);
            main.startSpeed = new ParticleSystem.MinMaxCurve(0.35f, 0.8f);
            main.startSize = new ParticleSystem.MinMaxCurve(0.9f * scale, 2.3f * scale);
            main.startColor = new Color(0.35f, 0.36f, 0.38f, 0.32f);
            main.simulationSpace = ParticleSystemSimulationSpace.World;
            main.maxParticles = 30;
            var em = ps.emission;
            em.enabled = true;
            em.rateOverTime = 5.5f;
            var shape = ps.shape;
            shape.enabled = true;
            shape.shapeType = ParticleSystemShapeType.Cone;
            shape.angle = 8f;
            shape.radius = 0.16f;
            var col = ps.colorOverLifetime;
            col.enabled = true;
            Gradient grad = new Gradient();
            grad.SetKeys(new[] { new GradientColorKey(new Color(0.42f, 0.43f, 0.45f), 0f), new GradientColorKey(new Color(0.28f, 0.29f, 0.31f), 1f) },
                         new[] { new GradientAlphaKey(0f, 0f), new GradientAlphaKey(0.45f, 0.14f), new GradientAlphaKey(0f, 1f) });
            col.color = grad;
            var size = ps.sizeOverLifetime;
            size.enabled = true;
            size.size = new ParticleSystem.MinMaxCurve(1f, AnimationCurve.Linear(0f, 0.45f, 1f, 1.7f));
            var renderer = go.GetComponent<ParticleSystemRenderer>();
            renderer.sharedMaterial = smokeTexMat;
            ps.Play();
        }
    }
}
