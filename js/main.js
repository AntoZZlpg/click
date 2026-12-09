import { createStore } from './store.js';
import { sound } from './sound.js';
import { startApp } from './app.js';
import { runBoot } from './boot.js';
import { initCursor } from './cursor.js';

document.documentElement.dataset.ready = '1';
const store = createStore();
try {
  sound.setMuted(store.get('muted', false));
  initCursor({ sound });
  const app = startApp({ store, sound });
  runBoot({ store, sound }).then(() => app.afterBoot());
} catch (err) {
  // Pase lo que pase, nunca dejamos a nadie atrapado detrás del arranque.
  document.getElementById('boot').hidden = true;
  document.body.classList.remove('is-booting');
  document.querySelector('.shell').inert = false;
  throw err;
}
