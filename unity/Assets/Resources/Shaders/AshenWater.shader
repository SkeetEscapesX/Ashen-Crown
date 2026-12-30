Shader "Ashen/Water"
{
    Properties
    {
        _ShallowColor ("Shallow", Color) = (0.17, 0.24, 0.24, 1)
        _DeepColor ("Deep", Color) = (0.05, 0.09, 0.10, 1)
        _FoamColor ("Foam", Color) = (0.65, 0.68, 0.66, 1)
        _FrozenColor ("Frozen", Color) = (0.62, 0.68, 0.72, 1)
        _Frozen ("Frozen", Range(0, 1)) = 0
    }
    SubShader
    {
        Tags { "Queue" = "Transparent" "RenderType" = "Transparent" "IgnoreProjector" = "True" }
        Blend SrcAlpha OneMinusSrcAlpha
        ZWrite Off
        Cull Off
        Pass
        {
            CGPROGRAM
            #pragma vertex vert
            #pragma fragment frag
            #pragma target 3.0
            #include "UnityCG.cginc"

            sampler2D _CameraDepthTexture;
            float _Frozen;
            fixed4 _ShallowColor, _DeepColor, _FoamColor, _FrozenColor;
            fixed4 _AshenSkyColor, _AshenSunColor;
            float4 _AshenSunDir;

            struct appdata
            {
                float4 vertex : POSITION;
                float2 uv : TEXCOORD0;
                float depth : TEXCOORD1;
            };

            struct v2f
            {
                float4 pos : SV_POSITION;
                float3 worldPos : TEXCOORD0;
                float2 uv : TEXCOORD1;
                float depth : TEXCOORD2;
                float4 screenPos : TEXCOORD3;
                float eyeDepth : TEXCOORD4;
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
                float a = hash21(i), b = hash21(i + float2(1, 0)), c = hash21(i + float2(0, 1)), d = hash21(i + float2(1, 1));
                return lerp(lerp(a, b, f.x), lerp(c, d, f.x), f.y);
            }

            v2f vert(appdata v)
            {
                v2f o;
                float3 wp = mul(unity_ObjectToWorld, v.vertex).xyz;
                float ripple = sin(wp.z * 0.55 + _Time.y * 0.9 + wp.x * 0.4) * 0.025;
                wp.y += ripple * saturate(v.depth) * (1.0 - _Frozen * 0.7);
                v.vertex = mul(unity_WorldToObject, float4(wp, 1.0));
                o.pos = UnityObjectToClipPos(v.vertex);
                o.worldPos = wp;
                o.uv = v.uv;
                o.depth = v.depth;
                o.screenPos = ComputeScreenPos(o.pos);
                o.eyeDepth = -mul(UNITY_MATRIX_MV, float4(wp, 1.0)).z;
                return o;
            }

            fixed4 frag(v2f i) : SV_Target
            {
                float2 wp = i.worldPos.xz;
                float flowA = sin(wp.x * 1.4 + wp.y * 0.55 - _Time.y * 1.25) * 0.5 + sin(wp.x * 0.55 - wp.y * 1.7 + _Time.y * 0.75) * 0.35 + 0.5;
                float n1 = vnoise(wp * 0.55 + float2(_Time.y * 0.15, 0.0));
                float n2 = vnoise(wp * 1.8 - float2(0.0, _Time.y * 0.22));
                float depth = saturate(i.depth / 1.6);
                float sceneZ = LinearEyeDepth(tex2Dproj(_CameraDepthTexture, UNITY_PROJ_COORD(i.screenPos)).r);
                float shore = saturate((sceneZ - i.eyeDepth) * 0.45);

                fixed3 col = lerp(_ShallowColor.rgb, _DeepColor.rgb, smoothstep(0.05, 0.95, depth));
                col += float3(0.035, 0.055, 0.055) * flowA * (0.2 + depth * 0.5);
                col += float3(0.04, 0.045, 0.04) * (n1 * 0.5 + n2 * 0.5) * (0.35 + _Frozen);
                float edgeFoam = smoothstep(0.34, 0.0, shore + i.depth * 0.12) * (0.55 + 0.45 * sin(wp.y * 2.4 + wp.x * 1.8 + _Time.y * 1.7));
                float foamLine = smoothstep(0.78, 0.96, sin(wp.y * 1.35 - _Time.y * 1.05 + sin(wp.x * 1.1) * 1.2) * 0.5 + 0.5) * (1.0 - depth) * 0.45;
                float foam = saturate(edgeFoam * 0.75 + foamLine) * (1.0 - _Frozen);
                col = lerp(col, _FoamColor.rgb, foam * 0.55);

                float3 V = normalize(_WorldSpaceCameraPos - i.worldPos);
                float fres = pow(1.0 - saturate(V.y), 3.0);
                col = lerp(col, _AshenSkyColor.rgb, fres * (0.35 + _Frozen * 0.35));
                float3 L = normalize(_AshenSunDir.xyz);
                float3 H = normalize(V + L);
                float spec = pow(saturate(dot(normalize(float3(0, 1, 0) + float3(n2 - 0.5, 0, n1 - 0.5) * 0.18), H)), 90.0);
                col += _AshenSunColor.rgb * spec * (1.5 - _Frozen * 1.1);
                col = lerp(col, _FrozenColor.rgb, _Frozen * 0.68);

                float alpha = lerp(0.82, 0.94, depth) * saturate(shore * 2.2);
                if (_Frozen > 0.5) alpha = lerp(alpha, 0.92, 0.6);
                return fixed4(col, alpha);
            }
            ENDCG
        }
    }
    FallBack Off
}
