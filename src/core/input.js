// Girdi yöneticisi: klavye, fare (pointer lock), dokunmatik sanal kontroller.
// Oyun kodu yalnızca "aksiyon" isimlerini sorgular (attack, jump, skill1 ...).

const KEY_ACTIONS = {
  KeyW: 'forward', KeyS: 'back', KeyA: 'left', KeyD: 'right',
  ArrowUp: 'camUp', ArrowDown: 'camDown', ArrowLeft: 'camLeft', ArrowRight: 'camRight',
  Space: 'jump', ShiftLeft: 'dodge', ShiftRight: 'dodge',
  KeyQ: 'skill1', KeyE: 'skill2', KeyR: 'skill3', KeyF: 'interact',
  KeyI: 'inventory', KeyC: 'character', KeyK: 'skills', KeyJ: 'quests', KeyG: 'shadows', KeyM: 'map',
  Escape: 'menu', KeyT: 'lock', Tab: 'lock', Digit1: 'potionHp', Digit2: 'potionMp',
  ControlLeft: 'walk', ControlRight: 'walk', KeyV: 'walk',
};

export class Input {
  constructor(canvas) {
    this.canvas = canvas;
    this.down = new Set();
    this.pressedSet = new Set();
    this.look = { x: 0, y: 0 };
    this.wheel = 0;
    this.locked = false;
    this.lockSupported = 'pointerLockElement' in document;
    this.lockFailed = false;
    this.enabled = true; // oyun içi kontroller (paneller açıkken false)
    this.virtual = { move: { x: 0, y: 0 }, active: false };
    this.isTouch = matchMedia('(pointer: coarse)').matches || 'ontouchstart' in window;
    this.onLockLost = null;
    this._bind();
  }

  _bind() {
    window.addEventListener('keydown', (e) => {
      const a = KEY_ACTIONS[e.code];
      if (e.code === 'Tab' || e.code === 'Space' || (e.ctrlKey && e.code === 'KeyW')) e.preventDefault();
      if (!a) return;
      if (e.target && (e.target.tagName === 'INPUT' || e.target.tagName === 'SELECT')) return;
      if (!this.down.has(a)) this.pressedSet.add(a);
      this.down.add(a);
    });
    window.addEventListener('keyup', (e) => {
      const a = KEY_ACTIONS[e.code];
      if (a) this.down.delete(a);
    });
    window.addEventListener('blur', () => this.down.clear());

    this.canvas.addEventListener('mousedown', (e) => {
      if (!this.enabled) return;
      if (this.lockSupported && !this.locked && !this.isTouch) {
        const firstTry = !this.lockFailed;
        this.requestLock();
        if (firstTry) return; // ilk tık yalnızca kilitler (kilit desteklenmiyorsa saldırır)
      }
      if (e.button === 0) this._press('attack');
      if (e.button === 2) this._press('heavy');
      if (e.button === 1) { this._press('lock'); e.preventDefault(); }
    });
    window.addEventListener('mouseup', (e) => {
      if (e.button === 0) this.down.delete('attack');
      if (e.button === 2) this.down.delete('heavy');
    });
    this.canvas.addEventListener('contextmenu', (e) => e.preventDefault());
    window.addEventListener('mousemove', (e) => {
      if (!this.enabled) return;
      // Pointer lock varsa ham hareket; yoksa (iframe vb.) tuval üzerinde hareket kamerayı döndürür.
      if (this.locked || (this.lockFailed && e.target === this.canvas)) {
        this.look.x += e.movementX || 0;
        this.look.y += e.movementY || 0;
      }
    });
    this.canvas.addEventListener('wheel', (e) => {
      this.wheel += Math.sign(e.deltaY);
      e.preventDefault();
    }, { passive: false });

    document.addEventListener('pointerlockchange', () => {
      const was = this.locked;
      this.locked = document.pointerLockElement === this.canvas;
      if (this.locked) this.lockFailed = false;
      if (was && !this.locked && this.onLockLost) this.onLockLost();
    });
    document.addEventListener('pointerlockerror', () => {
      this.lockFailed = true;
    });
  }

  requestLock() {
    if (!this.lockSupported || this.isTouch) return;
    try {
      const p = this.canvas.requestPointerLock();
      if (p && p.catch) p.catch(() => { this.lockFailed = true; });
    } catch {
      this.lockFailed = true;
    }
  }
  exitLock() {
    if (document.pointerLockElement) document.exitPointerLock();
  }

  _press(a) {
    this.pressedSet.add(a);
    this.down.add(a);
  }
  /** Sanal (mobil) düğme */
  virtualPress(a) { this._press(a); }
  virtualRelease(a) { this.down.delete(a); }

  isDown(a) { return this.down.has(a); }
  pressed(a) { return this.pressedSet.has(a); }

  /** Hareket vektörü: x = sağ(+)/sol(-), y = ileri(+)/geri(-) */
  moveVector() {
    if (this.virtual.active) return { x: this.virtual.move.x, y: this.virtual.move.y, analog: true };
    let x = 0, y = 0;
    if (this.down.has('forward')) y += 1;
    if (this.down.has('back')) y -= 1;
    if (this.down.has('right')) x += 1;
    if (this.down.has('left')) x -= 1;
    const l = Math.hypot(x, y);
    if (l > 1) { x /= l; y /= l; }
    return { x, y, analog: false };
  }

  consumeLook() {
    const l = { x: this.look.x, y: this.look.y };
    this.look.x = 0; this.look.y = 0;
    // ok tuşları ile kamera
    if (this.down.has('camLeft')) l.x -= 9;
    if (this.down.has('camRight')) l.x += 9;
    if (this.down.has('camUp')) l.y -= 6;
    if (this.down.has('camDown')) l.y += 6;
    return l;
  }
  consumeWheel() {
    const w = this.wheel;
    this.wheel = 0;
    return w;
  }
  endFrame() {
    this.pressedSet.clear();
  }
  clear() {
    this.down.clear();
    this.pressedSet.clear();
    this.look.x = this.look.y = 0;
  }
}
