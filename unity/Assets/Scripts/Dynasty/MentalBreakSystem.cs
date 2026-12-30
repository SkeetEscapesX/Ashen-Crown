using UnityEngine;

namespace AshenCrown
{
    /// <summary>
    /// CK3-style trauma: when Fear, Pain or Hunger stay pinned near maximum,
    /// a severe stress break assigns one of four permanent coping traits:
    /// Flagellant, Paranoid, Reclusive or Berserk.
    /// </summary>
    public partial class SimulationController
    {
        public const float BreakFearThreshold = 86f;
        public const float BreakPainThreshold = 0.66f;
        public const float BreakHungerThreshold = 88f;
        public const float BreakHoldSeconds = 6f;

        public void UpdateMentalBreak(NeuralAgent a, float dt)
        {
            if (a.dead) return;
            if (a.mentalBreakCooldown > 0f) a.mentalBreakCooldown = Mathf.Max(0f, a.mentalBreakCooldown - dt);

            bool fearPinned = a.fear >= BreakFearThreshold;
            bool painPinned = a.PainLevel >= BreakPainThreshold;
            bool hungerPinned = a.hunger >= BreakHungerThreshold;

            a.stressFearTimer = fearPinned ? a.stressFearTimer + dt : Mathf.Max(0f, a.stressFearTimer - dt * 1.4f);
            a.stressPainTimer = painPinned ? a.stressPainTimer + dt : Mathf.Max(0f, a.stressPainTimer - dt * 1.4f);
            a.stressHungerTimer = hungerPinned ? a.stressHungerTimer + dt : Mathf.Max(0f, a.stressHungerTimer - dt * 1.4f);

            if (a.copingTrait != CopingTrait.None) return;
            if (a.mentalBreakCooldown > 0f) return;

            float worst = a.stressFearTimer;
            int dominant = 0; // 0 fear, 1 pain, 2 hunger
            if (a.stressPainTimer > worst) { worst = a.stressPainTimer; dominant = 1; }
            if (a.stressHungerTimer > worst) { worst = a.stressHungerTimer; dominant = 2; }
            if (worst < BreakHoldSeconds) return;

            CopingTrait trait;
            if (dominant == 0)
                trait = a.genome.aggression > 0.55f ? CopingTrait.Berserk : (a.genome.sociability < 0.42f ? CopingTrait.Reclusive : CopingTrait.Paranoid);
            else if (dominant == 1)
                trait = a.genome.aggression > 0.52f ? CopingTrait.Berserk : CopingTrait.Flagellant;
            else
                trait = a.genome.curiosity > 0.5f ? CopingTrait.Flagellant : CopingTrait.Reclusive;

            a.copingTrait = trait;
            a.mentalBreaks++;
            a.mentalBreakCooldown = 90f;
            a.stressFearTimer = 0f; a.stressPainTimer = 0f; a.stressHungerTimer = 0f;
            // The break leaves lasting scars and rewires behaviour.
            if (trait == CopingTrait.Flagellant) { a.scars = Mathf.Max(a.scars, 2); a.fear = Mathf.Max(0f, a.fear - 20f); }
            else if (trait == CopingTrait.Berserk) { a.dominance = Mathf.Min(100f, a.dominance + 12f); a.genome.aggression = Mathf.Min(0.98f, a.genome.aggression + 0.12f); }
            else if (trait == CopingTrait.Paranoid) { a.genome.sociability = Mathf.Max(0.05f, a.genome.sociability - 0.1f); }
            else if (trait == CopingTrait.Reclusive) { a.genome.sociability = Mathf.Max(0.05f, a.genome.sociability - 0.16f); }

            string traitLabel = TraitLabel(trait);
            Log("A Mind Breaks — " + traitLabel, a.name + " of the " + (clanMap.ContainsKey(a.clan) ? clanMap[a.clan].name : "valley") + " endures too much " +
                (dominant == 0 ? "dread" : dominant == 1 ? "pain" : "hunger") + " and is forever changed. " + TraitDescription(trait), "crisis", true);
        }

        public static string TraitLabel(CopingTrait trait)
        {
            switch (trait)
            {
                case CopingTrait.Flagellant: return "Flagellant";
                case CopingTrait.Paranoid: return "Paranoid";
                case CopingTrait.Reclusive: return "Reclusive";
                case CopingTrait.Berserk: return "Berserk";
                default: return "Steady";
            }
        }

        public static string TraitDescription(CopingTrait trait)
        {
            switch (trait)
            {
                case CopingTrait.Flagellant: return "They mortify the flesh and feast on little, seeking meaning in hunger and scars.";
                case CopingTrait.Paranoid: return "They trust no shadow and start at every whisper, certain betrayal is near.";
                case CopingTrait.Reclusive: return "They shun the fire-crowd and keep their own counsel behind shuttered doors.";
                case CopingTrait.Berserk: return "They answer fear with fury, charging where others flee.";
                default: return "";
            }
        }

        /// <summary>Applies coping-trait modifiers to the eight action drives (no allocations).</summary>
        public void ModifyBiasForTraits(NeuralAgent a, float[] bias)
        {
            switch (a.copingTrait)
            {
                case CopingTrait.Flagellant:
                    bias[2] += 0.15f; bias[0] -= 0.1f; bias[6] -= 0.06f;
                    break;
                case CopingTrait.Paranoid:
                    bias[7] += 0.25f; bias[3] -= 0.2f; bias[6] += 0.06f;
                    break;
                case CopingTrait.Reclusive:
                    bias[3] -= 0.5f; bias[2] += 0.1f;
                    break;
                case CopingTrait.Berserk:
                    bias[6] += 0.5f; bias[7] -= 0.3f;
                    break;
            }
        }
    }
}
