// Synthetic teammates, with the same four-frame sheets and poses as the desktop app.
// [name, sheet, pose row, provider, branch, English update, Korean update]
export const crew = [
  [
    'Miso',
    'devcat-mint',
    1,
    'Codex',
    'feat/search',
    'Indexing the last 3 files.',
    '마지막 파일 3개 색인 중.',
  ],
  [
    'Bolt',
    'retrobot-sky',
    2,
    'Codex',
    'feat/search',
    'Checking the keyboard flow.',
    '키보드 동작 확인 중.',
  ],
  [
    'Boba',
    'slime-lavender',
    4,
    'OpenClaw',
    'docs/guide',
    'The first draft is ready.',
    '초안 나왔어요.',
  ],
  [
    'Coco',
    'claude',
    1,
    'Claude Code',
    'fix/checkout',
    'Two hours in. Found the flaky test.',
    '두 시간 만에 그 불안정한 테스트 찾았다.',
  ],
  [
    'Pip',
    'cloud-butter',
    2,
    'Claude Code',
    'fix/checkout',
    'Reading the failing trace.',
    '실패한 트레이스를 읽는 중.',
  ],
  [
    'Kiwi',
    'pebble-mint',
    1,
    'OpenClaw',
    'docs/guide',
    'Updating the examples.',
    '예제 업데이트 중.',
  ],
  [
    'Roo',
    'devcat-peach_walk',
    2,
    'Codex',
    'feat/search',
    'On my way to review the PR.',
    'PR 리뷰하러 가는 중!',
  ],
  [
    'Fern',
    'openclaw-mint',
    1,
    'OpenClaw',
    'docs/mobile',
    'Checking the mobile layout.',
    '모바일 레이아웃 확인 중.',
  ],
  [
    'Mochi',
    'devcat-lavender',
    6,
    'Claude Code',
    'fix/resize',
    'Waiting for the next request.',
    '다음 요청까지 잠깐 쉬는 중.',
  ],
  [
    'Chip',
    'codex-butter',
    1,
    'Codex',
    'feat/dock',
    'Polishing the desk layout.',
    '책상 간격 다듬는 중.',
  ],
  [
    'Plum',
    'slime-peach',
    2,
    'OpenClaw',
    'feat/dock',
    'Comparing two layouts.',
    '배치 두 개 비교 중.',
  ],
  [
    'Nova',
    'retrobot-lavender',
    4,
    'Codex',
    'fix/resize',
    'The resize fix is ready.',
    '창 크기 수정 완료.',
  ],
  [
    'Bean',
    'pebble-sky',
    1,
    'Claude Code',
    'docs/mobile',
    'Writing the last example.',
    '마지막 예제 작성 중.',
  ],
  [
    'Sunny',
    'cloud-peach',
    4,
    'OpenClaw',
    'docs/guide',
    'Release notes ready to read.',
    '릴리스 노트 다 썼어요.',
  ],
];

const koreanNames = [
  '미소',
  '볼트',
  '보바',
  '코코',
  '핍',
  '키위',
  '루',
  '펀',
  '모찌',
  '칩',
  '플럼',
  '노바',
  '빈',
  '써니',
];
export const sceneCopy = {
  en: {
    sample: 'Sample sessions',
    address: 'fieldnotes.example / engineering',
    journal: 'Engineering journal',
    issue: 'Issue 014',
    title: ['Small branches,', 'better reviews.'],
    deck: 'A field guide to shipping one change at a time.',
    category: 'FIELD GUIDE',
    reading: '4 min read',
    floor: 'On the floor',
    count: '14 teammates',
    pick: 'Select a teammate',
    pause: 'Pause motion',
    play: 'Play motion',
    time: '2h 08m',
    duty: ['Working', 'Thinking', 'Ready', 'Resting', 'Running'],
  },
  ko: {
    sample: '샘플 세션',
    address: 'fieldnotes.example / engineering',
    journal: '엔지니어링 저널',
    issue: '제014호',
    title: ['작은 브랜치가', '리뷰를 바꾼다.'],
    deck: '한 번에 한 가지 변경을 배포하는 팀의 작업 노트.',
    category: '개발 노트',
    reading: '읽는 시간 4분',
    floor: '지금 근무 중',
    count: '동료 14명',
    pick: '동료를 골라 보세요',
    pause: '움직임 멈추기',
    play: '움직임 재생',
    time: '2시간 08분',
    duty: ['작업 중', '생각 중', '완료', '휴식', '달리는 중'],
  },
};
export function colleague(i, lang) {
  const [name, sheet, pose, provider, branch, en, ko] = crew[i];
  const c = sceneCopy[lang];
  return {
    name: lang === 'ko' ? koreanNames[i] : name,
    sheet,
    pose,
    provider,
    branch,
    line: lang === 'ko' ? ko : en,
    status:
      i === 3 ? c.time : c.duty[sheet.endsWith('_walk') ? 4 : { 1: 0, 2: 1, 4: 2, 6: 3 }[pose]],
  };
}
export function sprite(pet, root, i) {
  return `<span class="branch-sprite" style="background-image:url('${root}demo/sprites/${pet.sheet}.png');--rows:${pet.sheet.endsWith('_walk') ? 3 : 8};--pose:${pet.pose};--delay:-${(i * 97) % 530}ms" aria-hidden="true"></span>`;
}
export function branchFloor(lang, root) {
  const c = sceneCopy[lang];
  const coco = colleague(3, lang);
  const seats = crew
    .map((_, i) => {
      const p = colleague(i, lang);
      return `<button type="button" class="branch-seat ${i === 3 ? 'hot' : i === 6 ? 'runner' : ''}" data-name="${p.name}" data-detail="${p.line}" data-status="${p.status}" data-provider="${p.provider}" data-branch="${p.branch}" aria-label="${p.name} · ${p.provider} · ${p.status}" aria-pressed="${i === 3}">
      <span class="seat-shadow"></span>${i === 3 ? '<i class="pixel-fire"></i>' : ''}${sprite(p, root, i)}<span class="seat-indicator"></span></button>`;
    })
    .join('');
  return `<div class="branch-stage" data-branch-floor>
    <div class="branch-browser"><div class="branch-chrome" aria-hidden="true"><span class="lights">● ● ●</span><span class="address">▣ &nbsp; ${c.address}</span><span class="chrome-more">···</span></div>
    <div class="branch-paper" aria-hidden="true"><div class="journal-mast"><b>Fieldnotes<span>✳</span></b><small>${c.journal} &nbsp; / &nbsp; ${c.issue}</small></div>
    <div class="journal-grid"><div class="journal-copy"><small>${c.category} &nbsp; / &nbsp; GIT</small><strong>${c.title.join('<br>')}</strong><p>${c.deck}</p><span>${c.reading} &nbsp; · &nbsp; Editorial</span></div>
    <div class="journal-art"><svg viewBox="0 0 260 125" fill="none" aria-hidden="true"><g stroke="#17483c" stroke-width="5" stroke-linecap="square"><path d="M10 94H251"/><path d="M49 94c23 0 11-55 42-55h53c31 0 17 55 52 55"/><path d="M109 39c17 0 16-22 34-22h44"/></g><g fill="#f8efc9" stroke="#163f35" stroke-width="4"><circle cx="23" cy="94" r="7"/><circle cx="49" cy="94" r="7"/><circle cx="98" cy="39" r="7"/><circle cx="145" cy="39" r="7"/><circle cx="194" cy="94" r="7"/><circle cx="235" cy="94" r="7"/></g><path d="M179 9h16v16h-16z" fill="#e67744" stroke="#163f35" stroke-width="4"/></svg><span>FIG. 01 &nbsp; / &nbsp; feat → main</span></div></div></div>
    <div class="branch-deck"><div class="deck-guide"><b>ABO</b><span>${c.count}</span></div>
    <div class="branch-bubble" role="status"><span><b data-pet-name>${coco.name}</b> · <span data-pet-provider>${coco.provider}</span> <strong data-pet-status>${coco.status}</strong></span><span data-pet-line>${coco.line}</span><code data-pet-branch>${coco.branch}</code></div>
    <div class="branch-seats" role="group" aria-label="${c.pick}">${seats}</div></div></div>
    <div class="branch-caption"><span>${c.sample} &nbsp; · &nbsp; ${c.pick}</span><button type="button" data-motion data-play="${c.play}" data-pause="${c.pause}" aria-pressed="false">Ⅱ &nbsp; ${c.pause}</button></div></div>`;
}
