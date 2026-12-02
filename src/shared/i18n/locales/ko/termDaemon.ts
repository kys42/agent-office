import type { Messages } from '../en';

export const termDaemon: Messages['termDaemon'] = {
  title: '터미널 데몬',
  state: {
    current: '버전 일치',
    outdated: '이전 버전',
    disconnected: '연결 끊김',
    refused: '연결 거절',
    off: '꺼짐',
  },
  stateHint: {
    current: '지금 앱과 같은 버전으로 돌고 있어요.',
    outdated:
      '앱을 업데이트하기 전에 띄운 데몬이에요. 여기서 새로 띄운 세션은 보호된 폴더(문서·데스크탑·다운로드·iCloud)를 읽지 못할 수 있어요.',
    disconnected:
      '터미널 데몬이 답하지 않거나, 세션이 돌던 중에 끝났어요. 새 세션을 띄우려면 다시 시작하세요.',
    refused:
      '터미널 데몬이 이 앱의 연결을 거절해요(키나 프로토콜 불일치). 앱을 다시 켜거나 활성 상태 보기에서 agent-office-term-host를 끝내 주세요.',
    off: '내장 터미널 세션을 처음 시작할 때 켜져요.',
  },
  reasons: {
    unreported: '이 확인이 생기기 전 앱이 띄움',
    moved: '다른 위치의 앱으로 돌고 있음',
    missing: '그 앱이 옮겨졌거나 지워짐',
    replaced: '그 뒤에 앱을 다시 설치함',
    build: '다른 빌드',
    version: '다른 앱 버전',
  },
  uptime: (when) => `${when}부터 실행`,
  sessions: (n) => `세션 ${n}개`,
  version: (v) => `v${v}`,
  update: '업데이트',
  updateTitle:
    '세션을 이 버전의 터미널 데몬으로 옮겨요. 조용한 세션은 끝내고 같은 폴더에서 이어 열고, 일하는 세션은 기다려요.',
  restart: '다시 시작',
  restartTitle: '터미널 데몬을 멈추고 새로 띄워요 (세션은 업데이트처럼 옮겨요)',
  cancelWait: '기다리지 않기',
  waiting: (n) => `세션 ${n}개가 일을 마치면 알아서 업데이트해요.`,
  waitingSome: '일하는 세션이 끝나면 알아서 업데이트해요.',
  running: '터미널 데몬을 업데이트하는 중…',
  banner: '터미널 데몬이 이전 버전이에요',
  bannerDetail:
    '보호된 폴더(문서·데스크탑 등)에서 새로 띄운 세션이 바로 끝날 수 있어요. 업데이트하면 돌고 있는 세션을 옮겨요.',
  bannerLost: '터미널 데몬이 답하지 않아요',
  bannerLostDetail: '돌던 세션이 끝났을 수 있어요. 새 세션을 띄우려면 다시 시작하세요.',
  bannerRefused: '터미널 데몬이 이 앱의 연결을 거절해요',
  bannerRefusedDetail: '키나 프로토콜이 맞지 않아요. 보통 앱을 다시 켜면 풀려요.',
  mode: '터미널 데몬 업데이트',
  modeHint:
    '앱을 업데이트해도 이전 버전의 터미널 데몬은 계속 돌아요. 자동: 모든 세션이 조용하고 이어 열 수 있으면 새 데몬으로 옮기고, 아니면 알리고 기다려요. 묻기: 알리기만 해요.',
  modeAuto: '자동',
  modeAsk: '묻기',
  why: {
    busy: '일하는 중이거나 답을 기다림',
    active: '방금 활동함',
    unknown: '이어 열 수 없음',
    off: '내장 터미널이 꺼져 있음',
  },
  confirmTitle: '터미널 데몬 업데이트',
  confirmMessage: '지금은 모든 세션을 옮길 수 없어요.',
  confirmMove: (n) => `세션 ${n}개는 끝내고 새 데몬에서 같은 폴더로 이어 열어요.`,
  confirmWait: '기다리는 세션 (일하는 중·답 기다림):',
  confirmLose: '끝나고 돌아오지 않는 세션:',
  confirmWhenQuiet: '작업 끝나면 자동으로',
  confirmForce: '지금 강제로…',
  confirmCancel: '취소',
  forceTitle: '지금 업데이트할까요?',
  forceMessage: '다음 세션이 지금 끝나요:',
  forceDetail:
    '하던 작업은 중단돼요. 이어 열 수 있는 대화는 같은 폴더에서 다시 열고, 나머지는 사라져요. 되돌릴 수 없어요.',
  forceButton: '끝내고 업데이트',
  loseOnlyButton: '끝내고 업데이트',
  unnamed: '세션',
  updated: (woke) =>
    woke
      ? `터미널 데몬을 업데이트했어요. 세션 ${woke}개를 이어 열었어요.`
      : '터미널 데몬을 업데이트했어요.',
  wakeUncertain: (n) =>
    `세션 ${n}개는 시작했을 수 있지만 확인하지 못했어요. 다시 띄우기 전에 확인해주세요.`,
  wakeFailed: (n) => `세션 ${n}개는 이어 열지 못해 ‘잠듦’으로 남겨 뒀어요.`,
  updateFailed:
    '터미널 데몬을 멈추지 못했어요. 다시 시도하거나 활성 상태 보기에서 agent-office-term-host를 끝내 주세요.',
  nothing: '터미널 데몬이 이미 최신이에요.',
  unguardedMessage: '이전 버전의 터미널 데몬이라 확인을 받은 뒤에만 멈춰요.',
  unguardedNothing: '지금 그 안에서 도는 세션은 없어요.',
  answersAgain: '터미널 데몬이 다시 답해서 끝내지 않았어요. 이전 버전이면 업데이트하세요.',
  reopenUnknown: '여기서 돌던 대화를 알 수 없어 이어서 열 수 없어요. 카드에서 다시 시작해주세요.',
  notYet: '터미널 데몬이 답하지 않은 지 아직 오래되지 않았어요. 잠시 뒤 다시 시도해주세요.',
  offNow: '지금 도는 터미널 데몬이 없어요. 다음 내장 터미널 세션을 시작할 때 새로 켜져요.',
  changed: '그사이 세션이 바뀌어 업데이트를 멈췄어요. 다시 업데이트하면 바뀐 목록을 보여 드려요.',
  notifyOutdated: '터미널 데몬이 이전 버전이에요 · 업데이트',
  notifyOutdatedBody: '설정 › 터미널이나 터미널 관리 창에서 업데이트할 수 있어요.',
  notifyOutdatedAuto: '모든 세션이 조용해지면 알아서 업데이트해요.',
  notifyCrashed: '터미널 데몬이 끝났어요',
  notifyCrashedBody: '그 안에서 돌던 세션도 끝났어요.',
  notifyLost: '터미널 데몬이 답하지 않아요',
  notifyLostBody: '설정 › 터미널에서 다시 시작할 수 있어요.',
  notifyRecovered: '터미널 데몬이 다시 연결됐어요',
  notifyRecoveredBody: '내장 터미널 세션을 다시 띄울 수 있어요.',
  preflightTitle: '터미널 데몬이 이전 버전이에요',
  preflightMessage: (folder) =>
    `macOS는 폴더 접근 권한을 앱 버전에 묶어 둬서, ${folder}에서 띄운 세션이 그 폴더를 읽지 못할 수 있어요.`,
  preflightDetail: '업데이트하면 돌고 있는 세션을 이 버전의 터미널 데몬으로 먼저 옮겨요.',
  preflightUpdate: '업데이트하고 시작',
  preflightAnyway: '그대로 시작',
  preflightCancelled: '시작하지 않았어요.',
  ended: {
    title: '에이전트가 끝났어요',
    restart: '업데이트 후 다시 시작 필요',
    restartHint: '에이전트가 스스로 업데이트하고 다시 시작해 달라고 했어요.',
    reopen: '이어서 다시 열기',
    reopenTitle: '같은 대화를 같은 폴더에서 새 세션으로 이어서 열어요 (⌘R)',
    reopenOff: '여기서 돌던 대화를 알 수 없거나 내장 터미널이 꺼져 있어요.',
    dismiss: '닫기',
    dismissTitle: '목록에서 지금 지워요',
  },
  failure: {
    title: '시작하자마자 끝났어요',
    kind: {
      'folder-access': '폴더 접근 권한 문제',
      'not-found': '실행 파일을 찾지 못함',
      generic: '오류로 끝남',
    },
    hint: {
      outdated:
        '터미널 데몬이 이전 버전 앱이라 macOS가 이 폴더를 읽지 못하게 막았어요. 데몬을 업데이트한 뒤 다시 시작하세요.',
      privacy:
        'macOS가 이 폴더를 읽지 못하게 막았어요. 시스템 설정 › 개인정보 보호 및 보안 › 파일 및 폴더에서 Agent Office를 허용한 뒤 다시 시작하세요.',
      folder: '폴더를 읽지 못했어요. 폴더가 있는지, 열 수 있는지 확인해주세요.',
      notFound:
        '프로그램이나 그 안에서 실행하는 것을 찾지 못했어요. CLI 경로를 확인하거나 터미널에서 한 번 직접 실행해 보세요.',
      generic: '마지막 출력을 아래에 보여드려요.',
    },
    folder: {
      documents: '문서 폴더',
      desktop: '데스크탑',
      downloads: '다운로드 폴더',
      icloud: 'iCloud Drive',
      volume: '외장 볼륨',
    },
    exit: (code, signal, seconds) =>
      `${code !== null ? `종료 코드 ${code}` : signal !== null ? `시그널 ${signal}` : '끝남'} · ${seconds < 1 ? '1초 안에' : `${Math.round(seconds)}초 만에`}`,
    output: '마지막 출력',
    noOutput: '아무것도 출력하지 않았어요.',
    hiddenOutput: '화면 내용을 숨기는 동안에는 보여주지 않아요.',
    update: '데몬 업데이트',
    privacy: '파일 및 폴더 설정 열기',
    badge: '시작 실패',
    notify: (kind) => `시작하자마자 끝났어요 · ${kind}`,
    notifyBody: '터미널을 열어 이유를 확인하세요.',
    launch: (kind, hint) => `시작하자마자 끝났어요 (${kind}). ${hint}`,
  },
};
