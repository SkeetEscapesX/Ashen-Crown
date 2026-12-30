using System.Collections.Generic;
using UnityEngine;

namespace AshenCrown
{
    /// <summary>Billboards a world-space label toward the active camera.</summary>
    public class BillboardLabel : MonoBehaviour
    {
        public bool faceCamera = true;
        private void LateUpdate()
        {
            if (!faceCamera || Camera.main == null) return;
            Vector3 fwd = Camera.main.transform.forward;
            transform.rotation = Quaternion.LookRotation(fwd, Vector3.up);
        }
    }

    /// <summary>
    /// Realm map overlay: glowing Voronoi holding borders, banner poles with ragged
    /// heraldic cloth flags, and world-space name/status labels shown when toggled.
    /// </summary>
    public class RealmOverlay : MonoBehaviour
    {
        private SimulationController sim;
        private readonly Dictionary<string, LineRenderer> borders = new Dictionary<string, LineRenderer>();
        private readonly Dictionary<string, TextMesh> labels = new Dictionary<string, TextMesh>();
        private readonly Dictionary<string, ClothBanner> banners = new Dictionary<string, ClothBanner>();
        private readonly Dictionary<string, string> sigs = new Dictionary<string, string>();
        public bool visible = false;
        private Font font;
        private Material borderMat;
        private float syncT;

        public void Setup(SimulationController sim, Transform parent)
        {
            this.sim = sim;
            transform.SetParent(parent, false);
            borderMat = MaterialFactory.Unlit(new Color(1f, 1f, 1f, 0.85f), true);
            try { font = Resources.GetBuiltinResource<Font>("LegacyRuntime.ttf"); } catch { font = null; }
            if (font == null) { try { font = Resources.GetBuiltinResource<Font>("Arial.ttf"); } catch { font = null; } }
            for (int i = 0; i < sim.holdings.Count; i++) BuildHoldingMarker(sim.holdings[i]);
            Sync(true);
        }

        private void BuildHoldingMarker(Holding h)
        {
            List<Vector2> poly = VoronoiCell(h, sim.holdings, SimMath.WorldLimit);
            GameObject borderGo = new GameObject("Border_" + h.id);
            borderGo.transform.SetParent(transform, false);
            LineRenderer lr = borderGo.AddComponent<LineRenderer>();
            lr.positionCount = poly.Count;
            lr.loop = true;
            lr.widthMultiplier = 0.42f;
            lr.material = borderMat;
            lr.useWorldSpace = true;
            lr.shadowCastingMode = UnityEngine.Rendering.ShadowCastingMode.Off;
            lr.receiveShadows = false;
            Color col = BorderColor(h);
            lr.startColor = col; lr.endColor = col;
            for (int i = 0; i < poly.Count; i++)
            {
                float x = poly[i].x, z = poly[i].y;
                lr.SetPosition(i, new Vector3(x, SimMath.GroundHeight(x, z) + 0.16f, z));
            }
            borders[h.id] = lr;

            // banner pole
            float gy = SimMath.GroundHeight(h.x, h.z);
            MeshKit kit = new MeshKit();
            Material poleMat = MaterialFactory.Pbr(new Color(0.13f, 0.1f, 0.07f), 0.15f, 0f);
            Material capMat = MaterialFactory.Pbr(new Color(0.3f, 0.29f, 0.27f), 0.5f, 0.6f);
            kit.Cylinder(poleMat, Vector3.zero, 0.065f, 0.095f, 3.8f, 6);
            kit.Cone(capMat, new Vector3(0f, 3.78f, 0f), 0.11f, 0.55f, 5);
            GameObject root = kit.Build(transform, "HoldingPole_" + h.id, new Vector3(h.x, gy, h.z), Quaternion.Euler(0f, (h.x * 7f + h.z * 3f) % 360f, 0f));
            Color tint, dark;
            int style = HeraldryFor(h, out tint, out dark);
            ClothBanner banner = ClothBanner.Create(root.transform, new Vector3(0.08f, 3.72f, 0f), new Vector3(0f, 0f, 0f), 1.05f, 1.9f, tint, dark, style, false, h.IsUnclaimed ? 0.42f : 0.12f);
            banner.tatterRate = 0.0009f;
            banners[h.id] = banner;

            if (font != null)
            {
                GameObject labelGo = new GameObject("Label_" + h.id);
                labelGo.transform.SetParent(transform, false);
                labelGo.transform.position = new Vector3(h.x, gy + 4.7f, h.z);
                TextMesh tm = labelGo.AddComponent<TextMesh>();
                tm.font = font;
                tm.fontSize = 38;
                tm.characterSize = 0.085f;
                tm.anchor = TextAnchor.MiddleCenter;
                tm.alignment = TextAlignment.Center;
                tm.color = BorderColor(h);
                tm.text = LabelText(h);
                BillboardLabel bb = labelGo.AddComponent<BillboardLabel>();
                labels[h.id] = tm;
                labelGo.SetActive(visible);
            }
        }

        private int HeraldryFor(Holding h, out Color tint, out Color dark)
        {
            if (!string.IsNullOrEmpty(h.ownerClan) && sim.clanMap.ContainsKey(h.ownerClan))
            {
                Clan c = sim.clanMap[h.ownerClan];
                tint = c.tint; dark = c.dark;
                return c.id == "red" ? 0 : c.id == "ash" ? 1 : 2;
            }
            if (h.crownDomain || h.fealty == "crown") { tint = new Color(0.62f, 0.5f, 0.25f); dark = new Color(0.2f, 0.14f, 0.06f); return 2; }
            tint = new Color(0.28f, 0.33f, 0.27f); dark = new Color(0.11f, 0.13f, 0.11f);
            return (Mathf.Abs(h.id.GetHashCode()) % 3);
        }

        private Color BorderColor(Holding h)
        {
            if (h.IsUnclaimed) return new Color(0.56f, 0.63f, 0.54f, 0.8f);
            if (!string.IsNullOrEmpty(h.ownerClan) && sim.clanMap.ContainsKey(h.ownerClan)) return sim.clanMap[h.ownerClan].tint * 1.15f + new Color(0.05f, 0.05f, 0.05f, 0f);
            return new Color(0.78f, 0.63f, 0.36f, 0.9f);
        }

        private string StatusLabel(Holding h)
        {
            if (h.IsUnclaimed) return "Unclaimed";
            if (!string.IsNullOrEmpty(h.ownerClan))
            {
                Clan c = sim.clanMap[h.ownerClan];
                string status = h.crownDomain ? "Crown" : h.fealty == "rebellious" ? "Revolt" : h.fealty == "refusing" ? "Refusing" : h.charter ? "Chartered" : "Sworn";
                return c.name + " · " + status;
            }
            return "Crown domain";
        }

        private string LabelText(Holding h)
        {
            return h.name + "\n" + StatusLabel(h);
        }

        public void SetVisible(bool v)
        {
            visible = v;
            foreach (KeyValuePair<string, TextMesh> kv in labels)
            {
                if (kv.Value != null) kv.Value.gameObject.SetActive(v);
            }
            foreach (KeyValuePair<string, LineRenderer> kv in borders)
                if (kv.Value != null) kv.Value.enabled = v;
        }

        public void Sync() { Sync(false); }

        private void Sync(bool force)
        {
            syncT -= Time.deltaTime;
            if (!force && syncT > 0f) return;
            syncT = 0.5f;
            for (int i = 0; i < sim.holdings.Count; i++)
            {
                Holding h = sim.holdings[i];
                NeuralAgent lord = h.lordId >= 0 ? sim.FindAgentById(h.lordId) : null;
                string sig = (h.ownerClan ?? "") + "|" + (lord != null && !lord.dead ? lord.id.ToString() : "-") + "|" + h.fealty + "|" + (h.charter ? "1" : "0") + "|" + (h.crownDomain ? "1" : "0");
                string old;
                if (!force && sigs.TryGetValue(h.id, out old) && old == sig) continue;
                sigs[h.id] = sig;
                Color col = BorderColor(h);
                LineRenderer lr;
                if (borders.TryGetValue(h.id, out lr) && lr != null) { lr.startColor = col; lr.endColor = col; }
                TextMesh tm;
                if (labels.TryGetValue(h.id, out tm) && tm != null) { tm.color = col; tm.text = LabelText(h); }
                Color tint, dark;
                int style = HeraldryFor(h, out tint, out dark);
                ClothBanner cb;
                if (banners.TryGetValue(h.id, out cb) && cb != null) cb.SetHeraldry(tint, dark, style);
            }
        }

        // ------------------------------------------------------------------
        // Voronoi partition (same clipping algorithm as the web overlay)
        // ------------------------------------------------------------------
        private static List<Vector2> VoronoiCell(Holding hold, List<Holding> holdings, float half)
        {
            List<Vector2> poly = new List<Vector2>
            {
                new Vector2(-half, -half), new Vector2(half, -half), new Vector2(half, half), new Vector2(-half, half)
            };
            for (int i = 0; i < holdings.Count; i++)
            {
                Holding other = holdings[i];
                if (other == hold) continue;
                poly = Clip(poly, new Vector2(hold.x, hold.z), new Vector2(other.x, other.z));
                if (poly.Count == 0) break;
            }
            return poly;
        }

        private static List<Vector2> Clip(List<Vector2> poly, Vector2 a, Vector2 b)
        {
            List<Vector2> output = new List<Vector2>();
            if (poly.Count == 0) return output;
            float mx = (a.x + b.x) * 0.5f, mz = (a.y + b.y) * 0.5f;
            float nx = b.x - a.x, nz = b.y - a.y;
            for (int i = 0; i < poly.Count; i++)
            {
                Vector2 p = poly[i], q = poly[(i + 1) % poly.Count];
                float vp = (p.x - mx) * nx + (p.y - mz) * nz;
                float vq = (q.x - mx) * nx + (q.y - mz) * nz;
                if (vp <= 0f) output.Add(p);
                if ((vp <= 0f && vq > 0f) || (vp > 0f && vq <= 0f))
                {
                    float t = vp / (vp - vq);
                    output.Add(new Vector2(p.x + (q.x - p.x) * t, p.y + (q.y - p.y) * t));
                }
            }
            return output;
        }
    }
}
