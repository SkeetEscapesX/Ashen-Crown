using UnityEngine;

namespace AshenCrown
{
    /// <summary>
    /// World math shared by the web simulation and the Unity port: the same valley,
    /// the same river, the same limits and the same deterministic random generator.
    /// </summary>
    public static class SimMath
    {
        public const float WaterY = 0.22f;
        public const float WorldScale = 2.5f;
        public const float WorldRadius = 45f * WorldScale;
        public const float WorldLimit = 104f;
        public const int MaxPop = 96;
        public const int StartPopPerClan = 12;
        public const float DayLength = 150f;
        public const float SeasonLength = 120f;
        public const float TruceDays = 30f;
        public const float NeutralBufferRadius = 34f;

        public static readonly Vector2 NeutralCenter = new Vector2(0f, 0f);
        public static readonly Vector2 RiverCrossing = new Vector2(-6f, 0f);
        public static readonly Vector2 FrontierMarketPos = new Vector2(7f, 3f);
        public static readonly Vector2 NeutralStoneCirclePos = new Vector2(-26f, 7f);
        public static readonly Vector2 NorthernCrags = new Vector2(6f, -64f);

        public static readonly string[] Seasons = { "Spring", "Summer", "Autumn", "Winter" };
        public static readonly string[] EraNames = { "Bare Hands", "First Sparks", "Flint & Timber", "Hearths & Furrows", "Iron & Ash", "Stone & Crown" };

        public static float RiverX(float z)
        {
            return -6f + Mathf.Sin(z * 0.03f) * 6.5f + Mathf.Sin(z * 0.085f) * 2.2f;
        }

        public static float HeightAt(float x, float z)
        {
            float baseH = 1.15f + Mathf.Sin(x * 0.032f) * 0.42f + Mathf.Cos(z * 0.028f) * 0.38f + Mathf.Sin((x + z) * 0.02f) * 0.3f;
            float dxC = x - NorthernCrags.x, dzC = z - NorthernCrags.y;
            float crags = 3.15f * Mathf.Exp(-((dxC * dxC + dzC * dzC) / 980f));
            float dxE = x - 68f, dzE = z - 8f;
            float eastRidge = 0.82f * Mathf.Exp(-((dxE * dxE + dzE * dzE) / 700f));
            float basin = -0.48f * Mathf.Exp(-((x * x + z * z) / 1600f));
            float d = Mathf.Abs(x - RiverX(z));
            float river = 2.05f * Mathf.Exp(-(d * d) / 24f);
            float edge = Mathf.Max(0f, Mathf.Sqrt(x * x + z * z) - (WorldLimit - 16f)) * 0.12f;
            return Mathf.Clamp(baseH + crags + eastRidge + basin - river - edge, -1.8f, 7.4f);
        }

        public static float GroundHeight(float x, float z)
        {
            return Mathf.Max(HeightAt(x, z), WaterY);
        }

        public static bool IsWater(float x, float z)
        {
            return HeightAt(x, z) < WaterY - 0.04f;
        }

        public static bool IsInNeutralBuffer(float x, float z, float pad = 0f)
        {
            float dx = x - NeutralCenter.x, dz = z - NeutralCenter.y;
            return Mathf.Sqrt(dx * dx + dz * dz) <= NeutralBufferRadius + pad;
        }

        public static float Clamp(float v, float lo, float hi) { return Mathf.Max(lo, Mathf.Min(hi, v)); }
        public static float Clamp01(float v) { return Clamp(v, 0f, 1f); }
        public static float Lerp(float a, float b, float t) { return a + (b - a) * t; }

        public static float Smooth(float a, float b, float x)
        {
            float t = Clamp01((x - a) / (b - a));
            return t * t * (3f - 2f * t);
        }

        public static float Dist(float ax, float az, float bx, float bz)
        {
            float dx = ax - bx, dz = az - bz;
            return Mathf.Sqrt(dx * dx + dz * dz);
        }

        public static Vector3 ClampWorld(Vector3 p)
        {
            float d = Mathf.Sqrt(p.x * p.x + p.z * p.z);
            if (d > WorldLimit)
            {
                float k = WorldLimit / d;
                p.x *= k; p.z *= k;
            }
            return p;
        }

        public static Color Hex(string hex)
        {
            Color c;
            if (!string.IsNullOrEmpty(hex) && hex[0] == '#') hex = hex.Substring(1);
            if (ColorUtility.TryParseHtmlString("#" + hex, out c)) return c;
            return new Color(0.79f, 0.64f, 0.36f, 1f);
        }

        public static string FormatNumber(float v)
        {
            return Mathf.RoundToInt(v).ToString();
        }
    }

    /// <summary>JavaScript-compatible mulberry32 PRNG.</summary>
    public class Mulberry32
    {
        private uint _a;

        public Mulberry32(int seed) { _a = (uint)seed; }

        public double NextDouble()
        {
            unchecked
            {
                _a += 0x6D2B79F5u;
                uint t = _a;
                t = (t ^ (t >> 15)) * (t | 1u);
                t = (t + (t ^ (t >> 7)) * (t | 61u)) ^ t;
                uint r = t ^ (t >> 14);
                return r / 4294967296.0;
            }
        }

        public float NextFloat() { return (float)NextDouble(); }
        public float Range(float a, float b) { return a + (b - a) * NextFloat(); }
        public int RangeInt(int minInclusive, int maxExclusive)
        {
            if (maxExclusive <= minInclusive) return minInclusive;
            return minInclusive + (int)(NextDouble() * (maxExclusive - minInclusive));
        }

        public bool Chance(float p) { return NextFloat() < p; }

        public float Gauss()
        {
            double u = System.Math.Max(1e-7, NextDouble());
            double v = NextDouble();
            return (float)(System.Math.Sqrt(-2.0 * System.Math.Log(u)) * System.Math.Cos(2.0 * System.Math.PI * v));
        }

        public T Pick<T>(System.Collections.Generic.IList<T> list)
        {
            if (list == null || list.Count == 0) return default(T);
            return list[RangeInt(0, list.Count)];
        }
    }
}
