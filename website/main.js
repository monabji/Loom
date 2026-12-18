const film = document.querySelector('dialog');
const video = film.querySelector('video');
const watch = document.querySelector('.watch');
watch.addEventListener('click', (event) => {
  if (
    !film.showModal ||
    !video.canPlayType('video/webm') ||
    event.ctrlKey ||
    event.metaKey ||
    event.shiftKey ||
    event.altKey
  )
    return;
  event.preventDefault();
  film.showModal();
  video.play().catch(() => {
    /* Native playback controls remain available. */
  });
});
film.addEventListener('close', () => {
  video.pause();
  video.currentTime = 0;
  watch.focus();
});

const stills = ['Moon', 'Earth', 'Jupiter'];
const controls = document.querySelector('.orbit figcaption div');
const plate = document.querySelector('.plate img');
let current = 0;
controls.hidden = false;
controls.querySelectorAll('button').forEach((button, index) => {
  button.addEventListener('click', () => {
    current = (current + (index ? 1 : -1) + stills.length) % stills.length;
    const name = stills[current];
    plate.src = 'assets/' + name.toLowerCase() + '.webp';
    plate.alt = name + ', from Orbit IV';
    document.querySelector('.orbit span').textContent = '0' + (current + 1) + ' / 03   ' + name;
  });
});

const demo = document.querySelector('.demo');
const views = document.querySelector('.views');
const image = demo.querySelector('img');
const caption = demo.querySelector('figcaption');
const shots = [
  ['workspace', image.alt, caption.textContent],
  [
    'reference-search',
    'Reference search in Loom. Open full screenshot.',
    'Search a local bibliography or look up a paper on arXiv. Inspect the record before inserting a citation.',
  ],
  [
    'git-review',
    'Git review in Loom. Open full screenshot.',
    'Inspect the changes to your paper before you commit them to your Git repository.',
  ],
];
views.hidden = false;
const buttons = views.querySelectorAll('button');
buttons.forEach((button, index) => {
  button.addEventListener('click', () => {
    buttons.forEach((item) => item.setAttribute('aria-pressed', String(item === button)));
    const [file, description, text] = shots[index];
    image.src = demo.querySelector('a').href = 'assets/' + file + '.png';
    image.alt = description;
    caption.textContent = text;
  });
});
