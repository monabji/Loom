const dialog = document.querySelector('dialog')
const video = dialog.querySelector('video')
const editor = document.querySelector('#editor')
const source = editor.querySelector('pre')
const build = editor.querySelector('button')
let timer
let article

function compile() {
  clearTimeout(timer)
  build.classList.add('pressed')
  timer = setTimeout(() => {
    editor.hidden = true
    article.hidden = false
    document.querySelector('#close').focus()
  }, 220)
}

function openSection(page) {
  const film = page === 'film'
  document.querySelector('#title').textContent = film ? 'Orbit IX' : page + '.tex'
  video.hidden = !film
  editor.hidden = film
  dialog.showModal()
  if (film) {
    video.play().catch(() => {}) // Native controls remain available.
    return
  }
  article = document.getElementById(page)
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) {
    editor.hidden = true
    article.hidden = false
    return
  }
  build.classList.remove('pressed')
  const body = page === 'about' ? 'Loom is a desktop LaTeX editor for writing research papers.'
    : String.raw`\url{https://github.com/monabji/Loom}`
  const tex = String.raw`\documentclass{article}
\usepackage{url}
\begin{document}
\section*{${article.querySelector('h2').textContent}}
${body}
\end{document}`
  let index = 0
  function type() {
    source.textContent = tex.slice(0, index += 2)
    timer = setTimeout(index < tex.length ? type : compile, index < tex.length ? 18 : 300)
  }
  type()
}

document.querySelectorAll('[data-page]').forEach(button => {
  button.onclick = () => openSection(button.dataset.page)
})
build.onclick = compile
document.querySelector('#close').onclick = () => dialog.close()
dialog.onclose = () => {
  clearTimeout(timer)
  video.pause()
  if (article) article.hidden = true
}
