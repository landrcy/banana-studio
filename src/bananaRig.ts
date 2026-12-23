import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { BananaMaterials, clonePeelMaterialForPart } from './materials';

interface MeshDesc {
  vertexCount: number;
  indexCount: number;
  posOffset: number;
  normOffset: number;
  uvOffset: number;
  idxOffset: number;
  metaOffset?: number;
}

interface SpineFrame {
  p: [number, number, number];
  T: [number, number, number];
  N: [number, number, number];
  B: [number, number, number];
}

interface DissectedManifest {
  sTip: number;
  sStem: number;
  arcLength: number;
  stemAnchor: SpineFrame;
  tipAnchor: { p: [number, number, number]; T: [number, number, number] };
  spine: SpineFrame[];
  intactOuter: MeshDesc;
  pedicelStem: { outer: MeshDesc; cap: MeshDesc };
  floralTip: { outer: MeshDesc; cap: MeshDesc };
  peelPetals: Array<{
    index: number;
    phiCenter: number;
    radialDir: [number, number, number];
    outer: MeshDesc;
    pith: MeshDesc;
  }>;
  fruitSlices: Array<{
    index: number;
    sMid: number;
    tangent: [number, number, number];
    side: MeshDesc;
    caps: MeshDesc;
  }>;
  phloemStrings: Array<{
    index: number;
    phi: number;
    radialDir: [number, number, number];
    mesh: MeshDesc;
  }>;
}

interface DeformableSheet {
  mesh: THREE.Mesh;
  geom: THREE.BufferGeometry;
  restPos: Float32Array;
  restNorm: Float32Array;
  meta: Float32Array; // s, phi, isInner per vertex
}

interface PeelPetalRig {
  index: number;
  phiCenter: number;
  radialDir: THREE.Vector3;
  outer: DeformableSheet;
  pith: DeformableSheet;
}

interface FruitSliceRig {
  index: number;
  group: THREE.Group;
  tangent: THREE.Vector3;
  sideMesh: THREE.Mesh;
  capMesh: THREE.Mesh;
}

interface PhloemRig {
  mesh: THREE.Mesh;
  radialDir: THREE.Vector3;
}

export class BananaRig {
  public readonly root = new THREE.Group();
  public readonly singleGroup = new THREE.Group();
  public readonly bunchGroup = new THREE.Group();

  private manifest!: DissectedManifest;
  private intactMesh!: THREE.Mesh;
  private dissectedGroup = new THREE.Group();
  private stemGroup = new THREE.Group();
  private stemOuterMesh!: THREE.Mesh;
  private stemCapMesh!: THREE.Mesh;
  private tipGroup = new THREE.Group();
  private tipOuterMesh!: THREE.Mesh;
  private tipCapMesh!: THREE.Mesh;

  private petals: PeelPetalRig[] = [];
  private slices: FruitSliceRig[] = [];
  private phloems: PhloemRig[] = [];

  private materials: BananaMaterials;
  private stemMat!: THREE.MeshPhysicalMaterial;
  private stemUniforms!: { uRipeness: { value: number }; uDim: { value: number }; uSpotlight: { value: number } };
  private tipMat!: THREE.MeshPhysicalMaterial;
  private tipUniforms!: { uRipeness: { value: number }; uDim: { value: number }; uSpotlight: { value: number } };
  private sharedRipeness = { value: 0.5 };

  private layerVis = [true, true, true, true, true, true];
  private focusedPart = -1;
  private blueprintMode = false;
  private specimenMode: 'single' | 'bunch' = 'single';

  private lastPeel = -1;
  private lastExplode = -1;
  private forceUpdate = true;

  // Scratch vectors to stay allocation-free at 60fps
  private tmpP = new THREE.Vector3();
  private tmpT = new THREE.Vector3();
  private tmpN = new THREE.Vector3();
  private tmpB = new THREE.Vector3();
  private tmpHingeP = new THREE.Vector3();
  private tmpHingeT = new THREE.Vector3();
  private tmpHingeN = new THREE.Vector3();
  private tmpHingeB = new THREE.Vector3();
  private tmpHingeD = new THREE.Vector3();
  private tmpLat = new THREE.Vector3();

  private stemRestInv = new THREE.Matrix4();
  private stemTargetMat = new THREE.Matrix4();

  constructor(materials: BananaMaterials) {
    this.materials = materials;
    this.root.add(this.singleGroup);
    this.root.add(this.bunchGroup);
    this.bunchGroup.visible = false;
  }

  public async load(): Promise<void> {
    const [manRes, binRes] = await Promise.all([
      fetch('./assets/banana_dissected.json'),
      fetch('./assets/banana_dissected.bin'),
    ]);
    this.manifest = (await manRes.json()) as DissectedManifest;
    const bin = await binRes.arrayBuffer();

    // Clone independent outer-peel materials for Stem (part 0) & Tip (part 5) so spotlight highlights each cleanly
    const stemClone = clonePeelMaterialForPart(this.materials.outerPeel, this.sharedRipeness);
    this.stemMat = stemClone.mat;
    this.stemUniforms = stemClone.uniforms;

    const tipClone = clonePeelMaterialForPart(this.materials.outerPeel, this.sharedRipeness);
    this.tipMat = tipClone.mat;
    this.tipUniforms = tipClone.uniforms;

    // 1. Intact real photogrammetry mesh (zero seam when closed!)
    const intactGeom = this.buildGeometry(bin, this.manifest.intactOuter, false);
    this.intactMesh = new THREE.Mesh(intactGeom, this.materials.outerPeel);
    this.intactMesh.castShadow = true;
    this.intactMesh.receiveShadow = true;
    this.singleGroup.add(this.intactMesh);

    this.singleGroup.add(this.dissectedGroup);

    // 2. Real scanned Woody Pedicel Stem (Part 0)
    const stemOuterGeom = this.buildGeometry(bin, this.manifest.pedicelStem.outer, false);
    this.stemOuterMesh = new THREE.Mesh(stemOuterGeom, this.stemMat);
    this.stemOuterMesh.castShadow = true;
    this.stemOuterMesh.receiveShadow = true;
    this.stemGroup.add(this.stemOuterMesh);

    if (this.manifest.pedicelStem.cap.indexCount > 0) {
      const stemCapGeom = this.buildGeometry(bin, this.manifest.pedicelStem.cap, false);
      this.stemCapMesh = new THREE.Mesh(stemCapGeom, this.materials.pith);
      this.stemCapMesh.castShadow = true;
      this.stemCapMesh.receiveShadow = true;
      this.stemGroup.add(this.stemCapMesh);
    }
    this.dissectedGroup.add(this.stemGroup);

    // Precompute inverse rest basis matrix at stemAnchor so riding stem transforms rigidly onto curled petal tip
    const sa = this.manifest.stemAnchor;
    const mRest = new THREE.Matrix4().makeBasis(
      new THREE.Vector3(...sa.N),
      new THREE.Vector3(...sa.T),
      new THREE.Vector3(...sa.B)
    );
    mRest.setPosition(sa.p[0], sa.p[1], sa.p[2]);
    this.stemRestInv.copy(mRest).invert();

    // 3. Real scanned Dried Floral Perianth Tip (Part 5)
    const tipOuterGeom = this.buildGeometry(bin, this.manifest.floralTip.outer, false);
    this.tipOuterMesh = new THREE.Mesh(tipOuterGeom, this.tipMat);
    this.tipOuterMesh.castShadow = true;
    this.tipOuterMesh.receiveShadow = true;
    this.tipGroup.add(this.tipOuterMesh);

    if (this.manifest.floralTip.cap.indexCount > 0) {
      const tipCapGeom = this.buildGeometry(bin, this.manifest.floralTip.cap, false);
      this.tipCapMesh = new THREE.Mesh(tipCapGeom, this.materials.pith);
      this.tipCapMesh.castShadow = true;
      this.tipCapMesh.receiveShadow = true;
      this.tipGroup.add(this.tipCapMesh);
    }
    this.dissectedGroup.add(this.tipGroup);

    // 4. Five Double-Walled Real Photogrammetry Peel Petals (Parts 1 & 2)
    for (const pDesc of this.manifest.peelPetals) {
      const outerSheet = this.buildDeformable(bin, pDesc.outer, this.materials.outerPeel);
      const pithSheet = this.buildDeformable(bin, pDesc.pith, this.materials.pith);
      this.dissectedGroup.add(outerSheet.mesh);
      this.dissectedGroup.add(pithSheet.mesh);
      this.petals.push({
        index: pDesc.index,
        phiCenter: pDesc.phiCenter,
        radialDir: new THREE.Vector3(...pDesc.radialDir),
        outer: outerSheet,
        pith: pithSheet,
      });
    }

    // 5. Five Real-Contour Banana Fruit Slices (Part 4)
    for (const sDesc of this.manifest.fruitSlices) {
      const grp = new THREE.Group();
      const sideGeom = this.buildGeometry(bin, sDesc.side, false);
      const sideMesh = new THREE.Mesh(sideGeom, this.materials.flesh);
      sideMesh.castShadow = true;
      sideMesh.receiveShadow = true;
      grp.add(sideMesh);

      const capGeom = this.buildGeometry(bin, sDesc.caps, false);
      const capMesh = new THREE.Mesh(capGeom, this.materials.sliceCap);
      capMesh.castShadow = true;
      capMesh.receiveShadow = true;
      grp.add(capMesh);

      this.dissectedGroup.add(grp);
      this.slices.push({
        index: sDesc.index,
        group: grp,
        tangent: new THREE.Vector3(...sDesc.tangent),
        sideMesh,
        capMesh,
      });
    }

    // 6. Five Organic Fibrous Phloem Strands (Part 3)
    for (const stDesc of this.manifest.phloemStrings) {
      const g = this.buildGeometry(bin, stDesc.mesh, false);
      const mesh = new THREE.Mesh(g, this.materials.phloem);
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      this.dissectedGroup.add(mesh);
      this.phloems.push({
        mesh,
        radialDir: new THREE.Vector3(...stDesc.radialDir),
      });
    }

    // 7. Load Real Photogrammetry Full Bunch asynchronously (non-blocking)
    this.loadFullBunch();

    this.update(0, 0);
  }

  private loadFullBunch(): void {
    const loader = new GLTFLoader();
    loader.load('./assets/bananas_2k.gltf', (gltf) => {
      const bunchNode = gltf.scene.getObjectByName('bananas_bunch');
      if (!bunchNode) return;
      bunchNode.position.set(0, 0, 0);
      bunchNode.traverse((child) => {
        if ((child as THREE.Mesh).isMesh) {
          const m = child as THREE.Mesh;
          m.material = this.materials.outerPeel;
          m.castShadow = true;
          m.receiveShadow = true;
          // Ensure uv1 exists for aoMap compatibility
          const uv = m.geometry.getAttribute('uv');
          if (uv && !m.geometry.getAttribute('uv1')) {
            m.geometry.setAttribute('uv1', uv);
          }
        }
      });

      // Scale & center the real 25,876-tri Cavendish hand cleanly
      const box = new THREE.Box3().setFromObject(bunchNode);
      const center = box.getCenter(new THREE.Vector3());
      const size = box.getSize(new THREE.Vector3());
      const scale = 3.7 / Math.max(size.x, size.y, size.z);
      bunchNode.position.sub(center).multiplyScalar(scale);
      bunchNode.scale.setScalar(scale);
      bunchNode.rotation.y = 0.55;
      this.bunchGroup.add(bunchNode);
      if (this.blueprintMode) this.applyBlueprintToGroup(this.bunchGroup, true);
    });
  }

  private buildGeometry(bin: ArrayBuffer, desc: MeshDesc, dynamic: boolean): THREE.BufferGeometry {
    const geom = new THREE.BufferGeometry();
    const pos = new Float32Array(bin, desc.posOffset, desc.vertexCount * 3);
    const norm = new Float32Array(bin, desc.normOffset, desc.vertexCount * 3);
    const uv = new Float32Array(bin, desc.uvOffset, desc.vertexCount * 2);
    const idx = new Uint32Array(bin, desc.idxOffset, desc.indexCount);

    const posArr = dynamic ? new Float32Array(pos) : pos;
    const normArr = dynamic ? new Float32Array(norm) : norm;

    const posAttr = new THREE.BufferAttribute(posArr, 3);
    const normAttr = new THREE.BufferAttribute(normArr, 3);
    if (dynamic) {
      posAttr.setUsage(THREE.DynamicDrawUsage);
      normAttr.setUsage(THREE.DynamicDrawUsage);
    }

    geom.setAttribute('position', posAttr);
    geom.setAttribute('normal', normAttr);
    geom.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    // Provide uv1 alias so aoMap samples identically in all Three.js versions
    geom.setAttribute('uv1', new THREE.BufferAttribute(uv, 2));
    geom.setIndex(new THREE.BufferAttribute(idx, 1));
    return geom;
  }

  private buildDeformable(
    bin: ArrayBuffer,
    desc: MeshDesc,
    material: THREE.Material
  ): DeformableSheet {
    const geom = this.buildGeometry(bin, desc, true);
    const restPos = new Float32Array(bin, desc.posOffset, desc.vertexCount * 3);
    const restNorm = new Float32Array(bin, desc.normOffset, desc.vertexCount * 3);
    const meta = new Float32Array(bin, desc.metaOffset!, desc.vertexCount * 3);
    const mesh = new THREE.Mesh(geom, material);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    return { mesh, geom, restPos, restNorm, meta };
  }

  private evalSpine(
    s: number,
    outP: THREE.Vector3,
    outT: THREE.Vector3,
    outN: THREE.Vector3,
    outB: THREE.Vector3
  ): void {
    const sp = this.manifest.spine;
    const n = sp.length - 1;
    const clamped = Math.max(0, Math.min(1, s));
    const f = clamped * n;
    const i = Math.min(n - 1, Math.floor(f));
    const t = f - i;
    const a = sp[i];
    const b = sp[i + 1];

    outP.set(
      a.p[0] + (b.p[0] - a.p[0]) * t,
      a.p[1] + (b.p[1] - a.p[1]) * t,
      a.p[2] + (b.p[2] - a.p[2]) * t
    );
    outT
      .set(
        a.T[0] + (b.T[0] - a.T[0]) * t,
        a.T[1] + (b.T[1] - a.T[1]) * t,
        a.T[2] + (b.T[2] - a.T[2]) * t
      )
      .normalize();
    // Re-orthonormalize twist-free Bishop frame
    outB.set(0, 0, 1).addScaledVector(outT, -outT.z).normalize();
    outN.crossVectors(outT, outB).normalize();
    outB.crossVectors(outN, outT).normalize();
  }

  public setRipeness(value: number): void {
    this.sharedRipeness.value = value;
    this.materials.setRipeness(value);
  }

  public setLayerVisibility(vis: boolean[]): void {
    for (let i = 0; i < 6; i++) this.layerVis[i] = vis[i];
    this.forceUpdate = true;
  }

  public setFocusPart(partId: number): void {
    this.focusedPart = partId;
    this.materials.setFocusPart(partId);
    const setU = (u: { uDim: { value: number }; uSpotlight: { value: number } }, match: boolean) => {
      if (partId < 0) {
        u.uDim.value = 0;
        u.uSpotlight.value = 0;
      } else {
        u.uDim.value = match ? 0 : 1;
        u.uSpotlight.value = match ? 1 : 0;
      }
    };
    setU(this.stemUniforms, partId === 0);
    setU(this.tipUniforms, partId === 5);
    this.forceUpdate = true;
  }

  public setSpecimenMode(mode: 'single' | 'bunch'): void {
    this.specimenMode = mode;
    this.singleGroup.visible = mode === 'single';
    this.bunchGroup.visible = mode === 'bunch';
  }

  private applyBlueprintToGroup(group: THREE.Object3D, on: boolean): void {
    group.traverse((child) => {
      if ((child as THREE.Mesh).isMesh) {
        const m = child as THREE.Mesh;
        if (on) {
          if (!m.userData.origMat) m.userData.origMat = m.material;
          m.material = this.materials.blueprint;
        } else if (m.userData.origMat) {
          m.material = m.userData.origMat;
        }
      }
    });
  }

  public setBlueprint(on: boolean): void {
    if (this.blueprintMode === on) return;
    this.blueprintMode = on;
    this.applyBlueprintToGroup(this.singleGroup, on);
    this.applyBlueprintToGroup(this.bunchGroup, on);
  }

  public update(peelAmt: number, explodeAmt: number): void {
    if (!this.manifest) return;
    if (
      !this.forceUpdate &&
      Math.abs(peelAmt - this.lastPeel) < 0.0004 &&
      Math.abs(explodeAmt - this.lastExplode) < 0.0004
    ) {
      return;
    }
    this.lastPeel = peelAmt;
    this.lastExplode = explodeAmt;
    this.forceUpdate = false;

    const allOuterOn = this.layerVis[0] && this.layerVis[1] && this.layerVis[5];
    const useIntact =
      peelAmt < 0.002 &&
      explodeAmt < 0.002 &&
      allOuterOn &&
      this.focusedPart < 0;

    this.intactMesh.visible = useIntact;
    this.dissectedGroup.visible = !useIntact;
    if (useIntact) return;

    const { sTip, sStem, arcLength } = this.manifest;
    const sHinge = sStem - peelAmt * (sStem - sTip - 0.14);

    // Track petal #2 tip frame so the real scanned woody pedicel stalk rides cleanly on it when peeled!
    let stemRidePos: THREE.Vector3 | null = null;
    let stemRideTan: THREE.Vector3 | null = null;
    let stemRideNorm: THREE.Vector3 | null = null;
    let stemRideLat: THREE.Vector3 | null = null;

    // 1. Deform all 5 real-photogrammetry double-walled peel petals
    for (const petal of this.petals) {
      petal.outer.mesh.visible = this.layerVis[1];
      petal.pith.mesh.visible = this.layerVis[2];

      const ex = petal.radialDir.x * explodeAmt * 1.12;
      const ey = petal.radialDir.y * explodeAmt * 1.12;
      const ez = petal.radialDir.z * explodeAmt * 1.12;

      const hingeS = Math.min(sStem, Math.max(sTip, sHinge));
      this.evalSpine(hingeS, this.tmpHingeP, this.tmpHingeT, this.tmpHingeN, this.tmpHingeB);

      const cp = Math.cos(petal.phiCenter);
      const sp = Math.sin(petal.phiCenter);
      this.tmpHingeD
        .set(
          this.tmpHingeN.x * cp + this.tmpHingeB.x * sp,
          this.tmpHingeN.y * cp + this.tmpHingeB.y * sp,
          this.tmpHingeN.z * cp + this.tmpHingeB.z * sp
        )
        .normalize();

      // Lateral axis perpendicular to drape bending plane (hingeT, hingeD)
      this.tmpLat.crossVectors(this.tmpHingeT, this.tmpHingeD).normalize();

      // Precompute 32-step draped spine curve for this petal so every real scan vertex maps smoothly!
      const curveSteps = 32;
      const maxArc = Math.max(0.0001, (sStem - hingeS) * arcLength);
      const dsStep = maxArc / curveSteps;
      const maxAngle = 2.16; // ~124 deg graceful outward gravity drape

      const cX = new Float32Array(curveSteps + 1);
      const cY = new Float32Array(curveSteps + 1);
      const cZ = new Float32Array(curveSteps + 1);
      const cAng = new Float32Array(curveSteps + 1);

      // Anchor curl centerline at the petal's inner spine offset at hingeS
      let curX = this.tmpHingeP.x;
      let curY = this.tmpHingeP.y;
      let curZ = this.tmpHingeP.z;
      cX[0] = curX;
      cY[0] = curY;
      cZ[0] = curZ;
      cAng[0] = 0;

      for (let st = 1; st <= curveSteps; st++) {
        const uMid = (st - 0.5) * dsStep;
        const ang = maxAngle * Math.tanh(uMid * (0.64 + peelAmt * 0.52));
        const ca = Math.cos(ang);
        const sa = Math.sin(ang);
        const tx = this.tmpHingeT.x * ca + this.tmpHingeD.x * sa;
        const ty = this.tmpHingeT.y * ca + this.tmpHingeD.y * sa;
        const tz = this.tmpHingeT.z * ca + this.tmpHingeD.z * sa;
        curX += tx * dsStep;
        curY += ty * dsStep;
        curZ += tz * dsStep;
        cX[st] = curX;
        cY[st] = curY;
        cZ[st] = curZ;
        cAng[st] = ang;
      }

      // Petal 0 sits on the concave stalk side (+X); attach the real scanned woody stalk flush to petal 0 tip!
      if (petal.index === 0 && peelAmt > 0.025) {
        const endAng = cAng[curveSteps];
        const ca = Math.cos(endAng);
        const sa = Math.sin(endAng);
        stemRideTan = new THREE.Vector3(
          this.tmpHingeT.x * ca + this.tmpHingeD.x * sa,
          this.tmpHingeT.y * ca + this.tmpHingeD.y * sa,
          this.tmpHingeT.z * ca + this.tmpHingeD.z * sa
        ).normalize();
        stemRideNorm = new THREE.Vector3(
          this.tmpHingeD.x * ca - this.tmpHingeT.x * sa,
          this.tmpHingeD.y * ca - this.tmpHingeT.y * sa,
          this.tmpHingeD.z * ca - this.tmpHingeT.z * sa
        ).normalize();
        // Right-handed (N, T, B) matching stemAnchor: B = N x T
        stemRideLat = new THREE.Vector3().crossVectors(stemRideNorm, stemRideTan).normalize();
        // Offset slightly along outer peel normal & tangent so the stalk joins flush without pith poke-through
        stemRidePos = new THREE.Vector3(cX[curveSteps] + ex, cY[curveSteps] + ey, cZ[curveSteps] + ez)
          .addScaledVector(stemRideNorm, 0.06)
          .addScaledVector(stemRideTan, -0.02);
      }

      const deformSheet = (sheet: DeformableSheet) => {
        const pAttr = sheet.geom.getAttribute('position') as THREE.BufferAttribute;
        const nAttr = sheet.geom.getAttribute('normal') as THREE.BufferAttribute;
        const outP = pAttr.array as Float32Array;
        const outN = nAttr.array as Float32Array;
        const rPos = sheet.restPos;
        const rNorm = sheet.restNorm;
        const meta = sheet.meta;
        const vCount = meta.length / 3;

        for (let i = 0; i < vCount; i++) {
          const i3 = i * 3;
          const s = meta[i3];

          if (s <= hingeS || peelAmt <= 0.002) {
            outP[i3] = rPos[i3] + ex;
            outP[i3 + 1] = rPos[i3 + 1] + ey;
            outP[i3 + 2] = rPos[i3 + 2] + ez;
            outN[i3] = rNorm[i3];
            outN[i3 + 1] = rNorm[i3 + 1];
            outN[i3 + 2] = rNorm[i3 + 2];
          } else {
            // Express rest vertex in its local rest spine cross-section frame (dRad along petal D, dLat along Lat)
            this.evalSpine(s, this.tmpP, this.tmpT, this.tmpN, this.tmpB);
            const dx = rPos[i3] - this.tmpP.x;
            const dy = rPos[i3 + 1] - this.tmpP.y;
            const dz = rPos[i3 + 2] - this.tmpP.z;

            const restDx = this.tmpN.x * cp + this.tmpB.x * sp;
            const restDy = this.tmpN.y * cp + this.tmpB.y * sp;
            const restDz = this.tmpN.z * cp + this.tmpB.z * sp;
            // Lateral axis at rest station s: T x D
            const rLatX = this.tmpT.y * restDz - this.tmpT.z * restDy;
            const rLatY = this.tmpT.z * restDx - this.tmpT.x * restDz;
            const rLatZ = this.tmpT.x * restDy - this.tmpT.y * restDx;

            const dRad = dx * restDx + dy * restDy + dz * restDz;
            const dLat = dx * rLatX + dy * rLatY + dz * rLatZ;
            const dTan = dx * this.tmpT.x + dy * this.tmpT.y + dz * this.tmpT.z;

            // Sample draped curve at u = (s - hingeS) / (sStem - hingeS)
            const frac = Math.min(1, Math.max(0, (s - hingeS) / Math.max(1e-5, sStem - hingeS)));
            const fIdx = frac * curveSteps;
            const i0 = Math.min(curveSteps - 1, Math.floor(fIdx));
            const tt = fIdx - i0;

            const cx = cX[i0] + (cX[i0 + 1] - cX[i0]) * tt;
            const cy = cY[i0] + (cY[i0 + 1] - cY[i0]) * tt;
            const cz = cZ[i0] + (cZ[i0 + 1] - cZ[i0]) * tt;
            const ang = cAng[i0] + (cAng[i0 + 1] - cAng[i0]) * tt;

            const ca = Math.cos(ang);
            const sa = Math.sin(ang);
            const curTx = this.tmpHingeT.x * ca + this.tmpHingeD.x * sa;
            const curTy = this.tmpHingeT.y * ca + this.tmpHingeD.y * sa;
            const curTz = this.tmpHingeT.z * ca + this.tmpHingeD.z * sa;

            const curDx = this.tmpHingeD.x * ca - this.tmpHingeT.x * sa;
            const curDy = this.tmpHingeD.y * ca - this.tmpHingeT.y * sa;
            const curDz = this.tmpHingeD.z * ca - this.tmpHingeT.z * sa;

            outP[i3] = cx + curDx * dRad + this.tmpLat.x * dLat + curTx * dTan + ex;
            outP[i3 + 1] = cy + curDy * dRad + this.tmpLat.y * dLat + curTy * dTan + ey;
            outP[i3 + 2] = cz + curDz * dRad + this.tmpLat.z * dLat + curTz * dTan + ez;

            // Rotate rest normal seamlessly into the curled local frame
            const nRad = rNorm[i3] * restDx + rNorm[i3 + 1] * restDy + rNorm[i3 + 2] * restDz;
            const nLat = rNorm[i3] * rLatX + rNorm[i3 + 1] * rLatY + rNorm[i3 + 2] * rLatZ;
            const nTan = rNorm[i3] * this.tmpT.x + rNorm[i3 + 1] * this.tmpT.y + rNorm[i3 + 2] * this.tmpT.z;

            outN[i3] = curDx * nRad + this.tmpLat.x * nLat + curTx * nTan;
            outN[i3 + 1] = curDy * nRad + this.tmpLat.y * nLat + curTy * nTan;
            outN[i3 + 2] = curDz * nRad + this.tmpLat.z * nLat + curTz * nTan;
          }
        }

        pAttr.needsUpdate = true;
        nAttr.needsUpdate = true;
      };

      if (petal.outer.mesh.visible) deformSheet(petal.outer);
      if (petal.pith.mesh.visible) deformSheet(petal.pith);
    }

    // 2. Woody Pedicel Stem transform (rides attached to petal 0 when peeled; lifts cleanly on Explode)
    this.stemGroup.visible = this.layerVis[0];
    if (this.stemGroup.visible) {
      const ridePetal = peelAmt > 0.025 && explodeAmt < 0.25 && stemRidePos !== null;
      if (ridePetal && stemRidePos && stemRideTan && stemRideNorm && stemRideLat) {
        // Align rest stem basis -> curled petal tip basis cleanly!
        this.stemTargetMat.makeBasis(stemRideNorm, stemRideTan, stemRideLat);
        this.stemTargetMat.setPosition(stemRidePos);
        this.stemTargetMat.multiply(this.stemRestInv);
        this.stemGroup.matrixAutoUpdate = false;
        this.stemGroup.matrix.copy(this.stemTargetMat);
        this.stemGroup.matrixWorldNeedsUpdate = true;
      } else {
        this.stemGroup.matrixAutoUpdate = true;
        const stT = this.manifest.stemAnchor.T;
        this.stemGroup.position.set(
          stT[0] * explodeAmt * 0.72,
          stT[1] * explodeAmt * 0.72,
          stT[2] * explodeAmt * 0.72
        );
        this.stemGroup.rotation.set(0, 0, 0);
        this.stemGroup.scale.set(1, 1, 1);
      }
    }

    // 3. Dried Floral Perianth Tip
    this.tipGroup.visible = this.layerVis[5];
    if (this.tipGroup.visible) {
      const tT = this.manifest.tipAnchor.T;
      this.tipGroup.position.set(
        -tT[0] * explodeAmt * 0.68,
        -tT[1] * explodeAmt * 0.68,
        -tT[2] * explodeAmt * 0.68
      );
    }

    // 4. Five Creamy Banana Fruit Slices (Part 4)
    for (const sl of this.slices) {
      sl.group.visible = this.layerVis[4];
      const shift = (sl.index - 2) * explodeAmt * 0.44;
      sl.group.position.set(sl.tangent.x * shift, sl.tangent.y * shift, sl.tangent.z * shift);
    }

    // 5. Five Fibrous Phloem Bundles (Part 3)
    const showPhloem =
      this.layerVis[3] && (explodeAmt > 0.02 || peelAmt > 0.08 || this.focusedPart === 3 || !this.layerVis[1]);
    for (const ph of this.phloems) {
      ph.mesh.visible = showPhloem;
      const push = explodeAmt * 0.56 + peelAmt * 0.04;
      ph.mesh.position.set(ph.radialDir.x * push, ph.radialDir.y * push, ph.radialDir.z * push);
    }
  }
}
