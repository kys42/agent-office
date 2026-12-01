// Run against the built Pages site. Each frame is posed deterministically with the real pet atlas.
import { chromium } from 'playwright';
import { mkdir, writeFile, rm } from 'node:fs/promises';
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { branchFloor, colleague, sprite } from './branch-floor.mjs';

const origin = new URL(process.argv[2] || 'http://127.0.0.1:4896/agent-branch-office/').href;
const assets = path.resolve('website/assets/press');
const cache = path.resolve('.local/press');
const fps = 12;
const seconds = 12;
await Promise.all([assets, cache].map((dir) => mkdir(dir, { recursive: true })));
const browser = await chromium.launch(process.env.SHOWCASE_CHROME ? { channel: 'chrome' } : {});
const chapters = {
  en: [
    ['The whole shift fits', 'under one tab.', '14 sessions · 3 providers', 3],
    ['My favorite Claude', 'is still cooking.', 'Claude Code · 2h 08m on fix/checkout', 3],
    ['Code review?', 'Roo is on it.', 'Codex · feat/search', 6],
    ['One PR later.', 'Time to ship.', 'OpenClaw · docs/guide', 13],
  ],
  ko: [
    ['오늘도 열넷이', '출근했습니다.', '세션 14개 · 에이전트 도구 3개', 3],
    ['내 애착 클코,', '두 시간째 불타는 중.', 'Claude Code · fix/checkout에서 2시간 08분', 3],
    ['리뷰 떴다.', '루가 뛰어갑니다.', 'Codex · feat/search', 6],
    ['릴리스 노트까지.', '이제 배포하자.', 'OpenClaw · docs/guide', 13],
  ],
};
const sheetStyle = `
*{box-sizing:border-box}body{margin:0;overflow:hidden;color:#fff1df;background:#211d28}#frame{height:100vh;padding:22px 36px;display:flex;flex-direction:column;position:relative;overflow:hidden;background:radial-gradient(ellipse at 95% 0,#513346 0,transparent 48%),#211d28}
.head,.by,.tag,.spot,.spot-copy{display:flex;align-items:center}.head{gap:10px;font-weight:750;font-size:19px;letter-spacing:-.04em}.head img{width:44px}.by{margin-left:auto;font:12px var(--mono);color:#d9c7d0;letter-spacing:0}.line{display:flex;align-items:baseline;justify-content:space-between;margin:10px 0 14px}.line h1{font:650 44px/1 Bricolage,'Apple SD Gothic Neo',sans-serif;letter-spacing:-.055em}.line h1 em{color:#ffb58c}.tag{font:12px var(--mono);color:#d6ccd5}.branch-stage{margin:auto 0}.branch-browser{box-shadow:0 5px 14px #100c1740}.branch-caption{display:none}.spot{display:none}.footnote{margin-top:auto;padding-top:9px;font:11px var(--mono);color:#d5c7d1;display:flex;justify-content:space-between}.branch-seat{cursor:default}
.wide .branch-paper{padding:13px 6%}.wide .journal-copy strong{font-size:51px}.wide .journal-copy p{margin:7px 0}.wide .journal-grid{padding-top:11px}.wide .branch-stage{margin:0}.wide .footnote{margin-top:auto}
.portrait #frame{padding:25px 26px 21px}.portrait .head{padding-bottom:14px;border-bottom:1px solid #665461;font-size:19px}.portrait .line{display:block;margin:18px 0}.portrait .line h1{font-size:51px;line-height:1.03;white-space:normal}.portrait .line h1 em{display:block}.portrait .tag{margin-top:8px}.portrait .branch-stage{margin:0}.portrait .journal-copy strong{font-size:38px}.portrait .journal-copy p{font-size:12px}.portrait .branch-deck{--pet:39px;padding-top:68px}.portrait .branch-chrome{padding:6px 10px}.portrait .spot{display:flex;position:relative;flex:1;min-height:136px;margin-top:15px;border:1px solid #71594f;background:radial-gradient(ellipse at 10% 100%,#654335,transparent 55%),#302830;border-radius:10px;padding:14px 22px;gap:14px;overflow:hidden}.sample-portrait{--pet:115px;position:relative;display:grid;place-items:center;isolation:isolate}.sample-portrait .pixel-fire{width:96%;height:91%;bottom:6%}.spot-copy{align-items:flex-start;flex-direction:column;gap:6px}.spot-copy small{color:#ffbf98;font:12px var(--mono)}.spot-copy b{font-size:30px;line-height:1.05;letter-spacing:-.05em}.spot-copy span{font-size:17px;line-height:1.25}.spot-copy code{color:#cebdc9;font-size:12px}.portrait .footnote{margin:0;padding-top:10px}
`;
async function exportLang(lang) {
  const ko = lang === 'ko';
  const root = new URL(origin).href;
  let page;
  const scene = new URL('press-render-' + lang, root).href;
  const body = `<!doctype html><html lang="${lang}"><meta charset="utf-8"><base href="${root}"><link rel="stylesheet" href="style.css"><link rel="stylesheet" href="branch-floor.css"><style>${sheetStyle}</style><body class="wide"><div id="frame"><div class="head"><img src="assets/abo.svg" alt="">Agent Branch Office<span class="by">${ko ? '데스크톱 펫' : 'Desktop pets'} &nbsp; / &nbsp; ABO</span></div><div class="line"><h1></h1><span class="tag"></span></div>${branchFloor(lang, root)}<div class="spot"><div class="sample-portrait"></div><div class="spot-copy"><small></small><b></b><span></span><code></code></div></div><div class="footnote"><span>${ko ? '실제 앱 스킨 · 샘플 세션' : 'App sprites · sample sessions'}</span><span>github.com/kys42/agent-branch-office</span></div></div><script type="module" src="branch-motion.js"></script></body></html>`;
  async function openPage(width, height, scale) {
    page = await browser.newPage({ viewport: { width, height }, deviceScaleFactor: scale });
    page.on('pageerror', (err) => {
      throw err;
    });
    await page.route(scene, (r) => r.fulfill({ contentType: 'text/html; charset=utf-8', body }));
    await page.goto(scene, { waitUntil: 'networkidle' });
    await page.evaluate(() => document.fonts.ready);
  }
  await openPage(1200, 630, 1);
  async function select(index, wide = false) {
    const [a, b, context, id] = chapters[lang][index];
    const pet = colleague(id, lang);
    await page.evaluate(
      ({ a, b, context, id, pet, markup, wide, ko }) => {
        const el = (s) => document.querySelector(s);
        el('.line h1').replaceChildren(
          document.createTextNode(wide ? (ko ? '내 바탕화면에 ' : 'A branch office ') : a + ' '),
        );
        const em = document.createElement('em');
        em.textContent = wide ? (ko ? '지사를 열었다.' : 'on your desktop.') : b;
        el('.line h1').append(em);
        el('.tag').textContent = context;
        document.querySelectorAll('.branch-seat')[id].click();
        el('.sample-portrait').innerHTML = (id === 3 ? '<i class="pixel-fire"></i>' : '') + markup;
        el('.spot-copy small').textContent = pet.provider + '  /  ' + pet.status;
        el('.spot-copy b').textContent = pet.name;
        el('.spot-copy span').textContent = pet.line;
        el('.spot-copy code').textContent = pet.branch;
      },
      { a, b, context, id, pet, markup: sprite(pet, root, id), wide, ko },
    );
  }
  async function pose(ms) {
    await page.evaluate((ms) => {
      for (const a of document.getAnimations()) {
        a.pause();
        a.currentTime = ms;
      }
    }, ms);
  }
  await select(0, true);
  await pose(320);
  await page.screenshot({ path: path.join(assets, `branch-office-${lang}.png`) });
  // Render at 720 CSS pixels for legibility, with a 1.5× backing store for social exports.
  await page.close();
  await openPage(720, 900, 1.5);
  await page.evaluate(() => (document.body.className = 'portrait'));
  await select(1);
  await pose(260);
  await page.screenshot({ path: path.join(assets, `overtime-${lang}.png`) });
  const temp = path.join(cache, lang);
  await mkdir(temp, { recursive: true });
  let previous = -1;
  for (let i = 0; i < fps * seconds; i++) {
    const section = i < fps * 2 ? 0 : i < fps * 6 ? 1 : i < fps * 9 ? 2 : 3;
    if (section !== previous) {
      await select(section);
      previous = section;
    }
    await pose((i * 1000) / fps);
    await page.screenshot({
      path: path.join(temp, String(i).padStart(4, '0') + '.jpg'),
      type: 'jpeg',
      quality: 90,
    });
  }
  const master = path.join(cache, `shift-source-${lang}.mp4`);
  execFileSync('ffmpeg', [
    '-loglevel',
    'error',
    '-y',
    '-framerate',
    String(fps),
    '-i',
    path.join(temp, '%04d.jpg'),
    '-c:v',
    'libx264',
    '-preset',
    'fast',
    '-crf',
    '15',
    '-pix_fmt',
    'yuv420p',
    master,
  ]);
  const plan = {
    schema_version: 'video-edit-plan/v1',
    title: 'ABO · ' + lang,
    output: {
      width: 1080,
      height: 1350,
      fps,
      video_encoder: 'libx264',
      crf: 19,
      fade_in: 0,
      fade_out: 0,
    },
    clips: [
      {
        id: 'shift',
        source: master,
        source_in: 0,
        source_out: seconds,
        label: 'Sample branch office',
        reason: 'Roster, long-running Claude, running reviewer and delivery',
        mute_audio: true,
      },
    ],
  };
  await writeFile(path.join(cache, `edit-${lang}.json`), JSON.stringify(plan, null, 2));
  await page.close();
  await rm(temp, { recursive: true, force: true });
}
try {
  await Promise.all(['ko', 'en'].map(exportLang));
} finally {
  await browser.close();
}
