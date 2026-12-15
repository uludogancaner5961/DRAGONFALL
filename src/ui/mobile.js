// Mobil dokunmatik kontroller: sol sanal joystick, sağda kamera sürükleme
// ve saldırı/yetenek düğmeleri.
export class MobileControls {
  constructor(game) {
    this.game = game;
    this.input = game.input;
    this.root = document.getElementById('mobile-controls');
    this.enabled = this.input.isTouch;
    if (this.enabled) document.body.classList.add('touch');
    this.joy = { id: null, cx: 0, cy: 0 };
    this.look = { id: null, x: 0, y: 0 };
    this.knob = document.getElementById('joy-knob');
    this.base = document.getElementById('joy-base');
    this.bind();
  }

  show(v) {
    this.root.classList.toggle('hidden', !(v && this.enabled));
  }

  bind() {
    const jz = document.getElementById('joy-zone');
    const lz = document.getElementById('look-zone');
    const inp = this.input;
    jz.addEventListener('touchstart', (e) => {
      const t = e.changedTouches[0];
      this.joy.id = t.identifier;
      const r = this.base.getBoundingClientRect();
      this.joy.cx = r.left + r.width / 2;
      this.joy.cy = r.top + r.height / 2;
      inp.virtual.active = true;
      this.moveJoy(t);
      e.preventDefault();
    }, { passive: false });
    jz.addEventListener('touchmove', (e) => {
      for (const t of e.changedTouches) if (t.identifier === this.joy.id) this.moveJoy(t);
      e.preventDefault();
    }, { passive: false });
    const endJoy = (e) => {
      for (const t of e.changedTouches) if (t.identifier === this.joy.id) {
        this.joy.id = null;
        inp.virtual.move.x = inp.virtual.move.y = 0;
        this.knob.style.transform = '';
      }
    };
    jz.addEventListener('touchend', endJoy);
    jz.addEventListener('touchcancel', endJoy);

    lz.addEventListener('touchstart', (e) => {
      const t = e.changedTouches[0];
      this.look.id = t.identifier; this.look.x = t.clientX; this.look.y = t.clientY;
      e.preventDefault();
    }, { passive: false });
    lz.addEventListener('touchmove', (e) => {
      for (const t of e.changedTouches) if (t.identifier === this.look.id) {
        inp.look.x += (t.clientX - this.look.x) * 1.6;
        inp.look.y += (t.clientY - this.look.y) * 1.6;
        this.look.x = t.clientX; this.look.y = t.clientY;
      }
      e.preventDefault();
    }, { passive: false });
    lz.addEventListener('touchend', (e) => { for (const t of e.changedTouches) if (t.identifier === this.look.id) this.look.id = null; });

    document.querySelectorAll('#mobile-buttons .mb').forEach((b) => {
      const act = b.dataset.act;
      b.addEventListener('touchstart', (e) => { inp.virtualPress(act); b.classList.add('on'); e.preventDefault(); e.stopPropagation(); }, { passive: false });
      const up = (e) => { inp.virtualRelease(act); b.classList.remove('on'); e.preventDefault(); };
      b.addEventListener('touchend', up, { passive: false });
      b.addEventListener('touchcancel', up, { passive: false });
      if (b.classList.contains('sk')) b.insertAdjacentHTML('afterbegin', '<span class="mcd"></span>');
    });
  }

  moveJoy(t) {
    const R = 55;
    let dx = t.clientX - this.joy.cx, dy = t.clientY - this.joy.cy;
    const l = Math.hypot(dx, dy);
    if (l > R) { dx = (dx / l) * R; dy = (dy / l) * R; }
    this.knob.style.transform = `translate(${dx}px, ${dy}px)`;
    this.input.virtual.move.x = dx / R;
    this.input.virtual.move.y = -dy / R;
  }
}
