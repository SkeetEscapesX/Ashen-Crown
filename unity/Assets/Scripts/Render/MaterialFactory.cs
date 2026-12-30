using UnityEngine;
using UnityEngine.Rendering;

namespace AshenCrown
{
    /// <summary>
    /// Creates pipeline-aware PBR materials. Uses HDRP/Lit when an HDRP pipeline asset is
    /// active, Standard otherwise, so the Unity build renders in both configurations.
    /// </summary>
    public static class MaterialFactory
    {
        private static bool? _hdrp;

        public static bool IsHdrp
        {
            get
            {
                if (_hdrp.HasValue) return _hdrp.Value;
                RenderPipelineAsset rp = GraphicsSettings.currentRenderPipeline;
                _hdrp = rp != null && rp.GetType().Name.ToLowerInvariant().Contains("hdrender");
                return _hdrp.Value;
            }
        }

        public static Shader PbrShader()
        {
            if (IsHdrp)
            {
                Shader h = Shader.Find("HDRP/Lit");
                if (h != null) return h;
            }
            Shader s = Shader.Find("Standard");
            if (s != null) return s;
            Shader d = Shader.Find("Legacy Shaders/Diffuse");
            if (d != null) return d;
            return Shader.Find("Sprites/Default");
        }

        public static Material Pbr(Color color, float smoothness = 0.35f, float metallic = 0f, Texture2D albedo = null, Texture2D normal = null, Color? emission = null)
        {
            Shader sh = PbrShader();
            Material m = new Material(sh);
            m.enableInstancing = true;
            if (IsHdrp && sh.name.StartsWith("HDRP"))
            {
                if (m.HasProperty("_BaseColor")) m.SetColor("_BaseColor", color);
                if (m.HasProperty("_Smoothness")) m.SetFloat("_Smoothness", smoothness);
                if (m.HasProperty("_Metallic")) m.SetFloat("_Metallic", metallic);
                if (albedo != null && m.HasProperty("_BaseColorMap")) m.SetTexture("_BaseColorMap", albedo);
                if (normal != null && m.HasProperty("_NormalMap")) m.SetTexture("_NormalMap", normal);
                if (emission.HasValue && m.HasProperty("_EmissiveColor"))
                {
                    m.SetColor("_EmissiveColor", emission.Value * 2f);
                    m.EnableKeyword("_EMISSIVE_COLOR");
                }
            }
            else
            {
                if (m.HasProperty("_Color")) m.SetColor("_Color", color);
                if (m.HasProperty("_Glossiness")) m.SetFloat("_Glossiness", smoothness);
                if (m.HasProperty("_Metallic")) m.SetFloat("_Metallic", metallic);
                if (albedo != null) m.mainTexture = albedo;
                if (normal != null && m.HasProperty("_BumpMap")) { m.SetTexture("_BumpMap", normal); m.EnableKeyword("_NORMALMAP"); }
                if (emission.HasValue)
                {
                    m.EnableKeyword("_EMISSION");
                    if (m.HasProperty("_EmissionColor")) m.SetColor("_EmissionColor", emission.Value * 1.8f);
                    m.globalIlluminationFlags = MaterialGlobalIlluminationFlags.RealtimeEmissive;
                }
            }
            return m;
        }

        public static Material Emissive(Color color, float intensity = 2f)
        {
            Color e = color * intensity;
            return Pbr(color, 0.4f, 0f, null, null, e);
        }

        public static Material Unlit(Color color, bool transparent = false)
        {
            Shader sh = null;
            if (IsHdrp) sh = Shader.Find("HDRP/Unlit");
            if (sh == null) sh = Shader.Find("Sprites/Default");
            if (sh == null) sh = Shader.Find("Particles/Standard Unlit");
            if (sh == null) sh = Shader.Find("Unlit/Color");
            Material m = new Material(sh);
            if (IsHdrp && sh.name.StartsWith("HDRP"))
            {
                if (m.HasProperty("_BaseColor")) m.SetColor("_BaseColor", color);
                if (transparent && m.HasProperty("_SurfaceType")) m.SetFloat("_SurfaceType", 1f);
                if (m.HasProperty("_BlendMode")) m.SetFloat("_BlendMode", 0f);
                if (transparent) m.EnableKeyword("_SURFACE_TYPE_TRANSPARENT");
            }
            else
            {
                m.color = color;
            }
            return m;
        }

        public static Material Custom(string shaderName, Color fallbackColor)
        {
            // The bespoke terrain/water/foliage/sky/post shaders are Built-in Render Pipeline
            // CG shaders. When an HDRP asset is active, fall back to HDRP/Lit PBR materials so
            // the valley still renders correctly (HDRP volume setup is described in
            // Assets/Settings/HDRP/AshenCrown_HDRP_Spec.md).
            if (IsHdrp) return Pbr(fallbackColor);
            Shader sh = Resources.Load<Shader>("Shaders/" + shaderName);
            if (sh == null) sh = Shader.Find("Ashen/" + shaderName);
            if (sh == null)
            {
                // Fallback to pipeline PBR when custom shader cannot be loaded
                return Pbr(fallbackColor);
            }
            Material m = new Material(sh);
            if (m.HasProperty("_Color")) m.SetColor("_Color", fallbackColor);
            if (m.HasProperty("_BaseColor")) m.SetColor("_BaseColor", fallbackColor);
            return m;
        }

        public static Texture2D SolidTexture(Color color, int size = 8)
        {
            Texture2D tex = new Texture2D(size, size, TextureFormat.RGBA32, false);
            Color32[] px = new Color32[size * size];
            Color32 c = color;
            for (int i = 0; i < px.Length; i++) px[i] = c;
            tex.SetPixels32(px);
            tex.Apply();
            tex.wrapMode = TextureWrapMode.Clamp;
            return tex;
        }

        public static Texture2D SoftDisc(int size = 64)
        {
            Texture2D tex = new Texture2D(size, size, TextureFormat.RGBA32, false);
            Color[] px = new Color[size * size];
            float half = size * 0.5f;
            for (int y = 0; y < size; y++)
            {
                for (int x = 0; x < size; x++)
                {
                    float dx = (x - half) / half, dy = (y - half) / half;
                    float r = Mathf.Sqrt(dx * dx + dy * dy);
                    float a = Mathf.Clamp01(1f - r);
                    px[y * size + x] = new Color(1f, 1f, 1f, a * a);
                }
            }
            tex.SetPixels(px);
            tex.Apply();
            return tex;
        }

        /// <summary>Soft smoky noise texture used for mist, smoke and rain streaks.</summary>
        public static Texture2D WispTexture(int size = 96)
        {
            Texture2D tex = new Texture2D(size, size, TextureFormat.RGBA32, false);
            Color[] px = new Color[size * size];
            float half = size * 0.5f;
            for (int y = 0; y < size; y++)
            {
                for (int x = 0; x < size; x++)
                {
                    float dx = (x - half) / half, dy = (y - half) / half;
                    float r = Mathf.Sqrt(dx * dx + dy * dy);
                    float a = Mathf.Clamp01(1f - r);
                    px[y * size + x] = new Color(1f, 1f, 1f, a * a * a);
                }
            }
            tex.SetPixels(px);
            tex.Apply();
            return tex;
        }
    }
}
