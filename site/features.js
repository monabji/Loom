const frame = document.querySelector('#frame');
const play = document.querySelector('#play');
const label = document.querySelector('#name');
const reduced = matchMedia('(prefers-reduced-motion: reduce)');
const palettes = ['Loom', 'Ocean', 'Grove', 'Ember', 'Iris', 'Rose'];
const slides = ['Light', 'Dark'].flatMap(scheme => palettes.map(theme => ({
  name: theme + ' / ' + scheme,
  src: 'assets/' + (theme === 'Loom' ? 'loom' : 'loom-' + theme.toLowerCase())
    + '-' + scheme.toLowerCase() + '.png',
})));
let current = 0;
let request = 0;
let playing = false;
let timer;

function playback(active) {
  clearTimeout(timer);
  playing = active;
  play.textContent = active ? 'Ⅱ Pause' : '▷ Play';
  frame.setAttribute('aria-label', active ? 'Pause theme tour' : 'Play theme tour');
  if (!active) request++;
}

async function step(direction) {
  const id = ++request;
  const index = (current + direction + slides.length) % slides.length;
  const slide = slides[index];
  const image = new Image(1600, 1000);
  image.src = slide.src;
  image.alt = slide.name + ' workspace with LaTeX and a two-column paper';
  try {
    await image.decode();
  } catch {
    if (id === request) {
      playback(false);
      label.textContent = 'Image unavailable';
    }
    return;
  }
  if (id !== request) return;
  current = index;
  label.textContent = slide.name;
  const previous = frame.lastElementChild;
  frame.append(image);
  if (!reduced.matches) {
    const reveal = image.animate(
      [{ clipPath: 'inset(0 100% 0 0)' }, { clipPath: 'inset(0 0 0 0)' }],
      { duration: 620, easing: 'cubic-bezier(.65,0,.25,1)' }
    );
    await reveal.finished;
  }
  previous.remove();
  if (id === request && playing) timer = setTimeout(() => step(1), 1800);
}

play.onclick = frame.onclick = () => {
  playback(!playing);
  if (playing) step(1);
};
document.querySelector('#previous').onclick = () => { playback(false); step(-1) };
document.querySelector('#next').onclick = () => { playback(false); step(1) };
document.addEventListener('visibilitychange', () => {
  if (document.hidden) playback(false);
});

const choices = document.querySelectorAll('.choices button');
for (const choice of choices) {
  choice.onclick = () => {
    playback(false);
    for (const button of choices) {
      button.setAttribute('aria-pressed', String(button === choice));
      document.getElementById(button.getAttribute('aria-controls')).hidden = button !== choice;
    }
  };
}
