// Tüm bossların ortak "savaş beyni".
//  - Duruş (poise): boss ancak duruşu kırılınca KISA süre sersemler, ardından bir süre
//    sersemlemeye bağışık olur. Saldırı sırasında süper zırh vardır (duruşu çok az düşer).
//    Böylece sürekli vuran oyuncu bossu kilitleyemez.
//  - Baskı ölçümü: kısa sürede çok hasar alan ya da dibinde sürekli saldırılan boss
//    karşı saldırı yapar (oyuncunun kombosunu keser, ama önce kısa bir uyarı verir).
//  - Saldırı seçimi: her boss durum puanlarını verir (mesafe, açı, aşama, oyuncu stili);
//    beyin son kullanılanları cezalandırarak seçer → aynı saldırı art arda gelmez.
import { rand } from '../core/utils.js';

const ATTACKING = new Set(['attack', 'heavy', 'cast']);

export class BossBrain {
  constructor(boss, o = {}) {
    this.b = boss;
    this.poiseMax = o.poise ?? boss.maxHp * 0.1;
    this.poise = this.poiseMax;
    this.immuneAfter = o.immuneAfter ?? 12;
    this.immune = 0;
    this.counterEvery = o.counterEvery ?? 7;
    this.counterCd = o.counterCd ?? 4;
    this.pressureLimit = o.pressureLimit ?? 0.035; // maxHp oranı
    this.pressure = 0;
    this.meleeT = 0;
    this.moveCd = rand(3, 6);
    this.history = [];
  }

  /** Hasar alındı. true dönerse duruş kırıldı → boss sersemlemeli. */
  hit(amount, opts = {}) {
    this.pressure += amount;
    if (this.immune > 0) return false;
    const armor = this.b.superArmor ? 0.4 : 1;
    this.poise -= amount * armor * (1 + (opts.stagger || 0) * 0.5);
    if (this.poise > 0) return false;
    this.poise = this.poiseMax;
    this.immune = this.immuneAfter;
    return true;
  }

  update(dt, player, dist, reach) {
    this.pressure *= Math.exp(-dt / 2.5);
    this.immune -= dt;
    this.counterCd -= dt;
    this.moveCd -= dt;
    this.poise = Math.min(this.poiseMax, this.poise + this.poiseMax * 0.05 * dt);
    const pressing = player && !player.dead && ATTACKING.has(player.state) && dist < reach;
    this.meleeT = pressing ? this.meleeT + dt : Math.max(0, this.meleeT - dt * 2);
  }

  /** Oyuncu bossu sıkıştırıyor mu? (karşı saldırı zamanı) */
  wantsCounter() {
    return this.counterCd <= 0 && (this.pressure > this.b.maxHp * this.pressureLimit || this.meleeT > 1.6);
  }

  usedCounter() {
    this.counterCd = this.counterEvery * rand(0.85, 1.2);
    this.meleeT = 0;
    this.pressure *= 0.4;
  }

  /** Puanlı seçim. scores: { saldırıAdı: puan }. Son kullanılanlar cezalandırılır. */
  pick(scores) {
    const keys = Object.keys(scores).filter((k) => scores[k] > 0);
    if (!keys.length) return null;
    const last = this.history[this.history.length - 1];
    const w = keys.map((k) => {
      let s = scores[k];
      if (k === last && keys.length > 1) s *= 0.08;
      return s / (1 + this.history.filter((h) => h === k).length * 0.6);
    });
    let r = Math.random() * w.reduce((a, b) => a + b, 0);
    let choice = keys[keys.length - 1];
    for (let i = 0; i < keys.length; i++) { r -= w[i]; if (r <= 0) { choice = keys[i]; break; } }
    this.remember(choice);
    return choice;
  }

  remember(name) {
    this.history.push(name);
    if (this.history.length > 4) this.history.shift();
  }
}

/** Kendi kendini doğrulama (geliştirme sırasında bir kez çalışır) */
if (import.meta.env?.DEV) {
  const b = new BossBrain({ maxHp: 1000, superArmor: false }, { poise: 100, immuneAfter: 5 });
  console.assert(!b.hit(60) && b.hit(60), 'duruş kırılmalı');
  console.assert(!b.hit(500), 'bağışıklık süresinde sersemleme olmamalı');
  let repeats = 0, prev = null;
  for (let i = 0; i < 300; i++) { const k = b.pick({ a: 1, b: 1, c: 1 }); if (k === prev) repeats++; prev = k; }
  console.assert(repeats < 45, `art arda aynı saldırı çok sık: ${repeats}/300`);
}
