using System;
using System.IO;
using UnityEditor;
using UnityEditor.Build.Reporting;
using UnityEngine;

namespace AshenCrown.EditorTools
{
    /// <summary>
    /// Custom GameCI build entry point used by the GitHub Actions cloud build.
    /// Creates the Valley scene if needed, configures WebGL for static hosting
    /// (gzip + decompression fallback so GitHub Pages can serve it) and writes the
    /// player to build/&lt;target&gt; at the repository root.
    /// Invoke with: -executeMethod AshenCrown.EditorTools.AshenCloudBuild.Build -ashenTarget webgl
    /// </summary>
    public static class AshenCloudBuild
    {
        public static void Build()
        {
            try
            {
                string targetName = ArgValue("-ashenTarget", "webgl").ToLowerInvariant();
                AshenCrownSetup.EnsureValleyScene();
                PlayerSettings.productName = "Ashen Crown";
                PlayerSettings.companyName = "Ashen Crown";
                if (PlayerSettings.colorSpace != ColorSpace.Linear) PlayerSettings.colorSpace = ColorSpace.Linear;
                PlayerSettings.runInBackground = true;

                BuildTarget target = BuildTarget.WebGL;
                BuildTargetGroup group = BuildTargetGroup.WebGL;
                string outDir = Path.GetFullPath(Path.Combine(Application.dataPath, "../../build/WebGL"));
                if (targetName == "android")
                {
                    target = BuildTarget.Android;
                    group = BuildTargetGroup.Android;
                    outDir = Path.GetFullPath(Path.Combine(Application.dataPath, "../../build/Android"));
                    EditorUserBuildSettings.exportAsGoogleAndroidProject = false;
                    EditorUserBuildSettings.buildAppBundle = false;
                }
                else
                {
                    PlayerSettings.WebGL.compressionFormat = WebGLCompressionFormat.Gzip;
                    PlayerSettings.WebGL.decompressionFallback = true;
                    PlayerSettings.WebGL.exceptionSupport = WebGLExceptionSupport.ExplicitlyThrownExceptionsOnly;
                }

                if (EditorUserBuildSettings.activeBuildTarget != target)
                    EditorUserBuildSettings.SwitchActiveBuildTarget(group, target);

                Directory.CreateDirectory(outDir);
                string location = targetName == "android" ? Path.Combine(outDir, "AshenCrown.apk") : outDir;
                BuildPlayerOptions opts = new BuildPlayerOptions
                {
                    scenes = new[] { AshenCrownSetup.ScenePath },
                    locationPathName = location,
                    target = target,
                    options = BuildOptions.None
                };
                BuildReport report = BuildPipeline.BuildPlayer(opts);
                Debug.Log("[AshenCrown] Cloud build " + targetName + ": " + report.summary.result +
                          " (" + report.summary.totalSize + " bytes, " + report.summary.totalTime + ") -> " + location);
                if (report.summary.result != BuildResult.Succeeded)
                {
                    EditorApplication.Exit(1);
                }
            }
            catch (Exception e)
            {
                Debug.LogError("[AshenCrown] Cloud build failed: " + e);
                EditorApplication.Exit(1);
            }
        }

        private static string ArgValue(string name, string fallback)
        {
            string[] args = Environment.GetCommandLineArgs();
            for (int i = 0; i < args.Length - 1; i++)
                if (args[i] == name) return args[i + 1];
            return fallback;
        }
    }
}
