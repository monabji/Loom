import { cp, mkdir, readFile, access } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

process.chdir(fileURLToPath(new URL('.', import.meta.url)));
const html = await readFile('index.html', 'utf8');
const css = await readFile('style.css', 'utf8');
for (const [, ref] of (html + css).matchAll(/(?:href="|src="|url\()([^")]+)/g)) {
  if (ref.startsWith('https://')) continue;
  if (ref.startsWith('#')) {
    if (!html.includes('id="' + ref.slice(1) + '"')) throw new Error('Missing destination ' + ref);
  } else await access(ref);
}
await mkdir('dist', { recursive: true });
for (const file of ['index.html', 'style.css', 'main.js', 'assets']) {
  await cp(file, 'dist/' + file, { recursive: true });
}
console.log('Built website/dist/index.html');
