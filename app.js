(function () {
  const canvas = document.getElementById('gl-canvas');
  const gl = canvas.getContext('webgl2', { antialias: true, alpha: true, powerPreference: 'high-performance' });

  if (!gl) {
    document.getElementById('app').innerHTML =
      '<div style="display:flex;align-items:center;justify-content:center;height:100dvh;color:#e9e6de;font-size:14px;">WebGL2 is required for the 3D Cavendish Banana Studio.</div>';
    return;
  }

  // ─── GLSL ES 3.00 LINEAR-SPACE PBR + SUBSURFACE SCATTERING + ANATOMICAL SPOTLIGHT SHADER ───
  const VS_SRC = `#version 300 es
  precision highp float;

  layout(location = 0) in vec3 aPos;
  layout(location = 1) in vec3 aNorm;
  layout(location = 2) in vec4 aUVMP; // x = s (or radial r), y = phi, z = matType, w = partId

  uniform mat4 uMVP;
  uniform mat4 uModel;
  uniform mat3 uNormalMat;

  out vec3 vWorldPos;
  out vec3 vNormal;
  out vec4 vUVMP;

  void main() {
    vec4 wp = uModel * vec4(aPos, 1.0);
    vWorldPos = wp.xyz;
    vNormal = normalize(uNormalMat * aNorm);
    vUVMP = aUVMP;
    gl_Position = uMVP * vec4(aPos, 1.0);
  }`;

  const FS_SRC = `#version 300 es
  precision highp float;

  in vec3 vWorldPos;
  in vec3 vNormal;
  in vec4 vUVMP;

  uniform vec3 uCamPos;
  uniform float uRipeness;
  uniform float uBlueprint;
  uniform float uFocusPart; // -1.0 = none, 0..5 = spotlight anatomical part

  out vec4 fragColor;

  float hash21(vec2 p) {
    p = fract(p * vec2(234.34, 435.345));
    p += dot(p, p + 34.23);
    return fract(p.x * p.y);
  }

  float noise2(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    vec2 u = f * f * (3.0 - 2.0 * f);
    float a = hash21(i);
    float b = hash21(i + vec2(1.0, 0.0));
    float c = hash21(i + vec2(0.0, 1.0));
    float d = hash21(i + vec2(1.0, 1.0));
    return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
  }

  float fbm(vec2 p) {
    float v = 0.0;
    float a = 0.5;
    for (int i = 0; i < 4; i++) {
      v += a * noise2(p);
      p *= 2.04;
      a *= 0.5;
    }
    return v;
  }

  void main() {
    float s = vUVMP.x;
    float phi = vUVMP.y;
    int matId = int(floor(vUVMP.z + 0.5));
    float partId = vUVMP.w;

    // ── SOFT STUDIO PEDESTAL FLOOR SHADOW / CAD RETICLE ──
    if (matId == 6) {
      float r = s;
      if (uBlueprint > 0.5) {
        float ring1 = smoothstep(0.015, 0.0, abs(r - 0.88));
        float ring2 = smoothstep(0.012, 0.0, abs(r - 0.55));
        float ticks = smoothstep(0.96, 0.995, abs(cos(phi * 18.0))) * smoothstep(0.80, 0.92, r) * (1.0 - smoothstep(0.92, 0.96, r));
        float alpha = clamp((ring1 * 0.35 + ring2 * 0.22 + ticks * 0.45), 0.0, 0.65);
        fragColor = vec4(0.55, 0.85, 1.0, alpha);
      } else {
        float glow = exp(-r * r * 3.8);
        float rim = smoothstep(0.012, 0.0, abs(r - 0.86)) * 0.10;
        fragColor = vec4(vec3(0.02, 0.024, 0.032) + vec3(0.18, 0.16, 0.10) * rim, clamp(glow * 0.42 + rim, 0.0, 0.55));
      }
      return;
    }

    vec3 N = normalize(gl_FrontFacing ? vNormal : -vNormal);
    vec3 V = normalize(uCamPos - vWorldPos);

    vec3 albedo = vec3(0.92, 0.63, 0.022);
    float roughness = 0.30;
    float specStrength = 0.62;
    float sssWeight = 0.36;
    vec3 sssTint = vec3(0.96, 0.46, 0.02);

    if (matId == 0) {
      // ── OUTER WAXY BANANA PEEL (EXOCARP — Linear RGB calibrated for ACES + sRGB) ──
      float striation = fbm(vec2(phi * 20.0, s * 4.5));
      float pores = noise2(vec2(phi * 64.0, s * 124.0));

      vec3 greenCol = vec3(0.16, 0.42, 0.025);
      vec3 ripeCol = vec3(0.92, 0.63, 0.022);
      vec3 overRipeCol = vec3(0.74, 0.37, 0.014);

      vec3 baseYellow = uRipeness < 0.55
        ? mix(greenCol, ripeCol, smoothstep(0.0, 0.55, uRipeness))
        : mix(ripeCol, overRipeCol, smoothstep(0.55, 1.0, uRipeness));

      // Natural chlorophyll green blush at upper neck & lower tip
      float tipGreen = (smoothstep(0.74, 0.94, s) + smoothstep(0.11, 0.02, s)) * (1.0 - smoothstep(0.46, 0.92, uRipeness));
      albedo = mix(baseYellow, vec3(0.19, 0.43, 0.03), clamp(tipGreen * 0.84, 0.0, 0.88));

      // Subtle russet tone along the 5 pentagonal ridges + longitudinal vascular texture
      float ridge = pow(max(0.0001, cos(5.0 * phi)), 6.0);
      albedo *= (0.91 + 0.14 * striation);
      albedo = mix(albedo, vec3(0.24, 0.11, 0.012), ridge * smoothstep(0.26, 1.0, uRipeness) * 0.48);

      // Multi-scale dark brown melanosis sugar spots
      float spotField1 = noise2(vec2(phi * 9.5, s * 22.0));
      float spotField2 = noise2(vec2(phi * 22.0 + 7.1, s * 48.0 + 3.4));
      float spotField3 = noise2(vec2(phi * 38.0 + 2.3, s * 86.0 + 9.1));
      float spotThresh1 = mix(0.96, 0.54, smoothstep(0.28, 1.0, uRipeness));
      float spotThresh2 = mix(0.97, 0.62, smoothstep(0.35, 1.0, uRipeness));
      float spotThresh3 = mix(0.98, 0.70, smoothstep(0.50, 1.0, uRipeness));
      float spots = smoothstep(spotThresh1, spotThresh1 + 0.085, spotField1) * 0.86
                  + smoothstep(spotThresh2, spotThresh2 + 0.075, spotField2) * 0.65
                  + smoothstep(spotThresh3, spotThresh3 + 0.065, spotField3) * 0.45;
      spots = clamp(spots, 0.0, 1.0);
      albedo = mix(albedo, vec3(0.042, 0.016, 0.004), spots * 0.92);

      // Natural dark woody collar near pedicel & dried floral apex
      float darkTips = smoothstep(0.885, 0.955, s) + smoothstep(0.045, 0.008, s);
      albedo = mix(albedo, vec3(0.052, 0.026, 0.008), clamp(darkTips * 0.88, 0.0, 0.94));

      N = normalize(N + vec3((pores - 0.5) * 0.095, (striation - 0.5) * 0.06, 0.0));
      roughness = mix(0.32, 0.23, smoothstep(0.0, 0.6, uRipeness)) + spots * 0.36;
      specStrength = 0.74 * (1.0 - spots * 0.65);
      sssWeight = 0.38;
      sssTint = vec3(0.96, 0.46, 0.02);
    } else if (matId == 1) {
      // ── INNER PEEL PITH (SPONGY FIBROUS ENDOCARP) ──
      float fibers = fbm(vec2(phi * 28.0, s * 6.5));
      albedo = mix(vec3(0.84, 0.75, 0.48), vec3(0.68, 0.57, 0.32), fibers * 0.58);
      roughness = 0.88;
      specStrength = 0.06;
      sssWeight = 0.18;
      sssTint = vec3(0.92, 0.68, 0.20);
    } else if (matId == 2) {
      // ── PEELED BANANA FLESH EXTERIOR (Warm creamy custard ivory) ──
      float grooves = fbm(vec2(phi * 24.0, s * 7.0));
      float wetMicro = noise2(vec2(phi * 52.0, s * 98.0));
      float carpelLine = pow(max(0.0001, abs(cos(1.5 * phi))), 14.0);
      albedo = mix(vec3(0.90, 0.78, 0.44), vec3(0.80, 0.66, 0.34), grooves * 0.48);
      albedo = mix(albedo, vec3(0.75, 0.59, 0.25), carpelLine * 0.22 + uRipeness * 0.18);
      N = normalize(N + vec3((wetMicro - 0.5) * 0.075, 0.0, (grooves - 0.5) * 0.06));
      roughness = 0.37;
      specStrength = 0.46;
      sssWeight = 0.48;
      sssTint = vec3(0.98, 0.72, 0.20);
    } else if (matId == 3) {
      // ── CROSS-SECTION CUT FACE (ICONIC 3-CARPEL TRIRADIATE STAR & 6 VESTIGIAL SEEDS) ──
      // vUVMP.xy carries exact Cartesian disk coordinates (x, y) in [-1, 1] for distortion-free interpolation
      vec2 disk = vec2(s, phi);
      float r = clamp(length(disk), 0.0, 1.0);
      float ang = atan(disk.y, disk.x);
      float grain = fbm(disk * 11.0 + vec2(4.2, 2.7));
      vec3 cortex = vec3(0.92, 0.81, 0.49);
      vec3 innerPulp = vec3(0.70, 0.51, 0.18);
      albedo = mix(innerPulp, cortex, smoothstep(0.38, 0.78, r));
      albedo *= (0.91 + 0.13 * grain);

      // Subtle darker translucent vascular halo around the central 3-carpel star
      float carpelRing = exp(-((r - 0.54) * (r - 0.54)) / 0.018);
      albedo = mix(albedo, vec3(0.60, 0.41, 0.13), carpelRing * 0.28);

      // Crisp 3-carpel triradiate vascular star (3 arms 120 deg apart)
      float triWave = abs(sin(1.5 * ang));
      float rayWidth = mix(0.24, 0.06, smoothstep(0.0, 0.55, r));
      float rayLine = (1.0 - smoothstep(0.0, rayWidth, triWave)) * (1.0 - smoothstep(0.08, 0.78, r));
      albedo = mix(albedo, vec3(0.32, 0.18, 0.045), rayLine * 0.78);

      // 6 dark-brown vestigial seed ovule specks paired symmetrically along the 3 carpel rays
      float rd = (r - 0.34) / 0.09;
      float seedRing = exp(-(rd * rd));
      float seedAngles = pow(max(0.0001, cos(3.0 * ang + 0.44)), 14.0)
                       + pow(max(0.0001, cos(3.0 * ang - 0.44)), 14.0);
      float seedDots = smoothstep(0.22, 0.58, seedRing * seedAngles);
      albedo = mix(albedo, vec3(0.032, 0.012, 0.003), seedDots * 0.96);

      roughness = 0.24;
      specStrength = 0.54;
      sssWeight = 0.45;
      sssTint = vec3(0.98, 0.70, 0.18);
    } else if (matId == 4) {
      // ── FIBROUS PHLOEM BUNDLES ("BANANA STRINGS") ──
      albedo = vec3(0.78, 0.68, 0.39);
      roughness = 0.78;
      specStrength = 0.12;
      sssWeight = 0.24;
    } else {
      // ── WOODY PEDICEL STEM & DRIED FLORAL TIP ──
      float bark = fbm(vec2(phi * 16.0, s * 22.0));
      vec3 woodyGreen = vec3(0.14, 0.18, 0.032);
      vec3 woodyBrown = vec3(0.065, 0.034, 0.012);
      albedo = mix(woodyGreen, woodyBrown, clamp(uRipeness * 0.68 + bark * 0.55, 0.0, 1.0));
      if (s > 0.985 || s < 0.008) {
        albedo = vec3(0.042, 0.022, 0.008) * (0.75 + 0.5 * bark);
      }
      roughness = 0.88;
      specStrength = 0.06;
      sssWeight = 0.04;
    }

    // ── STUDIO LIGHTING RIG (Softbox Key + Cool Studio Rim + Warm Bounce) ──
    vec3 L1 = normalize(vec3(2.8, 3.6, 4.2));
    vec3 L2 = normalize(vec3(-3.6, 1.4, -2.4));
    vec3 L3 = normalize(vec3(1.0, -3.2, 2.0));

    float NdotL1 = dot(N, L1);
    float diff1 = max(NdotL1, 0.0);
    float wrap1 = max((NdotL1 + 0.45) / 1.45, 0.0);
    float diff2 = max(dot(N, L2), 0.0);
    float diff3 = max(dot(N, L3), 0.0);

    vec3 H1 = normalize(L1 + V);
    vec3 H2 = normalize(L2 + V);
    float shininess = mix(116.0, 8.0, roughness * roughness);
    float spec1 = pow(max(dot(N, H1), 0.0001), shininess) * specStrength;
    float spec2 = pow(max(dot(N, H2), 0.0001), shininess * 0.65) * specStrength * 0.50;
    float fresnel = pow(max(1.0 - max(dot(N, V), 0.0), 0.0001), 3.6);

    vec3 ambient = albedo * 0.22;
    vec3 keyLight = albedo * diff1 * vec3(1.08, 1.02, 0.94) * 1.12;
    vec3 sssGlow = sssTint * (wrap1 * wrap1) * (1.0 - diff1) * sssWeight * 0.68;
    vec3 rimLight = albedo * diff2 * vec3(0.76, 0.88, 1.08) * 0.50 + vec3(0.95, 0.92, 0.86) * fresnel * 0.16;
    vec3 fillLight = albedo * diff3 * vec3(1.0, 0.88, 0.70) * 0.28;
    vec3 specular = vec3(1.0, 0.97, 0.88) * spec1 + vec3(0.84, 0.90, 1.0) * spec2;

    vec3 color = ambient + keyLight + sssGlow + rimLight + fillLight + specular;

    if (uBlueprint > 0.5) {
      float rim = pow(max(1.0 - max(dot(N, V), 0.0), 0.0001), 2.1);
      float luma = dot(color, vec3(0.299, 0.587, 0.114));
      vec3 bpBase = mix(vec3(0.06, 0.24, 0.47), vec3(0.46, 0.80, 0.99), clamp(luma * 0.96, 0.0, 1.0));
      float contour = smoothstep(0.92, 0.98, abs(sin(s * 95.0))) * 0.12;
      color = bpBase + vec3(0.62, 0.90, 1.0) * (rim * 0.78 + contour);
    }

    // ── ANATOMICAL INSPECTOR SPOTLIGHT ──
    if (uFocusPart >= 0.0) {
      bool isFocused = abs(partId - uFocusPart) < 0.25;
      if (isFocused) {
        float focusRim = pow(max(1.0 - max(dot(N, V), 0.0), 0.0001), 2.3);
        vec3 rimCol = uBlueprint > 0.5 ? vec3(0.60, 0.94, 1.0) : vec3(1.0, 0.82, 0.24);
        color = color * 1.12 + rimCol * focusRim * 0.55;
      } else {
        float gray = dot(color, vec3(0.299, 0.587, 0.114));
        color = mix(vec3(gray), color, 0.22) * 0.28;
      }
    }

    // ACES Filmic Tone Mapping + sRGB Gamma
    color = (color * (2.51 * color + 0.03)) / (color * (2.43 * color + 0.59) + 0.14);
    color = pow(clamp(color, 0.0, 1.0), vec3(1.0 / 2.2));

    fragColor = vec4(color, 1.0);
  }`;

  function compile(type, src) {
    const sh = gl.createShader(type);
    gl.shaderSource(sh, src);
    gl.compileShader(sh);
    if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) {
      throw new Error(gl.getShaderInfoLog(sh) || 'Shader compilation failed');
    }
    return sh;
  }

  const prog = gl.createProgram();
  gl.attachShader(prog, compile(gl.VERTEX_SHADER, VS_SRC));
  gl.attachShader(prog, compile(gl.FRAGMENT_SHADER, FS_SRC));
  gl.linkProgram(prog);
  if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
    throw new Error(gl.getProgramInfoLog(prog) || 'Program link failed');
  }
  gl.useProgram(prog);

  const uMVP = gl.getUniformLocation(prog, 'uMVP');
  const uModel = gl.getUniformLocation(prog, 'uModel');
  const uNormalMat = gl.getUniformLocation(prog, 'uNormalMat');
  const uCamPos = gl.getUniformLocation(prog, 'uCamPos');
  const uRipeness = gl.getUniformLocation(prog, 'uRipeness');
  const uBlueprint = gl.getUniformLocation(prog, 'uBlueprint');
  const uFocusPart = gl.getUniformLocation(prog, 'uFocusPart');

  // ─── ANATOMICAL LAYER METADATA & VISIBILITY ───
  const PART_INFO = {
    0: {
      badge: 'PART 01 · WOODY PEDICEL STEM',
      copy: 'Fibrous lignified pedicel that attaches each Cavendish finger to the bunch crown. Dynamically rides on a peeled exocarp petal when opened.',
    },
    1: {
      badge: 'PART 02 · 5 EXOCARP PEEL PETALS',
      copy: 'Outer waxy cuticle divided along 5 natural pentagonal ridges. Chlorophyll degrades to carotenoids and dark melanosis spots as ripeness increases.',
    },
    2: {
      badge: 'PART 03 · SPONGY ENDOCARP PITH',
      copy: 'Matte, fibrous inner lining of the peel rich in pectin and structural cellulose fibers, exposed along torn petal margins and draped undersides.',
    },
    3: {
      badge: 'PART 04 · 5 FIBROUS PHLOEM BUNDLES',
      copy: 'Longitudinal vascular phloem conduits ("banana strings") that distribute photosynthate nutrients down the developing berry between peel and flesh.',
    },
    4: {
      badge: 'PART 05 · 5 CARPEL FRUIT SLICES',
      copy: 'Starch-rich parenchyma pulp organized into 3 fused carpels forming an iconic triradiate vascular star with 6 paired dark vestigial seed ovules.',
    },
    5: {
      badge: 'PART 06 · DRIED FLORAL PERIANTH TIP',
      copy: 'Dark dried remnant of the blossom perianth and calyx located at the distal apex opposite the woody pedicel crown.',
    },
  };

  const DEFAULT_DETAIL = {
    badge: 'BOTANICAL SPEC',
    copy: 'Triploid AAA Cavendish cultivar — seedless parthenocarpic berry featuring 5 pentagonal exocarp ridges and 3 fused internal carpels.',
  };

  const layerVis = [true, true, true, true, true, true];
  let focusedPart = -1;

  // ─── BANANA SPINE & RADIUS PARAMETRICS ───
  function evalSpine(s) {
    const theta = -0.84 + s * 1.76;
    const R = 2.60;
    const px = -2.05 + R * Math.cos(theta);
    const py = R * Math.sin(theta) - 0.14;
    return {
      p: [px, py, 0],
      T: [-Math.sin(theta), Math.cos(theta), 0],
      N: [Math.cos(theta), Math.sin(theta), 0],
      B: [0, 0, 1],
    };
  }

  function fruitRadius(s) {
    if (s < 0.04) return 0.08 + (s / 0.04) * 0.22;
    if (s < 0.16) {
      const t = (s - 0.04) / 0.12;
      return 0.30 + Math.sin(t * Math.PI * 0.5) * 0.17;
    }
    if (s < 0.74) {
      const t = (s - 0.16) / 0.58;
      return 0.47 + Math.sin(t * Math.PI) * 0.045;
    }
    if (s < 0.88) {
      const t = (s - 0.74) / 0.14;
      return 0.47 * (1 - t * 0.56) + 0.17 * t * 0.56;
    }
    const t = Math.min(1, (s - 0.88) / 0.12);
    return 0.22 - Math.sin(t * Math.PI * 0.72) * 0.06 + (t > 0.78 ? (t - 0.78) * 0.26 : 0);
  }

  function ridgeScale(phi, strength) {
    return 1.0 + strength * Math.cos(5.0 * phi);
  }

  // ─── HIGH-RESOLUTION DYNAMIC MESH BUILDER ───
  function buildBananaMesh(peelAmt, explodeAmt) {
    const pos = [];
    const norm = [];
    const uvmp = [];
    const idx = [];

    function pushTri(a, b, c) {
      idx.push(a, b, c);
    }

    function addVertex(p, n, u, v, m, partId) {
      const id = pos.length / 3;
      pos.push(p[0], p[1], p[2]);
      norm.push(n[0], n[1], n[2]);
      uvmp.push(u, v, m, partId);
      return id;
    }

    function ringPt(sp, r, phi) {
      const cp = Math.cos(phi), sphi = Math.sin(phi);
      return [
        sp.p[0] + (sp.N[0] * cp + sp.B[0] * sphi) * r,
        sp.p[1] + (sp.N[1] * cp + sp.B[1] * sphi) * r,
        sp.p[2] + (sp.N[2] * cp + sp.B[2] * sphi) * r,
      ];
    }

    function ringDir(sp, phi) {
      const cp = Math.cos(phi), sphi = Math.sin(phi);
      return [
        sp.N[0] * cp + sp.B[0] * sphi,
        sp.N[1] * cp + sp.B[1] * sphi,
        sp.N[2] * cp + sp.B[2] * sphi,
      ];
    }

    // ── 1. CREAMY BANANA FRUIT (5 SEPARABLE TRIRADIATE CROSS-SECTION SLICES — Part 4) ──
    if (layerVis[4]) {
      const sliceRanges = [
        [0.055, 0.21],
        [0.21, 0.37],
        [0.37, 0.53],
        [0.53, 0.69],
        [0.69, 0.855],
      ];
      const phiSegs = 40;
      const sSegsPerSlice = 12;

      for (let sl = 0; sl < sliceRanges.length; sl++) {
        const [s0, s1] = sliceRanges[sl];
        const sMid = (s0 + s1) * 0.5;
        const midSp = evalSpine(sMid);
        const shiftMag = (sl - 2) * explodeAmt * 0.44;
        const ox = midSp.T[0] * shiftMag;
        const oy = midSp.T[1] * shiftMag;

        const baseV = pos.length / 3;
        for (let is = 0; is <= sSegsPerSlice; is++) {
          const t = is / sSegsPerSlice;
          const s = s0 + (s1 - s0) * t;
          const sp = evalSpine(s);
          let endFactor = 1.0;
          if (sl === 0 && t < 0.35) endFactor = 0.56 + Math.sin((t / 0.35) * Math.PI * 0.5) * 0.44;
          if (sl === 4 && t > 0.60) {
            const et = (t - 0.60) / 0.40;
            endFactor = Math.max(0.14, Math.sqrt(Math.max(0.0, 1.0 - et * et * 0.96)));
          }

          const rBase = fruitRadius(s) * 0.86 * endFactor;
          for (let ip = 0; ip <= phiSegs; ip++) {
            const phi = (ip / phiSegs) * Math.PI * 2;
            const r = rBase * ridgeScale(phi, 0.025);
            const pt = ringPt(sp, r, phi);
            const n = ringDir(sp, phi);
            addVertex([pt[0] + ox, pt[1] + oy, pt[2]], n, s, phi, 2, 4);
          }
        }

        const stride = phiSegs + 1;
        for (let is = 0; is < sSegsPerSlice; is++) {
          for (let ip = 0; ip < phiSegs; ip++) {
            const a = baseV + is * stride + ip;
            const b = a + stride;
            pushTri(a, b, b + 1);
            pushTri(a, b + 1, a + 1);
          }
        }

        const addCap = (sCap, flip) => {
          const sp = evalSpine(sCap);
          const endFac = sl === 0 && flip ? 0.56 : sl === 4 && !flip ? 0.14 : 1.0;
          const rBase = fruitRadius(sCap) * 0.86 * endFac;
          const capN = flip ? [-sp.T[0], -sp.T[1], 0] : [sp.T[0], sp.T[1], 0];
          const center = [sp.p[0] + ox, sp.p[1] + oy, sp.p[2]];
          const matCap = (sl === 4 && !flip) || (sl === 0 && flip) ? 2 : 3;
          const cIdx = addVertex(center, capN, 0.0, 0.0, matCap, 4);
          const ringStart = pos.length / 3;
          for (let ip = 0; ip <= phiSegs; ip++) {
            const phi = (ip / phiSegs) * Math.PI * 2;
            const r = rBase * ridgeScale(phi, 0.025);
            const pt = ringPt(sp, r, phi);
            addVertex([pt[0] + ox, pt[1] + oy, pt[2]], capN, Math.cos(phi), Math.sin(phi), matCap, 4);
          }
          for (let ip = 0; ip < phiSegs; ip++) {
            if (flip) pushTri(cIdx, ringStart + ip + 1, ringStart + ip);
            else pushTri(cIdx, ringStart + ip, ringStart + ip + 1);
          }
        };
        addCap(s0, true);
        addCap(s1, false);
      }
    }

    // ── 2. FIVE ARTICULATED GRAVITY-DRAPED PEEL PETALS (Exocarp Part 1 + Endocarp Pith Part 2) ──
    const petals = 5;
    const peelRows = 40;
    const peelCols = 12;
    const sStartPeel = 0.032;
    const sEndPeel = 0.905;
    const sHinge = 0.905 - peelAmt * 0.63;

    let stemAttachPos = null;
    let stemAttachTan = null;
    let stemAttachNorm = null;

    if (layerVis[1] || layerVis[2] || layerVis[0]) {
      for (let k = 0; k < petals; k++) {
        const phiCenter = (k + 0.5) * ((Math.PI * 2) / petals);
        const halfSpan = ((Math.PI * 2) / petals) * 0.494;
        const spMid = evalSpine(0.48);
        const radDirMid = ringDir(spMid, phiCenter);
        const ex = radDirMid[0] * explodeAmt * 1.18;
        const ey = radDirMid[1] * explodeAmt * 1.18;
        const ez = radDirMid[2] * explodeAmt * 1.18;

        const hingeSClamped = Math.min(sEndPeel, Math.max(sStartPeel, sHinge));
        const hingeSp = evalSpine(hingeSClamped);
        const hingeD = ringDir(hingeSp, phiCenter);
        const hingeR = fruitRadius(hingeSClamped);

        const evalPeelGrid = (isOuter) => {
          const verts = [];
          const norms = [];
          for (let ir = 0; ir <= peelRows; ir++) {
            const fracS = ir / peelRows;
            const s = sStartPeel + (sEndPeel - sStartPeel) * fracS;
            const sp = evalSpine(s);
            const rFruit = fruitRadius(s);
            const thick = 0.065 * (s > 0.78 ? 0.82 : 1.0);
            const rLayer = isOuter ? rFruit * 1.015 : rFruit * 0.895;

            const rowP = [];
            const rowN = [];

            if (s <= sHinge || peelAmt <= 0.002) {
              for (let ic = 0; ic <= peelCols; ic++) {
                const u = ic / peelCols;
                const phi = phiCenter + (u - 0.5) * 2.0 * halfSpan;
                const r = rLayer * ridgeScale(phi, isOuter ? 0.068 : 0.035);
                const pt = ringPt(sp, r, phi);
                const d = ringDir(sp, phi);
                const n = isOuter ? d : [-d[0], -d[1], -d[2]];
                rowP.push([pt[0] + ex, pt[1] + ey, pt[2] + ez]);
                rowN.push(n);
              }
            } else {
              const arcLen = (s - sHinge) * 3.75;
              const maxAngle = 2.48;
              const stepsCurl = 14;
              const ds = arcLen / stepsCurl;

              let cx = hingeSp.p[0] + hingeD[0] * (hingeR * (isOuter ? 1.015 : 0.895));
              let cy = hingeSp.p[1] + hingeD[1] * (hingeR * (isOuter ? 1.015 : 0.895));
              let cz = hingeSp.p[2] + hingeD[2] * (hingeR * (isOuter ? 1.015 : 0.895));

              let ang = 0;
              let curTx = hingeSp.T[0], curTy = hingeSp.T[1], curTz = 0;
              for (let st = 0; st < stepsCurl; st++) {
                const uArc = (st + 0.5) * ds;
                ang = maxAngle * Math.tanh(uArc * (0.65 + peelAmt * 0.55));
                const ca = Math.cos(ang);
                const sa = Math.sin(ang);
                curTx = hingeSp.T[0] * ca + hingeD[0] * sa;
                curTy = hingeSp.T[1] * ca + hingeD[1] * sa;
                curTz = hingeSp.T[2] * ca + hingeD[2] * sa;
                cx += curTx * ds;
                cy += curTy * ds;
                cz += curTz * ds;
              }
              const ca = Math.cos(ang);
              const sa = Math.sin(ang);
              const outNx = hingeD[0] * ca - hingeSp.T[0] * sa;
              const outNy = hingeD[1] * ca - hingeSp.T[1] * sa;
              const outNz = hingeD[2] * ca - hingeSp.T[2] * sa;

              const latX = hingeSp.T[1] * hingeD[2] - hingeSp.T[2] * hingeD[1];
              const latY = hingeSp.T[2] * hingeD[0] - hingeSp.T[0] * hingeD[2];
              const latZ = hingeSp.T[0] * hingeD[1] - hingeSp.T[1] * hingeD[0];

              const width = rFruit * 1.15 * (1 - Math.max(0, (s - 0.76) / 0.24) * 0.38);
              const offsetN = isOuter ? thick * 0.48 : -thick * 0.48;

              if (k === 2 && isOuter && ir === peelRows) {
                stemAttachPos = [cx + ex, cy + ey, cz + ez];
                stemAttachTan = [curTx, curTy, curTz];
                stemAttachNorm = [outNx, outNy, outNz];
              }

              for (let ic = 0; ic <= peelCols; ic++) {
                const u = (ic / peelCols - 0.5) * 2.0;
                const cup = -u * u * width * 0.16;
                const px = cx + latX * u * width * 0.54 + outNx * (offsetN + cup) + ex;
                const py = cy + latY * u * width * 0.54 + outNy * (offsetN + cup) + ey;
                const pz = cz + latZ * u * width * 0.54 + outNz * (offsetN + cup) + ez;

                const nSign = isOuter ? 1 : -1;
                rowP.push([px, py, pz]);
                rowN.push([outNx * nSign, outNy * nSign, outNz * nSign]);
              }
            }
            verts.push(rowP);
            norms.push(rowN);
          }
          return { verts, norms };
        };

        const outer = evalPeelGrid(true);
        const inner = evalPeelGrid(false);

        const addSheet = (grid, matId, partId, flip) => {
          const base = pos.length / 3;
          for (let ir = 0; ir <= peelRows; ir++) {
            const s = sStartPeel + (sEndPeel - sStartPeel) * (ir / peelRows);
            for (let ic = 0; ic <= peelCols; ic++) {
              const phi = phiCenter + (ic / peelCols - 0.5) * 2.0 * halfSpan;
              addVertex(grid.verts[ir][ic], grid.norms[ir][ic], s, phi, matId, partId);
            }
          }
          const stride = peelCols + 1;
          for (let ir = 0; ir < peelRows; ir++) {
            for (let ic = 0; ic < peelCols; ic++) {
              const a = base + ir * stride + ic;
              const b = a + stride;
              if (flip) {
                pushTri(a, b + 1, b);
                pushTri(a, a + 1, b + 1);
              } else {
                pushTri(a, b, b + 1);
                pushTri(a, b + 1, a + 1);
              }
            }
          }
        };

        if (layerVis[1]) addSheet(outer, 0, 1, false);
        if (layerVis[2]) {
          addSheet(inner, 1, 2, true);
          for (const edgeCol of [0, peelCols]) {
            const isLeft = edgeCol === 0;
            const eBase = pos.length / 3;
            for (let ir = 0; ir <= peelRows; ir++) {
              const s = sStartPeel + (sEndPeel - sStartPeel) * (ir / peelRows);
              const po = outer.verts[ir][edgeCol];
              const pi = inner.verts[ir][edgeCol];
              const n = outer.norms[ir][edgeCol];
              addVertex(po, n, s, phiCenter, 1, 2);
              addVertex(pi, n, s, phiCenter, 1, 2);
            }
            for (let ir = 0; ir < peelRows; ir++) {
              const a = eBase + ir * 2;
              const b = a + 2;
              if (isLeft) {
                pushTri(a, a + 1, b + 1);
                pushTri(a, b + 1, b);
              } else {
                pushTri(a, b + 1, a + 1);
                pushTri(a, b, b + 1);
              }
            }
          }
        }
      }
    }

    // ── 3. FIVE FIBROUS PHLOEM BUNDLES ("BANANA STRINGS" — Part 3) ──
    if (layerVis[3] && (explodeAmt > 0.02 || peelAmt > 0.10 || focusedPart === 3 || !layerVis[1])) {
      const strSegs = 28;
      const strRad = 0.017;
      const ringSides = 6;
      for (let k = 0; k < 5; k++) {
        const phi = k * ((Math.PI * 2) / 5);
        const radPush = explodeAmt * 0.56 + peelAmt * 0.05;
        const base = pos.length / 3;
        for (let is = 0; is <= strSegs; is++) {
          const t = is / strSegs;
          const s = 0.08 + t * 0.74;
          const sp = evalSpine(s);
          const r = fruitRadius(s) * 0.89 + radPush * (0.45 + 0.55 * Math.sin(t * Math.PI));
          const wobble = Math.sin(t * 14.0 + k * 2.1) * 0.03 * (peelAmt + explodeAmt);
          const c = ringPt(sp, r, phi + wobble);
          for (let j = 0; j <= ringSides; j++) {
            const a = (j / ringSides) * Math.PI * 2;
            addVertex(
              [c[0] + Math.cos(a) * strRad, c[1], c[2] + Math.sin(a) * strRad],
              [Math.cos(a), 0, Math.sin(a)],
              s,
              phi,
              4,
              3
            );
          }
        }
        const stride = ringSides + 1;
        for (let is = 0; is < strSegs; is++) {
          for (let j = 0; j < ringSides; j++) {
            const a = base + is * stride + j;
            const b = a + stride;
            pushTri(a, b, b + 1);
            pushTri(a, b + 1, a + 1);
          }
        }
      }
    }

    // ── 4. WOODY PEDICEL STEM CROWN (Part 0) ──
    if (layerVis[0]) {
      const sSteps = 12;
      const pSteps = 24;
      const base = pos.length / 3;
      const ridePetal = peelAmt > 0.03 && explodeAmt < 0.25 && stemAttachPos !== null;

      let capCenter = null;
      let capNormal = null;
      let capRing = [];

      if (ridePetal) {
        const T = stemAttachTan;
        const N = stemAttachNorm;
        const B = [
          N[1] * T[2] - N[2] * T[1],
          N[2] * T[0] - N[0] * T[2],
          N[0] * T[1] - N[1] * T[0],
        ];
        for (let is = 0; is <= sSteps; is++) {
          const t = is / sSteps;
          const len = t * 0.56;
          const r = 0.16 - t * 0.03 + (t > 0.72 ? (t - 0.72) * 0.22 : 0);
          const cx = stemAttachPos[0] + T[0] * len;
          const cy = stemAttachPos[1] + T[1] * len;
          const cz = stemAttachPos[2] + T[2] * len;
          if (is === sSteps) {
            capCenter = [cx, cy, cz];
            capNormal = [T[0], T[1], T[2]];
          }
          for (let ip = 0; ip <= pSteps; ip++) {
            const phi = (ip / pSteps) * Math.PI * 2;
            const cp = Math.cos(phi), sphi = Math.sin(phi);
            const rr = r * ridgeScale(phi, 0.09);
            const nx = N[0] * cp + B[0] * sphi;
            const ny = N[1] * cp + B[1] * sphi;
            const nz = N[2] * cp + B[2] * sphi;
            const vPt = [cx + nx * rr, cy + ny * rr, cz + nz * rr];
            addVertex(vPt, [nx, ny, nz], 0.88 + t * 0.12, phi, 5, 0);
            if (is === sSteps) capRing.push({ pt: vPt, phi });
          }
        }
      } else {
        const stemSp = evalSpine(0.95);
        const sx = stemSp.T[0] * explodeAmt * 0.62;
        const sy = stemSp.T[1] * explodeAmt * 0.62;
        for (let is = 0; is <= sSteps; is++) {
          const t = is / sSteps;
          const s = 0.885 + t * 0.155;
          const sp = evalSpine(s);
          const r = 0.22 - t * 0.07 + (t > 0.72 ? (t - 0.72) * 0.24 : 0);
          if (is === sSteps) {
            capCenter = [sp.p[0] + sx, sp.p[1] + sy, sp.p[2]];
            capNormal = [sp.T[0], sp.T[1], sp.T[2]];
          }
          for (let ip = 0; ip <= pSteps; ip++) {
            const phi = (ip / pSteps) * Math.PI * 2;
            const rr = r * ridgeScale(phi, 0.09);
            const pt = ringPt(sp, rr, phi);
            const n = ringDir(sp, phi);
            const vPt = [pt[0] + sx, pt[1] + sy, pt[2]];
            addVertex(vPt, n, Math.min(1, s), phi, 5, 0);
            if (is === sSteps) capRing.push({ pt: vPt, phi });
          }
        }
      }

      const stride = pSteps + 1;
      for (let is = 0; is < sSteps; is++) {
        for (let ip = 0; ip < pSteps; ip++) {
          const a = base + is * stride + ip;
          const b = a + stride;
          pushTri(a, b, b + 1);
          pushTri(a, b + 1, a + 1);
        }
      }
      if (capCenter && capRing.length === pSteps + 1) {
        const cIdx = addVertex(capCenter, capNormal, 0.995, 0.0, 5, 0);
        const rBase = pos.length / 3;
        for (let ip = 0; ip <= pSteps; ip++) {
          addVertex(capRing[ip].pt, capNormal, 0.995, capRing[ip].phi, 5, 0);
        }
        for (let ip = 0; ip < pSteps; ip++) {
          pushTri(cIdx, rBase + ip, rBase + ip + 1);
        }
      }
    }

    // ── 5. DRIED FLORAL PERIANTH TIP (Part 5) ──
    if (layerVis[5]) {
      const tipSp = evalSpine(0.01);
      const tx = -tipSp.T[0] * explodeAmt * 0.65;
      const ty = -tipSp.T[1] * explodeAmt * 0.65;
      const sSteps = 8;
      const pSteps = 20;
      const base = pos.length / 3;
      for (let is = 0; is <= sSteps; is++) {
        const t = is / sSteps;
        const s = -0.02 + t * 0.065;
        const sp = evalSpine(s);
        const r = 0.055 + Math.sin(t * Math.PI * 0.65) * 0.14;
        for (let ip = 0; ip <= pSteps; ip++) {
          const phi = (ip / pSteps) * Math.PI * 2;
          const pt = ringPt(sp, r * ridgeScale(phi, 0.08), phi);
          const n = ringDir(sp, phi);
          addVertex([pt[0] + tx, pt[1] + ty, pt[2]], n, Math.max(0, s), phi, 5, 5);
        }
      }
      const stride = pSteps + 1;
      for (let is = 0; is < sSteps; is++) {
        for (let ip = 0; ip < pSteps; ip++) {
          const a = base + is * stride + ip;
          const b = a + stride;
          pushTri(a, b, b + 1);
          pushTri(a, b + 1, a + 1);
        }
      }
    }

    return {
      pos: new Float32Array(pos),
      norm: new Float32Array(norm),
      uvmp: new Float32Array(uvmp),
      idx: new Uint32Array(idx),
    };
  }

  // ── STUDIO FLOOR SHADOW / CAD RETICLE DISC (Separate transparent draw) ──
  function buildFloorMesh() {
    const pos = [];
    const norm = [];
    const uvmp = [];
    const idx = [];
    const segs = 64;
    const rad = 2.55;
    const y = -2.42;

    pos.push(0, y, 0);
    norm.push(0, 1, 0);
    uvmp.push(0, 0, 6, -1);

    for (let i = 0; i <= segs; i++) {
      const phi = (i / segs) * Math.PI * 2;
      pos.push(Math.cos(phi) * rad, y, Math.sin(phi) * rad);
      norm.push(0, 1, 0);
      uvmp.push(1.0, phi, 6, -1);
    }
    for (let i = 1; i <= segs; i++) {
      idx.push(0, i + 1, i);
    }
    return {
      pos: new Float32Array(pos),
      norm: new Float32Array(norm),
      uvmp: new Float32Array(uvmp),
      idx: new Uint32Array(idx),
    };
  }

  // ─── WEBGL2 VAO BUFFERS ───
  function createVAO() {
    const vao = gl.createVertexArray();
    gl.bindVertexArray(vao);
    const bufs = {
      vao,
      pos: gl.createBuffer(),
      norm: gl.createBuffer(),
      uvmp: gl.createBuffer(),
      idx: gl.createBuffer(),
      count: 0,
    };
    return bufs;
  }

  function uploadVAO(target, mesh, usage) {
    gl.bindVertexArray(target.vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, target.pos);
    gl.bufferData(gl.ARRAY_BUFFER, mesh.pos, usage);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 0, 0);

    gl.bindBuffer(gl.ARRAY_BUFFER, target.norm);
    gl.bufferData(gl.ARRAY_BUFFER, mesh.norm, usage);
    gl.enableVertexAttribArray(1);
    gl.vertexAttribPointer(1, 3, gl.FLOAT, false, 0, 0);

    gl.bindBuffer(gl.ARRAY_BUFFER, target.uvmp);
    gl.bufferData(gl.ARRAY_BUFFER, mesh.uvmp, usage);
    gl.enableVertexAttribArray(2);
    gl.vertexAttribPointer(2, 4, gl.FLOAT, false, 0, 0);

    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, target.idx);
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, mesh.idx, usage);
    target.count = mesh.idx.length;
  }

  const bananaVAO = createVAO();
  const floorVAO = createVAO();
  uploadVAO(floorVAO, buildFloorMesh(), gl.STATIC_DRAW);

  // ─── COMPACT MATRIX MATH ───
  function mat4Perspective(fovy, aspect, near, far) {
    const f = 1.0 / Math.tan(fovy * 0.5);
    const nf = 1 / (near - far);
    return new Float32Array([
      f / aspect, 0, 0, 0,
      0, f, 0, 0,
      0, 0, (far + near) * nf, -1,
      0, 0, 2 * far * near * nf, 0,
    ]);
  }

  function mat4LookAt(eye, target, up) {
    let zx = eye[0] - target[0], zy = eye[1] - target[1], zz = eye[2] - target[2];
    const zl = Math.hypot(zx, zy, zz) || 1;
    zx /= zl; zy /= zl; zz /= zl;
    let xx = up[1] * zz - up[2] * zy;
    let xy = up[2] * zx - up[0] * zz;
    let xz = up[0] * zy - up[1] * zx;
    const xl = Math.hypot(xx, xy, xz) || 1;
    xx /= xl; xy /= xl; xz /= xl;
    const yx = zy * xz - zz * xy;
    const yy = zz * xx - zx * xz;
    const yz = zx * xy - zy * xx;
    return new Float32Array([
      xx, yx, zx, 0,
      xy, yy, zy, 0,
      xz, yz, zz, 0,
      -(xx * eye[0] + xy * eye[1] + xz * eye[2]),
      -(yx * eye[0] + yy * eye[1] + yz * eye[2]),
      -(zx * eye[0] + zy * eye[1] + zz * eye[2]),
      1,
    ]);
  }

  function mat4Mul(a, b) {
    const out = new Float32Array(16);
    for (let col = 0; col < 4; col++) {
      for (let row = 0; row < 4; row++) {
        out[col * 4 + row] =
          a[row] * b[col * 4] +
          a[4 + row] * b[col * 4 + 1] +
          a[8 + row] * b[col * 4 + 2] +
          a[12 + row] * b[col * 4 + 3];
      }
    }
    return out;
  }

  function mat4RotZ(a) {
    const c = Math.cos(a), s = Math.sin(a);
    return new Float32Array([c, s, 0, 0, -s, c, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]);
  }

  const IDENTITY_MAT4 = new Float32Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]);
  const IDENTITY_MAT3 = new Float32Array([1, 0, 0, 0, 1, 0, 0, 0, 1]);

  // ─── INTERACTIVE STATE & SMOOTH DAMPING ───
  const state = {
    yaw: -0.32,
    pitch: 0.20,
    dist: 8.2,
    targetYaw: -0.32,
    targetPitch: 0.20,
    targetDist: 8.2,
    peel: 0.0,
    targetPeel: 0.0,
    explode: 0.0,
    targetExplode: 0.0,
    ripeness: 0.54,
    blueprint: false,
    autoSpin: true,
    activePreset: 'whole',
  };

  let meshDirty = true;
  let lastBuiltPeel = -1;
  let lastBuiltExplode = -1;
  let dragging = false;
  let lastX = 0;
  let lastY = 0;

  // ─── DOM REFERENCES ───
  const slPeel = document.getElementById('sl-peel');
  const slExplode = document.getElementById('sl-explode');
  const slRipe = document.getElementById('sl-ripe');
  const valPeel = document.getElementById('val-peel');
  const valExplode = document.getElementById('val-explode');
  const valRipe = document.getElementById('val-ripe');
  const stateReadout = document.getElementById('state-readout');

  const btnStudio = document.getElementById('btn-studio');
  const btnBlueprint = document.getElementById('btn-blueprint');
  const btnSpin = document.getElementById('btn-spin');
  const btnReset = document.getElementById('btn-reset');
  const btnInspectorToggle = document.getElementById('btn-inspector-toggle');
  const inspector = document.getElementById('inspector');
  const btnClearFocus = document.getElementById('btn-clear-focus');
  const detailBadge = document.getElementById('detail-badge');
  const detailCopy = document.getElementById('detail-copy');

  const presetButtons = {
    whole: document.getElementById('btn-whole'),
    peeled: document.getElementById('btn-peeled'),
    sliced: document.getElementById('btn-sliced'),
    explode: document.getElementById('btn-explode'),
    cross: document.getElementById('btn-cross'),
  };

  // Start inspector collapsed on narrow mobile screens so full canvas shines
  if (window.innerWidth <= 640) {
    inspector.classList.add('collapsed');
    btnInspectorToggle.classList.remove('active');
  }

  function updateReadouts() {
    valPeel.textContent = Math.round(state.targetPeel * 100) + '%';
    valExplode.textContent = Math.round(state.targetExplode * 100) + '%';
    valRipe.textContent =
      state.ripeness < 0.22
        ? 'Green'
        : state.ripeness < 0.42
        ? 'Fresh'
        : state.ripeness < 0.68
        ? 'Ripe'
        : state.ripeness < 0.88
        ? 'Spotted'
        : 'Overripe';

    if (state.activePreset === 'cross') {
      stateReadout.textContent = 'Cross-Section · 3-Carpel Triradiate Star · 6 Vestigial Seed Ovules';
    } else if (state.targetExplode > 0.35 && state.targetPeel > 0.35) {
      stateReadout.textContent = 'Sliced & Peeled · Draped Petals · Separated Carpel Slices · Phloem Strings';
    } else if (state.targetExplode > 0.35) {
      stateReadout.textContent = 'Exploded · Stem · 5 Petals · 5 Phloem Strings · 5 Carpel Slices · Floral Tip';
    } else if (state.targetPeel > 0.35) {
      stateReadout.textContent = 'Peeled · 5 Draped Exocarp Petals · Spongy Endocarp Pith · Exposed Fruit';
    } else {
      stateReadout.textContent = 'Intact · 5 Pentagonal Ridges · Waxy Cuticle · Woody Pedicel';
    }

    for (const [key, el] of Object.entries(presetButtons)) {
      el.classList.toggle('active', state.activePreset === key);
    }
  }

  function applyPreset(name, cfg) {
    state.activePreset = name;
    state.targetPeel = cfg.peel;
    state.targetExplode = cfg.explode;
    state.targetDist = cfg.dist;
    state.targetPitch = cfg.pitch;
    if (typeof cfg.yaw === 'number') state.targetYaw = cfg.yaw;
    if (typeof cfg.autoSpin === 'boolean') {
      state.autoSpin = cfg.autoSpin;
      btnSpin.classList.toggle('active', state.autoSpin);
    }

    // Restore all layers on preset switch unless Cross-Section specifically hides peel for clear macro view
    for (let i = 0; i < 6; i++) layerVis[i] = true;
    if (cfg.hidePeel) {
      layerVis[1] = false;
      layerVis[2] = false;
      layerVis[0] = false;
    }
    syncLayerUI();
    slPeel.value = String(Math.round(cfg.peel * 100));
    slExplode.value = String(Math.round(cfg.explode * 100));
    meshDirty = true;
    updateReadouts();
  }

  presetButtons.whole.addEventListener('click', () =>
    applyPreset('whole', { peel: 0.0, explode: 0.0, dist: 8.2, pitch: 0.20, yaw: -0.32, autoSpin: true })
  );
  presetButtons.peeled.addEventListener('click', () =>
    applyPreset('peeled', { peel: 0.76, explode: 0.0, dist: 8.4, pitch: 0.26, yaw: 0.20, autoSpin: true })
  );
  presetButtons.sliced.addEventListener('click', () =>
    applyPreset('sliced', { peel: 0.72, explode: 0.72, dist: 9.8, pitch: 0.44, yaw: 0.35, autoSpin: true })
  );
  presetButtons.explode.addEventListener('click', () =>
    applyPreset('explode', { peel: 0.0, explode: 0.96, dist: 10.4, pitch: 0.46, yaw: 0.26, autoSpin: true })
  );
  presetButtons.cross.addEventListener('click', () =>
    applyPreset('cross', { peel: 0.0, explode: 1.0, dist: 7.4, pitch: 0.94, yaw: 0.42, hidePeel: true, autoSpin: false })
  );

  slPeel.addEventListener('input', () => {
    state.activePreset = '';
    state.targetPeel = Number(slPeel.value) / 100;
    updateReadouts();
  });

  slExplode.addEventListener('input', () => {
    state.activePreset = '';
    state.targetExplode = Number(slExplode.value) / 100;
    updateReadouts();
  });

  slRipe.addEventListener('input', () => {
    state.ripeness = Number(slRipe.value) / 100;
    updateReadouts();
  });

  function setBlueprint(on) {
    state.blueprint = on;
    document.body.classList.toggle('blueprint-mode', on);
    document.body.classList.toggle('studio-mode', !on);
    btnBlueprint.classList.toggle('active', on);
    btnStudio.classList.toggle('active', !on);
  }

  btnStudio.addEventListener('click', () => setBlueprint(false));
  btnBlueprint.addEventListener('click', () => setBlueprint(true));

  btnSpin.addEventListener('click', () => {
    state.autoSpin = !state.autoSpin;
    btnSpin.classList.toggle('active', state.autoSpin);
  });

  btnInspectorToggle.addEventListener('click', () => {
    const collapsed = inspector.classList.toggle('collapsed');
    btnInspectorToggle.classList.toggle('active', !collapsed);
  });

  btnReset.addEventListener('click', () => {
    focusedPart = -1;
    state.ripeness = 0.54;
    slRipe.value = '54';
    applyPreset('whole', { peel: 0.0, explode: 0.0, dist: 8.2, pitch: 0.20, yaw: -0.32, autoSpin: true });
    updateFocusUI();
  });

  // ─── ANATOMICAL LAYER INSPECTOR INTERACTIONS ───
  function syncLayerUI() {
    document.querySelectorAll('.layer-item').forEach((item) => {
      const p = Number(item.dataset.part);
      const on = layerVis[p];
      item.classList.toggle('hidden-layer', !on);
      const visBtn = item.querySelector('.vis-btn');
      if (visBtn) {
        visBtn.textContent = on ? 'On' : 'Off';
        visBtn.classList.toggle('off', !on);
      }
    });
  }

  function updateFocusUI() {
    document.querySelectorAll('.layer-item').forEach((item) => {
      const p = Number(item.dataset.part);
      item.classList.toggle('focused', p === focusedPart);
    });
    btnClearFocus.hidden = focusedPart < 0;
    const info = focusedPart >= 0 ? PART_INFO[focusedPart] : DEFAULT_DETAIL;
    detailBadge.textContent = info.badge;
    detailCopy.textContent = info.copy;
  }

  document.querySelectorAll('.layer-item').forEach((item) => {
    const partId = Number(item.dataset.part);
    item.querySelector('.layer-main').addEventListener('click', () => {
      focusedPart = focusedPart === partId ? -1 : partId;
      if (focusedPart >= 0 && !layerVis[focusedPart]) {
        layerVis[focusedPart] = true;
        syncLayerUI();
      }
      // If user clicks Phloem Bundles or Carpel Slices while banana is closed, gently explode so they can see it!
      if ((focusedPart === 3 || focusedPart === 4) && state.targetExplode < 0.2 && state.targetPeel < 0.3) {
        state.targetExplode = 0.85;
        slExplode.value = '85';
        state.activePreset = '';
        updateReadouts();
      }
      meshDirty = true;
      updateFocusUI();
    });

    item.querySelector('.vis-btn').addEventListener('click', (e) => {
      e.stopPropagation();
      layerVis[partId] = !layerVis[partId];
      if (!layerVis[partId] && focusedPart === partId) {
        focusedPart = -1;
        updateFocusUI();
      }
      syncLayerUI();
      meshDirty = true;
    });
  });

  btnClearFocus.addEventListener('click', () => {
    focusedPart = -1;
    for (let i = 0; i < 6; i++) layerVis[i] = true;
    syncLayerUI();
    updateFocusUI();
    meshDirty = true;
  });

  // ─── POINTER ORBIT, PINCH/WHEEL ZOOM, DOUBLE-CLICK & KEYBOARD SHORTCUTS ───
  canvas.addEventListener('pointerdown', (e) => {
    dragging = true;
    state.autoSpin = false;
    btnSpin.classList.remove('active');
    lastX = e.clientX;
    lastY = e.clientY;
    canvas.setPointerCapture(e.pointerId);
  });

  canvas.addEventListener('pointermove', (e) => {
    if (!dragging) return;
    const dx = e.clientX - lastX;
    const dy = e.clientY - lastY;
    lastX = e.clientX;
    lastY = e.clientY;
    state.targetYaw += dx * 0.009;
    state.targetPitch = Math.max(-1.25, Math.min(1.25, state.targetPitch + dy * 0.0075));
  });

  canvas.addEventListener('pointerup', () => {
    dragging = false;
  });
  canvas.addEventListener('pointercancel', () => {
    dragging = false;
  });

  canvas.addEventListener(
    'wheel',
    (e) => {
      e.preventDefault();
      state.targetDist = Math.max(4.2, Math.min(14.5, state.targetDist + e.deltaY * 0.0045));
    },
    { passive: false }
  );

  canvas.addEventListener('dblclick', () => {
    btnReset.click();
  });

  window.addEventListener('keydown', (e) => {
    if (e.target && (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA')) return;
    if (e.code === 'Space') {
      e.preventDefault();
      btnSpin.click();
    }
  });

  function resize() {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = Math.max(1, Math.floor(window.innerWidth * dpr));
    const h = Math.max(1, Math.floor(window.innerHeight * dpr));
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w;
      canvas.height = h;
    }
    gl.viewport(0, 0, canvas.width, canvas.height);
  }

  window.addEventListener('resize', resize);
  resize();
  syncLayerUI();
  updateFocusUI();
  updateReadouts();

  // ─── RENDER LOOP ───
  let lastT = performance.now();

  function frame(now) {
    requestAnimationFrame(frame);
    const dt = Math.min((now - lastT) / 1000, 0.05);
    lastT = now;

    if (state.autoSpin && !dragging) {
      state.targetYaw += dt * 0.30;
    }

    const kCam = 1.0 - Math.exp(-dt * 9.0);
    const kMorph = 1.0 - Math.exp(-dt * 8.5);
    state.yaw += (state.targetYaw - state.yaw) * kCam;
    state.pitch += (state.targetPitch - state.pitch) * kCam;
    state.dist += (state.targetDist - state.dist) * kCam;
    state.peel += (state.targetPeel - state.peel) * kMorph;
    state.explode += (state.targetExplode - state.explode) * kMorph;

    if (
      meshDirty ||
      Math.abs(state.peel - lastBuiltPeel) > 0.0006 ||
      Math.abs(state.explode - lastBuiltExplode) > 0.0006
    ) {
      uploadVAO(bananaVAO, buildBananaMesh(state.peel, state.explode), gl.DYNAMIC_DRAW);
      lastBuiltPeel = state.peel;
      lastBuiltExplode = state.explode;
      meshDirty = false;
    }

    gl.clearColor(0, 0, 0, 0);
    gl.enable(gl.DEPTH_TEST);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);

    const aspect = canvas.width / Math.max(1, canvas.height);
    const proj = mat4Perspective(0.66, aspect, 0.1, 100);

    // Slight visual centering offset on wide screens when anatomical inspector is open
    const inspectorOpen = !inspector.classList.contains('collapsed') && window.innerWidth > 900;
    const targetX = inspectorOpen ? 0.38 : 0.0;
    const targetY = -0.36;

    const eye = [
      targetX + Math.sin(state.yaw) * Math.cos(state.pitch) * state.dist,
      targetY + Math.sin(state.pitch) * state.dist,
      Math.cos(state.yaw) * Math.cos(state.pitch) * state.dist,
    ];
    const view = mat4LookAt(eye, [targetX, targetY, 0], [0, 1, 0]);
    const vp = mat4Mul(proj, view);

    gl.useProgram(prog);
    gl.uniform3fv(uCamPos, eye);
    gl.uniform1f(uRipeness, state.ripeness);
    gl.uniform1f(uBlueprint, state.blueprint ? 1.0 : 0.0);
    gl.uniform1f(uFocusPart, focusedPart);

    // 1. Subtle transparent studio ground shadow / blueprint CAD reticle
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
    gl.depthMask(false);
    gl.uniformMatrix4fv(uMVP, false, vp);
    gl.uniformMatrix4fv(uModel, false, IDENTITY_MAT4);
    gl.uniformMatrix3fv(uNormalMat, false, IDENTITY_MAT3);
    gl.bindVertexArray(floorVAO.vao);
    gl.drawElements(gl.TRIANGLES, floorVAO.count, gl.UNSIGNED_INT, 0);
    gl.depthMask(true);
    gl.disable(gl.BLEND);

    // 2. Main photorealistic banana mesh
    const model = mat4RotZ(-0.16);
    const mvp = mat4Mul(vp, model);
    const nMat = new Float32Array([
      model[0], model[1], model[2],
      model[4], model[5], model[6],
      model[8], model[9], model[10],
    ]);
    gl.uniformMatrix4fv(uMVP, false, mvp);
    gl.uniformMatrix4fv(uModel, false, model);
    gl.uniformMatrix3fv(uNormalMat, false, nMat);

    gl.bindVertexArray(bananaVAO.vao);
    gl.drawElements(gl.TRIANGLES, bananaVAO.count, gl.UNSIGNED_INT, 0);
  }

  requestAnimationFrame(frame);
})();
