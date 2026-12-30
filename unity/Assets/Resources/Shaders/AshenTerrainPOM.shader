Shader "Ashen/TerrainPOM"
{
    Properties
    {
        _GrassColor ("Grass", Color) = (0.23, 0.25, 0.16, 1)
        _DryGrass ("Dry Grass", Color) = (0.36, 0.30, 0.19, 1)
        _RockColor ("Rock", Color) = (0.30, 0.29, 0.27, 1)
        _MudColor ("Churned Mud", Color) = (0.13, 0.10, 0.07, 1)
        _SnowColor ("Snow", Color) = (0.78, 0.82, 0.86, 1)
        _WaterTint ("Standing Water", Color) = (0.09, 0.13, 0.14, 1)
        _SnowCover ("Snow Cover", Range(0, 1)) = 0
        _Wetness ("Wetness", Range(0, 1)) = 0.4
        _PomDepth ("Parallax Depth", Range(0, 0.35)) = 0.14
        _NoiseScale ("Noise Scale", Float) = 0.09
        _RutMap ("Wagon Rut Map", 2D) = "black" {}
        _RutStrength ("Rut Strength", Range(0, 1)) = 0.85
    }
    SubShader
    {
        Tags { "RenderType" = "Opaque" "Queue" = "Geometry" }
        LOD 300
        CGPROGRAM
        #pragma surface surf Standard fullforwardshadows
        #pragma target 3.0
        #include "UnityCG.cginc"

        sampler2D _RutMap;
        fixed4 _GrassColor, _DryGrass, _RockColor, _MudColor, _SnowColor, _WaterTint;
        float _SnowCover, _Wetness, _PomDepth, _NoiseScale, _RutStrength;
        fixed4 _AshenSkyColor;
        float4 _AshenSunDir;

        struct Input
        {
            float3 worldPos;
            float3 worldNormal;
            INTERNAL_DATA
        };

        float hash21(float2 p)
        {
            p = frac(p * float2(123.34, 456.21));
            p += dot(p, p + 45.32);
            return frac(p.x * p.y);
        }

        float vnoise(float2 p)
        {
            float2 i = floor(p);
            float2 f = frac(p);
            f = f * f * (3.0 - 2.0 * f);
            float a = hash21(i);
            float b = hash21(i + float2(1, 0));
            float c = hash21(i + float2(0, 1));
            float d = hash21(i + float2(1, 1));
            return lerp(lerp(a, b, f.x), lerp(c, d, f.x), f.y);
        }

        float fbm(float2 p)
        {
            float v = 0.0;
            float amp = 0.5;
            for (int i = 0; i < 4; i++)
            {
                v += vnoise(p) * amp;
                p *= 2.03;
                amp *= 0.5;
            }
            return v;
        }

        float HeightSample(float2 p, float rut)
        {
            float n = fbm(p * _NoiseScale * 2.2);
            float fine = vnoise(p * _NoiseScale * 9.0) * 0.16;
            float h = 0.58 + n * 0.22 + fine;
            h -= rut * _RutStrength * 0.45;
            // low pockets where standing water gathers
            float pocket = smoothstep(0.46, 0.32, fbm(p * _NoiseScale * 0.8 + 7.3));
            h -= pocket * 0.18;
            return saturate(h);
        }

        void surf(Input IN, inout SurfaceOutputStandard o)
        {
            float3 N = WorldNormalVector(IN, float3(0, 0, 1));
            float3 V = normalize(_WorldSpaceCameraPos - IN.worldPos);
            float2 worldUV = (IN.worldPos.xz + 150.0) / 300.0;
            float rut = tex2D(_RutMap, worldUV).r;

            // Parallax Occlusion Mapping — marches the view ray through the height field
            float2 p = IN.worldPos.xz;
            float2 vxz = V.xz / max(0.25, V.y);
            float2 cur = p;
            float layer = 0.0;
            float stepSize = 1.0 / 7.0;
            float2 delta = -vxz * _PomDepth * 8.0 * stepSize;
            for (int i = 0; i < 7; i++)
            {
                cur += delta;
                float hSample = HeightSample(cur, rut);
                if (hSample < layer) break;
                layer += stepSize;
            }
            p = cur;
            float h = HeightSample(p, rut);
            float hX = HeightSample(p + float2(0.22, 0.0), rut);
            float hZ = HeightSample(p + float2(0.0, 0.22), rut);

            float slope = saturate(1.0 - N.y);
            float n1 = fbm(p * _NoiseScale * 1.4);
            float n2 = fbm(p * _NoiseScale * 5.0 + 11.0);
            float mudMask = saturate(rut * 1.4 + (1.0 - h) * 1.1 + _Wetness * 0.22);
            float snow = saturate(_SnowCover * 1.25 - slope * 0.7) * smoothstep(0.2, 0.55, N.y);

            fixed3 grass = lerp(_GrassColor.rgb, _DryGrass.rgb, n1 * 0.9 + n2 * 0.25);
            fixed3 mud = _MudColor.rgb * (0.75 + n2 * 0.5);
            fixed3 rock = _RockColor.rgb * (0.7 + n1 * 0.55);
            fixed3 col = grass;
            col = lerp(col, mud, saturate(mudMask));
            col = lerp(col, rock, saturate(slope * 1.6 - 0.15));
            col = lerp(col, _SnowColor.rgb, snow);

            float puddle = saturate((0.36 - h) * 5.0) * saturate(0.35 + _Wetness * 0.9 + _SnowCover * 0.3) * saturate(N.y);

            col = lerp(col, _WaterTint.rgb, puddle * 0.86);
            float smoothness = lerp(0.18, 0.42, saturate(mudMask)) * (1.0 - snow) + snow * 0.35;
            smoothness = lerp(smoothness, 0.94, puddle);
            smoothness *= lerp(1.0, 0.72, _Wetness * 0.5);
            if (_Wetness > 0.1) col *= lerp(1.0, 0.74, _Wetness * 0.5);

            // Tilt the surface normal with the displaced height for deep ruts & roots
            float2 grad = float2(h - hX, h - hZ) * 3.2;
            o.Normal = normalize(float3(grad.x, grad.y, 1.0));
            o.Albedo = col;
            o.Metallic = 0.0;
            o.Smoothness = saturate(smoothness);
            o.Occlusion = lerp(0.82, 1.0, saturate(h + N.y * 0.4));
            // Standing water catches the overcast sky like a dull mirror
            fixed3 skyRefl = _AshenSkyColor.rgb * (0.35 + 0.65 * pow(1.0 - saturate(V.y), 3.0));
            o.Emission = skyRefl * puddle * 0.85;
            o.Alpha = 1.0;
        }
        ENDCG
    }
    FallBack "Diffuse"
}
