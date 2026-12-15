// DRAGONFALL – giriş noktası
import '@fontsource/cinzel/400.css';
import '@fontsource/cinzel/700.css';
import { Game } from './game.js';

const canvas = document.getElementById('game-canvas');
const game = new Game(canvas);
// yalnızca geliştirme modunda test erişimi (üretim derlemesine girmez)
if (import.meta.env.DEV) window.__dfGame = game;

function progress(p, text) {
  if (game.ui) game.ui.loading(p, text);
  else {
    const f = document.getElementById('load-fill');
    const t = document.getElementById('load-text');
    if (f) f.style.width = `${Math.round(p * 100)}%`;
    if (t && text) t.textContent = text;
  }
}

game.init(progress).then(() => {
  game.ui.hideLoading();
  game.ui.showMenu();
  // tarayıcılar sesi ilk kullanıcı etkileşimine kadar engeller
  const unlock = () => {
    game.audio.init();
    if (!game.started) game.audio.music('menu');
    window.removeEventListener('pointerdown', unlock);
    window.removeEventListener('keydown', unlock);
  };
  window.addEventListener('pointerdown', unlock);
  window.addEventListener('keydown', unlock);
}).catch((e) => {
  console.error(e);
  const t = document.getElementById('load-text');
  if (t) t.textContent = 'Başlatma hatası: ' + (e && e.message ? e.message : e) + ' — WebGL destekli bir tarayıcı gerekir.';
});
