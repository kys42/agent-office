// The same sample desktop stays mounted while views change and while the native dock is open.
const strings = {
  ko: {
    desk: '샘플 바탕화면',
    computer: '내 컴퓨터',
    notes: '릴리스 메모',
    term: '터미널',
    files: '파일 탐색기',
    editor: '코드 에디터',
    hide: '창 접기',
    expand: '창 크기 전환',
    noteText: '검색창 키보드 탐색을 이번 릴리스에 포함한다.\n',
    pageTitle: '검색 팔레트 릴리스 준비',
    brief: '에디터에서 손을 떼지 않고 검색 결과를 고르고 열 수 있도록 키보드 동작을 점검한다.',
    keys: '검토할 단축키',
    todo: '릴리스 체크리스트',
    tasks: ['방향키로 결과 이동', 'Enter로 결과 열기', '빈 결과 확인하기'],
    noteLabel: '작업 메모',
    saved: '이 탭의 메모',
    next: '코코의 소식',
    notice: '키보드 테스트가 끝났어요.',
    sample: '샘플 대화',
    close: '대화 닫기',
    you: '나',
    request: '검색창의 키보드 탐색을 확인해 줘.',
    answer: '6개 테스트를 통과했어요. Escape를 누르면 에디터로 돌아가요.',
    reply: '후속 요청 쓰기',
    send: '보내기',
    local: '이 바탕화면 안에서 주고받는 예시 대화예요.',
    name: '코코',
    read: '파일 열기',
    workspace: '작업 폴더',
    source: '소스',
    tests: '테스트',
    opened: '바탕화면 아이콘',
  },
  en: {
    desk: 'Sample desktop',
    computer: 'Computer',
    notes: 'Release notes',
    term: 'Terminal',
    files: 'File browser',
    editor: 'Code editor',
    hide: 'Minimize window',
    expand: 'Toggle window size',
    noteText: 'Ship keyboard navigation for the search palette in this release.\n',
    pageTitle: 'Ship the search palette',
    brief:
      'Verify the complete keyboard flow, from picking a search result to returning focus to the editor.',
    keys: 'Shortcuts in review',
    todo: 'Release checklist',
    tasks: ['Navigate with arrow keys', 'Open a result with Enter', 'Check the empty state'],
    noteLabel: 'Working notes',
    saved: 'Notes in this tab',
    next: 'News from Coco',
    notice: 'Keyboard tests are ready.',
    sample: 'Sample chat',
    close: 'Close conversation',
    you: 'You',
    request: 'Check keyboard navigation in the search palette.',
    answer: 'All six tests pass. Escape returns focus to the editor.',
    reply: 'Write a follow-up',
    send: 'Send',
    local: 'This sample conversation stays on this desktop.',
    name: 'Coco',
    read: 'Open file',
    workspace: 'Workspace',
    source: 'Source',
    tests: 'Tests',
    opened: 'Desktop icons',
  },
};
function glyph(base, key) {
  return `<img loading="lazy" width="52" height="48" alt="" src="${base}icon-${key}.webp">`;
}
function traffic(c) {
  return `<div class="traffic"><button type="button" data-minimize aria-label="${c.hide}" title="${c.hide}">−</button><button type="button" data-maximize aria-label="${c.expand}" title="${c.expand}">+</button></div>`;
}
export function workstation(lang, base) {
  const c = strings[lang];
  const apps = [
    ['files', 'computer', c.computer],
    ['code', 'folder', 'studio'],
    ['notes', 'notes', c.notes],
    ['terminal', 'terminal', c.term],
  ];
  const launch = (app, icon, label) =>
    `<button type="button" class="desk-icon" data-program="${app}">${glyph(base, icon)}<span>${label}</span></button>`;
  const code = [
    '<b>export function</b> <i>nextResult</i>(index, count, key) {',
    '  <b>if</b> (!count) <b>return</b> -1;',
    '  <b>const</b> step = key === <em>"ArrowDown"</em> ? 1 : -1;',
    '  <b>return</b> (index + step + count) % count;',
    '}',
    '',
    '<b>export const</b> shortcuts = {',
    '  next: <em>"ArrowDown"</em>,',
    '  previous: <em>"ArrowUp"</em>,',
    '  open: <em>"Enter"</em>,',
    '};',
  ]
    .map((v, i) => `<div><small>${i + 1}</small><code>${v || '&nbsp;'}</code></div>`)
    .join('');
  return `<div class="workstation-shell" data-workstation data-program-state="code">
  <div class="os-menubar"><span><i class="sys-mark" aria-hidden="true">✦</i><b>Studio</b><small>${c.desk}</small></span><span aria-hidden="true"><i class="net-bars"></i><i class="battery"></i><time>09:41</time></span></div>
  <nav class="desk-icons" aria-label="${c.opened}">${apps.map((a) => launch(...a)).join('')}</nav>
  <div class="work-win" data-work-win>
  <div class="win-title" tabindex="0" title="${lang === 'ko' ? '제목줄을 끌거나 방향키로 창 이동' : 'Drag the title bar or use the arrow keys to move the window'}">${traffic(c)}<b data-window-title>${c.editor}</b><span>studio</span></div>
  <div class="window-body">
   <div class="code-app" data-program-pane="code">
    <aside class="file-tree"><b>${c.files}</b><strong>⌄ studio</strong><small>⌄ src</small><button type="button" data-program="code"><i>TS</i> keyboard.ts</button><button type="button" data-program="notes"><i>ᴍ↓</i> RELEASE.md</button></aside>
    <div class="source-pane" role="region" aria-label="keyboard.ts" tabindex="0"><div class="file-tabs"><b>TS</b> keyboard.ts <i>●</i></div><div class="code-crumb">studio <span>›</span> src <span>›</span> keyboard.ts</div><div class="source-lines">${code}</div></div>
    <div class="editor-status">⑂ feat/keyboard-nav <span>TypeScript · UTF-8</span></div>
   </div>
   <div class="notes-app" data-program-pane="notes" hidden><div class="note-heading"><b>RELEASE.md</b><span>studio / docs</span></div><div class="note-document"><header><small>studio / search-palette</small><h4>${c.pageTitle}</h4><p>${c.brief}</p></header><div class="note-body"><fieldset><legend>${c.todo}</legend>${c.tasks.map((t, i) => `<label><input type="checkbox" ${i < 2 ? 'checked' : ''}> ${t}</label>`).join('')}</fieldset><label class="note-writing">${c.noteLabel}<textarea aria-label="${c.noteLabel}" spellcheck="false">${c.noteText}</textarea></label></div><div class="note-keys"><span>${c.keys}</span><kbd>↑</kbd><kbd>↓</kbd><kbd>Enter ↵</kbd><kbd>Esc</kbd></div></div><div class="note-status"><span data-task-count>2 / 3</span><span>${c.saved}</span></div></div>
   <div class="files-app" data-program-pane="files" hidden><div class="finder-path">${c.computer} <span>›</span> Studio HD <span>›</span> Work</div><div class="finder-items">${apps
     .slice(1)
     .map((a) => launch(...a))
     .join('')}</div></div>
   <div class="mini-term-app" data-program-pane="terminal" hidden><img loading="lazy" src="${base}terminal-${lang}.webp" alt="${c.term} · studio"></div>
  </div></div>
  <aside class="desktop-chat" data-context-chat aria-label="${c.sample}" hidden>
    <div class="context-head"><img src="${base}../claude.png" width="32" height="32" alt=""><div><b>${c.name}</b><small>Claude Code · studio</small></div><button type="button" data-hide-chat aria-label="${c.close}">×</button></div>
    <div class="context-log" role="log" aria-label="${c.sample}"><p class="from-user"><small>${c.you}</small>${c.request}</p><p class="from-pet"><small>${c.name}</small>${c.answer}</p></div>
    <form class="context-reply"><input aria-label="${c.reply}" placeholder="${c.reply}" maxlength="250" required autocomplete="off"><button type="submit">${c.send} ↑</button></form>
    <small class="context-note">${c.local}</small>
  </aside></div>`;
}
export function buddy(lang, base) {
  const c = strings[lang];
  return `<button type="button" class="present-pet" data-buddy aria-label="${c.name} · Claude Code · ${c.next}" aria-expanded="true"><span class="pet-stand"><img src="${base}../claude.png" width="64" height="64" alt=""></span><b>${c.name} <i>· Claude Code</i></b></button>`;
}
export { strings as workstationCopy };
