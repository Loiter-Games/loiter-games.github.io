(() => {
  const root = document.documentElement;
  const $ = (s, el = document) => el.querySelector(s);
  const $$ = (s, el = document) => [...el.querySelectorAll(s)];
  const keep = (k, v) => { try { localStorage.setItem(k, v); } catch (e) {} };

  // language
  const setLang = l => {
    root.lang = l;
    document.title = document.body.dataset[l === 'tr' ? 'titleTr' : 'titleEn'];
    $$('.lang button').forEach(b => b.setAttribute('aria-pressed', b.dataset.set === l));
    $$('.tile').forEach(x => { const c = cap(x); if (c) x.setAttribute('aria-label', c); });
  };
  const cap = x => (root.lang === 'en' ? x.dataset.capEn : x.dataset.capTr) || '';
  $$('.lang button').forEach(b => b.onclick = () => { setLang(b.dataset.set); keep('loiter-lang', b.dataset.set); });
  setLang(root.lang);

  // small logo appears once the big one is gone
  const hero = $('.hero'), logo = $('.logo');
  new IntersectionObserver(([e]) => $('.top').classList.toggle('past', !e.isIntersecting), { rootMargin: '-64px 0px 0px' }).observe(logo);

  // the "o" loiters: its dot circles once, then faces the pointer or rolls as the phone tilts
  const orbits = document.querySelectorAll('.orbit'), REST = -50;
  if (orbits.length && matchMedia('(prefers-reduced-motion:no-preference)').matches) {
    let now = REST - 360, goal = REST, on = false;
    const paint = () => orbits.forEach(o => o.setAttribute('transform', `rotate(${(now - REST).toFixed(2)} 309.5 505)`));
    const step = () => {
      const gap = goal - now;
      now += Math.sign(gap) * Math.min(Math.abs(gap) * .07, 5);
      on = Math.abs(gap) > .1;
      if (!on) now = goal;
      paint();
      if (on) requestAnimationFrame(step);
    };
    const go = a => { goal = a; if (!on) { on = true; requestAnimationFrame(step); } };
    const near = a => now + ((a - now) % 360 + 540) % 360 - 180;      // shortest way round
    paint(); setTimeout(() => go(goal), 350);
    hero.addEventListener('pointermove', e => {
      if (e.pointerType !== 'mouse') return;
      const r = logo.getBoundingClientRect(), k = r.width / 752;
      go(near(Math.atan2(e.clientY - r.top - (505 - 351) * k, e.clientX - r.left - (309.5 - 150) * k) * 180 / Math.PI));
    });
    hero.addEventListener('pointerleave', () => go(near(REST)));

    // phones: the dot rolls towards the lower side, like a marble
    let busy = performance.now() + 1800, live = false;
    const tilt = e => {
      if (e.beta === null || e.gamma === null) return;
      live = true;
      if (performance.now() < busy) return;
      const b = e.beta * Math.PI / 180, g = e.gamma * Math.PI / 180;
      const right = Math.cos(b) * Math.sin(g), down = Math.sin(b);       // gravity across the screen
      if (Math.hypot(right, down) < .2) return;                          // lying flat, no lower side
      const roll = Math.atan2(right, down) * 180 / Math.PI + (screen.orientation?.angle ?? window.orientation ?? 0);
      const a = near(REST + roll * 2);
      if (Math.abs(a - goal) > 1.5) go(a);                               // ignore hand tremor
    };
    const DOE = window.DeviceOrientationEvent, touch = matchMedia('(pointer:coarse)').matches;
    if (touch && DOE) addEventListener('deviceorientation', tilt);
    logo.addEventListener('click', () => {
      busy = performance.now() + 1800;
      go(goal + 360);
      if (touch && !live) DOE?.requestPermission?.().catch(() => {});      // iPhone stays silent until a tap allows it
    });
  }

  // viewer: images, Drive, YouTube and local video
  const lb = $('.lb'), stage = $('.lb-stage');
  let list = [], at = 0;
  const show = i => {
    at = (i + list.length) % list.length;
    const x = list[at], kind = x.dataset.kind;
    const el = document.createElement(kind === 'image' ? 'img' : kind === 'video' ? 'video' : 'iframe');
    if (kind === 'image') { el.alt = cap(x); el.referrerPolicy = 'no-referrer'; }
    if (kind === 'video') { el.controls = el.autoplay = el.playsInline = true; }
    if (kind === 'embed') { el.allow = 'autoplay; fullscreen; encrypted-media; picture-in-picture'; el.allowFullscreen = true; el.title = cap(x) || 'Video'; }
    el.src = x.dataset.full;
    stage.replaceChildren(el);
    $('.lb-cap').textContent = cap(x);
    $('.lb-p').hidden = $('.lb-n').hidden = list.length < 2;
  };
  document.addEventListener('click', e => {
    const x = e.target.closest('button.tile');
    if (!x) return;
    list = $$('button.tile', x.closest('.g-media, .strip')).filter(y => !y.hidden);
    show(list.indexOf(x));
    lb.showModal();
  });
  $('.lb-x').onclick = () => lb.close();
  $('.lb-p').onclick = () => show(at - 1);
  $('.lb-n').onclick = () => show(at + 1);
  stage.onclick = e => { if (e.target === stage) lb.close(); };
  lb.addEventListener('close', () => stage.replaceChildren());
  lb.addEventListener('keydown', e => {
    if (e.target.tagName === 'VIDEO' || list.length < 2) return;
    if (e.key === 'ArrowRight') show(at + 1);
    if (e.key === 'ArrowLeft') show(at - 1);
  });
  $$('.tile img').forEach(i => {
    const bad = () => i.remove();
    if (i.complete && !i.naturalWidth && i.loading !== 'lazy') bad(); else i.addEventListener('error', bad);
  });
})();
