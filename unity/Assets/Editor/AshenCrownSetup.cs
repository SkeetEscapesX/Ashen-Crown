using System;
using System.IO;
using System.Reflection;
using UnityEditor;
using UnityEditor.SceneManagement;
using UnityEngine;
using UnityEngine.SceneManagement;

namespace AshenCrown.EditorTools
{
    /// <summary>
    /// Zero-config project bootstrap for the Ashen Crown Unity port:
    /// - creates the playable Valley scene (with the AshenGame bootstrap object) on first open,
    /// - applies player settings (Linear colour space, product name, 16:9 default),
    /// - offers a best-effort HDRP grimdark Volume configurator that uses reflection so this
    ///   script compiles whether or not the HDRP package is installed.
    /// </summary>
    public static class AshenCrownSetup
    {
        public const string ScenePath = "Assets/Scenes/Valley.unity";
        public const string SpecPath = "Assets/Settings/HDRP/AshenCrown_HDRP_Spec.md";
        private const string VolumeProfilePath = "Assets/Settings/HDRP/AshenCrown_GrimdarkVolume.asset";
        private const string HdrpRuntimeAsm = "Unity.RenderPipelines.HighDefinition.Runtime";

        [InitializeOnLoadMethod]
        private static void Init()
        {
            EditorApplication.delayCall += OnEditorReady;
        }

        private static void OnEditorReady()
        {
            if (EditorApplication.isPlayingOrWillChangePlaymode || EditorApplication.isCompiling) return;
            if (SessionState.GetBool("AshenCrown.Bootstrapped", false)) return;
            SessionState.SetBool("AshenCrown.Bootstrapped", true);
            try
            {
                if (!File.Exists(ScenePath)) CreateValleySceneInternal(false);
                PlayerSettings.companyName = "Ashen Crown";
                PlayerSettings.productName = "Ashen Crown";
                if (PlayerSettings.colorSpace != ColorSpace.Linear) PlayerSettings.colorSpace = ColorSpace.Linear;
                PlayerSettings.runInBackground = true;
                PlayerSettings.defaultScreenWidth = 1920;
                PlayerSettings.defaultScreenHeight = 1080;
                Debug.Log("[AshenCrown] Project ready. Open Assets/Scenes/Valley.unity and press Play.");
            }
            catch (Exception e)
            {
                Debug.LogWarning("[AshenCrown] Auto-setup skipped: " + e.Message);
            }
        }

        [MenuItem("Ashen Crown/Create Valley Scene")]
        public static void CreateValleySceneMenu()
        {
            CreateValleySceneInternal(true);
        }

        /// <summary>Creates Assets/Scenes/Valley.unity if missing and registers it in Build Settings.</summary>
        public static void EnsureValleyScene()
        {
            if (!File.Exists(ScenePath)) CreateValleySceneInternal(false);
            else
            {
                bool registered = false;
                EditorBuildSettingsScene[] scenes = EditorBuildSettings.scenes;
                for (int i = 0; i < scenes.Length; i++)
                    if (scenes[i].path == ScenePath) registered = true;
                if (!registered)
                    EditorBuildSettings.scenes = new[] { new EditorBuildSettingsScene(ScenePath, true) };
            }
        }

        private static void CreateValleySceneInternal(bool confirmOverwrite)
        {
            if (File.Exists(ScenePath) && confirmOverwrite)
            {
                if (!EditorUtility.DisplayDialog("Ashen Crown", "Replace Assets/Scenes/Valley.unity with a fresh bootstrap scene?", "Replace", "Cancel"))
                    return;
            }
            if (!AssetDatabase.IsValidFolder("Assets/Scenes")) AssetDatabase.CreateFolder("Assets", "Scenes");
            Scene scene = EditorSceneManager.NewScene(NewSceneSetup.EmptyScene, NewSceneMode.Single);
            GameObject go = new GameObject("AshenGame");
            go.AddComponent<AshenGame>();
            EditorSceneManager.SaveScene(scene, ScenePath);
            EditorBuildSettings.scenes = new[] { new EditorBuildSettingsScene(ScenePath, true) };
            AssetDatabase.SaveAssets();
            Debug.Log("[AshenCrown] created " + ScenePath);
        }

        [MenuItem("Ashen Crown/Open HDRP Grimdark Spec")]
        public static void OpenSpec()
        {
            UnityEngine.Object asset = AssetDatabase.LoadAssetAtPath<UnityEngine.Object>(SpecPath);
            if (asset != null) EditorGUIUtility.PingObject(asset);
            if (File.Exists(SpecPath)) Application.OpenURL("file://" + Path.GetFullPath(SpecPath));
        }

        [MenuItem("Ashen Crown/Configure HDRP Grimdark Volume (best effort)")]
        public static void ConfigureHdrpVolumeMenu()
        {
            bool isHdrp = false;
            try
            {
                if (UnityEngine.Rendering.GraphicsSettings.currentRenderPipeline != null)
                    isHdrp = UnityEngine.Rendering.GraphicsSettings.currentRenderPipeline.GetType().Name.ToLowerInvariant().Contains("hdrender");
            }
            catch { }
            try
            {
                SetupGrimdarkVolume();
                if (!isHdrp)
                {
                    EditorUtility.DisplayDialog("Ashen Crown — HDRP",
                        "Grimdark Volume profile written to:\n" + VolumeProfilePath +
                        "\n\nThe Built-in Render Pipeline is still active. To use HDRP:\n" +
                        "1. Create an HDRP Asset (Assets > Create > Rendering > HDRP Asset).\n" +
                        "2. Assign it in Project Settings > Graphics (Scriptable Render Pipeline Settings) and Quality.\n" +
                        "3. Run this menu item again, then see the HDRP spec for SSGI + physical sky settings.", "OK");
                }
                else
                {
                    EditorUtility.DisplayDialog("Ashen Crown — HDRP", "Grimdark Volume profile and scene Volume component updated.", "OK");
                }
            }
            catch (Exception e)
            {
                Debug.LogWarning("[AshenCrown] HDRP volume setup failed: " + e);
                EditorUtility.DisplayDialog("Ashen Crown — HDRP", "Could not configure HDRP volume:\n" + e.Message + "\n\nSee the HDRP spec in Assets/Settings/HDRP.", "OK");
            }
        }

        // ---------------------------------------------------------------------------------
        // Reflection-based HDRP grimdark volume setup (SSGI, physical sky, fog, grade, DoF)
        // ---------------------------------------------------------------------------------

        private static void SetupGrimdarkVolume()
        {
            Type volumeProfileType = FindType("UnityEngine.Rendering.VolumeProfile, Unity.RenderPipelines.Core.Runtime");
            Type volumeType = FindType("UnityEngine.Rendering.Volume, Unity.RenderPipelines.Core.Runtime");
            if (volumeProfileType == null || volumeType == null)
            {
                Debug.LogWarning("[AshenCrown] Volume framework not found. Install com.unity.render-pipelines.high-definition via Package Manager.");
                return;
            }
            if (!AssetDatabase.IsValidFolder("Assets/Settings")) AssetDatabase.CreateFolder("Assets", "Settings");
            if (!AssetDatabase.IsValidFolder("Assets/Settings/HDRP")) AssetDatabase.CreateFolder("Assets/Settings", "HDRP");

            UnityEngine.Object profile = AssetDatabase.LoadAssetAtPath<UnityEngine.Object>(VolumeProfilePath);
            if (profile == null)
            {
                profile = ScriptableObject.CreateInstance(volumeProfileType);
                AssetDatabase.CreateAsset(profile, VolumeProfilePath);
            }

            // Sky: physical sky, dynamic ambient, prevailing wind for banners and trees
            object visualEnv = AddOverride(profile, "VisualEnvironment");
            if (visualEnv != null)
            {
                SetParam(visualEnv, "skyType", "PhysicallyBasedSky");
                SetParam(visualEnv, "skyAmbientMode", "Dynamic");
                SetParam(visualEnv, "windOrientation", 210f);
                SetParam(visualEnv, "windSpeed", 16f);
            }
            object pbs = AddOverride(profile, "PhysicallyBasedSky");
            if (pbs != null)
            {
                // Heavy aerosol haze and desaturated horizon = gloomy, overcast, grimdark
                SetParam(pbs, "aerosolDensity", 0.085f);
                SetParam(pbs, "aerosolAnisotropy", 0.62f);
                SetParam(pbs, "colorSaturation", -0.28f);
                SetParam(pbs, "alphaSaturation", 0.12f);
                SetParam(pbs, "horizonTint", new Color(0.56f, 0.58f, 0.59f));
                SetParam(pbs, "zenithTint", new Color(0.34f, 0.37f, 0.41f));
                SetParam(pbs, "groundTint", new Color(0.2f, 0.2f, 0.17f));
            }

            // Screen Space Global Illumination (HDRP 14 "Global Illumination" volume override)
            object ssgi = AddOverride(profile, "GlobalIllumination");
            if (ssgi != null)
            {
                SetParam(ssgi, "enable", true);
                SetParam(ssgi, "quality", 2);
            }

            // Volumetric fog and distance haze
            object fog = AddOverride(profile, "Fog");
            if (fog != null)
            {
                SetParam(fog, "enabled", true);
                SetParam(fog, "enableVolumetricFog", true);
                SetParam(fog, "meanFreePath", 90f);
                SetParam(fog, "baseHeight", 6f);
                SetParam(fog, "maximumHeight", 70f);
                SetParam(fog, "maxFogDistance", 700f);
                SetParam(fog, "color", new Color(0.36f, 0.4f, 0.43f));
                SetParam(fog, "albedo", new Color(0.62f, 0.64f, 0.66f));
            }

            // Fixed overcast exposure (EV100 ~ 11.4) + ACES tonemap + cold desaturated grade
            object exposure = AddOverride(profile, "Exposure");
            if (exposure != null)
            {
                SetParam(exposure, "mode", "Fixed");
                SetParam(exposure, "fixedExposure", 11.4f);
                SetParam(exposure, "compensation", 0.35f);
            }
            object tonemap = AddOverride(profile, "Tonemapping");
            if (tonemap != null) SetParam(tonemap, "mode", "ACES");
            object colorAdj = AddOverride(profile, "ColorAdjustments");
            if (colorAdj != null)
            {
                SetParam(colorAdj, "postExposure", -0.15f);
                SetParam(colorAdj, "contrast", 14f);
                SetParam(colorAdj, "saturation", -24f);
                SetParam(colorAdj, "colorFilter", new Color(0.88f, 0.92f, 1f));
            }
            object bloom = AddOverride(profile, "Bloom");
            if (bloom != null)
            {
                SetParam(bloom, "intensity", 0.32f);
                SetParam(bloom, "threshold", 0.95f);
                SetParam(bloom, "scatter", 0.58f);
            }
            object vignette = AddOverride(profile, "Vignette");
            if (vignette != null)
            {
                SetParam(vignette, "intensity", 0.4f);
                SetParam(vignette, "smoothness", 0.42f);
                SetParam(vignette, "color", Color.black);
            }
            object dof = AddOverride(profile, "DepthOfField");
            if (dof != null)
            {
                SetParam(dof, "focusMode", "Manual");
                SetParam(dof, "focusDistance", 42f);
                SetParam(dof, "nearFocusStart", 0f);
                SetParam(dof, "nearFocusEnd", 18f);
                SetParam(dof, "farFocusStart", 65f);
                SetParam(dof, "farFocusEnd", 160f);
                SetParam(dof, "farMaxBlur", 1.4f);
                SetParam(dof, "nearMaxBlur", 2.2f);
            }
            object toneMapShadow = AddOverride(profile, "ShadowsMidtonesHighlights");
            if (toneMapShadow != null)
            {
                SetParam(toneMapShadow, "shadows", new Color(0.42f, 0.44f, 0.48f));
                SetParam(toneMapShadow, "highlights", new Color(0.56f, 0.54f, 0.5f));
            }

            EditorUtility.SetDirty(profile);
            AssetDatabase.SaveAssets();

            // Attach the profile to a Global Volume in the open scene
            Scene scene = SceneManager.GetActiveScene();
            if (scene.IsValid())
            {
                GameObject existing = GameObject.Find("AshenGlobalVolume");
                if (existing == null) existing = new GameObject("AshenGlobalVolume");
                Component volume = existing.GetComponent(volumeType);
                if (volume == null) volume = existing.AddComponent(volumeType);
                PropertyInfo isGlobal = volumeType.GetProperty("isGlobal");
                if (isGlobal != null) isGlobal.SetValue(volume, true, null);
                PropertyInfo priority = volumeType.GetProperty("priority");
                if (priority != null) priority.SetValue(volume, 10f, null);
                PropertyInfo sharedProfile = volumeType.GetProperty("sharedProfile");
                if (sharedProfile != null) sharedProfile.SetValue(volume, profile, null);
                if (!EditorApplication.isPlaying) EditorSceneManager.MarkSceneDirty(scene);
            }
        }

        private static Type FindType(string qualifiedName)
        {
            Type t = Type.GetType(qualifiedName);
            if (t != null) return t;
            string shortName = qualifiedName.Split(',')[0].Trim();
            string ns = shortName.Substring(0, shortName.LastIndexOf('.'));
            string cls = shortName.Substring(shortName.LastIndexOf('.') + 1);
            Assembly[] assemblies = AppDomain.CurrentDomain.GetAssemblies();
            for (int i = 0; i < assemblies.Length; i++)
            {
                try
                {
                    Type candidate = assemblies[i].GetType(ns + "." + cls);
                    if (candidate != null) return candidate;
                }
                catch { }
            }
            return null;
        }

        private static object AddOverride(object profile, string className)
        {
            Type t = FindType("UnityEngine.Rendering.HighDefinition." + className + ", " + HdrpRuntimeAsm);
            if (t == null) return null;
            try
            {
                MethodInfo add = profile.GetType().GetMethod("Add", new[] { typeof(Type), typeof(bool) });
                if (add == null) return null;
                return add.Invoke(profile, new object[] { t, true });
            }
            catch (Exception e)
            {
                Debug.LogWarning("[AshenCrown] Could not add HDRP override " + className + ": " + e.Message);
                return null;
            }
        }

        private static void SetParam(object component, string fieldName, object value)
        {
            if (component == null) return;
            try
            {
                FieldInfo f = component.GetType().GetField(fieldName, BindingFlags.Public | BindingFlags.Instance);
                if (f == null) return;
                object param = f.GetValue(component);
                if (param == null) return;
                Type pt = param.GetType();
                PropertyInfo overrideState = pt.GetProperty("overrideState");
                if (overrideState != null && overrideState.CanWrite) overrideState.SetValue(param, true, null);
                PropertyInfo valProp = pt.GetProperty("value");
                if (valProp == null || !valProp.CanWrite) return;
                object converted = value;
                Type target = valProp.PropertyType;
                if (target.IsEnum && value is string)
                {
                    try { converted = Enum.Parse(target, (string)value, true); }
                    catch { return; }
                }
                else if (value is Color && target == typeof(Color))
                {
                    Color c = (Color)value;
                    converted = c;
                }
                else if (target == typeof(float) && value is float) { converted = value; }
                else if (target == typeof(int) && value is int) { converted = value; }
                else if (target == typeof(bool) && value is bool) { converted = value; }
                else if (value is Color && target != typeof(Color))
                {
                    // Color parameter stored in a different colour type (rare)
                    return;
                }
                valProp.SetValue(param, converted, null);
            }
            catch (Exception e)
            {
                Debug.LogWarning("[AshenCrown] HDRP param " + fieldName + " skipped: " + e.Message);
            }
        }
    }
}
