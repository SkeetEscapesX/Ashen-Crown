using System;
using System.Collections.Generic;
using UnityEngine;
using UnityEngine.EventSystems;
using UnityEngine.UI;

namespace AshenCrown
{
    /// <summary>
    /// Runtime UI built entirely in code: top bar with clock, speed controls and panel
    /// toggles; Realm and Chronicle panels; selected-soul inspector with trait and wear
    /// readouts; divine hands bar with cooldowns; and important-event toasts.
    /// </summary>
    public class AshenUI : MonoBehaviour
    {
        private AshenGame game;
        private SimulationController sim;
        private DioramaCameraRig rig;
        private Font font;

        private Text clockText, seasonText, eraText, realmBody, chronicleBody, inspectorTitle, inspectorBody, toastTitle, toastText, hintText, placementText, holdingsOverlayText;
        private GameObject realmPanel, chroniclePanel, inspectorPanel, toastPanel;
        private RectTransform hpFill, hungerFill, coldFill, fearFill;
        private Text hpVal, hungerVal, coldVal, fearVal;
        private readonly Dictionary<DivinePower, Text> powerLabels = new Dictionary<DivinePower, Text>();
        private readonly Dictionary<int, GameObject> speedBtns = new Dictionary<int, GameObject>();
        private readonly List<GameObject> barsRoots = new List<GameObject>();
        private bool realmOpen, chronicleOpen;
        private int lastToastId = -1;
        private float toastTimer;
        private float hudTimer;
        private float hintTimer = 10f;

        private static readonly Color PanelCol = new Color(0.045f, 0.055f, 0.075f, 0.93f);
        private static readonly Color PanelLine = new Color(0.48f, 0.39f, 0.22f, 0.55f);
        private static readonly Color Gold = new Color(0.93f, 0.82f, 0.55f, 1f);
        private static readonly Color Bone = new Color(0.88f, 0.84f, 0.74f, 1f);
        private static readonly Color Dim = new Color(0.62f, 0.59f, 0.52f, 1f);
        private static readonly Color Blood = new Color(0.76f, 0.33f, 0.27f, 1f);
        private static readonly Color ColdBlue = new Color(0.55f, 0.72f, 0.88f, 1f);

        public void Setup(AshenGame game, SimulationController sim, DioramaCameraRig rig)
        {
            this.game = game;
            this.sim = sim;
            this.rig = rig;
            try { font = Resources.GetBuiltinResource<Font>("LegacyRuntime.ttf"); } catch { font = null; }
            if (font == null) { try { font = Resources.GetBuiltinResource<Font>("Arial.ttf"); } catch { font = null; } }
            if (EventSystem.current == null)
            {
                GameObject es = new GameObject("EventSystem");
                es.transform.SetParent(transform, false);
                es.AddComponent<EventSystem>();
                es.AddComponent<StandaloneInputModule>();
            }
            BuildCanvas();
        }

        private void BuildCanvas()
        {
            GameObject canvasGo = new GameObject("AshenCanvas");
            canvasGo.transform.SetParent(transform, false);
            Canvas canvas = canvasGo.AddComponent<Canvas>();
            canvas.renderMode = RenderMode.ScreenSpaceOverlay;
            canvas.sortingOrder = 100;
            CanvasScaler scaler = canvasGo.AddComponent<CanvasScaler>();
            scaler.uiScaleMode = CanvasScaler.ScaleMode.ScaleWithScreenSize;
            scaler.referenceResolution = new Vector2(1600f, 900f);
            scaler.matchWidthOrHeight = 0.5f;
            canvasGo.AddComponent<GraphicRaycaster>();
            Transform root = canvasGo.transform;

            // ---------------- Top bar ----------------
            GameObject brand = Panel(root, "Brand", new Vector2(0, 1), new Vector2(0, 1), new Vector2(0, 1), new Vector2(18, -16), new Vector2(250, 58));
            Text title = Label(brand.transform, "ASHEN CROWN", 22, Gold, TextAnchor.MiddleLeft);
            SetRect(title.rectTransform, new Vector2(0, 0.35f), new Vector2(1, 1), new Vector2(0, 0.5f), new Vector2(12, 0), new Vector2(-24, 0));
            title.fontStyle = FontStyle.Bold;
            Text sub = Label(brand.transform, "AUTONOMOUS MEDIEVAL LIFE", 10, Dim, TextAnchor.MiddleLeft);
            SetRect(sub.rectTransform, new Vector2(0, 0), new Vector2(1, 0.42f), new Vector2(0, 0.5f), new Vector2(12, 0), new Vector2(-24, 0));

            GameObject clockPanel = Panel(root, "Clock", new Vector2(0.5f, 1), new Vector2(0.5f, 1), new Vector2(0.5f, 1), new Vector2(0, -16), new Vector2(310, 58));
            seasonText = Label(clockPanel.transform, "Spring · Dawn", 16, Bone, TextAnchor.MiddleCenter);
            SetRect(seasonText.rectTransform, new Vector2(0, 0.45f), new Vector2(1, 1), new Vector2(0.5f, 0.5f), new Vector2(0, 0), new Vector2(0, 0));
            seasonText.fontStyle = FontStyle.Bold;
            clockText = Label(clockPanel.transform, "Year 1 · Day 1 · 08:00", 12, Dim, TextAnchor.MiddleCenter);
            SetRect(clockText.rectTransform, new Vector2(0, 0), new Vector2(1, 0.48f), new Vector2(0.5f, 0.5f), new Vector2(0, 0), new Vector2(0, 0));

            // speed buttons
            GameObject speedGroup = Panel(root, "SpeedGroup", new Vector2(0.5f, 1), new Vector2(0.5f, 1), new Vector2(0.5f, 1), new Vector2(160, -16), new Vector2(190, 58));
            string[] speedLabels = { "II", "1×", "2×", "4×" };
            int[] speedVals = { 0, 1, 2, 4 };
            for (int i = 0; i < 4; i++)
            {
                int sp = speedVals[i];
                GameObject b = MakeButton(speedGroup.transform, speedLabels[i], 14, new Vector2(-95 + i * 47, 0), new Vector2(44, 40), delegate { game.SetSpeed(sp); });
                speedBtns[sp] = b;
            }

            // top-right toggles
            string[] toggleNames = { "Realm", "Chronicle", "Map", "Cinematic" };
            for (int i = 0; i < toggleNames.Length; i++)
            {
                string name = toggleNames[i];
                GameObject b = MakeButton(root, name, 13, new Vector2(0, 0), new Vector2(104, 40), delegate { OnToggle(name); }, new Vector2(1, 1), new Vector2(1, 1), new Vector2(-18 - (toggleNames.Length - 1 - i) * 110, -26));
            }

            // ---------------- Realm panel ----------------
            realmPanel = Panel(root, "RealmPanel", new Vector2(0, 1), new Vector2(0, 1), new Vector2(0, 1), new Vector2(18, -86), new Vector2(390, 560));
            Text realmHead = Label(realmPanel.transform, "THE REALM", 14, Gold, TextAnchor.UpperLeft);
            SetRect(realmHead.rectTransform, new Vector2(0, 1), new Vector2(1, 1), new Vector2(0, 1), new Vector2(14, -10), new Vector2(-28, 24));
            realmHead.fontStyle = FontStyle.Bold;
            realmBody = Label(realmPanel.transform, "", 12, Bone, TextAnchor.UpperLeft);
            realmBody.supportRichText = true;
            SetRect(realmBody.rectTransform, new Vector2(0, 0), new Vector2(1, 1), new Vector2(0, 1), new Vector2(14, -40), new Vector2(-28, -52));
            realmBody.horizontalOverflow = HorizontalWrapMode.Wrap;
            realmBody.verticalOverflow = VerticalWrapMode.Truncate;

            // ---------------- Chronicle panel ----------------
            chroniclePanel = Panel(root, "ChroniclePanel", new Vector2(1, 1), new Vector2(1, 1), new Vector2(1, 1), new Vector2(-18, -86), new Vector2(370, 480));
            Text chronHead = Label(chroniclePanel.transform, "THE ROYAL CHRONICLE", 14, Gold, TextAnchor.UpperLeft);
            SetRect(chronHead.rectTransform, new Vector2(0, 1), new Vector2(1, 1), new Vector2(0, 1), new Vector2(14, -10), new Vector2(-28, 24));
            chronHead.fontStyle = FontStyle.Bold;
            chronicleBody = Label(chroniclePanel.transform, "", 11, Bone, TextAnchor.UpperLeft);
            chronicleBody.supportRichText = true;
            SetRect(chronicleBody.rectTransform, new Vector2(0, 0), new Vector2(1, 1), new Vector2(0, 1), new Vector2(14, -40), new Vector2(-28, -52));
            chronicleBody.horizontalOverflow = HorizontalWrapMode.Wrap;
            chronicleBody.verticalOverflow = VerticalWrapMode.Truncate;

            // ---------------- Inspector ----------------
            inspectorPanel = Panel(root, "Inspector", new Vector2(1, 0.5f), new Vector2(1, 0.5f), new Vector2(1, 0.5f), new Vector2(-18, -10), new Vector2(350, 390));
            inspectorTitle = Label(inspectorPanel.transform, "", 18, Gold, TextAnchor.UpperLeft);
            SetRect(inspectorTitle.rectTransform, new Vector2(0, 1), new Vector2(1, 1), new Vector2(0, 1), new Vector2(14, -12), new Vector2(-28, 32));
            inspectorTitle.fontStyle = FontStyle.Bold;
            inspectorBody = Label(inspectorPanel.transform, "", 12, Bone, TextAnchor.UpperLeft);
            inspectorBody.supportRichText = true;
            SetRect(inspectorBody.rectTransform, new Vector2(0, 0), new Vector2(1, 1), new Vector2(0, 1), new Vector2(14, -50), new Vector2(-28, -66));
            inspectorBody.horizontalOverflow = HorizontalWrapMode.Wrap;
            inspectorBody.verticalOverflow = VerticalWrapMode.Truncate;
            // vitality bars (agent selection)
            GameObject barsGo = new GameObject("VitalBars", typeof(RectTransform));
            barsGo.transform.SetParent(inspectorPanel.transform, false);
            RectTransform barsRt = (RectTransform)barsGo.transform;
            SetRect(barsRt, Vector2.zero, Vector2.one, new Vector2(0.5f, 0.5f), Vector2.zero, Vector2.zero);
            barsRoots.Add(barsGo);
            CreateBar(barsGo.transform, new Vector2(14, 160), "Vitality", new Color(0.62f, 0.78f, 0.5f), out hpFill, out hpVal);
            CreateBar(barsGo.transform, new Vector2(14, 132), "Hunger", new Color(0.82f, 0.62f, 0.36f), out hungerFill, out hungerVal);
            CreateBar(barsGo.transform, new Vector2(14, 104), "Cold", ColdBlue, out coldFill, out coldVal);
            CreateBar(barsGo.transform, new Vector2(14, 76), "Fear", new Color(0.78f, 0.35f, 0.32f), out fearFill, out fearVal);
            inspectorPanel.SetActive(false);

            // ---------------- Divine hands bar ----------------
            GameObject godbar = Panel(root, "DivineHands", new Vector2(0.5f, 0), new Vector2(0.5f, 0), new Vector2(0.5f, 0), new Vector2(0, 16), new Vector2(700, 62));
            DivinePower[] powers = { DivinePower.Plague, DivinePower.Drought, DivinePower.Bounty, DivinePower.Monolith, DivinePower.Smite };
            string[] pnames = { "Plague", "Drought", "Bounty", "Monolith", "Lightning" };
            for (int i = 0; i < powers.Length; i++)
            {
                DivinePower p = powers[i];
                GameObject b = MakeButton(godbar.transform, pnames[i], 14, new Vector2(-268 + i * 134, 0), new Vector2(126, 46), delegate { game.UsePower(p); });
                Text lbl = b.GetComponentInChildren<Text>();
                powerLabels[p] = lbl;
            }
            placementText = Label(root, "", 14, Gold, TextAnchor.MiddleCenter);
            SetRect(placementText.rectTransform, new Vector2(0.5f, 0), new Vector2(0.5f, 0), new Vector2(0.5f, 0), new Vector2(0, 86), new Vector2(600, 26));

            // ---------------- Toast ----------------
            toastPanel = Panel(root, "Toast", new Vector2(0.5f, 1), new Vector2(0.5f, 1), new Vector2(0.5f, 1), new Vector2(0, -92), new Vector2(520, 86));
            toastTitle = Label(toastPanel.transform, "", 17, Gold, TextAnchor.MiddleCenter);
            toastTitle.fontStyle = FontStyle.Bold;
            SetRect(toastTitle.rectTransform, new Vector2(0, 0.45f), new Vector2(1, 1), new Vector2(0.5f, 0.5f), new Vector2(0, -2), new Vector2(-28, -8));
            toastText = Label(toastPanel.transform, "", 12, Bone, TextAnchor.UpperCenter);
            SetRect(toastText.rectTransform, new Vector2(0, 0), new Vector2(1, 0.56f), new Vector2(0.5f, 0.5f), new Vector2(0, 0), new Vector2(-30, -6));
            toastText.horizontalOverflow = HorizontalWrapMode.Wrap;
            toastPanel.SetActive(false);

            // ---------------- Hint ----------------
            hintText = Label(root, "Drag to pan · Right-drag to orbit · Wheel / pinch to zoom · Click a soul or holding · Space pauses", 11, Dim, TextAnchor.MiddleCenter);
            SetRect(hintText.rectTransform, new Vector2(0.5f, 0), new Vector2(0.5f, 0), new Vector2(0.5f, 0), new Vector2(0, 118), new Vector2(900, 22));

            eraText = Label(realmPanel.transform, "", 12, Dim, TextAnchor.UpperLeft);
            eraText.gameObject.SetActive(false);
            holdingsOverlayText = eraText;
            realmPanel.SetActive(false);
            chroniclePanel.SetActive(false);
        }

        private GameObject Panel(Transform parent, string name, Vector2 anchorMin, Vector2 anchorMax, Vector2 pivot, Vector2 pos, Vector2 size)
        {
            GameObject go = new GameObject(name, typeof(RectTransform), typeof(Image));
            go.transform.SetParent(parent, false);
            RectTransform rt = (RectTransform)go.transform;
            rt.anchorMin = anchorMin; rt.anchorMax = anchorMax; rt.pivot = pivot;
            rt.anchoredPosition = pos; rt.sizeDelta = size;
            Image img = go.GetComponent<Image>();
            img.color = PanelCol;
            img.raycastTarget = true;
            // thin gold outline
            Outline outline = go.AddComponent<Outline>();
            outline.effectColor = PanelLine;
            outline.effectDistance = new Vector2(1f, -1f);
            return go;
        }

        private Text Label(Transform parent, string text, int size, Color color, TextAnchor align)
        {
            GameObject go = new GameObject("Text", typeof(RectTransform), typeof(Text));
            go.transform.SetParent(parent, false);
            Text t = go.GetComponent<Text>();
            t.font = font;
            t.fontSize = size;
            t.color = color;
            t.alignment = align;
            t.text = text;
            t.raycastTarget = false;
            t.resizeTextForBestFit = false;
            return t;
        }

        private static void SetRect(RectTransform rt, Vector2 aMin, Vector2 aMax, Vector2 pivot, Vector2 pos, Vector2 size)
        {
            rt.anchorMin = aMin; rt.anchorMax = aMax; rt.pivot = pivot;
            rt.anchoredPosition = pos; rt.sizeDelta = size;
        }

        private GameObject MakeButton(Transform parent, string text, int fontSize, Vector2 anchoredPos, Vector2 size, UnityEngine.Events.UnityAction onClick,
            Vector2? anchor = null, Vector2? pivot = null, Vector2? preferPos = null)
        {
            GameObject go = new GameObject("Btn_" + text, typeof(RectTransform), typeof(Image), typeof(Button));
            go.transform.SetParent(parent, false);
            RectTransform rt = (RectTransform)go.transform;
            Vector2 a = anchor ?? new Vector2(0.5f, 0.5f);
            rt.anchorMin = a; rt.anchorMax = a; rt.pivot = pivot ?? new Vector2(0.5f, 0.5f);
            rt.anchoredPosition = preferPos ?? anchoredPos;
            rt.sizeDelta = size;
            Image img = go.GetComponent<Image>();
            img.color = new Color(0.09f, 0.11f, 0.15f, 0.95f);
            Button btn = go.GetComponent<Button>();
            ColorBlock cb = btn.colors;
            cb.normalColor = Color.white;
            cb.highlightedColor = new Color(1.25f, 1.18f, 1.0f, 1f);
            cb.pressedColor = new Color(0.8f, 0.75f, 0.6f, 1f);
            cb.selectedColor = Color.white;
            cb.colorMultiplier = 1f;
            btn.colors = cb;
            btn.targetGraphic = img;
            btn.onClick.AddListener(onClick);
            Text lbl = Label(go.transform, text, fontSize, Bone, TextAnchor.MiddleCenter);
            SetRect(lbl.rectTransform, Vector2.zero, Vector2.one, new Vector2(0.5f, 0.5f), Vector2.zero, Vector2.zero);
            lbl.fontStyle = FontStyle.Bold;
            lbl.raycastTarget = false;
            return go;
        }

        private void CreateBar(Transform parent, Vector2 pos, string label, Color color, out RectTransform fill, out Text val)
        {
            Text lbl = Label(parent, label, 11, Dim, TextAnchor.MiddleLeft);
            SetRect(lbl.rectTransform, new Vector2(0, 0), new Vector2(0, 0), new Vector2(0, 0.5f), new Vector2(14, pos.y), new Vector2(76, 18));
            GameObject bg = new GameObject("BarBg", typeof(RectTransform), typeof(Image));
            bg.transform.SetParent(parent, false);
            RectTransform bgRt = (RectTransform)bg.transform;
            SetRect(bgRt, new Vector2(0, 0), new Vector2(0, 0), new Vector2(0, 0.5f), new Vector2(94, pos.y), new Vector2(190, 10));
            bg.GetComponent<Image>().color = new Color(1f, 1f, 1f, 0.1f);
            GameObject fl = new GameObject("Fill", typeof(RectTransform), typeof(Image));
            fl.transform.SetParent(bg.transform, false);
            fill = (RectTransform)fl.transform;
            fill.anchorMin = Vector2.zero; fill.anchorMax = new Vector2(1, 1); fill.pivot = new Vector2(0, 0.5f);
            fill.offsetMin = Vector2.zero; fill.offsetMax = Vector2.zero;
            Image fi = fl.GetComponent<Image>();
            fi.color = color;
            val = Label(parent, "", 11, Bone, TextAnchor.MiddleLeft);
            SetRect(val.rectTransform, new Vector2(0, 0), new Vector2(0, 0), new Vector2(0, 0.5f), new Vector2(292, pos.y), new Vector2(50, 18));
        }

        private void OnToggle(string name)
        {
            if (name == "Realm") { realmOpen = !realmOpen; realmPanel.SetActive(realmOpen); }
            else if (name == "Chronicle") { chronicleOpen = !chronicleOpen; chroniclePanel.SetActive(chronicleOpen); }
            else if (name == "Map") { game.ToggleRealmOverlay(); }
            else if (name == "Cinematic") { rig.SetCinematic(!rig.cinematic); }
        }

        public void ShowToast(EventEntry ev)
        {
            if (ev == null) return;
            lastToastId = ev.id;
            toastTimer = 6.5f;
            toastPanel.SetActive(true);
            toastTitle.text = ev.title;
            toastText.text = ev.text;
        }

        public void UpdateHud(float dt)
        {
            if (sim == null) return;
            if (hintTimer > 0f)
            {
                hintTimer -= dt;
                if (hintTimer <= 0f) hintText.text = "";
            }
            if (toastTimer > 0f)
            {
                toastTimer -= dt;
                if (toastTimer <= 0f) toastPanel.SetActive(false);
            }
            if (sim.lastImportantEvent != null && sim.lastImportantEvent.id != lastToastId)
                ShowToast(sim.lastImportantEvent);
            if (placementText != null)
                placementText.text = game.PlacementHint;

            hudTimer -= dt;
            if (hudTimer > 0f) return;
            hudTimer = 0.25f;

            // clock
            seasonText.text = sim.GetWeatherLabel() + (game.Speed == 0 ? " · PAUSED" : "");
            int hh = Mathf.FloorToInt(sim.hour), mm = Mathf.FloorToInt((sim.hour - hh) * 60f);
            clockText.text = "Year " + sim.year + " · Day " + sim.day + " · " + hh.ToString("00") + ":" + mm.ToString("00");
            foreach (KeyValuePair<int, GameObject> kv in speedBtns)
            {
                Image img = kv.Value.GetComponent<Image>();
                bool active = kv.Key == game.Speed;
                img.color = active ? new Color(0.48f, 0.38f, 0.18f, 0.95f) : new Color(0.09f, 0.11f, 0.15f, 0.95f);
                Text lbl = kv.Value.GetComponentInChildren<Text>();
                if (lbl != null) lbl.color = active ? Gold : Bone;
            }

            // divine hand cooldown text
            foreach (KeyValuePair<DivinePower, Text> kv in powerLabels)
            {
                string key = kv.Key == DivinePower.Plague ? "plague" : kv.Key == DivinePower.Drought ? "drought" : kv.Key == DivinePower.Bounty ? "bounty" : kv.Key == DivinePower.Monolith ? "monolith" : "smite";
                float cd = sim.GetCooldown(key);
                string baseName = kv.Key == DivinePower.Plague ? "Plague" : kv.Key == DivinePower.Drought ? "Drought" : kv.Key == DivinePower.Bounty ? "Bounty" : kv.Key == DivinePower.Monolith ? "Monolith" : "Lightning";
                kv.Value.text = cd > 0.05f ? baseName + " " + Mathf.CeilToInt(cd) : baseName;
            }

            if (realmOpen) UpdateRealmPanel();
            if (chronicleOpen) UpdateChroniclePanel();
            UpdateInspector();
        }

        private void UpdateRealmPanel()
        {
            System.Text.StringBuilder sb = new System.Text.StringBuilder(1024);
            sb.Append("<color=#ecd08c>").Append(sim.eraName).Append("</color>\n");
            sb.Append("High Crown: <color=#f0d9a0>").Append(sim.LiegeName()).Append("</color>\n");
            sb.Append("Treasury: <color=#f0d9a0>").Append(Mathf.RoundToInt(sim.treasury)).Append(" coin</color>\n");
            sb.Append("Stores: ").Append(Mathf.RoundToInt(sim.stockGrain)).Append(" grain · ").Append(Mathf.RoundToInt(sim.stockWood)).Append(" wood · ")
              .Append(Mathf.RoundToInt(sim.stockStone)).Append(" stone · ").Append(Mathf.RoundToInt(sim.stockIron)).Append(" iron\n\n");
            for (int i = 0; i < 3; i++)
            {
                Clan c = sim.clans[i];
                if (c == null) continue;
                string hex = ColorUtility.ToHtmlStringRGB(c.tint);
                string leader = sim.GetLeaderName(c.id);
                int f = 0;
                for (int j = i + 1; j < 3; j++) if (sim.feuds.Contains(sim.FeudsKey(c.id, sim.clans[j].id))) f++;
                sb.Append("<color=#").Append(hex).Append(">■</color> <color=#f0e6d2><b>").Append(c.name).Append("</b></color> — ").Append(leader).Append("\n");
                sb.Append("   souls ").Append(c.pop).Append(" · grain ").Append(Mathf.RoundToInt(c.food)).Append(" · works ").Append(c.structures).Append(f > 0 ? " · <color=#d45848>feuding</color>\n" : "\n");
            }
            int owned = 0, unclaimed = 0, chartered = 0;
            for (int i = 0; i < sim.holdings.Count; i++)
            {
                Holding h = sim.holdings[i];
                if (h.IsUnclaimed) unclaimed++;
                else owned++;
                if (h.charter) chartered++;
            }
            sb.Append("\nHoldings: <color=#f0d9a0>").Append(owned).Append(" held · ").Append(unclaimed).Append(" unclaimed · ").Append(chartered).Append(" chartered</color>\n");
            int shown = 0;
            for (int i = 0; i < sim.holdings.Count && shown < 6; i++)
            {
                Holding h = sim.holdings[i];
                if (h.IsUnclaimed || string.IsNullOrEmpty(h.ownerClan)) continue;
                Clan oc;
                if (!sim.clanMap.TryGetValue(h.ownerClan, out oc)) continue;
                if (oc.id != sim.rulerClan) continue;
                sb.Append(" · ").Append(h.name).Append(h.charter ? " (chartered)" : "").Append(" — wealth ").Append(Mathf.RoundToInt(h.wealth)).Append("\n");
                shown++;
            }
            sb.Append("\nSouls: ").Append(sim.aliveCount).Append(" · animals ").Append(sim.animals.Count).Append(" · structures ").Append(sim.structures.Count).Append("\n");
            sb.Append("Truce of Years: ").Append(sim.IsTruceOfYears() ? "holds" : "ended");
            realmBody.text = sb.ToString();
        }

        private void UpdateChroniclePanel()
        {
            System.Text.StringBuilder sb = new System.Text.StringBuilder(1024);
            int start = Mathf.Max(0, sim.events.Count - 9);
            for (int i = sim.events.Count - 1; i >= start; i--)
            {
                EventEntry e = sim.events[i];
                sb.Append("<color=#8a816d>").Append(e.season).Append(" · Y").Append(e.year).Append(" D").Append(e.day).Append("</color>\n");
                sb.Append("<color=#ecd08c><b>").Append(e.title).Append("</b></color>\n");
                string text = e.text;
                if (text.Length > 150) text = text.Substring(0, 147) + "…";
                sb.Append(text).Append("\n\n");
            }
            chronicleBody.text = sb.ToString();
        }

        private void UpdateInspector()
        {
            NeuralAgent a = game.SelectedAgent;
            Structure s = game.SelectedStructure;
            Holding h = game.SelectedHolding;
            bool any = a != null || s != null || h != null;
            if (inspectorPanel.activeSelf != any) inspectorPanel.SetActive(any);
            if (!any) return;
            bool isAgent = a != null;
            for (int i = 0; i < barsRoots.Count; i++) barsRoots[i].SetActive(isAgent);
            if (isAgent)
            {
                Clan c = sim.clanMap.ContainsKey(a.clan) ? sim.clanMap[a.clan] : null;
                string hex = c != null ? ColorUtility.ToHtmlStringRGB(c.tint) : "aaaaaa";
                inspectorTitle.text = a.name;
                System.Text.StringBuilder sb = new System.Text.StringBuilder(512);
                sb.Append("<color=#").Append(hex).Append(">").Append(c != null ? c.name : a.clan).Append("</color> · ").Append(a.female ? "woman" : "man").Append(" · age ").Append(Mathf.FloorToInt(a.age)).Append("\n");
                sb.Append("Action: <color=#f0d9a0>").Append(ActionLabel(a.action)).Append("</color>\n");
                sb.Append("Coping trait: <color=#f0d9a0>").Append(TraitName(a.copingTrait)).Append("</color>\n");
                sb.Append("Role: ").Append(a.isLeader ? "Chief · " : "").Append(a.isGuard ? "Household Guard · " : "").Append(a.royalTroop ? ("Crown " + (a.unitType ?? "soldier") + " · ") : "").Append(a.warbandId > 0 ? "Warrior · " : "").Append(a.IsChild ? "Child" : "Free soul").Append("\n");
                sb.Append("Health ").Append(Mathf.RoundToInt(a.health)).Append(" · Hunger ").Append(Mathf.RoundToInt(a.hunger)).Append(" · Cold ").Append(Mathf.RoundToInt(a.cold)).Append("\n");
                sb.Append("Kills ").Append(a.kills).Append(" · Scars ").Append(a.scars).Append(" · Children ").Append(a.childrenCount).Append("\n");
                sb.Append("Weapon: ").Append(string.IsNullOrEmpty(a.weapon) ? "none" : a.weapon).Append(a.cloak ? " · cloak" : "").Append(a.armor > 0 ? " · armor" : "").Append("\n");
                sb.Append("Mud ").Append(Mathf.RoundToInt(a.wearMud * 100)).Append("% · Blood ").Append(Mathf.RoundToInt(a.wearBlood * 100)).Append("% · Gray hair ").Append(Mathf.RoundToInt(a.hairGray * 100)).Append("%\n");
                sb.Append("Gen: ").Append(a.generation).Append(" · Brain age ").Append(a.brain.age).Append("\n");
                sb.Append("Food ").Append(a.food.ToString("0.0")).Append(" · Wood ").Append(a.wood.ToString("0.0")).Append(" · Stone ").Append(a.stone.ToString("0.0")).Append(" · Iron ").Append(a.iron.ToString("0.0")).Append(" · Hide ").Append(a.hide.ToString("0.0"));
                inspectorBody.text = sb.ToString();
                inspectorBody.rectTransform.offsetMin = new Vector2(14, 200);
                SetFill(hpFill, hpVal, a.health / Mathf.Max(1f, a.maxHealth));
                SetFill(hungerFill, hungerVal, a.hunger / 100f);
                SetFill(coldFill, coldVal, a.cold / 100f);
                SetFill(fearFill, fearVal, a.fear / 100f);
            }
            else if (s != null)
            {
                inspectorTitle.text = StructureTitle(s.type);
                System.Text.StringBuilder sb = new System.Text.StringBuilder(256);
                Clan c = sim.clanMap.ContainsKey(s.clan) ? sim.clanMap[s.clan] : null;
                sb.Append("Clan: <color=#f0d9a0>").Append(c != null ? c.name : (s.royal ? "The Crown" : s.neutral ? "Neutral" : s.clan)).Append("</color>\n");
                if (s.holdId != null && sim.holdingMap.ContainsKey(s.holdId))
                {
                    Holding oh = sim.holdingMap[s.holdId];
                    sb.Append("Holding: ").Append(oh.name).Append("\n");
                }
                sb.Append(s.built ? "State: Completed" : ("State: Under construction " + Mathf.RoundToInt(s.progress * 100) + "%")).Append("\n");
                if (s.royal) sb.Append("Crown works · level ").Append(s.level).Append("\n");
                sb.Append("Position: ").Append(Mathf.RoundToInt(s.x)).Append(", ").Append(Mathf.RoundToInt(s.z));
                inspectorBody.text = sb.ToString();
                inspectorBody.rectTransform.offsetMin = new Vector2(14, 14);
            }
            else if (h != null)
            {
                inspectorTitle.text = h.name;
                System.Text.StringBuilder sb = new System.Text.StringBuilder(256);
                sb.Append("Kind: ").Append(h.kind == "seat" ? "Seat" : h.kind == "town" ? "Town" : "Wild land").Append("\n");
                if (h.IsUnclaimed) sb.Append("Status: <color=#a9b8a2>Unclaimed open land</color>\n");
                else
                {
                    Clan c = h.ownerClan != null && sim.clanMap.ContainsKey(h.ownerClan) ? sim.clanMap[h.ownerClan] : null;
                    NeuralAgent lord = h.lordId >= 0 ? sim.FindAgentById(h.lordId) : null;
                    sb.Append("Owner: <color=#f0d9a0>").Append(c != null ? c.name : "Crown").Append("</color>\n");
                    sb.Append("Lord: ").Append(lord != null ? lord.name : "none").Append("\n");
                    sb.Append("Oath: ").Append(h.fealty).Append(h.charter ? " · chartered" : "").Append("\n");
                    sb.Append("Wealth ").Append(Mathf.RoundToInt(h.wealth)).Append(" · Garrison ").Append(h.garrison).Append(" · Loyalty ").Append(Mathf.RoundToInt(h.loyalty)).Append("\n");
                }
                inspectorBody.text = sb.ToString();
                inspectorBody.rectTransform.offsetMin = new Vector2(14, 14);
            }
        }

        private void SetFill(RectTransform fill, Text val, float v)
        {
            v = Mathf.Clamp01(v);
            fill.anchorMax = new Vector2(v, 1f);
            val.text = Mathf.RoundToInt(v * 100f) + "%";
        }

        private string TraitName(CopingTrait t)
        {
            switch (t) { case CopingTrait.Flagellant: return "Flagellant"; case CopingTrait.Paranoid: return "Paranoid"; case CopingTrait.Reclusive: return "Reclusive"; case CopingTrait.Berserk: return "Berserk"; default: return "Steady"; }
        }

        private string ActionLabel(ActionKind a)
        {
            switch (a)
            {
                case ActionKind.Forage: return "Foraging";
                case ActionKind.Gather: return "Gathering";
                case ActionKind.Rest: return "Resting";
                case ActionKind.Socialize: return "Socialising";
                case ActionKind.Build: return "Building";
                case ActionKind.Craft: return "Crafting";
                case ActionKind.Attack: return "Fighting";
                case ActionKind.Flee: return "Fleeing";
                case ActionKind.Tend: return "On watch / marching";
                default: return "Idle";
            }
        }

        private string StructureTitle(string type)
        {
            switch (type)
            {
                case "campfire": return "Hearth Fire";
                case "market": return "Market Stall";
                case "workshop": return "Workshop";
                case "farm": return "Farmstead";
                case "corral": return "Corral";
                case "kiln": return "Clay Kiln";
                case "forge": return "Forge";
                case "wall": return "Palisade";
                case "shrine": return "Shrine";
                case "keep": return "Stone Keep";
                case "bridge": return "River Bridge";
                case "frontier_market": return "Frontier Market";
                case "stone_circle": return "Neutral Stone Circle";
                default: return type;
            }
        }
    }
}
