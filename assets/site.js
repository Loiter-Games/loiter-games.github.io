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

  // the "o" loiters: its dot circles once, then keeps facing the pointer
  const orbit = $('.orbit', logo), REST = -50;
  if (orbit && matchMedia('(prefers-reduced-motion:no-preference)').matches) {
    let now = REST - 360, goal = REST, on = false;
    const paint = () => orbit.setAttribute('transform', `rotate(${(now - REST).toFixed(2)} 309.5 505)`);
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
    logo.addEventListener('click', () => go(goal + 360));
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
