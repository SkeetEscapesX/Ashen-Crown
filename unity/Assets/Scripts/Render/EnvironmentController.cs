using UnityEngine;
using UnityEngine.Rendering;

namespace AshenCrown
{
    /// <summary>
    /// Drives the gloomy Warhammer-style overcast sky, sun/moon arc, fog, weather
    /// particles (rain, snow, river mist), global shader colours and skybox-based
    /// dynamic environment lighting (ambient + reflections).
    /// </summary>
    public class EnvironmentController : MonoBehaviour
    {
        public static float GlobalWind = 1f;

        public Light sun;
        public Light moon;
        public Light flashLight;
        public Material skyboxMat;
        public Material terrainMat;
        public Material waterMat;
        public Material foliageMat;

        private ParticleSystem rain;
        private ParticleSystem snow;
        private ParticleSystem mist;
        private ParticleSystem embers;
        private float envTick;
        private float weatherTime;
        private float lastFlashSerial;
        private float flashLife;
        private float sunScale = 1f;
        private float moonScale = 1f;
        private float pointLightScale = 1f;
        private LineRenderer lightningBolt;
        private Color skyColor = new Color(0.36f, 0.38f, 0.39f);
        private Color sourceFogColor = new Color(0.34f, 0.35f, 0.34f);

        public void Setup(Transform parent, SimulationController sim, Material terrainPom, Material riverWater, Material foliage)
        {
            transform.SetParent(parent, false);
            terrainMat = terrainPom;
            waterMat = riverWater;
            foliageMat = foliage;

            // HDRP light units are physical (lux for directional, lumen for punctual)
            if (MaterialFactory.IsHdrp)
            {
                sunScale = 100000f;
                moonScale = 600f;
                pointLightScale = 120000f;
            }

            GameObject sunGo = new GameObject("Sun");
            sunGo.transform.SetParent(transform, false);
            sun = sunGo.AddComponent<Light>();
            sun.type = LightType.Directional;
            sun.color = new Color(0.82f, 0.80f, 0.74f);
            sun.intensity = 1.15f * sunScale;
            sun.shadows = LightShadows.Soft;
            sun.shadowStrength = 0.86f;
            sun.shadowBias = 0.04f;
            sun.shadowNormalBias = 0.35f;
            sun.shadowNearPlane = 0.2f;

            GameObject moonGo = new GameObject("Moon");
            moonGo.transform.SetParent(transform, false);
            moon = moonGo.AddComponent<Light>();
            moon.type = LightType.Directional;
            moon.color = new Color(0.55f, 0.64f, 0.82f);
            moon.intensity = 0.25f * moonScale;
            moon.shadows = LightShadows.None;

            skyboxMat = MaterialFactory.Custom("AshenSkybox", new Color(0.2f, 0.22f, 0.24f));
            if (skyboxMat != null) RenderSettings.skybox = skyboxMat;

            RenderSettings.ambientMode = AmbientMode.Trilight;
            RenderSettings.fog = true;
            RenderSettings.fogMode = FogMode.ExponentialSquared;
            RenderSettings.fogDensity = 0.0075f;
            RenderSettings.defaultReflectionMode = DefaultReflectionMode.Skybox;
            RenderSettings.reflectionIntensity = 0.85f;

            GameObject flashGo = new GameObject("LightningFlash");
            flashGo.transform.SetParent(transform, false);
            flashLight = flashGo.AddComponent<Light>();
            flashLight.type = LightType.Point;
            flashLight.range = 55f;
            flashLight.intensity = 0f;
            flashLight.color = new Color(0.82f, 0.90f, 1f);
            flashLight.shadows = LightShadows.None;

            lightningBolt = flashGo.AddComponent<LineRenderer>();
            lightningBolt.positionCount = 2;
            lightningBolt.startWidth = 0.6f;
            lightningBolt.endWidth = 0.12f;
            lightningBolt.material = MaterialFactory.Unlit(new Color(0.85f, 0.92f, 1f, 1f));
            lightningBolt.enabled = false;

            BuildParticles();
        }

        private void BuildParticles()
        {
            Texture2D discTex = MaterialFactory.SoftDisc(64);
            Material rainMat = MaterialFactory.Unlit(new Color(0.72f, 0.78f, 0.84f, 0.45f));
            Material snowMat = MaterialFactory.Unlit(new Color(0.92f, 0.95f, 1f, 0.85f));
            Material mistMat = MaterialFactory.Unlit(new Color(0.58f, 0.62f, 0.64f, 0.16f));
            Material emberMat = MaterialFactory.Unlit(new Color(1f, 0.55f, 0.2f, 0.9f));

            rain = CreateParticleSystem("Rain", rainMat, 2600, 1.1f, 1.2f, 18f, new Vector3(80f, 36f, 80f), 14f, ParticleSystemRenderMode.Stretch);
            snow = CreateParticleSystem("Snow", snowMat, 2200, 6f, 0.18f, 0.7f, new Vector3(80f, 34f, 80f), 8f, ParticleSystemRenderMode.Billboard);
            mist = CreateParticleSystem("RiverMist", mistMat, 160, 18f, 11f, 0.15f, new Vector3(120f, 3f, 120f), 6f, ParticleSystemRenderMode.Billboard);
            embers = CreateParticleSystem("Embers", emberMat, 160, 2.6f, 0.07f, 0.55f, new Vector3(40f, 3f, 40f), 5f, ParticleSystemRenderMode.Billboard);
            if (mist != null)
            {
                var main = mist.main;
                main.startColor = new Color(0.58f, 0.62f, 0.64f, 0.14f);
                var shape = mist.shape;
                shape.shapeType = ParticleSystemShapeType.Box;
                shape.scale = new Vector3(1f, 0.08f, 1f);
            }
        }

        private ParticleSystem CreateParticleSystem(string name, Material mat, int maxParticles, float lifetime, float size, float speed, Vector3 box, float rate, ParticleSystemRenderMode renderMode)
        {
            GameObject go = new GameObject(name);
            go.transform.SetParent(transform, false);
            ParticleSystem ps = go.AddComponent<ParticleSystem>();
            ps.Stop(true, ParticleSystemStopBehavior.StopEmittingAndClear);
            var main = ps.main;
            main.loop = true;
            main.playOnAwake = false;
            main.maxParticles = maxParticles;
            main.startLifetime = new ParticleSystem.MinMaxCurve(lifetime * 0.65f, lifetime * 1.25f);
            main.startSpeed = new ParticleSystem.MinMaxCurve(speed * 0.6f, speed * 1.3f);
            main.startSize = new ParticleSystem.MinMaxCurve(size * 0.6f, size * 1.5f);
            main.simulationSpace = ParticleSystemSimulationSpace.World;
            main.startColor = Color.white;
            var emission = ps.emission;
            emission.enabled = true;
            emission.rateOverTime = rate;
            var shape = ps.shape;
            shape.enabled = true;
            shape.shapeType = ParticleSystemShapeType.Box;
            shape.scale = box;
            var renderer = go.GetComponent<ParticleSystemRenderer>();
            renderer.renderMode = renderMode;
            renderer.sharedMaterial = mat;
            if (renderMode == ParticleSystemRenderMode.Stretch) renderer.lengthScale = 6f;
            ps.Play();
            return ps;
        }

        public void UpdateEnvironment(float dt, SimulationController sim, Camera cam)
        {
            weatherTime += dt;
            GlobalWind = sim.wind;

            float hour = sim.hour;
            float day = sim.dayFactor;
            float night = sim.nightFactor;
            float overcast = Mathf.Clamp01(0.6f + sim.precip * 0.35f + (sim.snowCover > 0.3f ? 0.15f : 0f) + (sim.seasonIndex == 3 || sim.seasonIndex == 2 ? 0.12f : 0f));
            float winter = sim.snowCover;

            // Compute the sun's arc
            float dayT = Mathf.Clamp01((hour - 5.5f) / 13f);
            float elevation = Mathf.Sin(dayT * Mathf.PI) * 58f - 4f;
            float azimuth = 95f + hour * 15f;
            Vector3 toSun = Quaternion.Euler(elevation, azimuth, 0f) * Vector3.up;
            if (sun != null)
            {
                sun.transform.rotation = Quaternion.LookRotation(-toSun, Vector3.up);
                float warm = Mathf.Clamp01(1f - Mathf.Abs(hour - 7f) / 4f) + Mathf.Clamp01(1f - Mathf.Abs(hour - 18f) / 4f);
                Color sunCol = Color.Lerp(new Color(0.78f, 0.80f, 0.82f), new Color(0.95f, 0.72f, 0.48f), warm * 0.65f);
                sun.color = sunCol;
                sun.intensity = Mathf.Lerp(0f, 1.25f, day) * Mathf.Lerp(1f, 0.36f, overcast) * Mathf.Lerp(1f, 0.72f, winter) * sunScale;
            }
            Vector3 toMoon = Quaternion.Euler(34f, azimuth + 180f, 0f) * Vector3.up;
            if (moon != null)
            {
                moon.transform.rotation = Quaternion.LookRotation(-toMoon, Vector3.up);
                moon.intensity = Mathf.Lerp(0.35f, 0.05f, day) * (1f - overcast * 0.45f) * moonScale;
            }

            // Palette — the gloomy overcast look of the concept art
            Color horizonDay = new Color(0.47f, 0.48f, 0.46f);
            Color zenithDay = new Color(0.16f, 0.19f, 0.23f);
            Color horizonNight = new Color(0.09f, 0.11f, 0.15f);
            Color zenithNight = new Color(0.025f, 0.035f, 0.055f);
            Color horizon = Color.Lerp(horizonNight, horizonDay, day);
            Color zenith = Color.Lerp(zenithNight, zenithDay, day);
            Color overcastTint = new Color(0.26f, 0.28f, 0.30f);
            horizon = Color.Lerp(horizon, overcastTint, overcast * 0.55f);
            zenith = Color.Lerp(zenith, overcastTint * 0.72f, overcast * 0.5f);
            if (winter > 0.05f)
            {
                horizon = Color.Lerp(horizon, new Color(0.58f, 0.63f, 0.68f), winter * 0.5f);
                zenith = Color.Lerp(zenith, new Color(0.24f, 0.28f, 0.34f), winter * 0.5f);
            }
            skyColor = Color.Lerp(horizon, zenith, 0.35f);
            sourceFogColor = Color.Lerp(new Color(0.07f, 0.08f, 0.10f), new Color(0.40f, 0.41f, 0.41f), day);
            sourceFogColor = Color.Lerp(sourceFogColor, new Color(0.34f, 0.37f, 0.40f), winter * 0.45f);

            if (skyboxMat != null)
            {
                if (skyboxMat.HasProperty("_ZenithColor")) skyboxMat.SetColor("_ZenithColor", zenith);
                if (skyboxMat.HasProperty("_HorizonColor")) skyboxMat.SetColor("_HorizonColor", horizon);
                if (skyboxMat.HasProperty("_GroundColor")) skyboxMat.SetColor("_GroundColor", sourceFogColor * 0.5f);
                if (skyboxMat.HasProperty("_CloudColor")) skyboxMat.SetColor("_CloudColor", Color.Lerp(new Color(0.18f, 0.20f, 0.22f), new Color(0.46f, 0.48f, 0.50f), day));
                if (skyboxMat.HasProperty("_CloudShadow")) skyboxMat.SetColor("_CloudShadow", Color.Lerp(new Color(0.03f, 0.04f, 0.05f), new Color(0.15f, 0.16f, 0.18f), day));
                if (skyboxMat.HasProperty("_SunColor")) skyboxMat.SetColor("_SunColor", new Color(0.90f, 0.78f, 0.58f));
                if (skyboxMat.HasProperty("_SunDir")) skyboxMat.SetVector("_SunDir", toSun);
                if (skyboxMat.HasProperty("_MoonDir")) skyboxMat.SetVector("_MoonDir", toMoon);
                if (skyboxMat.HasProperty("_Night")) skyboxMat.SetFloat("_Night", night);
                if (skyboxMat.HasProperty("_Overcast")) skyboxMat.SetFloat("_Overcast", overcast);
            }

            RenderSettings.fog = true;
            RenderSettings.fogColor = sourceFogColor;
            float fogBoost = 1f + sim.precip * 1.8f + winter * 0.4f + (hour < 8f || hour > 18f ? 0.5f : 0f);
            RenderSettings.fogDensity = 0.0068f * fogBoost;
            RenderSettings.ambientSkyColor = zenith * Mathf.Lerp(0.35f, 1f, day) * 1.1f;
            RenderSettings.ambientEquatorColor = horizon * Mathf.Lerp(0.3f, 0.85f, day);
            RenderSettings.ambientGroundColor = new Color(0.08f, 0.075f, 0.065f) * Mathf.Lerp(0.5f, 1f, day);
            RenderSettings.ambientIntensity = 1.05f;
            RenderSettings.fogMode = FogMode.ExponentialSquared;

            Shader.SetGlobalColor("_AshenSkyColor", skyColor);
            Shader.SetGlobalColor("_AshenSunColor", new Color(0.95f, 0.80f, 0.58f) * Mathf.Lerp(0.1f, 1f, day));
            Shader.SetGlobalVector("_AshenSunDir", new Vector4(toSun.x, toSun.y, toSun.z, 0f));
            Shader.SetGlobalColor("_AshenFogColor", sourceFogColor);
            Shader.SetGlobalFloat("_AshenNight", night);
            Shader.SetGlobalFloat("_AshenWetness", sim.wet);
            Shader.SetGlobalFloat("_AshenSnow", sim.snowCover);

            if (terrainMat != null)
            {
                if (terrainMat.HasProperty("_SnowCover")) terrainMat.SetFloat("_SnowCover", sim.snowCover);
                if (terrainMat.HasProperty("_Wetness")) terrainMat.SetFloat("_Wetness", sim.wet);
            }
            if (waterMat != null)
            {
                if (waterMat.HasProperty("_Frozen")) waterMat.SetFloat("_Frozen", sim.frozen ? 1f : 0f);
                if (waterMat.HasProperty("_ShallowColor")) waterMat.SetColor("_ShallowColor", Color.Lerp(new Color(0.17f, 0.24f, 0.24f), new Color(0.30f, 0.34f, 0.34f), sim.wet * 0.5f));
            }
            if (foliageMat != null && foliageMat.HasProperty("_AshenSeasonDry"))
                foliageMat.SetFloat("_AshenSeasonDry", sim.seasonIndex == 2 ? 0.85f : sim.seasonIndex == 3 ? 0.55f : sim.seasonIndex == 0 ? 0.2f : 0.05f);

            // Weather particles follow the camera focus
            Vector3 focus = cam != null ? cam.transform.position + cam.transform.forward * 25f : Vector3.zero;
            focus.y = 0f;
            if (rain != null)
            {
                var em = rain.emission;
                em.rateOverTime = sim.raining ? 900f : 0f;
                rain.transform.position = focus + new Vector3(0f, 24f, 0f);
            }
            if (snow != null)
            {
                var em = snow.emission;
                em.rateOverTime = sim.snowCover > 0.35f ? 520f : 0f;
                snow.transform.position = focus + new Vector3(0f, 22f, 0f);
            }
            if (mist != null)
            {
                mist.transform.position = new Vector3(focus.x, SimMath.WaterY + 1.4f, focus.z);
                var em = mist.emission;
                em.rateOverTime = 14f + (hour < 9f || hour > 17f ? 14f : 0f) + sim.wet * 10f;
            }
            if (embers != null)
            {
                embers.transform.position = focus + Vector3.up * 1.5f;
                var em = embers.emission;
                em.rateOverTime = 10f;
            }

            // Skybox-driven dynamic ambient/reflections ("GI" pass in built-in mode)
            envTick -= dt;
            if (envTick <= 0f)
            {
                envTick = 1.5f;
                DynamicGI.UpdateEnvironment();
            }

            // Divine lightning flash
            if (sim.flashSerial != (int)lastFlashSerial)
            {
                lastFlashSerial = sim.flashSerial;
                Vector3 p = new Vector3(sim.flashX, SimMath.GroundHeight(sim.flashX, sim.flashZ), sim.flashZ);
                flashLight.transform.position = p + Vector3.up * 4f;
                flashLife = 1f;
                flashLight.intensity = 9f * pointLightScale;
                lightningBolt.enabled = true;
                lightningBolt.SetPosition(0, p + Vector3.up * 28f);
                lightningBolt.SetPosition(1, p + Vector3.up * 0.4f);
            }
            if (flashLight != null && flashLight.intensity > 0f)
            {
                flashLife = Mathf.Max(0f, flashLife - dt * (26f / 9f));
                flashLight.intensity = 9f * pointLightScale * flashLife;
                float t = 1f - flashLife;
                flashLight.transform.position += new Vector3(Mathf.Sin(t * 40f) * 0.16f, 0f, Mathf.Cos(t * 35f) * 0.16f);
                if (flashLife <= 0.005f) { flashLight.intensity = 0f; lightningBolt.enabled = false; }
            }
        }

        public Color FogColor { get { return sourceFogColor; } }
    }
}
