# AGENTS.md

이 저장소에서 일하는 코딩 에이전트(Claude Code, Codex 등)와 서브에이전트가 지킬 규칙입니다.
서브에이전트에게 일을 맡길 때는 이 파일의 규칙을 지시문에 함께 넣어 주세요.

## 테스트는 화면 없이 백그라운드로

사용자는 같은 Mac에서 계속 일합니다. 테스트가 창을 띄우거나 포커스를 가져가면 입력을 가로채고 작업을 끊습니다.

- Playwright(`npm run test:ui`)는 headless로만 돌립니다. `--headed`, `--debug`, `--ui`, `PWDEBUG`는 쓰지 않습니다.
- 실제 Electron 창을 띄우는 smoke는 로컬에서 돌리지 않고 CI에 맡깁니다. 대상은 `test:desktop`, `test:cards`, `test:pinned`, `test:card-move`, `test:shell:desktop`, `test:reader:desktop`, `test:federation:desktop`, `test:package`처럼 `scripts/*-smoke.mjs`로 앱 창을 여는 명령입니다.
- 터미널 앱이나 브라우저 창을 열지 않고, 다른 앱의 포커스를 가져가지 않습니다.
- 스크린샷·움짤 캡처도 headless 브라우저로만 찍습니다. 사용자 화면을 녹화하지 않습니다.
- 오래 걸리는 테스트는 출력을 줄여 백그라운드로 돌립니다.
- 실제 창이나 OS 클릭으로만 확인할 수 있는 항목은 PR의 Test plan에 "사용자 확인 필요"로 남깁니다.

## 다른 세션과 겹치지 않게

- 다른 세션이 기본 포트(5173, 4318)를 쓰고 있을 수 있습니다. UI 테스트는 `AGENT_OFFICE_UI_PORT`와 `AGENT_OFFICE_API_PORT`로 다른 포트를 정해 돌립니다(`playwright.config.ts` 참고). 로캘은 `ko-KR`입니다.
- 설치된 `/Applications/Agent Office.app`, 사용자의 Agent Office DB, 실행 중인 실제 터미널·tmux 세션은 테스트에 쓰지 않습니다.

## 설치된 앱은 덮어쓰지 않기

`/Applications/Agent Office.app`은 사용자가 매일 쓰는 앱입니다.

- 사용자가 명시적으로 설치하라고 하지 않았다면 설치된 앱을 바꾸거나 덮어쓰지 않습니다. 종료하거나 다시 켜지도 않습니다.
- 설치할 때도 GitHub 워크플로(`macos-signed.yml`)가 만든 Developer ID 서명·공증 빌드만 씁니다. `npm run package:preview` 같은 서명 없는(ad-hoc) 빌드는 설치하지 않습니다. 서명 주체가 바뀌면 macOS가 문서 폴더 같은 권한을 다시 묻고, 그동안 앱이 멈춘 것처럼 보일 수 있습니다.
- 로컬에서 만든 빌드는 `release/` 같은 작업 폴더 안에서만 확인합니다.
