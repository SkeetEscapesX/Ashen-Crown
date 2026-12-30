using System;
using System.Collections.Generic;
using UnityEngine;

namespace AshenCrown
{
    public enum ActionKind
    {
        Forage, Gather, Rest, Socialize, Build, Craft, Attack, Flee, Tend, Move, Idle, Dead
    }

    /// <summary>Permanent coping traits gained from severe stress breaks.</summary>
    public enum CopingTrait
    {
        None,
        Flagellant,
        Paranoid,
        Reclusive,
        Berserk
    }

    public class Genome
    {
        public float muscle, height, diseaseResist, metabolism, fertility, longevity;
        public float aggression, curiosity, sociability, dominance, greed, loyalty, coldResist;

        public static Genome RandomGenome(Mulberry32 r)
        {
            Genome g = new Genome();
            g.muscle = G(r, 0.5f, 0.26f); g.height = G(r, 0.5f, 0.26f); g.diseaseResist = G(r, 0.5f, 0.26f);
            g.metabolism = G(r, 0.5f, 0.26f); g.fertility = G(r, 0.52f, 0.26f); g.longevity = G(r, 0.5f, 0.26f);
            g.aggression = G(r, 0.48f, 0.26f); g.curiosity = G(r, 0.5f, 0.26f); g.sociability = G(r, 0.5f, 0.26f);
            g.dominance = G(r, 0.48f, 0.26f); g.greed = G(r, 0.45f, 0.26f); g.loyalty = G(r, 0.55f, 0.26f);
            g.coldResist = G(r, 0.48f, 0.26f);
            return g;
        }

        private static float G(Mulberry32 r, float baseline, float spread)
        {
            return SimMath.Clamp(baseline + r.Gauss() * spread, 0.05f, 0.98f);
        }

        /// <summary>Blend ancestral physical traits from both parents with a little drift.</summary>
        public static Genome Child(Genome a, Genome b, Mulberry32 r)
        {
            Genome g = new Genome();
            g.muscle = Mix(a.muscle, b.muscle, r); g.height = Mix(a.height, b.height, r); g.diseaseResist = Mix(a.diseaseResist, b.diseaseResist, r);
            g.metabolism = Mix(a.metabolism, b.metabolism, r); g.fertility = Mix(a.fertility, b.fertility, r); g.longevity = Mix(a.longevity, b.longevity, r);
            g.aggression = Mix(a.aggression, b.aggression, r); g.curiosity = Mix(a.curiosity, b.curiosity, r); g.sociability = Mix(a.sociability, b.sociability, r);
            g.dominance = Mix(a.dominance, b.dominance, r); g.greed = Mix(a.greed, b.greed, r); g.loyalty = Mix(a.loyalty, b.loyalty, r);
            g.coldResist = Mix(a.coldResist, b.coldResist, r);
            return g;
        }

        private static float Mix(float a, float b, Mulberry32 r)
        {
            return SimMath.Clamp((a + b) * 0.5f + r.Gauss() * 0.075f, 0.05f, 0.98f);
        }
    }

    /// <summary>
    /// A living soul of the valley. One instance per kinsman; updated at the
    /// simulation's fixed 15 Hz tick and read by the renderer each frame.
    /// </summary>
    public class NeuralAgent
    {
        // Identity & lineage
        public int id;
        public string name;
        public bool female;
        public string clan;
        public int generation = 1;
        public bool isFounder = true;
        public bool dead;
        public string deathCause = "";
        public int motherId = -1, fatherId = -1;
        public int childrenCount;

        // Biology & mind
        public Genome genome;
        public AgentBrain brain;
        public float age;
        public float lifespan;
        public float health = 100f, maxHealth = 100f;
        public float hunger = 20f, cold = 10f, stamina = 90f, fear, pain;
        public float dominance = 40f, greed = 30f, loyalty = 50f;
        public float infection, immune;
        public float mateCd;

        // CK3 trauma / coping
        public CopingTrait copingTrait = CopingTrait.None;
        public float stressFearTimer, stressPainTimer, stressHungerTimer;
        public float mentalBreakCooldown;
        public int mentalBreaks;

        // Dynamic character wear (procedural visuals)
        public float wearMud, wearBlood, wearScars, hairGray;
        public float wearUpdateTimer;

        // Inventory
        public float food = 2f, wood, stone, iron, clay, hide;
        public float maxCarry = 60f;

        // Equipment & renown
        public string weapon;
        public float armor;
        public bool cloak;
        public int kills, scars;
        public float ritualCount;
        public float pendingReward, lastReward, dopamine;
        public float explore = 0.22f;

        // State
        public ActionKind action = ActionKind.Idle;
        public int lastChoice = -1;
        public float thinkTimer;
        public float actionTimer;
        public float attackCd;
        public float working;
        public bool moving;
        public float walkSpeed;
        public float phase;
        public float x, z, y, facing;

        // Targets (reused references — no per-tick allocations)
        public ResourceNode targetResource;
        public Structure targetStructure;
        public NeuralAgent targetAgent;
        public Animal targetAnimal;
        public bool hasTargetPoint;
        public Vector2 targetPoint;

        // Roles
        public bool isLeader;
        public bool royalTroop;
        public string unitType;
        public int warbandId;
        public bool isGuard;
        public float patrolAngle;

        // Senses cache
        public float sensedThreat;
        public Vector2 sensedThreatPos;
        public float[] sensedInputs = new float[BrainConstants.In];

        public Vector3 Position { get { return new Vector3(x, y, z); } }
        public bool IsChild { get { return age < 16f; } }
        public bool IsAdult { get { return age >= 16f; } }
        public float PainLevel { get { return SimMath.Clamp01(1f - health / Mathf.Max(1f, maxHealth)); } }

        public void ClearTargets()
        {
            targetResource = null;
            targetStructure = null;
            targetAgent = null;
            targetAnimal = null;
            hasTargetPoint = false;
        }

        public void AddReward(float amount)
        {
            pendingReward += amount;
            lastReward = amount;
        }
    }
}
