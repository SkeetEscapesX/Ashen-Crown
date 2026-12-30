using System;
using UnityEngine;

namespace AshenCrown
{
    public static class BrainConstants
    {
        public const int In = 18;
        public const int Hid = 10;
        public const int Out = 8;
        public static readonly string[] InputNames =
        {
            "Hunger", "Cold", "Weariness", "Fear", "Pain", "Dominance", "Greed", "Loyalty",
            "Food", "Wood", "Stone", "Ore", "Threat", "Water", "Home", "Dark", "Crowd", "Curiosity"
        };
        public static readonly string[] OutputNames = { "Forage", "Gather", "Rest", "Socialize", "Build", "Craft", "Attack", "Flee" };
        public static readonly ActionKind[] Actions =
        {
            ActionKind.Forage, ActionKind.Gather, ActionKind.Rest, ActionKind.Socialize,
            ActionKind.Build, ActionKind.Craft, ActionKind.Attack, ActionKind.Flee
        };
    }

    /// <summary>
    /// 18-sense → 10-node recurrent hidden layer → 8-drive neural brain.
    /// Ported one-to-one from the web simulation with no per-tick GC allocations:
    /// all buffers are preallocated, activations are tanh, and plasticity uses
    /// reward-modulated Hebbian eligibility traces.
    /// </summary>
    public class AgentBrain
    {
        public const int In = BrainConstants.In;
        public const int Hid = BrainConstants.Hid;
        public const int Out = BrainConstants.Out;

        public readonly float[] w1 = new float[Hid * In];
        public readonly float[] w2 = new float[Hid * Hid];
        public readonly float[] w3 = new float[Out * Hid];
        public readonly float[] b1 = new float[Hid];
        public readonly float[] b3 = new float[Out];
        public readonly byte[] m1 = new byte[Hid * In];
        public readonly byte[] m2 = new byte[Hid * Hid];
        public readonly byte[] m3 = new byte[Out * Hid];

        public readonly float[] hidden = new float[Hid];
        public readonly float[] prevHidden = new float[Hid];
        public readonly float[] inputs = new float[In];
        public readonly float[] outputs = new float[Out];
        public readonly float[] trace1 = new float[Hid * In];
        public readonly float[] trace3 = new float[Out * Hid];
        public int age;
        public float accumulatedReward;

        public AgentBrain(bool blank = false)
        {
            if (!blank) Randomize();
        }

        public void Randomize()
        {
            unchecked
            {
                for (int i = 0; i < m1.Length; i++)
                {
                    m1[i] = (byte)(UnityEngine.Random.value < 0.5f ? 1 : 0);
                    w1[i] = m1[i] == 1 ? RandGauss() * 0.85f : 0f;
                }
                for (int i = 0; i < m2.Length; i++)
                {
                    m2[i] = (byte)(UnityEngine.Random.value < 0.35f ? 1 : 0);
                    w2[i] = m2[i] == 1 ? RandGauss() * 0.55f : 0f;
                }
                for (int i = 0; i < m3.Length; i++)
                {
                    m3[i] = (byte)(UnityEngine.Random.value < 0.55f ? 1 : 0);
                    w3[i] = m3[i] == 1 ? RandGauss() * 0.7f : 0f;
                }
                for (int i = 0; i < b1.Length; i++) b1[i] = RandGauss() * 0.12f;
                for (int i = 0; i < b3.Length; i++) b3[i] = RandGauss() * 0.16f;
            }
        }

        private static float RandGauss()
        {
            double u = Math.Max(1e-7, UnityEngine.Random.value);
            double v = UnityEngine.Random.value;
            return (float)(Math.Sqrt(-2.0 * Math.Log(u)) * Math.Cos(2.0 * Math.PI * v));
        }

        /// <summary>Blend neural topology, bias weights and traces from both parents, with drift.</summary>
        public static AgentBrain ChildFrom(AgentBrain ma, AgentBrain mb, Mulberry32 r)
        {
            AgentBrain b = new AgentBrain(true);
            for (int i = 0; i < b.m1.Length; i++)
            {
                byte pick = r.Chance(0.5f) ? ma.m1[i] : mb.m1[i];
                b.m1[i] = (byte)(r.Chance(0.035f) ? 1 - pick : pick);
                float v = (pick == 1 ? (ma.w1[i] + mb.w1[i]) * 0.5f : 0f) + (r.NextFloat() - 0.5f) * 0.55f + r.Gauss() * 0.16f;
                b.w1[i] = b.m1[i] == 1 ? SimMath.Clamp(v, -3.2f, 3.2f) : 0f;
            }
            for (int i = 0; i < b.m2.Length; i++)
            {
                byte pick = r.Chance(0.5f) ? ma.m2[i] : mb.m2[i];
                b.m2[i] = (byte)(r.Chance(0.045f) ? 1 - pick : pick);
                float v = (pick == 1 ? (ma.w2[i] + mb.w2[i]) * 0.5f : 0f) + (r.NextFloat() - 0.5f) * 0.45f + r.Gauss() * 0.12f;
                b.w2[i] = b.m2[i] == 1 ? SimMath.Clamp(v, -3f, 3f) : 0f;
            }
            for (int i = 0; i < b.m3.Length; i++)
            {
                byte pick = r.Chance(0.5f) ? ma.m3[i] : mb.m3[i];
                b.m3[i] = (byte)(r.Chance(0.035f) ? 1 - pick : pick);
                float v = (pick == 1 ? (ma.w3[i] + mb.w3[i]) * 0.5f : 0f) + (r.NextFloat() - 0.5f) * 0.5f + r.Gauss() * 0.14f;
                b.w3[i] = b.m3[i] == 1 ? SimMath.Clamp(v, -3.2f, 3.2f) : 0f;
            }
            for (int i = 0; i < b.b1.Length; i++) b.b1[i] = (r.Chance(0.5f) ? ma.b1[i] : mb.b1[i]) + r.Gauss() * 0.06f;
            for (int i = 0; i < b.b3.Length; i++) b.b3[i] = (r.Chance(0.5f) ? ma.b3[i] : mb.b3[i]) + r.Gauss() * 0.07f;
            b.age = Math.Max(ma.age, mb.age) + 1;
            return b;
        }

        /// <summary>Forward pass — writes into reused buffers, returns the internal outputs array.</summary>
        public float[] Forward(float[] inp)
        {
            int i = 0;
            for (; i < In; i++) inputs[i] = inp[i];
            for (int h = 0; h < Hid; h++)
            {
                float sum = b1[h];
                int off2 = h * Hid;
                for (int j = 0; j < Hid; j++) sum += w2[off2 + j] * prevHidden[j];
                int off = h * In;
                for (int k = 0; k < In; k++) sum += w1[off + k] * inputs[k];
                hidden[h] = (float)Math.Tanh(sum * 0.9f + 0.08f * Math.Sin(age + h));
            }
            for (int o = 0; o < Out; o++)
            {
                float sum = b3[o];
                int off = o * Hid;
                for (int h = 0; h < Hid; h++) sum += w3[off + h] * hidden[h];
                outputs[o] = (float)Math.Tanh(sum);
            }
            for (int h = 0; h < Hid; h++)
            {
                int off1 = h * In;
                float ht = hidden[h] * 0.3f;
                for (int k = 0; k < In; k++)
                {
                    int idx = off1 + k;
                    trace1[idx] = trace1[idx] * 0.86f + ht * inputs[k];
                }
            }
            for (int o = 0; o < Out; o++)
            {
                int off3 = o * Hid;
                float ot = outputs[o] * 0.3f;
                for (int h = 0; h < Hid; h++)
                {
                    int idx = off3 + h;
                    trace3[idx] = trace3[idx] * 0.86f + ot * hidden[h];
                }
            }
            for (int h = 0; h < Hid; h++) prevHidden[h] = hidden[h];
            age++;
            return outputs;
        }

        /// <summary>Reward-modulated Hebbian update. GC-free.</summary>
        public void Reinforce(float reward)
        {
            if (float.IsNaN(reward) || Math.Abs(reward) < 0.001f) return;
            float r = SimMath.Clamp(reward, -8f, 14f);
            const float lr = 0.012f;
            float k = lr * r * 6f;
            for (int i = 0; i < w1.Length; i++) if (m1[i] == 1) w1[i] = SimMath.Clamp(w1[i] + k * trace1[i], -3.2f, 3.2f);
            for (int i = 0; i < w3.Length; i++) if (m3[i] == 1) w3[i] = SimMath.Clamp(w3[i] + k * trace3[i], -3.2f, 3.2f);
            accumulatedReward += r;
        }
    }
}
