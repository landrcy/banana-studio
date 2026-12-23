import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { RGBELoader } from 'three/examples/jsm/loaders/RGBELoader.js';
import { createBananaMaterials } from './materials';
import { BananaRig } from './bananaRig';
import './styles.css';

const PART_INFO: Record<number, { badge: string; copy: string }> = {
  0: {
    badge: 'PART 01 · WOODY PEDICEL STEM (3D SCAN)',
    copy: 'Real photogrammetry-scanned fibrous pedicel stalk with frayed lignified abscission fibers. Dynamically rides on the curled peel petal when opened.',
  },
  1: {
    badge: 'PART 02 · 5 EXOCARP PEEL PETALS (2K SCAN)',
    copy: 'Real-scanned Cavendish peel split cleanly along 5 longitudinal seams, preserving 100% original 2K photogrammetry diffuse, OpenGL normal, and AO/roughness maps.',
  },
  2: {
    badge: 'PART 03 · SPONGY ENDOCARP PITH',
    copy: 'Double-walled inner peel lining mapped with high-resolution macro cellulose pith photography, tangent-space normal relief, and velvety fibrous sheen.',
  },
  3: {
    badge: 'PART 04 · 5 FIBROUS PHLOEM BUNDLES',
    copy: 'Delicate longitudinal vascular phloem strands ("banana strings") nestled between the scanned exocarp shell and inner fruit cortex.',
  },
  4: {
    badge: 'PART 05 · 5 CARPEL FRUIT SLICES',
    copy: 'Contoured directly to the scanned banana interior with macro peeled-fruit texture and photorealistic 3-carpel triradiate cross-section slice photography.',
  },
  5: {
    badge: 'PART 06 · DRIED FLORAL PERIANTH TIP (3D SCAN)',
    copy: 'Real-scanned dark shriveled remnant of the blossom perianth and calyx apex opposite the woody stalk.',
  },
};

const DEFAULT_DETAIL = {
  badge: '3D PHOTOGRAMMETRY SPEC',
  copy: 'Real CC0 3D-scanned Cavendish banana (Musa acuminata) with 2K photogrammetry diffuse, OpenGL normal, and ARM maps lit by a real studio HDRI.',
};

type LightingMode = 'dark' | 'light' | 'blueprint';

async function init() {
  const canvas = document.getElementById('gl-canvas') as HTMLCanvasElement;
  const loaderOverlay = document.getElementById('loader-overlay') as HTMLDivElement;

  const renderer = new THREE.WebGLRenderer({
    canvas,
    antialias: true,
    alpha: true,
    powerPreference: 'high-performance',
  });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.setSize(window.innerWidth, window.innerHeight);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.02;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;

  const scene = new THREE.Scene();

  const camera = new THREE.PerspectiveCamera(36, window.innerWidth / window.innerHeight, 0.05, 60);
  camera.position.set(-1.9, 0.75, 8.55);

  const controls = new OrbitControls(camera, canvas);
  controls.enableDamping = true;
  controls.dampingFactor = 0.065;
  controls.minDistance = 3.2;
  controls.maxDistance = 15.5;
  controls.enablePan = false;
  controls.target.set(0.32, -0.18, 0);

  // ─── REAL STUDIO HDRI ENVIRONMENT LIGHTING (CC0 Poly Haven photo_studio_01) ───
  const pmrem = new THREE.PMREMGenerator(renderer);
  pmrem.compileEquirectangularShader();

  const rgbeLoader = new RGBELoader();
  rgbeLoader.load('./assets/photo_studio_01_1k.hdr', (hdrTex) => {
    const envRT = pmrem.fromEquirectangular(hdrTex);
    scene.environment = envRT.texture;
    scene.environmentIntensity = 0.94;
    hdrTex.dispose();
  });

  // ─── STUDIO SOFTBOX KEY + RIM + BOUNCE LIGHTING WITH SOFT PHOTOGRAPHIC SHADOWS ───
  const keyLight = new THREE.DirectionalLight(0xfffaf0, 2.15);
  keyLight.position.set(4.5, 6.2, 5.4);
  keyLight.castShadow = true;
  keyLight.shadow.mapSize.set(1024, 1024);
  keyLight.shadow.camera.near = 1.0;
  keyLight.shadow.camera.far = 18.0;
  const d = 3.8;
  keyLight.shadow.camera.left = -d;
  keyLight.shadow.camera.right = d;
  keyLight.shadow.camera.top = d;
  keyLight.shadow.camera.bottom = -d;
  keyLight.shadow.bias = -0.00045;
  keyLight.shadow.normalBias = 0.018;
  keyLight.shadow.radius = 5.5;
  scene.add(keyLight);

  const rimLight = new THREE.DirectionalLight(0xd9e9ff, 0.95);
  rimLight.position.set(-5.2, 2.8, -4.5);
  scene.add(rimLight);

  const fillLight = new THREE.DirectionalLight(0xffe9c8, 0.48);
  fillLight.position.set(1.5, -4.0, 3.0);
  scene.add(fillLight);

  const hemiLight = new THREE.HemisphereLight(0xfaf6ee, 0x1e222b, 0.36);
  scene.add(hemiLight);

  // ─── REAL CONTACT SHADOW CATCHER & CAD RETICLE RING ───
  const shadowPlane = new THREE.Mesh(
    new THREE.PlaneGeometry(16, 16),
    new THREE.ShadowMaterial({ opacity: 0.28 })
  );
  shadowPlane.rotation.x = -Math.PI / 2;
  shadowPlane.position.y = -2.30;
  shadowPlane.receiveShadow = true;
  scene.add(shadowPlane);

  const reticleRing = new THREE.Mesh(
    new THREE.RingGeometry(1.75, 1.81, 96),
    new THREE.MeshBasicMaterial({
      color: 0x8fd9ff,
      transparent: true,
      opacity: 0.35,
      side: THREE.DoubleSide,
    })
  );
  reticleRing.rotation.x = -Math.PI / 2;
  reticleRing.position.y = -2.28;
  reticleRing.visible = false;
  scene.add(reticleRing);

  // ─── LOAD PHOTOGRAMMETRY BANANA RIG & PBR MATERIALS ───
  const materials = createBananaMaterials(renderer);
  const rig = new BananaRig(materials);
  scene.add(rig.root);

  await rig.load();
  if (loaderOverlay) loaderOverlay.classList.add('hidden');

  // ─── INTERACTIVE STATE & SMOOTH TRANSITIONS ───
  const state = {
    peel: 0.0,
    targetPeel: 0.0,
    explode: 0.0,
    targetExplode: 0.0,
    ripeness: 0.5, // Exact natural 2K photogrammetry scan color by default!
    autoSpin: true,
    mode: 'dark' as LightingMode,
    specimen: 'single' as 'single' | 'bunch',
    activePreset: 'whole',
    camLerp: false,
    camGoalPos: new THREE.Vector3(-1.9, 0.75, 8.55),
    camGoalTarget: new THREE.Vector3(0.32, -0.18, 0),
  };

  const layerVis = [true, true, true, true, true, true];
  let focusedPart = -1;

  // ─── DOM BINDINGS ───
  const slPeel = document.getElementById('sl-peel') as HTMLInputElement;
  const slExplode = document.getElementById('sl-explode') as HTMLInputElement;
  const slRipe = document.getElementById('sl-ripe') as HTMLInputElement;
  const valPeel = document.getElementById('val-peel')!;
  const valExplode = document.getElementById('val-explode')!;
  const valRipe = document.getElementById('val-ripe')!;
  const stateReadout = document.getElementById('state-readout')!;

  const btnDark = document.getElementById('btn-dark')!;
  const btnLight = document.getElementById('btn-light')!;
  const btnBlueprint = document.getElementById('btn-blueprint')!;
  const btnSingle = document.getElementById('btn-single')!;
  const btnBunch = document.getElementById('btn-bunch')!;
  const btnSpin = document.getElementById('btn-spin')!;
  const btnInspectorToggle = document.getElementById('btn-inspector-toggle')!;
  const btnReset = document.getElementById('btn-reset')!;
  const inspector = document.getElementById('inspector')!;
  const layerList = document.getElementById('layer-list')!;
  const btnClearFocus = document.getElementById('btn-clear-focus') as HTMLButtonElement;
  const detailBadge = document.getElementById('detail-badge')!;
  const detailCopy = document.getElementById('detail-copy')!;
  const presetGroup = document.getElementById('preset-group')!;
  const peelControl = document.getElementById('peel-control')!;
  const explodeControl = document.getElementById('explode-control')!;

  const presetButtons: Record<string, HTMLElement> = {
    whole: document.getElementById('btn-whole')!,
    peeled: document.getElementById('btn-peeled')!,
    sliced: document.getElementById('btn-sliced')!,
    explode: document.getElementById('btn-explode')!,
    cross: document.getElementById('btn-cross')!,
  };

  if (window.innerWidth <= 700) {
    inspector.classList.add('collapsed');
    btnInspectorToggle.classList.remove('active');
  }

  function getInspectorOffsetX(): number {
    return !inspector.classList.contains('collapsed') && window.innerWidth > 900 ? 0.34 : 0.0;
  }

  function animateCameraTo(pos: [number, number, number], target: [number, number, number]) {
    state.camGoalPos.set(pos[0] + getInspectorOffsetX(), pos[1], pos[2]);
    state.camGoalTarget.set(target[0] + getInspectorOffsetX(), target[1], target[2]);
    state.camLerp = true;
  }

  controls.addEventListener('start', () => {
    state.camLerp = false;
    state.autoSpin = false;
    btnSpin.classList.remove('active');
  });

  function updateReadouts() {
    valPeel.textContent = Math.round(state.targetPeel * 100) + '%';
    valExplode.textContent = Math.round(state.targetExplode * 100) + '%';
    valRipe.textContent =
      state.ripeness < 0.22
        ? 'Green'
        : state.ripeness < 0.42
        ? 'Fresh'
        : state.ripeness < 0.62
        ? 'Ripe'
        : state.ripeness < 0.84
        ? 'Spotted'
        : 'Overripe';

    if (state.specimen === 'bunch') {
      stateReadout.textContent = 'Real 3D Photogrammetry Bunch · 25,876 Triangles · 2K PBR Scan · Studio HDRI';
    } else if (state.activePreset === 'cross') {
      stateReadout.textContent = 'Cross-Section · Macro Banana Slice · 3-Carpel Pockets & Vestigial Seeds';
    } else if (state.targetExplode > 0.35 && state.targetPeel > 0.35) {
      stateReadout.textContent = 'Sliced & Peeled · Real-Scan Petals · Phloem Bundles · Macro Fruit Slices';
    } else if (state.targetExplode > 0.35) {
      stateReadout.textContent = 'Exploded · 3D Scan Stalk · 5 Petals · 5 Phloem Strings · 5 Slices · Calyx Tip';
    } else if (state.targetPeel > 0.35) {
      stateReadout.textContent = 'Peeled · Real-Scan Exocarp · Macro Fibrous Pith · Creamy Banana Flesh';
    } else {
      stateReadout.textContent = 'Intact 3D Photogrammetry Scan · 5,860 Tris · 2K Diffuse / Normal / ARM';
    }

    for (const [key, el] of Object.entries(presetButtons)) {
      el.classList.toggle('active', state.specimen === 'single' && state.activePreset === key);
    }
  }

  function syncLayerUI() {
    document.querySelectorAll<HTMLElement>('.layer-item').forEach((item) => {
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
    document.querySelectorAll<HTMLElement>('.layer-item').forEach((item) => {
      const p = Number(item.dataset.part);
      item.classList.toggle('focused', p === focusedPart);
    });
    btnClearFocus.hidden = focusedPart < 0;
    if (state.specimen === 'bunch') {
      detailBadge.textContent = 'FULL HAND · 25,876 TRIS';
      detailCopy.textContent =
        'Untouched CC0 Poly Haven photogrammetry scan of a complete ripe Cavendish banana hand with 2K diffuse, OpenGL normal, and ARM maps.';
      return;
    }
    const info = focusedPart >= 0 ? PART_INFO[focusedPart] : DEFAULT_DETAIL;
    detailBadge.textContent = info.badge;
    detailCopy.textContent = info.copy;
  }

  function applyPreset(
    name: string,
    cfg: {
      peel: number;
      explode: number;
      camPos: [number, number, number];
      camTarget: [number, number, number];
      hideOuter?: boolean;
      autoSpin?: boolean;
    }
  ) {
    if (state.specimen !== 'single') setSpecimen('single');
    state.activePreset = name;
    state.targetPeel = cfg.peel;
    state.targetExplode = cfg.explode;
    slPeel.value = String(Math.round(cfg.peel * 100));
    slExplode.value = String(Math.round(cfg.explode * 100));

    if (typeof cfg.autoSpin === 'boolean') {
      state.autoSpin = cfg.autoSpin;
      btnSpin.classList.toggle('active', state.autoSpin);
    }

    for (let i = 0; i < 6; i++) layerVis[i] = true;
    if (cfg.hideOuter) {
      layerVis[0] = false;
      layerVis[1] = false;
      layerVis[2] = false;
      layerVis[5] = false;
    }
    rig.setLayerVisibility(layerVis);
    syncLayerUI();
    animateCameraTo(cfg.camPos, cfg.camTarget);
    updateReadouts();
  }

  presetButtons.whole.addEventListener('click', () =>
    applyPreset('whole', {
      peel: 0.0,
      explode: 0.0,
      camPos: [-1.9, 0.75, 8.55],
      camTarget: [0.0, -0.18, 0],
      autoSpin: true,
    })
  );

  presetButtons.peeled.addEventListener('click', () =>
    applyPreset('peeled', {
      peel: 0.64,
      explode: 0.0,
      camPos: [2.5, 1.9, 8.4],
      camTarget: [0.0, -0.32, 0],
      autoSpin: true,
    })
  );

  presetButtons.sliced.addEventListener('click', () =>
    applyPreset('sliced', {
      peel: 0.64,
      explode: 0.74,
      camPos: [2.9, 3.8, 8.8],
      camTarget: [0.0, -0.22, 0],
      autoSpin: true,
    })
  );

  presetButtons.explode.addEventListener('click', () =>
    applyPreset('explode', {
      peel: 0.0,
      explode: 0.96,
      camPos: [2.8, 4.3, 9.2],
      camTarget: [0.0, -0.18, 0],
      autoSpin: true,
    })
  );

  presetButtons.cross.addEventListener('click', () =>
    applyPreset('cross', {
      peel: 0.0,
      explode: 1.0,
      camPos: [2.4, 5.7, 4.1],
      camTarget: [-0.08, -0.1, 0],
      hideOuter: true,
      autoSpin: false,
    })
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
    rig.setRipeness(state.ripeness);
    updateReadouts();
  });

  function setLightingMode(mode: LightingMode) {
    state.mode = mode;
    document.body.classList.remove('studio-dark', 'studio-light', 'blueprint-mode');
    document.body.classList.add(
      mode === 'dark' ? 'studio-dark' : mode === 'light' ? 'studio-light' : 'blueprint-mode'
    );
    btnDark.classList.toggle('active', mode === 'dark');
    btnLight.classList.toggle('active', mode === 'light');
    btnBlueprint.classList.toggle('active', mode === 'blueprint');

    rig.setBlueprint(mode === 'blueprint');
    reticleRing.visible = mode === 'blueprint';
    (shadowPlane.material as THREE.ShadowMaterial).opacity =
      mode === 'light' ? 0.13 : mode === 'dark' ? 0.28 : 0.0;
    renderer.toneMappingExposure = mode === 'light' ? 1.08 : 1.02;
    scene.environmentIntensity = mode === 'light' ? 1.08 : 0.94;
  }

  btnDark.addEventListener('click', () => setLightingMode('dark'));
  btnLight.addEventListener('click', () => setLightingMode('light'));
  btnBlueprint.addEventListener('click', () => setLightingMode('blueprint'));

  function setSpecimen(mode: 'single' | 'bunch') {
    state.specimen = mode;
    btnSingle.classList.toggle('active', mode === 'single');
    btnBunch.classList.toggle('active', mode === 'bunch');
    rig.setSpecimenMode(mode);

    const isBunch = mode === 'bunch';
    presetGroup.classList.toggle('dimmed', isBunch);
    peelControl.classList.toggle('dimmed', isBunch);
    explodeControl.classList.toggle('dimmed', isBunch);
    layerList.classList.toggle('dimmed', isBunch);

    if (isBunch) {
      for (let i = 0; i < 6; i++) layerVis[i] = true;
      focusedPart = -1;
      rig.setLayerVisibility(layerVis);
      rig.setFocusPart(-1);
      syncLayerUI();
      animateCameraTo([1.4, 2.2, 7.2], [0.0, -0.18, 0]);
    } else {
      animateCameraTo([-1.9, 0.75, 8.55], [0.0, -0.18, 0]);
    }
    updateFocusUI();
    updateReadouts();
  }

  btnSingle.addEventListener('click', () => setSpecimen('single'));
  btnBunch.addEventListener('click', () => setSpecimen('bunch'));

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
    state.ripeness = 0.5;
    slRipe.value = '50';
    rig.setRipeness(0.5);
    rig.setFocusPart(-1);
    updateFocusUI();
    applyPreset('whole', {
      peel: 0.0,
      explode: 0.0,
      camPos: [-1.9, 0.75, 8.55],
      camTarget: [0.0, -0.18, 0],
      autoSpin: true,
    });
  });

  document.querySelectorAll<HTMLElement>('.layer-item').forEach((item) => {
    const partId = Number(item.dataset.part);
    item.querySelector('.layer-main')!.addEventListener('click', () => {
      if (state.specimen !== 'single') setSpecimen('single');
      focusedPart = focusedPart === partId ? -1 : partId;
      if (focusedPart >= 0 && !layerVis[focusedPart]) {
        layerVis[focusedPart] = true;
        rig.setLayerVisibility(layerVis);
        syncLayerUI();
      }
      if ((focusedPart === 3 || focusedPart === 4) && state.targetExplode < 0.2 && state.targetPeel < 0.3) {
        state.targetExplode = 0.85;
        slExplode.value = '85';
        state.activePreset = '';
        updateReadouts();
      }
      rig.setFocusPart(focusedPart);
      updateFocusUI();
    });

    item.querySelector('.vis-btn')!.addEventListener('click', (e) => {
      e.stopPropagation();
      if (state.specimen !== 'single') setSpecimen('single');
      layerVis[partId] = !layerVis[partId];
      if (!layerVis[partId] && focusedPart === partId) {
        focusedPart = -1;
        rig.setFocusPart(-1);
        updateFocusUI();
      }
      rig.setLayerVisibility(layerVis);
      syncLayerUI();
    });
  });

  btnClearFocus.addEventListener('click', () => {
    focusedPart = -1;
    for (let i = 0; i < 6; i++) layerVis[i] = true;
    rig.setLayerVisibility(layerVis);
    rig.setFocusPart(-1);
    syncLayerUI();
    updateFocusUI();
  });

  canvas.addEventListener('dblclick', () => btnReset.click());
  window.addEventListener('keydown', (e) => {
    if (e.target && ['INPUT', 'TEXTAREA'].includes((e.target as HTMLElement).tagName)) return;
    if (e.code === 'Space') {
      e.preventDefault();
      btnSpin.click();
    }
  });

  window.addEventListener('resize', () => {
    camera.aspect = window.innerWidth / window.innerHeight;
    camera.updateProjectionMatrix();
    renderer.setSize(window.innerWidth, window.innerHeight);
  });

  // Expose tiny inspection hook for automated verification if needed
  (window as unknown as Record<string, unknown>).__bananaStudio = {
    setCamera(pos: [number, number, number], target: [number, number, number]) {
      state.camLerp = false;
      state.autoSpin = false;
      btnSpin.classList.remove('active');
      camera.position.set(...pos);
      controls.target.set(...target);
      controls.update();
    },
  };

  syncLayerUI();
  updateFocusUI();
  updateReadouts();

  // ─── 60 FPS RENDER LOOP ───
  const clock = new THREE.Clock();
  function animate() {
    requestAnimationFrame(animate);
    const dt = Math.min(clock.getDelta(), 0.05);

    const kMorph = 1.0 - Math.exp(-dt * 8.5);
    state.peel += (state.targetPeel - state.peel) * kMorph;
    state.explode += (state.targetExplode - state.explode) * kMorph;
    rig.update(state.peel, state.explode);

    if (state.camLerp) {
      const kCam = 1.0 - Math.exp(-dt * 7.0);
      camera.position.lerp(state.camGoalPos, kCam);
      controls.target.lerp(state.camGoalTarget, kCam);
      if (
        camera.position.distanceTo(state.camGoalPos) < 0.015 &&
        controls.target.distanceTo(state.camGoalTarget) < 0.015
      ) {
        state.camLerp = false;
      }
    } else if (state.autoSpin) {
      // Gentle studio turntable orbit around controls.target
      const offset = camera.position.clone().sub(controls.target);
      offset.applyAxisAngle(new THREE.Vector3(0, 1, 0), dt * 0.26);
      camera.position.copy(controls.target).add(offset);
    }

    controls.update();
    renderer.render(scene, camera);
  }

  animate();
}

init().catch((err) => {
  console.error('Banana Studio initialization failed:', err);
});
