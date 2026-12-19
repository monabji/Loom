// Bib lives entirely on the landing page. A refresh starts a new friendship.
(() => {
  const heading = document.querySelector('h1');
  const dot = document.createElement('span');
  dot.textContent = '.';
  heading.replaceChildren(heading.textContent.slice(0, -1), dot);
  const motion = matchMedia('(prefers-reduced-motion: reduce)');
  const mobile = matchMedia('(max-width: 600px)');
  const modal = document.querySelector('dialog');
  const star = document.querySelector('#screensaver');
  const links = [...document.querySelectorAll('.downloads a')];

  const home = document.createElement('div');
  home.id = 'bib-home';
  home.innerHTML = `
    <button id="tex-beetle" aria-label="Pet Bib, the TeX beetle" aria-description="Tap to chat, hold to pet, or drag to explore.">
      <svg viewBox="0 0 24 24" shape-rendering="crispEdges" aria-hidden="true">
        <g class="wings" fill="#253b42">
          <g class="up">
            <path d="M9 1h5v2h2v6h-2v3h-4V8H8V3h1z"/>
            <path fill="#94cdd6" d="M10 2h3v2h2v4h-2v3h-2V7h-1z"/>
            <path d="M1 3h6v1h2v2h2v2h2v5H7v-2H4V9H2V7H1z"/>
            <path fill="#c5f3e9" d="M2 4h5v1h1v2h2v2h2v3H8v-2H5V8H3V7H2z"/>
            <path fill="white" d="M3 5h3v1H3zm3 1h2v1H6z"/>
          </g>
          <g class="down">
            <path d="M4 6h8v2h2v4H6v-2H4z"/>
            <path fill="#94cdd6" d="M5 7h6v2h2v2H7V9H5z"/>
            <path d="M0 10h4V9h5v1h3v4H8v1H2v-1H0z"/>
            <path fill="#c5f3e9" d="M1 11h4v-1h3v1h3v2H7v1H2v-1H1z"/>
          </g>
        </g>
        <g class="feet" fill="var(--bib-edge)">
          <path d="M5 20h2v3H4v-1h1zm5 0h2v3H9v-1h1zm7 0h2v2h1v1h-3z"/>
        </g>
        <g class="body">
          <path fill="var(--bib-edge)" d="M1 15h1v-2h2v-2h2v-1h7v1h3v2h2v6h-2v2h-3v1H5v-1H3v-1H1z"/>
          <path fill="#236856" d="M2 15h1v-2h2v-1h2v-1h6v1h2v2h1v5h-3v2H5v-1H3v-1H2z"/>
          <path fill="#55b58e" d="M2 15h1v-2h2v-1h2v-1h6v1h1v4h-2v2H9v1H4v-1H2z"/>
          <path fill="#baf4bf" d="M4 14h2v-1h2v-1h3v1H8v1H6v1H4z"/>
          <path fill="#193f39" d="M4 16h2v2H4zm4-2h3v3H8zm0 5h2v1H8z"/>
          <path class="feelers" fill="var(--bib-edge)" d="M14 6h2v2h-2zm2 2h1v3h-1zm5-3h2v2h-2zm-1 2h1v2h-1zm-1 2h1v2h-1z"/>
          <path fill="var(--bib-edge)" d="M11 13h1v-2h2v-1h6v1h2v2h1v7h-2v1h-2v1h-6v-1h-2v-1h-1v-5h1z"/>
          <path fill="#242c35" d="M12 13h1v-1h2v-1h5v1h1v1h1v6h-2v1h-2v1h-5v-1h-1v-1h-1v-4h1z"/>
          <path fill="#ff9d93" d="M12 17h2v1h-2zm8 0h2v1h-2z"/>
          <g fill="#fff9e7">
            <path class="eyes" d="M14 13h2v3h-2zm5 0h2v3h-2z"/>
            <path class="closed" d="M13 16h3v1h-3zm6 0h3v1h-3z"/>
            <path class="joy" d="M13 15h1v-1h1v1h1v1h-1v-1h-1v1h-1zm6 0h1v-1h1v1h1v1h-1v-1h-1v1h-1z"/>
            <path d="M16 17h1v1h1v-1h1v1h-1v1h-1v-1h-1z"/>
          </g>
          <g class="cap">
            <path fill="#191c35" d="M9 6h3V5h3V4h5v1h2v1h2v2h-3v3h-7V9h-2V8H9z"/>
            <path fill="#6660a2" d="M11 7h3V6h3V5h2v1h2v1h1v1h-4v1h-3V8h-4z"/>
            <path fill="#f4bd53" d="M17 6h2v1h-2zm-4 1h4v1h-4zm-1 1h1v3h-1zm-1 3h2v2h-2z"/>
          </g>
        </g>
      </svg>
      <span class="speech" aria-live="polite"></span>
    </button>
    <button class="snack" hidden></button>`;
  document.body.append(home);
  const bib = home.querySelector('#tex-beetle');
  const speech = home.querySelector('.speech');
  const snack = home.querySelector('.snack');
  const sprite = home.querySelector('svg');

  // Draw without replacement, including across the seam between two decks.
  function deck(lines) {
    let bag = [], previous;
    return () => {
      if (!bag.length) bag = [...lines];
      let i = Math.floor(Math.random() * bag.length);
      if (bag[i] === previous && bag.length > 1) i = (i + 1) % bag.length;
      [previous] = bag.splice(i, 1);
      return previous;
    };
  }
  const chat = deck([
    'I live in the margins.', 'Have you seen my other brace?', 'I ate a footnote once.',
    'My surname is TeX.', 'My favourite key? Escape.', 'You can pick me up!',
    'Hold me for a scritch?', 'Psst. I know where the full stop goes.',
    'My thesis is six pixels long.', 'I taught the cursor to blink.',
    'I’m peer reviewed. By a moth.', 'I sleep between the lines.',
    'My bed is a matchbox. It’s TeX sized.', 'I put the bug in debugging.',
    'My antennae pick up citations.', 'Where do lost brackets go?',
    'My first word was “ibid.”', 'Try dragging me to the logo.',
    'I dream in italics.', 'I found a crumb in Appendix B.',
    'You write. I’ll keep watch.', 'Is it too late to change my major?',
    'I’m a very small caps enthusiast.', 'Your paper smells like fresh ink.',
    'I have six feet and no footnotes.', 'I filed my taxes in LaTeX.',
    'I’m hiding from Reviewer 2.', 'The asterisk knows my secrets.',
    'I’m the corresponding beetle.', 'A little π, perhaps?',
  ]);
  const purr = deck(['Right between the antennae…', 'Brrrrrr ♡', 'Five stars. All yours.', 'I like you too.', 'Again, please!', 'I shall cite you forever.']);
  const invite = deck(['Download Loom? ♡', 'Take me home?', 'Room on your desk?', 'Write a page with me?', 'May I come too?', 'One paper together?']);
  const snacks = {
    'π': 'A slice of π!', '∞': 'Still chewing…', '∑': 'That adds up.', '√': 'Root vegetables!',
    'δ': 'Just a little change.', 'λ': 'Tastes like light.', '∫': 'Perfectly integrated.', 'ε': 'A tiny bite.',
  };
  const nextSnack = deck(Object.keys(snacks));
  let treat = 'π';
  let meals = 0, visits = 0, taps = 0, downloaded = false;
  let timer, idle, hold, trip, drag, suppressClick = false;
  const busy = () => document.hidden || modal.open || star.ariaPressed === 'true';
  const homeRect = () => home.getBoundingClientRect();

  function pose(state, words = '') {
    clearTimeout(timer);
    bib.className = state;
    speech.textContent = words;
    snack.hidden = true;
  }

  function reset() {
    clearTimeout(hold);
    drag = null;
    home.classList.remove('curious');
    trip?.cancel();
    trip = null;
    bib.style.transform = '';
    dot.style.opacity = '';
    pose('asleep');
    postpone();
  }

  function respond(words, state = 'happy', food = false) {
    pose(state, words);
    if (food) {
      snack.textContent = treat;
      snack.setAttribute('aria-label', 'Feed Bib ' + snack.textContent);
      snack.hidden = false;
    }
    timer = setTimeout(() => {
      if (snack.matches(':focus-visible')) return;
      pose('watching');
      timer = setTimeout(reset, 3200);
    }, food ? 8500 : 4200);
  }

  function burst(symbol) {
    if (motion.matches) return;
    for (let i = -1; i <= 1; i++) {
      const mote = document.createElement('i');
      mote.textContent = symbol;
      mote.setAttribute('aria-hidden', 'true');
      bib.append(mote);
      mote.animate([
        { transform: 'translate(0,0)', opacity: 1 },
        { transform: 'translate(' + (i * 24) + 'px,-' + (i ? 43 : 61) + 'px)', opacity: 0 }
      ], { duration: 950, delay: (i + 1) * 80, easing: 'ease-out', fill: 'both' }).onfinish = () => mote.remove();
    }
  }

  // Sample a continuous arc. Lift grows with distance, then fades at both
  // endpoints so the feet settle at the exact button edge on any screen.
  let destination;
  function flight(x, y, duration, arrive, returning = false) {
    destination = { x, y, duration };
    const r = homeRect();
    const lift = Math.min(92, Math.hypot(x, y) * .26, r.top + Math.min(0, y) - 2);
    const frames = Array.from({ length: 81 }, (_, i) => {
      const t = i / 80;
      const progress = t * t * (3 - 2 * t);
      const u = returning ? 1 - progress : progress;
      const arc = Math.sin(Math.PI * progress);
      const flutter = Math.sin(6 * Math.PI * progress) * arc;
      const dx = x * u;
      const dy = y * u - lift * arc * (returning ? .52 : 1) + 5 * flutter;
      const bank = Math.sign(x || 1) * arc * (returning ? -9 : 9) * (2 * t - 1);
      return { transform: 'translate3d(' + dx + 'px,' + dy + 'px,0) rotate(' + bank + 'deg)' };
    });
    trip?.cancel();
    trip = bib.animate(frames, { duration, fill: 'both' });
    trip.onfinish = arrive;
  }

  function returnHome(words) {
    pose('flying back');
    const { x, y, duration } = destination;
    flight(x, y, duration * .85, () => {
      reset();
      if (words) respond(words);
    }, true);
  }

  function visit() {
    if (downloaded || !links.length) return;
    if (busy() || motion.matches || !bib.matches('.asleep') || bib.matches(':focus-visible')) {
      setTimeout(visit, 12000);
      return;
    }
    setTimeout(visit, 180000 + Math.random() * 60000);
    const target = links[visits++ % links.length].getBoundingClientRect();
    if (target.top < 100 || target.bottom > innerHeight) return;
    const r = homeRect();
    pose('flying');
    flight(target.left - r.left, target.top - r.bottom + 2, 1720, () => {
      pose('perched');
      speech.textContent = invite();
      timer = setTimeout(() => returnHome(), 4600);
    });
  }

  function borrow() {
    if (busy() || motion.matches || !bib.matches('.asleep') || bib.matches(':focus-visible')) return;
    const r = homeRect(), target = dot.getBoundingClientRect();
    if (target.top < 0 || target.bottom > innerHeight) return;
    pose('flying thief');
    flight(target.left - r.left - (mobile.matches ? 6 : 42), target.bottom - r.bottom + 10, 2500, () => {
      dot.style.opacity = '0';
      returnHome('I borrowed it. I put it back!');
      bib.classList.add('carrying');
    });
  }

  function postpone() {
    clearTimeout(idle);
    if (!busy() && !motion.matches) idle = setTimeout(borrow, 90000);
  }

  snack.onclick = () => {
    const keyboard = snack.matches(':focus-visible');
    const bite = snack.textContent;
    pose('chewing');
    if (keyboard) bib.focus({ preventScroll: true });
    do { treat = nextSnack(); } while (treat === bite);
    meals++;
    const graduate = meals === 3;
    if (graduate) home.classList.add('graduate');
    burst(graduate ? '✦' : bite);
    timer = setTimeout(() => respond(graduate ? 'Dr Bib, PhD in Snacks.' : snacks[bite]), 480);
  };
  snack.onblur = () => {
    if (!snack.hidden && !drag) reset();
  };
  bib.onclick = event => {
    if (event.detail && suppressClick) return;
    reset();
    taps++;
    const words = taps === 1 ? 'I’m Bib! Can I have that π?' : chat();
    respond(words, taps % 2 ? 'awake' : 'happy', true);
    if (!motion.matches) sprite.animate([
      { transform: 'scale(1.12,.85)' }, { transform: 'translateY(-10px)' },
      { transform: 'scale(1.08,.92)' }, { transform: 'none' }
    ], { duration: 410, easing: 'ease-out' });
  };

  bib.onpointerdown = event => {
    if (event.button || !event.isPrimary || modal.open) return;
    reset();
    suppressClick = false;
    bib.setPointerCapture(event.pointerId);
    drag = { x: event.clientX, y: event.clientY };
    pose('watching');
    hold = setTimeout(() => {
      suppressClick = true;
      respond(purr());
      burst('♥');
    }, 480);
  };
  bib.onpointermove = event => {
    if (!drag || !event.isPrimary) return;
    const dx = event.clientX - drag.x, dy = event.clientY - drag.y;
    if (Math.hypot(dx, dy) < 7 && !drag.moving) return;
    clearTimeout(hold);
    suppressClick = drag.moving = true;
    pose('held');
    const r = homeRect();
    drag.dx = Math.max(-r.left, Math.min(dx, innerWidth - r.right));
    drag.dy = Math.max(-r.top, Math.min(dy, innerHeight - r.bottom));
    bib.style.transform = 'translate(' + drag.dx + 'px,' + drag.dy + 'px)';
  };
  bib.onpointerup = event => {
    if (!drag || !event.isPrimary) return;
    clearTimeout(hold);
    const release = drag;
    drag = null;
    if (!release.moving) return;
    const target = document.elementsFromPoint(event.clientX, event.clientY).find(el => !home.contains(el));
    const words = target?.closest('#logo') ? 'I fit between the o’s!' :
      target?.closest('#screensaver') ? 'That’s my lucky star!' :
      target?.closest('.downloads') ? 'Pack my little suitcase?' :
      target?.closest('h1') ? 'Careful with the full stop.' :
      target?.closest('#theme') ? 'I glow in the dark.' : 'Wheee!';
    bib.style.transform = '';
    if (motion.matches) return respond(words);
    destination = { x: release.dx, y: release.dy, duration: 1050 };
    returnHome(words);
  };
  // Peek out when a mouse approaches, without moving the hit target.
  window.addEventListener('pointermove', event => {
    if (event.pointerType !== 'mouse' || motion.matches || drag || trip) return;
    const r = homeRect();
    const dx = event.clientX - r.left - 24;
    const dy = event.clientY - r.top - 24;
    const near = Math.hypot(dx, dy) < 125;
    home.classList.toggle('curious', near);
    if (near) {
      home.style.setProperty('--look-x', Math.sign(dx) * (mobile.matches ? -1 : 1) + 'px');
      home.style.setProperty('--look-y', Math.sign(dy) + 'px');
    }
  }, { passive: true });
  document.addEventListener('pointerleave', () => home.classList.remove('curious'));
  bib.onpointercancel = reset;
  bib.oncontextmenu = event => event.preventDefault();
  for (const link of links) link.addEventListener('click', () => {
    downloaded = true;
    reset();
  });
  document.querySelector('#theme').addEventListener('click', () => {
    reset();
    respond(document.documentElement.dataset.theme === 'dark' ? 'Firefly mode!' : 'Good morning, sunshine!');
  });
  for (const name of ['pointermove', 'pointerdown', 'keydown']) {
    window.addEventListener(name, event => {
      if (bib.matches('.thief,.carrying') || event.key === 'Escape') reset();
      else postpone();
    }, { passive: true });
  }
  for (const name of ['resize', 'scroll']) window.addEventListener(name, reset, { passive: true });
  document.addEventListener('visibilitychange', reset);
  motion.addEventListener('change', reset);
  new MutationObserver(reset).observe(modal, { attributes: true, attributeFilter: ['open'] });
  new MutationObserver(reset).observe(star, { attributes: true, attributeFilter: ['aria-pressed'] });
  reset();
  setTimeout(visit, 6500);
})();
