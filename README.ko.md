# Agent Office

[English](README.md) · [홈페이지](https://kys42.github.io/agent-office/ko/) · [샘플 사무실 입장](https://kys42.github.io/agent-office/demo/?demo&lang=ko)

[![Agent Office. 각자의 터미널, 하나의 사무실. 야간 사무실에서 일하는 세 픽셀 동료.](website/assets/cover-ko.png)](https://kys42.github.io/agent-office/ko/)

**에디터에서 일하다가, 나를 기다리는 동료만 돌아보세요.** Agent Office는 Claude Code, Codex, OpenClaw가 내 컴퓨터에 남긴 세션 기록을 읽어 픽셀 사무실을 만듭니다. 질문은 물어본 동료의 책상 위에 뜨고, 막 도착한 답변에는 내가 확인할 때까지 표시가 남습니다.

## 데스크톱 프리뷰 받기

| 컴퓨터 | 다운로드 | 설치 |
| --- | --- | --- |
| macOS · Apple Silicon | [개발자 서명 및 Apple 공증 DMG](https://github.com/kys42/agent-office/releases/download/v0.1.0-preview.1/Agent-Office-0.1.0-macOS-arm64-a32ca77.dmg) | Agent Office를 응용 프로그램 폴더로 옮기세요. |
| Windows · x64 | [포터블 ZIP · 무서명](https://github.com/kys42/agent-office/releases/download/v0.1.0-preview.1/Agent-Office-0.1.0-Windows-x64-a32ca77.zip) | 폴더 전체를 풀고 `Agent Office.exe`를 실행하세요. |

[릴리스 노트와 SHA-256 체크섬](https://github.com/kys42/agent-office/releases/tag/v0.1.0-preview.1) · [Windows 지원 범위](docs/development/WINDOWS.md) · [36초 영상으로 보기](https://kys42.github.io/agent-office/assets/office-tour-ko.mp4)

## 책상에서 대화까지

[![바탕화면 아래 책상 줄에서 동료들의 상태와 진행 소식이 보이는 샘플 화면.](website/assets/desktop-ko.webp)](https://kys42.github.io/agent-office/ko/#workspace)

- **바탕화면 한쪽에서** — 구석에 펫 하나만 두거나, 펼쳐서 여러 동료의 책상을 나란히 보세요. 말풍선의 소식을 펼쳐 읽고 그 자리에서 업무 카드를 열 수 있습니다.
- **사무실에서** — 프로젝트별로 구역이 생기고 같은 브랜치의 세션은 긴 책상을 함께 씁니다. 보조 에이전트는 옆에 앉습니다. 자주 보는 동료는 고정하고, 조용한 세션은 정해 둔 시간에 따라 라운지와 보관 공간으로 보낼 수 있습니다.
- **업무 카드에서** — 내 요청, 진행 상황, 최종 답변을 구분해 읽으세요. 연결된 PR과 워크트리, 생성한 문서를 확인하고 지원하는 터미널에는 후속 요청을 보낼 수 있습니다.
- **다음 작업을 시작할 때** — 여러 도구의 대화를 함께 검색하고, 답변에 북마크를 남기거나 Markdown 인수인계 문서로 복사하세요. Claude와 Codex의 사용 한도, 세션별 API 요금 기준 추정 비용도 확인할 수 있습니다.

## 데이터가 저장되는 곳

데스크톱 앱은 로컬 세션 기록을 읽어 이 컴퓨터의 SQLite에 색인을 만듭니다. 브라우저 데모는 샘플 세션을 사용합니다. Claude 사용량 조회는 Anthropic에 연결하고, GitHub 카드는 기존 `gh` 로그인으로 조회합니다. 여러 오피스를 연결하면 직접 설정한 컴퓨터 사이에서 데이터를 주고받습니다. 설정에서 수집을 일시 중지하거나 프로젝트를 제외할 수 있습니다.

MCP 서버를 연결하면 에이전트가 같은 색인에서 세션과 북마크를 검색하고 인수인계 자료를 읽을 수 있습니다. 터미널 답장과 원격 공유는 앱에서 별도로 설정합니다. [MCP 연결](docs/development/MCP.md) · [터미널 지원](docs/development/TERMINAL.md) · [원격 오피스](docs/development/MULTI-OFFICE.md)

<a id="build"></a>

## 소스에서 실행하기

Node.js 24 이상이 필요합니다. 앱을 한 번 열면 로컬 세션 수집을 시작합니다.

```bash
git clone https://github.com/kys42/agent-office.git
cd agent-office
npm ci
npm run build
npm start
```

화면만 보려면 `npx vite --host 127.0.0.1`을 실행한 뒤 [로컬 샘플 사무실](http://127.0.0.1:5173/?demo&lang=ko)을 여세요. 실제 세션을 읽는 수집기까지 함께 개발할 때는 `npm run dev`를 사용합니다.

[아키텍처](docs/development/ARCHITECTURE.md) · [세션 수집](docs/development/SESSION-INGESTION.md) · [상태 표시 정책](docs/golden/STATUS-POLICY.md) · [macOS 서명과 빌드](docs/development/MACOS-RELEASE.md) · [전체 문서](docs/README.md)

**라이선스** · [PolyForm Noncommercial 1.0.0](LICENSE.md)에 따라 비상업적 목적으로 이용할 수 있습니다. 함께 제공되는 외부 코드와 에셋에는 [각각의 라이선스](THIRD_PARTY_NOTICES.md)가 적용됩니다.
