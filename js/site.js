(() => {
  const $ = (id) => document.getElementById(id);
  const root = document.documentElement;
  const calm = matchMedia('(prefers-reduced-motion: reduce)');

  /* ---------- Light and dark ---------- */
  const modeBtn = $('mode-btn');
  const setMode = (mode) => {
    root.dataset.mode = mode;
    // Phones tint the browser's own bar to match the page
    document.querySelector('meta[name="theme-color"]').content = getComputedStyle(root).getPropertyValue('--color-bg').trim();
    modeBtn.setAttribute('aria-label', `Switch to ${mode === 'dark' ? 'light' : 'dark'} mode`);
  };
  setMode(root.dataset.mode);
  modeBtn.addEventListener('click', () => {
    const mode = root.dataset.mode === 'dark' ? 'light' : 'dark';
    try { localStorage.setItem('apps-mode', mode); } catch {}
    const fades = document.startViewTransition && !calm.matches && document.visibilityState === 'visible';
    if (!fades) { setMode(mode); return; }
    const fade = document.startViewTransition(() => setMode(mode));
    [fade.ready, fade.finished].forEach((p) => p.catch(() => {})); // a quick second press skips the first fade
  });

  /* ---------- Tooltips for icon-only buttons: data-tip's text, or else the button's label ---------- */
  const tip = $('tip');
  const anchors = CSS.supports('anchor-name: --a');
  let tipFor = null;
  const tipText = (el) => el.dataset.tip || el.getAttribute('aria-label');
  const hideTip = () => tip.classList.remove('is-on');
  const showTip = (el) => {
    if (tipFor) tipFor.style.anchorName = '';
    tipFor = el;
    tip.textContent = tipText(el);
    if (anchors) el.style.anchorName = '--tip';
    else {
      const r = el.getBoundingClientRect();
      tip.style.left = `${Math.max(8, Math.min(innerWidth - tip.offsetWidth - 8, r.left + r.width / 2 - tip.offsetWidth / 2))}px`;
      tip.style.top = `${r.bottom + tip.offsetHeight + 16 > innerHeight ? r.top - tip.offsetHeight - 16 : r.bottom}px`;
    }
    tip.classList.add('is-on');
  };
  const tipped = (e) => e.target.closest('[data-tip]');
  document.addEventListener('pointerover', (e) => { const el = tipped(e); if (el && e.pointerType !== 'touch') showTip(el); });
  document.addEventListener('pointerout', (e) => { const el = tipped(e); if (el && !el.contains(e.relatedTarget)) hideTip(); });
  document.addEventListener('focusin', (e) => { const el = tipped(e); if (el && el.matches(':focus-visible')) showTip(el); else hideTip(); });
  document.addEventListener('focusout', hideTip);
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') hideTip(); });
  // A press can change what the button says next, or leave it with nowhere to go
  document.addEventListener('click', () => requestAnimationFrame(() => { if (!tipFor) return; if (tipFor.disabled) hideTip(); else if (tip.classList.contains('is-on')) tip.textContent = tipText(tipFor); }));

  /* ---------- App cards: one copy of the #app-card template for each app in data/apps.json, in that order.
     Any detail an app leaves out is left off its card. ---------- */
  const card = (app) => {
    // Imported rather than cloned: a template's own copies don't load their pictures, so they'd look finished
    const el = document.importNode($('app-card').content.firstElementChild, true);
    el.id = app.id;
    el.style.setProperty('--art', app.colour);
    el.querySelectorAll('[data-text]').forEach((n) => { app[n.dataset.text] ? (n.textContent = app[n.dataset.text]) : n.remove(); });
    el.querySelectorAll('[data-link]').forEach((a) => { app[a.dataset.link] ? (a.href = app[a.dataset.link]) : a.remove(); });
    el.querySelectorAll('.slide__legal a').forEach((a) => a.setAttribute('aria-label', `${app.name} ${a.textContent}`));
    const points = el.querySelector('.ticks');
    (app.points || []).forEach((point) => {
      const li = document.createElement('li');
      li.textContent = point;
      points.append(li);
    });
    if (!points.children.length) points.remove();
    const img = el.querySelector('img');
    img.src = app.image;
    if (!img.complete) {
      const spinner = $('loading').querySelector('.spinner').cloneNode(true);
      spinner.removeAttribute('role');
      spinner.setAttribute('aria-hidden', 'true');
      img.after(spinner);
      img.addEventListener('load', () => { spinner.remove(); img.classList.add('img-loaded'); }, { once: true });
      img.addEventListener('error', () => spinner.remove(), { once: true });
    }
    return el;
  };

  fetch('data/apps.json')
    .then((res) => { if (!res.ok) throw new Error(`apps.json: ${res.status}`); return res.json(); })
    .then((apps) => {
      $('track').replaceChildren(...apps.map(card));
      $('loading').hidden = true;
      $('slider').hidden = false;
      slider();
    })
    .catch((error) => { console.error(error); $('loading').hidden = $('slider').hidden = true; $('notice').hidden = false; });

  /* ---------- Moving between cards: swipe (native scrolling), buttons, dots and arrow keys. Everything here is
     counted from the cards, and the controls stay hidden while there is only one. ---------- */
  function slider() {
    const track = $('track'), prev = $('prev'), next = $('next'), dots = $('dots');
    const slides = [...track.children];
    const titles = slides.map((s) => s.querySelector('h2').textContent);
    slides.forEach((s, i) => {
      s.setAttribute('aria-roledescription', 'slide');
      s.setAttribute('aria-label', `${titles[i]}, ${i + 1} of ${slides.length}`);
    });
    if (slides.length < 2) { track.removeAttribute('tabindex'); return; }

    $('controls').hidden = false;
    track.setAttribute('aria-label', 'Apps: use the arrow keys or the buttons to move between them');
    const left = (s) => s.offsetLeft - slides[0].offsetLeft;
    const dotEls = titles.map((title, i) => {
      const dot = document.createElement('button');
      dot.type = 'button';
      dot.className = 'slider__dot';
      dot.dataset.tip = title;
      dot.setAttribute('aria-label', title);
      dot.addEventListener('click', () => show(i));
      dots.append(dot);
      return dot;
    });

    let target = null; // the card a button or key asked for, so quick presses keep counting while the track still scrolls
    let shown = 0; // kept so a resize stays on the same card
    const at = () => slides.reduce((best, s, i) => (Math.abs(left(s) - track.scrollLeft) < Math.abs(left(slides[best]) - track.scrollLeft) ? i : best), 0);
    const aim = (btn, word, i) => {
      btn.disabled = !slides[i];
      btn.dataset.tip = titles[i] || ''; // the tooltip is the app it leads to; the label keeps the direction too
      btn.setAttribute('aria-label', titles[i] ? `${word} app: ${titles[i]}` : `${word} app`);
    };
    const sync = () => {
      shown = target ?? at();
      if (target !== null && at() === target) target = null;
      dotEls.forEach((d, i) => (i === shown ? d.setAttribute('aria-current', 'true') : d.removeAttribute('aria-current')));
      aim(prev, 'Previous', shown - 1);
      aim(next, 'Next', shown + 1);
    };
    const show = (i) => {
      target = Math.max(0, Math.min(slides.length - 1, i));
      track.scrollTo({ left: left(slides[target]), behavior: calm.matches ? 'auto' : 'smooth' });
      sync();
    };
    prev.addEventListener('click', () => show(shown - 1));
    next.addEventListener('click', () => show(shown + 1));
    track.addEventListener('keydown', (e) => {
      if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return;
      e.preventDefault();
      show(shown + (e.key === 'ArrowRight' ? 1 : -1));
    });
    track.addEventListener('pointerdown', () => { target = null; }, { passive: true }); // a swipe takes over from a pending button target
    track.addEventListener('scrollend', () => { target = null; sync(); });
    track.addEventListener('scroll', () => requestAnimationFrame(sync), { passive: true });
    addEventListener('resize', () => { track.scrollTo({ left: left(slides[shown]), behavior: 'instant' }); sync(); });
    sync();
  }
})();
