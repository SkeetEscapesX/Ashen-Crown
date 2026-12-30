Shader "Ashen/PostFX"
{
    Properties
    {
        _MainTex ("Source", 2D) = "white" {}
        _BloomTex ("Bloom", 2D) = "black" {}
    }
    SubShader
    {
        Cull Off ZWrite Off ZTest Always

        // Pass 0 — bright prefilter
        Pass
        {
            CGPROGRAM
            #pragma vertex vert_img
            #pragma fragment frag
            #include "UnityCG.cginc"
            sampler2D _MainTex;
            float _BloomThreshold;
            fixed4 frag(v2f_img i) : SV_Target
            {
                fixed3 c = tex2D(_MainTex, i.uv).rgb;
                float l = dot(c, fixed3(0.2126, 0.7152, 0.0722));
                float k = saturate((l - _BloomThreshold) / max(0.001, 1.0 - _BloomThreshold));
                return fixed4(c * k, 1.0);
            }
            ENDCG
        }

        // Pass 1 — separable blur
        Pass
        {
            CGPROGRAM
            #pragma vertex vert_img
            #pragma fragment frag
            #include "UnityCG.cginc"
            sampler2D _MainTex;
            float4 _MainTex_TexelSize;
            float2 _BlurDir;
            fixed4 frag(v2f_img i) : SV_Target
            {
                float2 d = _BlurDir * _MainTex_TexelSize.xy;
                fixed3 sum = tex2D(_MainTex, i.uv).rgb * 0.227027;
                sum += (tex2D(_MainTex, i.uv + d * 1.3846).rgb + tex2D(_MainTex, i.uv - d * 1.3846).rgb) * 0.316216;
                sum += (tex2D(_MainTex, i.uv + d * 3.2308).rgb + tex2D(_MainTex, i.uv - d * 3.2308).rgb) * 0.070270;
                return fixed4(sum, 1.0);
            }
            ENDCG
        }

        // Pass 2 — tilt-shift / depth-of-field, SSGI-style AO, bloom, grade, parchment map, vignette, grain
        Pass
        {
            CGPROGRAM
            #pragma vertex vert_img
            #pragma fragment frag
            #include "UnityCG.cginc"
            sampler2D _MainTex;
            sampler2D _BloomTex;
            sampler2D _CameraDepthTexture;
            float4 _MainTex_TexelSize;
            float _FocusY;
            float _FocusBand;
            float _TiltBlur;
            float _FocusDistance;
            float _DofRange;
            float _DofStrength;
            float _BloomIntensity;
            float _Exposure;
            float _Contrast;
            float _Saturation;
            float _Vignette;
            float _Grain;
            float _Parchment;
            float _AoStrength;
            float _Night;
            fixed4 _TintColor;

            float hash21(float2 p)
            {
                p = frac(p * float2(123.34, 456.21));
                p += dot(p, p + 45.32);
                return frac(p.x * p.y);
            }

            fixed4 frag(v2f_img i) : SV_Target
            {
                float2 uv = i.uv;
                float2 texel = _MainTex_TexelSize.xy;

                // Tilt-shift lens: sharp horizontal band at _FocusY, radial miniature blur outside
                float dy = abs(uv.y - _FocusY);
                float tiltAmount = saturate((dy - _FocusBand * 0.5) / max(0.001, 0.5 - _FocusBand * 0.5));
                float blurRadius = tiltAmount * tiltAmount * _TiltBlur;

                // Depth of field around focus distance
                float rawDepth = LinearEyeDepth(tex2D(_CameraDepthTexture, uv).r);
                float dofAmount = saturate((abs(rawDepth - _FocusDistance) - _DofRange) / max(0.001, _FocusDistance * 0.7));
                blurRadius += dofAmount * _DofStrength * 2.2;

                fixed3 color = fixed3(0, 0, 0);
                float weightSum = 0.0;
                if (blurRadius > 0.02)
                {
                    const int TAPS = 8;
                    for (int t = 0; t < TAPS; t++)
                    {
                        float a = (t / (float)TAPS) * 6.2831853;
                        float2 off = float2(cos(a), sin(a)) * blurRadius * texel.xy * float2(1.0, 1.35) * 6.0;
                        float w = 1.0;
                        color += tex2D(_MainTex, uv + off).rgb * w;
                        weightSum += w;
                    }
                }
                else
                {
                    color = tex2D(_MainTex, uv).rgb;
                    weightSum = 1.0;
                }
                color /= max(0.001, weightSum);

                // Depth-based ambient occlusion similar to the web renderer's AO pass
                float centerD = rawDepth;
                float occ = 0.0;
                for (int s = 0; s < 6; s++)
                {
                    float a = (s / 6.0) * 3.14159 + 0.3;
                    float2 o = float2(cos(a), sin(a)) * texel * 5.0;
                    float d = LinearEyeDepth(tex2D(_CameraDepthTexture, uv + o).r);
                    float diff = centerD - d;
                    occ += saturate((diff - 0.05) / max(0.1, centerD * 0.12));
                }
                fixed3 ao = lerp(fixed3(1, 1, 1), fixed3(0.55, 0.56, 0.62), saturate(occ / 6.0) * _AoStrength);
                color *= ao;

                fixed3 bloom = tex2D(_BloomTex, uv).rgb;
                color += bloom * _BloomIntensity;

                // Film grade
                color *= _Exposure;
                color = (color - 0.5) * _Contrast + 0.5;
                float lum = dot(color, fixed3(0.2126, 0.7152, 0.0722));
                color = lerp(fixed3(lum, lum, lum), color, _Saturation);
                color *= _TintColor.rgb;
                color = lerp(color, pow(max(color, 0), 1.08) * fixed3(1.02, 0.98, 0.92), 0.35);

                // High-altitude parchment map styling driven by the zoom controller
                if (_Parchment > 0.001)
                {
                    float l = dot(color, fixed3(0.3, 0.59, 0.11));
                    fixed3 sepia = lerp(fixed3(0.16, 0.12, 0.08), fixed3(0.86, 0.78, 0.58), saturate(l * 1.65));
                    float lines = smoothstep(0.46, 0.5, frac((uv.x * 26.0 + sin(uv.y * 19.0) * 0.6))) * 0.06;
                    float contour = smoothstep(0.94, 0.99, sin((uv.x + uv.y) * 55.0 + l * 4.0) * 0.5 + 0.5) * 0.08;
                    sepia -= lines + contour;
                    color = lerp(color, sepia, _Parchment);
                }

                color = lerp(color, color * fixed3(0.62, 0.72, 0.95), _Night * 0.45);

                // Vignette and grain
                float2 vuv = uv - 0.5;
                float vig = 1.0 - saturate(dot(vuv, vuv) * 1.15) * _Vignette;
                color *= vig;
                float grain = (hash21(uv * float2(1920.0, 1080.0) + frac(_Time.y) * 71.0) - 0.5) * _Grain;
                color += grain;

                return fixed4(saturate(color), 1.0);
            }
            ENDCG
        }
    }
    FallBack Off
}
