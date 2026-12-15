// Üçüncü şahıs kamera: 360° fare/dokunmatik dönüş, yumuşak takip,
// engel çarpışması (duvar arkasına geçmez), hedefe kilitlenme ve sarsıntı.
import * as THREE from 'three';
import { clamp, lerp, lerpAngle } from '../core/utils.js';

export class ThirdPersonCamera {
  constructor(camera, physics) {
    this.camera = camera;
    this.physics = physics;
    this.yaw = Math.PI; // kamera oyuncunun arkasında (oyuncu -Z'ye bakar)
    this.pitch = 0.32;
    this.distance = 6.5;
    this.targetDistance = 6.5;
    this.minDist = 2.5;
    this.maxDist = 12;
    this.sensitivity = 1;
    this.invertY = false;
    this.target = new THREE.Vector3();
    this.smoothTarget = new THREE.Vector3();
    this.currentDist = 6.5;
    this.lockTarget = null;
    this.shake = 0;
    this.shakeTime = 0;
    this.fovKick = 0;
    this.baseFov = 62;
    this.cinematic = null; // {pos, look, t}
    this._tmp = new THREE.Vector3();
    this._desired = new THREE.Vector3();
  }

  addShake(amount) {
    this.shake = Math.min(1.5, this.shake + amount);
  }

  snapTo(pos, facing) {
    this.smoothTarget.copy(pos).y += 1.6;
    this.yaw = facing + Math.PI;
    this.currentDist = this.distance;
  }

  update(dt, player, look, wheel) {
    if (wheel) this.targetDistance = clamp(this.targetDistance + wheel * 0.8, this.minDist, this.maxDist);
    this.distance = lerp(this.distance, this.targetDistance + (this.lockTarget ? 1.5 : 0), 1 - Math.exp(-dt * 6));

    const sens = 0.0026 * this.sensitivity;
    if (!this.lockTarget) {
      this.yaw -= look.x * sens;
      this.pitch += look.y * sens * (this.invertY ? -1 : 1);
    } else {
      // kilitliyken fare yalnızca hafif ince ayar yapar
      this.pitch += look.y * sens * 0.3 * (this.invertY ? -1 : 1);
      const lt = this.lockTarget.position;
      const dx = lt.x - player.position.x, dz = lt.z - player.position.z;
      const want = Math.atan2(-dx, -dz);
      this.yaw = lerpAngle(this.yaw, want, 1 - Math.exp(-dt * 8));
      const h = (this.lockTarget.lockHeight || 1.5) - 1.6;
      const d = Math.hypot(dx, dz);
      const wantPitch = clamp(0.25 - Math.atan2(h, d + 4) * 0.6, -0.2, 0.9);
      this.pitch = lerp(this.pitch, wantPitch, 1 - Math.exp(-dt * 3));
    }
    this.pitch = clamp(this.pitch, -0.55, 1.25);

    // hedef: oyuncunun omuz hizası
    this.target.copy(player.position);
    this.target.y += 1.65;
    const k = 1 - Math.exp(-dt * 14);
    this.smoothTarget.lerp(this.target, k);
    // düşey eksende biraz daha yumuşak (zıplamada sarsıntı olmasın)
    this.smoothTarget.y = lerp(this.smoothTarget.y, this.target.y, 1 - Math.exp(-dt * 8));

    const cp = Math.cos(this.pitch), sp = Math.sin(this.pitch);
    const dirX = Math.sin(this.yaw) * cp, dirZ = Math.cos(this.yaw) * cp;
    this._desired.set(
      this.smoothTarget.x + dirX * this.distance,
      this.smoothTarget.y + sp * this.distance,
      this.smoothTarget.z + dirZ * this.distance,
    );

    // çarpışma: hedeften kameraya doğru tarama
    const t = this.physics.sweep(this.smoothTarget, this._desired, 0.2);
    const wantDist = Math.max(0.8, this.distance * t);
    // içeri hızlı, dışarı yavaş
    this.currentDist = wantDist < this.currentDist ? wantDist : lerp(this.currentDist, wantDist, 1 - Math.exp(-dt * 3));
    const cam = this.camera;
    cam.position.set(
      this.smoothTarget.x + dirX * this.currentDist,
      this.smoothTarget.y + sp * this.currentDist,
      this.smoothTarget.z + dirZ * this.currentDist,
    );
    // kamera zeminin altına inmesin
    const gh = this.physics.groundHeight(cam.position.x, cam.position.z) + 0.4;
    if (cam.position.y < gh) cam.position.y = gh;

    const lookAt = this._tmp.copy(this.smoothTarget);
    if (this.lockTarget) {
      const lt = this.lockTarget.position;
      lookAt.lerp(this._tmp.set(lt.x, lt.y + (this.lockTarget.lockHeight || 1.5) * 0.6, lt.z), 0.35);
    }

    // sinematik geçersiz kılma
    if (this.cinematic) {
      const c = this.cinematic;
      c.t += dt;
      cam.position.lerp(c.pos, 1 - Math.exp(-dt * (c.speed || 2)));
      lookAt.copy(c.look);
    }

    // sarsıntı
    if (this.shake > 0.001) {
      this.shakeTime += dt * 40;
      const s = this.shake * this.shake * 0.35;
      cam.position.x += Math.sin(this.shakeTime * 1.3) * s;
      cam.position.y += Math.sin(this.shakeTime * 1.7 + 1) * s;
      cam.position.z += Math.cos(this.shakeTime * 1.1) * s;
      this.shake = Math.max(0, this.shake - dt * 2.2);
    }
    cam.lookAt(lookAt);

    this.fovKick = lerp(this.fovKick, 0, 1 - Math.exp(-dt * 5));
    const fov = this.baseFov + this.fovKick;
    if (Math.abs(cam.fov - fov) > 0.01) {
      cam.fov = fov;
      cam.updateProjectionMatrix();
    }
  }

  /** Kameranın yatay ileri yönü (oyuncu hareketi için) */
  forward(out) {
    return out.set(-Math.sin(this.yaw), 0, -Math.cos(this.yaw));
  }
  right(out) {
    return out.set(Math.cos(this.yaw), 0, -Math.sin(this.yaw));
  }
}
