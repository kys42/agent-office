import { branchFloor } from './branch-floor.mjs';
// Build the public site from an explicit list. The hosted office contains sample sessions only.
import { cp, mkdir, readFile, writeFile, rm } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { build } from 'vite';
import { showcase } from './showcase.mjs';
import { copy } from './copy.mjs';
import { homepage, repo, release, mac, windows } from './release.mjs';

const source = path.dirname(fileURLToPath(import.meta.url));
const project = path.dirname(source);
const output = path.join(project, '.local/pages');
await rm(output, { recursive: true, force: true });
await mkdir(path.join(output, 'ko'), { recursive: true });
await cp(path.join(source, 'assets'), path.join(output, 'assets'), { recursive: true });
await cp(path.join(project, 'public/abo.svg'), path.join(output, 'assets/abo.svg'));
await mkdir(path.join(output, 'press'), { recursive: true });
await cp(path.join(source, 'press.html'), path.join(output, 'press/index.html'));
const versions = {};
for (const file of [
  'style.css',
  'showcase.css',
  'workstation.css',
  'workstation.js',
  'site.js',
  'branch-floor.css',
  'branch-motion.js',
]) {
  let content = await readFile(path.join(source, file), 'utf8');
  if (file === 'site.js') {
    content = content.replace("from './workstation.js'", `from './${versions.workstationScript}'`);
  }
  const hash = createHash('sha256').update(content).digest('hex').slice(0, 12);
  const key = file.replace('.css', 'Style').replace('.js', 'Script');
  versions[
    file === 'branch-floor.css' ? 'floorStyle' : file === 'branch-motion.js' ? 'motionScript' : key
  ] = file + '?v=' + hash;
  await writeFile(path.join(output, file), content);
}
const template = await readFile(path.join(source, 'template.html'), 'utf8');
const providers = [
  ['claude', 'Claude Code'],
  ['codex', 'Codex'],
  ['openclaw', 'OpenClaw'],
];
for (const [lang, c] of Object.entries(copy)) {
  const ko = lang === 'ko';
  const root = ko ? '../' : './';
  const demoUrl = root + 'demo/?demo&amp;lang=' + lang;
  const pet = (id) => '<img src="' + root + 'assets/' + id + '.png" width="32" height="32" alt="">';
  const fields = {
    ...c,
    ...versions,
    floorHtml: branchFloor(lang, root),
    ...showcase(lang, root, repo),
    langCode: lang,
    otherLanguage: ko ? 'en' : 'ko',
    root,
    homepage,
    repo,
    canonical: homepage + (ko ? 'ko/' : ''),
    alternate: ko ? '../' : './ko/',
    releaseUrl: release,
    macUrl: mac,
    windowsUrl: windows,
    sourceUrl: ko ? repo + '/blob/main/README.ko.md#build' : repo + '#build',
    demoUrl,
    petsHtml: providers.map(([id]) => pet(id)).join(''),
    buttonsHtml: c.views
      .map(([name], i) => `<a id="tab-${i}" href="#view-${i}">${name}</a>`)
      .join(''),
    panelsHtml: c.views
      .map(
        ([, title, body, alt], i) => `
      <article data-panel class="view" tabindex="0" id="view-${i}">
        <div class="shot"><img loading="lazy" src="${root}assets/${['office', 'showcase/search', 'showcase/lounge'][i]}-${lang}.webp" alt="${alt}"></div>
        <div class="view-copy"><span class="stage-num">0${i + 1} / 03</span><h3>${title}</h3><p>${body}</p>
        <a class="textlink" href="${demoUrl}">${c.demoDetail} ↗</a></div>
      </article>`,
      )
      .join(''),
    valuesHtml: c.extra
      .map(
        ([icon, title, body]) => `
      <article><span aria-hidden="true">${icon}</span><h3>${title}</h3><p>${body}</p></article>`,
      )
      .join(''),
  };
  const html = template.replace(/{{([\w.]+)}}/g, (_, key) => {
    const value = key.split('.').reduce((obj, k) => obj?.[k], fields);
    if (typeof value !== 'string') throw Error('Missing ' + lang + ' copy: ' + key);
    return value;
  });
  await writeFile(path.join(output, ko ? 'ko/index.html' : 'index.html'), html);
}
process.env.VITE_PUBLIC_OFFICE_DEMO = '1';
await build({
  root: project,
  build: {
    outDir: path.join(output, 'demo'),
    emptyOutDir: true,
    rolldownOptions: { input: path.join(project, 'index.html') },
  },
});
await writeFile(path.join(output, '.nojekyll'), '');
