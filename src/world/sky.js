// Prosedürel gökyüzü kubbesi: renk geçişi, hareketli fbm bulutlar,
// yıldızlar, ay/güneş parıltısı ve (Astragon yuvası için) şimşek çakması.
import * as THREE from 'three';

const VS = `
varying vec3 vDir;
void main(){
  vDir = normalize(position);
  vec4 p = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  gl_Position = p.xyww;
}`;

const FS = `
uniform vec3 uTop; uniform vec3 uHorizon; uniform vec3 uSun; uniform vec3 uSunDir; uniform vec3 uCloud;
uniform float uTime; uniform float uStars; uniform float uClouds; uniform float uFlash; uniform float uMoon;
varying vec3 vDir;
float hash(vec2 p){ return fract(sin(dot(p, vec2(127.1,311.7))) * 43758.5453); }
float noise(vec2 p){ vec2 i=floor(p), f=fract(p); f=f*f*(3.0-2.0*f);
  return mix(mix(hash(i),hash(i+vec2(1,0)),f.x), mix(hash(i+vec2(0,1)),hash(i+vec2(1,1)),f.x), f.y); }
float fbm(vec2 p){ float s=0.0, a=0.5; for(int i=0;i<5;i++){ s+=a*noise(p); p*=2.03; a*=0.5; } return s; }
void main(){
  vec3 d = normalize(vDir);
  float h = clamp(d.y, -0.2, 1.0);
  vec3 col = mix(uHorizon, uTop, pow(max(h, 0.0), 0.55));
  // ufuk altı koyu
  col = mix(col, uHorizon * 0.35, smoothstep(0.0, -0.2, d.y));
  // güneş / ay parıltısı
  float sd = max(dot(d, normalize(uSunDir)), 0.0);
  col += uSun * (pow(sd, 8.0) * 0.35 + pow(sd, 64.0) * 0.6);
  if (uMoon > 0.5) col += vec3(0.9,0.92,1.0) * smoothstep(0.9985, 0.999, sd) * 1.4;
  // yıldızlar
  if (uStars > 0.0 && d.y > 0.0) {
    vec2 sp = d.xz / (d.y + 0.3) * 90.0;
    float st = step(0.997, hash(floor(sp))) * smoothstep(0.0, 0.3, d.y);
    st *= 0.6 + 0.4 * sin(uTime * 2.0 + hash(floor(sp)) * 40.0);
    col += vec3(st) * uStars;
  }
  // bulutlar
  if (uClouds > 0.0 && d.y > -0.05) {
    vec2 cp = d.xz / (d.y + 0.15) * 1.6 + vec2(uTime * 0.012, uTime * 0.006);
    float c = fbm(cp);
    c = smoothstep(0.45 - uClouds * 0.2, 0.85, c) * uClouds;
    float lit = fbm(cp + normalize(uSunDir).xz * 0.05);
    vec3 cc = mix(uCloud * 0.6, uCloud * 1.3 + uSun * 0.15 * pow(sd, 2.0), lit);
    col = mix(col, cc, c * smoothstep(-0.05, 0.25, d.y));
  }
  col += vec3(0.7, 0.6, 1.0) * uFlash;
  gl_FragColor = vec4(col, 1.0);
}`;

export class Sky {
  constructor() {
    this.uniforms = {
      uTop: { value: new THREE.Color() }, uHorizon: { value: new THREE.Color() }, uSun: { value: new THREE.Color() },
      uSunDir: { value: new THREE.Vector3(0, 1, 0) }, uCloud: { value: new THREE.Color() },
      uTime: { value: 0 }, uStars: { value: 0 }, uClouds: { value: 0 }, uFlash: { value: 0 }, uMoon: { value: 0 },
    };
    const mat = new THREE.ShaderMaterial({ vertexShader: VS, fragmentShader: FS, uniforms: this.uniforms, side: THREE.BackSide, depthWrite: false, fog: false });
    this.mesh = new THREE.Mesh(new THREE.SphereGeometry(900, 32, 16), mat);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = -10;
    this.flash = 0;
    this.lightningTimer = 5;
  }

  apply(a) {
    const u = this.uniforms;
    u.uTop.value.setHex(a.skyTop);
    u.uHorizon.value.setHex(a.skyHorizon);
    u.uSun.value.setHex(a.sun);
    u.uSunDir.value.set(...a.sunDir).normalize();
    u.uCloud.value.setHex(a.cloudColor);
    u.uStars.value = a.stars;
    u.uClouds.value = a.clouds;
    u.uMoon.value = a.moon ? 1 : 0;
    this.lightning = !!a.lightning;
  }

  update(dt, camera, onLightning) {
    this.uniforms.uTime.value += dt;
    this.mesh.position.copy(camera.position);
    if (this.lightning) {
      this.lightningTimer -= dt;
      if (this.lightningTimer <= 0) {
        this.lightningTimer = 3 + Math.random() * 7;
        this.flash = 1;
        onLightning && onLightning();
      }
    }
    this.flash = Math.max(0, this.flash - dt * 3);
    this.uniforms.uFlash.value = this.flash * (Math.random() > 0.3 ? 0.5 : 0.15);
  }
}
