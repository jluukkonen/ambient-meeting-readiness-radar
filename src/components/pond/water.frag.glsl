#version 300 es
precision highp float;

in vec2 vUv;
out vec4 outColor;

uniform sampler2D uBed;
uniform sampler2D uDepth;
uniform sampler2D uCreature;
uniform float uHasCreature;
uniform sampler2D uCanopy;
uniform float uHasCanopy;
uniform vec2 uSize;
uniform float uTime;
uniform float uMood;
uniform vec4 uRipples[8];
uniform int uRippleCount;
uniform float uBloom;
uniform vec3 uBloomTint;

const float RIPPLE_SPEED = 118.0;

// Travelling wave packets: a crest moving at one surface speed with exponentially weaker
// trailing rings, decaying as it spreads. Returns the height in x and its gradient in yz, so one
// pass feeds both the refraction offset and the crest relief. Only live ripples are visited.
vec3 rippleField(vec2 p) {
  vec3 field = vec3(0.0);
  for (int i = 0; i < 8; i++) {
    if (i >= uRippleCount) break;
    vec4 r = uRipples[i];
    float age = uTime - r.z;
    if (age <= 0.0 || age > 3.6) continue;
    vec2 away = p - r.xy;
    float d = length(away);
    float s = d - age * RIPPLE_SPEED;
    float envelope = exp(-abs(s) * 0.05) * exp(-age * 0.8) * r.w;
    float phase = s * 0.24;
    field.x += sin(phase) * envelope;
    field.yz += (0.24 * cos(phase) - 0.05 * sign(s) * sin(phase)) * envelope * away / max(d, 0.001);
  }
  return field;
}

// Ambient swell: four plane waves. Each has an analytic gradient, so the surface slope costs one
// evaluation instead of three finite-difference samples.
vec3 swellField(vec2 p, float t) {
  vec3 field = vec3(0.0);
  vec2 k;
  float phase;

  k = vec2(0.011, 0.006);
  phase = dot(p, k) + t * 0.85;
  field += vec3(0.55 * sin(phase), 0.55 * cos(phase) * k);

  k = vec2(-0.008, 0.012);
  phase = dot(p, k) + t * 0.65;
  field += vec3(0.40 * cos(phase), -0.40 * sin(phase) * k);

  k = vec2(0.019, -0.016);
  phase = dot(p, k) + t * 1.15;
  field += vec3(0.20 * sin(phase), 0.20 * cos(phase) * k);

  k = vec2(0.031, 0.027);
  phase = dot(p, k) - t * 1.45;
  field += vec3(0.09 * cos(phase), -0.09 * sin(phase) * k);

  return field;
}

// Ridged warped sines read as a caustic network without any texture.
float caustic(vec2 p, float t) {
  vec2 q = p * 0.021;
  float a = sin(q.x * 1.7 + t * 0.55 + sin(q.y * 2.3 + t * 0.35) * 1.4);
  float b = sin(q.y * 1.9 - t * 0.45 + sin(q.x * 2.1 - t * 0.30) * 1.3);
  float c = sin((q.x + q.y) * 1.3 + t * 0.40 + sin((q.x - q.y) * 1.6 - t * 0.25) * 1.2);
  float v = 1.0 - abs((a + b + c) / 3.0);
  return pow(clamp(v, 0.0, 1.0), 5.0);
}

// Diagonal sun shafts entering from the upper left.
float shafts(vec2 p, float t) {
  vec2 dir = normalize(vec2(0.78, 0.62));
  float along = dot(p, dir);
  float across = dot(p, vec2(-dir.y, dir.x));
  float band = sin(across * 0.0055 + sin(along * 0.0035 + t * 0.12) * 1.6 + t * 0.04);
  band = smoothstep(0.15, 1.0, band);
  float fine = 0.55 + 0.45 * sin(across * 0.019 + t * 0.09 + sin(along * 0.007) * 2.0);
  float fall = 1.0 - smoothstep(0.0, uSize.x + uSize.y, along);
  return band * fine * (0.35 + 0.65 * fall);
}

void main() {
  vec2 p = vec2(vUv.x * uSize.x, (1.0 - vUv.y) * uSize.y);

  vec3 swell = swellField(p, uTime);
  vec3 ripple = rippleField(p);
  vec2 grad = swell.yz + ripple.yz;

  float shallow = texture(uDepth, vUv).r;
  vec2 offset = grad * mix(15.0, 5.0, shallow);
  vec2 uvOffset = vec2(offset.x, -offset.y) / uSize;

  vec3 col = vec3(
    texture(uBed, clamp(vUv + uvOffset * 1.06, 0.001, 0.999)).r,
    texture(uBed, clamp(vUv + uvOffset, 0.001, 0.999)).g,
    texture(uBed, clamp(vUv + uvOffset * 0.94, 0.001, 0.999)).b
  );

  float t = uTime;
  vec2 cp = p + offset * 2.0;
  float caust = caustic(cp, t) * 0.65 + caustic(cp * 1.63 + vec2(37.0, 11.0), t * 1.27 + 5.0) * 0.55;
  col += vec3(1.0, 0.97, 0.84) * caust * (0.015 + 0.10 * shallow) * (1.0 + uMood * 0.5);

  col += vec3(1.0, 0.96, 0.82) * shafts(p, t) * (0.03 + 0.03 * uMood);

  // Creatures swim between the bed and the surface: less refraction than the bed, a little more
  // absorption in deep water, and the caustic network plays across their backs.
  if (uHasCreature > 0.5) {
    vec2 fishUv = clamp(vUv + uvOffset * 0.5, 0.001, 0.999);
    vec4 fish = texture(uCreature, fishUv);
    vec3 fishCol = mix(fish.rgb, fish.rgb * vec3(0.80, 0.95, 0.92), (1.0 - shallow) * 0.3);
    col = mix(col, fishCol, fish.a);
    col += vec3(1.0, 0.97, 0.84) * caust * fish.a * (0.05 + 0.05 * shallow) * (1.0 + uMood * 0.5);
  }

  // Ripple relief: lit crests, shaded troughs.
  float rh = ripple.x;
  col += vec3(0.95, 1.0, 0.97) * max(rh, 0.0) * 0.16;
  col *= 1.0 - max(-rh, 0.0) * 0.14;

  vec3 n = normalize(vec3(-grad * 16.0, 1.0));
  vec3 lightDir = normalize(vec3(-0.45, -0.55, 0.70));
  vec3 halfVec = normalize(lightDir + vec3(0.0, 0.0, 1.0));
  float spec = pow(max(dot(n, halfVec), 0.0), 220.0);
  col += vec3(1.0, 0.98, 0.92) * spec * 0.2;

  col = mix(col, col * vec3(0.86, 0.96, 0.94), (1.0 - shallow) * 0.35);

  vec2 q = vUv - 0.5;
  col *= 1.0 - smoothstep(0.35, 0.95, length(q) * 1.25) * 0.22;

  // Lily pads and reeds sit on top of the finished water: no refraction, glints or vignette.
  if (uHasCanopy > 0.5) {
    vec4 canopy = texture(uCanopy, vUv);
    col = col * (1.0 - canopy.a) + canopy.rgb;
  }

  // Phase light: a soft wash from the sun side that the engine breathes with the pond phase.
  if (uBloom > 0.001) {
    vec2 s = (vUv - vec2(0.30, 0.92)) * vec2(0.85, 1.3);
    float wash = 1.0 - smoothstep(0.0, 1.1, length(s));
    col += uBloomTint * wash * uBloom * 0.5;
  }

  outColor = vec4(col, 1.0);
}
