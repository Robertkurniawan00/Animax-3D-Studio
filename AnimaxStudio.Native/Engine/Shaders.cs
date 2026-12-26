namespace AnimaxStudio.Native.Engine;

public static class Shaders
{
    public const string ShadowVertex = @"#version 330 core
layout(location = 0) in vec3 aPos;

uniform mat4 uModel;
uniform mat4 uLightSpaceMatrix;

void main() {
    gl_Position = uLightSpaceMatrix * uModel * vec4(aPos, 1.0);
}
";

    public const string ShadowFragment = @"#version 330 core
void main() {
    // Depth written automatically to GL_DEPTH_COMPONENT24 FBO
}
";

    public const string MeshVertex = @"#version 330 core
layout(location = 0) in vec3 aPos;
layout(location = 1) in vec3 aNormal;
layout(location = 2) in vec2 aUv;

uniform mat4 uModel;
uniform mat4 uView;
uniform mat4 uProj;
uniform mat4 uLightSpaceMatrix;

out vec3 vWorldPos;
out vec3 vWorldNormal;
out vec2 vUv;
out vec4 vLightSpacePos;

void main() {
    vec4 wp = uModel * vec4(aPos, 1.0);
    vWorldPos = wp.xyz;
    mat3 normalMat = transpose(inverse(mat3(uModel)));
    vWorldNormal = normalize(normalMat * aNormal);
    vUv = aUv;
    vLightSpacePos = uLightSpaceMatrix * wp;
    gl_Position = uProj * uView * wp;
}
";

    public const string MeshFragment = @"#version 330 core
in vec3 vWorldPos;
in vec3 vWorldNormal;
in vec2 vUv;
in vec4 vLightSpacePos;

uniform mat4 uView;
uniform vec3 uCamPos;
uniform int uShadingMode;    // 0=PBR, 1=Clay, 2=Sculpt, 3=Normal, 4=UV, 5=Toon, 6=MatCap, 7=WireTint
uniform int uMatCapPreset;   // 0=RedClay, 1=Chrome, 2=Pearl, 3=WarmWax, 4=Obsidian

uniform vec3 uBaseColor;
uniform float uRoughness;
uniform float uMetallic;
uniform vec3 uEmissive;

uniform int uHasDiffuseTex;
uniform int uHasNormalTex;
uniform int uHasMrTex;
uniform int uShadowsEnabled;
uniform sampler2D uDiffuseTex;
uniform sampler2D uNormalTex;
uniform sampler2D uMrTex;
uniform sampler2D uShadowMap;

uniform float uExposure;
uniform float uEnvIntensity;
uniform float uHemiIntensity;
uniform vec3 uKeyDir;
uniform vec3 uKeyColor;
uniform float uKeyIntensity;
uniform vec3 uFillDir;
uniform vec3 uFillColor;

uniform int uLightCount;
uniform vec3 uLightPos[4];
uniform vec3 uLightColor[4];
uniform float uLightIntensity[4];

uniform vec3 uWireTint;

out vec4 FragColor;

const float PI = 3.14159265359;

float calcDirectionalShadow(vec4 lightSpacePos, vec3 N, vec3 L) {
    if (uShadowsEnabled == 0) return 0.0;
    vec3 projCoords = lightSpacePos.xyz / max(lightSpacePos.w, 0.0001);
    projCoords = projCoords * 0.5 + 0.5;
    if (projCoords.z > 1.0 || projCoords.x < 0.0 || projCoords.x > 1.0 || projCoords.y < 0.0 || projCoords.y > 1.0)
        return 0.0;

    float bias = max(0.0022 * (1.0 - max(dot(N, L), 0.0)), 0.0006);
    vec2 texelSize = 1.0 / vec2(textureSize(uShadowMap, 0));
    float shadow = 0.0;
    for (int x = -1; x <= 1; ++x) {
        for (int y = -1; y <= 1; ++y) {
            float pcfDepth = texture(uShadowMap, projCoords.xy + vec2(x, y) * texelSize).r;
            shadow += (projCoords.z - bias > pcfDepth) ? 1.0 : 0.0;
        }
    }
    return shadow / 9.0;
}

vec3 perturbNormal(vec3 N, vec3 p, vec2 uv) {
    vec3 mapN = texture(uNormalTex, uv).xyz * 2.0 - 1.0;
    vec3 dp1 = dFdx(p);
    vec3 dp2 = dFdy(p);
    vec2 duv1 = dFdx(uv);
    vec2 duv2 = dFdy(uv);
    vec3 dp2perp = cross(dp2, N);
    vec3 dp1perp = cross(N, dp1);
    vec3 T = dp2perp * duv1.x + dp1perp * duv2.x;
    vec3 B = dp2perp * duv1.y + dp1perp * duv2.y;
    float invmax = inversesqrt(max(dot(T, T), dot(B, B)) + 1e-6);
    mat3 TBN = mat3(T * invmax, B * invmax, N);
    return normalize(TBN * mapN);
}

float distributionGGX(vec3 N, vec3 H, float roughness) {
    float a = roughness * roughness;
    float a2 = a * a;
    float NdotH = max(dot(N, H), 0.0);
    float denom = (NdotH * NdotH * (a2 - 1.0) + 1.0);
    return a2 / max(PI * denom * denom, 0.0001);
}

float geometrySmith(float NdotV, float NdotL, float roughness) {
    float r = roughness + 1.0;
    float k = (r * r) / 8.0;
    float ggxV = NdotV / (NdotV * (1.0 - k) + k);
    float ggxL = NdotL / (NdotL * (1.0 - k) + k);
    return ggxV * ggxL;
}

vec3 fresnelSchlick(float cosTheta, vec3 F0) {
    return F0 + (1.0 - F0) * pow(clamp(1.0 - cosTheta, 0.0, 1.0), 5.0);
}

vec3 evalLight(vec3 L, vec3 radiance, vec3 N, vec3 V, vec3 albedo, float roughness, float metallic, vec3 F0) {
    vec3 H = normalize(V + L);
    float NdotL = max(dot(N, L), 0.0);
    float NdotV = max(dot(N, V), 0.001);
    if (NdotL <= 0.0) return vec3(0.0);

    float D = distributionGGX(N, H, roughness);
    float G = geometrySmith(NdotV, NdotL, roughness);
    vec3 F = fresnelSchlick(max(dot(H, V), 0.0), F0);

    vec3 spec = (D * G * F) / max(4.0 * NdotV * NdotL, 0.001);
    vec3 kD = (vec3(1.0) - F) * (1.0 - metallic);
    return (kD * albedo / PI + spec) * radiance * NdotL;
}

vec3 acesFilm(vec3 x) {
    float a = 2.51;
    float b = 0.03;
    float c = 2.43;
    float d = 0.59;
    float e = 0.14;
    return clamp((x * (a * x + b)) / (x * (c * x + d) + e), 0.0, 1.0);
}

vec3 evalMatCap(vec3 vn) {
    vec2 m = clamp(vn.xy * 0.5 + 0.5, 0.0, 1.0);
    float rad = length(vn.xy);
    float light1 = pow(max(dot(vn, normalize(vec3(0.45, 0.65, 0.62))), 0.0), 3.0);
    float spec = pow(max(dot(vn, normalize(vec3(0.35, 0.55, 0.75))), 0.0), 36.0);
    float rim = pow(clamp(rad, 0.0, 1.0), 2.8);

    if (uMatCapPreset == 0) {
        return vec3(0.42, 0.17, 0.13) + light1 * vec3(0.42, 0.21, 0.16) + rim * vec3(0.18, 0.07, 0.05) + spec * vec3(0.12);
    } else if (uMatCapPreset == 1) {
        float sky = smoothstep(-0.2, 0.4, vn.y + 0.15 * sin(m.x * 12.0));
        vec3 base = mix(vec3(0.18, 0.21, 0.27), vec3(0.84, 0.89, 0.96), sky);
        return base + pow(max(spec, 0.0001), 0.5) * vec3(0.55) + rim * vec3(0.25);
    } else if (uMatCapPreset == 2) {
        return vec3(0.62, 0.66, 0.72) + light1 * vec3(0.30, 0.31, 0.34) + spec * vec3(0.45) + rim * vec3(0.16, 0.19, 0.24);
    } else if (uMatCapPreset == 3) {
        return vec3(0.60, 0.45, 0.32) + light1 * vec3(0.36, 0.29, 0.22) + rim * vec3(0.28, 0.16, 0.10) + spec * vec3(0.22);
    }
    return vec3(0.05, 0.06, 0.08) + light1 * vec3(0.16, 0.20, 0.26) + spec * vec3(0.85) + rim * vec3(0.18, 0.25, 0.38);
}

void main() {
    vec3 N = normalize(vWorldNormal);
    if (!gl_FrontFacing) N = -N;
    vec3 V = normalize(uCamPos - vWorldPos);

    if (uShadingMode == 7) {
        FragColor = vec4(uWireTint, 1.0);
        return;
    }
    if (uShadingMode == 3) {
        FragColor = vec4(N * 0.5 + 0.5, 1.0);
        return;
    }
    if (uShadingMode == 4) {
        vec2 c = floor(vUv * 12.0);
        float chk = mod(c.x + c.y, 2.0);
        vec3 col = mix(vec3(0.16, 0.19, 0.24), vec3(0.82, 0.85, 0.90), chk);
        col = mix(col, vec3(vUv.x, vUv.y, 0.35), 0.32);
        float ndl = max(dot(N, normalize(uKeyDir)), 0.0) * 0.55 + 0.45;
        FragColor = vec4(col * ndl, 1.0);
        return;
    }
    if (uShadingMode == 6) {
        vec3 viewN = normalize(mat3(uView) * N);
        vec3 mc = evalMatCap(viewN);
        FragColor = vec4(clamp(mc, 0.0, 1.0), 1.0);
        return;
    }

    vec3 albedo = uBaseColor;
    float roughness = clamp(uRoughness, 0.04, 1.0);
    float metallic = clamp(uMetallic, 0.0, 1.0);
    vec3 emissive = uEmissive;

    if (uShadingMode == 0) {
        if (uHasDiffuseTex == 1) {
            vec4 tex = texture(uDiffuseTex, vUv);
            albedo = pow(tex.rgb, vec3(2.2)) * uBaseColor;
        }
        if (uHasNormalTex == 1) {
            N = perturbNormal(N, vWorldPos, vUv);
        }
        if (uHasMrTex == 1) {
            vec3 mr = texture(uMrTex, vUv).rgb;
            roughness = clamp(mr.g * uRoughness, 0.04, 1.0);
            metallic = clamp(mr.b * uMetallic, 0.0, 1.0);
        }
    } else if (uShadingMode == 1) {
        albedo = vec3(0.62, 0.64, 0.68);
        roughness = 0.86;
        metallic = 0.02;
        emissive = vec3(0.0);
    } else if (uShadingMode == 2) {
        albedo = vec3(0.55, 0.26, 0.21);
        roughness = 0.62;
        metallic = 0.04;
        emissive = vec3(0.0);
    } else if (uShadingMode == 5) {
        if (uHasDiffuseTex == 1) {
            albedo = texture(uDiffuseTex, vUv).rgb * uBaseColor;
        }
        float ndl = dot(N, normalize(uKeyDir));
        float band = ndl > 0.45 ? 1.0 : (ndl > 0.05 ? 0.72 : 0.42);
        float rim = pow(1.0 - max(dot(N, V), 0.0), 3.0) * 0.22;
        vec3 col = albedo * band + vec3(rim) * uKeyColor;
        FragColor = vec4(clamp(col, 0.0, 1.0), 1.0);
        return;
    }

    vec3 F0 = mix(vec3(0.04), albedo, metallic);
    vec3 Lo = vec3(0.0);

    vec3 keyL = normalize(uKeyDir);
    float shadow = calcDirectionalShadow(vLightSpacePos, N, keyL);
    Lo += evalLight(keyL, uKeyColor * uKeyIntensity, N, V, albedo, roughness, metallic, F0) * (1.0 - shadow * 0.82);
    Lo += evalLight(normalize(uFillDir), uFillColor * 0.75, N, V, albedo, roughness, metallic, F0);
    vec3 rimDir = normalize(vec3(-uKeyDir.x, 0.8, -uKeyDir.z));
    Lo += evalLight(rimDir, vec3(0.75, 0.82, 0.95) * 0.55, N, V, albedo, roughness, metallic, F0);

    for (int i = 0; i < 4; i++) {
        if (i >= uLightCount) break;
        vec3 toL = uLightPos[i] - vWorldPos;
        float dist = length(toL);
        vec3 L = toL / max(dist, 0.001);
        float atten = 1.0 / (1.0 + 0.18 * dist + 0.08 * dist * dist);
        Lo += evalLight(L, uLightColor[i] * uLightIntensity[i] * atten, N, V, albedo, roughness, metallic, F0);
    }

    float hemi = N.y * 0.5 + 0.5;
    vec3 skyCol = vec3(0.78, 0.84, 0.95);
    vec3 groundCol = vec3(0.18, 0.19, 0.23);
    vec3 envDiff = mix(groundCol, skyCol, hemi) * (0.42 * uHemiIntensity + 0.26 * uEnvIntensity);

    vec3 R = reflect(-V, N);
    float envHemi = R.y * 0.5 + 0.5;
    vec3 envSpecColor = mix(vec3(0.12, 0.13, 0.16), vec3(0.92, 0.95, 1.0), pow(envHemi, 1.5)) * uEnvIntensity * (1.0 - roughness * 0.65);
    vec3 F_env = fresnelSchlick(max(dot(N, V), 0.0), F0);
    vec3 ambient = (1.0 - F_env) * (1.0 - metallic) * albedo * envDiff + F_env * envSpecColor * 0.55;

    vec3 color = ambient + Lo + emissive;
    color = acesFilm(color * uExposure);
    color = pow(color, vec3(1.0 / 2.2));
    FragColor = vec4(color, 1.0);
}
";

    public const string LineVertex = @"#version 330 core
layout(location = 0) in vec3 aPos;
layout(location = 1) in vec3 aColor;

uniform mat4 uMvp;
out vec3 vColor;

void main() {
    vColor = aColor;
    gl_Position = uMvp * vec4(aPos, 1.0);
}
";

    public const string LineFragment = @"#version 330 core
in vec3 vColor;
out vec4 FragColor;

void main() {
    FragColor = vec4(vColor, 1.0);
}
";
}
