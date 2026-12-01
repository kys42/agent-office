# Agent Branch Office

[English](README.md) · [홈페이지](https://kys42.github.io/agent-branch-office/ko/) · [샘플 사무실 입장](https://kys42.github.io/agent-branch-office/demo/?demo&lang=ko)

[![브라우저 아래에 출근한 픽셀 동료 14명. 두 시간째 일하는 클로드 코드 코코에게 불꽃이 올라요.](website/assets/press/branch-office-ko.png)](https://kys42.github.io/agent-branch-office/ko/)

**내 바탕화면에 AI 동료들이 지사를 열었습니다.** Claude Code, Codex, OpenClaw 세션이 프로젝트와 Git 브랜치별로 모여 앉아요. 나는 웹을 보고, 동료들은 화면 아래에서 일합니다. 말풍선이 뜨면 그 친구를 눌러 대화하거나 터미널을 열 수 있어요.

[동료 14명 만나기](https://kys42.github.io/agent-branch-office/ko/) · [홍보용 이미지·영상·게시글 초안](https://kys42.github.io/agent-branch-office/press/#ko)

## 데스크톱 프리뷰 받기

현재 배포 중인 프리뷰 설치 파일에는 이전 이름인 **Agent Office**가 표시됩니다.

| 컴퓨터 | 다운로드 | 설치 |
| --- | --- | --- |
| macOS · Apple Silicon | [개발자 서명 및 Apple 공증 DMG](https://github.com/kys42/agent-branch-office/releases/download/v0.1.0-preview.1/Agent-Office-0.1.0-macOS-arm64-a32ca77.dmg) | Agent Office를 응용 프로그램 폴더로 옮기세요. |
| Windows · x64 | [포터블 ZIP · 무서명](https://github.com/kys42/agent-branch-office/releases/download/v0.1.0-preview.1/Agent-Office-0.1.0-Windows-x64-a32ca77.zip) | 폴더 전체를 풀고 `Agent Office.exe`를 실행하세요. |

[릴리스 노트와 SHA-256 체크섬](https://github.com/kys42/agent-branch-office/releases/tag/v0.1.0-preview.1) · [Windows 지원 범위](docs/development/WINDOWS.md) · [28초 데스크톱 하이라이트](https://kys42.github.io/agent-branch-office/assets/showcase/desktop-highlights-ko.mp4)

## 직접 만져보는 바탕화면

[![릴리스 메모를 쓰는 바탕화면. 화면 아래에는 쪼꼬미 동료들이 일하고 코코의 대화가 열려 있어요.](website/assets/showcase/features-ko.webp)](https://kys42.github.io/agent-branch-office/ko/#desk-2)

**바탕화면 모드** · 깃발을 끌면 팀 전체가 이동해요. 에디터 밑에 책상을 한 줄로 펼치거나, 작은 상태 점이 붙은 쪼꼬미 책상으로 줄이거나, 구석에 펫 한 마리만 둘 수 있어요. 샘플 컴퓨터에서 릴리스 메모를 쓰다가 코코의 소식을 열어 보세요. 답장 뒤에도 메모와 체크리스트가 그대로예요. ‘이 모드 직접 써보기’에서는 앱과 같은 책상을 조작해요. [직접 보기](https://kys42.github.io/agent-branch-office/ko/#desk-modes)

**팝업 채팅** · 책상을 누르면 내 요청과 진행 소식, 최종 답변이 작은 창에 모여요. 대화를 고정하고 산출물을 열거나 연결된 터미널에 후속 요청을 보내세요. 쓰던 초안은 동료별로 남아요. [직접 보기](https://kys42.github.io/agent-branch-office/ko/#popup-chat)

**내장 터미널** · macOS·Linux의 실험 기능으로 Claude Code나 Codex를 시작해요. 창을 숨겼다가 작업 화면을 복원하고, 관리 창에서 프로젝트별로 세션을 전환하세요. 별도의 폴더 미니 셸은 tmux를 사용해요. [직접 보기](https://kys42.github.io/agent-branch-office/ko/#terminal)

**기억과 연결** · 워크트리와 PR, 사용 한도와 세션별 추정 비용을 확인하세요. 대화 책갈피와 Markdown 인수인계를 남기거나, 동료를 꾸미고 다른 컴퓨터의 오피스를 연결할 수 있어요. [직접 보기](https://kys42.github.io/agent-branch-office/ko/#field-guide)

## 데이터가 저장되는 곳

데스크톱 앱은 로컬 세션 기록을 읽어 이 컴퓨터의 SQLite에 색인을 만듭니다. 브라우저 데모는 샘플 세션을 사용합니다. Claude 사용량 조회는 Anthropic에 연결하고, GitHub 카드는 기존 `gh` 로그인으로 조회합니다. 여러 오피스를 연결하면 직접 설정한 컴퓨터 사이에서 데이터를 주고받습니다. 설정에서 수집을 일시 중지하거나 프로젝트를 제외할 수 있습니다.

MCP 서버를 연결하면 에이전트가 같은 색인에서 세션과 북마크를 검색하고 인수인계 자료를 읽을 수 있습니다. 터미널 답장과 원격 공유는 앱에서 별도로 설정합니다. [MCP 연결](docs/development/MCP.md) · [터미널 지원](docs/development/TERMINAL.md) · [원격 오피스](docs/development/MULTI-OFFICE.md)

<a id="build"></a>

## 소스에서 실행하기

Node.js 24 이상이 필요합니다. 앱을 한 번 열면 로컬 세션 수집을 시작합니다.

```bash
git clone https://github.com/kys42/agent-branch-office.git
cd agent-branch-office
npm ci
npm run build
npm start
```

화면만 보려면 `npx vite --host 127.0.0.1`을 실행한 뒤 [로컬 샘플 사무실](http://127.0.0.1:5173/?demo&lang=ko)을 여세요. 실제 세션을 읽는 수집기까지 함께 개발할 때는 `npm run dev`를 사용합니다.

[아키텍처](docs/development/ARCHITECTURE.md) · [세션 수집](docs/development/SESSION-INGESTION.md) · [상태 표시 정책](docs/golden/STATUS-POLICY.md) · [macOS 서명과 빌드](docs/development/MACOS-RELEASE.md) · [전체 문서](docs/README.md)

**라이선스** · [PolyForm Noncommercial 1.0.0](LICENSE.md)에 따라 비상업적 목적으로 이용할 수 있습니다. 함께 제공되는 외부 코드와 에셋에는 [각각의 라이선스](THIRD_PARTY_NOTICES.md)가 적용됩니다.
