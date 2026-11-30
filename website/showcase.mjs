import { workstation, buddy, workstationCopy } from './workstation.mjs';
import { showcaseCopy } from './showcase-copy.mjs';

const chapterIds = ['desk-modes', 'popup-chat', 'terminal', 'workspace', 'field-guide'];
const modes = ['flag', 'row', 'tiny', 'pet'];
const colors = ['original', 'mint', 'lavender', 'butter'];
const escape = (value) =>
  value.replaceAll('&', '&amp;').replaceAll('"', '&quot;').replaceAll('<', '&lt;');
const title = ([first, last]) => `<h2>${escape(first)} <em>${escape(last)}</em></h2>`;
function switches(id, labels, name) {
  return `<div class="selector" data-tablist aria-label="${escape(name)}">${labels.map((label, i) => `<a id="${id}-choose-${i}" href="#${id}-${i}">${escape(label)}</a>`).join('')}</div>`;
}
export function showcase(lang, root, repo) {
  const c = showcaseCopy[lang];
  const os = workstationCopy[lang];
  const base = root + 'assets/showcase/';
  const path = (name) => base + name + '-' + lang + '.webp';
  const view = (name, alt) =>
    `<a class="enlarge" data-enlarge href="${path(name)}" aria-label="${c.zoom} · ${escape(alt)}"><span aria-hidden="true">⤢</span> ${c.zoom}</a>`;
  const chapterNav = `<nav class="chapters" aria-label="${lang === 'ko' ? '기능 바로가기' : 'Features'}"><div class="wrap">${c.chapters.map((label, i) => `<a href="#${chapterIds[i]}">${label}</a>`).join('')}</div></nav>`;
  const studio = `<section id="desk-modes" class="studio feature-section"><div class="wrap" data-tabs>
    <div class="exhibit-heading"><div><p class="kicker"><i></i>${c.chapters[0]}</p>${title(c.modesTitle)}</div><p>${escape(c.modesIntro)}</p></div>
    ${switches(
      'desk',
      c.modes.map((m) => m[0]),
      c.chapters[0],
    )}
    ${c.modes
      .map(
        (
          [name, heading, body, alt],
          i,
        ) => `<article data-panel class="landscape landscape-${modes[i]}" id="desk-${i}">
      <div class="os-screen" data-mode="${modes[i]}"><div class="os-place">${i === 0 ? workstation(lang, base) : ''}</div>
        <div class="desk-strip" tabindex="0" role="region" aria-label="${escape(alt)}"><img class="mode-capture" src="${path(modes[i])}" alt="${escape(alt)}" loading="lazy"></div>
        ${i === 2 || i === 3 ? `<button class="desk-alert" type="button" data-open-chat aria-expanded="false"><span></span><b>${os.name}</b> ${os.notice} ↗</button>` : ''}
      </div>
      <div class="desk-caption"><div class="landscape-copy"><h3>${escape(heading)}</h3><p>${escape(body)}</p></div>
      <div class="scene-foot"><a class="play-dock" data-play-dock href="${root}demo/?demo&amp;lang=${lang}#mini=${['floor', 'row', 'floor&amp;tiny', 'pet'][i]}"><b aria-hidden="true">▸</b> ${lang === 'ko' ? '이 모드 직접 써보기' : 'Try this mode'}</a><small>${c.pan} ↔</small>${view(modes[i], name)}</div></div>
    </article>`,
      )
      .join('')}</div></section>`;
  const chat = `<section id="popup-chat" class="chat-stage feature-section"><div class="wrap chat-layout" data-tabs>
    <div class="chat-copy"><p class="kicker"><i></i>${c.chapters[1]}</p>${title(c.chatTitle)}<p class="narrative">${escape(c.chatIntro)}</p>
    ${switches(
      'chat',
      c.chatSteps.map((step) => step[0]),
      c.chapters[1],
    )}</div>
    <div class="chat-windows">${c.chatSteps
      .map(
        ([label, body], i) => `<figure id="chat-${i}" data-panel>
      <div class="popup-mat contextual-popup" data-popup-scene><div class="popup-work-behind" aria-hidden="true"><span>studio / src / keyboard.ts</span><code>export function nextResult(index, count, key) {<br>&nbsp; const step = key === "ArrowDown" ? 1 : -1;<br>&nbsp; return (index + step + count) % count;<br>}</code></div>
      <div class="native-popup"><img class="popup-capture" src="${path(i ? 'reply' : 'chat')}" width="472" height="600" loading="lazy" alt="${escape(c.chatAlt[i])}"></div>${buddy(lang, base)}</div>
      <figcaption><p>${escape(body)}</p>${view(i ? 'reply' : 'chat', label)}</figcaption></figure>`,
      )
      .join('')}</div></div></section>`;
  const terminal = `<section id="terminal" class="term-stage feature-section"><div class="wrap" data-tabs>
    <div class="exhibit-heading"><div><p class="kicker"><i></i>${c.chapters[2]}</p>${title(c.terminalTitle)}</div><p>${escape(c.termIntro)}</p></div>
    ${switches('session', c.termTabs, c.chapters[2])}
    ${c.termTabs.map((label, i) => `<figure data-panel id="session-${i}" class="terminal-frame"><img width="900" height="430" loading="lazy" src="${path(i ? 'release' : 'terminal')}" alt="${escape(c.termAlt[i])}"><figcaption>${view(i ? 'release' : 'terminal', label)}</figcaption></figure>`).join('')}
    <div class="term-facts">${c.termInfo.map(([t, b]) => `<div><h3>${escape(t)}</h3><p>${escape(b)}</p></div>`).join('')}</div>
    <p class="term-note">${escape(c.termSupport)} <a href="${repo}/blob/main/docs/development/TERMINAL.md">${c.termDocs} ↗</a></p></div></section>`;
  const guide = `<section id="field-guide" class="field-guide feature-section"><div class="wrap">
    <div class="pet-bench" data-tabs><div class="pet-copy"><p class="kicker"><i></i>${c.chapters[4]}</p>${title(c.galleryTitle)}<p class="narrative">${escape(c.galleryIntro)}</p>
    ${switches('fur', c.dyes, c.colorLabel)}</div><div class="pet-display">${colors.map((color, i) => `<figure data-panel id="fur-${i}"><img class="cat" src="${base}cat-${color}.png" width="160" height="160" alt="${c.character} · ${c.dyes[i]}" loading="lazy"><figcaption>${c.character} <span> / </span> ${c.dyes[i]}</figcaption></figure>`).join('')}</div></div>
    <h2 class="field-title">${escape(c.moreTitle)}</h2><div class="feature-index">${c.features.map(([topic, heading, body, doc]) => `<article><small>${escape(topic)}</small><h3><a href="${repo}/blob/main/docs/development/${doc}">${escape(heading)} <span aria-hidden="true">↗</span></a></h3><p>${escape(body)}</p></article>`).join('')}</div></div></section>`;
  return {
    chapterNav,
    exhibits: studio + chat + terminal,
    guide,
    closeZoom: c.closeZoom,
    playgroundTitle: lang === 'ko' ? '샘플 바탕화면' : 'Sample desktop',
    playgroundHint:
      lang === 'ko'
        ? '책상이나 펫을 눌러 대화를 열어보세요.'
        : 'Click a desk or pet to open its conversation.',
    playgroundClose: lang === 'ko' ? '체험 닫기' : 'Close playground',
    filmLink: c.filmLink,
    tourLink: c.tourLink,
  };
}
