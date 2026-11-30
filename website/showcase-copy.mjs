export const showcaseCopy = {
  ko: {
    chapters: ['바탕화면 모드', '팝업 채팅', '내장 터미널', '큰 사무실', '꾸미기와 연결'],
    modesTitle: ['오늘의 바탕화면은', '어떤 사무실인가요?'],
    modesIntro:
      'studio 폴더를 열거나 릴리스 메모를 적어보세요. 일하던 창을 그대로 두고 아래에서 동료들의 자리를 바꿀 수 있어요.',
    modes: [
      [
        '깃발 모드',
        '프로젝트마다 깃발 하나.',
        '같은 브랜치의 동료는 긴 책상을 함께 써요. 앱에서 깃발을 끌면 그 팀의 책상과 보조 동료까지 함께 움직여요.',
        '프로젝트 이름을 단 세로 깃발 사이로 긴 책상과 픽셀 동료가 모인 바닥 보기.',
      ],
      [
        '한 줄 모드',
        '화면 끝에 나란히, 출근.',
        '에디터 아래에 책상을 한 줄로 펼쳐요. 브랜치와 이름표를 훑고 말풍선을 펼치면 방금 도착한 답을 읽을 수 있어요.',
        '프로젝트 표지와 브랜치 명패, 동료의 진행 소식이 나란히 뜬 책상 줄.',
      ],
      [
        '쪼꼬미 모드',
        '책상은 작아져도, 신호는 남아요.',
        '릴리스 메모를 적는 동안에도 화면 아래 동료들의 상태 점이 보여요. 코코의 소식을 눌러 답장하고, 적던 메모로 돌아오세요.',
        '소형 책상 위의 상태 점과 오른쪽의 인원 표시 알약.',
      ],
      [
        '데스크 펫',
        '한 자리만 내주세요.',
        '구석에 펫 한 마리를 두고 동료를 넘겨봐요. 펫을 누르면 그 동료의 대화 카드가 열려요. 일하다 잠깐 쓰다듬을 수도 있어요.',
        '주의 표시와 상태별 숫자가 붙은 데스크 펫 한 마리.',
      ],
    ],
    sampleDesktop: '샘플 바탕화면',
    pan: '책상을 옆으로 밀어 보세요',
    zoom: '크게 보기',
    closeZoom: '확대 화면 닫기',
    chatTitle: ['책상을 톡.', '대화가 바로 옆에.'],
    chatIntro:
      '터미널 탭을 찾아다닐 필요 없이 동료를 누르세요. 내가 보낸 요청과 진행 소식, 최종 답변이 그 동료의 작은 창에 모여요.',
    chatSteps: [
      [
        '도착한 답변',
        '결과를 읽고, 필요한 문장은 책갈피로 남겨요. 자주 보는 대화는 창으로 고정할 수 있어요.',
      ],
      [
        '후속 요청 쓰기',
        '연결된 터미널로 바로 답장해요. 다른 동료를 보러 다녀와도 쓰던 초안은 이 대화에 남아요.',
      ],
    ],
    chatAlt: [
      '코코의 업무 카드. 요청과 진행 소식, 키보드 테스트 결과가 구분돼 있어요.',
      '같은 팝업 카드 아래 입력창에 다음 확인 요청을 작성한 모습.',
    ],
    terminalTitle: ['창을 닫아도', '일은 이어져요.'],
    termIntro:
      'Claude Code와 Codex를 앱의 내장 터미널에서 시작하세요. 창을 숨겨도 프로세스는 계속 돌고, 다시 열면 작업하던 터미널 화면이 복원돼요.',
    termTabs: ['키보드 탐색 · Claude', '릴리스 점검 · Codex'],
    termAlt: [
      '터미널 관리 창의 studio 프로젝트 안에서 Claude의 키보드 탐색 테스트가 선택된 모습.',
      '같은 관리 창에서 Codex를 골라 빌드 결과를 확인하는 모습.',
    ],
    termInfo: [
      ['프로젝트별 세션 목록', '별명과 마지막 메시지를 보고 원하는 세션으로 전환해요.'],
      ['찾기·붙여넣기·파일 드롭', '터미널 안에서 검색하고 파일 경로를 입력 위치로 옮겨요.'],
      ['프로젝트 미니 셸', '깃발에서 해당 폴더의 미니 터미널을 열어 짧은 명령을 실행해요.'],
    ],
    termSupport:
      '내장 터미널은 macOS·Linux 데스크톱의 실험 기능이에요. 설정에서 켤 수 있어요. 폴더 미니 셸은 tmux를 사용해요.',
    termDocs: '터미널 지원 범위',
    galleryTitle: ['동료에게', '내 색을 입히세요.'],
    galleryIntro:
      '동료마다 캐릭터와 색, 소품을 고를 수 있어요. 개발 고양이에게 어울릴 색을 골라보세요.',
    dyes: ['오리지널', '민트', '라벤더', '버터'],
    colorLabel: '개발 고양이 색상',
    character: '개발 고양이',
    moreTitle: '하루의 작업까지 이어서.',
    features: [
      [
        '프로젝트 · 워크트리',
        '작업 위치를 따라가는 책상',
        '같은 저장소의 워크트리를 한 팀으로 보고, 작업 흔적으로 확인된 브랜치와 연결된 PR·이슈를 동료 카드에서 열어요.',
        'USAGE-AND-WORKSPACE.md',
      ],
      [
        '한도 · 비용',
        '얼마나 함께 일했는지',
        'Claude와 Codex가 제공하는 사용 한도와 갱신 시간을 확인해요. 세션 토큰으로 계산한 API 요금 기준 추정 비용도 모여요.',
        'USAGE-AND-WORKSPACE.md',
      ],
      [
        '기억 · 인수인계',
        '어제의 답을 다음 동료에게',
        '여러 도구의 대화를 함께 검색하고, 책갈피에 메모를 붙여요. 인수인계는 Markdown으로 복사하고 에이전트는 MCP로 찾아볼 수 있어요.',
        'MCP.md',
      ],
      [
        '멀티 오피스',
        '다른 컴퓨터의 동료도 한 층에',
        '연결한 오피스의 동료를 함께 보고, 어느 컴퓨터의 세션인지 구분해요. 허용한 원격 오피스에서는 새 대화도 시작할 수 있어요.',
        'MULTI-OFFICE.md',
      ],
      [
        'OpenClaw · 보조 동료',
        '한 비서의 여러 실행을 한자리에서',
        'OpenClaw는 페르소나별로 모이고 실행 기록은 안에서 골라 봐요. 작업을 돕는 보조 동료는 메인 책상 옆에 붙어요.',
        'SESSION-INGESTION.md',
      ],
      [
        '결과 · 산출물',
        '답변 뒤의 파일까지',
        '최종 답변과 생성한 문서를 같은 업무 카드에서 찾아요. 산출물 탭이나 대화 속 파일 칩을 열면 결과를 바로 살펴볼 수 있어요.',
        'POPUP-CARDS.md',
      ],
    ],
    moreLink: '기능 문서',
    filmLink: '데스크톱 하이라이트',
    tourLink: '기존 사무실 투어',
  },
  en: {
    chapters: [
      'Desktop modes',
      'Popup chat',
      'Built-in terminal',
      'Office floor',
      'Pets & connections',
    ],
    modesTitle: ['One team.', 'Four ways to keep it close.'],
    modesIntro:
      'Open the studio folder or edit the release notes. Keep that window in place while your teammates move from a project floor to a row, tiny desks or a pet.',
    modes: [
      [
        'Project flags',
        'Give each project a flag.',
        'Teammates on a branch share a long desk. In the app, drag a project flag and its desks and helpers travel together.',
        'A floor of shared desks grouped between vertical project flags.',
      ],
      [
        'Desk row',
        'A team along the edge.',
        'Unfold a row beneath your editor. Scan names and branches, then expand the speech bubble above the teammate with a new reply.',
        'A row of named desks with branch labels, project signs and progress bubbles.',
      ],
      [
        'Tiny desks',
        'Small desks. Visible signals.',
        'Write a release note while the team stays along the bottom edge. Open Coco’s update, leave a reply, then return to the note you were editing.',
        'Miniature desks with status dots and a compact tally at the edge.',
      ],
      [
        'Desk pet',
        'Room for one little friend.',
        'Keep a single pet in the corner. Cycle through teammates, click to open a conversation or give the pet a little pat.',
        'One desk pet with an attention marker and a compact activity tally.',
      ],
    ],
    sampleDesktop: 'Sample desktop',
    pan: 'Swipe to see the desks',
    zoom: 'Enlarge',
    closeZoom: 'Close enlarged view',
    chatTitle: ['Click a desk.', 'Pick up the conversation.'],
    chatIntro:
      'Select a teammate without hunting for a terminal tab. Your request, their progress and the final reply arrive together in a small desktop window.',
    chatSteps: [
      [
        'Read the reply',
        'Bookmark the part you need. Pin a conversation you want to keep beside your editor.',
      ],
      [
        'Write a follow-up',
        'Reply through a connected terminal. Switch teammates and your unfinished draft stays with its conversation.',
      ],
    ],
    chatAlt: [
      'Coco’s popup work card showing a request, a progress message and the final keyboard test result.',
      'The same popup with a follow-up draft in its reply box.',
    ],
    terminalTitle: ['Close the window.', 'Keep the session.'],
    termIntro:
      'Start Claude Code or Codex in the built-in terminal. Hide its window while the process keeps running. Open it again to pick up the same terminal screen.',
    termTabs: ['Keyboard navigation · Claude', 'Release checks · Codex'],
    termAlt: [
      'The terminal manager with the keyboard navigation session selected in the studio project.',
      'The same manager with the release checks session selected and its build output visible.',
    ],
    termInfo: [
      ['Sessions by project', 'Switch using the session name and its latest message.'],
      ['Find, paste, drop', 'Search terminal output and drop a file to insert its path.'],
      [
        'A shell for the folder',
        'Open a project’s mini terminal from its flag to run a quick command.',
      ],
    ],
    termSupport:
      'The experimental built-in terminal is available on macOS and Linux desktop. Enable it in Settings. The folder mini terminal uses tmux.',
    termDocs: 'Terminal support',
    galleryTitle: ['Give a teammate', 'a look of their own.'],
    galleryIntro:
      'Pick a character, color and accessory for individual teammates. Try a coat color on the developer cat.',
    dyes: ['Original', 'Mint', 'Lavender', 'Butter'],
    colorLabel: 'Developer cat color',
    character: 'Developer cat',
    moreTitle: 'What travels with a session.',
    features: [
      [
        'Projects · worktrees',
        'A desk that follows the work',
        'Related worktrees share a project. Open the branch verified from recent activity and follow linked pull requests and issues from the work card.',
        'USAGE-AND-WORKSPACE.md',
      ],
      [
        'Limits · cost',
        'See the hours add up',
        'Inspect reported Claude and Codex limits and reset times. Per-session token counts also give you an API-equivalent cost estimate.',
        'USAGE-AND-WORKSPACE.md',
      ],
      [
        'Memory · handoffs',
        'Carry an answer into tomorrow',
        'Search conversations across tools, annotate bookmarks and copy a Markdown handoff. An agent can look up that same history via MCP.',
        'MCP.md',
      ],
      [
        'Connected offices',
        'Another computer, on the same floor',
        'Bring in teammates from paired offices and see which machine owns each session. Start a conversation on a remote office that allows it.',
        'MULTI-OFFICE.md',
      ],
      [
        'OpenClaw · helpers',
        'One assistant, many runs',
        'OpenClaw runs live inside their persona’s work card. A helper working on a task sits beside the teammate who called it.',
        'SESSION-INGESTION.md',
      ],
      [
        'Results · files',
        'Go from a reply to its output',
        'See generated documents beside the final reply in the work card. Open an output from the artifacts tab or from a file chip in the conversation.',
        'POPUP-CARDS.md',
      ],
    ],
    moreLink: 'Feature guide',
    filmLink: 'Desktop highlights',
    tourLink: 'Office walkthrough',
  },
};
