// Dünya-uzayı hasar sayıları ve yazılar (DOM havuzu, kameraya projeksiyon).
import * as THREE from 'three';

const _v = new THREE.Vector3();

export class FloatingText {
  constructor(layer, camera) {
    this.layer = layer;
    this.camera = camera;
    this.pool = [];
    this.active = [];
  }

  spawn(text, pos, style = 'normal') {
    let el = this.pool.pop();
    if (!el) {
      el = document.createElement('div');
      this.layer.appendChild(el);
    }
    el.className = 'dmg ' + style;
    el.textContent = text;
    el.style.display = 'block';
    const life = style === 'crit' ? 1.1 : style === 'alert' ? 0.8 : 0.95;
    this.active.push({
      el, pos: pos.clone(), t: 0, life,
      vx: (Math.random() - 0.5) * 50, vy: -60 - Math.random() * 30, ox: 0, oy: 0,
      scale0: style === 'crit' ? 1.8 : 1.2,
    });
    if (this.active.length > 60) this.recycle(this.active.shift());
  }

  recycle(a) {
    a.el.style.display = 'none';
    this.pool.push(a.el);
  }

  update(dt, w, h) {
    for (let i = this.active.length - 1; i >= 0; i--) {
      const a = this.active[i];
      a.t += dt;
      if (a.t >= a.life) {
        this.recycle(a);
        this.active.splice(i, 1);
        continue;
      }
      _v.copy(a.pos).project(this.camera);
      if (_v.z > 1) { a.el.style.opacity = 0; continue; }
      a.ox += a.vx * dt;
      a.oy += a.vy * dt;
      a.vy += 90 * dt;
      const x = (_v.x * 0.5 + 0.5) * w + a.ox;
      const y = (-_v.y * 0.5 + 0.5) * h + a.oy;
      const p = a.t / a.life;
      const s = p < 0.12 ? a.scale0 - (a.scale0 - 1) * (p / 0.12) : 1;
      a.el.style.transform = `translate(${x}px, ${y}px) translate(-50%, -50%) scale(${s})`;
      a.el.style.left = '0px';
      a.el.style.top = '0px';
      a.el.style.opacity = p > 0.7 ? (1 - p) / 0.3 : 1;
    }
  }

  clear() {
    for (const a of this.active) this.recycle(a);
    this.active.length = 0;
  }
}
