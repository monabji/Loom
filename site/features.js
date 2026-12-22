// Step captions for each clip: [seconds, text].
const steps = {"themes": [[0, "Open Appearance"], [2.8, "Pick a palette, the workspace recolours"], [6, "Six palettes to write in"]], "preview": [[0, "Write in the source"], [4.7, "Pause, and the PDF rebuilds"], [8.6, "Double-click the PDF to find its source"]], "agents": [[0, "Select a sentence and ask for an edit"], [6, "Review the change as a diff"], [10.5, "Keep it, and write on"]], "studio": [[0, "Open Manuscript Studio"], [2.3, "See length and section balance"], [7.2, "Click a section to jump to its source"]], "verification": [[0, "Run a quality check"], [4, "An undefined reference shows up"], [5.6, "Jump to the line and fix the key"], [9, "Check again, the error is gone"]], "references": [[0, "Search arXiv from the editor"], [6, "Read the abstract"], [9, "Import and cite in one step"]], "history": [[0, "Name a checkpoint"], [4.0, "Keep writing"], [7.0, "Compare the changes"], [9.8, "Restore the earlier text"]]};

const reduced = matchMedia('(prefers-reduced-motion: reduce)');
const choices = document.querySelectorAll('.choices button');
const visible = () => document.querySelector('.tour section:not([hidden]) video');

for (const video of document.querySelectorAll('.clip video')) {
  const screen = video.closest('.screen');
  const caption = video.closest('.clip').querySelector('figcaption');
  const lines = steps[video.closest('section').id] ?? [];
  const label = () =>
    screen.setAttribute('aria-label', (video.paused ? 'Play' : 'Pause') + ' video: ' + video.getAttribute('aria-label'));
  const narrate = () => {
    const line = lines.findLast(([at]) => at <= video.currentTime + 0.05) ?? lines[0];
    if (line && caption.textContent !== line[1]) caption.textContent = line[1];
  };
  video.onplay = video.onpause = label;
  video.ontimeupdate = video.onseeked = narrate;
  screen.onclick = () => (video.paused ? video.play().catch(() => {}) : video.pause());
  label();
  narrate();
}

function start() {
  if (!reduced.matches && !document.hidden) visible().play().catch(() => {});
}

for (const choice of choices) {
  choice.onclick = () => {
    visible().pause();
    for (const button of choices) {
      button.setAttribute('aria-pressed', String(button === choice));
      document.getElementById(button.getAttribute('aria-controls')).hidden = button !== choice;
    }
    visible().currentTime = 0;
    start();
  };
}

document.addEventListener('visibilitychange', () => {
  if (document.hidden) visible().pause();
  else start();
});
start();
