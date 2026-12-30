using UnityEngine;

namespace AshenCrown
{
    /// <summary>Automatic boot: if the opened scene has no AshenGame object, create it.</summary>
    public static class AshenBootstrap
    {
        [RuntimeInitializeOnLoadMethod(RuntimeInitializeLoadType.AfterSceneLoad)]
        private static void EnsureGame()
        {
            if (Object.FindObjectOfType<AshenGame>() != null) return;
            GameObject go = new GameObject("Ashen Crown");
            go.AddComponent<AshenGame>();
        }
    }
}
