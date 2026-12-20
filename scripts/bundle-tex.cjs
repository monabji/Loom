// electron-builder afterPack hook. Never copy a developer's TeX tree into a release.
const { createHash, randomUUID } = require('node:crypto');
const { createReadStream, createWriteStream } = require('node:fs');
const { access, mkdir, rename, rm, copyFile, writeFile } = require('node:fs/promises');
const { pipeline } = require('node:stream/promises');
const { execFileSync } = require('node:child_process');
const { join, resolve } = require('node:path');
const { Arch } = require('builder-util');
const { getPath7za } = require('app-builder-lib/out/toolsets/7zip');
async function asset(base, name, digest) {
  const cache = resolve('.cache/install');
  await mkdir(cache, { recursive: true });
  const path = join(cache, name);
  async function verify(file) {
    const hash = createHash('sha256');
    for await (const chunk of createReadStream(file)) hash.update(chunk);
    if (hash.digest('hex') !== digest) throw new Error('SHA-256 mismatch: ' + file);
  }
  try {
    await verify(path);
    return path;
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
  }
  const tmp = path + '.' + randomUUID();
  try {
    const response = await fetch(base + '/' + name, { signal: AbortSignal.timeout(600000) });
    if (!response.ok) throw new Error(name + ' download failed: ' + response.status);
    await pipeline(response.body, createWriteStream(tmp, { flags: 'wx' }));
    await verify(tmp);
    await rename(tmp, path);
    return path;
  } finally {
    await rm(tmp, { force: true });
  }
}
module.exports = async function bundle({ appOutDir, electronPlatformName, arch }) {
  const win = electronPlatformName === 'win32';
  const mac = electronPlatformName === 'darwin';
  // Universal packaging calls this hook for both slices and again after merging.
  if (mac && arch !== Arch.universal) return;
  if (!mac && !win && electronPlatformName !== 'linux') return;
  if (!mac && arch !== Arch.x64) throw new Error('Bundled TeX requires x64');
  const platform = mac ? 'universal-darwin' : win ? 'windows' : 'x86_64-linux';
  const dest = mac
    ? join(appOutDir, 'Loom.app', 'Contents', 'Resources', 'toolchain')
    : join(appOutDir, 'resources', 'toolchain');
  await mkdir(dest, { recursive: true });
  const labBase = 'https://github.com/latex-lsp/texlab/releases/download/v5.26.0';
  const [tex, lab, sync] = await Promise.all([
    asset(
      'https://github.com/rstudio/tinytex-releases/releases/download/v2026.12.04',
      mac
        ? 'TinyTeX-1-darwin-v2026.12.04.tar.xz'
        : win
          ? 'TinyTeX-1-windows-v2026.12.04.exe'
          : 'TinyTeX-1-linux-x86_64-v2026.12.04.tar.xz',
      mac
        ? 'e2e921e6f5af4a49ff326c7082f82657228dda3fe6294187ee0177b88824b268'
        : win
          ? '2b2293bfbdf03557b5a680f32a6aaee7f35ec9653a776c4e215522b83155e8c0'
          : '13d4d59352f1a16c93bc982ac5c6d23f4b6b8f3c9b3f6399d7a75f28c0ead03f',
    ),
    mac
      ? Promise.all([
          asset(
            labBase,
            'texlab-aarch64-macos.tar.gz',
            'af7972ffd230711ba04ada9b69cc32ce9111d9196ba69538062872faefdbee56',
          ),
          asset(
            labBase,
            'texlab-x86_64-macos.tar.gz',
            '6091611f756b28e1a57612b130c196df4b0bb6e22dde5cf5d890578513397daf',
          ),
        ])
      : asset(
          labBase,
          win ? 'texlab-x86_64-windows.zip' : 'texlab-x86_64-linux.tar.gz',
          win
            ? 'cb028d44c3d2b85d36a2ed52d41a0ff43a341b1f04c500c56c4524c4eb72b316'
            : '8697bd5e479d4584b14b7eed5c320c80ec4e1d91ebefbb6801e6bf38e9971300',
        ),
    asset(
      'https://mirrors.ctan.org/systems/texlive/tlnet/archive',
      'synctex.' + platform + '.tar.xz',
      mac
        ? '1f247bb78b7ddd43e32b4adc7995c41c594b0eef012a2abc545deadf9c2f7f47'
        : win
          ? '09ff70bf3a0de6b1c81c5aa3eb136473fce83314dc407a9ad6c4592376a6a83c'
          : '9f6505ff7fe6b0f1efbdd0f397af98f49cfaad3c75a941879cdc8f3e9dac8129',
    ),
  ]);
  const root = join(dest, 'TinyTeX');
  if (win) {
    const seven = await getPath7za();
    for (const archive of [tex, lab]) execFileSync(seven, ['x', '-y', '-o' + dest, archive]);
    execFileSync(seven, ['x', '-y', '-o' + root, sync]);
    const syncTar = join(root, 'synctex.' + platform + '.tar');
    execFileSync(seven, ['x', '-y', '-o' + root, syncTar]);
    await rm(syncTar);
  } else {
    execFileSync('tar', ['-xJf', tex, '-C', dest]);
    if (mac) {
      const binaries = [];
      for (const archive of lab) {
        execFileSync('tar', ['-xzf', archive, '-C', dest, 'texlab']);
        const binary = join(dest, 'texlab-' + binaries.length);
        await rename(join(dest, 'texlab'), binary);
        binaries.push(binary);
      }
      execFileSync('lipo', ['-create', ...binaries, '-output', join(dest, 'texlab')]);
      for (const binary of binaries) await rm(binary);
    } else {
      await rename(join(dest, '.TinyTeX'), root);
      execFileSync('tar', ['-xzf', lab, '-C', dest]);
    }
    execFileSync('tar', ['-xf', sync, '-C', root]);
  }
  const ext = win ? '.exe' : '';
  for (const tool of [
    'latexmk',
    'pdflatex',
    'xelatex',
    'lualatex',
    'bibtex',
    'kpsewhich',
    'synctex',
  ])
    await access(join(root, 'bin', platform, tool + ext));
  await access(join(dest, 'texlab' + ext));
  await copyFile('docs/notices/TexLab-LICENSE.txt', join(dest, 'TexLab-LICENSE.txt'));
  for (const notice of ['LICENSE.TL', 'LICENSE.CTAN'])
    await copyFile(join(root, notice), join(dest, notice));
  await writeFile(
    join(dest, 'SOURCES.txt'),
    'TinyTeX-1 v2026.12.04 https://github.com/rstudio/tinytex-releases/releases/tag/v2026.12.04\nTeX Live and SyncTeX https://tug.org/texlive/ (see TinyTeX/LICENSE.TL and LICENSE.CTAN)\nTexLab 5.26.0 https://github.com/latex-lsp/texlab/tree/v5.26.0\n',
  );
};
