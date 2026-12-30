using UnityEngine;

namespace AshenCrown
{
    /// <summary>Warm flickering fire light and lazily rising smoke for hearths and torches.</summary>
    public class FireFx : MonoBehaviour
    {
        public Light fireLight;
        public float baseIntensity = 2.1f;
        public float range = 9f;
        public float seed;

        private void Update()
        {
            if (fireLight == null) return;
            float t = Time.time * 7.5f + seed * 13.7f;
            float flicker = 0.78f + Mathf.PerlinNoise(t, seed * 5.1f) * 0.35f + Mathf.Sin(t * 2.1f) * 0.06f;
            fireLight.intensity = baseIntensity * flicker;
            fireLight.transform.localPosition = new Vector3(
                Mathf.Sin(t * 1.3f) * 0.08f,
                0f,
                Mathf.Cos(t * 1.7f) * 0.08f);
        }
    }
}
