using System;
using System.Collections.Generic;
using System.Text;
using UnityEngine;

namespace AshenCrown
{
    /// <summary>
    /// The living valley. Deterministic fixed-tick (15 Hz) simulation ported from the
    /// Ashen Crown web simulation. Rendering, UI and cameras only read from this class.
    /// </summary>
    public partial class SimulationController
    {
        public const float FixedDt = 1f / 15f;
        public const int FixedHz = 15;

        // ------------------------------------------------------------------
        // World definitions
        // ------------------------------------------------------------------
        public static readonly Dictionary<string, StructureInfo> StructureDefs = BuildStructureDefs();
        public static readonly List<TechDef> TechDefs = BuildTechDefs();
        public static readonly string[] TechOrder =
        {
            "fire", "tools", "masonry", "pottery", "farming", "hunting", "husbandry",
            "law", "faith", "smelting", "forging", "warband"
        };
        public static readonly Dictionary<string, RoyalBuildingDef> RoyalBuildings = BuildRoyalBuildings();
        public static readonly Dictionary<string, RoyalUnitDef> RoyalUnits = BuildRoyalUnits();
        public static readonly string[] NameFirst =
        {
            "Aldric", "Bryn", "Edda", "Gorm", "Hilda", "Ivar", "Mira", "Osric", "Runa", "Torsten", "Ysolde", "Wulfric",
            "Ansel", "Bera", "Cedric", "Dagna", "Eirik", "Freya", "Gareth", "Hedda", "Leofric", "Morwen", "Njal", "Orla",
            "Piers", "Quenna", "Rurik", "Sigrid", "Tobin", "Ulla", "Viggo", "Wyn", "Aelfric", "Brunhild", "Cuthbert", "Dagny",
            "Edmund", "Fenna", "Godric", "Hrefna", "Ingmar", "Jorunn", "Ketil", "Linnet", "Merek", "Nesta", "Odo", "Pavia",
            "Ragna", "Snorri", "Thea", "Ulric", "Verity", "Wendel", "Yara", "Aeden", "Bodil", "Cnut", "Dagmar", "Ewan",
            "Frida", "Gunnar", "Halldora", "Jorund", "Kara", "Lothar", "Maren", "Nori", "Osk", "Sven", "Thora", "Ulf",
            "Vera", "Wystan"
        };
        public static readonly string[] NameEpithet =
        {
            "the Quick", "the Grey", "the Wolf", "the Unbowed", "the Ashen", "the Elder", "the Far-Walked", "the Keen",
            "the Quiet", "the Forge-Scarred", "the Star-Called", "the Heavy-Handed", "the Raven-Eyed", "the Hearth-Keeper"
        };
        private static readonly float[] RunestoneDefs = { -46f, 34f, 52f, 22f, 10f, -50f, -16f, 4f };
        private static readonly string[] HoldingBaseIds = { "emberhold", "dunmoor", "cinderfell", "stoneford", "frostmere", "mistwood" };
        private static readonly string[] HoldingBaseNames = { "Emberhold", "Dunmoor", "Cinderfell", "Stoneford", "Frostmere", "Mistwood" };
        private static readonly string[] HoldingBaseKinds = { "seat", "town", "seat", "town", "seat", "town" };
        private static readonly string[] HoldingBaseClans = { "red", "red", "ash", "ash", "stag", "stag" };
        private static readonly float[] HoldingBaseX = { -58f, -76f, 64f, 82f, 6f, 22f };
        private static readonly float[] HoldingBaseZ = { 46f, 28f, 10f, 20f, -64f, -80f };
        private static readonly string[] UnclaimedHoldingNames =
        {
            "Ashford", "Briarwood", "Coldharbour", "Duskmere", "Eastwatch", "Fenmarsh", "Grimhollow", "Hawkridge",
            "Ironbrook", "Kingsmere", "Larkfield", "Moorland", "Northgate", "Oakenshaw", "Ravenscar", "Sablewood",
            "Thornhill", "Westwatch", "Wolfden", "Yarrowfield", "Bleakwater", "Highmoor", "Stonehaven", "Willowford",
            "Crossroads", "Redgate", "Dunhollow", "Elderfen"
        };

        // ------------------------------------------------------------------
        // Public simulation state (read by renderers and UI)
        // ------------------------------------------------------------------
        public Mulberry32 rand;
        public float time;
        public float totalTime;
        public int day = 1;
        public int year = 1;
        public int yearBase = 0;
        public int seasonIndex;
        public string season = "Spring";
        public float hour = 8f;
        public float dayFactor = 1f;
        public float nightFactor;
        public float snowCover;
        public bool frozen;
        public float temperature = 13f;

        public bool raining;
        public float precip;
        public float precipTarget;
        public float wet;
        public float mud;
        public float droughtT;
        public float bountyT;
        public float wind = 1f;
        public float weatherTimer;

        public readonly List<Clan> clans = new List<Clan>();
        public readonly Dictionary<string, Clan> clanMap = new Dictionary<string, Clan>();
        public readonly List<NeuralAgent> agents = new List<NeuralAgent>();
        public readonly List<ResourceNode> resources = new List<ResourceNode>();
        public readonly List<ResourceNode> runestones = new List<ResourceNode>();
        public readonly List<Structure> structures = new List<Structure>();
        public readonly List<Holding> holdings = new List<Holding>();
        public readonly Dictionary<string, Holding> holdingMap = new Dictionary<string, Holding>();
        public readonly List<Animal> animals = new List<Animal>();
        public readonly List<Warband> warbands = new List<Warband>();
        public readonly List<EventEntry> events = new List<EventEntry>();
        public readonly HashSet<string> knows = new HashSet<string>();
        public readonly HashSet<string> feuds = new HashSet<string>();
        public readonly Dictionary<string, float> feudUntil = new Dictionary<string, float>();
        public readonly Dictionary<string, float> cooldowns = new Dictionary<string, float>();
        private readonly HashSet<string> milestones = new HashSet<string>();
        private readonly HashSet<string> usedNames = new HashSet<string>();
        private readonly List<NeuralAgent> agentsScratch = new List<NeuralAgent>(128);

        public float treasury = 190f;
        public float stockGrain = 72f, stockWood = 78f, stockStone = 60f, stockIron = 26f;
        public float stockGrainCap = 380f, stockWoodCap = 380f, stockStoneCap = 300f, stockIronCap = 240f;
        public string rulerClan = "stag";
        public int rulerId = -1;

        public int nextAgentId = 1;
        public int structureId = 1;
        public int animalId = 1;
        public int warbandSeq = 0;
        public int eventId = 0;

        public EventEntry lastImportantEvent;
        public int lastImportantEventId = -1;
        public int eventSerial;

        // Divine power feedback for the renderer
        public float flashX, flashZ, flashTime = -999f;
        public int flashSerial;

        public int aliveCount;
        public int era;
        public string eraName = "Hearths & Furrows";

        private float crownAutoT;
        private float crownWorksT;
        private float crownTrainT;
        private string crownTrainingUnit;
        private float autoFeudsT;
        private float warbandCheckT;
        private float warMusterT;
        private float lastFamineLog = -999f;
        private float lastDeathLog = -999f;
        private float lastWeatherChange;
        private float envUpdateT;

        // ------------------------------------------------------------------
        // Definition builders
        // ------------------------------------------------------------------
        private static void AddStruct(Dictionary<string, StructureInfo> d, string type, string name, float radius,
            float wood, float stone, float iron, float clay, string[] req, string title, string text,
            float warm = 0f, bool lights = false, bool neutral = false)
        {
            d[type] = new StructureInfo
            {
                type = type, name = name, radius = radius, needWood = wood, needStone = stone, needIron = iron, needClay = clay,
                req = req, title = title, text = text, warm = warm, lights = lights, neutral = neutral
            };
        }

        private static Dictionary<string, StructureInfo> BuildStructureDefs()
        {
            Dictionary<string, StructureInfo> d = new Dictionary<string, StructureInfo>();
            AddStruct(d, "campfire", "campfire", 1.8f, 2f, 1f, 0f, 0f, new[] { "fire" }, "A Hearth is Built", "The first clan fire crackles inside its ring of stones.", 7f, true);
            AddStruct(d, "market", "market stall", 2.3f, 3f, 1f, 0f, 0f, new string[0], "A Market Stall Rises", "A timber counter under a patched awning, where grain, iron and hides change hands.");
            AddStruct(d, "workshop", "workshop", 2.6f, 4f, 2f, 0f, 0f, new[] { "tools" }, "A Roof Against the Sky", "A lean-to workbench rises: timber posts, a hide awning, and a stone anvil-to-be.");
            AddStruct(d, "farm", "farm", 2.5f, 2f, 1f, 0f, 0f, new[] { "farming" }, "The First Furrow", "Wooden furrows are cut beside the river and the first grain is pressed into wet earth.");
            AddStruct(d, "corral", "corral", 3.0f, 5f, 1f, 0f, 0f, new[] { "husbandry" }, "A Corral Is Raised", "Woven hurdles and a stone trough enclose a muddy pen.");
            AddStruct(d, "kiln", "kiln", 2.2f, 1f, 4f, 0f, 2f, new[] { "pottery" }, "Smoke Rises from the Kiln", "A clay dome is stacked over hot coals. It will bake clay, then iron.", 0f, true);
            AddStruct(d, "forge", "forge", 2.5f, 1f, 3f, 2f, 0f, new[] { "forging" }, "The First Forge", "Iron glows on the anvil while sparks scatter into the dark.", 0f, true);
            AddStruct(d, "wall", "palisade", 2.9f, 2f, 4f, 0f, 0f, new[] { "masonry" }, "A Wall is Raised", "Sharpened stakes and rough stone bite into the earth to guard the clan.");
            AddStruct(d, "shrine", "shrine", 2.4f, 1f, 3f, 0f, 0f, new[] { "faith" }, "A Shrine of Standing Stones", "A ring of stones and a pole of offerings face the old runes.", 4f, true);
            AddStruct(d, "keep", "stone keep", 3.4f, 4f, 8f, 2f, 0f, new[] { "masonry", "forging", "faith" }, "A Stone Keep Stands", "Mortared stone rises above the palisade, with arrow slits and a banner on its crown.", 8f, true);
            AddStruct(d, "bridge", "river bridge", 4.6f, 0f, 0f, 0f, 0f, new string[0], "The River Bridge", "A timber bridge crosses the central river, linking the western and eastern paths.", 0f, false, true);
            AddStruct(d, "frontier_market", "frontier market", 3.6f, 0f, 0f, 0f, 0f, new string[0], "The Frontier Market", "Neutral ground beside the crossing, where clans may barter surplus flint and timber.", 0f, false, true);
            AddStruct(d, "stone_circle", "neutral stone circle", 4.4f, 0f, 0f, 0f, 0f, new string[0], "The Neutral Stone Circle", "Older than the clans, the central standing stones belong to no banner.", 0f, false, true);
            return d;
        }

        private static void AddTech(List<TechDef> list, string id, string name, int era, float reward, string requires, string context,
            float wood, float stone, float iron, float clay, float hide, string title, string text)
        {
            list.Add(new TechDef
            {
                id = id, name = name, era = era, reward = reward,
                requires = string.IsNullOrEmpty(requires) ? new string[0] : requires.Split(','),
                context = context, needWood = wood, needStone = stone, needIron = iron, needClay = clay, needHide = hide,
                title = title, text = text
            });
        }

        private static List<TechDef> BuildTechDefs()
        {
            List<TechDef> l = new List<TechDef>();
            AddTech(l, "fire", "First Flame", 1, 58f, "", "any", 2f, 2f, 0f, 0f, 0f, "The First Flame", "Sparks leapt between struck stones and caught a nest of dry grass. For the first time the dark has an answer.");
            AddTech(l, "tools", "Flint & Timber", 2, 44f, "fire", "any", 2f, 2f, 0f, 0f, 0f, "Flint & Timber", "A sharpened edge bound to a shaft. Hands become longer, and the forest begins to feed the hands that shape it.");
            AddTech(l, "masonry", "Dry-stone Building", 2, 50f, "tools", "any", 0f, 3f, 0f, 0f, 0f, "The Dry-stone Wall", "Stones lock together without mortar, and a wall rises where the wind used to pass.");
            AddTech(l, "pottery", "Fired Clay", 3, 52f, "fire", "fire", 1f, 0f, 0f, 2f, 0f, "Smoke from the Clay Dome", "River clay baked hard beside the embers. A kiln is possible now, and with it a hotter flame.");
            AddTech(l, "farming", "The First Furrow", 3, 64f, "tools", "river", 2f, 0f, 0f, 0f, 0f, "The First Furrow", "Spilled grain sprouted where the river dampened it. Someone noticed, and turned it into a furrow and a promise.");
            AddTech(l, "hunting", "Hidecraft", 3, 50f, "tools", "any", 0f, 0f, 0f, 0f, 1f, "The First Hide Cloak", "A flint edge strips a pelt into a cloak. Winter is still cruel, but no longer certain.");
            AddTech(l, "husbandry", "Animal Husbandry", 3, 76f, "farming,hunting", "social", 0f, 0f, 0f, 0f, 2f, "The Herd Is Tamed", "Halters of braided hide and a pen of woven hurdles. Wild boars and young oxen are driven in and fed by hand.");
            AddTech(l, "law", "The Blood Law", 3, 48f, "fire", "social", 0f, 0f, 0f, 0f, 0f, "The First Law", "Beside the fire, a chief speaks the rules aloud: what belongs to the hand, the clan, and the dead.");
            AddTech(l, "faith", "Rites of the Standing Stones", 3, 55f, "fire", "stone", 0f, 0f, 0f, 0f, 0f, "The Standing Stones Listen", "A circle of dancers stamps the earth beside an old rune-carved stone. Lightning, harvest, death — all need a name.");
            AddTech(l, "smelting", "Iron Smelting", 4, 86f, "pottery,masonry", "kiln", 2f, 0f, 3f, 0f, 0f, "Iron from the Kiln", "Red ore buried in charcoal glows and drips a bright, heavy bead. The age of stone begins to bend.");
            AddTech(l, "forging", "Forged Blades", 4, 108f, "smelting", "kiln", 2f, 0f, 2f, 0f, 0f, "First Iron Blade Forged", "Hammer rings on stone. A blade is born from a red ingot, and every neighbour measures the smith with new eyes.");
            AddTech(l, "warband", "The Warband", 5, 72f, "forging,farming", "social", 0f, 0f, 0f, 0f, 0f, "The Warband Musters", "Shields are painted in the clan colour. The young are called by name, and plans are whispered for the next dry moon.");
            return l;
        }

        private static Dictionary<string, RoyalBuildingDef> BuildRoyalBuildings()
        {
            Dictionary<string, RoyalBuildingDef> d = new Dictionary<string, RoyalBuildingDef>();
            d["farm"] = new RoyalBuildingDef { id = "farm", type = "farm", name = "Farmstead", desc = "Tilled earth, grain rows and a scarecrow.", coinCost = 22f, woodCost = 16f, stoneCost = 4f, time = 14f, produceGrain = 0.065f, storagePerLevel = 20f };
            d["workshop"] = new RoyalBuildingDef { id = "workshop", type = "workshop", name = "Timberworks", desc = "A timber yard and bench.", coinCost = 26f, woodCost = 12f, stoneCost = 8f, time = 16f, produceWood = 0.06f, storagePerLevel = 20f };
            d["market"] = new RoyalBuildingDef { id = "market", type = "market", name = "Crown Market", desc = "A chartered stall under the royal banner.", coinCost = 30f, woodCost = 20f, stoneCost = 8f, time = 18f, tradePerSec = 0.055f, tollPerSec = 0.02f, storagePerLevel = 5f };
            d["forge"] = new RoyalBuildingDef { id = "forge", type = "forge", name = "Royal Forge", desc = "Charcoal, an anvil and patient smiths.", coinCost = 34f, woodCost = 12f, stoneCost = 16f, ironCost = 2f, time = 20f, produceIron = 0.03f, storagePerLevel = 15f };
            d["keep"] = new RoyalBuildingDef { id = "keep", type = "keep", name = "Royal Keep", desc = "Stone walls, a watch-fire and room for the Crown’s stores.", coinCost = 85f, woodCost = 30f, stoneCost = 55f, ironCost = 16f, time = 40f, storagePerLevel = 14f };
            return d;
        }

        private static Dictionary<string, RoyalUnitDef> BuildRoyalUnits()
        {
            Dictionary<string, RoyalUnitDef> d = new Dictionary<string, RoyalUnitDef>();
            d["levy"] = new RoyalUnitDef { id = "levy", name = "Levy Spearman", role = "Levy", coinCost = 12f, grainCost = 10f, woodCost = 3f, ironCost = 1f, time = 8f, weapon = "spear", armor = 0f, health = 100f };
            d["archer"] = new RoyalUnitDef { id = "archer", name = "Archer", role = "Archer", coinCost = 18f, grainCost = 8f, woodCost = 7f, ironCost = 2f, time = 11f, weapon = "bow", armor = 0f, health = 90f };
            d["knight"] = new RoyalUnitDef { id = "knight", name = "Knight", role = "Knight", coinCost = 42f, grainCost = 16f, woodCost = 4f, ironCost = 10f, time = 20f, weapon = "sword", armor = 1f, health = 140f, cloak = true };
            return d;
        }

        // ------------------------------------------------------------------
        // Boot
        // ------------------------------------------------------------------
        public void Initialize(int seed = 1379)
        {
            rand = new Mulberry32(seed);
            time = 0f; totalTime = 0f; day = 1; year = 1; yearBase = 34; hour = 8f;
            seasonIndex = 0; season = "Spring"; snowCover = 0f; frozen = false; precip = 0f; precipTarget = 0f;
            wet = 0f; mud = 0f; droughtT = 0f; bountyT = 0f; wind = 1f; weatherTimer = 8f; lastWeatherChange = 0f;
            raining = false; eventId = 0; eventSerial = 0; lastImportantEvent = null; lastImportantEventId = -1;
            nextAgentId = 1; structureId = 1; animalId = 1; warbandSeq = 0;
            treasury = 190f; stockGrain = 72f; stockWood = 78f; stockStone = 60f; stockIron = 26f;
            crownAutoT = 0f; crownWorksT = 5f; crownTrainT = 0f; crownTrainingUnit = null;
            autoFeudsT = 2f; warbandCheckT = 2f; warMusterT = 0f; flashTime = -999f;
            agents.Clear(); clans.Clear(); clanMap.Clear(); resources.Clear(); runestones.Clear(); structures.Clear();
            holdings.Clear(); holdingMap.Clear(); animals.Clear(); warbands.Clear(); events.Clear();
            knows.Clear(); feuds.Clear(); feudUntil.Clear(); cooldowns.Clear(); milestones.Clear(); usedNames.Clear();

            SetupClans();
            BuildResources();
            SpawnInitialClans();
            SetupHoldings();
            SetupNeutralFrontier();
            SetupEraStart();
            UpdateCalendar(0f);
            RebuildAliveCount();
            Log("The Age of Hearths", "The first hearths have become villages. Farmsteads, workshops, shrines and walls stand around each camp, and the high seat watches the valley with wary eyes.", "world", true);
            Log("The Valley Is Divided", holdings.Count + " holdings are marked across the valley — six are held by the three clans, while the rest lie open and unclaimed. Any house strong enough may claim the open land.", "politics", false);
        }

        private void SetupClans()
        {
            AddClan("red", "Red Hand", "south-west plains", "#a8443a", "#5b241f", -58f, 46f, false);
            AddClan("ash", "Ash Ravens", "eastern timber", "#5f7287", "#2d3948", 64f, 10f, false);
            AddClan("stag", "Pale Stags", "northern crags", "#c2a368", "#65512f", 6f, -64f, false);
            AddClan("outlaw", "Outlaws", "south-east wilds", "#3c3542", "#1c1822", 54f, 58f, true);
        }

        private void AddClan(string id, string name, string heartland, string tintHex, string darkHex, float cx, float cz, bool hidden)
        {
            Clan c = new Clan
            {
                id = id, name = name, heartland = heartland, tint = SimMath.Hex(tintHex), dark = SimMath.Hex(darkHex),
                center = new Vector2(cx, cz), hidden = hidden, nextWarAt = 0f
            };
            clans.Add(c);
            clanMap[id] = c;
        }

        // ------------------------------------------------------------------
        // World generation
        // ------------------------------------------------------------------
        private void AddResource(string kind, float x, float z, float amount, float regrow)
        {
            x = SimMath.Clamp(x, -SimMath.WorldLimit, SimMath.WorldLimit);
            z = SimMath.Clamp(z, -SimMath.WorldLimit, SimMath.WorldLimit);
            ResourceNode n = new ResourceNode
            {
                id = resources.Count + 1, kind = kind, x = x, z = z, y = SimMath.GroundHeight(x, z),
                amount = amount, max = amount, alive = true, regrow = regrow, respawn = 0f,
                phase = rand.NextFloat() * 6.28f, scale = 0.8f + rand.NextFloat() * 0.55f
            };
            resources.Add(n);
        }

        private bool OkLand(float x, float z, float riverGap)
        {
            return (x * x + z * z) < (SimMath.WorldLimit - 1.5f) * (SimMath.WorldLimit - 1.5f)
                && SimMath.HeightAt(x, z) > 0.42f && Mathf.Abs(x - SimMath.RiverX(z)) > riverGap;
        }

        private void ClusterResources(string kind, float cx, float cz, float minR, float maxR, int nodes, float amount, float regrow, float gap)
        {
            int placed = 0, tries = 0;
            while (placed < nodes && tries++ < nodes * 18)
            {
                float a = rand.NextFloat() * 6.28f;
                float rad = minR + Mathf.Sqrt(rand.NextFloat()) * (maxR - minR);
                float x = cx + Mathf.Cos(a) * rad, z = cz + Mathf.Sin(a) * rad;
                if (!OkLand(x, z, gap) || SimMath.HeightAt(x, z) < 0.42f) continue;
                AddResource(kind, x, z, amount + rand.NextFloat() * 3f, regrow);
                placed++;
            }
        }

        private void BuildResources()
        {
            resources.Clear();
            runestones.Clear();
            for (int ci = 0; ci < 3; ci++)
            {
                Clan c = clans[ci];
                float cx = c.center.x, cz = c.center.y;
                int groveCount = c.id == "ash" ? 9 : 7;
                for (int i = 0; i < groveCount; i++)
                {
                    float a = (i / (float)groveCount) * Mathf.PI * 2f + rand.NextFloat() * 0.6f;
                    float rad = 9f + rand.NextFloat() * 22f;
                    ClusterResources("tree", cx + Mathf.Cos(a) * rad, cz + Mathf.Sin(a) * rad, 1.2f, 5.8f, 8 + rand.RangeInt(0, 4), 9f, 52f, 3.1f);
                }
                for (int i = 0; i < 10; i++)
                {
                    float a = rand.NextFloat() * 6.28f, rad = 24f + rand.NextFloat() * 30f;
                    float x = cx + Mathf.Cos(a) * rad, z = cz + Mathf.Sin(a) * rad;
                    if (OkLand(x, z, 3.4f)) AddResource("tree", x, z, 8f + rand.NextFloat() * 3f, 52f);
                }
                string foodKind = c.id == "red" ? "grain" : "berry";
                for (int i = 0; i < 6; i++)
                {
                    float a = (i / 6f) * Mathf.PI * 2f + rand.NextFloat() * 0.8f;
                    float rad = 7f + rand.NextFloat() * 21f;
                    ClusterResources(foodKind, cx + Mathf.Cos(a) * rad, cz + Mathf.Sin(a) * rad, 0f, 2.6f, 2 + rand.RangeInt(0, 2), 10f, foodKind == "grain" ? 26f : 24f, 3.2f);
                }
                for (int i = 0; i < 3; i++)
                {
                    float a = rand.NextFloat() * 6.28f, rad = 8f + rand.NextFloat() * 20f;
                    ClusterResources("berry", cx + Mathf.Cos(a) * rad, cz + Mathf.Sin(a) * rad, 0f, 2.4f, 2, 10f, 24f, 3.2f);
                }
                for (int i = 0; i < 5; i++)
                {
                    float a = rand.NextFloat() * 6.28f, rad = 5f + rand.NextFloat() * 10f;
                    float x = cx + Mathf.Cos(a) * rad, z = cz + Mathf.Sin(a) * rad;
                    if (OkLand(x, z, 2.4f)) AddResource("stone", x, z, 8f + rand.NextFloat() * 2f, 92f);
                }
            }
            for (int i = 0; i < 90; i++)
            {
                float x = (rand.NextFloat() - 0.5f) * SimMath.WorldLimit * 1.8f;
                float z = (rand.NextFloat() - 0.5f) * SimMath.WorldLimit * 1.8f;
                if (OkLand(x, z, 3.4f)) AddResource("tree", x, z, 8f + rand.NextFloat() * 3f, 52f);
            }
            for (int i = 0; i < 34; i++)
            {
                float x = (rand.NextFloat() - 0.5f) * SimMath.WorldLimit * 1.8f;
                float z = (rand.NextFloat() - 0.5f) * SimMath.WorldLimit * 1.8f;
                if (OkLand(x, z, 3.1f)) AddResource(rand.NextFloat() < 0.55f ? "berry" : "grain", x, z, 10f + rand.NextFloat() * 3f, 25f);
            }
            for (int zz = -96; zz <= 96; zz += 12)
            {
                for (int side = -1; side <= 1; side += 2)
                {
                    if (rand.NextFloat() < 0.24f) continue;
                    float x = SimMath.RiverX(zz) + side * (3.3f + rand.NextFloat() * 0.8f), z = zz + (rand.NextFloat() - 0.5f) * 4f;
                    if (Mathf.Sqrt(x * x + z * z) < SimMath.WorldLimit - 2f && SimMath.HeightAt(x, z) > 0.15f)
                        AddResource("clay", x, z, 7f + rand.NextFloat() * 2f, 74f);
                }
            }
            for (int i = 0; i < 14; i++)
            {
                float a = rand.NextFloat() * 6.28f, rad = rand.NextFloat() * 18f;
                float x = SimMath.NorthernCrags.x + Mathf.Cos(a) * rad, z = SimMath.NorthernCrags.y + Mathf.Sin(a) * rad;
                if (OkLand(x, z, 3.2f) && SimMath.HeightAt(x, z) > 0.55f) AddResource("stone", x, z, 10f + rand.NextFloat() * 3f, 92f);
            }
            for (int i = 0; i < 11; i++)
            {
                float a = rand.NextFloat() * 6.28f, rad = rand.NextFloat() * 15f;
                float x = SimMath.NorthernCrags.x + Mathf.Cos(a) * rad, z = SimMath.NorthernCrags.y + Mathf.Sin(a) * rad;
                if (OkLand(x, z, 3.2f) && SimMath.HeightAt(x, z) > 0.62f) AddResource("iron", x, z, 7f + rand.NextFloat() * 2f, 170f);
            }
            float[] ironSpots = { 56f, 10f, 50f, -18f, 70f, 24f, -12f, -50f, 24f, -54f };
            for (int i = 0; i < ironSpots.Length; i += 2)
                if (OkLand(ironSpots[i], ironSpots[i + 1], 3.2f)) AddResource("iron", ironSpots[i], ironSpots[i + 1], 6f + rand.NextFloat() * 2f, 170f);
            for (int i = 0; i < 8; i++)
            {
                float a = rand.NextFloat() * 6.28f, rad = 12f + rand.NextFloat() * 34f;
                float x = -58f + Mathf.Cos(a) * rad, z = 46f + Mathf.Sin(a) * rad;
                if (OkLand(x, z, 3.2f)) AddResource(rand.NextFloat() < 0.6f ? "grain" : "berry", x, z, 9f + rand.NextFloat() * 3f, 26f);
            }
            for (int i = 0; i < RunestoneDefs.Length; i += 2)
            {
                ResourceNode rn = new ResourceNode
                {
                    id = resources.Count + 1, kind = "runestone", x = RunestoneDefs[i], z = RunestoneDefs[i + 1],
                    y = SimMath.GroundHeight(RunestoneDefs[i], RunestoneDefs[i + 1]), amount = 9999f, max = 9999f, alive = true,
                    phase = i * 1.05f, scale = 1f
                };
                resources.Add(rn);
                runestones.Add(rn);
            }
            animals.Clear();
            for (int i = 0; i < 26; i++) SpawnAnimal(0f, 0f, 10f, SimMath.WorldLimit - 18f, true);
            for (int ci = 0; ci < 3; ci++)
                for (int i = 0; i < 5; i++) SpawnAnimal(clans[ci].center.x, clans[ci].center.y, 14f, 38f, false);
        }

        private void SpawnAnimal(float cx, float cz, float minR, float maxR, bool anywhere)
        {
            float x = 0f, z = 0f;
            for (int tries = 0; tries < 40; tries++)
            {
                float a = rand.NextFloat() * 6.28f;
                float rad = minR + rand.NextFloat() * (maxR - minR);
                if (anywhere) { x = Mathf.Cos(a) * rad; z = Mathf.Sin(a) * rad; }
                else { x = cx + Mathf.Cos(a) * rad; z = cz + Mathf.Sin(a) * rad; }
                if (Mathf.Sqrt(x * x + z * z) <= SimMath.WorldLimit - 1f && SimMath.HeightAt(x, z) > 0.45f && !SimMath.IsWater(x, z) && Mathf.Abs(x - SimMath.RiverX(z)) > 3.4f) break;
            }
            float roll = rand.NextFloat();
            string kind = roll < 0.46f ? "boar" : roll < 0.78f ? "deer" : "ox";
            float hp = kind == "ox" ? 78f : kind == "boar" ? 42f : 30f;
            Animal an = new Animal
            {
                id = animalId++, kind = kind, x = x, z = z, y = SimMath.GroundHeight(x, z),
                facing = rand.NextFloat() * 6.28f, health = hp, maxHealth = hp, alive = true,
                speed = kind == "ox" ? 0.95f : kind == "boar" ? 1.08f : 1.3f,
                timer = 0f, target = new Vector2(x, z), phase = rand.NextFloat() * 6f, respawn = 0f,
                hide = kind == "ox" ? 3f : 2f
            };
            animals.Add(an);
        }

        private string FreshName(bool female)
        {
            for (int tries = 0; tries < 120; tries++)
            {
                string first = NameFirst[rand.RangeInt(0, NameFirst.Length)];
                if (!usedNames.Contains(first)) { usedNames.Add(first); return first; }
                string name = first + " " + NameEpithet[rand.RangeInt(0, NameEpithet.Length)];
                if (!usedNames.Contains(name)) { usedNames.Add(name); return name; }
            }
            string fallback = "Wanderer " + usedNames.Count;
            usedNames.Add(fallback);
            return fallback;
        }

        private NeuralAgent CreateAgent(string clanId, float x, float z, bool female, float age, float hunger, float food, int gen = 1)
        {
            Clan clan = clanMap[clanId];
            NeuralAgent a = new NeuralAgent();
            a.id = nextAgentId++;
            a.clan = clanId;
            a.female = female;
            a.age = age;
            a.hunger = hunger;
            a.food = food;
            a.generation = gen;
            a.isFounder = gen <= 1;
            a.name = FreshName(female);
            a.genome = Genome.RandomGenome(rand);
            a.brain = new AgentBrain();
            a.lifespan = 68f + a.genome.longevity * 28f + rand.NextFloat() * 8f;
            a.health = 100f; a.maxHealth = 100f;
            a.cold = 6f + rand.NextFloat() * 10f;
            a.stamina = 82f + rand.NextFloat() * 18f;
            a.dominance = 20f + a.genome.dominance * 42f + rand.NextFloat() * 8f;
            a.greed = 20f + a.genome.greed * 45f + rand.NextFloat() * 8f;
            a.loyalty = 25f + a.genome.loyalty * 45f + rand.NextFloat() * 8f;
            a.thinkTimer = rand.NextFloat() * 0.7f;
            a.actionTimer = rand.NextFloat() * 0.8f;
            a.action = ActionKind.Idle;
            a.explore = 0.22f;
            a.phase = rand.NextFloat() * 6.28f;
            a.x = SimMath.Clamp(x, -SimMath.WorldLimit, SimMath.WorldLimit);
            a.z = SimMath.Clamp(z, -SimMath.WorldLimit, SimMath.WorldLimit);
            a.y = SimMath.GroundHeight(a.x, a.z);
            a.facing = rand.NextFloat() * 6.28f;
            a.patrolAngle = rand.NextFloat() * 6.28f;
            a.wearUpdateTimer = rand.NextFloat() * 2f;
            // initial neural biases tinted by inherited temperament
            for (int i = 0; i < a.brain.b1.Length; i++) a.brain.b1[i] += (a.genome.aggression - 0.5f) * 0.18f + (a.genome.curiosity - 0.5f) * 0.1f;
            for (int i = 0; i < a.brain.b3.Length; i++) a.brain.b3[i] += (a.genome.sociability - 0.5f) * 0.12f;
            agents.Add(a);
            return a;
        }

        private void SpawnInitialClans()
        {
            for (int ci = 0; ci < 3; ci++)
            {
                Clan clan = clans[ci];
                for (int i = 0; i < SimMath.StartPopPerClan; i++)
                {
                    bool female = i % 2 == 0;
                    float age = i >= 10 ? 8f + rand.NextFloat() * 3f : 15f + rand.NextFloat() * 8f;
                    float ang = rand.NextFloat() * 6.28f, rad = 1.2f + rand.NextFloat() * 3.1f;
                    float x = clan.center.x + Mathf.Cos(ang) * rad, z = clan.center.y + Mathf.Sin(ang) * rad;
                    if (SimMath.IsWater(x, z)) x += 4f * Mathf.Sign(x - SimMath.RiverX(z));
                    NeuralAgent a = CreateAgent(clan.id, x, z, female, age, 18f + rand.NextFloat() * 25f, 1.5f + rand.NextFloat() * 2f);
                    if (i == 0)
                    {
                        a.isLeader = true;
                        clan.leaderId = a.id;
                    }
                }
                // Two grim household guards patrol every chief's hall from the start.
                for (int g = 0; g < 2; g++)
                {
                    float ang = rand.NextFloat() * 6.28f;
                    NeuralAgent guard = CreateAgent(clan.id, clan.center.x + Mathf.Cos(ang) * 3.5f, clan.center.y + Mathf.Sin(ang) * 3.5f, g == 0, 20f + rand.NextFloat() * 8f, 15f, 2.5f);
                    guard.isGuard = true;
                    guard.weapon = g == 0 ? "spear" : "axe";
                    guard.loyalty = 80f;
                    guard.maxHealth = 120f; guard.health = 120f;
                    guard.armor = 0.25f;
                }
            }
            Clan stag = clanMap["stag"];
            rulerClan = "stag";
            rulerId = stag.leaderId;
            aliveCount = agents.Count;
        }

        // ------------------------------------------------------------------
        // Holdings
        // ------------------------------------------------------------------
        private void SetupHoldings()
        {
            holdings.Clear(); holdingMap.Clear();
            for (int i = 0; i < HoldingBaseIds.Length; i++)
            {
                Holding h = new Holding
                {
                    id = HoldingBaseIds[i], name = HoldingBaseNames[i], kind = HoldingBaseKinds[i],
                    x = HoldingBaseX[i], z = HoldingBaseZ[i], ownerClan = HoldingBaseClans[i],
                    fealty = "sworn", charter = false, taxRate = 1f,
                    loyalty = 52f + rand.NextFloat() * 10f,
                    ambition = 22f + rand.NextFloat() * 14f,
                    wealth = 9f + rand.NextFloat() * 7f,
                    garrison = HoldingBaseIds[i] == "stoneford" ? 3 : 2,
                    lordSince = 0f, lastRoyalAt = 0f, nextTaxAt = 22f + rand.NextFloat() * 10f
                };
                Clan c = clanMap[h.ownerClan];
                NeuralAgent lord = h.kind == "seat" ? FindAgentById(c.leaderId) : PickHoldingLord(c, h);
                h.lordId = lord != null ? lord.id : -1;
                if (lord == null) h.fealty = "vacant";
                holdings.Add(h);
                holdingMap[h.id] = h;
            }
            // Open wild holdings, exactly as on the web map.
            Mulberry32 rng = new Mulberry32(90210);
            float[] slotX = new float[32];
            float[] slotZ = new float[32];
            int slotCount = 0;
            const float spacing = 40f;
            for (int gx = -2; gx <= 2; gx++)
            {
                for (int gz = -2; gz <= 2; gz++)
                {
                    float bx = gx * spacing + (((gz & 1) != 0) ? spacing * 0.5f : 0f);
                    float bz = gz * spacing;
                    float x = bx + (rng.NextFloat() - 0.5f) * 12f;
                    float z = bz + (rng.NextFloat() - 0.5f) * 12f;
                    if (Mathf.Sqrt(x * x + z * z) > SimMath.WorldLimit - 10f) continue;
                    if (SimMath.HeightAt(x, z) < 0.5f || SimMath.IsWater(x, z)) continue;
                    bool nearBase = false;
                    for (int i = 0; i < holdings.Count; i++)
                        if (SimMath.Dist(holdings[i].x, holdings[i].z, x, z) < 20f) { nearBase = true; break; }
                    if (nearBase) continue;
                    bool nearSlot = false;
                    for (int s = 0; s < slotCount; s++)
                        if (SimMath.Dist(slotX[s], slotZ[s], x, z) < 26f) { nearSlot = true; break; }
                    if (nearSlot) continue;
                    slotX[slotCount] = x; slotZ[slotCount] = z; slotCount++;
                }
            }
            int nameIndex = 0;
            for (int s = 0; s < slotCount; s++)
            {
                string name = UnclaimedHoldingNames[nameIndex % UnclaimedHoldingNames.Length];
                nameIndex++;
                string id = name.ToLowerInvariant();
                Holding h = new Holding
                {
                    id = id, name = name, kind = "wild",
                    x = Mathf.Round(slotX[s] * 10f) / 10f, z = Mathf.Round(slotZ[s] * 10f) / 10f,
                    ownerClan = null, lordId = -1, fealty = "unclaimed", charter = false,
                    loyalty = 0f, ambition = 0f, wealth = 0f, garrison = 0, lastRoyalAt = 0f, lordSince = 0f
                };
                holdings.Add(h);
                holdingMap[h.id] = h;
            }
        }

        private NeuralAgent PickHoldingLord(Clan clan, Holding excludeHolding)
        {
            NeuralAgent best = null;
            float bestScore = -1f;
            for (int i = 0; i < agents.Count; i++)
            {
                NeuralAgent a = agents[i];
                if (a.dead || a.clan != clan.id || !a.IsAdult || a.isGuard || a.royalTroop) continue;
                if (excludeHolding != null && excludeHolding.lordId == a.id) continue;
                bool otherLord = false;
                for (int h = 0; h < holdings.Count; h++)
                    if (holdings[h].lordId == a.id) { otherLord = true; break; }
                float score = (otherLord ? -50f : 0f) + a.age + a.dominance * 0.4f + a.loyalty * 0.2f;
                if (score > bestScore) { bestScore = score; best = a; }
            }
            if (best == null)
            {
                for (int i = 0; i < agents.Count; i++)
                {
                    NeuralAgent a = agents[i];
                    if (!a.dead && a.clan == clan.id && a.IsAdult) { best = a; break; }
                }
            }
            return best;
        }

        private void SetupNeutralFrontier()
        {
            AddBuiltStructure("bridge", "neutral", SimMath.RiverCrossing.x, SimMath.RiverCrossing.y, null, true);
            AddBuiltStructure("frontier_market", "neutral", SimMath.FrontierMarketPos.x, SimMath.FrontierMarketPos.y, null, true);
            AddBuiltStructure("stone_circle", "neutral", SimMath.NeutralStoneCirclePos.x, SimMath.NeutralStoneCirclePos.y, null, true);
            for (int ci = 0; ci < 3; ci++)
            {
                Clan c = clans[ci];
                Vector2 spot = FindStructureSpot(c.center.x, c.center.y, "market", c.id, 5.6f, 8.5f, false, true);
                AddBuiltStructure("market", c.id, spot.x, spot.y, null, false);
            }
        }

        private Structure AddBuiltStructure(string type, string clan, float x, float z, string holdId, bool neutral)
        {
            Structure s = new Structure
            {
                id = structureId++, type = type, clan = clan, holdId = holdId,
                x = x, z = z, y = SimMath.GroundHeight(x, z),
                built = true, progress = 1f, version = 1, level = 1, neutral = neutral
            };
            structures.Add(s);
            return s;
        }

        private void SetupEraStart()
        {
            string[] techs = { "fire", "tools", "farming", "pottery", "masonry", "faith", "law", "hunting", "husbandry" };
            for (int i = 0; i < techs.Length; i++) knows.Add(techs[i]);
            string[] prebuild = { "campfire", "workshop", "farm", "wall", "shrine" };
            for (int ci = 0; ci < 3; ci++)
            {
                Clan c = clans[ci];
                string seatId = null;
                for (int h = 0; h < holdings.Count; h++)
                    if (holdings[h].kind == "seat" && holdings[h].ownerClan == c.id) { seatId = holdings[h].id; break; }
                for (int p = 0; p < prebuild.Length; p++)
                {
                    Vector2 spot = FindStructureSpot(c.center.x, c.center.y, prebuild[p], c.id, 5.4f, 20f, true, false);
                    if (spot.x != float.MinValue) AddBuiltStructure(prebuild[p], c.id, spot.x, spot.y, seatId, false);
                }
            }
            RecomputeEra();
        }

        // ------------------------------------------------------------------
        // Calendar & weather
        // ------------------------------------------------------------------
        public bool IsTruceOfYears()
        {
            return day >= 1 && day <= SimMath.TruceDays;
        }

        private void UpdateCalendar(float dt)
        {
            totalTime += dt;
            float yearLen = SimMath.SeasonLength * 4f;
            year = 1 + yearBase + Mathf.FloorToInt(time / (SimMath.DayLength * 12f));
            day = 1 + Mathf.FloorToInt(time / SimMath.DayLength);
            float seasonPos = totalTime % yearLen;
            seasonIndex = Mathf.FloorToInt(seasonPos / SimMath.SeasonLength) % 4;
            season = SimMath.Seasons[seasonIndex];
            float dayPos = (totalTime % SimMath.DayLength) / SimMath.DayLength;
            hour = dayPos * 24f;
            float dayF = SimMath.Smooth(5.4f, 7.8f, hour) * (1f - SimMath.Smooth(18.2f, 20.6f, hour));
            dayFactor = dayF;
            nightFactor = 1f - dayF;
            bool winter = seasonIndex == 3;
            float targetSnow = winter ? 1f : 0f;
            snowCover += (targetSnow - snowCover) * Mathf.Min(1f, dt * 0.22f);
            frozen = winter && snowCover > 0.42f;
            temperature = winter ? -6f + (1f - nightFactor) * 4f : seasonIndex == 2 ? 8f : seasonIndex == 1 ? 21f : 13f;
        }

        private void UpdateWeather(float dt)
        {
            droughtT = Mathf.Max(0f, droughtT - dt);
            bountyT = Mathf.Max(0f, bountyT - dt);
            weatherTimer -= dt;
            if (weatherTimer <= 0f)
            {
                weatherTimer = 16f + rand.NextFloat() * 26f;
                if (droughtT > 0f || frozen) precipTarget = 0f;
                else
                {
                    float[] bias = { 0.36f, 0.2f, 0.46f, 0.05f };
                    precipTarget = rand.NextFloat() < bias[seasonIndex] ? 0.45f + rand.NextFloat() * 0.5f : 0f;
                }
            }
            float target = droughtT > 0f ? 0f : SimMath.Clamp(precipTarget + (bountyT > 0f ? 0.18f : 0f), 0f, 1f);
            precip += (target - precip) * Mathf.Min(1f, dt * 0.35f);
            raining = precip > 0.08f && !frozen && seasonIndex != 3;
            wet = Mathf.MoveTowards(wet, raining ? 1f : (precip > 0.01f ? 0.6f : 0f), dt * 0.08f);
            mud = Mathf.MoveTowards(mud, wet > 0.35f ? Mathf.Min(1f, wet * 0.9f) : 0f, dt * 0.04f);
            wind = 0.7f + Mathf.Sin(totalTime * 0.13f) * 0.35f + precip * 0.8f;
        }

        public string GetWeatherLabel()
        {
            if (frozen) return "Winter · Frozen";
            if (raining) return season + " · Rain";
            if (snowCover > 0.35f) return season + " · Snow";
            if (droughtT > 0f) return season + " · Drought";
            if (bountyT > 0f) return season + " · Bounty";
            if (nightFactor > 0.6f) return season + " · Night";
            if (hour < 9f) return season + " · Dawn";
            if (hour < 17f) return season + " · Day";
            return season + " · Dusk";
        }

        private void RecomputeEra()
        {
            int maxEra = 0;
            for (int i = 0; i < TechDefs.Count; i++)
                if (knows.Contains(TechDefs[i].id) && TechDefs[i].era > maxEra) maxEra = TechDefs[i].era;
            era = Mathf.Clamp(maxEra, 0, 5);
            eraName = SimMath.EraNames[era];
        }

        // ------------------------------------------------------------------
        // Fixed tick loop (15 Hz, driven by renderer-independent accumulator)
        // ------------------------------------------------------------------
        private float accumulator;
        public int fixedTickCount;

        /// <summary>Advance simulation by renderDt * speed using fixed 15 Hz steps.</summary>
        public void Advance(float renderDt, int speed)
        {
            if (speed <= 0) return;
            accumulator += renderDt * speed;
            int steps = 0;
            while (accumulator >= FixedDt && steps < 12)
            {
                StepFixed(FixedDt);
                accumulator -= FixedDt;
                steps++;
            }
            if (accumulator > FixedDt * 4f) accumulator = FixedDt * 4f;
        }

        /// <summary>One deterministic 15 Hz simulation tick.</summary>
        public void StepFixed(float dt)
        {
            fixedTickCount++;
            time += dt;
            UpdateCalendar(dt);
            UpdateWeather(dt);
            for (int i = 0; i < 5; i++)
            {
                string key = i == 0 ? "plague" : i == 1 ? "drought" : i == 2 ? "bounty" : i == 3 ? "monolith" : "smite";
                if (cooldowns.TryGetValue(key, out float cd) && cd > 0f) cooldowns[key] = Mathf.Max(0f, cd - dt);
            }
            UpdateResources(dt);
            UpdateAnimals(dt);
            UpdateAgents(dt);
            UpdateClansAndStructures(dt);
            UpdateHoldingsAndCrown(dt);
            UpdateFeudsAndWarbands(dt);
            UpdatePlague(dt);
            UpdateEvents(dt);
            RebuildAliveCount();
        }

        public void RebuildAliveCount()
        {
            int n = 0;
            for (int i = 0; i < agents.Count; i++) if (!agents[i].dead) n++;
            aliveCount = n;
            for (int c = 0; c < clans.Count; c++) { clans[c].pop = 0; clans[c].food = 0f; clans[c].structures = 0; }
            for (int i = 0; i < agents.Count; i++)
            {
                NeuralAgent a = agents[i];
                if (a.dead) continue;
                Clan cl;
                if (clanMap.TryGetValue(a.clan, out cl)) { cl.pop++; cl.food += a.food; }
            }
            for (int i = 0; i < structures.Count; i++)
            {
                Structure s = structures[i];
                if (!s.built || s.neutral) continue;
                Clan cl;
                if (clanMap.TryGetValue(s.clan, out cl)) cl.structures++;
            }
        }

        // ------------------------------------------------------------------
        // Events
        // ------------------------------------------------------------------
        public EventEntry Log(string title, string text, string type = "note", bool important = false)
        {
            EventEntry e = new EventEntry
            {
                id = ++eventId, title = title, text = text, type = type, important = important,
                time = time, day = day, year = year, season = season
            };
            events.Add(e);
            if (events.Count > 220) events.RemoveAt(0);
            eventSerial++;
            if (important) { lastImportantEvent = e; lastImportantEventId = e.id; }
            return e;
        }

        private bool First(string key)
        {
            if (milestones.Contains(key)) return false;
            milestones.Add(key);
            return true;
        }

        public NeuralAgent FindAgentById(int id)
        {
            if (id < 0) return null;
            for (int i = 0; i < agents.Count; i++) if (agents[i].id == id) return agents[i];
            return null;
        }

        public int GetLeaderId(string clanId)
        {
            Clan c;
            if (clanId != null && clanMap.TryGetValue(clanId, out c)) return c.leaderId;
            return -1;
        }

        public string GetLeaderName(string clanId)
        {
            if (clanId == null) return "";
            Clan c;
            if (!clanMap.TryGetValue(clanId, out c)) return "";
            NeuralAgent l = FindAgentById(c.leaderId);
            return l != null && !l.dead ? l.name : "No chief";
        }

        // ------------------------------------------------------------------
        // Resource regrowth & animals
        // ------------------------------------------------------------------
        private void UpdateResources(float dt)
        {
            float growth = bountyT > 0f ? 1.8f : droughtT > 0f ? 0.32f : 1f;
            float winterFactor = seasonIndex == 3 ? 0.3f : seasonIndex == 2 ? 0.85f : 1f;
            for (int i = 0; i < resources.Count; i++)
            {
                ResourceNode n = resources[i];
                if (n.kind == "runestone" || n.kind == "monolith") continue;
                if (!n.alive)
                {
                    if (n.regrow > 0f)
                    {
                        n.respawn -= dt * growth * ((n.kind == "berry" || n.kind == "grain") ? winterFactor : 0.5f);
                        if (n.respawn <= 0f && !frozen) { n.alive = true; n.amount = n.max; n.respawn = 0f; }
                    }
                }
                else if (n.amount < n.max && (n.kind == "berry" || n.kind == "grain" || n.kind == "tree"))
                {
                    float rate = (n.kind == "tree" ? 0.035f : 0.09f) * growth * winterFactor;
                    n.amount = Mathf.Min(n.max, n.amount + dt * rate);
                }
            }
        }

        private void UpdateAnimals(float dt)
        {
            for (int i = 0; i < animals.Count; i++)
            {
                Animal an = animals[i];
                if (!an.alive)
                {
                    an.respawn -= dt;
                    if (an.respawn <= 0f)
                    {
                        float a = rand.NextFloat() * 6.28f, rad = 12f + rand.NextFloat() * (SimMath.WorldLimit - 18f);
                        float x = Mathf.Cos(a) * rad, z = Mathf.Sin(a) * rad;
                        if (!SimMath.IsWater(x, z) && SimMath.HeightAt(x, z) > 0.4f)
                            an.x = x; an.z = z; an.y = SimMath.GroundHeight(x, z); an.health = an.maxHealth; an.alive = true; an.timer = 0f;
                    }
                    continue;
                }
                an.timer -= dt;
                bool scared = false;
                for (int a = 0; a < agents.Count; a++)
                {
                    NeuralAgent ag = agents[a];
                    if (ag.dead) continue;
                    float dx = an.x - ag.x, dz = an.z - ag.z;
                    if (dx * dx + dz * dz < 7.5f)
                    {
                        an.target = new Vector2(an.x + dx * 2.4f, an.z + dz * 2.4f);
                        scared = true;
                        break;
                    }
                }
                if (an.timer <= 0f)
                {
                    an.timer = 1.4f + rand.NextFloat() * 3.2f;
                    float a = rand.NextFloat() * 6.28f, rad = 3f + rand.NextFloat() * 8f;
                    an.target = new Vector2(Mathf.Clamp(an.x + Mathf.Cos(a) * rad, -SimMath.WorldLimit, SimMath.WorldLimit),
                                            Mathf.Clamp(an.z + Mathf.Sin(a) * rad, -SimMath.WorldLimit, SimMath.WorldLimit));
                }
                float ddx = an.target.x - an.x, ddz = an.target.y - an.z;
                float d = Mathf.Sqrt(ddx * ddx + ddz * ddz);
                if (d > 0.1f)
                {
                    float sp = an.speed * (scared ? 1.08f : 0.7f) * dt;
                    an.x += (ddx / d) * Mathf.Min(d, sp);
                    an.z += (ddz / d) * Mathf.Min(d, sp);
                    an.facing = Mathf.Atan2(ddx, ddz);
                    an.phase += dt * (scared ? 9f : 4.5f);
                }
                if (SimMath.IsWater(an.x, an.z) && !frozen) an.x += 0.06f * Mathf.Sign(SimMath.RiverX(an.z) - an.x);
                an.y = SimMath.GroundHeight(an.x, an.z);
            }
        }

        // ------------------------------------------------------------------
        // Structures & clan settlement growth
        // ------------------------------------------------------------------
        private bool HasStructureIn(string clanId, string type, string holdId)
        {
            for (int i = 0; i < structures.Count; i++)
            {
                Structure s = structures[i];
                if (s.clan == clanId && s.type == type && (s.holdId ?? "") == (holdId ?? "")) return true;
            }
            return false;
        }

        private bool HasStructure(string clanId, string type)
        {
            for (int i = 0; i < structures.Count; i++)
                if (structures[i].clan == clanId && structures[i].type == type) return true;
            return false;
        }

        private Structure ActiveSite(string clanId)
        {
            for (int i = 0; i < structures.Count; i++)
                if (structures[i].clan == clanId && !structures[i].built && !structures[i].royal && !structures[i].neutral) return structures[i];
            return null;
        }

        private bool SettlementNeeds(string clanId, string holdId, string kind, out string wantedType)
        {
            wantedType = null;
            bool wild = kind == "wild";
            bool has(string t) { return HasStructureIn(clanId, t, holdId); }
            if (wild)
            {
                if (knows.Contains("fire") && !has("campfire")) { wantedType = "campfire"; return true; }
                if (knows.Contains("farming") && !has("farm")) { wantedType = "farm"; return true; }
                return false;
            }
            if (knows.Contains("fire") && !has("campfire")) { wantedType = "campfire"; return true; }
            if (knows.Contains("tools") && !has("workshop")) { wantedType = "workshop"; return true; }
            if (knows.Contains("farming") && !has("farm")) { wantedType = "farm"; return true; }
            if (knows.Contains("husbandry") && has("farm") && !has("corral")) { wantedType = "corral"; return true; }
            if (knows.Contains("pottery") && !has("kiln")) { wantedType = "kiln"; return true; }
            if (knows.Contains("smelting") && !has("forge")) { wantedType = "forge"; return true; }
            if (knows.Contains("masonry") && !has("wall")) { wantedType = "wall"; return true; }
            if (knows.Contains("faith") && knows.Contains("masonry") && !has("shrine")) { wantedType = "shrine"; return true; }
            if (knows.Contains("forging") && knows.Contains("masonry") && has("wall") && has("shrine") && has("forge") && has("farm") && !has("keep")) { wantedType = "keep"; return true; }
            return false;
        }

        private bool WantedStructure(string clanId, out string type, out float sx, out float sz, out string holdId)
        {
            type = null; sx = 0f; sz = 0f; holdId = null;
            Clan clan = clanMap[clanId];
            // Home hearth first
            string homeSeatId = null;
            string homeKind = "seat";
            for (int h = 0; h < holdings.Count; h++)
            {
                Holding hh = holdings[h];
                if (hh.kind == "seat" && SimMath.Dist(hh.x, hh.z, clan.center.x, clan.center.y) < 2f) { homeSeatId = hh.id; homeKind = hh.kind; break; }
            }
            string t;
            if (SettlementNeeds(clanId, homeSeatId, homeKind, out t))
            {
                type = t; sx = clan.center.x; sz = clan.center.y; holdId = homeSeatId; return true;
            }
            // Deterministic scan for owned settlements (home hearth handled above)
            for (int i = 0; i < holdings.Count; i++)
            {
                Holding hh = holdings[i];
                if (hh.ownerClan != clanId || hh.lordId < 0 || hh.crownDomain) continue;
                if (hh.kind == "seat" && Mathf.Abs(hh.x - clan.center.x) < 1.5f && Mathf.Abs(hh.z - clan.center.y) < 1.5f) continue;
                if (SettlementNeeds(clanId, hh.id, hh.kind, out t))
                {
                    type = t; sx = hh.x; sz = hh.z; holdId = hh.id; return true;
                }
            }
            // Growth: prosperous clans add a second farm to their core settlements.
            if (clan.pop >= 28 && knows.Contains("farming"))
            {
                for (int i = 0; i < holdings.Count; i++)
                {
                    Holding hh = holdings[i];
                    if (hh.ownerClan != clanId || hh.lordId < 0 || hh.crownDomain || hh.kind == "wild") continue;
                    int farms = 0;
                    for (int s = 0; s < structures.Count; s++)
                        if (structures[s].clan == clanId && structures[s].type == "farm" && (structures[s].holdId ?? "") == (hh.id ?? "")) farms++;
                    if (farms < 2) { type = "farm"; sx = hh.x; sz = hh.z; holdId = hh.id; return true; }
                }
            }
            return false;
        }

        private bool SiteIsFree(float x, float z, float radius, string clanId)
        {
            if (x * x + z * z > (SimMath.WorldLimit - 1.5f) * (SimMath.WorldLimit - 1.5f)) return false;
            if (SimMath.HeightAt(x, z) < 0.5f) return false;
            for (int i = 0; i < structures.Count; i++)
            {
                Structure s = structures[i];
                if (s.clan == clanId) continue;
                StructureInfo info;
                float sr = StructureDefs.TryGetValue(s.type, out info) ? info.radius : 2f;
                if (SimMath.Dist(s.x, s.z, x, z) < radius + sr) return false;
            }
            for (int i = 0; i < resources.Count; i++)
            {
                ResourceNode r = resources[i];
                if (r.kind == "tree" || r.kind == "stone" || r.kind == "iron" || r.kind == "clay" || r.kind == "runestone" || r.kind == "monolith")
                    if (SimMath.Dist(r.x, r.z, x, z) < radius * 0.62f) return false;
            }
            for (int i = 0; i < clans.Count; i++)
            {
                Clan c = clans[i];
                if (c.hidden || c.id == clanId) continue;
                if (SimMath.Dist(c.center.x, c.center.y, x, z) < radius + 3.5f) return false;
            }
            return true;
        }

        private Vector2 FindStructureSpot(float cx, float cz, string type, string clanId, float minRing, float maxRing, bool requireFree, bool forceRing)
        {
            StructureInfo info;
            float radius = StructureDefs.TryGetValue(type, out info) ? info.radius : 2f;
            if (type == "farm")
            {
                Vector2 best = new Vector2(float.MinValue, float.MinValue);
                float bestScore = float.MaxValue;
                for (int tries = 0; tries < 120; tries++)
                {
                    float a = rand.NextFloat() * 6.28f, rad = 5f + rand.NextFloat() * 17f;
                    float x = cx + Mathf.Cos(a) * rad, z = cz + Mathf.Sin(a) * rad;
                    float gap = Mathf.Abs(x - SimMath.RiverX(z));
                    if (gap < 3.6f || !SiteIsFree(x, z, radius, clanId)) continue;
                    float score = rad + gap * 0.5f;
                    if (score < bestScore) { bestScore = score; best = new Vector2(x, z); }
                }
                if (best.x != float.MinValue) return best;
            }
            if (type == "shrine")
            {
                float anchorX = 0f, anchorZ = 0f, bestD = float.MaxValue;
                for (int i = 0; i < runestones.Count; i++)
                {
                    float d = (runestones[i].x - cx) * (runestones[i].x - cx) + (runestones[i].z - cz) * (runestones[i].z - cz);
                    if (d < bestD) { bestD = d; anchorX = runestones[i].x; anchorZ = runestones[i].z; }
                }
                for (int tries = 0; tries < 40; tries++)
                {
                    float a = rand.NextFloat() * 6.28f, rad = 3.4f + rand.NextFloat() * 4.2f;
                    float x = anchorX + Mathf.Cos(a) * rad, z = anchorZ + Mathf.Sin(a) * rad;
                    if (SiteIsFree(x, z, radius, clanId)) return new Vector2(x, z);
                }
            }
            Vector2 fallback = new Vector2(float.MinValue, float.MinValue);
            float startRad = forceRing ? minRing : 5.4f;
            float ringStep = forceRing ? 2.1f : 2.2f;
            int rings = forceRing ? 14 : 6;
            for (int ring = 0; ring < rings; ring++)
            {
                float rad = startRad + ring * ringStep;
                int slots = 10 + ring * 2;
                for (int s = 0; s < slots; s++)
                {
                    float a = (s / (float)slots) * Mathf.PI * 2f + ring * 0.41f + (s % 7) * 0.13f;
                    float x = cx + Mathf.Cos(a) * rad, z = cz + Mathf.Sin(a) * rad;
                    if (x * x + z * z > (SimMath.WorldLimit - 2f) * (SimMath.WorldLimit - 2f)) continue;
                    if (SimMath.IsWater(x, z) || SimMath.HeightAt(x, z) < 0.42f) continue;
                    bool ok = true;
                    for (int si = 0; si < structures.Count; si++)
                    {
                        Structure st = structures[si];
                        StructureInfo siInfo;
                        float sr = StructureDefs.TryGetValue(st.type, out siInfo) ? siInfo.radius : 2f;
                        if (SimMath.Dist(st.x, st.z, x, z) < radius + sr + 0.35f) { ok = false; break; }
                    }
                    if (!ok) continue;
                    for (int ri = 0; ri < resources.Count; ri++)
                    {
                        ResourceNode r = resources[ri];
                        if ((r.kind == "runestone" || r.kind == "monolith") && SimMath.Dist(r.x, r.z, x, z) < radius + 1.5f) { ok = false; break; }
                        if ((r.kind == "tree" || r.kind == "stone" || r.kind == "iron" || r.kind == "clay") && SimMath.Dist(r.x, r.z, x, z) < radius * 0.55f) { ok = false; break; }
                    }
                    if (!ok) continue;
                    if (requireFree && !SiteIsFree(x, z, radius, clanId)) continue;
                    if (type == "campfire" && ring == 0 && Mathf.Sqrt((x - cx) * (x - cx) + (z - cz) * (z - cz)) < 6f) return new Vector2(x, z);
                    if (fallback.x == float.MinValue) fallback = new Vector2(x, z);
                    if (type != "wall" && type != "campfire") return new Vector2(x, z);
                    if (type == "wall" && Mathf.Sqrt((x - cx) * (x - cx) + (z - cz) * (z - cz)) < 11f) return new Vector2(x, z);
                }
            }
            if (fallback.x != float.MinValue) return fallback;
            if (type == "wall" || type == "campfire")
            {
                for (int tries = 0; tries < 80; tries++)
                {
                    float a = rand.NextFloat() * 6.28f, rad = 4f + rand.NextFloat() * 14f;
                    float x = cx + Mathf.Cos(a) * rad, z = cz + Mathf.Sin(a) * rad;
                    if (SimMath.HeightAt(x, z) > 0.35f) return new Vector2(x, z);
                }
            }
            return new Vector2(cx + 3f, cz + 3f);
        }

        private Structure CreateSite(Clan clan, string type, float sx, float sz, string holdId)
        {
            Vector2 spot = FindStructureSpot(sx, sz, type, clan.id, 5.4f, 20f, true, false);
            Structure s = new Structure
            {
                id = structureId++, type = type, clan = clan.id, holdId = holdId,
                x = spot.x, z = spot.y, y = SimMath.GroundHeight(spot.x, spot.y),
                built = false, progress = 0f, version = 1
            };
            structures.Add(s);
            return s;
        }

        private void CompleteStructure(Structure s)
        {
            if (s.built) return;
            s.built = true; s.progress = 1f; s.version++;
            StructureInfo info;
            if (StructureDefs.TryGetValue(s.type, out info))
            {
                if (First("struct_" + s.type))
                    Log(info.title, info.text + " (" + (clanMap.ContainsKey(s.clan) ? clanMap[s.clan].name : "the Crown") + ")", "build", true);
                if (s.type == "campfire" && First("first_hearth"))
                    Log("First Hearth Lit", (clanMap.ContainsKey(s.clan) ? clanMap[s.clan].name : "A clan") + " kindles a hearth of the valley.", "build", false);
            }
            for (int i = 0; i < agents.Count; i++)
            {
                NeuralAgent a = agents[i];
                if (a.dead || a.clan != s.clan) continue;
                float dx = a.x - s.x, dz = a.z - s.z;
                if (dx * dx + dz * dz < 144f) a.AddReward(3.5f);
            }
        }

        private void UpdateClansAndStructures(float dt)
        {
            for (int ci = 0; ci < clans.Count; ci++)
            {
                Clan c = clans[ci];
                if (c.hidden || c.pop <= 0) continue;
                c.lastSiteCheck -= dt;
                if (c.lastSiteCheck <= 0f)
                {
                    c.lastSiteCheck = 1.4f;
                    if (ActiveSite(c.id) == null)
                    {
                        string type, holdId;
                        float sx, sz;
                        if (WantedStructure(c.id, out type, out sx, out sz, out holdId))
                        {
                            bool reqOk = true;
                            StructureInfo info;
                            if (StructureDefs.TryGetValue(type, out info))
                            {
                                for (int r = 0; r < info.req.Length; r++) if (!knows.Contains(info.req[r])) { reqOk = false; break; }
                            }
                            if (reqOk) CreateSite(c, type, sx, sz, holdId);
                        }
                    }
                }
            }
        }

        // ------------------------------------------------------------------
        // Holdings, charters, taxes, crown works, royal retinue
        // ------------------------------------------------------------------
        private void DeliverHoldingGoods(Holding h, float mult)
        {
            float scale = mult * (0.7f + 0.3f * (h.taxRate > 0 ? h.taxRate : 1f));
            stockGrain = Mathf.Min(stockGrainCap, stockGrain + (1.2f + h.wealth * 0.03f + (h.kind == "town" ? 0.3f : 0f)) * scale);
            stockWood = Mathf.Min(stockWoodCap, stockWood + (1.0f + h.wealth * 0.025f) * scale);
            stockStone = Mathf.Min(stockStoneCap, stockStone + (0.65f + h.fort * 0.2f + h.wealth * 0.015f) * scale);
            stockIron = Mathf.Min(stockIronCap, stockIron + (0.18f + h.fort * 0.12f + (h.charter ? 0.12f : 0f)) * scale);
        }

        private void AutoCrownLandRights()
        {
            bool charterDone = false;
            bool hasUnclaimed = false;
            for (int i = 0; i < holdings.Count; i++)
            {
                Holding h = holdings[i];
                if (h.IsUnclaimed) { hasUnclaimed = true; continue; }
                if (h.lordId < 0 || h.crownDomain)
                {
                    if (!h.crownDomain && string.IsNullOrEmpty(h.ownerClan)) continue;
                    Clan ownerClan;
                    if (h.ownerClan != null && clanMap.TryGetValue(h.ownerClan, out ownerClan))
                    {
                        NeuralAgent noble = PickHoldingLord(ownerClan, h);
                        if (noble != null)
                        {
                            h.lordId = noble.id; h.ownerClan = noble.clan; h.crownDomain = false;
                            h.fealty = "sworn"; h.charter = false; h.loyalty = 58f; h.lordSince = time; h.lastRoyalAt = time;
                            Log("A New Lord Is Sworn", noble.name + " takes up " + h.name + " and swears fealty to the High Crown.", "politics", false);
                        }
                    }
                    continue;
                }
                NeuralAgent lord = FindAgentById(h.lordId);
                if (lord == null || lord.dead)
                {
                    Clan ownerClan2;
                    if (h.ownerClan != null && clanMap.TryGetValue(h.ownerClan, out ownerClan2))
                    {
                        NeuralAgent next = PickHoldingLord(ownerClan2, h);
                        if (next != null)
                        {
                            h.lordId = next.id; h.fealty = "sworn"; h.loyalty = 58f; h.lordSince = time; h.lastRoyalAt = time;
                            Log("A New Lord Is Sworn", next.name + " takes up " + h.name + " and swears fealty to the High Crown.", "politics", false);
                        }
                    }
                    continue;
                }
                if (!h.charter && h.fealty == "sworn" && time - h.lordSince >= 18f && !charterDone)
                {
                    h.charter = true; h.fealty = "sworn"; h.loyalty = Mathf.Min(100f, h.loyalty + 18f); h.lastRoyalAt = time;
                    Log("A Royal Charter Is Granted", lord.name + ", Lord of " + h.name + ", receives a royal charter confirming " + h.name + " in exchange for dues and service.", "politics", false);
                    charterDone = true;
                    continue;
                }
                if (h.fealty == "sworn" && time - h.lastRoyalAt > 70f) h.lastRoyalAt = time;
                if ((h.fealty == "refusing" || h.fealty == "rebellious") && h.taxRate > 1f) { h.taxRate = 1f; h.loyalty = Mathf.Min(100f, h.loyalty + 8f); }
            }

            if (hasUnclaimed && rand.NextFloat() < 0.12f)
            {
                Holding pick = null;
                float bestScore = float.MaxValue;
                for (int i = 0; i < holdings.Count; i++)
                {
                    Holding h = holdings[i];
                    if (!h.IsUnclaimed) continue;
                    float d = float.MaxValue;
                    for (int j = 0; j < holdings.Count; j++)
                    {
                        Holding o = holdings[j];
                        if (!string.IsNullOrEmpty(o.ownerClan))
                        {
                            float dd = SimMath.Dist(o.x, o.z, h.x, h.z);
                            if (dd < d) d = dd;
                        }
                    }
                    if (d == float.MaxValue) d = 0f;
                    float score = d + rand.NextFloat() * 8f;
                    if (score < bestScore) { bestScore = score; pick = h; }
                }
                if (pick != null)
                {
                    Clan bestClan = null;
                    int bestOwned = int.MaxValue;
                    float bestDist = float.MaxValue;
                    for (int ci = 0; ci < 3; ci++)
                    {
                        Clan c = clans[ci];
                        if (c.hidden || c.pop < 8 || c.leaderId < 0) continue;
                        NeuralAgent l = FindAgentById(c.leaderId);
                        if (l == null || l.dead) continue;
                        int owned = 0;
                        float d = float.MaxValue;
                        for (int j = 0; j < holdings.Count; j++)
                        {
                            Holding o = holdings[j];
                            if (o.ownerClan == c.id) { owned++; float dd = SimMath.Dist(o.x, o.z, pick.x, pick.z); if (dd < d) d = dd; }
                        }
                        if (d == float.MaxValue) d = SimMath.Dist(c.center.x, c.center.y, pick.x, pick.z);
                        if (owned < bestOwned || (owned == bestOwned && d < bestDist)) { bestOwned = owned; bestClan = c; bestDist = d; }
                    }
                    if (bestClan != null)
                    {
                        NeuralAgent lord = PickHoldingLord(bestClan, pick);
                        if (lord == null) lord = FindAgentById(bestClan.leaderId);
                        if (lord != null)
                        {
                            ClaimHolding(pick, lord);
                        }
                    }
                }
            }
        }

        private void ClaimHolding(Holding h, NeuralAgent lord)
        {
            h.lordId = lord.id;
            h.ownerClan = lord.clan;
            h.crownDomain = false;
            h.charter = false;
            h.fealty = "sworn";
            h.loyalty = 64f;
            h.ambition = 22f + lord.genome.dominance * 30f + rand.NextFloat() * 10f;
            h.taxRate = 1f;
            h.wealth = Mathf.Max(h.wealth, 6f + rand.NextFloat() * 5f);
            h.garrison = Mathf.Max(h.garrison, 1);
            h.lordSince = time;
            h.lastRoyalAt = time;
            Clan c = clanMap[lord.clan];
            Log("New Land Is Claimed", lord.name + " of the " + c.name + " raises a banner over " + h.name + ", claiming the open country in the name of " + LiegeName() + ". New hearths will rise there.", "politics", true);
        }

        public string LiegeName()
        {
            Clan rc = clanMap.ContainsKey(rulerClan) ? clanMap[rulerClan] : null;
            NeuralAgent leader = rc != null ? FindAgentById(rc.leaderId) : null;
            return leader != null && !leader.dead ? "High King " + leader.name : "the High Crown";
        }

        private void UpdateHoldingsAndCrown(float dt)
        {
            // Holdings income & dues
            for (int i = 0; i < holdings.Count; i++)
            {
                Holding h = holdings[i];
                if (string.IsNullOrEmpty(h.ownerClan) || h.crownDomain) continue;
                Clan owner = clanMap.ContainsKey(h.ownerClan) ? clanMap[h.ownerClan] : null;
                if (owner == null) continue;
                int owned = 1;
                for (int j = 0; j < holdings.Count; j++) if (holdings[j].ownerClan == owner.id) owned++;
                float sharePop = owner.pop / (float)owned;
                float shareStruct = owner.structures / (float)owned;
                float chartered = h.charter ? 1f : 0f;
                float fealtyMult = h.fealty == "sworn" ? 1f : h.fealty == "refusing" ? 0.88f : h.fealty == "rebellious" ? 0.75f : 0.85f;
                float income = (0.045f + sharePop * 0.0035f + shareStruct * 0.016f + chartered * 0.022f + (h.kind == "town" ? 0.01f : 0f)) * fealtyMult;
                h.wealth = Mathf.Min(120f, h.wealth + dt * income);
                int garrison = 1 + Mathf.FloorToInt(h.wealth / 9f) + h.fort * 2 + (h.kind == "seat" ? 1 : 0) + (h.charter ? 1 : 0) + Mathf.FloorToInt(Mathf.Min(6f, sharePop / 3f));
                h.garrison = Mathf.Clamp(garrison, 0, 30);
                if (time >= h.nextTaxAt)
                {
                    h.nextTaxAt = time + 28f + rand.NextFloat() * 6f;
                    if (h.fealty == "sworn")
                    {
                        float due = (0.55f + h.wealth * 0.025f + h.fort * 0.12f) * h.taxRate * (h.charter ? 1f : 0.5f) * (h.kind == "seat" ? 1.15f : 0.85f);
                        float paid = Mathf.Min(h.wealth, due);
                        h.wealth -= paid;
                        treasury = Mathf.Min(999999f, treasury + paid);
                        DeliverHoldingGoods(h, 1f);
                        h.taxArrears = Mathf.Max(0f, h.taxArrears - 0.5f);
                    }
                    else
                    {
                        h.taxArrears += 0.4f;
                    }
                }
                bool neglected = time - h.lastRoyalAt > 110f;
                float target = 52f + (h.charter ? 13f : 0f) + (h.taxRate <= 0.6f ? 8f : h.taxRate >= 1.5f ? -15f : 0f) - (neglected ? 17f : 0f);
                if (h.fealty == "refusing") target -= 4f;
                if (h.fealty == "rebellious") target -= 8f;
                h.loyalty = Mathf.Clamp(h.loyalty + Mathf.Clamp(target - h.loyalty, -1f, 1f) * dt * 0.05f, 0f, 100f);
                if (h.fealty == "sworn")
                {
                    if (h.loyalty < 36f && (h.taxRate >= 1.5f || neglected || h.taxArrears > 1.5f)) h.fealty = "refusing";
                }
                else if (h.fealty == "refusing")
                {
                    if (h.loyalty > 50f) h.fealty = "sworn";
                    else if (h.loyalty < 21f || (h.loyalty < 32f && h.ambition > 70f)) h.fealty = "rebellious";
                }
                else if (h.fealty == "rebellious")
                {
                    if (h.loyalty > 58f) h.fealty = "sworn";
                }
            }

            // Crown land rights cadence
            crownAutoT -= dt;
            if (crownAutoT <= 0f)
            {
                crownAutoT = 6f;
                AutoCrownLandRights();
            }
            // Royal works decisions
            UpdateCrownWorks(dt);
            UpdateRoyalTroops(dt);
        }

        private bool CanAfford(float coin, float wood, float stone, float iron)
        {
            return treasury + 1e-4f >= coin && stockWood + 1e-4f >= wood && stockStone + 1e-4f >= stone && stockIron + 1e-4f >= iron;
        }

        private void PayCost(float coin, float wood, float stone, float iron)
        {
            treasury = Mathf.Max(0f, treasury - coin);
            stockWood = Mathf.Max(0f, stockWood - wood);
            stockStone = Mathf.Max(0f, stockStone - stone);
            stockIron = Mathf.Max(0f, stockIron - iron);
        }

        private void CrownAnchors(List<Vector2> anchors)
        {
            anchors.Clear();
            Clan rc;
            if (clanMap.TryGetValue(rulerClan, out rc))
            {
                anchors.Add(rc.center);
                for (int i = 0; i < holdings.Count; i++)
                    if (holdings[i].ownerClan == rulerClan && holdings[i].lordId >= 0)
                        anchors.Add(new Vector2(holdings[i].x, holdings[i].z));
            }
            for (int i = 0; i < holdings.Count && anchors.Count < 5; i++)
                if (!string.IsNullOrEmpty(holdings[i].ownerClan) && holdings[i].lordId >= 0)
                    anchors.Add(new Vector2(holdings[i].x, holdings[i].z));
        }

        private readonly List<Vector2> crownAnchorScratch = new List<Vector2>(12);

        private bool RoyalSiteFree(float x, float z, StructureInfo def)
        {
            if (x * x + z * z > (SimMath.WorldLimit - 2.5f) * (SimMath.WorldLimit - 2.5f)) return false;
            if (SimMath.IsWater(x, z) || SimMath.HeightAt(x, z) < 0.42f) return false;
            float radius = def != null ? def.radius : 2.2f;
            for (int i = 0; i < structures.Count; i++)
            {
                Structure s = structures[i];
                StructureInfo si;
                float sr = StructureDefs.TryGetValue(s.type, out si) ? si.radius : 2f;
                if (SimMath.Dist(s.x, s.z, x, z) < radius + sr + 0.25f) return false;
            }
            for (int i = 0; i < resources.Count; i++)
            {
                ResourceNode r = resources[i];
                if (r.kind == "runestone" || r.kind == "monolith") { if (SimMath.Dist(r.x, r.z, x, z) < radius + 1.2f) return false; continue; }
                if ((r.kind == "tree" || r.kind == "stone" || r.kind == "iron" || r.kind == "clay") && SimMath.Dist(r.x, r.z, x, z) < radius * 0.7f) return false;
            }
            return true;
        }

        private bool FindCrownBuildSpot(StructureInfo def, out float bx, out float bz)
        {
            CrownAnchors(crownAnchorScratch);
            for (int ai = 0; ai < crownAnchorScratch.Count; ai++)
            {
                Vector2 anchor = crownAnchorScratch[ai];
                for (int ring = 0; ring < 16; ring++)
                {
                    float rad = 4.2f + ring * 2.2f;
                    int slots = 8 + ring * 2;
                    for (int i = 0; i < slots; i++)
                    {
                        float a = (i / (float)slots) * Mathf.PI * 2f + ring * 0.37f;
                        Vector3 p = SimMath.ClampWorld(new Vector3(anchor.x + Mathf.Cos(a) * rad, 0f, anchor.y + Mathf.Sin(a) * rad));
                        if (RoyalSiteFree(p.x, p.z, def)) { bx = p.x; bz = p.z; return true; }
                    }
                }
            }
            bx = 0f; bz = 0f;
            return false;
        }

        private void UpdateCrownWorks(float dt)
        {
            // Production, trade & tolls from completed royal works.
            float trade = 0f, toll = 0f;
            for (int i = 0; i < structures.Count; i++)
            {
                Structure s = structures[i];
                if (!s.royal) continue;
                if (!s.built)
                {
                    s.jobElapsed += dt;
                    s.progress = SimMath.Clamp01(s.jobElapsed / Mathf.Max(0.01f, s.jobDuration));
                    if (s.jobElapsed >= s.jobDuration)
                    {
                        s.built = true; s.progress = 1f; s.version++;
                        RoyalBuildingDef def;
                        if (RoyalBuildings.TryGetValue(s.type, out def))
                            Log(def.name + " Rises", "The Crown’s " + def.name.ToLowerInvariant() + " is completed on the valley floor. Its works now feed the royal store and treasury.", "build", false);
                    }
                    continue;
                }
                if (s.jobDuration > 0f && s.jobElapsed < s.jobDuration)
                {
                    s.jobElapsed += dt;
                    if (s.jobElapsed >= s.jobDuration)
                    {
                        s.jobElapsed = 0f; s.jobDuration = 0f; s.level++; s.version++;
                        RoyalBuildingDef def;
                        if (RoyalBuildings.TryGetValue(s.type, out def))
                            Log(def.name + " Upgraded", "The Crown’s " + def.name.ToLowerInvariant() + " is raised to level " + s.level + ". Its output and stores increase.", "build", false);
                    }
                }
                RoyalBuildingDef rb;
                if (RoyalBuildings.TryGetValue(s.type, out rb))
                {
                    float lvl = s.level;
                    if (rb.produceGrain > 0f) stockGrain = Mathf.Min(stockGrainCap, stockGrain + rb.produceGrain * lvl * dt * (bountyT > 0f ? 1.5f : droughtT > 0f ? 0.5f : 1f));
                    if (rb.produceWood > 0f) stockWood = Mathf.Min(stockWoodCap, stockWood + rb.produceWood * lvl * dt);
                    if (rb.produceIron > 0f) stockIron = Mathf.Min(stockIronCap, stockIron + rb.produceIron * lvl * dt);
                    trade += rb.tradePerSec * lvl;
                    toll += rb.tollPerSec * lvl;
                }
            }
            treasury = Mathf.Min(999999f, treasury + (trade + toll) * dt);

            // Recruit retinue training timer
            if (crownTrainingUnit != null)
            {
                crownTrainT -= dt;
                if (crownTrainT <= 0f)
                {
                    RoyalUnitDef udef;
                    if (RoyalUnits.TryGetValue(crownTrainingUnit, out udef)) SpawnRoyalUnit(udef);
                    crownTrainingUnit = null;
                }
            }

            crownWorksT -= dt;
            if (crownWorksT > 0f) return;
            crownWorksT = 8f + rand.NextFloat() * 4f;

            int building = 0;
            for (int i = 0; i < structures.Count; i++) if (structures[i].royal && !structures[i].built) building++;
            float reserve = 14f + 240f * 0.07f;

            if (building < 2)
            {
                string type = NextCrownBuildType();
                RoyalBuildingDef def;
                if (type != null && RoyalBuildings.TryGetValue(type, out def))
                {
                    if (CanAfford(def.coinCost, def.woodCost, def.stoneCost, def.ironCost) && treasury >= def.coinCost + reserve * 0.6f)
                    {
                        StructureInfo sinfo;
                        StructureDefs.TryGetValue(def.type, out sinfo);
                        float bx, bz;
                        if (FindCrownBuildSpot(sinfo, out bx, out bz))
                        {
                            PayCost(def.coinCost, def.woodCost, def.stoneCost, def.ironCost);
                            Structure s = new Structure
                            {
                                id = structureId++, type = def.type, clan = "crown", royal = true,
                                x = bx, z = bz, y = SimMath.GroundHeight(bx, bz),
                                built = false, progress = 0f, version = 1, level = 1,
                                jobElapsed = 0f, jobDuration = def.time
                            };
                            structures.Add(s);
                            Log("Crown Works Begin", "Masons and carpenters break ground for a new " + def.name + " of the Crown.", "build", false);
                        }
                    }
                }
            }
            // Upgrades of completed works
            Structure upgrade = null;
            for (int i = 0; i < structures.Count; i++)
            {
                Structure s = structures[i];
                if (!s.royal || !s.built) continue;
                RoyalBuildingDef def;
                if (!RoyalBuildings.TryGetValue(s.type, out def)) continue;
                if (s.level >= def.maxLevel || s.jobDuration > 0f) continue;
                if (upgrade == null || s.level < upgrade.level) upgrade = s;
            }
            if (upgrade != null)
            {
                RoyalBuildingDef def;
                if (RoyalBuildings.TryGetValue(upgrade.type, out def))
                {
                    float mult = 1f + 0.5f * upgrade.level;
                    float cc = Mathf.Ceil(def.coinCost * mult), wc = Mathf.Ceil(def.woodCost * mult), sc = Mathf.Ceil(def.stoneCost * mult), ic = Mathf.Ceil(def.ironCost * mult);
                    if (CanAfford(cc, wc, sc, ic) && treasury >= cc + reserve * 0.6f)
                    {
                        PayCost(cc, wc, sc, ic);
                        upgrade.jobElapsed = 0f;
                        upgrade.jobDuration = Mathf.Round(def.time * (1.2f + 0.25f * upgrade.level) * 10f) / 10f;
                    }
                }
            }
            // The Crown keeps a small retinue of sworn troops.
            int troops = 0;
            for (int i = 0; i < agents.Count; i++) if (!agents[i].dead && agents[i].royalTroop) troops++;
            if (troops < 3 && crownTrainingUnit == null)
            {
                string unit = troops == 0 ? "levy" : troops == 1 ? "archer" : "knight";
                RoyalUnitDef udef;
                if (RoyalUnits.TryGetValue(unit, out udef))
                {
                    if (CanAfford(udef.coinCost, udef.woodCost, udef.stoneCost, udef.ironCost) && treasury >= udef.coinCost + reserve)
                    {
                        PayCost(udef.coinCost, udef.woodCost, udef.stoneCost, udef.ironCost);
                        stockGrain = Mathf.Max(0f, stockGrain - udef.grainCost);
                        crownTrainingUnit = unit;
                        crownTrainT = udef.time;
                    }
                }
            }
        }

        private string NextCrownBuildType()
        {
            bool hasFarm = false, hasWorkshop = false, hasMarket = false, hasForge = false, hasKeep = false;
            int farms = 0, markets = 0, workshops = 0;
            for (int i = 0; i < structures.Count; i++)
            {
                Structure s = structures[i];
                if (!s.royal) continue;
                if (s.type == "farm") { farms++; if (s.built) hasFarm = true; }
                if (s.type == "workshop") { workshops++; if (s.built) hasWorkshop = true; }
                if (s.type == "market") { markets++; if (s.built) hasMarket = true; }
                if (s.type == "forge" && s.built) hasForge = true;
                if (s.type == "keep" && s.built) hasKeep = true;
            }
            if (!hasFarm && farms == 0) return "farm";
            if (!hasWorkshop && workshops == 0) return "workshop";
            if (!hasMarket && markets == 0) return "market";
            if (!hasForge) return "forge";
            if (!hasKeep) return "keep";
            bool allMaxed = true;
            for (int i = 0; i < structures.Count; i++)
            {
                Structure s = structures[i];
                if (!s.royal || !s.built) continue;
                RoyalBuildingDef def;
                if (RoyalBuildings.TryGetValue(s.type, out def) && s.level < def.maxLevel) { allMaxed = false; break; }
            }
            if (allMaxed)
            {
                if (farms < 2) return "farm";
                if (markets < 2) return "market";
                if (workshops < 2) return "workshop";
            }
            return null;
        }

        private Vector2 RoyalMusterPoint()
        {
            for (int i = 0; i < structures.Count; i++)
            {
                Structure s = structures[i];
                if (s.royal && s.built && (s.type == "keep" || s.type == "market")) return new Vector2(s.x, s.z);
            }
            Clan rc;
            if (clanMap.TryGetValue(rulerClan, out rc)) return rc.center;
            return new Vector2(0f, 0f);
        }

        private void SpawnRoyalUnit(RoyalUnitDef def)
        {
            Vector2 mp = RoyalMusterPoint();
            float ang = rand.NextFloat() * 6.28f;
            float x = mp.x + Mathf.Cos(ang) * 3.2f, z = mp.y + Mathf.Sin(ang) * 3.2f;
            if (SimMath.IsWater(x, z)) x += 3f;
            NeuralAgent a = CreateAgent(rulerClan, x, z, rand.NextFloat() < 0.5f, 19f + rand.NextFloat() * 9f, 10f + rand.NextFloat() * 12f, 3f, 2);
            agents.Remove(a);
            agents.Add(a);
            a.isFounder = false;
            a.royalTroop = true;
            a.unitType = def.id;
            a.weapon = def.weapon;
            a.armor = def.armor;
            a.cloak = def.cloak;
            a.maxHealth = def.health; a.health = def.health;
            a.loyalty = 78f + rand.NextFloat() * 15f;
            a.dominance = Mathf.Max(48f, a.dominance);
            a.food = Mathf.Max(a.food, 3f);
            a.unitType = def.id;
            if (First("royal_unit_" + def.id))
                Log("The First " + def.name, a.name + " is mustered as the Crown’s first " + def.name.ToLowerInvariant() + ", sworn to answer the royal summons.", "politics", true);
        }

        private void UpdateRoyalTroops(float dt)
        {
            if (rulerId < 0) return;
            Vector2 mp = RoyalMusterPoint();
            int idx = 0;
            for (int i = 0; i < agents.Count; i++)
            {
                NeuralAgent a = agents[i];
                if (a.dead || !a.royalTroop) continue;
                a.warbandId = 0;
                float baseAngle = time * 0.18f + idx * 2.094f;
                float radius = 8.5f + (idx % 2) * 1.4f;
                float tx = mp.x + Mathf.Cos(baseAngle) * radius + Mathf.Cos(a.id * 1.7f) * 0.8f;
                float tz = mp.y + Mathf.Sin(baseAngle) * radius + Mathf.Sin(a.id * 1.7f) * 0.8f;
                float dx = tx - a.x, dz = tz - a.z;
                float d = Mathf.Sqrt(dx * dx + dz * dz);
                float speed = 0.75f + (idx == 2 ? 0.35f : 0f);
                if (d > 0.35f)
                {
                    float step = Mathf.Min(d, speed * dt);
                    a.x += dx / d * step; a.z += dz / d * step;
                    Vector3 cw = SimMath.ClampWorld(new Vector3(a.x, 0f, a.z));
                    a.x = cw.x; a.z = cw.z;
                    a.facing = Mathf.Atan2(dx, dz);
                    a.moving = true; a.walkSpeed = step / Mathf.Max(0.001f, dt);
                    a.phase += dt * (3.5f + a.walkSpeed * 2.6f);
                }
                else { a.moving = false; a.walkSpeed = 0f; a.facing = baseAngle + 1.57f; }
                a.action = ActionKind.Tend; // drill/patrol stance for animation
                a.working = 0.2f;
                a.y = SimMath.GroundHeight(a.x, a.z);
                a.thinkTimer = 1f;
                idx++;
            }
        }

        // ------------------------------------------------------------------
        // Guards patrol
        // ------------------------------------------------------------------
        private void UpdateGuardsInAgentLoop(NeuralAgent a, float dt)
        {
            Clan c = clanMap.ContainsKey(a.clan) ? clanMap[a.clan] : null;
            if (c == null) return;
            float speed = 0.55f;
            float angle = a.patrolAngle + time * 0.12f * (a.id % 2 == 0 ? 1f : -1f);
            float radius = 9f + (a.id % 3) * 1.3f;
            float tx = c.center.x + Mathf.Cos(angle) * radius;
            float tz = c.center.y + Mathf.Sin(angle) * radius;
            float dx = tx - a.x, dz = tz - a.z;
            float d = Mathf.Sqrt(dx * dx + dz * dz);
            if (d > 0.4f)
            {
                float step = Mathf.Min(d, speed * dt);
                a.x += dx / d * step; a.z += dz / d * step;
                Vector3 cw = SimMath.ClampWorld(new Vector3(a.x, 0f, a.z));
                a.x = cw.x; a.z = cw.z;
                a.facing = Mathf.Atan2(dx, dz);
                a.moving = true; a.walkSpeed = step / Mathf.Max(0.001f, dt);
                a.phase += dt * (3.5f + a.walkSpeed * 2.6f);
            }
            else { a.moving = false; a.walkSpeed = 0f; }
            a.action = ActionKind.Tend;
            a.working = 0.2f;
            a.y = SimMath.GroundHeight(a.x, a.z);
            a.thinkTimer = 1f;
        }

        // ------------------------------------------------------------------
        // Divine powers
        // ------------------------------------------------------------------
        public bool PowerPlague()
        {
            if (HasCooldown("plague")) return false;
            SetCooldown("plague", 12f);
            int bestClan = -1;
            int bestPop = -1;
            for (int i = 0; i < 3; i++) { if (clans[i].pop > bestPop) { bestPop = clans[i].pop; bestClan = i; } }
            if (bestClan < 0) return false;
            Vector2 c = clans[bestClan].center;
            int infected = 0;
            for (int i = 0; i < agents.Count; i++)
            {
                NeuralAgent a = agents[i];
                if (a.dead) continue;
                float d = SimMath.Dist(a.x, a.z, c.x, c.y);
                if (d < 11f) { a.infection = 14f + rand.NextFloat() * 11f; infected++; }
            }
            Log("A Plague Is Loosed", "A fever takes hold in the " + clans[bestClan].name + " camp. " + infected + " souls sicken by nightfall, and the cough begins to spread.", "plague", true);
            return true;
        }

        public bool PowerDrought()
        {
            if (HasCooldown("drought")) return false;
            SetCooldown("drought", 10f);
            droughtT = 42f; bountyT = 0f; precipTarget = 0f;
            Log("The Sky Closes", "The clouds draw back for weeks. Streams shrink, the earth cracks, and every harvest bows its head.", "weather", true);
            return true;
        }

        public bool PowerBounty()
        {
            if (HasCooldown("bounty")) return false;
            SetCooldown("bounty", 8f);
            bountyT = 50f; droughtT = 0f;
            Log("A Grey Bounty", "Warm rain drifts over the valley for days. Berries swell, grain ripens, and every hidden root seems to call out to be gathered.", "weather", true);
            return true;
        }

        public bool PowerMonolith(float x, float z)
        {
            if (HasCooldown("monolith")) return false;
            SetCooldown("monolith", 10f);
            Vector3 p = SimMath.ClampWorld(new Vector3(x, 0f, z));
            ResourceNode m = new ResourceNode
            {
                id = resources.Count + 1000, kind = "monolith", x = p.x, z = p.z, y = SimMath.GroundHeight(p.x, p.z),
                amount = 9999f, max = 9999f, alive = true, phase = rand.NextFloat() * 6f, scale = 1.35f, isMonolith = true
            };
            resources.Add(m);
            runestones.Add(m);
            Log("The Black Obelisk", "A seamless black obelisk falls from an empty sky and plants itself in the earth with a sound like a closing door. It is cold, scriptless, and utterly unbreakable. Every band wants it.", "omen", true);
            for (int i = 0; i < agents.Count; i++)
            {
                NeuralAgent a = agents[i];
                if (a.dead) continue;
                float d2 = (a.x - p.x) * (a.x - p.x) + (a.z - p.z) * (a.z - p.z);
                if (d2 < 900f) a.fear = Mathf.Min(100f, a.fear + 28f);
            }
            if (!knows.Contains("faith"))
            {
                knows.Add("faith");
                RecomputeEra();
                Log("The Standing Stones Listen", "The black stone is read as a sign. The clans name what they cannot break.", "faith", true);
            }
            for (int i = 0; i < 3; i++)
            {
                for (int j = i + 1; j < 3; j++)
                {
                    string key = FeudKey(clans[i].id, clans[j].id);
                    if (!feuds.Contains(key) && rand.NextFloat() < 0.65f) SetFeud(clans[i].id, clans[j].id, true, false);
                }
            }
            return true;
        }

        public bool PowerSmite(float x, float z)
        {
            if (HasCooldown("smite")) return false;
            SetCooldown("smite", 6f);
            flashX = x; flashZ = z; flashTime = time; flashSerial++;
            int struck = 0;
            for (int i = 0; i < agents.Count; i++)
            {
                NeuralAgent a = agents[i];
                if (a.dead) continue;
                float d2 = (a.x - x) * (a.x - x) + (a.z - z) * (a.z - z);
                if (d2 < 9f)
                {
                    a.health -= 55f - d2 * 4f;
                    a.fear = Mathf.Min(100f, a.fear + 55f);
                    a.scars += 2;
                    struck++;
                    if (a.health <= 0f) KillAgent(a, "lightning", null);
                }
            }
            Log("The Sky Strikes", "A white blade of lightning splits the sky and blasts the earth" + (struck > 0 ? ", felling " + struck + " nearby" : "") + ". The clans see an omen — some will build shrines, some will blame their enemies.", "omen", true);
            return true;
        }

        public bool HasCooldown(string key)
        {
            float v;
            return cooldowns.TryGetValue(key, out v) && v > 0f;
        }

        public float GetCooldown(string key)
        {
            float v;
            return cooldowns.TryGetValue(key, out v) ? v : 0f;
        }

        private void SetCooldown(string key, float v) { cooldowns[key] = v; }

        private void UpdatePlague(float dt)
        {
            for (int i = 0; i < agents.Count; i++)
            {
                NeuralAgent a = agents[i];
                if (a.dead) continue;
                if (a.infection > 0f)
                {
                    a.infection -= dt;
                    if (a.infection <= 0f) { a.infection = 0f; a.immune = 18f; a.health = Mathf.Min(a.maxHealth, a.health + 12f); }
                }
                else if (a.immune > 0f)
                {
                    a.immune = Mathf.Max(0f, a.immune - dt);
                }
            }
        }

        private void UpdateEvents(float dt)
        {
            // Famine surveillance & gentle seasonal announcements.
            float sum = 0f; int n = 0;
            for (int i = 0; i < agents.Count; i++) if (!agents[i].dead) { sum += agents[i].hunger; n++; }
            float avg = n > 0 ? sum / n : 0f;
            if (avg > 68f && seasonIndex == 3 && time - lastFamineLog > 120f && First("famine_warn_" + Mathf.FloorToInt(time / 400f)))
            {
                lastFamineLog = time;
                Log("The Long Hunger", "Hunger stalks the camps. Grain stores thin, beasts grow scarce, and the weakest begin to eye their neighbours' bowls.", "famine", false);
            }
        }
    }
}
