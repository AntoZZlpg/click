// Arranque: los dos mandos entran, encajan con un "clic" y la pantalla se enciende.
// Primera visita: espera un gesto (así el sonido puede sonar). Después: versión corta.
const $ = id => document.getElementById(id);
const sleep = ms => new Promise(r => setTimeout(r, ms));

export function runBoot({ store, sound, replay = false }) {
  const boot = $('boot');
  const body = document.body;
  const reduced = document.documentElement.dataset.motion === 'reduced';
  const first = replay || !store.get('booted', false);

  const shell = document.querySelector('.shell');
  const reveal = () => {
    shell.inert = false;
    store.set('booted', true);
    body.classList.add('is-revealing');
    body.classList.remove('is-booting');
    boot.hidden = true;
  };

  if (reduced) { reveal(); return Promise.resolve(); }

  body.classList.remove('is-revealing');
  body.classList.add('is-booting');
  shell.inert = true;
  boot.hidden = false;
  $('device').classList.remove('is-on');
  $('bootLogo').style.opacity = 0;
  const device = $('device');
  const prompt = $('bootPrompt');
  const anims = [];
  let done = false;
  const anim = (el, kf, opts) => { const a = el.animate(kf, { fill: 'forwards', ...opts }); anims.push(a); return a.finished.catch(() => {}); };

  return new Promise(resolve => {
    function finish(quick) {
      if (done) return;
      done = true;
      window.removeEventListener('keydown', onKey, true);
      const out = boot.animate([{ opacity: 1 }, { opacity: 0 }], { duration: quick ? 160 : (first ? 320 : 180), easing: 'ease', fill: 'forwards' });
      out.finished.then(() => { anims.forEach(a => a.cancel()); out.cancel(); reveal(); resolve(); });
    }
    function onKey(e) {
      if (e.key === 'Escape') { e.preventDefault(); finish(true); }
    }
    window.addEventListener('keydown', onKey, true);
    $('bootSkip').addEventListener('click', e => { e.stopPropagation(); finish(true); });

    async function play() {
      if (done) return;
      prompt.hidden = true;
      const dur = first ? 640 : 260;
      const easing = 'cubic-bezier(0.2, 0.9, 0.25, 1)';
      await Promise.all([
        anim($('joyL'), [{ transform: 'translateX(-75vw) rotate(-14deg)' }, { transform: 'translateX(5px) rotate(0deg)', offset: 0.82 }, { transform: 'none' }], { duration: dur, easing }),
        anim($('joyR'), [{ transform: 'translateX(75vw) rotate(14deg)' }, { transform: 'translateX(-5px) rotate(0deg)', offset: 0.82 }, { transform: 'none' }], { duration: dur, easing }),
      ]);
      if (done) return;
      sound.play('click');
      device.classList.add('is-on');
      anim(device, [{ transform: 'none' }, { transform: 'translateX(-3px) scale(1.01)' }, { transform: 'translateX(2px)' }, { transform: 'none' }], { duration: 200, easing: 'ease-out' });
      anim($('bootFlash'), [{ opacity: 0.9 }, { opacity: 0 }], { duration: 320, easing: 'ease-out' });
      const logo = $('bootLogo');
      logo.style.opacity = 1;
      [...logo.querySelectorAll('.boot__word span, .mark i')].forEach((el, i) =>
        anim(el, [{ transform: 'translateY(60%) scale(0.5)', opacity: 0 }, { transform: 'none', opacity: 1 }], { duration: 420, delay: 60 + i * 38, easing: 'cubic-bezier(0.34, 1.56, 0.64, 1)', fill: 'both' }));
      await sleep(first ? 260 : 90);
      if (done) return;
      sound.play('boot');
      await sleep(first ? 1100 : 140);
      if (done) return;
      anim(device, [{ transform: 'none', opacity: 1 }, { transform: 'scale(1.6)', opacity: 0 }], { duration: 360, easing: 'cubic-bezier(0.55, 0, 1, 0.45)' });
      finish(false);
    }

    if (first && !replay) {
      prompt.hidden = false;
      const go = e => {
        if (e.target.closest?.('#bootSkip')) return;
        boot.removeEventListener('pointerdown', go);
        window.removeEventListener('keydown', goKey);
        play();
      };
      const goKey = e => { if (e.key !== 'Escape' && e.key !== 'Tab') go(e); };
      boot.addEventListener('pointerdown', go);
      window.addEventListener('keydown', goKey);
    } else {
      prompt.hidden = true;
      play();
    }
  });
}
