import { createStore } from './store.js';
import { sound } from './sound.js';
import { startApp } from './app.js';
import { runBoot } from './boot.js';
import { initCursor } from './cursor.js';

const store = createStore();
sound.setMuted(store.get('muted', false));
initCursor();
startApp({ store, sound });
runBoot({ store, sound });
