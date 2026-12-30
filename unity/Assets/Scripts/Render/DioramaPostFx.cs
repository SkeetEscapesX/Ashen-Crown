using UnityEngine;

namespace AshenCrown
{
    /// <summary>
    /// Screen-space grimdark post-processing: tilt-shift miniature blur, depth of field,
    /// depth-based ambient occlusion, bloom, film grade, vignette, grain and the
    /// high-altitude parchment map styling transition.
    /// </summary>
    [RequireComponent(typeof(Camera))]
    public class DioramaPostFx : MonoBehaviour
    {
        public Material postMaterial;
        public float bloomThreshold = 0.82f;
        public float bloomIntensity = 0.55f;
        public float exposure = 1.02f;
        public float contrast = 1.06f;
        public float saturation = 0.86f;
        public float vignette = 0.42f;
        public float grain = 0.028f;
        public Color tint = new Color(0.94f, 0.96f, 1.0f, 1f);

        [Header("Tilt-shift diorama lens")]
        public float focusY = 0.5f;
        public float focusBand = 0.28f;
        public float tiltBlur = 2.6f;
        public float focusDistance = 60f;
        public float dofRange = 18f;
        public float dofStrength = 0.85f;
        [Range(0f, 1f)] public float parchment = 0f;
        [Range(0f, 1f)] public float night = 0f;

        private Camera cam;

        private void Awake()
        {
            cam = GetComponent<Camera>();
            if (cam != null) cam.depthTextureMode |= DepthTextureMode.Depth;
            if (postMaterial == null)
            {
                postMaterial = MaterialFactory.Custom("AshenPostFX", Color.white);
            }
        }

        private void OnRenderImage(RenderTexture src, RenderTexture dst)
        {
            // HDRP owns post-processing through its Volume stack; this built-in stack steps aside.
            if (postMaterial == null || cam == null || MaterialFactory.IsHdrp)
            {
                Graphics.Blit(src, dst);
                return;
            }
            int w = Mathf.Max(64, src.width / 2);
            int h = Mathf.Max(64, src.height / 2);
            RenderTexture bloomA = RenderTexture.GetTemporary(w, h, 0, RenderTextureFormat.Default);
            RenderTexture bloomB = RenderTexture.GetTemporary(w, h, 0, RenderTextureFormat.Default);
            bloomA.filterMode = FilterMode.Bilinear;
            bloomB.filterMode = FilterMode.Bilinear;

            postMaterial.SetFloat("_BloomThreshold", bloomThreshold);
            Graphics.Blit(src, bloomA, postMaterial, 0);
            for (int i = 0; i < 3; i++)
            {
                postMaterial.SetVector("_BlurDir", new Vector4(1f + i * 0.6f, 0f, 0f, 0f));
                Graphics.Blit(bloomA, bloomB, postMaterial, 1);
                postMaterial.SetVector("_BlurDir", new Vector4(0f, 1f + i * 0.6f, 0f, 0f));
                Graphics.Blit(bloomB, bloomA, postMaterial, 1);
            }

            postMaterial.SetTexture("_BloomTex", bloomA);
            postMaterial.SetFloat("_FocusY", focusY);
            postMaterial.SetFloat("_FocusBand", focusBand);
            postMaterial.SetFloat("_TiltBlur", tiltBlur);
            postMaterial.SetFloat("_FocusDistance", focusDistance);
            postMaterial.SetFloat("_DofRange", dofRange);
            postMaterial.SetFloat("_DofStrength", dofStrength);
            postMaterial.SetFloat("_BloomIntensity", bloomIntensity);
            postMaterial.SetFloat("_Exposure", exposure);
            postMaterial.SetFloat("_Contrast", contrast);
            postMaterial.SetFloat("_Saturation", saturation);
            postMaterial.SetFloat("_Vignette", vignette);
            postMaterial.SetFloat("_Grain", grain);
            postMaterial.SetFloat("_Parchment", parchment);
            postMaterial.SetFloat("_AoStrength", 0.75f);
            postMaterial.SetFloat("_Night", night);
            postMaterial.SetColor("_TintColor", tint);
            Graphics.Blit(src, dst, postMaterial, 2);

            RenderTexture.ReleaseTemporary(bloomA);
            RenderTexture.ReleaseTemporary(bloomB);
        }
    }
}
