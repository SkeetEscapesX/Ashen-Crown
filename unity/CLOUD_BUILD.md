# Cloud Build (GitHub Actions) — Play on Your Phone, No PC

This repo can build the Unity project on GitHub's servers and publish a playable
WebGL link for your phone. Everything below is done in a browser (phone or computer).

## One-Time Setup

### 1. Get a Unity Personal license file (.ulf)

A computer with **Unity Hub** is the official way (GameCI docs): sign in to Unity Hub →
Preferences → Licenses → Add → *Get a free personal license* → copy the file:

* Windows: `C:\ProgramData\Unity\Unity_lic.ulf`
* Mac: `/Library/Application Support/Unity/Unity_lic.ulf`
* Linux: `~/.local/share/unity3d/Unity/Unity_lic.ulf`

No computer at all? Use the manual activation flow instead: run the **Unity License Request
(Personal)** workflow in the Actions tab. It launches the GameCI Unity 2022.3.40f1 editor image and
runs `unity-editor -batchmode -createManualActivationFile`, then uploads the resulting `.alf` as the
`Unity-Activation-File` artifact. Download/unzip it, upload the `.alf` at
<https://license.unity3d.com/manual>, download the `.ulf`, and use its contents as `UNITY_LICENSE`.
(If Unity rejects the .alf for a newer account/licensing change, use Unity Hub.)

### 2. Add three repository secrets

GitHub repo → **Settings → Secrets and variables → Actions → New repository secret**:

| Secret | Value |
|---|---|
| `UNITY_LICENSE` | Full text contents of the `.ulf` file |
| `UNITY_EMAIL` | Your Unity account email |
| `UNITY_PASSWORD` | Your Unity account password (alphanumeric works best) |

### 3. Turn on GitHub Pages

Repo → **Settings → Pages → Build and deployment → Source: GitHub Actions**.
(The workflow also tries to enable it automatically with `enablement: true`.)

### 4. Run the build

Actions tab → **Unity WebGL Cloud Build** → **Run workflow** (or just push a change under
`unity/`). It takes about 10–25 minutes the first time, faster after the Library cache warms up.

When it finishes, the playable link is:

```
https://skeetescapesx.github.io/Ashen-Crown/
```

Open it on your phone. The build is the Built-in Render Pipeline version (WebGL cannot run
HDRP/SSGI); touch controls are supported: one-finger drag pans, two-finger drag pans, pinch
zooms, twist rotates, tap selects, UI buttons work with touch.

The workflow also uploads a zip artifact (`AshenCrown-WebGL`) under the Actions run, in case
you want to host the files elsewhere.

## How the Workflow Works

* `.github/workflows/unity-webgl.yml` — GameCI `unity-builder@v4` runs Unity 2022.3.40f1 in a
  Docker container with `projectPath: unity` and calls our custom build method
  `AshenCrown.EditorTools.AshenCloudBuild.Build` (`unity/Assets/Editor/AshenCloudBuild.cs`).
* That method creates `Assets/Scenes/Valley.unity` if missing, sets WebGL to gzip with
  decompression fallback (required for GitHub Pages static hosting) and builds to `build/WebGL`.
* The workflow uploads `build/WebGL` as an artifact and deploys it to GitHub Pages.
* `.github/workflows/unity-license-request.yml` — manual-dispatch helper that produces the
  `.alf` activation request if you need it.
* `Library/` is cached between runs, keyed by `unity/Assets`, `Packages` and `ProjectSettings`.

## Notes

* Any C# compile error in the Unity project fails the build; the Actions log shows the exact
  file and line (the same is reported back if you tap **Ask Agent to Fix** on a failed run).
* WebGL is single-threaded and cannot use HDRP/SSGI; the full grimdark HDRP pipeline needs a
  desktop/Android build.
* Private-repo Actions minutes apply only to private repos; this repository is public, so
  Actions minutes are free.
