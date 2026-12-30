using System.Collections.Generic;
using UnityEngine;

namespace AshenCrown
{
    public class ResourceNode
    {
        public int id;
        public string kind; // tree, berry, grain, stone, iron, clay, runestone, monolith
        public float x, z, y;
        public float amount, max;
        public bool alive = true;
        public float regrow;
        public float respawn;
        public float phase;
        public float scale = 1f;
        public bool isMonolith;
    }

    public class Animal
    {
        public int id;
        public string kind; // boar, deer, ox
        public float x, z, y, facing;
        public float health, maxHealth;
        public bool alive = true;
        public float speed;
        public float timer;
        public Vector2 target;
        public float phase;
        public float respawn;
        public float hide;
    }

    public class Structure
    {
        public int id;
        public string type;
        public string clan;
        public string holdId;
        public float x, z, y;
        public bool built;
        public float progress;
        public float buildWork;
        public int version;
        public int level = 1;
        public bool royal;
        public bool neutral;
        public bool destroyed;
        public float jobElapsed;
        public float jobDuration;
        public readonly float[] have = new float[4]; // wood, stone, iron, clay
    }

    public class Holding
    {
        public string id;
        public string name;
        public string kind; // seat, town, wild
        public float x, z;
        public string ownerClan;
        public int lordId = -1;
        public bool charter;
        public string fealty = "unclaimed";
        public float loyalty;
        public float ambition;
        public float wealth;
        public int fort;
        public int garrison;
        public float taxRate = 1f;
        public float taxArrears;
        public float lastRoyalAt;
        public float lordSince;
        public float nextTaxAt;
        public bool crownDomain;

        public bool IsUnclaimed
        {
            get { return string.IsNullOrEmpty(ownerClan) && lordId < 0 && fealty == "unclaimed"; }
        }
    }

    public class Clan
    {
        public string id;
        public string name;
        public string heartland;
        public Color tint;
        public Color dark;
        public Vector2 center;
        public bool hidden;
        public int leaderId = -1;
        public int pop;
        public float food;
        public int structures;
        public bool alive = true;
        public float nextWarAt;
        public float lastSiteCheck;
    }

    public class EventEntry
    {
        public int id;
        public string title;
        public string text;
        public string type;
        public bool important;
        public float time;
        public int day;
        public int year;
        public string season;
    }

    public class Warband
    {
        public int id;
        public string clan;
        public string name;
        public int leaderId;
        public List<int> members = new List<int>(8);
        public float x, z, y, facing;
        public string state = "muster";
        public string targetClan;
        public string targetHoldingId;
        public float created;
        public int casualties;
        public float quietTimer;
        public float homeX, homeZ;
        public float siegeTimer;
        public int started;
    }

    public class TechDef
    {
        public string id, name, title, text;
        public int era;
        public float reward;
        public float needWood, needStone, needIron, needClay, needHide, needFood;
        public string[] requires;
        public string context = "any";
    }

    public class StructureInfo
    {
        public string type, name, title, text;
        public float radius;
        public float warm;
        public bool lights;
        public bool neutral;
        public float needWood, needStone, needIron, needClay;
        public string[] req;
    }

    public class RoyalBuildingDef
    {
        public string id, type, name, desc;
        public float coinCost, woodCost, stoneCost, ironCost;
        public float time;
        public int maxLevel = 3;
        public float produceGrain, produceWood, produceIron;
        public float tradePerSec, tollPerSec;
        public float storagePerLevel;
    }

    public class RoyalUnitDef
    {
        public string id, name, role;
        public float coinCost, grainCost, woodCost, ironCost;
        public float time;
        public string weapon;
        public float armor;
        public float health;
        public bool cloak;
    }

    public enum DivinePower { None, Plague, Drought, Bounty, Monolith, Smite }
}
