// Prosedürel ejderha modeli: pul dokulu gövde, boyun ve kuyruk zincirleri,
// açılır çene, boynuzlar, 4 bacak (wyvern'de 2), kemiklere bağlı dinamik
// kanat zarları. Wyvern, Vyrax ve Astragon bu üreticiyi farklı parametrelerle kullanır.
import * as THREE from 'three';
import { scaleTextures, veinTexture } from '../core/textures.js';
import { clamp, lerp } from '../core/utils.js';
import { bakeRig } from '../core/bake.js';

const _c1 = new THREE.Color(), _c2 = new THREE.Color();

/** Normal.y'ye göre sırt/karın rengi (vertex color) */
function bellyShade(geo, back, belly, ridge = null) {
  geo.computeVertexNormals();
  const n = geo.attributes.normal;
  const cols = new Float32Array(n.count * 3);
  _c1.set(back); _c2.set(belly);
  const tmp = new THREE.Color();
  for (let i = 0; i < n.count; i++) {
    const ny = n.getY(i);
    const t = clamp((-ny - 0.15) / 0.55, 0, 1);
    tmp.copy(_c1).lerp(_c2, t);
    if (ridge && ny > 0.85) tmp.lerp(ridge, (ny - 0.85) / 0.15 * 0.6);
    cols[i * 3] = tmp.r; cols[i * 3 + 1] = tmp.g; cols[i * 3 + 2] = tmp.b;
  }
  geo.setAttribute('color', new THREE.BufferAttribute(cols, 3));
  return geo;
}

/** Z ekseni boyunca lathe (profil: [[r, z], ...]) */
function zLathe(profile, seg = 20, sy = 1) {
  const g = new THREE.LatheGeometry(profile.map(([r, z]) => new THREE.Vector2(Math.max(0.001, r), z)), seg);
  g.rotateX(Math.PI / 2);
  g.scale(1, sy, 1);
  return g;
}

function mesh(geo, mat, cast = true) {
  const m = new THREE.Mesh(geo, mat);
  m.castShadow = cast;
  m.receiveShadow = true;
  return m;
}

/** Kıvrık boynuz: art arda küçülen koniler */
function horn(mat, len = 1.2, r = 0.12, curl = 0.35, segs = 4) {
  const root = new THREE.Group();
  let parent = root;
  const sl = len / segs;
  for (let i = 0; i < segs; i++) {
    const rr = r * (1 - i / segs), r2 = r * (1 - (i + 1) / segs);
    const g = new THREE.CylinderGeometry(Math.max(0.005, r2), rr, sl, 7);
    g.translate(0, sl / 2, 0);
    const m = mesh(g, mat);
    const grp = new THREE.Group();
    grp.position.y = i === 0 ? 0 : sl;
    grp.rotation.x = i === 0 ? 0 : curl;
    grp.add(m);
    parent.add(grp);
    parent = grp;
  }
  return root;
}

export class DragonView {
  /**
   * @param {object} o
   *  colors: {back, belly, membrane, horn, eye, ridge}
   *  wyvern: true => ön bacak yok
   *  veins: parlayan damarlar (Astragon)
   */
  constructor(o = {}) {
    this.opts = o;
    const col = { back: 0x6a1410, belly: 0xb08050, membrane: 0x4a0c0c, horn: 0x2a2018, eye: 0xffb020, ridge: 0x2a0a08, ...(o.colors || {}) };
    this.root = new THREE.Group();
    this.isGLTF = false;
    const st = scaleTextures();
    const skinMat = new THREE.MeshStandardMaterial({
      color: 0xffffff, vertexColors: true, roughness: 0.55, metalness: 0.15,
      map: st.map, normalMap: st.normal, normalScale: new THREE.Vector2(1.2, 1.2),
    });
    st.map.repeat.set(4, 4); st.normal.repeat.set(4, 4);
    if (o.veins) {
      skinMat.emissive = new THREE.Color(o.veinColor || 0xff1a1a);
      skinMat.emissiveMap = veinTexture();
      skinMat.emissiveIntensity = 0.75;
    }
    this.skinMat = skinMat;
    skinMat.userData.fallbackColor = new THREE.Color(col.back).lerp(new THREE.Color(col.belly), 0.15).getHex();
    const hornMat = new THREE.MeshStandardMaterial({ color: col.horn, roughness: 0.45, metalness: 0.2 });
    const toothMat = new THREE.MeshStandardMaterial({ color: 0xe8e0c8, roughness: 0.35 });
    const eyeMat = new THREE.MeshBasicMaterial({ color: col.eye });
    eyeMat.userData.glow = true;
    this.eyeMat = eyeMat;
    const membraneMat = new THREE.MeshStandardMaterial({
      color: col.membrane, roughness: 0.75, metalness: 0.0, side: THREE.DoubleSide,
      emissive: o.veins ? new THREE.Color(0x3a0004) : new THREE.Color(0x000000), transparent: true, opacity: 0.96,
    });
    this.membraneMat = membraneMat;
    const ridgeCol = new THREE.Color(col.ridge);

    // ---------------------------------------------------- Gövde
    const body = new THREE.Group();
    this.body = body;
    this.baseBodyY = o.wyvern ? 1.7 : 1.8;
    body.position.y = this.baseBodyY;
    this.root.add(body);
    const torsoGeo = bellyShade(zLathe([[0.0, -2.2], [0.35, -2.0], [0.72, -1.4], [0.92, -0.6], [1.02, 0.2], [0.98, 0.9], [0.78, 1.45], [0.45, 1.85], [0.0, 2.0]], 24, 0.82), col.back, col.belly, ridgeCol);
    body.add(mesh(torsoGeo, skinMat));
    // sırt dikenleri
    for (let i = 0; i < 7; i++) {
      const sp = mesh(new THREE.ConeGeometry(0.1, 0.45 - Math.abs(i - 3) * 0.04, 5), hornMat);
      sp.position.set(0, 0.8 - Math.abs(i - 3) * 0.03, -1.6 + i * 0.5);
      sp.rotation.x = -0.5;
      body.add(sp);
    }

    // ---------------------------------------------------- Boyun
    this.neck = [];
    const neckBase = new THREE.Group();
    neckBase.position.set(0, 0.35, 1.6);
    neckBase.rotation.x = -0.75;
    body.add(neckBase);
    this.neckBase = neckBase;
    let parent = neckBase;
    const NS = 7, segLen = 0.45;
    for (let i = 0; i < NS; i++) {
      const r0 = 0.5 - i * 0.035, r1 = r0 - 0.035;
      const g = new THREE.Group();
      g.position.z = i === 0 ? 0 : segLen;
      const geo = bellyShade(zLathe([[r0, -0.05], [r0 * 1.04, segLen * 0.5], [r1, segLen + 0.08]], 16, 0.9), col.back, col.belly, ridgeCol);
      g.add(mesh(geo, skinMat));
      const sp = mesh(new THREE.ConeGeometry(0.07, 0.3, 5), hornMat);
      sp.position.set(0, r0 * 0.85, segLen * 0.4);
      sp.rotation.x = -0.6;
      g.add(sp);
      parent.add(g);
      parent = g;
      this.neck.push(g);
    }

    // ---------------------------------------------------- Baş
    const head = new THREE.Group();
    head.position.z = segLen + 0.05;
    head.rotation.x = 0.7;
    parent.add(head);
    this.head = head;
    const skull = bellyShade(zLathe([[0.0, -0.35], [0.3, -0.25], [0.42, 0.0], [0.38, 0.3], [0.3, 0.55], [0.24, 0.85], [0.17, 1.15], [0.05, 1.28]], 18, 0.72), col.back, col.belly, ridgeCol);
    const skullM = mesh(skull, skinMat);
    skullM.position.y = 0.08;
    head.add(skullM);
    // kaş çıkıntıları ve gözler
    for (const s of [-1, 1]) {
      const brow = mesh(new THREE.ConeGeometry(0.1, 0.45, 5), hornMat);
      brow.position.set(s * 0.25, 0.28, 0.25);
      brow.rotation.set(-1.3, 0, -s * 0.4);
      head.add(brow);
      const eye = mesh(new THREE.SphereGeometry(0.075, 10, 8), eyeMat, false);
      eye.scale.set(0.7, 0.6, 1.1);
      eye.position.set(s * 0.27, 0.17, 0.33);
      head.add(eye);
      const nostril = mesh(new THREE.SphereGeometry(0.035, 6, 5), new THREE.MeshBasicMaterial({ color: 0x100404 }), false);
      nostril.position.set(s * 0.08, 0.16, 1.13);
      head.add(nostril);
      // ana boynuzlar
      const h = horn(hornMat, o.hornLen || 1.3, 0.13, 0.38, 5);
      h.position.set(s * 0.22, 0.3, -0.15);
      h.rotation.set(-1.9, s * 0.15, -s * 0.45);
      head.add(h);
      const h2 = horn(hornMat, 0.6, 0.06, 0.3, 3);
      h2.position.set(s * 0.32, 0.05, -0.05);
      h2.rotation.set(-1.7, 0, -s * 1.0);
      head.add(h2);
      // üst dişler
      for (let k = 0; k < 6; k++) {
        const t = mesh(new THREE.ConeGeometry(0.025, 0.12 + (k === 1 ? 0.06 : 0), 4), toothMat, false);
        t.rotation.x = Math.PI;
        t.position.set(s * (0.2 - k * 0.022), -0.08, 0.3 + k * 0.15);
        head.add(t);
      }
    }
    // yele/frill
    for (let k = 0; k < 5; k++) {
      const f = mesh(new THREE.ConeGeometry(0.06, 0.35, 4), hornMat);
      f.position.set(0, 0.32 - k * 0.04, -0.15 - k * 0.12);
      f.rotation.x = -1.2;
      head.add(f);
    }
    // alt çene
    const jaw = new THREE.Group();
    jaw.position.set(0, -0.08, -0.05);
    head.add(jaw);
    this.jaw = jaw;
    const jawGeo = bellyShade(zLathe([[0.05, -0.15], [0.28, 0.0], [0.24, 0.4], [0.18, 0.8], [0.1, 1.1], [0.02, 1.18]], 14, 0.42), col.back, col.belly);
    const jawM = mesh(jawGeo, skinMat);
    jawM.position.y = -0.06;
    jaw.add(jawM);
    for (const s of [-1, 1]) for (let k = 0; k < 5; k++) {
      const t = mesh(new THREE.ConeGeometry(0.022, 0.1, 4), toothMat, false);
      t.position.set(s * (0.17 - k * 0.025), 0.03, 0.35 + k * 0.15);
      jaw.add(t);
    }
    // ağız içi parıltı (nefes hazırlığı)
    const mouthGlowMat = new THREE.MeshBasicMaterial({ color: o.breathColor || 0xff6a20, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false });
    const mouthGlow = mesh(new THREE.SphereGeometry(0.25, 12, 10), mouthGlowMat, false);
    mouthGlow.userData.noBake = true;
    mouthGlow.position.set(0, -0.05, 0.75);
    head.add(mouthGlow);
    this.mouthGlow = mouthGlow;
    this.mouth = new THREE.Object3D();
    this.mouth.position.set(0, -0.08, 1.25);
    head.add(this.mouth);

    // ---------------------------------------------------- Kuyruk
    this.tail = [];
    const tailBase = new THREE.Group();
    tailBase.position.set(0, 0.05, -2.05);
    tailBase.rotation.x = 0.12;
    body.add(tailBase);
    parent = tailBase;
    const TS = 12, tl = 0.48;
    for (let i = 0; i < TS; i++) {
      const r0 = 0.4 * (1 - i / (TS + 1)), r1 = 0.4 * (1 - (i + 1) / (TS + 1));
      const g = new THREE.Group();
      g.position.z = i === 0 ? 0 : -tl;
      const geo = bellyShade(zLathe([[r0, 0.06], [r0 * 1.03, -tl * 0.5], [r1, -tl - 0.06]], 12, 0.85), col.back, col.belly, ridgeCol);
      g.add(mesh(geo, skinMat));
      if (i % 2 === 0) {
        const sp = mesh(new THREE.ConeGeometry(0.06 * (1 - i / TS) + 0.02, 0.32 * (1 - i / TS) + 0.08, 4), hornMat);
        sp.position.set(0, r0 * 0.9, -tl * 0.4);
        sp.rotation.x = -2.2;
        g.add(sp);
      }
      parent.add(g);
      parent = g;
      this.tail.push(g);
    }
    // kuyruk ucu bıçağı
    const blade = new THREE.Shape();
    blade.moveTo(0, 0); blade.quadraticCurveTo(0.45, -0.3, 0, -1.0); blade.quadraticCurveTo(-0.45, -0.3, 0, 0);
    const bgeo = new THREE.ExtrudeGeometry(blade, { depth: 0.05, bevelEnabled: false });
    bgeo.rotateX(Math.PI / 2);
    bgeo.translate(0, 0, -tl);
    const bm = mesh(bgeo, hornMat);
    parent.add(bm);
    this.tailTip = new THREE.Object3D();
    this.tailTip.position.z = -tl - 0.6;
    parent.add(this.tailTip);

    // ---------------------------------------------------- Bacaklar
    this.legs = [];
    const mkLeg = (x, y, z, front, s) => {
      const hip = new THREE.Group();
      hip.position.set(x, y, z);
      body.add(hip);
      const thL = front ? 0.85 : 0.95, shL = front ? 0.8 : 0.95;
      const thGeo = bellyShade(new THREE.CylinderGeometry(front ? 0.2 : 0.3, front ? 0.15 : 0.2, thL, 10).translate(0, -thL / 2, 0), col.back, col.belly);
      hip.add(mesh(thGeo, skinMat));
      hip.add(mesh(new THREE.SphereGeometry(front ? 0.22 : 0.32, 10, 8), skinMat));
      const knee = new THREE.Group();
      knee.position.y = -thL;
      hip.add(knee);
      const shGeo = bellyShade(new THREE.CylinderGeometry(front ? 0.14 : 0.18, 0.1, shL, 8).translate(0, -shL / 2, 0), col.back, col.belly);
      knee.add(mesh(shGeo, skinMat));
      const ankle = new THREE.Group();
      ankle.position.y = -shL;
      knee.add(ankle);
      const foot = mesh(new THREE.BoxGeometry(0.32, 0.12, 0.45).translate(0, -0.03, 0.12), skinMat);
      ankle.add(foot);
      for (let k = -1; k <= 1; k++) {
        const claw = mesh(new THREE.ConeGeometry(0.04, 0.2, 5), hornMat);
        claw.rotation.x = Math.PI / 2 + 0.4;
        claw.position.set(k * 0.1, -0.06, 0.38);
        ankle.add(claw);
      }
      const L = { hip, knee, ankle, front, side: s };
      this.legs.push(L);
      return L;
    };
    mkLeg(0.72, -0.25, -1.1, false, 1);
    mkLeg(-0.72, -0.25, -1.1, false, -1);
    if (!o.wyvern) {
      mkLeg(0.65, -0.35, 1.05, true, 1);
      mkLeg(-0.65, -0.35, 1.05, true, -1);
    }

    // ---------------------------------------------------- Kanatlar
    this.wings = [];
    const boneMat = skinMat;
    for (const s of [1, -1]) {
      const sh = new THREE.Group();
      sh.position.set(s * 0.65, 0.55, o.wyvern ? 0.9 : 0.75);
      body.add(sh);
      const humL = 1.7, foreL = 2.3;
      const mkBone = (len, r0, r1) => {
        const g = new THREE.CylinderGeometry(r1, r0, len, 8);
        g.rotateZ(-Math.PI / 2 * s);
        g.translate(s * len / 2, 0, 0);
        return mesh(g, boneMat);
      };
      sh.add(mkBone(humL, 0.16, 0.11));
      const elbow = new THREE.Group();
      elbow.position.x = s * humL;
      sh.add(elbow);
      elbow.add(mesh(new THREE.SphereGeometry(0.13, 8, 6), boneMat));
      elbow.add(mkBone(foreL, 0.11, 0.07));
      const wrist = new THREE.Group();
      wrist.position.x = s * foreL;
      elbow.add(wrist);
      const thumb = mesh(new THREE.ConeGeometry(0.06, 0.35, 5), hornMat);
      thumb.position.set(s * 0.05, 0.1, 0.15);
      thumb.rotation.x = 1.2;
      wrist.add(thumb);
      // parmaklar: wrist yerel uzayında uç noktaları
      const fingerDirs = [[2.7, 0.35], [2.5, -1.05], [2.0, -2.15], [1.15, -2.75]];
      const tips = [];
      for (const [fx, fz] of fingerDirs) {
        const len = Math.hypot(fx, fz);
        const g = new THREE.CylinderGeometry(0.015, 0.06, len, 6);
        g.translate(0, len / 2, 0);
        const m = mesh(g, boneMat);
        // +Y'yi (s*fx, 0, fz) yönüne çevir
        const dir = new THREE.Vector3(s * fx, 0, fz).normalize();
        m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir);
        wrist.add(m);
        const tip = new THREE.Object3D();
        tip.position.set(s * fx, 0, fz);
        wrist.add(tip);
        tips.push(tip);
      }
      // zar noktaları
      const anchorShoulder = new THREE.Object3D(); sh.add(anchorShoulder);
      const anchorElbow = new THREE.Object3D(); elbow.add(anchorElbow);
      const anchorWrist = new THREE.Object3D(); wrist.add(anchorWrist);
      const anchorBack = new THREE.Object3D();
      anchorBack.position.set(s * 0.45, 0.3, o.wyvern ? -1.3 : -1.6);
      body.add(anchorBack);
      // Zar geometrisi: P0 omuz, P1 dirsek, P2 bilek, F1..F4, M1..M3 (fistolar), B sırt
      // indeksler: 0 P0, 1 P1, 2 P2, 3..6 F1..F4, 7..9 M1..M3, 10 B, 11 M4 (F4-B arası)
      const geo = new THREE.BufferGeometry();
      const posArr = new Float32Array(12 * 3);
      geo.setAttribute('position', new THREE.BufferAttribute(posArr, 3));
      const idx = [
        2, 3, 7, 2, 7, 4, 2, 4, 8, 2, 8, 5, 2, 5, 9, 2, 9, 6,
        1, 2, 6, 1, 6, 11, 1, 11, 10, 0, 1, 10,
      ];
      geo.setIndex(idx);
      const mem = new THREE.Mesh(geo, membraneMat);
      mem.castShadow = true;
      mem.userData.noBake = true; // her karede yeniden şekillenir
      mem.frustumCulled = false;
      body.add(mem);
      this.wings.push({ s, sh, elbow, wrist, tips, anchors: [anchorShoulder, anchorElbow, anchorWrist, anchorBack], geo, posArr });
    }

    // ---------------------------------------------------- Durum
    this.p = {
      flap: 0, // 0 = katlı (yerde), 1 = uçuş
      flapSpeed: 1,
      glide: 0, // 1 = kanatlar açık süzülme (çırpma yok)
      jaw: 0,
      neckYaw: 0, neckPitch: 0,
      walk: 0, // 0..1 yürüyüş hızı
      bodyPitch: 0, bodyRoll: 0, bodyY: 0,
      tailSwing: 0,
      legsTuck: 0,
      glow: 0, // ağız parıltısı
    };
    this.t = 0;
    this.flapPhase = 0;
    this.walkPhase = 0;
    this.action = null;
    this.neckState = this.neck.map(() => ({ x: 0, y: 0 }));
    // tüm sabit parçaları tek SkinnedMesh'e birleştir (çizim çağrısı ~120 -> ~6)
    bakeRig(this.root, { key: 'dragon_' + (o.wyvern ? 'w' : 'd') + '_' + (o.hornLen || 1.3) + '_' + JSON.stringify(col) + (o.veins ? 'v' : '') });
    this.materials = [skinMat, membraneMat, hornMat];
    this.eyes = { mat: eyeMat, meshes: [] };
    this._v = new THREE.Vector3();
    this._inv = new THREE.Matrix4();
    if (o.scale) this.root.scale.setScalar(o.scale);
  }

  play(name, opts = {}) {
    if (name === 'idle' || name === 'walk' || name === 'run' || name === 'fly') {
      this.loco = name;
      return;
    }
    this.action = { name, dur: opts.duration || 1, t: 0, hold: !!opts.hold };
  }

  setSpeed() {}

  /** Aksiyon eğrileri: parametre ofsetleri */
  _actionOffsets(a) {
    const p = clamp(a.t / a.dur, 0, 1);
    const bell = Math.sin(p * Math.PI);
    const o = {};
    switch (a.name) {
      case 'bite': {
        const wind = p < 0.45 ? p / 0.45 : 1;
        const strike = p > 0.45 ? Math.sin(clamp((p - 0.45) / 0.35, 0, 1) * Math.PI) : 0;
        o.neckPitch = -0.5 * wind * (1 - strike) + 0.55 * strike;
        o.jaw = p < 0.5 ? wind * 0.9 : 0.9 * (1 - strike);
        o.bodyPitch = -0.1 * wind + 0.15 * strike;
        o.lunge = strike;
        break;
      }
      case 'tail': {
        // gövde dönüşü: AI kök dönüşünü yönetir, burada kuyruk savrulması
        o.tailSwing = Math.sin(p * Math.PI * 2) * 1.4 * bell;
        o.spin = p < 0.2 ? -0.4 * (p / 0.2) : -0.4 + (p - 0.2) / 0.8 * (Math.PI * 2 + 0.4);
        o.bodyRoll = 0.1 * bell;
        break;
      }
      case 'wing': {
        o.flapBoost = bell;
        o.bodyPitch = -0.35 * bell;
        o.neckPitch = -0.3 * bell;
        break;
      }
      case 'roar': {
        o.bodyPitch = -0.45 * bell;
        o.neckPitch = -0.9 * bell;
        o.jaw = bell;
        o.spread = bell;
        break;
      }
      case 'breath': {
        o.jaw = Math.min(1, p * 6) * 0.85;
        o.glow = 1;
        o.neckPitch = 0.15;
        o.bodyPitch = -0.05;
        break;
      }
      case 'charge': {
        o.glow = p;
        o.neckPitch = -0.5 * p;
        o.bodyPitch = -0.2 * p;
        o.jaw = 0.3 * p;
        break;
      }
      case 'stomp': {
        o.bodyPitch = p < 0.5 ? -0.6 * Math.sin(p / 0.5 * Math.PI * 0.5) : -0.6 * (1 - (p - 0.5) / 0.5) * (p < 0.62 ? 1 : 0.2);
        o.bodyY = p < 0.5 ? 0.6 * p : 0.3 * (1 - p);
        o.spread = bell * 0.6;
        break;
      }
      case 'hit': {
        o.bodyRoll = Math.sin(p * Math.PI * 3) * 0.08 * (1 - p);
        o.neckPitch = -0.3 * bell;
        break;
      }
      case 'death': {
        o.death = p;
        break;
      }
      case 'takeoff': {
        o.flapBoost = 1;
        o.bodyPitch = -0.3 * bell;
        break;
      }
      case 'land': {
        o.flapBoost = 1 - p;
        o.bodyPitch = -0.2 * bell;
        break;
      }
      default: break;
    }
    return o;
  }

  update(dt) {
    this.t += dt;
    const P = this.p;
    let off = {};
    if (this.action) {
      this.action.t += dt;
      off = this._actionOffsets(this.action);
      if (this.action.t >= this.action.dur && !this.action.hold) this.action = null;
    }
    const death = off.death || 0;
    const flying = P.flap;
    // ---- gövde
    const b = this.body;
    const breathe = Math.sin(this.t * 1.6) * 0.03;
    b.position.y = this.baseBodyY + breathe + (off.bodyY || 0) + P.bodyY - death * (this.baseBodyY - 0.9);
    b.rotation.x = (P.bodyPitch + (off.bodyPitch || 0)) * (1 - death);
    b.rotation.z = P.bodyRoll + (off.bodyRoll || 0) + death * 0.7;
    b.rotation.y = off.spin || 0;
    b.position.z = (off.lunge || 0) * 0.8;
    // ---- boyun: hedef yaw/pitch'i segmentlere dağıt, gecikmeli
    const nYaw = clamp(P.neckYaw, -1.2, 1.2), nPitch = P.neckPitch + (off.neckPitch || 0);
    for (let i = 0; i < this.neck.length; i++) {
      const s = this.neckState[i];
      const k = 1 - Math.exp(-dt * (8 - i * 0.6));
      const idle = Math.sin(this.t * 1.3 - i * 0.5) * 0.03 * (1 - death);
      s.y = lerp(s.y, nYaw / this.neck.length + idle, k);
      s.x = lerp(s.x, nPitch / this.neck.length + (off.lunge ? -0.06 * off.lunge : 0) + death * 0.12, k);
      this.neck[i].rotation.set(s.x, s.y, 0);
    }
    this.head.rotation.x = 0.7 - (off.lunge || 0) * 0.3 + death * 0.4;
    // ---- çene
    const jaw = clamp(P.jaw + (off.jaw || 0), 0, 1);
    this.jaw.rotation.x = jaw * 0.65 + death * 0.3;
    const glow = clamp(P.glow + (off.glow || 0), 0, 1);
    this.mouthGlow.material.opacity = glow * (0.7 + Math.sin(this.t * 30) * 0.2);
    this.mouthGlow.scale.setScalar(0.6 + glow * 0.8);
    // ---- kuyruk
    const tailAmp = (0.12 + P.walk * 0.1) * (1 - death);
    for (let i = 0; i < this.tail.length; i++) {
      const sw = (P.tailSwing + (off.tailSwing || 0)) * (i < 4 ? 0.12 : 0.06);
      this.tail[i].rotation.y = Math.sin(this.t * 1.5 - i * 0.45) * tailAmp * (0.4 + i * 0.08) + sw;
      this.tail[i].rotation.x = (flying ? -0.02 : 0.035) + death * 0.02;
    }
    // ---- bacaklar
    const walkSpd = P.walk;
    this.walkPhase += dt * (2 + walkSpd * 5) * (walkSpd > 0.02 ? 1 : 0);
    const tuck = Math.max(P.legsTuck, flying);
    for (const L of this.legs) {
      const ph = this.walkPhase + (L.front ? 0 : Math.PI) + (L.side > 0 ? Math.PI : 0);
      const sw = Math.sin(ph) * 0.45 * walkSpd;
      const lift = Math.max(0, Math.cos(ph)) * 0.6 * walkSpd;
      if (L.front) {
        L.hip.rotation.x = lerp(0.3 + sw, -1.0, tuck) - (off.bodyPitch || 0) * 0.5;
        L.knee.rotation.x = lerp(-0.7 - lift, -1.6, tuck);
        L.ankle.rotation.x = lerp(0.4, 1.2, tuck);
      } else {
        L.hip.rotation.x = lerp(-0.4 + sw, 0.9, tuck) - (off.bodyPitch || 0);
        L.knee.rotation.x = lerp(0.9 + lift, 0.6, tuck);
        L.ankle.rotation.x = lerp(-0.5, 0.8, tuck) + (off.bodyPitch || 0) * 0.5;
      }
      L.hip.rotation.z = death * 0.5 * L.side;
    }
    // ---- kanatlar
    const fb = off.flapBoost || 0;
    const flapAmt = clamp(flying + fb, 0, 1.4);
    const glide = clamp(P.glide, 0, 1) * (1 - clamp(fb, 0, 1));
    this.flapPhase += dt * (5.5 * P.flapSpeed + fb * 4) * (flapAmt > 0.01 ? 1 - glide * 0.7 : 0.3);
    const spread = clamp(Math.max(flapAmt, off.spread || 0), 0, 1) * (1 - death * 0.7);
    const amp = flapAmt * (1 - glide * 0.85); // süzülürken kanatlar açık kalır, hafifçe titrer
    for (const W of this.wings) {
      const s = W.s;
      const fs = Math.sin(this.flapPhase);
      const fs2 = Math.sin(this.flapPhase - 0.7);
      // katlı: omuz hafif yukarı/geri, dirsek ve bilek arkaya katlanır
      const flapZ = lerp(0.32 + Math.sin(this.t * 1.2) * 0.04, 0.15 + glide * 0.12 + fs * 0.75 * amp, spread);
      W.sh.rotation.set(0, s * lerp(0.9, 0.15, spread), s * flapZ - death * 0.5 * s);
      W.elbow.rotation.set(0, s * lerp(-2.2, 0.15 - fs2 * 0.25 * amp, spread), s * lerp(-0.2, fs2 * 0.3 * amp, spread));
      W.wrist.rotation.set(0, s * lerp(2.5, 0.1 - fs2 * 0.15 * amp, spread), s * lerp(0.2, fs2 * 0.2 * amp, spread));
    }
    this._updateMembranes();
  }

  _updateMembranes() {
    this.root.updateMatrixWorld(true);
    this._inv.copy(this.body.matrixWorld).invert();
    const v = this._v;
    for (const W of this.wings) {
      const a = W.posArr;
      const put = (i, obj) => {
        obj.getWorldPosition(v).applyMatrix4(this._inv);
        a[i * 3] = v.x; a[i * 3 + 1] = v.y; a[i * 3 + 2] = v.z;
      };
      put(0, W.anchors[0]); put(1, W.anchors[1]); put(2, W.anchors[2]);
      for (let k = 0; k < 4; k++) put(3 + k, W.tips[k]);
      put(10, W.anchors[3]);
      // fistolar (iki parmak ucu arası, bileğe doğru içeri çekik)
      const mid = (dst, i0, i1, pull) => {
        for (let c = 0; c < 3; c++) {
          const m = (a[i0 * 3 + c] + a[i1 * 3 + c]) / 2;
          a[dst * 3 + c] = lerp(m, a[2 * 3 + c], pull);
        }
      };
      mid(7, 3, 4, 0.22); mid(8, 4, 5, 0.22); mid(9, 5, 6, 0.22);
      // F4 - sırt arası
      for (let c = 0; c < 3; c++) a[11 * 3 + c] = lerp((a[6 * 3 + c] + a[10 * 3 + c]) / 2, a[1 * 3 + c], 0.25);
      W.geo.attributes.position.needsUpdate = true;
      W.geo.computeVertexNormals();
      W.geo.computeBoundingSphere();
    }
  }

  /** Dünya koordinatında ağız konumu */
  mouthWorld(out = new THREE.Vector3()) {
    return this.mouth.getWorldPosition(out);
  }
  /** Ağzın baktığı yön */
  mouthDir(out = new THREE.Vector3()) {
    const a = this.mouth.getWorldPosition(new THREE.Vector3());
    const b = this.head.localToWorld(new THREE.Vector3(0, -0.15, 3));
    return out.copy(b).sub(a).normalize();
  }
}

export function createWyvern() {
  return new DragonView({
    wyvern: true, scale: 0.55, hornLen: 0.7,
    colors: { back: 0x3a4a26, belly: 0xa89060, membrane: 0x2a3a1a, horn: 0x2a2418, eye: 0xffe040, ridge: 0x1a2410 },
  });
}
export function createVyrax() {
  return new DragonView({
    scale: 1.15, hornLen: 1.4,
    colors: { back: 0x7a160e, belly: 0xc8904a, membrane: 0x5a0c0a, horn: 0x2a1a12, eye: 0xffc020, ridge: 0x3a0806 },
  });
}
export function createAstragon() {
  return new DragonView({
    scale: 2.6, hornLen: 1.7, veins: true, veinColor: 0xff1020, breathColor: 0xff2040,
    colors: { back: 0x121016, belly: 0x2a2228, membrane: 0x14080c, horn: 0x0a0808, eye: 0xff1010, ridge: 0x050405 },
  });
}
