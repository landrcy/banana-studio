import * as THREE from 'three';

export interface BananaMaterials {
  outerPeel: THREE.MeshPhysicalMaterial;
  pith: THREE.MeshPhysicalMaterial;
  flesh: THREE.MeshPhysicalMaterial;
  sliceCap: THREE.MeshPhysicalMaterial;
  phloem: THREE.MeshPhysicalMaterial;
  blueprint: THREE.ShaderMaterial;
  setRipeness: (value: number) => void;
  setFocusPart: (partId: number) => void;
}

interface CustomUniforms {
  uRipeness: { value: number };
  uDim: { value: number };
  uSpotlight: { value: number };
}

function loadTex(
  loader: THREE.TextureLoader,
  url: string,
  srgb: boolean,
  repeat: boolean,
  flipY: boolean,
  maxAniso: number
): THREE.Texture {
  loader.setCrossOrigin('anonymous');
  const tex = loader.load(
    url,
    (loaded) => {
      loaded.needsUpdate = true;
    },
    undefined,
    () => {
      const sep = url.includes('?') ? '&' : '?';
      loader.load(`${url}${sep}t=${Date.now()}`, (retried) => {
        tex.image = retried.image;
        tex.needsUpdate = true;
      });
    }
  );
  tex.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  tex.wrapS = repeat ? THREE.RepeatWrapping : THREE.ClampToEdgeWrapping;
  tex.wrapT = repeat ? THREE.RepeatWrapping : THREE.ClampToEdgeWrapping;
  tex.flipY = flipY;
  tex.anisotropy = Math.min(8, maxAniso);
  tex.needsUpdate = true;
  return tex;
}

/**
 * Injects subtle anatomical layer spotlight/dimming (and optional live ripeness
 * color & melanosis freckle modulation on top of the real 2K photogrammetry scan).
 */
function attachBotanicalShader(
  mat: THREE.MeshPhysicalMaterial,
  uniforms: CustomUniforms,
  enableRipeness: boolean
): void {
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uRipeness = uniforms.uRipeness;
    shader.uniforms.uDim = uniforms.uDim;
    shader.uniforms.uSpotlight = uniforms.uSpotlight;

    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
        varying vec3 vBotPos;
        varying vec2 vBotUv;`
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        vBotPos = position;
        vBotUv = uv;`
      );

    const fragHelpers = `
      uniform float uRipeness;
      uniform float uDim;
      uniform float uSpotlight;
      varying vec3 vBotPos;
      varying vec2 vBotUv;

      float bHash(vec2 p) {
        p = fract(p * vec2(127.1, 311.7));
        p += dot(p, p + 34.23);
        return fract(p.x * p.y);
      }
      float bNoise(vec2 p) {
        vec2 i = floor(p);
        vec2 f = fract(p);
        vec2 u = f * f * (3.0 - 2.0 * f);
        return mix(
          mix(bHash(i), bHash(i + vec2(1.0, 0.0)), u.x),
          mix(bHash(i + vec2(0.0, 1.0)), bHash(i + vec2(1.0, 1.0)), u.x),
          u.y
        );
      }
    `;

    shader.fragmentShader = shader.fragmentShader.replace('#include <common>', `#include <common>\n${fragHelpers}`);

    if (enableRipeness) {
      // Preserve 100% untouched real 2K photogrammetry texture at uRipeness == 0.50!
      // Below 0.50: organic green chlorophyll shift on yellow skin (leaving dark woody stalk brown).
      // Above 0.50: deeper golden ripening + realistic fine clustered melanosis sugar freckles.
      shader.fragmentShader = shader.fragmentShader.replace(
        '#include <map_fragment>',
        `#include <map_fragment>
        {
          vec3 c = diffuseColor.rgb;
          // Mask for yellow/green skin vs dark woody brown stalk & calyx tip
          float skinMask = smoothstep(0.04, 0.16, c.g - c.b * 0.85) * smoothstep(0.08, 0.24, c.r + c.g);

          if (uRipeness < 0.5) {
            float gAmt = (0.5 - uRipeness) * 2.0; // 0..1
            vec3 greenTarget = vec3(c.r * 0.44 + c.g * 0.14, c.g * 0.94 + c.r * 0.06, c.b * 0.48 + 0.012);
            c = mix(c, greenTarget, gAmt * 0.88 * skinMask);
          } else if (uRipeness > 0.5) {
            float oAmt = (uRipeness - 0.5) * 2.0; // 0..1
            // Warm deep golden caramel shift
            vec3 warm = vec3(c.r * 1.04, c.g * mix(1.0, 0.78, oAmt), c.b * mix(1.0, 0.55, oAmt));
            c = mix(c, warm, oAmt * 0.75 * skinMask);

            // Realistic fine clustered senescent sugar freckles (two micro scales)
            float cluster = bNoise(vBotUv * 24.0 + vec2(3.1, 7.4));
            float speck1 = bNoise(vBotUv * 92.0 + vec2(1.7, 5.2));
            float speck2 = bNoise(vBotUv * 195.0 + vec2(8.3, 2.9));
            float thresh1 = mix(0.95, 0.54, oAmt);
            float thresh2 = mix(0.97, 0.60, oAmt);
            float spot = (smoothstep(thresh1, thresh1 + 0.08, speck1) * 0.85
                        + smoothstep(thresh2, thresh2 + 0.07, speck2) * 0.70)
                       * smoothstep(0.30, 0.76, cluster);
            spot = clamp(spot * oAmt * 1.25 * skinMask, 0.0, 0.90);
            c = mix(c, vec3(0.038, 0.015, 0.004), spot);
          }
          diffuseColor.rgb = c;
        }`
      );
    }

    // Apply clean anatomical inspector dimming or golden rim highlight post-lighting
    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <dithering_fragment>',
      `{
        if (uDim > 0.5) {
          float luma = dot(gl_FragColor.rgb, vec3(0.299, 0.587, 0.114));
          gl_FragColor.rgb = mix(vec3(luma), gl_FragColor.rgb, 0.18) * 0.24;
        } else if (uSpotlight > 0.5) {
          gl_FragColor.rgb *= 1.12;
        }
      }
      #include <dithering_fragment>`
    );
  };
  mat.customProgramCacheKey = () => `banana_pbr_${enableRipeness ? 'ripe' : 'plain'}`;
}

export function createBananaMaterials(renderer: THREE.WebGLRenderer): BananaMaterials {
  const loader = new THREE.TextureLoader();
  const maxAniso = renderer.capabilities.getMaxAnisotropy();

  // 1. Real CC0 Poly Haven 2K Photogrammetry Maps (glTF UV convention -> flipY = false!)
  const peelDiff = loadTex(loader, './assets/textures/bananas_diff_2k.jpg', true, false, false, maxAniso);
  const peelNor = loadTex(loader, './assets/textures/bananas_nor_gl_2k.jpg', false, false, false, maxAniso);
  const peelArm = loadTex(loader, './assets/textures/bananas_arm_2k.jpg', false, false, false, maxAniso);

  // 2. Photographic Macro Inner Banana PBR Maps (1024x1024)
  const pithDiff = loadTex(loader, './assets/textures/pith_diff.jpg', true, true, true, maxAniso);
  const pithNor = loadTex(loader, './assets/textures/pith_nor.jpg', false, true, true, maxAniso);
  const pithRough = loadTex(loader, './assets/textures/pith_rough.jpg', false, true, true, maxAniso);

  const fleshDiff = loadTex(loader, './assets/textures/flesh_diff.jpg', true, true, true, maxAniso);
  const fleshNor = loadTex(loader, './assets/textures/flesh_nor.jpg', false, true, true, maxAniso);
  const fleshRough = loadTex(loader, './assets/textures/flesh_rough.jpg', false, true, true, maxAniso);

  const sliceDiff = loadTex(loader, './assets/textures/slice_diff.jpg', true, false, true, maxAniso);
  const sliceNor = loadTex(loader, './assets/textures/slice_nor.jpg', false, false, true, maxAniso);
  const sliceRough = loadTex(loader, './assets/textures/slice_rough.jpg', false, false, true, maxAniso);

  const peelUniforms: CustomUniforms = { uRipeness: { value: 0.5 }, uDim: { value: 0 }, uSpotlight: { value: 0 } };
  const pithUniforms: CustomUniforms = { uRipeness: { value: 0.5 }, uDim: { value: 0 }, uSpotlight: { value: 0 } };
  const fleshUniforms: CustomUniforms = { uRipeness: { value: 0.5 }, uDim: { value: 0 }, uSpotlight: { value: 0 } };
  const sliceUniforms: CustomUniforms = { uRipeness: { value: 0.5 }, uDim: { value: 0 }, uSpotlight: { value: 0 } };
  const phloemUniforms: CustomUniforms = { uRipeness: { value: 0.5 }, uDim: { value: 0 }, uSpotlight: { value: 0 } };

  const outerPeel = new THREE.MeshPhysicalMaterial({
    map: peelDiff,
    normalMap: peelNor,
    normalScale: new THREE.Vector2(1.15, 1.15),
    aoMap: peelArm,
    aoMapIntensity: 0.8,
    roughnessMap: peelArm,
    roughness: 0.92,
    metalness: 0.0,
    clearcoat: 0.18,
    clearcoatRoughness: 0.36,
    sheen: 0.14,
    sheenRoughness: 0.72,
    sheenColor: new THREE.Color(0xf6e6a6),
  });
  attachBotanicalShader(outerPeel, peelUniforms, true);

  const pith = new THREE.MeshPhysicalMaterial({
    map: pithDiff,
    normalMap: pithNor,
    normalScale: new THREE.Vector2(1.3, 1.3),
    roughnessMap: pithRough,
    roughness: 0.96,
    metalness: 0.0,
    sheen: 0.48,
    sheenRoughness: 0.84,
    sheenColor: new THREE.Color(0xfff8e2),
  });
  attachBotanicalShader(pith, pithUniforms, false);

  const flesh = new THREE.MeshPhysicalMaterial({
    map: fleshDiff,
    normalMap: fleshNor,
    normalScale: new THREE.Vector2(1.05, 1.05),
    roughnessMap: fleshRough,
    roughness: 0.84,
    metalness: 0.0,
    clearcoat: 0.24,
    clearcoatRoughness: 0.36,
    sheen: 0.28,
    sheenRoughness: 0.64,
    sheenColor: new THREE.Color(0xfff1c4),
  });
  attachBotanicalShader(flesh, fleshUniforms, false);

  const sliceCap = new THREE.MeshPhysicalMaterial({
    map: sliceDiff,
    normalMap: sliceNor,
    normalScale: new THREE.Vector2(1.2, 1.2),
    roughnessMap: sliceRough,
    roughness: 0.74,
    metalness: 0.0,
    clearcoat: 0.38,
    clearcoatRoughness: 0.24,
    sheen: 0.2,
    sheenRoughness: 0.55,
    sheenColor: new THREE.Color(0xfff0c2),
  });
  attachBotanicalShader(sliceCap, sliceUniforms, false);

  const phloem = new THREE.MeshPhysicalMaterial({
    map: pithDiff,
    normalMap: pithNor,
    normalScale: new THREE.Vector2(1.0, 1.0),
    roughness: 0.88,
    metalness: 0.0,
    color: new THREE.Color(0xf8eed4),
    sheen: 0.35,
    sheenRoughness: 0.8,
    sheenColor: new THREE.Color(0xfff8e4),
  });
  attachBotanicalShader(phloem, phloemUniforms, false);

  // Blueprint CAD technical Fresnel shader
  const blueprint = new THREE.ShaderMaterial({
    uniforms: {
      uColorBase: { value: new THREE.Color(0x0b3a6e) },
      uColorEdge: { value: new THREE.Color(0x9be2ff) },
    },
    vertexShader: `
      varying vec3 vNormalW;
      varying vec3 vViewDir;
      varying vec3 vWorldPos;
      void main() {
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorldPos = wp.xyz;
        vNormalW = normalize(mat3(modelMatrix) * normal);
        vViewDir = normalize(cameraPosition - wp.xyz);
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: `
      uniform vec3 uColorBase;
      uniform vec3 uColorEdge;
      varying vec3 vNormalW;
      varying vec3 vViewDir;
      varying vec3 vWorldPos;
      void main() {
        vec3 N = normalize(gl_FrontFacing ? vNormalW : -vNormalW);
        vec3 V = normalize(vViewDir);
        float ndv = max(dot(N, V), 0.0);
        float rim = pow(max(1.0 - ndv, 0.0001), 2.1);
        float contour = smoothstep(0.94, 0.99, abs(sin(vWorldPos.y * 28.0))) * 0.14;
        vec3 col = mix(uColorBase, uColorEdge, clamp(0.18 + rim * 0.85 + contour, 0.0, 1.0));
        gl_FragColor = vec4(col, 0.94);
      }
    `,
    side: THREE.DoubleSide,
    transparent: true,
  });

  // Note: Pedicel Stem (part 0) & Floral Tip (part 5) share outerPeel visually unless cloned per-part.
  // We'll clone outerPeel for stem & tip in bananaRig.ts so Anatomical Spotlight highlights each part independently!
  const allUniformGroups = {
    peel: peelUniforms,
    pith: pithUniforms,
    flesh: fleshUniforms,
    slice: sliceUniforms,
    phloem: phloemUniforms,
  };

  return {
    outerPeel,
    pith,
    flesh,
    sliceCap,
    phloem,
    blueprint,
    setRipeness(value: number) {
      peelUniforms.uRipeness.value = value;
    },
    setFocusPart(partId: number) {
      const setU = (u: CustomUniforms, match: boolean) => {
        if (partId < 0) {
          u.uDim.value = 0;
          u.uSpotlight.value = 0;
        } else {
          u.uDim.value = match ? 0 : 1;
          u.uSpotlight.value = match ? 1 : 0;
        }
      };
      setU(allUniformGroups.peel, partId === 1);
      setU(allUniformGroups.pith, partId === 2);
      setU(allUniformGroups.phloem, partId === 3);
      setU(allUniformGroups.flesh, partId === 4);
      setU(allUniformGroups.slice, partId === 4);
    },
  };
}

export function clonePeelMaterialForPart(
  base: THREE.MeshPhysicalMaterial,
  sharedRipeness: { value: number }
): { mat: THREE.MeshPhysicalMaterial; uniforms: CustomUniforms } {
  const mat = base.clone();
  const uniforms: CustomUniforms = {
    uRipeness: sharedRipeness,
    uDim: { value: 0 },
    uSpotlight: { value: 0 },
  };
  attachBotanicalShader(mat, uniforms, true);
  return { mat, uniforms };
}
