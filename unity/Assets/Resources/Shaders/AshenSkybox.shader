Shader "Ashen/Skybox"
{
    Properties
    {
        _ZenithColor ("Zenith", Color) = (0.10, 0.12, 0.15, 1)
        _HorizonColor ("Horizon", Color) = (0.35, 0.36, 0.35, 1)
        _GroundColor ("Below Horizon", Color) = (0.10, 0.10, 0.09, 1)
        _CloudColor ("Cloud", Color) = (0.23, 0.25, 0.27, 1)
        _CloudShadow ("Cloud Shadow", Color) = (0.12, 0.13, 0.15, 1)
        _SunColor ("Sun", Color) = (0.85, 0.72, 0.52, 1)
        _MoonColor ("Moon", Color) = (0.65, 0.72, 0.82, 1)
        _SunDir ("Sun Direction", Vector) = (0.3, 0.6, 0.4, 0)
        _MoonDir ("Moon Direction", Vector) = (-0.4, 0.6, -0.5, 0)
        _Night ("Night", Range(0, 1)) = 0
        _Overcast ("Overcast", Range(0, 1)) = 0.7
    }
    SubShader
    {
        Tags { "Queue" = "Background" "RenderType" = "Background" "PreviewType" = "Skybox" }
        Cull Off
        ZWrite Off
        Pass
        {
            CGPROGRAM
            #pragma vertex vert
            #pragma fragment frag
            #include "UnityCG.cginc"

            fixed4 _ZenithColor, _HorizonColor, _GroundColor, _CloudColor, _CloudShadow, _SunColor, _MoonColor;
            float4 _SunDir, _MoonDir;
            float _Night, _Overcast;

            struct v2f
            {
                float4 pos : SV_POSITION;
                float3 dir : TEXCOORD0;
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

            float fbm(float2 p)
            {
                float v = 0.0, a = 0.5;
                for (int i = 0; i < 5; i++)
                {
                    v += vnoise(p) * a;
                    p *= 2.07;
                    a *= 0.5;
                }
                return v;
            }

            v2f vert(appdata_base v)
            {
                v2f o;
                o.pos = UnityObjectToClipPos(v.vertex);
                o.dir = v.vertex.xyz;
                return o;
            }

            fixed4 frag(v2f i) : SV_Target
            {
                float3 d = normalize(i.dir);
                float up = saturate(d.y);
                float3 col = lerp(_HorizonColor.rgb, _ZenithColor.rgb, pow(up, 0.55));
                col = lerp(_GroundColor.rgb, col, saturate(d.y * 8.0 + 0.35));
                float3 sd = normalize(_SunDir.xyz);
                float sunDot = saturate(dot(d, sd));
                col += _SunColor.rgb * (pow(sunDot, 900.0) * 6.0 + pow(sunDot, 24.0) * 0.35) * (1.0 - _Night) * (1.0 - _Overcast * 0.55);
                float3 md = normalize(_MoonDir.xyz);
                float moonDot = saturate(dot(d, md));
                col += _MoonColor.rgb * (pow(moonDot, 1400.0) * 3.5 + pow(moonDot, 40.0) * 0.12) * _Night * (1.0 - _Overcast * 0.4);
                // cold stars
                float starField = step(0.9965, hash21(floor(d.xz * 240.0 + d.y * 90.0)));
                col += fixed3(0.8, 0.86, 0.95) * starField * _Night * up * (1.0 - _Overcast * 0.7);
                // heavy overcast layer
                float2 cuv = d.xz / (max(0.12, d.y) + 0.25) * 0.9;
                cuv += float2(_Time.y * 0.012, _Time.y * 0.006);
                float c1 = fbm(cuv * 1.1);
                float c2 = fbm(cuv * 2.4 + 5.2);
                float cloud = saturate((c1 * 0.7 + c2 * 0.45) * (0.65 + _Overcast * 0.75) - 0.18) * saturate(d.y * 6.0 + 0.25);
                float lit = saturate(dot(normalize(d + float3(0.15, 0.25, 0.1)), sd) * 0.5 + 0.5);
                float3 cloudCol = lerp(_CloudShadow.rgb, _CloudColor.rgb, lit * (1.0 - _Night * 0.6));
                col = lerp(col, cloudCol, cloud * (0.55 + _Overcast * 0.35));
                col *= lerp(1.0, 0.45, _Night);
                return fixed4(col, 1.0);
            }
            ENDCG
        }
    }
    FallBack Off
}
