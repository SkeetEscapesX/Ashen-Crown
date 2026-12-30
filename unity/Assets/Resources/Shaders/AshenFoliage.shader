Shader "Ashen/Foliage"
{
    Properties
    {
        _Color ("Tint", Color) = (0.20, 0.25, 0.14, 1)
        _DryColor ("Dry Tint", Color) = (0.38, 0.30, 0.16, 1)
        _Smoothness ("Smoothness", Range(0, 1)) = 0.18
        _WindStrength ("Wind Strength", Float) = 0.55
        _SwayScale ("Sway Scale", Float) = 0.45
        _TintVariation ("Tint Variation", Range(0, 1)) = 0.35
    }
    SubShader
    {
        Tags { "RenderType" = "Opaque" "Queue" = "Geometry" }
        LOD 250
        CGPROGRAM
        #pragma surface surf Standard vertex:vert addshadow fullforwardshadows
        #pragma target 3.0
        #include "UnityCG.cginc"

        fixed4 _Color, _DryColor;
        float _Smoothness, _WindStrength, _SwayScale, _TintVariation;
        float _AshenSeasonDry;

        struct Input
        {
            float3 worldPos;
            fixed4 color : COLOR;
        };

        float hash21(float2 p)
        {
            p = frac(p * float2(123.34, 456.21));
            p += dot(p, p + 45.32);
            return frac(p.x * p.y);
        }

        void vert(inout appdata_full v)
        {
            float3 wp = mul(unity_ObjectToWorld, v.vertex).xyz;
            float sway = v.color.r;
            float t = _Time.y * 1.25 + wp.x * 0.22 + wp.z * 0.31;
            float gust = sin(t) * 0.6 + sin(t * 2.3 + 1.7) * 0.25;
            float3 offset = float3(gust, 0.0, sin(t * 0.7 + 2.1) * 0.35) * sway * _WindStrength * _SwayScale;
            v.vertex.x += offset.x;
            v.vertex.z += offset.z;
        }

        void surf(Input IN, inout SurfaceOutputStandard o)
        {
            float h = hash21(floor(IN.worldPos.xz * 3.1));
            fixed3 baseCol = lerp(_Color.rgb, _DryColor.rgb, saturate(_AshenSeasonDry + (h - 0.5) * _TintVariation));
            baseCol *= 0.72 + IN.color.g * 0.5 + h * 0.18;
            o.Albedo = baseCol;
            o.Metallic = 0.0;
            o.Smoothness = _Smoothness;
            o.Occlusion = 0.7 + IN.color.b * 0.3;
            o.Alpha = 1.0;
        }
        ENDCG
    }
    FallBack "Diffuse"
}
