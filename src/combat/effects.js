// Görsel efektler: GPU parçacık havuzu, kılıç izi, ışık havuzu, şok dalgaları,
// yıldırım, alan uyarıları (telegraph), ışık sütunları, enerji küreleri.
import * as THREE from 'three';
import { rand, clamp } from '../core/utils.js';

// ---------------------------------------------------------------- Parçacıklar
const PARTICLE_VS = `
attribute float aSize;
attribute float aAlpha;
attribute vec3 aColor;
varying float vAlpha;
varying vec3 vColor;
uniform float uScale;
void main(){
  vAlpha = aAlpha;
  vColor = aColor;
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  gl_PointSize = aSize * uScale / max(0.1, -mv.z);
  gl_Position = projectionMatrix * mv;
}`;
const PARTICLE_FS = `
varying float vAlpha;
varying vec3 vColor;
uniform float uSoft;
void main(){
  vec2 c = gl_PointCoord - 0.5;
  float d = length(c) * 2.0;
  float a = smoothstep(1.0, uSoft, d) * vAlpha;
  if (a < 0.003) discard;
  gl_FragColor = vec4(vColor, a);
}`;

class ParticlePool {
  constructor(max, blending, soft = 0.0) {
    this.max = max;
    this.count = 0;
    this.pos = new Float32Array(max * 3);
    this.vel = new Float32Array(max * 3);
    this.col = new Float32Array(max * 3);
    this.size = new Float32Array(max);
    this.size0 = new Float32Array(max);
    this.alpha = new Float32Array(max);
    this.life = new Float32Array(max);
    this.maxLife = new Float32Array(max);
    this.grav = new Float32Array(max);
    this.drag = new Float32Array(max);
    this.grow = new Float32Array(max);
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
    geo.setAttribute('aColor', new THREE.BufferAttribute(this.col, 3).setUsage(THREE.DynamicDrawUsage));
    geo.setAttribute('aSize', new THREE.BufferAttribute(this.size, 1).setUsage(THREE.DynamicDrawUsage));
    geo.setAttribute('aAlpha', new THREE.BufferAttribute(this.alpha, 1).setUsage(THREE.DynamicDrawUsage));
    geo.setDrawRange(0, 0);
    this.material = new THREE.ShaderMaterial({
      vertexShader: PARTICLE_VS, fragmentShader: PARTICLE_FS,
      uniforms: { uScale: { value: 300 }, uSoft: { value: soft } },
      transparent: true, depthWrite: false, blending,
    });
    this.points = new THREE.Points(geo, this.material);
    this.points.frustumCulled = false;
    this.points.renderOrder = 10;
    this.geo = geo;
  }
  spawn(x, y, z, vx, vy, vz, r, g, b, size, life, grav = 0, drag = 0, grow = 0) {
    if (this.count >= this.max) return;
    const i = this.count++;
    const i3 = i * 3;
    this.pos[i3] = x; this.pos[i3 + 1] = y; this.pos[i3 + 2] = z;
    this.vel[i3] = vx; this.vel[i3 + 1] = vy; this.vel[i3 + 2] = vz;
    this.col[i3] = r; this.col[i3 + 1] = g; this.col[i3 + 2] = b;
    this.size[i] = size; this.size0[i] = size;
    this.alpha[i] = 1;
    this.life[i] = life; this.maxLife[i] = life;
    this.grav[i] = grav; this.drag[i] = drag; this.grow[i] = grow;
  }
  update(dt) {
    let i = 0;
    while (i < this.count) {
      this.life[i] -= dt;
      if (this.life[i] <= 0) {
        // son elemanla yer değiştir
        const last = --this.count;
        if (i !== last) this._copy(last, i);
        continue;
      }
      const i3 = i * 3;
      const dr = Math.max(0, 1 - this.drag[i] * dt);
      this.vel[i3] *= dr; this.vel[i3 + 1] = this.vel[i3 + 1] * dr - this.grav[i] * dt; this.vel[i3 + 2] *= dr;
      this.pos[i3] += this.vel[i3] * dt; this.pos[i3 + 1] += this.vel[i3 + 1] * dt; this.pos[i3 + 2] += this.vel[i3 + 2] * dt;
      const t = this.life[i] / this.maxLife[i];
      this.alpha[i] = Math.min(1, t * 2.5) * Math.min(1, (1 - t) * 12 + 0.2);
      this.size[i] = this.size0[i] * (1 + this.grow[i] * (1 - t));
      i++;
    }
    this.geo.setDrawRange(0, this.count);
    // yalnızca kullanılan kısmı GPU'ya yükle
    const a = this.geo.attributes;
    const n = Math.max(1, this.count);
    for (const [attr, size] of [[a.position, 3], [a.aColor, 3], [a.aSize, 1], [a.aAlpha, 1]]) {
      attr.clearUpdateRanges();
      attr.addUpdateRange(0, n * size);
      attr.needsUpdate = true;
    }
  }
  _copy(src, dst) {
    const s3 = src * 3, d3 = dst * 3;
    for (let k = 0; k < 3; k++) {
      this.pos[d3 + k] = this.pos[s3 + k]; this.vel[d3 + k] = this.vel[s3 + k]; this.col[d3 + k] = this.col[s3 + k];
    }
    this.size[dst] = this.size[src]; this.size0[dst] = this.size0[src]; this.alpha[dst] = this.alpha[src];
    this.life[dst] = this.life[src]; this.maxLife[dst] = this.maxLife[src];
    this.grav[dst] = this.grav[src]; this.drag[dst] = this.drag[src]; this.grow[dst] = this.grow[src];
  }
  clear() {
    this.count = 0;
    this.geo.setDrawRange(0, 0);
  }
}

// ---------------------------------------------------------------- Kılıç izi
const TRAIL_VS = `
attribute float aAge;
varying float vAge;
varying float vEdge;
attribute float aEdge;
void main(){ vAge = aAge; vEdge = aEdge; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`;
const TRAIL_FS = `
uniform vec3 uColor;
varying float vAge;
varying float vEdge;
void main(){
  float a = (1.0 - vAge) * (0.25 + 0.75 * vEdge);
  a *= a;
  if (a < 0.01) discard;
  gl_FragColor = vec4(uColor * (1.0 + vEdge * 1.5), a);
}`;

export class SwordTrail {
  constructor(scene, segments = 24) {
    this.n = segments;
    this.samples = [];
    const geo = new THREE.BufferGeometry();
    this.positions = new Float32Array(segments * 2 * 3);
    this.ages = new Float32Array(segments * 2);
    this.edges = new Float32Array(segments * 2);
    for (let i = 0; i < segments; i++) { this.edges[i * 2] = 0; this.edges[i * 2 + 1] = 1; }
    const idx = [];
    for (let i = 0; i < segments - 1; i++) {
      const a = i * 2, b = a + 1, c = a + 2, d = a + 3;
      idx.push(a, b, c, b, d, c);
    }
    geo.setIndex(idx);
    geo.setAttribute('position', new THREE.BufferAttribute(this.positions, 3).setUsage(THREE.DynamicDrawUsage));
    geo.setAttribute('aAge', new THREE.BufferAttribute(this.ages, 1).setUsage(THREE.DynamicDrawUsage));
    geo.setAttribute('aEdge', new THREE.BufferAttribute(this.edges, 1));
    this.material = new THREE.ShaderMaterial({
      vertexShader: TRAIL_VS, fragmentShader: TRAIL_FS,
      uniforms: { uColor: { value: new THREE.Color(0x9fc8ff) } },
      transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending,
    });
    this.mesh = new THREE.Mesh(geo, this.material);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 11;
    this.geo = geo;
    this.active = false;
    this.life = 0.18;
    scene.add(this.mesh);
    this._a = new THREE.Vector3();
    this._b = new THREE.Vector3();
  }
  update(dt, baseObj, tipObj, emitting, color) {
    const now = performance.now() / 1000;
    if (color) this.material.uniforms.uColor.value.copy(color);
    if (emitting && baseObj && tipObj) {
      baseObj.getWorldPosition(this._a);
      tipObj.getWorldPosition(this._b);
      const last = this.samples[0];
      if (last) {
        // aradaki boşluğu doldur (hızlı salınımlarda pürüzsüz yay)
        const steps = 2;
        for (let s = 1; s < steps; s++) {
          const t = s / steps;
          this.samples.unshift({
            a: last.a.clone().lerp(this._a, t), b: last.b.clone().lerp(this._b, t), t: now,
          });
        }
      }
      this.samples.unshift({ a: this._a.clone(), b: this._b.clone(), t: now });
    }
    while (this.samples.length > this.n) this.samples.pop();
    while (this.samples.length && now - this.samples[this.samples.length - 1].t > this.life) this.samples.pop();
    const m = this.samples.length;
    this.mesh.visible = m > 1;
    if (m < 2) return;
    for (let i = 0; i < this.n; i++) {
      const s = this.samples[Math.min(i, m - 1)];
      const age = clamp((now - s.t) / this.life, 0, 1);
      const i6 = i * 6;
      this.positions[i6] = s.a.x; this.positions[i6 + 1] = s.a.y; this.positions[i6 + 2] = s.a.z;
      this.positions[i6 + 3] = s.b.x; this.positions[i6 + 4] = s.b.y; this.positions[i6 + 5] = s.b.z;
      this.ages[i * 2] = i >= m ? 1 : age;
      this.ages[i * 2 + 1] = i >= m ? 1 : age;
    }
    this.geo.attributes.position.needsUpdate = true;
    this.geo.attributes.aAge.needsUpdate = true;
  }
  clear() {
    this.samples.length = 0;
    this.mesh.visible = false;
  }
}

// ---------------------------------------------------------------- Ana efekt yöneticisi
export class Effects {
  constructor(scene, quality = 1) {
    this.scene = scene;
    this.quality = quality;
    this.add = new ParticlePool(4000, THREE.AdditiveBlending, 0.0);
    this.alpha = new ParticlePool(1500, THREE.NormalBlending, 0.35);
    scene.add(this.add.points);
    scene.add(this.alpha.points);
    this.trails = [];
    this.timed = []; // {obj, t, dur, update(p), onEnd}
    // Işık havuzu: sabit sayıda ışık (shader yeniden derlemesini önler)
    this.lights = [];
    for (let i = 0; i < 4; i++) {
      const l = new THREE.PointLight(0xffffff, 0, 12, 2);
      l.userData = { t: 0, dur: 0, peak: 0 };
      scene.add(l);
      this.lights.push(l);
    }
    this.ringGeo = new THREE.RingGeometry(0.85, 1, 48);
    this.ringGeo.rotateX(-Math.PI / 2);
    this.discGeo = new THREE.CircleGeometry(1, 48);
    this.discGeo.rotateX(-Math.PI / 2);
    this.cylGeo = new THREE.CylinderGeometry(1, 1, 1, 24, 1, true);
    this.cylGeo.translate(0, 0.5, 0);
    this.sphereGeo = new THREE.SphereGeometry(1, 20, 14);
    this._v = new THREE.Vector3();
  }

  setQuality(q, lights = 4) {
    this.quality = q;
    // görünmez ışıklar shader'da hesaplanmaz (zayıf GPU'larda büyük kazanç)
    this.lights.forEach((l, i) => { l.visible = i < lights; if (!l.visible) l.intensity = 0; });
  }

  /** Tüm sahne-bağımlı efektleri temizler (bölge değişiminde) */
  reset(scene) {
    this.scene = scene;
    this.add.clear();
    this.alpha.clear();
    scene.add(this.add.points);
    scene.add(this.alpha.points);
    for (const l of this.lights) { l.intensity = 0; scene.add(l); }
    for (const t of this.timed) t.obj && t.obj.parent && t.obj.parent.remove(t.obj);
    this.timed.length = 0;
    for (const tr of this.trails) { tr.clear(); scene.add(tr.mesh); }
  }

  createTrail() {
    const t = new SwordTrail(this.scene);
    this.trails.push(t);
    return t;
  }
  removeTrail(t) {
    const i = this.trails.indexOf(t);
    if (i >= 0) this.trails.splice(i, 1);
    t.mesh.parent?.remove(t.mesh);
    t.mesh.geometry.dispose();
  }

  // -------------------------------------------------------------- Işık
  flash(pos, color = 0xffaa55, intensity = 30, dur = 0.25, range = 12) {
    let best = null;
    for (const l of this.lights) if (l.visible && (!best || l.intensity < best.intensity)) best = l;
    if (!best) return null;
    best.position.copy(pos);
    best.color.setHex(color);
    best.distance = range;
    best.userData.t = 0; best.userData.dur = dur; best.userData.peak = intensity;
    best.intensity = intensity;
    return best;
  }

  // -------------------------------------------------------------- Parçacık kalıpları
  n(count) {
    return Math.max(1, Math.round(count * this.quality));
  }

  sparks(pos, color = 0xffd08a, count = 18, speed = 8) {
    const c = new THREE.Color(color);
    for (let i = 0; i < this.n(count); i++) {
      const th = Math.random() * Math.PI * 2, ph = Math.random() * Math.PI - Math.PI / 2;
      const s = speed * rand(0.4, 1);
      this.add.spawn(pos.x, pos.y, pos.z, Math.cos(th) * Math.cos(ph) * s, Math.sin(ph) * s + 2, Math.sin(th) * Math.cos(ph) * s,
        c.r * 1.6, c.g * 1.6, c.b * 1.6, rand(0.06, 0.13), rand(0.2, 0.45), 14, 1.5);
    }
  }

  blood(pos, color = 0x8a0f12, count = 12) {
    const c = new THREE.Color(color);
    for (let i = 0; i < this.n(count); i++) {
      this.alpha.spawn(pos.x, pos.y, pos.z, rand(-3, 3), rand(1, 4), rand(-3, 3), c.r, c.g, c.b, rand(0.08, 0.18), rand(0.3, 0.6), 12, 1);
    }
  }

  impact(pos, color = 0xffffff, scale = 1) {
    this.sparks(pos, color, 16 * scale, 7 * scale);
    const c = new THREE.Color(color);
    this.add.spawn(pos.x, pos.y, pos.z, 0, 0, 0, c.r * 1.6, c.g * 1.6, c.b * 1.6, 1.0 * scale, 0.1, 0, 0, 1.2);
    this.flash(pos, color, 12 * scale, 0.15, 8);
  }

  fire(pos, count = 6, spread = 0.3, up = 2.5, size = 0.5) {
    for (let i = 0; i < this.n(count); i++) {
      const h = Math.random();
      this.add.spawn(pos.x + rand(-spread, spread), pos.y + rand(-spread, spread) * 0.5, pos.z + rand(-spread, spread),
        rand(-0.4, 0.4), up * rand(0.6, 1.2), rand(-0.4, 0.4),
        1.5, 0.45 + h * 0.45, 0.1, size * rand(0.6, 1.2), rand(0.4, 0.8), -1.5, 1.2, 0.5);
    }
  }

  smoke(pos, count = 4, color = 0x2a2522, size = 1.2, up = 1.2) {
    const c = new THREE.Color(color);
    for (let i = 0; i < this.n(count); i++) {
      this.alpha.spawn(pos.x + rand(-0.4, 0.4), pos.y, pos.z + rand(-0.4, 0.4), rand(-0.3, 0.3), up * rand(0.5, 1.2), rand(-0.3, 0.3),
        c.r, c.g, c.b, size * rand(0.7, 1.3), rand(1.2, 2.2), -0.2, 0.5, 1.8);
    }
  }

  magic(pos, color = 0x8a5cff, count = 20, speed = 3, size = 0.25, life = 0.8, up = 1) {
    const c = new THREE.Color(color);
    for (let i = 0; i < this.n(count); i++) {
      const th = Math.random() * Math.PI * 2;
      const s = speed * rand(0.3, 1);
      this.add.spawn(pos.x, pos.y, pos.z, Math.cos(th) * s, rand(0, up * 2), Math.sin(th) * s,
        c.r * 1.4, c.g * 1.4, c.b * 1.4, size * rand(0.5, 1.2), life * rand(0.6, 1.2), -0.5, 1.5, 0.3);
    }
  }

  darkSmoke(pos, count = 8, size = 1.0) {
    for (let i = 0; i < this.n(count); i++) {
      this.alpha.spawn(pos.x + rand(-0.6, 0.6), pos.y + rand(0, 1), pos.z + rand(-0.6, 0.6), rand(-0.5, 0.5), rand(0.8, 2.2), rand(-0.5, 0.5),
        0.012, 0.006, 0.024, size * rand(0.7, 1.4), rand(0.8, 1.6), -0.3, 0.8, 1.5);
    }
  }

  debris(pos, count = 14, color = 0x3a3430, speed = 7) {
    const c = new THREE.Color(color);
    for (let i = 0; i < this.n(count); i++) {
      const th = Math.random() * Math.PI * 2;
      const s = speed * rand(0.3, 1);
      this.alpha.spawn(pos.x, pos.y + 0.2, pos.z, Math.cos(th) * s, rand(3, 8), Math.sin(th) * s,
        c.r, c.g, c.b, rand(0.12, 0.3), rand(0.7, 1.2), 18, 0.5);
    }
    this.smoke(pos, Math.ceil(count / 3), 0x4a4440, 1.6, 0.8);
  }

  /** Halka şok dalgası */
  // linear: sabit hızla genişleyen, sona kadar görünür halka (kaçınılması gereken dalgalar için)
  shockwave(pos, color = 0xffc070, radius = 5, dur = 0.5, y = 0.08, linear = false) {
    const mat = new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.9, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide });
    const m = new THREE.Mesh(this.ringGeo, mat);
    m.position.set(pos.x, pos.y + y, pos.z);
    m.renderOrder = 9;
    this.scene.add(m);
    this.timed.push({
      obj: m, t: 0, dur,
      update: (p) => {
        const s = 0.3 + radius * (linear ? p : 1 - Math.pow(1 - p, 3));
        m.scale.set(s, 1, s);
        mat.opacity = 0.9 * (linear ? 1 - p * p : 1 - p);
      },
    });
  }

  /** Yerde parlayan disk (patlama) */
  groundBurst(pos, color, radius, dur = 0.4) {
    const mat = new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.8, blending: THREE.AdditiveBlending, depthWrite: false });
    const m = new THREE.Mesh(this.discGeo, mat);
    m.position.set(pos.x, pos.y + 0.06, pos.z);
    this.scene.add(m);
    this.timed.push({
      obj: m, t: 0, dur,
      update: (p) => { m.scale.setScalar(radius * (0.4 + p * 0.6)); mat.opacity = 0.8 * (1 - p); },
    });
  }

  /** Genişleyen enerji küresi */
  sphereBurst(pos, color, radius, dur = 0.5) {
    const mat = new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.6, blending: THREE.AdditiveBlending, depthWrite: false });
    const m = new THREE.Mesh(this.sphereGeo, mat);
    m.position.copy(pos);
    this.scene.add(m);
    this.timed.push({
      obj: m, t: 0, dur,
      update: (p) => { m.scale.setScalar(radius * (0.2 + 0.8 * Math.sqrt(p))); mat.opacity = 0.6 * (1 - p); },
    });
  }

  /** Işık sütunu (level up, gölge çıkarımı, yetenek) */
  pillar(pos, color, radius = 1.2, height = 8, dur = 1.5) {
    const mat = new THREE.ShaderMaterial({
      uniforms: { uColor: { value: new THREE.Color(color) }, uOp: { value: 1 }, uTime: { value: 0 } },
      vertexShader: `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.0);} `,
      fragmentShader: `uniform vec3 uColor; uniform float uOp; uniform float uTime; varying vec2 vUv;
        void main(){ float a = pow(1.0 - vUv.y, 1.5) * uOp; a *= 0.6 + 0.4 * sin(vUv.x * 40.0 + uTime * 8.0 - vUv.y * 10.0);
        gl_FragColor = vec4(uColor * 2.0, a); }`,
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
    });
    const m = new THREE.Mesh(this.cylGeo, mat);
    m.position.copy(pos);
    this.scene.add(m);
    this.timed.push({
      obj: m, t: 0, dur,
      update: (p, dt) => {
        mat.uniforms.uTime.value += dt;
        const grow = Math.min(1, p * 5);
        m.scale.set(radius * (0.3 + 0.7 * grow), height * grow, radius * (0.3 + 0.7 * grow));
        mat.uniforms.uOp.value = p < 0.7 ? 1 : 1 - (p - 0.7) / 0.3;
      },
    });
  }

  /** Yıldırım: gökten yere tırtıklı ışık tüpü + dallar */
  lightning(from, to, color = 0x9fd8ff, dur = 0.35, width = 0.07) {
    const group = new THREE.Group();
    const mat = new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 1, blending: THREE.AdditiveBlending, depthWrite: false });
    const core = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 1, blending: THREE.AdditiveBlending, depthWrite: false });
    const makeBolt = (a, b, segs, jag, w) => {
      const pts = [a.clone()];
      for (let i = 1; i < segs; i++) {
        const t = i / segs;
        const p = a.clone().lerp(b, t);
        p.x += rand(-jag, jag); p.y += rand(-jag, jag) * 0.4; p.z += rand(-jag, jag);
        pts.push(p);
      }
      pts.push(b.clone());
      const path = new THREE.CurvePath();
      for (let i = 0; i < pts.length - 1; i++) path.add(new THREE.LineCurve3(pts[i], pts[i + 1]));
      const g1 = new THREE.TubeGeometry(path, segs * 2, w * 2.5, 5, false);
      const g2 = new THREE.TubeGeometry(path, segs * 2, w, 5, false);
      group.add(new THREE.Mesh(g1, mat));
      group.add(new THREE.Mesh(g2, core));
      return pts;
    };
    const len = from.distanceTo(to);
    const pts = makeBolt(from, to, Math.max(6, Math.floor(len / 1.2)), len * 0.06, width);
    for (let k = 0; k < 3; k++) {
      const s = pts[Math.floor(rand(1, pts.length - 2))];
      const end = s.clone().add(new THREE.Vector3(rand(-3, 3), rand(-4, -1), rand(-3, 3)));
      makeBolt(s, end, 4, 0.5, width * 0.5);
    }
    this.scene.add(group);
    this.flash(to.clone().setY(to.y + 2), color, 60, dur, 25);
    this.timed.push({
      obj: group, t: 0, dur,
      update: (p) => {
        const flick = Math.random() > 0.3 ? 1 : 0.3;
        mat.opacity = (1 - p) * flick; core.opacity = (1 - p) * flick;
      },
      onEnd: () => { group.traverse((o) => o.geometry && o.geometry.dispose()); mat.dispose(); core.dispose(); },
    });
  }

  /**
   * Yerde alan uyarısı (boss saldırıları için okunabilirlik).
   * shape: 'circle' | 'cone' | 'rect'
   */
  telegraph({ pos, radius = 4, dur = 1, color = 0xff2a2a, shape = 'circle', angle = 0, arc = Math.PI / 3, length = 10, width = 3 }) {
    let geo;
    if (shape === 'cone') {
      geo = new THREE.CircleGeometry(length, 32, -Math.PI / 2 - arc / 2, arc);
      geo.rotateX(-Math.PI / 2);
    } else if (shape === 'rect') {
      geo = new THREE.PlaneGeometry(width, length);
      geo.rotateX(-Math.PI / 2);
      geo.translate(0, 0, length / 2);
    } else {
      geo = this.discGeo;
    }
    const mat = new THREE.ShaderMaterial({
      uniforms: { uColor: { value: new THREE.Color(color) }, uP: { value: 0 } },
      vertexShader: `varying vec3 vP; void main(){ vP = position; gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.0);} `,
      fragmentShader: `uniform vec3 uColor; uniform float uP; varying vec3 vP;
        void main(){ float r = length(vP.xz);
          gl_FragColor = vec4(uColor * 1.4, 0.18 + 0.25 * uP + 0.2 * step(0.97, fract(r * 0.6 - uP * 2.0))); }`,
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
    });
    const m = new THREE.Mesh(geo, mat);
    m.position.set(pos.x, pos.y + 0.1, pos.z);
    if (shape === 'circle') m.scale.setScalar(radius);
    // koni ve dikdörtgen yerel +Z yönünde açılır; angle = dünya yönü (atan2(x,z))
    m.rotation.y = angle;
    m.renderOrder = 8;
    this.scene.add(m);
    this.timed.push({
      obj: m, t: 0, dur,
      update: (p) => { mat.uniforms.uP.value = p; },
      onEnd: () => { if (geo !== this.discGeo) geo.dispose(); },
    });
    return m;
  }

  /** Zamanlı genel efekt kaydı */
  addTimed(obj, dur, update, onEnd) {
    if (obj) this.scene.add(obj);
    this.timed.push({ obj, t: 0, dur, update, onEnd });
  }

  update(dt) {
    this.add.update(dt);
    this.alpha.update(dt);
    for (const l of this.lights) {
      const u = l.userData;
      if (u.dur > 0) {
        u.t += dt;
        const p = u.t / u.dur;
        l.intensity = p >= 1 ? 0 : u.peak * (1 - p) * (1 - p);
        if (p >= 1) u.dur = 0;
      }
    }
    for (let i = this.timed.length - 1; i >= 0; i--) {
      const t = this.timed[i];
      t.t += dt;
      const p = Math.min(1, t.t / t.dur);
      t.update && t.update(p, dt);
      if (p >= 1) {
        if (t.obj) {
          t.obj.parent && t.obj.parent.remove(t.obj);
          if (t.obj.material && !t.obj.material.userData?.shared) t.obj.material.dispose?.();
        }
        t.onEnd && t.onEnd();
        this.timed.splice(i, 1);
      }
    }
  }
}
