'use strict';
let D, saved, tab = 0, dirty = false, past = [], last = '', timer;
const open = new Set();             // which list items are expanded
const $ = s => document.querySelector(s);
const bi = () => ({ tr: '', en: '' });
const rid = () => 'p' + Date.now().toString(36);

/* ---------- small helpers ---------- */
function h(tag, props = {}, ...kids) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (k === 'class') e.className = v;
    else if (k.startsWith('on') || k in e && k !== 'list') e[k] = v;
    else e.setAttribute(k, v);
  }
  e.append(...kids.flat().filter(x => x != null && x !== false));
  return e;
}
async function api(url, data, form) {
  let r;
  try {
    r = await fetch(url, data === undefined ? {} : { method: 'POST', headers: form ? { 'X-Panel': '1' } : { 'X-Panel': '1', 'Content-Type': 'application/json' }, body: form ? data : JSON.stringify(data) });
  } catch { throw Error('Panele ulaşılamıyor. Siyah Panel penceresi kapanmış olabilir; Panel.bat ile yeniden aç, bu sayfayı kapatma.'); }
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw Error(j.error || 'İşlem tamamlanamadı (' + r.status + ').');
  return j;
}
function toast(msg, bad) {
  const t = $('#toast'); t.textContent = msg; t.className = 'on' + (bad ? ' bad' : '');
  clearTimeout(t.timer); t.timer = setTimeout(() => t.className = '', bad ? 12000 : 3500);
}
const fill = (el, ...kids) => el.replaceChildren(...kids.filter(Boolean));
const guard = fn => async (...a) => { try { return await fn(...a); } catch (e) { toast(e.message, true); } };
const name = v => v ? (typeof v === 'string' ? v : v.tr || v.en) : '';
const local = p => '/site/' + p.split('/').map(encodeURIComponent).join('/');
const remote = u => /^(https?:)?\/\//i.test(u);
const driveId = u => /drive\.google\.com/.test(u) ? (u.match(/\/d\/([\w-]+)|[?&]id=([\w-]+)/) || []).slice(1).find(Boolean) : null;
const ytId = u => (u.match(/(?:youtube\.com\/(?:watch\?(?:.*&)?v=|embed\/|shorts\/|live\/)|youtu\.be\/)([\w-]{11})/) || [])[1];

/* ---------- state ---------- */
function touch() {                  // call after every edit
  clearTimeout(timer);
  timer = setTimeout(sync, 450);
  status();
}
function sync() {
  clearTimeout(timer);
  const now = JSON.stringify(D);
  if (now === last) return Promise.resolve();
  past.push(last); if (past.length > 100) past.shift();
  last = now; status();
  return api('/api/draft', D).then(refresh, e => toast(e.message, true));
}
function status() {
  dirty = JSON.stringify(D) !== saved;
  $('#state').textContent = dirty ? 'Kaydedilmemiş değişiklik var' : 'Hepsi kayıtlı';
  $('#save').disabled = !dirty;
  $('#undo').disabled = !past.length;
}
const undo = guard(async () => {
  await sync();
  if (!past.length) return;
  last = past.pop(); D = JSON.parse(last);
  draw(); status(); await api('/api/draft', D); refresh();
});
function refresh() { const f = $('iframe'); f.contentWindow.location.reload(); }
const save = guard(async () => {
  await sync();
  const bare = allMedia().filter(m => m.type === 'video' && !m.poster && (driveId(m.src) || ytId(m.src)));
  if (bare.length) {
    $('#state').textContent = 'Video kapakları indiriliyor…';
    const got = await api('/api/covers', { urls: bare.map(m => m.src) }).catch(() => ({}));
    bare.forEach(m => { if (got[m.src]) m.poster = got[m.src]; });
    last = JSON.stringify(D);
  }
  const text = JSON.stringify(D), r = await api('/api/save', D);
  saved = text; status(); draw();
  if (r.missing.length) toast('Kaydedildi, ama şu dosyalar klasörde yok:\n' + r.missing.join('\n'), true);
  else toast('Kaydedildi');
  return true;
});
const allMedia = () => [...D.games, ...D.news].flatMap(x => x.media);

/* ---------- fields ---------- */
const field = (label, ...kids) => h('div', { class: 'f' }, label && h('div', { class: 'lab' }, label), kids);
function text(o, k, label, hint) {
  const i = h('input', { type: 'text', value: o[k] || '', placeholder: hint || '', 'aria-label': label || hint || '', oninput: () => { o[k] = i.value; touch(); } });
  return label ? field(label, i) : i;
}
function both(o, k, label, hint) {
  o[k] = o[k] || bi();
  const miss = h('span', { class: 'miss' }, 'İngilizcesi boş: Türkçesi gösterilir');
  const flag = () => miss.hidden = !(o[k].tr && !o[k].en);
  const one = l => {
    const a = h('textarea', { rows: 1, value: o[k][l] || '', placeholder: hint || '', 'aria-label': (label || hint || 'Metin') + (l === 'tr' ? ' (Türkçe)' : ' (İngilizce)'), oninput: () => { o[k][l] = a.value; flag(); touch(); } });
    return h('div', {}, h('span', {}, l.toUpperCase()), a);
  };
  flag();
  const pair = h('div', { class: 'bi' }, one('tr'), one('en'));
  return label ? field([label, miss], pair) : pair;
}
function check(o, k, label) {
  const c = h('input', { type: 'checkbox', checked: !!o[k], onchange: () => { o[k] = c.checked; touch(); c.closest('.item')?.classList.toggle('off', k === 'visible' && !c.checked); } });
  return h('label', { class: 'check' }, c, label);
}
function select(o, k, label, opts) {
  const s = h('select', { 'aria-label': label, onchange: () => { o[k] = s.value; touch(); } }, opts.map(([v, t]) => h('option', { value: v, selected: v === o[k] }, t)));
  return field(label, s);
}
function color(o, k, label) {
  const ok = v => /^#[0-9a-f]{6}$/i.test(v);
  const c = h('input', { type: 'color', value: o[k], 'aria-label': label, oninput: () => { o[k] = i.value = c.value; touch(); } });
  const i = h('input', { type: 'text', value: o[k], 'aria-label': label + ' kodu', oninput: () => { if (ok(i.value)) { o[k] = c.value = i.value; touch(); } } });
  return field(label, h('div', { class: 'colors' }, c, i));
}

/* ---------- lists: drag, arrows, copy, delete ---------- */
let drag = null;
function sortable(el, grip, arr, i) {
  grip.draggable = true;
  grip.ondragstart = e => { drag = { arr, i }; e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', ''); e.dataTransfer.setDragImage(el, 10, 10); e.stopPropagation(); };
  grip.ondragend = () => { drag = null; document.querySelectorAll('.over').forEach(x => x.classList.remove('over')); };
  el.addEventListener('dragover', e => { if (drag?.arr === arr) { e.preventDefault(); e.stopPropagation(); el.classList.add('over'); } });
  el.addEventListener('dragleave', () => el.classList.remove('over'));
  el.addEventListener('drop', e => {
    if (drag?.arr !== arr) return;
    e.preventDefault(); e.stopPropagation();
    const [x] = arr.splice(drag.i, 1);
    arr.splice(drag.i < i ? i - 1 : i, 0, x);
    drag = null; touch(); draw();
  });
}
function move(arr, i, d) { const [x] = arr.splice(i, 1); arr.splice(i + d, 0, x); touch(); draw(); }
function remove(arr, i) { sync(); arr.splice(i, 1); touch(); draw(); toast('Silindi. "Geri al" ile döndürebilirsin.'); }
const icon = (t, label, fn, off, cls = '') => h('button', { type: 'button', class: 'ic ' + cls, title: label, 'aria-label': label, disabled: !!off, onclick: fn }, t);

function items(arr, { title, make, body, add, copy = true, fixed }) {
  const box = h('div');
  arr.forEach((x, i) => {
    const grip = h('span', { class: 'grip', title: 'Sürükleyip sırala' }, '⠿');
    const inner = h('div', { class: 'body', hidden: !open.has(x) });
    const label = h('button', { type: 'button', class: 'name', 'aria-expanded': open.has(x), onclick: () => {
      open.has(x) ? open.delete(x) : open.add(x);
      inner.hidden = !open.has(x); label.setAttribute('aria-expanded', open.has(x));
      if (open.has(x) && !inner.childNodes.length) inner.append(...body(x).filter(Boolean));
      if (open.has(x) && x.id) jump(x.id);
    } }, title(x) || 'Adsız');
    if (open.has(x)) inner.append(...body(x).filter(Boolean));
    inner.addEventListener('input', () => label.textContent = title(x) || 'Adsız');
    const el = h('div', { class: 'item' + (x.visible === false ? ' off' : '') },
      h('div', { class: 'bar' }, grip, label,
        icon('↑', 'Yukarı taşı', () => move(arr, i, -1), i === 0),
        icon('↓', 'Aşağı taşı', () => move(arr, i, 1), i === arr.length - 1),
        !fixed && copy && icon('⧉', 'Kopyala', () => { const c = structuredClone(x); if (c.id) c.id = rid(); arr.splice(i + 1, 0, c); open.add(c); touch(); draw(); }),
        !fixed && icon('✕', 'Sil', () => remove(arr, i), false, 'del')),
      inner);
    sortable(el, grip, arr, i);
    box.append(el);
  });
  if (!fixed) box.append(h('button', { type: 'button', class: 'add', onclick: () => { const x = make(); arr.push(x); open.add(x); touch(); draw(); [...document.querySelectorAll('.item')].filter(e => e.querySelector('.name').textContent === 'Adsız').pop()?.scrollIntoView({ block: 'center' }); } }, '+ ' + add));
  return box;
}
const rows = (arr, label, add, two) => field(label, rowBox(arr, label, add, two));
function rowBox(arr, label, add, two) {        // short one-line lists
  const box = h('div');
  arr.forEach((x, i) => {
    const grip = h('span', { class: 'grip', title: 'Sürükleyip sırala' }, '⠿');
    const el = h('div', { class: 'row' }, grip, two ? both(arr, i, '', label) : text(arr, i, '', label),
      icon('↑', 'Yukarı taşı', () => move(arr, i, -1), i === 0), icon('↓', 'Aşağı taşı', () => move(arr, i, 1), i === arr.length - 1), icon('✕', 'Sil', () => remove(arr, i), false, 'del'));
    sortable(el, grip, arr, i); box.append(el);
  });
  const btn = h('button', { type: 'button', class: 'add', onclick: () => { arr.push(two ? bi() : ''); touch(); const n = rowBox(arr, label, add, two); box.replaceWith(n); [...n.querySelectorAll('.row')].pop().querySelector('input,textarea').focus(); } }, '+ ' + add);
  box.append(btn);
  return box;
}

/* ---------- photos, videos, files ---------- */
async function upload(files) {
  if (!files.length) return [];
  const f = new FormData(); [...files].forEach(x => f.append('files', x, x.name || 'ekran-goruntusu.png'));
  $('#state').textContent = 'Yükleniyor…';
  try {
    const r = await api('/api/upload', f, true);
    if (r.errors.length) toast('Yüklenemedi:\n' + r.errors.join('\n'), true);
    const big = r.files.filter(x => x.kind === 'video' && x.size > 40e6);
    if (big.length && !r.errors.length) toast('Video yüklendi ama büyük (' + Math.round(big[0].size / 1e6) + ' MB); ziyaretçide yavaş açılabilir. YouTube linki daha akıcı oynar.');
    return r.files;
  } finally { status(); }
}
function dropzone(el, take) {
  el.addEventListener('dragover', e => { if (!drag && e.dataTransfer.types.includes('Files')) { e.preventDefault(); el.classList.add('hot'); } });
  el.addEventListener('dragleave', e => { if (!el.contains(e.relatedTarget)) el.classList.remove('hot'); });
  el.addEventListener('drop', guard(async e => { if (drag || !e.dataTransfer.files.length) return; e.preventDefault(); el.classList.remove('hot'); take(await upload(e.dataTransfer.files)); }));
}
function chooser(accept, multiple, take) {
  const i = h('input', { type: 'file', accept, multiple, hidden: true, onchange: guard(async () => { take(await upload(i.files)); i.value = ''; }) });
  return [i, h('button', { type: 'button', onclick: () => i.click() }, 'Bilgisayardan seç')];
}
const pick = guard(async (kinds, take) => {
  const list = (await api('/api/files')).filter(f => kinds.includes(f.kind));
  const d = $('#dlg');
  fill(d, h('h3', {}, 'Klasördeki dosyalar'), list.length ? h('div', { class: 'pick' }, list.map(f => h('button', { type: 'button', onclick: () => { d.close(); take([f]); } }, thumb({ type: f.kind, src: f.path }), f.path))) : h('p', {}, 'Klasörde uygun dosya yok. Bilgisayarından seçip yükleyebilirsin.'),
    h('div', { class: 'end' }, h('button', { type: 'button', onclick: () => d.close() }, 'Vazgeç')));
  d.showModal();
});
function thumb(m) {
  const src = m.src || '', did = driveId(src), yt = ytId(src);
  const url = m.poster ? (remote(m.poster) ? m.poster : local(m.poster)) : did ? `https://drive.google.com/thumbnail?id=${did}&sz=w400` : yt ? `https://i.ytimg.com/vi/${yt}/hqdefault.jpg` : m.type === 'image' && src ? (remote(src) ? src : local(src)) : '';
  const el = h('div', { class: 'th' }, m.type === 'video' ? 'Video' : m.type === 'file' ? 'PDF' : 'Dosya yok');
  if (url) el.append(h('img', { src: url, alt: '', referrerPolicy: 'no-referrer', loading: 'lazy', onerror: e => e.target.remove() }));
  else if (m.type === 'video' && src && !remote(src)) el.append(h('video', { src: local(src) + '#t=0.5', preload: 'metadata', muted: true }));
  return el;
}
function mediaList(arr) {
  const box = h('div');
  const put = files => { files.filter(f => f.kind !== 'file').forEach(f => arr.push(fresh(f.kind, f.path))); if (files.length) { touch(); draw(); } };
  const fresh = (type, src) => ({ type, src, poster: '', caption: bi() });
  arr.forEach((m, i) => {
    const th = thumb(m);
    const el = h('div', { class: 'media' }, th, h('div', {}, both(m, 'caption', '', 'Açıklama'),
      h('div', { class: 'src', title: m.src }, (i === 0 ? 'Ana görsel, ' : '') + (driveId(m.src) ? 'Google Drive' : ytId(m.src) ? 'YouTube' : m.src)),
      h('details', {}, h('summary', {}, 'Link ve kapak'), text(m, 'src', 'Dosya veya link'),
        select(m, 'type', 'Tür', [['image', 'Fotoğraf'], ['video', 'Video']]),
        single(m, 'poster', 'Kapak fotoğrafı (boşsa otomatik)', ['image']))),
      h('div', { class: 'acts' }, icon('↑', 'Yukarı taşı', () => move(arr, i, -1), i === 0), icon('↓', 'Aşağı taşı', () => move(arr, i, 1), i === arr.length - 1), icon('✕', 'Kaldır', () => remove(arr, i), false, 'del')));
    sortable(el, th, arr, i); box.append(el);
  });
  const link = h('input', { type: 'text', placeholder: 'YouTube veya Google Drive video linki', 'aria-label': 'Video linki', onkeydown: e => { if (e.key === 'Enter') addLink(); } });
  const addLink = () => {
    const u = link.value.trim();
    if (!u) return;
    if (!remote(u)) return toast('Link https:// ile başlamalı.', true);
    arr.push(fresh(/\.(png|jpe?g|webp|gif|avif)(\?|$)/i.test(u) ? 'image' : 'video', u)); touch(); draw();
    if (!driveId(u) && !ytId(u) && !/\.(mp4|webm|m4v|mov|png|jpe?g|webp|gif|avif)(\?|$)/i.test(u)) toast('Bu site sayfa içinde oynatılamıyor; video yeni sekmede açılacak.');
    else if (driveId(u)) toast('Eklendi. Drive\'da paylaşım "Bağlantıya sahip olan herkes" olmalı.');
  };
  const zone = h('div', { class: 'drop', onpaste: guard(async e => { if (e.clipboardData.files.length) { e.preventDefault(); put(await upload(e.clipboardData.files)); } }) },
    h('div', { class: 'line' }, h('span', {}, 'Fotoğraf veya videoyu buraya sürükle, ya da'), ...chooser('image/*,video/mp4,video/webm,.m4v', true, put), h('button', { type: 'button', onclick: () => pick(['image', 'video'], put) }, 'Klasörden seç')),
    h('div', { class: 'line' }, link, h('button', { type: 'button', onclick: addLink }, 'Linki ekle')),
    h('small', {}, 'Fotoğraflar otomatik küçültülür. Videonun MP4 dosyası en fazla 95 MB olabilir; uzun videolar için YouTube (liste dışı) en akıcısı.'));
  dropzone(zone, put); box.append(zone);
  return box;
}
function single(o, k, label, kinds) {
  const pdf = kinds[0] === 'file';
  const put = fs => { const f = fs.find(x => kinds.includes(x.kind)); if (f) { o[k] = f.path; touch(); el.replaceWith(single(o, k, label, kinds)); } else if (fs.length) toast(pdf ? 'Burası PDF bekliyor.' : 'Burası fotoğraf bekliyor.', true); };
  const el = field(label, h('div', { class: 'drop' }, h('div', { class: 'one' }, thumb({ type: kinds[0], src: o[k] || '' }), h('div', {}, h('div', {}, o[k] || 'Seçilmedi'),
    h('div', { class: 'line' }, ...chooser(pdf ? '.pdf' : 'image/*', false, put), h('button', { type: 'button', onclick: () => pick(kinds, put) }, 'Klasörden seç'),
      o[k] && h('button', { type: 'button', onclick: () => { o[k] = ''; touch(); el.replaceWith(single(o, k, label, kinds)); } }, 'Kaldır'))))));
  dropzone(el.lastChild, put);
  return el;
}

/* ---------- pages of the panel ---------- */
const linkList = arr => items(arr, { title: x => name(x.label), make: () => ({ label: bi(), url: '' }), add: 'Link ekle', body: x => [both(x, 'label', 'Yazı'), text(x, 'url', 'Adres', 'https://…')] });
const TABS = [
  ['Oyunlar', 'games', () => [items(D.games, {
    title: x => name(x.title), add: 'Yeni oyun',
    make: () => ({ id: rid(), visible: true, color: '#202020', title: bi(), tagline: bi(), status: bi(), summary: bi(), facts: [], highlights: [], media: [], links: [], partner: { name: '', photo: '', url: '' } }),
    body: x => [check(x, 'visible', 'Sitede göster'), both(x, 'title', 'Oyunun adı'), both(x, 'tagline', 'Tek cümlelik tanıtım'), color(x, 'color', 'Oyunun rengi (yazı rengi buna göre ayarlanır)'),
      both(x, 'status', 'Durum', 'örn. Geliştiriliyor'), both(x, 'summary', 'Açıklama'), field('Fotoğraf ve videolar', mediaList(x.media)),
      field('Bilgiler (tür, platform…)', items(x.facts, { title: f => [name(f.label), name(f.value)].filter(Boolean).join(': '), make: () => ({ label: bi(), value: bi() }), add: 'Bilgi ekle', body: f => [both(f, 'label', 'Etiket'), both(f, 'value', 'Değer')] })),
      rows(x.highlights, 'Oyundaki özellikler', 'Madde ekle', true), field('Butonlar (Steam, Google Play, itch.io…)', linkList(x.links)),
      (x.partner ||= { name: '', photo: '', url: '' }, false), single(x.partner, 'photo', 'Ortak stüdyonun logosu (isteğe bağlı)', ['image']), text(x.partner, 'name', 'Ortak stüdyonun adı'), text(x.partner, 'url', 'Ortak stüdyonun linki', 'https://…')]
  })], 'Gizlediğin oyun sitede görünmez ama content/site.json içinde kalır; repo herkese açıksa orada okunabilir.'],
  ['Haberler', 'news', () => [items(D.news, { title: x => name(x.title), add: 'Yeni haber', make: () => ({ id: rid(), visible: true, date: new Date().toLocaleDateString('tr-TR'), title: bi(), text: bi(), media: [] }),
    body: x => [check(x, 'visible', 'Sitede göster'), text(x, 'date', 'Tarih'), both(x, 'title', 'Başlık'), both(x, 'text', 'Yazı'), field('Fotoğraf ve videolar', mediaList(x.media))] })], 'Geliştirme notları ve duyurular. Hiç haber yokken bölüm sitede ve menüde görünmez.'],
  ['Giriş', 'top', () => [both(D.hero, 'intro', 'Logonun altındaki yazı')]],
  ['Stüdyo', 'studio', () => [both(D.studio, 'text', 'Tanıtım yazısı'), field('Ekip (isteğe bağlı)', items(D.studio.team, { title: x => x.name, make: () => ({ name: '', role: bi(), photo: '' }), add: 'Kişi ekle', body: x => [text(x, 'name', 'Ad'), both(x, 'role', 'Görev'), single(x, 'photo', 'Fotoğraf', ['image'])] }))]],
  ['İletişim', 'contact', () => [both(D.contact, 'title', 'Başlık'), both(D.contact, 'text', 'Yazı'), field('Bağlantılar', items(D.contact.links, { title: x => name(x.label), make: () => ({ label: bi(), text: '', url: '' }), add: 'Bağlantı ekle', body: x => [both(x, 'label', 'Etiket'), text(x, 'text', 'Görünen yazı'), text(x, 'url', 'Adres', 'https://… / mailto:…')] }))]],
  ['Bölümler', 'top', () => [items(D.sections, { fixed: true, title: x => name(x.nav), body: x => [check(x, 'visible', 'Sitede göster'), both(x, 'nav', 'Menüdeki adı'), x.title && both(x, 'title', 'Bölüm başlığı')] })], 'Sırayı değiştirince hem sayfa hem menü değişir.'],
  ['Görünüm', 'top', () => [color(D.theme, 'accent', 'Logodaki nokta ve vurgu'), color(D.theme, 'ink', 'Yazı ve iletişim bölümü'), color(D.theme, 'paper', 'Sayfa zemini'),
    h('button', { type: 'button', class: 'add', onclick: () => { Object.assign(D.theme, { accent: '#f28c2e', ink: '#202020', paper: '#ffffff' }); touch(); draw(); } }, 'Varsayılan renklere dön')], 'Oyunların rengi Oyunlar sekmesinde.'],
  ['Genel', 'top', () => [both(D.meta, 'title', 'Tarayıcı sekmesindeki başlık'), both(D.meta, 'description', 'Google açıklaması'), text(D.meta, 'url', 'Sitenin adresi (paylaşım görseli için)', 'https://….github.io/…/'), single(D.meta, 'shareImage', 'Paylaşım görseli', ['image']),
    check(D.meta, 'autoLang', 'Dili ziyaretçinin tarayıcısına göre seç'), select(D.meta, 'defaultLang', 'Ana dil', [['tr', 'Türkçe'], ['en', 'İngilizce']]), both(D.footer, 'text', 'En alttaki yazı'), both(D.labels, 'status', '"Durum" yazısı'), both(D.labels, 'details', '"Özellikler" yazısı')]]
];
function draw() {
  const m = $('#form'), y = m.scrollTop, [title, , make, note] = TABS[tab];
  m.replaceChildren(h('h2', {}, title), h('p', { class: 'note' }, (note ? note + ' ' : '') + (tab === 0 ? 'Yazılarda **kalın** ve [yazı](link) kullanabilirsin.' : '')), ...make());
  m.scrollTop = y;
  $('#tabs').replaceChildren(...TABS.map(([t, id], i) => h('button', { type: 'button', ...(i === tab ? { 'aria-current': 'page' } : {}), onclick: () => { tab = i; draw(); m.scrollTop = 0; jump(id); } }, t)));
}
function jump(id) { const w = $('iframe').contentWindow; w.document.getElementById(id)?.scrollIntoView({ behavior: 'instant' }); }

/* ---------- top bar ---------- */
const publish = guard(async () => {
  if (dirty && !await save()) return;
  const g = await api('/api/git'), d = $('#dlg');
  const close = h('button', { type: 'button', onclick: () => d.close() }, 'Vazgeç');
  if (!g.ok) { fill(d, h('h3', {}, 'Henüz yayınlanamıyor'), h('p', {}, g.error), h('p', {}, 'Değişikliklerin kayıtlı, bir şey kaybolmadı.'), h('div', { class: 'end' }, close)); return d.showModal(); }
  const none = !g.changes.length && !g.ahead;
  const msg = h('input', { type: 'text', value: 'Site içeriği güncellendi', 'aria-label': 'Not' });
  const go = h('button', { type: 'button', class: 'go', disabled: none, onclick: guard(async () => {
    go.disabled = close.disabled = true; go.textContent = 'Yayınlanıyor…';
    try { await api('/api/publish', { message: msg.value }); d.close(); toast('Yayınlandı. Site birkaç dakika içinde güncellenir.'); }
    catch (e) { d.close(); throw e; }
  }) }, 'Yayınla');
  fill(d, h('h3', {}, none ? 'Yayınlanacak değişiklik yok' : 'GitHub\'a gönderilecekler'), h('p', {}, (g.remote || 'GitHub adresi tanımlı değil') + (g.branch ? ', dal: ' + g.branch : '')),
    g.missing.length ? h('div', { class: 'warn' }, 'Şu dosyalar klasörde yok, sitede boş görünür: ' + g.missing.join(', ')) : null,
    g.changes.length ? h('ul', {}, g.changes.map(c => h('li', {}, h('span', {}, c.path), h('span', {}, c.state)))) : g.ahead ? h('p', {}, g.ahead + ' commit gönderilmeyi bekliyor.') : null,
    none ? null : field('Commit notu', msg), h('div', { class: 'end' }, close, go));
  d.showModal();
});
const history_ = guard(async () => {
  const list = await api('/api/backups'), d = $('#dlg');
  fill(d, h('h3', {}, 'Yedekler'), h('p', {}, list.length ? 'Her kayıttan önceki hal burada durur (son 50). Birini açınca hemen kaydedilmez, önce bakabilirsin.' : 'Henüz yedek yok. İlk kaydından sonra burada görünür.'),
    list.length ? h('ul', {}, list.map(n => h('li', {}, h('span', {}, n.replace('_', ' ').replace(/-(\d\d)-(\d\d)$/, ':$1:$2')), h('button', { type: 'button', onclick: guard(async () => { await sync(); D = await api('/api/backups/' + n); d.close(); draw(); await sync(); toast('Yedek açıldı. Kalıcı olması için Kaydet.'); }) }, 'Aç')))) : null,
    h('div', { class: 'end' }, h('button', { type: 'button', onclick: () => d.close() }, 'Kapat')));
  d.showModal();
});
$('#save').onclick = save; $('#undo').onclick = undo; $('#publish').onclick = publish; $('#history').onclick = history_;
$('#eye').onclick = e => { const s = document.body.classList.toggle('solo'); e.target.setAttribute('aria-pressed', !s); fit(); };
let width = 0;
const fit = () => {
  const b = $('#frame').getBoundingClientRect(), f = $('iframe'), w = width || Math.max(1200, b.width), k = Math.min(1, b.width / w);
  Object.assign(f.style, { width: w + 'px', height: b.height / k + 'px', transform: `scale(${k})`, left: Math.max(0, (b.width - w * k) / 2) + 'px' });
};
$('.sizes').onclick = e => { const b = e.target.closest('button'); if (!b) return; width = +b.dataset.w; document.querySelectorAll('.sizes button').forEach(x => x.setAttribute('aria-pressed', x === b)); fit(); };
new ResizeObserver(fit).observe($('#frame'));
addEventListener('keydown', e => {
  const typing = /INPUT|TEXTAREA|SELECT/.test(e.target.tagName);
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') { e.preventDefault(); save(); }
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z' && !typing) { e.preventDefault(); undo(); }
});
['dragover', 'drop'].forEach(t => addEventListener(t, e => { if (!e.defaultPrevented) e.preventDefault(); }));   // a missed drop must not open the file
addEventListener('beforeunload', e => { if (dirty) e.preventDefault(); });
guard(async () => { D = await api('/api/content'); last = saved = JSON.stringify(D); await api('/api/draft', D); draw(); status(); refresh(); })();
