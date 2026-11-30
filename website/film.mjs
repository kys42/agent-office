// Render a deterministic, silent 28-second reel. The first three scenes use the running DeskDock.
import { chromium } from 'playwright';
import { execFileSync } from 'node:child_process';
import { mkdir, mkdtemp, rm } from 'node:fs/promises';
import path from 'node:path';
import { showcaseCopy } from './showcase-copy.mjs';

const origin = process.argv[2] || 'http://127.0.0.1:4797/agent-office';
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
    // Set the origin before composing the three live, same-origin dock views.

    const heads = [...c.modes.slice(0, 3).map((m) => m[2]), c.chatIntro, c.termIntro];
    const names = [...c.modes.slice(0, 3).map((m) => m[0]), c.chapters[1], c.chapters[2]];
    const labels = [
      ...c.modes.slice(0, 3).map((m) => m[1]),
      c.chatTitle.join(' '),
      c.terminalTitle.join(' '),
    ];
    const html = `<!doctype html><html lang="${lang}"><meta charset="utf-8"><style>
      @font-face{font-family:B;src:url(${assets}bricolage.woff2)}*{box-sizing:border-box}body{margin:0;background:#19161d;color:#faf1df;font:22px B,'Apple SD Gothic Neo',sans-serif}
      #canvas{position:relative;width:1280px;height:720px;overflow:hidden;background:#19161d}
      section{position:absolute;inset:0;visibility:hidden;background:#22364c}section.on{visibility:visible}
      .floor{background:linear-gradient(180deg,#12253be6,transparent 82%),url(${assets}showcase/alpine-1536.webp) center/cover}
      header{position:absolute;top:31px;left:43px;right:43px;display:flex;align-items:center;justify-content:space-between;border-bottom:1px solid #ffffff50;padding-bottom:14px;font-size:18px;font-weight:650;z-index:2}
      header small{font:12px Menlo,monospace;font-weight:500;letter-spacing:.12em} .lead{position:absolute;left:57px;top:111px;z-index:1}
      .lead label{display:block;color:#ffbd9c;font-size:23px;font-weight:680}.lead h1{margin:12px 0;font-size:63px;line-height:1.08;letter-spacing:-.065em;word-break:keep-all;max-width:1160px}.lead p{max-width:940px;margin:0;font-size:24px;line-height:1.42;word-break:keep-all}
      iframe{position:absolute;bottom:54px;left:0;width:100%;height:410px;border:0}
      .edit{background:#f2c7a7;color:#382933}.edit .lead{left:58px;width:570px;top:210px}.edit .lead label{color:#873e32}.edit .lead h1{font-size:72px}.edit .lead p{font-size:23px}
      .card{position:absolute;right:94px;bottom:47px;width:430px;border-radius:11px;box-shadow:0 24px 70px #512f3752}
      .term{background:#182a29}.term .lead{top:92px}.term .lead h1{font-size:46px;margin:6px 0}.term .lead label{font-size:19px;color:#a5dfbd}.console{position:absolute;bottom:36px;width:1000px;left:140px;border-radius:8px;box-shadow:0 12px 35px #061616}
      .outro{background:linear-gradient(90deg,#1a151bf0 20%,#1a151b00 75%),url(${assets}night-office-1280.webp) right center/auto 100% no-repeat,#161218}.outro .lead{top:250px}.outro h1{font-size:82px}.outro p{font-size:27px;color:#ffd5b9}
      #progress{position:absolute;bottom:0;left:0;height:4px;background:#ffaf81;transform-origin:left;width:100%}
    </style><div id="canvas"><header><span>Agent Office</span><small>${ko ? '데스크톱 하이라이트 · 샘플 세션' : 'DESKTOP HIGHLIGHTS · SAMPLE SESSIONS'}</small></header>
    ${['floor', 'row', 'floor&tiny'].map((hash, i) => `<section class="floor"><div class="lead"><label>${names[i]}</label><h1>${labels[i]}</h1><p>${heads[i]}</p></div><iframe title="${names[i]}" src="${origin}/demo/?demo&lang=${lang}&shot=${i}#mini=${hash}"></iframe></section>`).join('')}
    <section class="edit"><div class="lead"><label>${names[3]}</label><h1>${labels[3]}</h1><p id="chat-copy"></p></div>${['chat', 'reply'].map((n) => `<img class="card" src="${assets}showcase/${n}-${lang}.webp">`).join('')}</section>
    <section class="term"><div class="lead"><label>${names[4]} · macOS / Linux</label><h1>${labels[4]}</h1></div>${['terminal', 'release'].map((n) => `<img class="console" src="${assets}showcase/${n}-${lang}.webp">`).join('')}</section>
    <section class="outro"><div class="lead"><label>Agent Office</label><h1>${ko ? '내 사무실 열기.' : 'Open your office.'}</h1><p>Claude Code · Codex · OpenClaw</p></div></section><div id="progress"></div></div>`;
    await p.route(origin + '/film-stage', (route) =>
      route.fulfill({ contentType: 'text/html; charset=utf-8', body: html }),
    );
    await p.goto(origin + '/film-stage', { waitUntil: 'domcontentloaded' });
    await p.evaluate(async () => {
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
        ({ t, steps }) => {
          const at = t < 4.5 ? 0 : t < 8.5 ? 1 : t < 12.5 ? 2 : t < 18.5 ? 3 : t < 25 ? 4 : 5;
          document
            .querySelectorAll('section')
            .forEach((s, i) => s.classList.toggle('on', i === at));
          document.querySelector('header').style.color = at === 3 ? '#412c32' : '#fff4e3';
          document.querySelector('#chat-copy').textContent = steps[t < 15.5 ? 0 : 1][1];
          document.querySelectorAll('.card')[1].style.opacity = t >= 15.5 ? '1' : '0';
          document.querySelectorAll('.console')[1].style.opacity = t >= 22 ? '1' : '0';
          document.querySelector('#progress').style.transform = 'scaleX(' + t / 28 + ')';
        },
        { t: n / fps, steps: c.chatSteps },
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
