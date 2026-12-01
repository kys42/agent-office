// Render a deterministic, silent 28-second reel. The first three scenes use the running DeskDock.
import { chromium } from 'playwright';
import { execFileSync } from 'node:child_process';
import { mkdir, mkdtemp, rm } from 'node:fs/promises';
import path from 'node:path';
import { workstation, buddy } from './workstation.mjs';
import { showcaseCopy } from './showcase-copy.mjs';

const origin = process.argv[2] || 'http://127.0.0.1:4797/agent-branch-office';
const assets = origin + '/assets/';
const browser = await chromium.launch(process.env.SHOWCASE_CHROME ? { channel: 'chrome' } : {});
async function make(lang) {
  const c = showcaseCopy[lang],
    ko = lang === 'ko';
  const dest = path.resolve('website/assets/showcase/desktop-highlights-' + lang + '.mp4');
  const dir = await mkdtemp(path.resolve('.local/showcase/frames-'));
  const p = await browser.newPage({
    viewport: { width: 1280, height: 720 },
    deviceScaleFactor: 1,
    locale: ko ? 'ko-KR' : 'en-US',
  });
  try {
    const captions = [
      ...c.modes.slice(0, 3).map((m) => m[1]),
      c.chatTitle.join(' '),
      c.terminalTitle.join(' '),
    ];
    const titles = [...c.modes.slice(0, 3).map((m) => m[0]), c.chapters[1], c.chapters[2]];
    const art = assets + 'showcase/';
    const shell = workstation(lang, art);
    const html = `<!doctype html><html lang="${lang}"><meta charset="utf-8"><link rel="stylesheet" href="${origin}/workstation.css"><style>
      @font-face{font-family:Bricolage;src:url(${assets}bricolage.woff2)}*{box-sizing:border-box}body{--mono:Menlo,monospace;margin:0;background:#181b22;color:#fbf4e6;font-family:Bricolage,'Apple SD Gothic Neo',sans-serif}button,textarea,input{font:inherit}h1,p{margin:0}
      #canvas{position:relative;width:1280px;height:720px;overflow:hidden}.film-head{display:flex;align-items:center;gap:21px;height:85px;padding:0 36px}.film-head b{font-size:22px}.film-head span{font-size:16px;color:#ffb384}.film-head h1{font-size:30px;letter-spacing:-.05em;margin-left:auto}
      #monitor{position:absolute;inset:86px 30px 26px;border-radius:14px;overflow:hidden;background:#223548 url(${art}alpine-1536.webp) center/cover}
      .layer{position:absolute;inset:0;z-index:5;visibility:hidden}.layer.on{visibility:visible}.layer iframe{position:absolute;left:0;bottom:0;width:100%;height:420px;border:0}.layer.tiny iframe{height:110px}
      .film-chat{position:absolute;right:70px;bottom:100px;width:330px;border-radius:9px;box-shadow:0 10px 28px #101b2780}.film-pet{position:absolute;bottom:9px;right:68px}.film-pet .present-pet{min-width:95px}
      .film-term{position:absolute;width:86%;right:3%;bottom:5%;border-radius:9px;box-shadow:0 12px 32px #17233199}
      .finish{background:linear-gradient(90deg,#18161c 12%,#18161c00 80%),url(${assets}night-office-1280.webp) right center/auto 100% no-repeat,#18161c;padding:150px 55px}.finish h2{font-size:78px;margin:10px 0;letter-spacing:-.06em}.finish p{font-size:26px;color:#ffbf99}
      #progress{position:absolute;bottom:0;left:0;height:4px;background:#ffb586;transform-origin:left;width:100%}
    </style><div id="canvas"><div class="film-head"><b>Agent Branch Office</b><span></span><h1></h1></div><div id="monitor">${shell}
    ${['floor', 'row', 'floor&tiny'].map((hash, i) => `<div class="layer ${i === 2 ? 'tiny' : ''}"><iframe title="${titles[i]}" src="${origin}/demo/?demo&lang=${lang}&shot=${i}#mini=${hash}"></iframe></div>`).join('')}
    <div class="layer">${['chat', 'reply'].map((n) => `<img class="film-chat" src="${art}${n}-${lang}.webp">`).join('')}<div class="film-pet">${buddy(lang, art)}</div></div>
    <div class="layer">${['terminal', 'release'].map((n) => `<img class="film-term" src="${art}${n}-${lang}.webp">`).join('')}</div>
    <div class="layer finish"><p>Agent Branch Office</p><h2>${ko ? '내 사무실 열기.' : 'Open your office.'}</h2><p>Claude Code · Codex · OpenClaw</p></div></div><div id="progress"></div></div></html>`;
    await p.route(origin + '/film-stage', (route) =>
      route.fulfill({ contentType: 'text/html; charset=utf-8', body: html }),
    );
    await p.goto(origin + '/film-stage', { waitUntil: 'domcontentloaded' });
    await p.evaluate(async () => {
      for (const image of document.images) image.loading = 'eager';
      await document.fonts.ready;
      await Promise.all([...document.images].map((img) => img.decode()));
    });
    await Promise.all(
      p
        .frames()
        .slice(1)
        .map((f) => f.locator('[data-station-id]').first().waitFor({ state: 'attached' })),
    );
    const fps = 12,
      seconds = 28;
    for (let n = 0; n < fps * seconds; n++) {
      await p.evaluate(
        ({ t, titles, captions, note, ko }) => {
          const at = t < 4.5 ? 0 : t < 8.5 ? 1 : t < 12.5 ? 2 : t < 18.5 ? 3 : t < 25 ? 4 : 5;
          document
            .querySelectorAll('.layer')
            .forEach((el, i) => el.classList.toggle('on', i === at));
          document.querySelector('.film-head span').textContent = titles[at] || '';
          document.querySelector('.film-head h1').textContent = captions[at] || '';
          const active = at < 2 ? 'code' : 'notes';
          for (const pane of document.querySelectorAll('[data-program-pane]'))
            pane.hidden = pane.dataset.programPane !== active;
          document.querySelector('[data-window-title]').textContent =
            active === 'code'
              ? ko
                ? '코드 에디터'
                : 'Code editor'
              : ko
                ? '릴리스 메모'
                : 'Release notes';
          document.querySelector('.note-writing textarea').value = note.slice(
            0,
            Math.max(0, Math.floor((t - 8.7) * 19)),
          );
          document.querySelectorAll('.notes-app input')[2].checked = t >= 11.9;
          document.querySelector('[data-task-count]').textContent = t >= 11.9 ? '3 / 3' : '2 / 3';
          document.querySelectorAll('.film-chat')[1].style.opacity = t >= 15.5 ? '1' : '0';
          document.querySelectorAll('.film-term')[1].style.opacity = t >= 22 ? '1' : '0';
          document.querySelector('#progress').style.transform = 'scaleX(' + t / 28 + ')';
        },
        {
          t: n / fps,
          titles,
          captions,
          note: ko
            ? '키보드 탐색 완료. 빈 결과의 포커스도 확인했다.'
            : 'Keyboard navigation verified. Empty-state focus checked, too.',
          ko,
        },
      );
      await p.screenshot({
        path: path.join(dir, String(n).padStart(4, '0') + '.jpg'),
        type: 'jpeg',
        quality: 88,
      });
    }
    execFileSync('ffmpeg', [
      '-y',
      '-hide_banner',
      '-loglevel',
      'error',
      '-framerate',
      String(fps),
      '-i',
      path.join(dir, '%04d.jpg'),
      '-c:v',
      'libx264',
      '-preset',
      'fast',
      '-crf',
      '22',
      '-pix_fmt',
      'yuv420p',
      '-movflags',
      '+faststart',
      dest,
    ]);
    console.log('Rendered', lang, dest);
  } finally {
    await p.close();
    await rm(dir, { recursive: true, force: true });
  }
}
try {
  await mkdir('.local/showcase', { recursive: true });
  await Promise.all(['en', 'ko'].map(make));
} finally {
  await browser.close();
}
