// Prosedürel dokular (canvas tabanlı). Dış dosya gerektirmez.
// Gerçek dokulara geçmek için ilgili fonksiyonu TextureLoader ile
// public/assets/textures altındaki bir dosyayı yükleyecek şekilde değiştirin.
import * as THREE from 'three';
import { mulberry32 } from './utils.js';

const cache = new Map();

function makeCanvas(w, h) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  return c;
}

// Tekrarlanabilir (tileable) değer gürültüsü
function tileNoise(size, period, seed, octaves = 5) {
  const rng = mulberry32(seed);
  const data = new Float32Array(size * size);
  let amp = 1, total = 0;
  for (let o = 0; o < octaves; o++) {
    const p = period << o;
    const lattice = new Float32Array(p * p);
    for (let i = 0; i < lattice.length; i++) lattice[i] = rng();
    for (let y = 0; y < size; y++) {
      const fy = (y / size) * p, y0 = Math.floor(fy), ty = fy - y0;
      const sy = ty * ty * (3 - 2 * ty);
      for (let x = 0; x < size; x++) {
        const fx = (x / size) * p, x0 = Math.floor(fx), tx = fx - x0;
        const sx = tx * tx * (3 - 2 * tx);
        const a = lattice[(y0 % p) * p + (x0 % p)];
        const b = lattice[(y0 % p) * p + ((x0 + 1) % p)];
        const c = lattice[((y0 + 1) % p) * p + (x0 % p)];
        const d = lattice[((y0 + 1) % p) * p + ((x0 + 1) % p)];
        data[y * size + x] += amp * (a + (b - a) * sx + (c - a) * sy + (a - b - c + d) * sx * sy);
      }
    }
    total += amp; amp *= 0.5;
  }
  for (let i = 0; i < data.length; i++) data[i] /= total;
  return data;
}

function toTexture(canvas, { srgb = true, repeat = 1 } = {}) {
  const t = new THREE.CanvasTexture(canvas);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(repeat, repeat);
  t.anisotropy = 4;
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  t.userData.shared = true;
  return t;
}

/** Yükseklik verisinden normal haritası */
function heightToNormal(h, size, strength = 2) {
  const c = makeCanvas(size, size);
  const ctx = c.getContext('2d');
  const img = ctx.createImageData(size, size);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const l = h[y * size + ((x - 1 + size) % size)], r = h[y * size + ((x + 1) % size)];
      const u = h[((y - 1 + size) % size) * size + x], d = h[((y + 1) % size) * size + x];
      let nx = (l - r) * strength, ny = (u - d) * strength, nz = 1;
      const len = Math.hypot(nx, ny, nz);
      nx /= len; ny /= len; nz /= len;
      const i = (y * size + x) * 4;
      img.data[i] = (nx * 0.5 + 0.5) * 255;
      img.data[i + 1] = (ny * 0.5 + 0.5) * 255;
      img.data[i + 2] = (nz * 0.5 + 0.5) * 255;
      img.data[i + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  return toTexture(c, { srgb: false });
}

function memo(key, fn) {
  if (!cache.has(key)) {
    const v = fn();
    // önbellekteki dokular paylaşılır: bir nesne yok edilirken atılmasınlar
    if (v && v.isTexture) v.userData.shared = true;
    else if (v && typeof v === 'object') for (const k in v) if (v[k] && v[k].isTexture) v[k].userData.shared = true;
    cache.set(key, v);
  }
  return cache.get(key);
}

/** Arazi detay dokusu (gri tonlu, vertex renkleriyle çarpılır) + normal */
export function groundTextures() {
  return memo('ground', () => {
    const size = 256;
    const n = tileNoise(size, 8, 11, 6);
    const n2 = tileNoise(size, 32, 12, 3);
    const c = makeCanvas(size, size);
    const ctx = c.getContext('2d');
    const img = ctx.createImageData(size, size);
    const h = new Float32Array(size * size);
    for (let i = 0; i < size * size; i++) {
      const v = 0.62 + n[i] * 0.38 + (n2[i] - 0.5) * 0.25;
      h[i] = n[i] * 0.7 + n2[i] * 0.3;
      const g = Math.max(0, Math.min(255, v * 235));
      img.data[i * 4] = g; img.data[i * 4 + 1] = g; img.data[i * 4 + 2] = g; img.data[i * 4 + 3] = 255;
    }
    ctx.putImageData(img, 0, 0);
    return { map: toTexture(c), normal: heightToNormal(h, size, 6) };
  });
}

/** Taş tuğla duvar */
export function stoneBrickTextures() {
  return memo('brick', () => {
    const size = 256;
    const rng = mulberry32(77);
    const n = tileNoise(size, 16, 21, 5);
    const c = makeCanvas(size, size);
    const ctx = c.getContext('2d');
    const img = ctx.createImageData(size, size);
    const h = new Float32Array(size * size);
    const rows = 8, bh = size / rows;
    const tints = [];
    for (let r = 0; r < rows; r++) { tints.push([]); for (let k = 0; k < 6; k++) tints[r].push(0.75 + rng() * 0.35); }
    for (let y = 0; y < size; y++) {
      const row = Math.floor(y / bh), ly = y - row * bh;
      const bw = size / 4, off = (row % 2) * bw * 0.5;
      for (let x = 0; x < size; x++) {
        const xx = (x + off) % size, col = Math.floor(xx / bw), lx = xx - col * bw;
        const edge = Math.min(lx, bw - lx, ly, bh - ly);
        const mortar = edge < 2.2;
        const nv = n[y * size + x];
        const t = tints[row][col % 6];
        let v = mortar ? 0.25 + nv * 0.15 : (0.45 + nv * 0.45) * t;
        if (!mortar && edge < 5) v *= 0.85 + edge * 0.03;
        h[y * size + x] = mortar ? 0 : 0.6 + nv * 0.4;
        const i = (y * size + x) * 4;
        img.data[i] = v * 200; img.data[i + 1] = v * 192; img.data[i + 2] = v * 182; img.data[i + 3] = 255;
      }
    }
    ctx.putImageData(img, 0, 0);
    return { map: toTexture(c), normal: heightToNormal(h, size, 5) };
  });
}

/** Zindan zemini taş plakalar */
export function stoneTileTextures() {
  return memo('tiles', () => {
    const size = 256;
    const rng = mulberry32(5);
    const n = tileNoise(size, 8, 31, 6);
    const c = makeCanvas(size, size);
    const ctx = c.getContext('2d');
    const img = ctx.createImageData(size, size);
    const h = new Float32Array(size * size);
    const cells = 4, cw = size / cells;
    const tint = Array.from({ length: 16 }, () => 0.7 + rng() * 0.4);
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        const cx = Math.floor(x / cw), cy = Math.floor(y / cw);
        const lx = x - cx * cw, ly = y - cy * cw;
        const edge = Math.min(lx, cw - lx, ly, cw - ly);
        const nv = n[y * size + x];
        const crack = Math.abs(nv - 0.5) < 0.012 ? 0.5 : 1;
        let v = edge < 2 ? 0.15 : (0.35 + nv * 0.4) * tint[cy * cells + cx] * crack;
        h[y * size + x] = edge < 2 ? 0 : 0.5 + nv * 0.5;
        const i = (y * size + x) * 4;
        img.data[i] = v * 190; img.data[i + 1] = v * 180; img.data[i + 2] = v * 175; img.data[i + 3] = 255;
      }
    }
    ctx.putImageData(img, 0, 0);
    return { map: toTexture(c), normal: heightToNormal(h, size, 4) };
  });
}

/** Ağaç kabuğu */
export function barkTextures() {
  return memo('bark', () => {
    const size = 128;
    const c = makeCanvas(size, size);
    const ctx = c.getContext('2d');
    const img = ctx.createImageData(size, size);
    const n = tileNoise(size, 4, 41, 5);
    const h = new Float32Array(size * size);
    for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
      const nv = n[y * size + x];
      const stripes = 0.5 + 0.5 * Math.sin((x / size) * Math.PI * 2 * 9 + nv * 8);
      const v = 0.3 + stripes * 0.4 + nv * 0.2;
      h[y * size + x] = stripes;
      const i = (y * size + x) * 4;
      img.data[i] = v * 120; img.data[i + 1] = v * 95; img.data[i + 2] = v * 75; img.data[i + 3] = 255;
    }
    ctx.putImageData(img, 0, 0);
    return { map: toTexture(c), normal: heightToNormal(h, size, 3) };
  });
}

/** Ahşap kalas */
export function woodTextures() {
  return memo('wood', () => {
    const size = 128;
    const c = makeCanvas(size, size);
    const ctx = c.getContext('2d');
    const img = ctx.createImageData(size, size);
    const n = tileNoise(size, 4, 51, 5);
    for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
      const plank = Math.floor(y / 32);
      const ly = y % 32;
      const nv = n[y * size + x];
      const grain = 0.5 + 0.5 * Math.sin(x * 0.15 + nv * 12 + plank * 3);
      let v = 0.45 + grain * 0.25 + nv * 0.2;
      if (ly < 1.5) v *= 0.4;
      const i = (y * size + x) * 4;
      img.data[i] = v * 150; img.data[i + 1] = v * 105; img.data[i + 2] = v * 70; img.data[i + 3] = 255;
    }
    ctx.putImageData(img, 0, 0);
    return { map: toTexture(c) };
  });
}

/** Çatı kiremiti */
export function roofTexture() {
  return memo('roof', () => {
    const size = 128;
    const c = makeCanvas(size, size);
    const ctx = c.getContext('2d');
    ctx.fillStyle = '#3a2a26';
    ctx.fillRect(0, 0, size, size);
    const rng = mulberry32(9);
    for (let row = 0; row < 8; row++) {
      for (let col = 0; col < 9; col++) {
        const x = col * 16 - (row % 2) * 8, y = row * 16;
        const s = 0.7 + rng() * 0.5;
        ctx.fillStyle = `rgb(${Math.floor(90 * s)},${Math.floor(52 * s)},${Math.floor(44 * s)})`;
        ctx.beginPath();
        ctx.roundRect(x + 1, y + 1, 14, 15, [0, 0, 7, 7]);
        ctx.fill();
      }
    }
    return toTexture(c);
  });
}

/** Metal (zırh) için hafif çizik dokusu – roughness map */
export function metalRoughness() {
  return memo('metal', () => {
    const size = 128;
    const c = makeCanvas(size, size);
    const ctx = c.getContext('2d');
    const img = ctx.createImageData(size, size);
    const n = tileNoise(size, 8, 61, 4);
    for (let i = 0; i < size * size; i++) {
      const v = 120 + n[i] * 100;
      img.data[i * 4] = v; img.data[i * 4 + 1] = v; img.data[i * 4 + 2] = v; img.data[i * 4 + 3] = 255;
    }
    ctx.putImageData(img, 0, 0);
    ctx.strokeStyle = 'rgba(255,255,255,0.25)';
    const rng = mulberry32(3);
    for (let k = 0; k < 40; k++) {
      ctx.beginPath();
      const x = rng() * size, y = rng() * size;
      ctx.moveTo(x, y);
      ctx.lineTo(x + (rng() - 0.5) * 30, y + (rng() - 0.5) * 6);
      ctx.stroke();
    }
    return toTexture(c, { srgb: false });
  });
}

/** Lav (emissive) */
export function lavaTexture() {
  return memo('lava', () => {
    const size = 256;
    const c = makeCanvas(size, size);
    const ctx = c.getContext('2d');
    const img = ctx.createImageData(size, size);
    const n = tileNoise(size, 6, 71, 6);
    for (let i = 0; i < size * size; i++) {
      const v = n[i];
      const crust = Math.pow(Math.abs(v - 0.5) * 2, 0.7);
      const hot = 1 - crust;
      img.data[i * 4] = Math.min(255, 255 * (0.25 + hot * 1.2));
      img.data[i * 4 + 1] = Math.min(255, 255 * hot * hot * 0.75);
      img.data[i * 4 + 2] = Math.min(255, 255 * Math.pow(hot, 4) * 0.3);
      img.data[i * 4 + 3] = 255;
    }
    ctx.putImageData(img, 0, 0);
    return toTexture(c);
  });
}

/** Ot yaprağı alfa dokusu */
export function grassBladeTexture() {
  return memo('grass', () => {
    const w = 64, h = 128;
    const c = makeCanvas(w, h);
    const ctx = c.getContext('2d');
    ctx.clearRect(0, 0, w, h);
    const rng = mulberry32(8);
    for (let k = 0; k < 7; k++) {
      const x = 8 + rng() * 48, bend = (rng() - 0.5) * 24, hh = 70 + rng() * 55;
      const grad = ctx.createLinearGradient(0, h, 0, h - hh);
      grad.addColorStop(0, '#2b3a1c');
      grad.addColorStop(1, '#a3b86a');
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.moveTo(x - 3, h);
      ctx.quadraticCurveTo(x + bend * 0.3, h - hh * 0.5, x + bend, h - hh);
      ctx.quadraticCurveTo(x + bend * 0.3 + 1, h - hh * 0.5, x + 3, h);
      ctx.fill();
    }
    const t = toTexture(c);
    t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping;
    return t;
  });
}

/** Parlama (radyal) dokusu – sprite ve ışık halkaları için */
export function glowTexture() {
  return memo('glow', () => {
    const s = 128;
    const c = makeCanvas(s, s);
    const ctx = c.getContext('2d');
    const g = ctx.createRadialGradient(s / 2, s / 2, 0, s / 2, s / 2, s / 2);
    g.addColorStop(0, 'rgba(255,255,255,1)');
    g.addColorStop(0.25, 'rgba(255,255,255,0.6)');
    g.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, s, s);
    const t = new THREE.CanvasTexture(c);
    t.userData.shared = true;
    return t;
  });
}

/** Kumaş (pelerin) dokusu */
export function clothTexture() {
  return memo('cloth', () => {
    const size = 128;
    const c = makeCanvas(size, size);
    const ctx = c.getContext('2d');
    const img = ctx.createImageData(size, size);
    const n = tileNoise(size, 8, 81, 4);
    for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
      const weave = ((x + y) % 4 < 2 ? 0.95 : 1.0) * ((x % 2) ? 0.97 : 1);
      const v = (0.75 + n[y * size + x] * 0.25) * weave;
      const i = (y * size + x) * 4;
      img.data[i] = v * 255; img.data[i + 1] = v * 255; img.data[i + 2] = v * 255; img.data[i + 3] = 255;
    }
    ctx.putImageData(img, 0, 0);
    return toTexture(c);
  });
}

/** Ejderha pulları – renk (gri ton, vertex renkleriyle çarpılır) + normal */
export function scaleTextures() {
  return memo('scales', () => {
    const size = 256;
    const rows = 16, cols = 16;
    const cw = size / cols, rh = size / rows;
    const h = new Float32Array(size * size);
    const n = tileNoise(size, 16, 91, 3);
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        let best = 0;
        for (let dr = -1; dr <= 1; dr++) {
          const r = Math.floor(y / rh) + dr;
          const off = (((r % 2) + 2) % 2) * cw * 0.5;
          const c = Math.floor((x - off) / cw);
          for (let dc = -1; dc <= 1; dc++) {
            const cx = (c + dc) * cw + off + cw / 2, cy = r * rh;
            let dx = x - cx, dy = y - cy;
            dx -= Math.round(dx / size) * size; dy -= Math.round(dy / size) * size;
            const d = Math.hypot(dx / (cw * 0.62), dy / (rh * 1.15));
            if (dy > 0 && d < 1) best = Math.max(best, (1 - d) * 0.8 + dy / rh * 0.2);
          }
        }
        h[y * size + x] = best;
      }
    }
    const c = makeCanvas(size, size);
    const ctx = c.getContext('2d');
    const img = ctx.createImageData(size, size);
    for (let i = 0; i < size * size; i++) {
      const v = 0.55 + h[i] * 0.4 + (n[i] - 0.5) * 0.15;
      const g = Math.max(0, Math.min(255, v * 255));
      img.data[i * 4] = g; img.data[i * 4 + 1] = g; img.data[i * 4 + 2] = g; img.data[i * 4 + 3] = 255;
    }
    ctx.putImageData(img, 0, 0);
    return { map: toTexture(c), normal: heightToNormal(h, size, 3.5) };
  });
}

/** Parlayan damar/çatlak dokusu (emissive) */
export function veinTexture() {
  return memo('veins', () => {
    const size = 256;
    const n = tileNoise(size, 6, 101, 5);
    const n2 = tileNoise(size, 12, 102, 4);
    const c = makeCanvas(size, size);
    const ctx = c.getContext('2d');
    const img = ctx.createImageData(size, size);
    for (let i = 0; i < size * size; i++) {
      const a = Math.abs(n[i] - 0.5), b = Math.abs(n2[i] - 0.5);
      const v = Math.max(0, 1 - a * 22) * 0.9 + Math.max(0, 1 - b * 30) * 0.5;
      const g = Math.min(255, v * 255);
      img.data[i * 4] = g; img.data[i * 4 + 1] = g * 0.25; img.data[i * 4 + 2] = g * 0.15; img.data[i * 4 + 3] = 255;
    }
    ctx.putImageData(img, 0, 0);
    return toTexture(c);
  });
}
