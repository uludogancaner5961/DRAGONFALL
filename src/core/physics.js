// Hafif fizik & çarpışma sistemi.
// - Zemin yüksekliği: analitik arazi fonksiyonu (raycast gerektirmez)
// - Statik engeller: daire (ağaç, kaya, sütun) ve döndürülmüş kutu (duvar, ev)
// - Uzamsal ızgara ile hızlı sorgu
// - Kamera için engel taraması (duvarların arkasına geçmeyi önler)
// Karakterler kapsül (XZ dairesi + yükseklik) olarak modellenir.

export class Physics {
  constructor() {
    this.cell = 8;
    this.reset(() => 0, 100);
  }

  reset(heightFn, halfSize) {
    this.heightFn = heightFn;
    this.half = halfSize;
    this.colliders = [];
    this.grid = new Map();
    this._stamp = 0;
  }

  _key(ix, iz) { return ix * 73856093 ^ iz * 19349663; }

  _insert(c) {
    c._stamp = 0;
    this.colliders.push(c);
    const r = c.bound;
    const x0 = Math.floor((c.x - r) / this.cell), x1 = Math.floor((c.x + r) / this.cell);
    const z0 = Math.floor((c.z - r) / this.cell), z1 = Math.floor((c.z + r) / this.cell);
    for (let ix = x0; ix <= x1; ix++) for (let iz = z0; iz <= z1; iz++) {
      const k = this._key(ix, iz);
      let arr = this.grid.get(k);
      if (!arr) this.grid.set(k, (arr = []));
      arr.push(c);
    }
    return c;
  }

  addCircle(x, z, r, yMin = -100, yMax = 100, tag = 'static') {
    return this._insert({ type: 'circle', x, z, r, yMin, yMax, tag, bound: r });
  }

  /** angle: Three.js rotation.y ile aynı anlam */
  addBox(x, z, hw, hd, angle = 0, yMin = -100, yMax = 100, tag = 'static') {
    return this._insert({
      type: 'box', x, z, hw, hd, c: Math.cos(angle), s: Math.sin(angle), yMin, yMax, tag,
      bound: Math.hypot(hw, hd),
    });
  }

  remove(col) {
    col.disabled = true;
  }

  query(x, z, r, out = []) {
    out.length = 0;
    const stamp = ++this._stamp;
    const x0 = Math.floor((x - r) / this.cell), x1 = Math.floor((x + r) / this.cell);
    const z0 = Math.floor((z - r) / this.cell), z1 = Math.floor((z + r) / this.cell);
    for (let ix = x0; ix <= x1; ix++) for (let iz = z0; iz <= z1; iz++) {
      const arr = this.grid.get(this._key(ix, iz));
      if (!arr) continue;
      for (const c of arr) {
        if (c._stamp === stamp || c.disabled) continue;
        c._stamp = stamp;
        out.push(c);
      }
    }
    return out;
  }

  groundHeight(x, z) {
    return this.heightFn(x, z);
  }

  /**
   * Konumu engellerden dışarı iter. pos: {x,y,z} (değiştirilir).
   * @returns {boolean} çarpışma oldu mu
   */
  resolve(pos, radius, height = 1.8) {
    let hit = false;
    const list = this.query(pos.x, pos.z, radius + 1, this._tmp || (this._tmp = []));
    for (let iter = 0; iter < 2; iter++) {
      for (const c of list) {
        if (pos.y + height < c.yMin || pos.y > c.yMax) continue;
        if (c.type === 'circle') {
          const dx = pos.x - c.x, dz = pos.z - c.z;
          const d2 = dx * dx + dz * dz, rr = c.r + radius;
          if (d2 < rr * rr) {
            const d = Math.sqrt(d2) || 0.0001;
            const push = rr - d;
            pos.x += (dx / d) * push;
            pos.z += (dz / d) * push;
            hit = true;
          }
        } else {
          const dx = pos.x - c.x, dz = pos.z - c.z;
          const lx = dx * c.c - dz * c.s, lz = dx * c.s + dz * c.c;
          const cx = Math.max(-c.hw, Math.min(c.hw, lx));
          const cz = Math.max(-c.hd, Math.min(c.hd, lz));
          let ox = lx - cx, oz = lz - cz;
          const d2 = ox * ox + oz * oz;
          if (d2 < radius * radius) {
            let nx, nz, push;
            if (d2 > 1e-8) {
              const d = Math.sqrt(d2);
              nx = ox / d; nz = oz / d; push = radius - d;
            } else {
              // merkez kutunun içinde: en kısa eksenden çıkar
              const px = c.hw - Math.abs(lx), pz = c.hd - Math.abs(lz);
              if (px < pz) { nx = Math.sign(lx) || 1; nz = 0; push = px + radius; }
              else { nx = 0; nz = Math.sign(lz) || 1; push = pz + radius; }
            }
            // yerel -> dünya
            const wx = nx * c.c + nz * c.s, wz = -nx * c.s + nz * c.c;
            pos.x += wx * push;
            pos.z += wz * push;
            hit = true;
          }
        }
      }
    }
    // dünya sınırı
    const lim = this.half - radius - 1;
    if (pos.x > lim) { pos.x = lim; hit = true; }
    if (pos.x < -lim) { pos.x = -lim; hit = true; }
    if (pos.z > lim) { pos.z = lim; hit = true; }
    if (pos.z < -lim) { pos.z = -lim; hit = true; }
    return hit;
  }

  /** Nokta bir engelin içinde mi? (kamera taraması için) */
  pointBlocked(x, y, z, pad = 0.25) {
    if (y < this.heightFn(x, z) + 0.2) return true;
    const list = this.query(x, z, pad + 0.5, this._tmp2 || (this._tmp2 = []));
    for (const c of list) {
      if (y < c.yMin || y > c.yMax) continue;
      if (c.type === 'circle') {
        const dx = x - c.x, dz = z - c.z, rr = c.r + pad;
        if (dx * dx + dz * dz < rr * rr) return true;
      } else {
        const dx = x - c.x, dz = z - c.z;
        const lx = dx * c.c - dz * c.s, lz = dx * c.s + dz * c.c;
        if (Math.abs(lx) < c.hw + pad && Math.abs(lz) < c.hd + pad) return true;
      }
    }
    return false;
  }

  /** from->to doğrusu üzerinde ilk engelin oranını (0..1) döndürür, yoksa 1 */
  sweep(from, to, step = 0.25) {
    const dx = to.x - from.x, dy = to.y - from.y, dz = to.z - from.z;
    const len = Math.hypot(dx, dy, dz);
    const n = Math.max(1, Math.ceil(len / step));
    for (let i = 1; i <= n; i++) {
      const t = i / n;
      if (this.pointBlocked(from.x + dx * t, from.y + dy * t, from.z + dz * t)) return Math.max(0, (i - 1) / n);
    }
    return 1;
  }

  /** İki nokta arasında görüş hattı (düşman AI için) */
  lineOfSight(a, b) {
    const from = { x: a.x, y: a.y + 1.2, z: a.z }, to = { x: b.x, y: b.y + 1.2, z: b.z };
    return this.sweep(from, to, 0.8) >= 0.999;
  }
}
