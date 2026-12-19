const dialog = document.querySelector('dialog');
const video = dialog.querySelector('video');
const editor = document.querySelector('#editor');
const source = editor.querySelector('pre');
const pointer = document.querySelector('#pointer');
const build = document.querySelector('#build');
const closeButton = document.querySelector('#close');
const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
const ease = 'cubic-bezier(.2,.8,.2,1)';
let article;
let frame;

// Only the preview is synthetic. Its words come from the article they fly into.
function preview(article) {
  const heading = article.querySelector('h2').textContent;
  const sentence = article.querySelector('p').textContent.split('. ')[0].replace(/\.$/, '');
  const link = article.querySelector('a');
  const lines = ['\\documentclass{article}'];
  if (link) lines.push('\\usepackage{hyperref}');
  lines.push('\\begin{document}', `\\section*{${heading}}`, sentence + '.');
  if (link) lines.push(`\\href{${link.href}}{${link.textContent.split(' ')[0]}}`);
  lines.push('\\end{document}');
  return lines.join('\n');
}

function typePreview() {
  const tokens = preview(article).match(/\\\w+\*?|[{}]|\s+|[^\\{}\s]+/g);
  const letters = [];
  let elapsed = 0;
  source.replaceChildren();
  for (const token of tokens) {
    if (!token.trim()) {
      source.append(token);
      elapsed += token.includes('\n') ? 70 : 3;
      continue;
    }
    const word = document.createElement('span');
    if (/^[{}]$/.test(token)) word.className = 'brace';
    else if (token.startsWith('\\')) word.className = 'command';
    else if (token.startsWith('https://') || /^\d/.test(token)) word.className = 'option';
    for (const char of token) {
      const span = document.createElement('span');
      span.textContent = char;
      span.style.visibility = 'hidden';
      word.append(span);
      letters.push({ span, at: elapsed });
      elapsed += word.className ? 5 : 10;
    }
    source.append(word);
  }

  // Reserve the finished lines from the start so Build never jumps while typing.
  const start = performance.now() + 130;
  const speed = Math.max(1, elapsed / 1350);
  let index = 0;
  function tick(now) {
    while (index < letters.length && letters[index].at <= (now - start) * speed) {
      if (index) letters[index - 1].span.classList.remove('caret');
      const { span } = letters[index++];
      span.style.visibility = '';
      span.classList.add('caret');
    }
    if (index < letters.length) frame = requestAnimationFrame(tick);
    else clickBuild();
  }
  frame = requestAnimationFrame(tick);
}

async function clickBuild() {
  const x = build.offsetLeft + build.offsetWidth * 0.72;
  const y = build.offsetTop + build.offsetHeight * 0.55;
  const travel = Math.min(240, editor.clientWidth - x - 30);
  const at = (dx, dy) => `translate(${x + dx}px,${y + dy}px)`;
  const flight = pointer.animate(
    [
      { transform: at(travel, -115), opacity: 0 },
      { transform: at(travel * 0.78, -62), opacity: 1, offset: 0.25 },
      { transform: at(9, -1), opacity: 1, offset: 0.76 },
      { transform: at(0, 0), opacity: 1 },
    ],
    { duration: 420, easing: 'ease-in-out', fill: 'forwards' },
  );
  // Closing or using Build manually cancels the rest of this sequence.
  if (!(await flight.finished.catch(() => null))) return;
  build.classList.add('pressed');
  const press = build.animate(
    [{ transform: 'scale(1)' }, { transform: 'scale(.91)' }, { transform: 'scale(1)' }],
    { duration: 220, easing: 'ease-in-out' },
  );
  if (!(await press.finished.catch(() => null))) return;
  const fade = [pointer, build, ...source.querySelectorAll('.command, .caret')].map((node) =>
    node.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 145, fill: 'forwards' }),
  );
  if (await Promise.all(fade.map((a) => a.finished)).catch(() => null)) typeset();
}

function stopPreview() {
  cancelAnimationFrame(frame);
  build.classList.remove('pressed');
  for (const animation of editor.getAnimations({ subtree: true })) animation.cancel();
  editor.hidden = true;
}

function typeset() {
  const height = dialog.offsetHeight;
  const positions = new Map();
  const origin = editor.getBoundingClientRect();
  for (const word of source.querySelectorAll(':scope > span:not(.command):not(.brace)')) {
    const rect = word.getBoundingClientRect();
    if (!positions.has(word.textContent)) positions.set(word.textContent, []);
    positions.get(word.textContent).push({
      x: rect.left - origin.left,
      y: rect.top - origin.top + rect.height / 2,
      width: rect.width,
    });
  }
  stopPreview();
  article.hidden = false;
  closeButton.focus({ preventScroll: true });
  dialog.scrollTop = 0;

  // Measure the printed words in their final layout, then start them at their
  // matching TeX positions. The rest of the copy follows in reading order.
  const words = [];
  for (const line of article.querySelectorAll(':scope > :is(h2,p,a)')) {
    const parts = line.textContent.split(/(\s+)/).map((text) => {
      if (!text.trim()) return text;
      const word = document.createElement('span');
      word.textContent = text;
      words.push(word);
      return word;
    });
    line.replaceChildren(...parts);
  }
  const page = article.getBoundingClientRect();
  const rects = words.map((word) => word.getBoundingClientRect());
  const endHeight = dialog.offsetHeight;
  dialog.animate([{ height: height + 'px' }, { height: endHeight + 'px' }], {
    duration: 580,
    easing: ease,
  });
  const animations = words.map((word, i) => {
    const rect = rects[i];
    const from = positions.get(word.textContent)?.shift();
    const x = from ? from.x + page.left - rect.left : 0;
    const y = from ? from.y + page.top - rect.top - rect.height / 2 : 14;
    const scale = from ? from.width / rect.width : 1;
    return word.animate(
      [
        { transform: `translate(${x}px,${y}px) scale(${scale})`, opacity: from ? 0.78 : 0 },
        { transform: 'none', opacity: 1 },
      ],
      {
        delay: from ? i * 4 : 150 + i * 6,
        duration: from ? 580 : 380,
        easing: ease,
        fill: 'backwards',
      },
    );
  });
  const printed = article;
  Promise.all(animations.map((a) => a.finished)).then(
    () => restoreText(printed),
    () => {},
  );
}

function restoreText(page) {
  for (const line of page.querySelectorAll(':scope > :is(h2,p,a)'))
    line.textContent = line.textContent;
}

function openSection(page) {
  const film = page === 'film';
  document.querySelector('#title').textContent = film ? '' : page + '.tex';
  video.hidden = !film;
  article = film ? null : document.getElementById(page);
  editor.hidden = film || reducedMotion.matches;
  if (article) article.hidden = !editor.hidden;
  dialog.showModal();
  dialog.scrollTop = 0;
  if (film) {
    video.play().catch(() => {}); // Native controls remain available.
  } else if (!editor.hidden) typePreview();
}

document.querySelectorAll('[data-page]').forEach((button) => {
  button.onclick = () => openSection(button.dataset.page);
});
build.onclick = () => {
  stopPreview();
  article.hidden = false;
  closeButton.focus();
};
closeButton.onclick = closeSection;
dialog.oncancel = (event) => {
  event.preventDefault();
  closeSection();
};
function closeSection() {
  dialog.close();
  if (dialog.contains(document.activeElement)) document.activeElement.blur();
  stopPreview();
  video.pause();
  easter.hidden = true;
  if (article) {
    for (const animation of dialog.getAnimations({ subtree: true })) animation.cancel();
    restoreText(article);
    article.hidden = true;
  }
}

const theme = document.querySelector('#theme');
const systemDark = matchMedia('(prefers-color-scheme: dark)');
const root = document.documentElement;
let preference = root.dataset.theme;
function applyTheme() {
  root.dataset.theme = preference || (systemDark.matches ? 'dark' : 'light');
  theme.setAttribute('aria-pressed', String(root.dataset.theme === 'dark'));
}
applyTheme();
systemDark.addEventListener('change', applyTheme);
theme.onclick = () => {
  preference = root.dataset.theme === 'dark' ? 'light' : 'dark';
  applyTheme();
  try {
    localStorage.setItem('loom-theme', preference);
  } catch {}
};

const easter = document.querySelector('#easter');
const texSource = document.querySelector('#tex');
function highlightTex() {
  const tex = texSource.textContent;
  texSource.replaceChildren();
  const pattern = /(%[^\n]*|\\[a-zA-Z]+\*?|\\.|[{}]|\[[^\]]*\]|\b\d+(?:\.\d+)?\b)/g;
  let offset = 0;
  for (const match of tex.matchAll(pattern)) {
    if (match.index > offset) texSource.append(tex.slice(offset, match.index));
    const token = document.createElement('span');
    token.className = match[0].startsWith('%')
      ? 'comment'
      : match[0].startsWith('\\')
        ? 'command'
        : /^[{}]$/.test(match[0])
          ? 'brace'
          : 'option';
    token.textContent = match[0];
    texSource.append(token);
    offset = match.index + match[0].length;
  }
  texSource.append(tex.slice(offset));
}
highlightTex();
document.querySelector('#download-tex').href =
  'data:text/plain;charset=utf-8,' + encodeURIComponent(texSource.textContent);
document.querySelector('#logo').onclick = () => {
  article = null;
  editor.hidden = video.hidden = true;
  document.querySelector('#title').textContent = 'landing.tex';
  easter.hidden = false;
  dialog.showModal();
  dialog.scrollTop = 0;
};

document.addEventListener('keydown', (event) => {
  if (
    dialog.open ||
    event.repeat ||
    event.ctrlKey ||
    event.altKey ||
    event.metaKey ||
    event.isComposing ||
    event.target.isContentEditable ||
    event.target.matches('input, textarea, select')
  )
    return;
  const key = event.key.toLowerCase();
  if (key === ' ' && event.target.matches('button, a')) return;
  const page = new Map([
    ['a', 'about'],
    ['g', 'github'],
    [' ', 'film'],
  ]).get(key);
  if (page) {
    event.preventDefault();
    openSection(page);
  }
});

// Draw only on impact. Between collisions the browser just moves the same glyph.
async function startScreensaver() {
  const layer = document.querySelector('#symbols');
  const toggle = document.querySelector('#screensaver');
  const symbols = [
    ['∮', 'LoomOperators'],
    ['℧', 'LoomAMS'],
    ['℘', 'ComputerModern'],
    ['⊛', 'LoomAMS'],
    ['ℏ', 'ComputerModern'],
    ['⋔', 'LoomAMS'],
    ['⨂', 'LoomOperators'],
    ['ℶ', 'LoomAMS'],
    ['∡', 'LoomAMS'],
    ['⨀', 'LoomOperators'],
    ['ℵ', 'ComputerModern'],
    ['∁', 'LoomAMS'],
  ];
  await Promise.all(
    [...new Set(symbols.map(([, font]) => font))].map((font) =>
      document.fonts.load('80px ' + font),
    ),
  );
  const movers = [];
  let last, request;

  function spawn(index, x, y, dx, dy) {
    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d');
    layer.append(canvas);
    let width, height;
    canvas.onclick = () => {
      // Vary the angle so repeated splits don't stack on the same path.
      const angle = Math.atan2(dy, dx) + Math.PI * (0.55 + Math.random() * 0.4);
      spawn(index, x, y, Math.cos(angle), Math.sin(angle));
    };
    function draw() {
      const [glyph, family] = symbols[index];
      const font = '100px ' + family;
      ctx.font = font;
      const metrics = ctx.measureText(glyph);
      const w = metrics.actualBoundingBoxLeft + metrics.actualBoundingBoxRight;
      const h = metrics.actualBoundingBoxAscent + metrics.actualBoundingBoxDescent;
      const size = Math.min(108, innerWidth * 0.14, innerHeight * 0.14);
      const scale = size / Math.max(w, h);
      const ratio = devicePixelRatio;
      width = Math.ceil(w * scale) + 2;
      height = Math.ceil(h * scale) + 2;
      canvas.width = Math.ceil(width * ratio);
      canvas.height = Math.ceil(height * ratio);
      canvas.style.width = width + 'px';
      canvas.style.height = height + 'px';
      ctx.scale(ratio * scale, ratio * scale);
      ctx.font = font;
      ctx.fillText(
        glyph,
        metrics.actualBoundingBoxLeft + 1 / scale,
        metrics.actualBoundingBoxAscent + 1 / scale,
      );

      x = Math.max(0, Math.min(x, innerWidth - width));
      y = Math.max(0, Math.min(y, innerHeight - height));
    }

    function move(step) {
      x += dx * step;
      y += dy * step;
      const side = x <= 0 || x + width >= innerWidth;
      const end = y <= 0 || y + height >= innerHeight;
      if (side || end) {
        const oldWidth = width,
          oldHeight = height;
        if (side) dx *= -1;
        if (end) dy *= -1;
        index = (index + 1) % symbols.length;
        const cx = x + oldWidth / 2,
          cy = y + oldHeight / 2;
        draw();
        x = side
          ? dx > 0
            ? 0
            : innerWidth - width
          : Math.max(0, Math.min(cx - width / 2, innerWidth - width));
        y = end
          ? dy > 0
            ? 0
            : innerHeight - height
          : Math.max(0, Math.min(cy - height / 2, innerHeight - height));
      }
      canvas.style.transform = 'translate3d(' + x + 'px,' + y + 'px,0)';
    }
    movers.push({ draw, move });
    draw();
    canvas.style.transform = `translate3d(${x}px,${y}px,0)`;
  }

  spawn(0, innerWidth * 0.16, innerHeight * 0.23, 0.808, -0.59);

  function tick(now) {
    const speed = Math.min(92, innerWidth / 7, innerHeight / 5) * 1.238;
    const step = speed * Math.min((now - last) / 1000, 0.05);
    last = now;
    for (const mover of movers) mover.move(step);
    request = requestAnimationFrame(tick);
  }

  function resume() {
    cancelAnimationFrame(request);
    if (layer.hidden || document.hidden || dialog.open) return;
    for (const mover of movers) mover.draw();
    last = performance.now();
    request = requestAnimationFrame(tick);
  }
  function setVisible(visible) {
    layer.hidden = !visible;
    toggle.setAttribute('aria-pressed', String(visible));
    toggle.title = visible ? 'Hide screensaver' : 'Show screensaver';
    resume();
  }
  toggle.onclick = () => setVisible(layer.hidden);
  reducedMotion.addEventListener('change', () => {
    if (reducedMotion.matches) setVisible(false);
  });
  document.addEventListener('visibilitychange', resume);
  window.addEventListener('resize', resume);
  new MutationObserver(resume).observe(dialog, { attributes: true, attributeFilter: ['open'] });
  resume();
}
startScreensaver();

// A small typesetter who sometimes borrows the full stop.
function adoptBeetle() {
  const heading = document.querySelector('h1');
  if (!heading?.textContent.endsWith('.')) return;
  const dot = document.createElement('span');
  dot.textContent = '.';
  heading.replaceChildren(heading.textContent.slice(0, -1), dot);

  const pet = document.createElement('button');
  pet.id = 'tex-beetle';
  pet.title = 'Pet Bib, the TeX beetle';
  pet.setAttribute('aria-label', pet.title);
  pet.innerHTML = `
    <svg viewBox="0 0 18 14" shape-rendering="crispEdges" aria-hidden="true">
      <path fill="currentColor" d="M2 12h2v2H2zm5 0h2v2H7zm6 0h2v2h-2zM10 1h2v2h-2zm2 2h1v2h-1zm4-3h2v2h-2zm-1 2h1v3h-1z"/>
      <path fill="currentColor" d="M0 8h1V6h2V4h2V3h5v1h6v2h2v6h-2v1H1v-2H0z"/>
      <path fill="#51967b" d="M1 8h1V6h2V5h1V4h5v2H9v2H8v4H2v-1H1z"/>
      <path fill="#bce3bb" d="M4 5h3v1H4zM2 7h2v1H2z"/>
      <path fill="#204e43" d="M5 7h2v2H5zM2 9h2v2H2zm4 2h2v1H6z"/>
      <path fill="#252a29" d="M9 8h1V6h2V5h3v1h1v1h1v5H9z"/>
      <path fill="#efad87" d="M10 10h2v1h-2zm6 0h1v1h-1z"/>
      <path class="eyes" fill="white" d="M11 7h2v2h-2zm4 0h2v2h-2z"/>
    </svg>
    <span aria-live="polite"></span>`;
  document.body.append(pet);
  const bubble = pet.querySelector('span');
  const lines = ['\\wakeup{}', '♡', 'I eat .bib files', '\\tiny{hello}', 'Missing $ inserted', 'π for me?', '\\goodnight'];
  let index = 0;
  let nap, idle, trip, landing;
  let visiting = false;
  let downloaded = false;
  let visits = 0;
  const links = [...document.querySelectorAll('.downloads a')];
  for (const link of links) link.addEventListener('click', () => {
    downloaded = true;
    interrupt();
  });

  function fly() {
    if (downloaded || !links.length) return;
    setTimeout(fly, 180000 + Math.random() * 60000);
    if (trip || document.hidden || dialog.open || reducedMotion.matches ||
        !pet.classList.contains('asleep') || document.querySelector('#screensaver').ariaPressed === 'true') return;
    const target = links[visits % links.length].getBoundingClientRect();
    if (target.top < 90 || target.bottom > innerHeight) return;
    const home = pet.getBoundingClientRect();
    const x = target.left + 26 - (home.left + home.width / 2);
    const y = target.top - home.bottom + 9;
    const point = (x, y, tilt) => ({ transform: `translate(${x}px,${y}px) rotate(${tilt}deg)` });
    visiting = true;
    pet.className = 'flying';
    trip = pet.animate([
      point(0, 0, 0), point(x * .24, y * .68, -14),
      point(x * .64, y - 56, 10), point(x * .89, y - 18, -6), point(x, y, 0)
    ], { duration: 2350, easing: 'ease-in-out', fill: 'forwards' });
    trip.onfinish = () => {
      pet.className = 'perched';
      bubble.textContent = ['Download Loom? ♡', 'Take me home?', 'One little download?'][visits++ % 3];
      landing = setTimeout(() => {
        bubble.textContent = '';
        pet.className = 'flying';
        trip.onfinish = interrupt;
        trip.reverse();
      }, 4600);
    };
  }
  setTimeout(fly, 15000);

  function sleep() {
    pet.className = 'asleep';
    bubble.textContent = '';
  }

  function postpone() {
    clearTimeout(idle);
    if (!document.hidden && !dialog.open && !reducedMotion.matches)
      idle = setTimeout(borrow, 90000);
  }

  function interrupt(event) {
    if (visiting && event?.type === 'pointermove') return;
    visiting = false;
    clearTimeout(landing);
    if (trip) {
      trip.cancel();
      trip = null;
      dot.style.opacity = '';
      sleep();
    }
    postpone();
  }

  function borrow() {
    if (trip) return;
    const home = pet.getBoundingClientRect();
    const target = dot.getBoundingClientRect();
    if (target.top < 0 || target.bottom > innerHeight) return;
    const mouth = matchMedia('(max-width: 600px)').matches ? 8 : 38;
    const reach = `translate(${target.left - home.left - mouth}px, ${target.bottom - home.bottom + 9}px)`;
    pet.className = 'walking';
    trip = pet.animate([{ transform: 'none' }, { transform: reach }], {
      duration: 2400, easing: 'ease-in-out', fill: 'forwards'
    });
    trip.onfinish = () => {
      dot.style.opacity = '0';
      pet.classList.add('carrying');
      trip.onfinish = interrupt;
      trip.reverse();
    };
  }

  pet.onclick = () => {
    interrupt();
    pet.className = 'awake';
    bubble.textContent = lines[index++ % lines.length];
    clearTimeout(nap);
    nap = setTimeout(sleep, 3200);
  };
  sleep();
  for (const event of ['pointermove', 'pointerdown', 'keydown', 'scroll', 'resize'])
    window.addEventListener(event, interrupt, { passive: true });
  document.addEventListener('visibilitychange', interrupt);
  reducedMotion.addEventListener('change', interrupt);
  new MutationObserver(interrupt).observe(dialog, { attributes: true, attributeFilter: ['open'] });
  postpone();
}
adoptBeetle();
