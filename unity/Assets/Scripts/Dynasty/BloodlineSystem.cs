using UnityEngine;

namespace AshenCrown
{
    /// <summary>
    /// CK3-style dynastic inheritance: children blend both parents' neural bias
    /// weights, topology, ancestral physical traits and occasionally coping traits.
    /// </summary>
    public partial class SimulationController
    {
        private int birthsTotal;
        private int firstBirthLogged;

        public bool TryBirth(NeuralAgent mother, NeuralAgent father)
        {
            if (mother == null || father == null || mother.dead || father.dead) return false;
            if (mother.female == father.female) return false;
            if (mother.age < 15f || mother.age > 45f || father.age < 15f) return false;
            if (mother.hunger > 74f || father.hunger > 80f || mother.health < 42f) return false;
            if (aliveCount >= SimMath.MaxPop) return false;
            if (rand.NextFloat() > 0.82f) return false;
            NeuralAgent baby = CreateChild(mother, father);
            if (baby == null) return false;
            mother.health = Mathf.Max(20f, mother.health - 7f);
            mother.hunger = Mathf.Min(100f, mother.hunger + 8f);
            mother.AddReward(8f);
            father.AddReward(6f);
            return true;
        }

        /// <summary>Births a child inheriting neural bias weights, genome and (rarely) trauma coping traits.</summary>
        public NeuralAgent CreateChild(NeuralAgent mother, NeuralAgent father)
        {
            if (aliveCount >= SimMath.MaxPop) return null;
            Clan clan = clanMap.ContainsKey(mother.clan) ? clanMap[mother.clan] : null;
            if (clan == null) return null;

            float ang = rand.NextFloat() * 6.28f;
            float x = SimMath.Clamp(mother.x + Mathf.Cos(ang) * 0.9f, -SimMath.WorldLimit, SimMath.WorldLimit);
            float z = SimMath.Clamp(mother.z + Mathf.Sin(ang) * 0.9f, -SimMath.WorldLimit, SimMath.WorldLimit);

            NeuralAgent baby = CreateAgent(mother.clan, x, z, rand.NextFloat() < 0.5f, 0f, 10f + rand.NextFloat() * 8f, 0f,
                Mathf.Max(mother.generation, father.generation) + 1);
            agents.Remove(baby);
            // Rebuild the hereditaries explicitly from both parents.
            baby.isFounder = false;
            baby.genome = Genome.Child(mother.genome, father.genome, rand);
            baby.brain = AgentBrain.ChildFrom(mother.brain, father.brain, rand);
            // Blended neural bias weights with tiny drift (explicit CK3-style bloodline hook).
            for (int i = 0; i < baby.brain.b1.Length; i++)
                baby.brain.b1[i] = (mother.brain.b1[i] + father.brain.b1[i]) * 0.5f + rand.Gauss() * 0.05f;
            for (int i = 0; i < baby.brain.b3.Length; i++)
                baby.brain.b3[i] = (mother.brain.b3[i] + father.brain.b3[i]) * 0.5f + rand.Gauss() * 0.06f;
            baby.lifespan = 68f + baby.genome.longevity * 28f + rand.NextFloat() * 8f;
            baby.health = 80f; baby.maxHealth = 100f;
            baby.hunger = 10f + rand.NextFloat() * 8f;
            baby.food = 0f;
            baby.motherId = mother.id;
            baby.fatherId = father.id;
            // Trauma traits can be passed down the bloodline.
            if (mother.copingTrait != CopingTrait.None && rand.NextFloat() < 0.22f) baby.copingTrait = mother.copingTrait;
            else if (father.copingTrait != CopingTrait.None && rand.NextFloat() < 0.22f) baby.copingTrait = father.copingTrait;
            baby.x = x; baby.z = z; baby.y = SimMath.GroundHeight(x, z);
            agents.Add(baby);
            mother.childrenCount++;
            father.childrenCount++;
            birthsTotal++;
            bool royal = mother.isLeader || father.isLeader ||
                         (rulerId >= 0 && (mother.id == rulerId || father.id == rulerId));
            if (firstBirthLogged == 0)
            {
                firstBirthLogged = 1;
                Log("A Child of the Kin", baby.name + " is born to " + mother.name + " and " + father.name + " — the first child of the valley, and the first born with a mind that is neither parent's.", "birth", true);
            }
            else if (royal)
            {
                Log("A Royal Birth", baby.name + " is born to " + mother.name + " and " + father.name + " of the " + clan.name + ". The clan marks the child as noble-born, and the line of succession stirs.", "birth", true);
            }
            else
            {
                Log("A Birth in the Clan", baby.name + " is born to " + mother.name + " and " + father.name + " of the " + clan.name + ". Another mouth, another pair of hands.", "birth", false);
            }
            return baby;
        }
    }
}
