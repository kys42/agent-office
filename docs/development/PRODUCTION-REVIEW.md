# 프로덕션 품질 개선 · 2026-10-29

정본 카드: https://app.notion.com/p/4079c0323a9e81638df8d089785955dd

## 범위와 완료 기준

기준 main `ba9b9e4`. 기존 픽셀 사무실과 순정 Mac 셸을 유지하면서 실제 사용에 영향을 주는 배포, 권한, 연결, 입력 보존, 장애 복구, 접근성 문제를 검토한다. 최소 3회의 **검토 → 수정 → 실행 검증**을 수행한다. 검증하지 않은 기기·공급자·OS의 동작을 완료로 확대하지 않는다. 이번 통합 브랜치는 기존 서명 PR235를 포함하며, 공유 main/공개 배포 여부는 PR의 실제 상태와 구분한다.

선행 가이드: PROJECT-CONTEXT, GOLDEN-OFFICE-POLICY, ARCHITECTURE, DESIGN-SYSTEM, MACOS-RELEASE, Work Manager, 서비스 공통 APP-01~07. 원본 세션·인증정보·기존 사용자 DB를 시험 데이터로 수정하지 않는다.

## 1회차 · 설치 신원과 연결 복구

- 확인: 최신 main의 macOS 패키징은 임시 ad-hoc 서명이 기본이었다. 이 Mac의 별도 Developer ID 설치본과 다른 컴퓨터의 main 빌드는 같은 배포 경로가 아니었다. 구체적인 다른 기기의 설치본은 미확인.
- 확인: worker 종료는 콘솔 로그만 남기며, 기존 화면은 이전 스냅샷을 계속 보여 준다. 웹 폴링 오류도 숨겨진다.
- 개선: 정식/임시 패키징 명령 분리, 앱 내부 빌드·권한 안내, 실패를 드러내고 기존 데이터는 유지하는 재연결.
- 검증: 서명 설정/메타데이터 whitelist/권한 URL allowlist/worker crash 자동 복구 테스트 통과. Apple preflight(2026-10-29)에서 Developer ID와 공증 API 접근 유효 확인.

## 2회차 · 실제 사용자 흐름과 UI/UX

- 확인: 이미지 단독 Codex 요청은 원본 기록 제한 때문에 UI에서도 전송 확인이 보이지 않았다. 카드를 다시 열 때 유지하던 확인 표시도 앱을 재시작하면 사라졌다.
- 개선: 이미지 장수와 공급자 기록 제한을 표시하고 로컬 전송 확인을 복구한다. OS 권한은 실제 승인 상태로 오인할 체크 표시 대신 목적·시스템 설정 링크로 안내한다. 실제 앱 서명/빌드 정보는 설정의 연결 탭에서 한 번 읽는다.
- 화면: 기본 연결 화면은 짧게 유지하고 권한 안내를 펼침 요소로 제공한다. 라이트/다크, 1050px 창, 480px 너비, 키보드 Enter로 펼치기, 로딩/실패/재시도 상태를 확인했다.
- 검증: 당시 관련 UI 23개 통과. 뒤의 개인정보·다중 창 보강을 포함한 전체 UI 검증에서 다시 확인했다.

## 3회차 · 회귀와 릴리스 검수

- 독립 코드 리뷰: 서명·패키징과 연결·전송 경계를 나눠 읽기 전용 검토했다. 서명 문서의 옛 명령, 전송 본문 추가 보관, 다중 창 정합성 우려를 반영했다.
- 개선: full-text 전송 확인 저장을 제거했다. 영속 저장은 UUID·세션 ID·시각·이미지 장수·기록 제한과 SHA-256 대조 지문만 담는다. 다른 창/재시작에서는 일반적인 전송 확인으로 표시한다. 같은 기록 하나는 한 번만 대응하고 재전송하지 않는다.
- 개선: 창별 키와 Web Locks로 동시 대응을 직렬화한다. localStorage 불가 시 메모리에 유지한다. 최대 50건, 유효기간 30분이며 다음 읽기/시작 시 만료 항목을 지운다. 대응 완료 표시는 최대 1,000건으로 제한한다. 기기 분실·디스크 접근으로부터 암호화하는 기능은 아니며, 원래 대화·기존 초안 정책과 구분한다.
- 개선: 수집기가 스냅샷 하나를 보낸 직후 다시 죽는 반복도 재시도 한도를 소비한다. 60초 안정 실행 뒤에만 예산을 초기화한다. 대기 전송이 없는 평상시에는 전송 확인 대조가 localStorage를 훑지 않는다.
- 기각/검증: demo 전환 후 과거 resync가 살아날 수 있다는 리뷰 우려는 generation/cleanup guard로 보호되어 있었다. 실제 전환 → 재시도 시점 경과 → 오래된 health 이벤트 시험을 추가했고 요청/오류가 데모로 넘어오지 않았다.
- 검증: 단위 **806개**, 전체 UI **431개**, typecheck·production build·format 통과. Impeccable 변경 UI 탐지 결과 `[]`. 서명 리뷰에서 node-pty의 `pty.node`/`spawn-helper`가 서명 대상에 들어가고 실행 권한을 복원하는 것 확인.
- Native: 합성 3개 공급자/별도 프로필의 실제 Electron smoke와 MCP smoke 통과. 설치 신원 IPC와 임의 권한 URL 거부도 검증했다. 첫 native 실행의 바닥 책상 버튼 탐색 timeout은 재실행에서 재현되지 않았다. 실패 시 창/스크린샷 근거를 남기도록 smoke를 보강했으며, 최종 signed DMG 설치본에서도 재검수한다. OS 포커스 검수는 사용자 작업 방해를 피하는 quiet 실행에서 생략했으므로 Dock/키보드의 실제 포커스 보장으로 확대하지 않는다.

## 추가 검수 · 보안 의존성과 실제 배포

배포 CI의 dependency 감사 경고를 조사해 기존 lockfile의 10건(critical 2, high 5, moderate 3)을 확인했다. Electron 44.5.1은 TLS 인증서 차단 보안 수정이 빠져 있어 44.10.0으로 고정 갱신하고, 나머지는 major 강제 변경 없이 호환 버전으로 수정했다. `npm audit fix` 후 전체 dependency 감사는 **0건**이다. Zod/HTTP 관련 runtime과 Vite/개발 도구를 모두 포함해 검증한다. [Electron 공식 보안 공지](https://github.com/electron/electron/security/advisories/GHSA-jr5w-w6x2-84p9)를 근거로 했다.

CI에는 high 이상 감사 게이트를 추가하고 main push/PR로 범위를 나눠 중복 실행을 줄였다. 오래된 실행은 취소하고 20분 상한을 둔다. Windows native 검수는 packaged 비-Mac의 `unavailable` 상태를 개발 실행과 구분하도록 수정했다.

최초 서명 작업에서 내부 디스크 여유가 약 203 MiB였고 큰 framework 서명이 내부 오류로 실패했다. 작은 실행 파일의 동일 인증서 서명은 성공했고, 산출물을 외장 SSD로 옮긴 다음 전체 서명은 진행됐다. 외장 출력의 `release` 심볼릭 링크가 디렉터리 전용 gitignore 규칙에서 빠져 `sourceDirty`로 차단된 것도 발견했다. 루트 산출물 경로를 링크/디렉터리 모두 제외하도록 수정하고 실제 Git 판정으로 검증한다. 이 실패 산출물의 DMG 공증은 수행하지 않았다. 릴리스 진입점에 출력/임시 볼륨 각각 3 GiB 사전 여유 검사도 추가했다. 최종 전달은 갱신된 의존성이 커밋된 clean checkout에서 새로 생성한다.

작업 도중 `/private/tmp` 검수 폴더가 없어져 원격에 이미 보존된 커밋을 이번 작업의 기존 worktree로 복구했다. 현재 경로는 `/Users/kys/projects/feat/office-production`이며, checkout 자체가 외장 SSD에 있으며 빌드 산출물은 그 안의 `release/`에 둔다. 공증의 실제 경로 검사는 checkout 밖을 가리키는 `release` 링크를 허용하지 않는다. 원본 사용자 세션·설치 앱은 수정하지 않았다.

## 최종 배포본 검증 · 2026-10-29

- 런타임 source: `c453a575bd9e80d0152385d7c73616138934c662`, clean checkout, Electron **44.10.0**, macOS arm64. 이후 최종 기록과 설치 검수 스크립트만 수정했으며 이 DMG의 앱 소스는 위 SHA로 식별한다.
- 단위 **806개**, typecheck·production build·format·MCP 통과. 갱신 의존성의 로컬 전체 UI는 **426개 통과·6개 timeout**이었고, 동일 코드에서 실패한 6개를 단일 worker로 재실행해 모두 통과했다. 첫 실패 자료는 `.local/ui-before-retry/`에 보존했다. 최종 suite는 432개이며, [동일 SHA Linux CI](https://github.com/kys42/agent-branch-office/actions/runs/40812354016) 전체 검증과 [Windows CI](https://github.com/kys42/agent-branch-office/actions/runs/40812353794)가 통과했다. PR 최종 head의 CI 상태는 PR에서 확인한다.
- 앱과 DMG 각각 Developer ID 서명, Apple 공증 Accepted, ticket staple/validate, Gatekeeper 검사 통과. Team ID `35T2XJJQHT`.
- 앱 공증 ID `4b108de5-d565-4017-88c8-9d132d19f777`, DMG 공증 ID `6186a48f-54d8-4316-b3da-e3f6d3781030`.
- `release/Agent-Office-0.1.0-macOS-arm64-c453a57.dmg`, **161,419,964 bytes**. SHA-256: `8104655c36a8e090635935ba492bc21502cdfa3f15a996493069eac214806d93`.
- `npm run test:package` 통과: readonly DMG mount → 임시 설치 복사 → 아이콘/metadata/hash/서명/ticket/Gatekeeper 확인 → 설치된 실행 파일에서 합성 3종 공급자·첫 실행·설정·저장·데스크 펫/줄/바닥·IPC 격리·서명 진단 검증. 별도 실제 packaged 미니 터미널 smoke도 통과했다.
- 설치 검수에서 외장 SSD 내부 mountpoint가 거부되어 작은 mountpoint만 `/private/tmp`로 옮겼다. 대용량 설치 복사본/프로필은 외장 TMPDIR을 사용한다. 설정 창의 DOM 렌더링이 native `ready-to-show`보다 빠른 경우를 확인하고 실제 표시 뒤 blur 동작을 검사하도록 테스트를 수정했다. 같은 DMG 재검수에서 통과했으며 앱 런타임을 바꾼 것은 아니다.
- quiet 검수는 사용자 작업을 방해하지 않는다. 실제 OS 포커스·Dock 유지 및 별도 card-windows focus smoke는 생략되므로 해당 보장으로 확대하지 않는다. 과거 출력의 `macDockIcon: true`는 quiet 실행에서 실제 검증을 뜻하지 않는다.
- `/Applications` 설치본·사용자 DB는 교체하지 않았다. GitHub `macos-release` environment 조회는 404여서 비밀값/보호 규칙 준비를 확인하지 못했다. 이 Mac의 기존 로컬 Apple 프로필만으로 공증했으며 개인키를 추출·업로드하지 않았다. 다른 빌더의 자동 서명 가동은 별도 자격증명 준비가 필요하다.

## 핵심 흐름 검토표

| 영역 | 확인 방법 | 이번 판단 |
| --- | --- | --- |
| 첫 실행·빈 데이터·연결 | onboarding/UI 전체 회귀, 장애 주입 | 실패를 숨기지 않고 이전 화면과 수동 재시도 유지 |
| 사무실·프로젝트 묶음·세션 상태·말풍선 | office/desk/zone/resident/bubble UI 회귀 | 기존 시각 세계와 동작 유지, 테스트 통과 |
| 상세 대화·요청·전송·첨부·북마크 | card/composer/reader UI + 새 다중 창 시험 | 재시작 후 전송 확인, 이미지 단독 요청 설명 보완 |
| 키보드·좁은 창·언어·테마·모션 | settings/i18n/text-settings/UX 회귀 + 화면 검사 | 새 설정 UI도 기존 토큰과 접근성 패턴 사용 |
| 원격·사용량·터미널 | unit/UI 회귀, native 별도 검수 | 합성 검증 범위; 실제 계정 전송이나 원격 기기 승인까지 주장하지 않음 |
| 배포·권한·복구 | Developer ID preflight, 최종 signed DMG 검수 | preview 혼입 차단; 공개 게시/자동 업데이트/다른 물리 기기는 별도 출시 조건 |

## 검증 산출물

실행 로그와 합성 스크린샷은 검수 worktree의 `.local/production-*`에 둔다. `.local`은 Git에 포함하지 않는다. PR에는 소스/정책과 실행 결과를 남기고, 서명 산출물은 `release/`의 source SHA·manifest·체크섬으로 식별한다.

## 출시 판단의 경계

- 서명은 앱 신원의 안정화이지 OS 권한 자동 승인이나 다른 컴퓨터로의 권한 복사가 아니다.
- 처음 설치한 기기의 권한 승인과 같은 기기의 업데이트 후 반복 승인을 구분한다.
- 공개 배포·자동 업데이트·다른 물리 기기 검증은 실제 수행 근거가 있을 때만 완료로 기록한다.
- 보존 중인 기존 main의 미커밋 문서, 기존 서명 릴리스/개인 데이터, 다른 기능의 열린 PR은 임의로 삭제하거나 종료하지 않는다.
