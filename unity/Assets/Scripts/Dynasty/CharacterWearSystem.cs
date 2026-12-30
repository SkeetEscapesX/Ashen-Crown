using UnityEngine;

namespace AshenCrown
{
    /// <summary>
    /// Dynamic character wear evaluated every few seconds: mud splatters from
    /// wet churned ground and building work, battle-scar decals, and hair graying
    /// over decades of survival. The renderer reads these 0..1 values.
    /// </summary>
    public partial class SimulationController
    {
        public void UpdateCharacterWear(NeuralAgent a, float dt)
        {
            if (a.dead) return;
            a.wearUpdateTimer -= dt;
            if (a.wearUpdateTimer > 0f) return;
            a.wearUpdateTimer = 1.5f + rand.NextFloat() * 1.5f;

            float ageFactor = SimMath.Clamp01((a.age - 24f) / 54f);
            float terrainMud = SimMath.Clamp01((mud * 0.75f + wet * 0.3f) + (seasonIndex == 2 ? 0.08f : 0f));
            float workMud = (a.action == ActionKind.Build || a.action == ActionKind.Gather || a.action == ActionKind.Forage) ? 0.18f : 0f;
            if (rainPrecip() > 0.05f) workMud += 0.1f;
            float mudTarget = SimMath.Clamp01(terrainMud + workMud + (a.copingTrait == CopingTrait.Flagellant ? 0.08f : 0f));
            // mud slowly dries when the weather is dry, but work keeps re-applying it
            if (weatherMudWash(dt))
            {
                a.wearMud = Mathf.MoveTowards(a.wearMud, workMud * 0.5f, 0.03f);
            }
            else
            {
                a.wearMud = Mathf.MoveTowards(a.wearMud, mudTarget, 0.08f);
            }

            float scarTarget = Mathf.Clamp01(a.scars * 0.24f + (a.health < 55f ? 0.25f : 0f));
            a.wearScars = Mathf.MoveTowards(a.wearScars, scarTarget, 0.12f);
            float bloodTarget = (a.health < 65f && a.PainLevel > 0.25f) ? 0.45f : 0f;
            a.wearBlood = Mathf.MoveTowards(a.wearBlood, bloodTarget, 0.08f);

            a.hairGray = SimMath.Clamp01(ageFactor * 0.85f + a.scars * 0.035f + (a.fear > 80f ? 0.08f : 0f));
        }

        private float rainPrecip() { return precip; }

        private bool weatherMudWash(float dt)
        {
            return precip < 0.04f && !(seasonIndex == 3);
        }
    }
}
