# 화면 테스트를 다른 포트로 돌리기 (Issue #54)

`npm run test:ui`는 이 작업 폴더의 `npm run dev`를 새로 띄운다(`reuseExistingServer: false`). 기본 포트는 UI 5173·수집기 4318이다. 다른 작업 폴더가 이 포트를 쓰고 있으면 Playwright가 "already used"로 멈추므로, 두 포트를 환경변수로 옮겨서 돌린다.

```bash
AGENT_OFFICE_UI_PORT=5212 AGENT_OFFICE_API_PORT=4412 npm run test:ui
AGENT_OFFICE_UI_PORT=5212 AGENT_OFFICE_API_PORT=4412 npx playwright test tests/ui/office.spec.ts
```

- 같은 값이 `playwright.config.ts`(baseURL·storageState origin·webServer url/env), `vite.config.ts`(dev 포트·`/api` 프록시·dev 페이지 CSP의 HMR 소켓), `server/dev.ts`(수집기 포트·허용 Host/Origin)에 함께 적용된다(`server/dev-ports.ts`). `npm run dev`만 다른 포트로 띄울 때도 같은 변수를 쓴다.
- 포트가 숫자가 아니거나 두 값이 같으면 기본값으로 넘어가지 않고 바로 오류를 낸다. 실수로 다른 작업의 5173·4318을 쓰지 않게 하려는 것이다.
- 테스트 수집기는 `.local/ui-tests/` 아래 임시 폴더(`AGENT_OFFICE_DATA_DIR`·`CLAUDE_CONFIG_DIR`·`CODEX_HOME`·`OPENCLAW_STATE_DIR`)만 읽는다. 실제 사용자 기록은 열지 않는다.
- 2026-11-09 확인: UI 5212·수집기 4412(ko-KR)로 `office.spec.ts`·`onboarding.spec.ts` 28개 통과(격리 수집기 테스트 포함). 실행 중 5173·4318에는 아무것도 띄우지 않았다. dev 페이지 CSP가 `ws://127.0.0.1:5212`로 바뀌고, `/api` 프록시·수집기 직접 호출 200, 옛 Origin(5173)은 403.

---

# 실행 시트 · 2026-11-02 (Issue #319)

- `refactor/launch-core`(#322) 위 `feat/launch-sheet`에서 구현했다. 예전 `TmuxResume`·`SummonExisting`과 IPC 래퍼(`office:tmux-resume`·`tmux-summon`·`orca-launch`·`orca-summon`)를 지우고 `office:launch`에 `open`을 더했다.
- 단위 891개 통과: 새 `tests/launch-sheet.test.ts` 6개(의도 만들기·복제 이름·대화 목록·중복 판단·행선지 행·결과 화면) 포함. `launch-core.test.ts`의 요청 모양 검사에 `open`을 반영했다.
- UI: `tests/ui/launch-sheet.spec.ts`가 `tmux-resume.spec.ts`·`summon-existing.spec.ts`를 대신한다. 세 의도, 행선지 가능 여부·이유, 지난번 선택 기본값, 복제 기본값(원래 대화가 있는 곳), 결과 상태(열림·확인 못 함 Orca/tmux·거절+이동·거절+다른 곳 제안·이미 실행 중·복사·취소), 카드 진입의 대화 선택, +의 대기·보관 동료와 사무실로 데려오기(실패 시 다시 데려오기), 화면 숨기기, 키보드, 오래된 폴더, 독 공간, 380×480 카드, 밝음/어두움 캡처를 본다. 화면 테스트는 다른 세션과 겹치지 않게 별도 vite 포트(5196, ko-KR)로 전체 437개를 돌려 436개 통과했고, 수집기가 필요한 `office.spec.ts`의 격리 수집기 1개는 기본 설정(5173·4318, `.local/ui-tests` 격리 폴더)으로 따로 통과했다.
- 데스크톱 smoke는 조용한 모드(`scripts/quiet-smoke.mjs`)로만 돌렸고, 지운 preload API가 없는지와 원격 세션·`copy`의 `open` 거절을 확인한다. 실제 Orca·tmux·Terminal·에이전트 실행, 사용자 tmux 서버, 사용자 DB·대화 기록은 건드리지 않았다.
- 수동 확인(실제 기기에서 남은 것): Orca 실행 중/꺼짐에서 행 이유, tmux 시작 직후 Terminal 열기, 확인 창 취소 뒤 양식 복귀, 대기 동료 이어가기 후 사무실 복귀, 실행 중인 대화의 [그곳으로 이동].

# 2026-10-29 · 실제 설치 및 OpenClaw SQLite 경계 검수

- 사용자의 로컬 적용 요청에 따라 `e5cb58f`의 Developer ID/앱·DMG 공증, Gatekeeper, DMG 설치본 합성 3공급자 검사를 통과하고 Applications에 설치했다. 기존 앱·Office 데이터는 외장 볼륨에 백업하고 백업 DB 무결성을 확인했다. 개인 설정 22행은 이전과 동일했고 신규 수집에 따라 좌석 설정만 갱신됐다.
- 실제 사무실과 오른쪽 대화 카드, 현재 세션 진행 설명·작업 브랜치 갱신, 이전 대화 불러오기를 확인했다. 기존 설치본의 Helper/Renderer CPU 합계 약 200% 상태는 교체 뒤 재현되지 않았다. 새 앱 첫 관찰의 프로세스 CPU 합계는 28–35%, RSS 합계 약 546–673MiB였다. 다른 Electron 버전·실행 시간·압축/스왑 조건이며, 이 차이 전체를 이번 최적화 단독 효과로 해석하지 않는다.
- 추가로 실제 OpenClaw DB에서 JSON `null` 이벤트 때문에 178개 세션이 중단되는 경계를 재현했다(원문·제목은 fixture로 복제하지 않음). 객체가 아닌 이벤트 행만 건너뛰고 `partial`로 표시하도록 JSONL 경계와 맞췄다. 관련 회귀 38개·build·format 통과 및 독립 재리뷰에서 차단 이슈 없음을 확인했다. 수정 어댑터로 실제 DB를 읽기 전용 재조회해 errors 178→0, 정상 반환 28→120(설정된 조회 상한)을 확인했다. 손상 행·head/tail 범위 때문에 부분 기록인 항목은 partial을 유지한다. 최종 수정본의 공증/설치/CI 결과는 PR #297에 연결한다.

- `f177aba`의 Developer ID 앱·DMG를 재공증하고 Gatekeeper/DMG 설치 검사를 통과한 뒤 같은 Applications 경로에 교체했다. 설치본은 합성 3공급자·설정 IPC·renderer 격리를 통과했다. 실제 사무실에서도 OpenClaw 연결 표시가 정상으로 바뀌었다. 기존 사용자 DB를 정상 종료 후 다시 백업하고 무결성을 확인했다.
- f177aba 원격 검증은 단위 820개·build/format/MCP·Windows 통과, Linux UI 436/437 통과였다. 나머지 1건은 자동 이전 페이지 로딩이 버튼을 제거한 뒤 테스트의 count-then-click이 기다리던 경합이었다. 사용자처럼 위로 스크롤하고 각 이전 구간의 도달을 기다리도록 테스트를 바꾸었다. 페이지 관련 8개를 두 번 반복해 16/16 통과했다. 최종 전체 CI 링크는 PR에서 확인한다.

---

# 2026-10-29 · 대량 기록 메모리·페이지 최적화 (#296)

- 기준 `9a05a23`(PR #291) → `perf/bounded-working-set`. 정본 [경량화 설계](PERFORMANCE-DESIGN.md), [기계 판독 측정값](benchmarks/2026-10-29-working-set.json). 모든 부하는 합성 provider home/임시 DB이며 실제 사용자 데이터·설치 앱은 건드리지 않았다.
- 같은 합성 세션 100개/소식 50,000개. 아래 CPU는 측정 시퀀스의 user+system 누적 시간으로, 앱 전체 CPU 점유율이 아니다. RSS는 두 번 GC 직후 표본이고 OS allocator/캐시 영향이 있으며 단독 보장값이 아니다.

| 지표 | 변경 전 | 변경 후 |
| --- | ---: | ---: |
| snapshot 뒤 heap | 89.83 MiB | 21.85 MiB |
| hot stage 뒤 heap | 201.80 MiB | 21.99 MiB |
| snapshot 뒤 RSS | 975.59 MiB | 169.53 MiB |
| 반복 snapshot 평균 | 566.20 ms | 52.00 ms |
| 소식 50개 조회 | 592.89 ms | 24.88 ms |
| 최신 대화 조회 | 349.73 ms | 0.86 ms |
| hot stage | 364.25 ms | 0.46 ms |
| 시퀀스 누적 CPU | 6,558.96 ms | 575.87 ms |
| 전송 소식 / snapshot bytes | 1,047 / 1,934,285 | 동일 |
| 미확인 / 전체 소식 수 | 26,667 / 50,000 | 동일 |

- 소식 **200,000개**에서도 stage 뒤 heap **22.03 MiB**, RSS **170.77 MiB**, 최신 대화 **0.99 ms**, stage **0.79 ms**. 반복 snapshot **177.55 ms**, 소식 page **102.52 ms**로 정확한 SQL 집계의 CPU 비용은 역사량에 비례한다. 일정한 상주 heap과 일정한 쿼리 시간은 다른 주장이다.
- 가속 연속 수집 **720회·세션 40개**: 준비 뒤 heap **76.5→79.2 MiB(+3.5%)**, window 예산 유지. 실제 한 시간 방치 검수와 구분한다. 이 검수는 cold tier 추가 전이며 40개 모두 hot cache에 들어간다.
- 최종 압축 tier의 예산 초과 검수 **24회·세션 80개**: heap **78.6→79.3 MiB(+0.9%)**, hot 41개, cold 약 **0.6 MiB**. 단위 회귀는 hot 1개/파일 3개/5회 순회에도 원본 read가 3회로 유지됨, stamp 변경·손상·prune을 검증한다. single entry 8 MiB 초과 또는 두 tier 모두 꽉 찬 경우는 bounded source 재읽기 fallback이다.
- 단위 **819개 통과**. migration/legacy writer/read-only, 같은 시각 포함 1,600개 excerpt cursor, 오래된 bookmark reach, 원본·읽음 보존, 정확한 count/read-all, stalled request 교체, patch 8 MiB 이후 전체 snapshot 복구, 디스크 checkpoint 실패 시 대기 보존, 150,000 usage iterator를 포함한다.
- production build(typecheck 포함)·format·MCP smoke 통과. Electron smoke는 합성 3개 공급자, 카드/책상/설정, IPC persistence, renderer isolation을 통과했고 OS focus/Dock 검수는 quiet 모드에서 생략했다. 서명·공증한 새 릴리스 검수는 이 변경의 범위가 아니다.
- UI 전체 435개 중 첫 run **433 pass / 2 fail**. 첫 failure는 추가한 1,000개 대화 검수에서 초기 detail을 기다리지 않은 fixture, 두 번째는 debounce→throttle 변경 뒤 이전 ‘반드시 한 번만’ 기대값이었다. fixture/기대값을 수정하고 집중 재검증했다. 기존 스크롤 fixture의 앵커 복구와 `scrollTo` 경합은 실제 휠 입력으로 검증하도록 보완했다. 최종 집중 UI **13개 모두 통과**. 전체 CI 결과는 PR 근거를 따른다.
- 첫 Linux CI는 433/435 통과. 대량 대화 탐색에서 자동 로딩이 클릭보다 먼저 마지막 페이지에 도달하는 경합과, 480개 소식 상태의 브라우저 응답 지연을 확인했다. 최종 페이지 도달을 성공으로 처리하고, Markdown memo 및 기록 프로필의 정지 프레임으로 불필요한 렌더링/애니메이션을 줄였다. 로컬 관련 UI **27개 통과**(대화·소식·북마크·파일 링크 포함).
- 첫 Windows CI는 빌드/패키지 및 Windows 고유 UI smoke를 통과했으나 공통 desktop smoke의 펫 전환 click 대기가 끝나지 않아 이 작업의 run을 취소했다. 새 펫 창 생성은 확인됐고, 숨겨진 원래 창의 mouse frame 완료 대신 버튼 handler→새 창 검증으로 수정했다. Windows CI에 중복 실행 취소·job 20분/실행 검수 5분 상한을 추가했다. 최종 원격 실행은 PR 체크를 따른다.
- 두 번째 Linux CI 전체 **435개 통과**. Windows 두 번째 실행은 숨겨진 main 창의 기본 rAF 기반 `waitForFunction`에서 멈췄다. 숨겨진 창의 저장값을 Node에서 polling하고 펫→사무실 복귀도 창 가시성으로 검증하도록 보완했다. 제품의 background throttling은 바꾸지 않았다.
- 소식의 이전 페이지 요청 도중 최신 복귀, 입력 없는 사무실에서 일시 실패 후 제한된 backoff 재조회 회귀를 추가했다. 소식 paging **8개 통과**, build·format 통과, 독립 재리뷰에서 차단 이슈 없음. 최종 head의 전체 CI는 PR 체크에 기록한다.
- 실제 화면에서 1,000개 대화의 400개 window·live 중 읽던 범위 유지·최신 복귀, 1,200개 소식의 500개 window·끝까지 조회·최신 복귀를 확인한다. 긴 스트림 도중에도 주기적인 소식 refresh가 진행되고 조용해지면 요청이 멎는 것을 검증한다.
- 초기 실패 로그와 합성 화면은 worktree `.local/`에 보존한다. 무제한 전체 앱 RAM 보장, 실제 사용자 작업의 장기 RSS, release 패키지 성능으로 일반화하지 않는다.

---

# 2026-10-29 · 프로덕션 3회 검토 및 최종 공증 DMG

- 정본: [PRODUCTION-REVIEW](PRODUCTION-REVIEW.md), [PR #291](https://github.com/kys42/agent-branch-office/pull/291), Issue #290, `feat/production-readiness`.
- 최종 앱 source `c453a57`: macOS arm64 / Node 25.5.0 / Electron **44.10.0**. 최초 44.5.1 검증 뒤 보안 갱신을 적용했고 npm audit **10건 → 0건**이다.
- 단위 **806개**, typecheck·production build·format·MCP 통과. 로컬 UI **426 pass + 6 timeout**, 같은 코드의 실패 6개 단일 worker 재실행은 **6 pass**. 전체 suite 432개. 최초 실패 자료를 보존했다.
- [Linux / Node 24 CI](https://github.com/kys42/agent-branch-office/actions/runs/40812354016)와 [Windows CI](https://github.com/kys42/agent-branch-office/actions/runs/40812353794) 모두 통과. Windows는 portable 패키징과 실제 native 3종 공급자 smoke를 포함한다. PR 최종 head CI는 PR 상태를 따른다.
- **앱·DMG 공증 및 설치 smoke 통과**: Developer ID/Team ID, deep strict 서명, stapled ticket, Gatekeeper, checksum/아이콘/metadata. DMG에서 임시 설치한 앱으로 첫 실행·설정·저장·펫/row/floor·3종 공급자·IPC 격리·앱 신원·잘못된 privacy URL 거부 확인. 별도 packaged 미니 터미널 smoke도 통과.
- 외장 SSD mountpoint 거부는 `/private/tmp` mountpoint로 해결했다. 설정 DOM ready/native ready-to-show 사이 테스트 race는 실제 창 표시를 기다린 뒤 blur 검사하도록 수정했고 같은 DMG 재검수가 통과했다.
- quiet 실행에서 OS 포커스/Dock 검수와 별도 card-windows focus smoke는 생략했다. 인터넷 다운로드 최초 실행, 다른 물리 Mac/Intel, 실제 사용자 DB 업그레이드·권한 연속성을 검증한 것은 아니다.
- UI: 라이트/다크, 480px, 키보드 펼침, 실패/재시도, 연결 중단/patch gap/demo 전환, 동시 창 전송 확인/재시작/첨부 정합성. Impeccable detector 0건.
- 산출물: `release/Agent-Office-0.1.0-macOS-arm64-c453a57.dmg` 및 manifest/체크섬. 전체 SHA·공증 ID는 정본 검토 문서에 기록했다. `.local/production-*`는 로컬 근거이며 Git에 포함하지 않는다.
- 설치된 Applications 앱과 사용자 DB는 보존했다. 공개 게시/OTA/main 병합은 하지 않았다. GitHub 서명 environment는 조회 404로 준비 여부 미확인이며, 이번 성공은 기존 로컬 Apple 프로필 기준이다.

---

# Codex 원격 owner 전송 · 2026-10-21

- main `9dd9dc0` 기준 별도 `codex/office-remote-send` worktree에서 구현했다. 원래 checkout의 미커밋 문서는 수정하지 않았다.
- 전체 단위 576개 통과 후 오프라인 매핑 유지 회귀 1개를 추가해 관련 3개 재통과. 타입·웹/desktop 빌드·전체 포맷 검사 통과. 원격 UI 3개 통과(경로, 재조회, draft 유지, Claude에 Codex 안내 미표시).
- `node --import tsx scripts/codex-remote-smoke.ts`: 격리 Electron UI에서 host 선택 → 실제 HTTPS로 peer 권한 확인 → 합성 Codex 원격 owner v3 단일 dispatch → peer 권한 회수 시 추가 dispatch 없음 통과. `.local/codex-remote-smoke/`의 설정/대화 캡처로 시각 검수했다. compact composer에서 경로가 숨겨지는 CSS도 수정했다.
- 회귀는 정확한 host·opaque ID·provider, 충돌 host, owner/설정 부재, 권한 회수, 베타 해제, 기존 오프라인 매핑 편집, pending/sent 저널 재시작 및 다른 경로로 재전송하지 않음을 확인한다. 독립 리뷰의 UI/설정 2건을 수정하고 재리뷰에서 추가 finding 없음.
- 실제 Mac mini 연결은 read-only discovery에서 현재 owner를 찾지 못했다. 실사용 대화에 테스트 메시지는 보내지 않았으며 실제 Mac mini 종단 전송, Windows native 동작은 확인하지 않았다. Codex에서 해당 원격 대화를 열고 host 매핑을 선택한 뒤 재조회가 필요하다. 설치된 앱과 원격 exporter는 이번 PR 작성으로 바뀌지 않는다.
- CI 결과와 최종 SHA는 PR을 따른다. 열려 있는 PR의 worktree를 유지하며 자동 병합하지 않는다.
# 2026-10-20 · Developer ID 패키징 검증

- main `9dd9dc0` 기반 macOS arm64의 서명 개발 산출물에서 `codesign --verify --deep --strict`, Apple 신뢰 체인·Developer ID Application OID·Team ID·bundle ID 요구 조건을 검증했다. `codesign -dvv`에 runtime 플래그와 secure timestamp를 확인했다. 원본 Electron UUID와 패키징 후 UUID가 다르다.
- 타입, 빌드, 포맷, MCP, 단위574개 및 actionlint 통과. 신규 검사는 잘못된 서명 구성, Mach-O 손상/중복/결정성, 공증 timeout 뒤 같은 ID 재개·바이트 변조·Invalid·불확실한 제출 재전송 차단을 포함한다. 공증 호출은 이 회귀 테스트에서 모의 실행이며 Apple 실제 공증 성공 근거가 아니다.
- 실제 Apple preflight는 기존 Team API 키를 사용했으나 계약 미동의/만료403으로 중단됐다. 앱/DMG 공증·stapling·Gatekeeper 승인 및 다운로드 경로 검수는 미완료다.
- native 전체 검사 실패: quiet settings 창 `kept open on blur`, focus 실행 카드 `the card holds the keyboard after asking for it`, 다중 카드 `blur closes only the ordinary preview` 이전 visibility poll. settings visibility 실패는 패키징 전 개발 Electron에서도 재현했다. 서명 앱은 그 외 실제 실행/합성 세 공급자 수집·IPC·설정 렌더링까지 진행했지만 전체 native 통과로 취급하지 않는다.
- 실행 중인 Applications 앱/사용자 DB를 이번 작업에서 교체하지 않았다. 서명 앱 설치 후 OS 권한 창, 실제 Windows peer snapshot/detail 및 문서 폴더 권한 연속성은 별도 검수한다. 작업 상태와 최종 source SHA는 PR/결과 카드에 기록한다.

# tmux 기존 대화 재개 · 2026-10-19 (Issue #178)

- 단위505개 통과(동시 실행2). 기본 병렬 전체 실행은 기존 hot-path stop 타이밍 테스트가 한 번 실패했고 동시 실행을 줄인 전체 재실행에서 통과했다. 신규8개는 취소·중복/충돌·재검사·미설치·종료·dead pane을 검증한다.
- 신규 UI3·기존 카드UI24 통과. 380×480 팝업의 재개 안내/고정 footer·재접속/복사·취소·오류재시도·privacy·remote를 확인하고 합성 캡처로 시각 검수했다.
- `node --import tsx scripts/tmux-resume-smoke.ts`는 이 Mac의 Homebrew tmux에 독립 서버와 임시 합성 CLI만 띄워 생성/인수/재조회/재사용/dead pane 재개/종료를 검증한다. 서버와 임시 파일은 finally에서 정리한다. 실제 사용자 대화/모델 실행은 하지 않았다.
- 타입·웹/데스크톱 빌드·Electron 격리 smoke·MCP 통과. native smoke는 새 preload API와 원격/OpenClaw 실행 거부도 확인한다. 독립 리뷰의 확인창 blur 보류·dead pane 처리를 반영하고 재검토 승인. 최종 CI·배포는 PR에 기록한다.

# 2026-10-18 · 모바일 웹 (#169)

- PR164/162가 병합된 main `8c7fd56`에서 별도 worktree와 프로필로 구현했다. 기본 꺼짐/미사용 무저장, 기존 IPC·로컬 DB 보존, 인증·가시 범위·중복 방지·권한 회수 경계를 검증했다.
- 최종 단위 497개, 타입·웹/데스크탑 빌드·포맷 통과. 기존 UI 포함 238개 및 이후 추가한 race 회귀를 포함한 모바일 UI 8개를 검증했다. 최종 통합 UI 전체 결과는 PR CI에 기록한다.
- 격리 Electron → 실제 HTTP → 390px Chromium → 합성 Codex Desktop owner 단일 전송, 코드 변경과 서버 종료 smoke를 통과했다. MCP 및 기존 Desktop 합성 전송 회귀도 통과했다. 실제 사용자 대화에 테스트 메시지는 보내지 않았다.
- 독립 리뷰에서 VPN 주소 소실 후 끄기 실패, 원격 대상 조회 중 권한 회수, 로그아웃 뒤 늦은 응답, 이전 화면의 전송 응답이 새 pending을 지우는 문제를 수정했다. 추가 리뷰의 원격 공유 축소 시 전문 잔존과 로컬 페이지 사이 누락도 수정하고 UI 회귀로 확인했다. 최종 재리뷰 결과와 CI는 PR을 따른다.
- 실제 Tailscale 인터페이스에서 로그인·세 사무실 목록 조회 및 로그아웃을 확인했다. 다른 컴퓨터에서의 Tailscale 접속 시도는 해당 컴퓨터에 Tailscale 앱이 없어 완료하지 못했다. 실제 휴대폰 Safari 터치·키보드 및 Windows 네이티브 모바일 서버 검수는 미완료다.
- 사용자가 지정한 접속 코드는 ignored 미리보기 프로필에만 적용했다. 개인 코드·연결 정보는 코드/문서에 기록하지 않는다. main 병합과 설치 앱 업데이트는 별도이며, 미리보기 실행을 위해 worktree를 보존한다.

# 2026-10-18 · LAN 베타 병합 전 로컬 호환성 리뷰

- 최신 main의 Windows 창·데이터 경로 변경을 공통 Desktop 전송과 베타에 통합했다. 충돌은 QA/작업 기록의 추가 섹션이며 두 이력을 보존했다.
- 독립 리뷰에서 베타 비활성 상태에도 `remote-office:`로 시작하는 일반 로컬 메모·검색이 거절되는 문제를 재현했다. 참조가 들어가는 인자만 검사하도록 수정하고 기본 꺼짐/연결 없는 켜짐의 텍스트 보존 및 원격 batch·규칙 쓰기 거절을 함께 검증한다.
- Mac mini의 구버전 Codex는 필요한 IPC를 지원하지 않았다. 지원 버전 업데이트와 사용자 대화 복원 후 target 1개 및 실제 Office 전송 journal sent/native turn-start 성공을 확인했다. 에이전트의 임의 테스트 메시지는 보내지 않았다. 다른 과거 대화는 자동 재개하지 않는다.
- 최종 통합 SHA의 단위·UI·Electron/HTTPS 합성 smoke·Linux/Windows CI와 리뷰 결과는 PR162/164에 기록한다. main 병합은 설치된 앱/별도 exporter를 자동 업데이트하지 않는다.

# 2026-10-18 · Desktop 공통 전송을 LAN 베타에 반영

- 일반 앱용 PR164 공통 adapter를 베타에 병합했다. v1 wire의 kind=codex/status=desktop으로 표시하고 새로운 인증/API 필드는 추가하지 않았다. sender는 owner 조회 후 dispatch 직전 기존 authorized 검사를 다시 호출한다.
- 베타 전체 단위484, 관련 UI26, 실제 Electron→합성 HTTPS 단일 dispatch/베타 해제/draft 교체 거절, Electron→합성 Desktop owner 전송 통과.
- 실행 코드 59e7911의 exporter 번들을 MacBook Pro에 반영하고 로컬 격리 베타 프로필을 재시작했다. 실제 LAN targets: 20개 중 9개 전송 가능, 로컬 공통 adapter: Codex 10개 중 Desktop 3개 확인. 모두 읽기 전용 조회이며 실제 사용자 대화 전송은 0회다.
- 원격 endpoint의 번들 SHA256과 로컬 빌드 동일 확인. 기존 설치 앱·원본 DB·credentials를 교체하지 않았다. 개인 대화 실전송과 Desktop 업데이트 후 호환성은 별도 검증 범위다. 최신 CI는 PR162에 기록한다.

# 2026-10-18 · Codex Desktop 공통 전송 (#163 / PR #164)

- main 기준 별도 worktree에서 구현했다. CLI 대기열과 Desktop IPC를 공통 router에서 구분하고 일반 앱·LAN 베타가 재사용한다. 베타 flag 없이 일반 앱 경로도 동작한다.
- 전체 단위 464개 + 추가 CLI 라우팅/권한 회귀 2개, 카드 UI24, 타입·포맷·웹/데스크탑 빌드 통과. 실제 Electron renderer→trusted IPC→격리된 합성 Desktop owner에서 정확한 대화·설정 상속·단일 dispatch를 확인했다.
- 같은 UID의 비공개 socket, owner/settings 확인, 부분 프레임, 잘못된 응답/연결 종료/권한 회수·불확실성 시 재전송 금지를 검증했다. 독립 리뷰에서 발견한 owner 조회 중 설정 해제 경쟁을 dispatch 직전 비동기 재검사로 보완했고 관련20 테스트 재통과 및 재리뷰 완료.
- 실제 양쪽 Mac에서는 읽기 전용 discovery/settings만 확인했다. 실제 사용자 대화 전송은 미검증이다. 비공개 IPC 업데이트 호환성 한계는 TERMINAL.md를 따른다. 앱 DB/인증/설정은 수정하지 않는다.
- 메인 병합/설치 앱 교체는 하지 않았다. 최종 CI와 LAN 베타 미리보기/송신기 반영 근거는 PR164·PR162에 기록한다.

# 2026-10-18 · 사무실 분리와 원격 채팅 후속 (#161)

- 합성 UI에서 내 컴퓨터/MacBook Pro 전환, 각각의 프로젝트 구역, 원격 입력창 목적지, 읽기 전용 연결의 입력창 미노출을 확인했다.
- 실제 HTTPS와 가짜 native sender로 읽기 token의 전송 거절, 기존 terminal-send 설정과 scope, requestId 중복/충돌/재시작/진행 중 중복, native 조회 중 권한 회수, 수신기 전송 라우팅과 비밀 제외, 원본 DB 바이트 불변을 검증한다.
- QA 격리 보완: 최초 UI 실행은 기존 Playwright 기본 개발 서버를 띄운 후 브라우저 미설치로 즉시 실패했다. 이때 기본 수집기가 기존 로컬 DB를 잠시 열었으므로 자동 관측값이 갱신됐을 수 있다. 설정 변경 RPC·채팅 전송은 없었고 해당 테스트 프로세스 종료를 확인했다. 원본 DB를 되돌리지는 않았다. 이후 webServer를 `.local/ui-tests/`의 전용 DB·빈 공급자 경로로 고정하고 기존 서버 재사용을 금지했다. 개인 앱/다른 작업의 브라우저 설치 프로세스는 중단하지 않았다.
- LAN smoke는 private connection의 sendToken을 제거한 사본으로만 실행한다. 실제 사용자 에이전트에는 테스트 메시지를 보내지 않는다. 실제 LAN Electron smoke에서 원격 19개 조회·상세·읽기 전용 권한 거절·베타 해제·UI 오류 0을 확인했다. 실제 원격 command targets는 현재 전송 가능 0개를 반환했다. 전송 API 허용과 실행 중인 지원 대상 존재 여부는 구분한다.

- 관련 단위 18개와 전체 단위 471개(이후 profile 경로 회귀 1개 추가), 방/기존 전송 복구 UI 8개, typecheck/build/format 통과. 실제 Electron→HTTPS→합성 sender 전송 1회 및 draft 교체/베타 해제 후 전송 거절 통과. 독립 리뷰의 profile 경로와 원격 구역 편집 경계를 수정·재검토했다. 최종 CI는 PR에서 확인한다.

# 2026-10-18 · 여러 Office 연결 베타 (#161)

- 독립 diff 리뷰에서 summary-only 서버의 카드 열기가 전체 peer를 거절 처리하는 문제와 heartbeat 발췌가 읽은 긴 상세를 덮는 문제를 재현·수정했다. capability를 wire/화면에 명시하고 발췌/full 이벤트를 구분한다. 권한 축소 시 열린 상세를 초기화하고 늦은 상세 응답의 epoch/멤버십/권한을 다시 검사한다. 관련 회귀를 추가했다.

- 별도 worktree에서 구현하고 기존 main의 미커밋 문서와 설치 앱을 보존했다. 원격 실행 중인 Office의 SQLite를 readOnly로 읽는 별도 번들만 LAN 인터페이스에서 기동했다. 테스트 출력에는 실제 대화 대신 집계만 남겼다.
- 실제 LAN 조회: 원격 Codex 세션 19개, 현재 컴퓨터의 읽기 전용 DB 조회 7개를 메모리에서 합쳐 26개의 고유 ID를 확인했다. 실행 중 세션 수는 변할 수 있다.
- 격리 Electron 프로필의 합성 로컬 세션 1개 + 실제 원격 19개: 베타 기본 꺼짐, UI 토글과 연결 파일 등록, 원격 상세, resume/reveal/send/patch 거절, 원격 카드와 composer 미노출, 베타 해제 뒤 로컬만 표시, pageerror 0을 확인했다.
- 최종 전체 단위 466개, federation 12개와 기존 paging 11개 통과. 재접속/epoch 교체/권한 회수/중복 start 방지, 프로젝트 태그 복원, summary-only 카드, 권한 축소와 긴 상세 본문 보존을 포함한다. 타입 검사·build·전체 format·MCP 5도구 smoke 통과. 초기 PR CI core와 UI 회귀가 통과했고 리뷰 수정 후 최종 SHA 결과는 PR에서 확인한다.
- 기존 `test:desktop`은 초기 두 실행에서 창 포커스와 비동기 DOM 선택 실패가 있었다. 변경 전 main e621e2d의 임시 빌드와 최종 변경 빌드 모두 별도 실행에서 통과했다. 기존 테스트의 환경/타이밍 민감성을 관측했으며, 이번 기능 전용 smoke는 async 상태 조회를 명시적으로 polling한다.
- DB 바이트 불변·실제 TLS·잘못된 pin에서 HTTP 요청 0·인증 실패·범위 축소·송신 비활성화는 합성 DB/인증서 단위 테스트로 검증한다. 원격 로컬 DB를 복제하거나 덮어쓰지 않았다.
- 실제 Tailscale, 외부 계정, 인터넷 공개 운영, 원격 쓰기/터미널 제어, 원격 전문 검색/소식/이전 대화 페이지는 검증/구현 범위 밖이다. 기존 설치 앱 교체·main merge·DMG 배포는 수행하지 않았다.

# 2026-10-18 · Windows 기본 셸과 portable (#81, #165)

- 환경: Windows 10 Pro 22H2 build19045 x64, Node24, Electron44.5.1. main e621e2d 기반 별도 worktree. 기존 일반/베타 설치·개인 프로필을 수정하지 않았다.
- `package:win` 생성 EXE로 `test:windows` 통과: native caption 영역/메뉴 숨김/Segoe UI/Ctrl+K·선택·복사/light-dark/native 배경/최대화·최소화 복귀/1050×740/닫기→트레이·다시 열기. 클립보드는 테스트 전 저장하고 테스트 글이 남은 경우에만 복원한다. OS 창 캡처의 light/dark native 버튼도 육안 확인했다.
- 같은 packaged EXE의 기존 `test:desktop` 통과: 합성3종 수집·펫/줄/바닥·팝업·IPC 저장·렌더러 격리·온보딩. MCP5도구 smoke와 관련 Windows/카드/vendor 단위16개 통과.
- Windows 전체 단위456 중447통과/9실패 관찰. 미수정 main의 해당40개에서도 같은9실패 재현(31통과). POSIX 경로·shebang·chmod 가정8개는 #166에서 추적한다. vendor checksum1개는 `.gitattributes`의 LF 보존 후 관련16개 재실행에서 통과했다. 전체 Windows 단위가 모두 통과했다고 주장하지 않는다. Linux 전체 Verify와 Windows PR CI는 별도로 확인한다.
- 첫 native 테마 검수는 Playwright의 기본 light emulation 때문에 dark media 확인이 실패했다. `emulateMedia({colorScheme:null})`로 OS 테마 관측을 복원한 뒤 nativeTheme 갱신을 검증했다. caption 배경은 대소문자 정규화해서 대조한다.
- 격리된 빈 공급자 경로/전용 DB로 관련 browser UI46개 통과. 최초 실행은 Chromium 미설치로 시작되지 않았고 해당 런타임 설치 후 재실행했다. 개인 공급자 경로를 테스트 수집기에 주지 않았다.
- 독립 diff 리뷰에서 같은 dirty HEAD의 두 번째 패키징이 기존 output을 skip하고 성공할 수 있음을 발견했다. staging과 release를 빌드마다 고유 경로로 분리하고 산출물1개를 강제 검사해 오래된 EXE 전달을 막는다. 재실행 검수/최종 CI는 PR에 연결한다.
- Snap/Win+Z는 Windows11 수동 검수 대상이며 이 Windows10 검증에 포함하지 않았다. 다중 배율·Narrator·WSL·실제 Windows↔Mac LAN·서명/업데이트는 미검증. 기존 #81과 새 #165/#166/#167에 작업 경계를 남겼다.

# 2026-10-15 · 팝업 위치와 독립 카드 창 (#157)

- 팝업 헤더에서 인수인계 제거/동료 핀 메뉴 이동, 위치 기억과 카드 고정의 독립 상태, 실패 시 상태 유지, 초기 target 복원, 좁은 창·키보드·대화/메모를 관련 UI32로 확인했다.
- 실제 Electron 합성 데이터로 독립 고정 창 2개 + 일반 팝업, 기존 고정 창 재사용, 새 팝업의 비껴 열기, 고정 창의 내용/좌표/초안 보존, blur/닫기/고정 해제 격리, main 창의 카드 제어 거절, 재실행 후 위치 복원과 해제를 확인했다. macOS panel은 활성화 뒤 저장 위치를 적용한다.
- `test:package`가 실제 DMG 앱으로 일반 native 검수와 새 `test:cards`를 실행한다. 최종 리뷰/CI/패키지 검수 근거는 PR/이슈에 남긴다. 개인 프로필·실제 세션은 테스트에 사용하지 않았다.
- 독립 리뷰의 두 경계를 실제 창으로 재현·수정했다. 북마크 버튼의 대화 위치와 다른 pinned 창 재사용 시 anchor 전달·원래 창 보존을 확인하고, pinned→preview 대화 선택 뒤 stale preview pin-on은 거절되며 같은 대화의 고정 창이 두 개 생기지 않음을 확인했다.

# 팝업 읽기와 Codex 화면 선택 · 2026-10-15 (Issue #156·#159)

- PR/이슈 접기 화살표를 스크롤 영역 밖에 고정했다. 북마크는 별도 상세에서 저장된 메시지와 요청·진행을 시간순/화자로 구분하고 메모를 분리한다. Codex 앱 열기와 검증된 Orca/tmux 이동을 분리하며 화면 조회를 queue 조회에 묶지 않는다.
- 단위450, 관련 터미널68, 타입 검사, 웹/데스크탑 빌드·포맷·MCP 통과. 시간순/중복/같은 시각의 저장 메시지 순서와 원본 불변성도 단위로 검증했다.
- 관련 UI34 통과: 전체 카드/380×480 팝업의 상세 폭과 footer 도달성, 역할별 시간순 대화·메모 Markdown 일치, 원본 없는 사본, 개인정보 숨김, Esc/배경 닫기·초안/포커스 복구, 긴 PR 목록의 화살표, Codex queue/화면 조회 상태별 독립 이동을 확인했다.
- 격리된 합성 프로필로 실제 Electron smoke 통과. 저장된 요청 상세와 메모 보존, 기존 3종 수집·IPC·렌더러 격리·첫 실행 안내·펫/줄/바닥·Dock을 함께 확인했다. 독립 정적 리뷰 지적의 테스트 버튼명과 메모 제목 CSS 범위를 보완했다. 전체 UI·원격 CI·최종 배포 상태는 PR에 기록한다. 실제 사용자 터미널에 테스트 입력을 보내지 않았다.

# 북마크 Markdown 스타일 통일 · 2026-10-15 (Issue #154)

- 대화의 렌더러를 `MessageMarkdown`으로 추출해 저장한 본문·요청/진행 맥락·덧붙인 메모에 재사용한다. 같은 `message-text` 스타일을 쓰고 제목/메타 스타일이 본문에 새어 들지 않게 범위를 좁혔다. 긴 메시지는 원문 대신 일반 발췌를 만들지 않고 높이로 접는다.
- 합성 팝업380px/전체 카드 UI2에서 제목·강조·목록·표·긴 코드, 링크 열기와 비활성 HTML/이미지/위험 주소, 원문 복사, 펼침/접힘/링크 포커스, 카드 폭, 실제 대화와 글꼴/크기/행간/색 일치를 확인한다. 기억 서랍의 같은 북마크 표시도 확인한다.
- 관련 UI36, 전체 단위449, build/typecheck/format 통과. 이후 최종 테스트 보완·독립 리뷰·CI·DMG/설치 검수 결과는 PR/작업 카드에 기록한다. 원본 checkout의 미커밋 작업과 개인 프로필을 보존하며 합성 데이터만 검수에 사용한다.

# 질문 답변 최종 제출 · 2026-10-14 (Issue #151)

- 단일 질문 선택 뒤 추가 검토 화면을 여는 합성 터미널에서 답이 제출되지 않는 것을 수정 전 재현했다. 단수·복수 제출 문구를 파싱하고 첫 Enter 뒤 실제 화면으로 즉시 종료와 검토 단계를 구분한다.
- 질문 어댑터 단위31 통과: Orca/tmux 선택·직접 입력, 단일/복수 질문, 오래된/빈 전환 프레임, Cancel 커서에서 제출 이동, 변경된 답·다른 질문·불완전·알 수 없는 검토 거부, 최종 제출 뒤 해석 불가능한 화면은 미확인 표시. 기존 즉시 종료 질문에는 추가 Enter가 없다. 요청 카드 UI10, build/typecheck/format/MCP 통과.
- 실제 사용자 터미널에 테스트 답을 보내지 않았다. 전체 단위와 독립 리뷰·원격 CI·clean DMG 및 설치 결과는 PR/작업 카드에 기록한다.

# 전송 말풍선·Claude 입력창 복구·프로젝트 구역 · 2026-10-14 (Issue #146·#147)

- 사용자 프로필은 읽기 전용으로 프로젝트/workspace 메타데이터만 확인했다. 같은 root에 Git common-dir 기록과 path-only 기록이 함께 있어 깃발이 나뉨을 확인했다. 원문 메시지·터미널 입력을 테스트에 사용하지 않았다.
- 신규 단위6 및 전체 단위427 통과: 입력 정규화·실행별 이벤트 소비, 정확한 worktree만 복구/별도 clone·폴더 접두사·충돌 근거·명시적 구역 분리, snapshot/detail/hot row 일관성과 원본 보존, terminal draft 검사에 키 입력이 없음·앞자리 소유권·승인 창 거부·partial 표시.
- 신규 UI6 및 기존 관련 UI35 통과(Vite5198): 기록이 전송 결과보다 먼저 도착/30초 늦은 응답, 발췌 요청 확인, 정상 밝기·개별 숨김/재전송 없음, 이전의 이미 글이 있다는 오류를 fresh draft 확인 창으로 복구, 명시적 교체·바뀐 글 재확인·partial 터미널 이동·검사 실패 시 오류/내 초안 보존. 380×480 작은 카드에서도 오류 이유와 교체 버튼이 화면 안에 표시됨을 확인했다.
- typecheck/build/format/MCP 및 실제 Electron 전체 smoke 통과. 새 readonly draft IPC의 실제 preload/main 연결과 live terminal 없는 합성 동료의 null 결과를 검증했다. 기존 대화 스크롤·메모/초안·3종 수집·모드 전환·Dock도 함께 통과. 독립 리뷰·원격 CI·최종 clean DMG 및 실제 앱 교체 근거는 PR/작업 카드에 기록한다.
- 독립 리뷰의 P2: 연결 worktree 이름이 Git 표시명과 다를 때 구역 복구가 `Session.project`를 바꿔 설정의 원래 제외 대상을 없앴다. `workspace.zoneName`으로 표시 이름만 분리하고 원래 프로젝트 필터 이름은 보존했다. 한 깃발 표시와 두 원래 이름의 개별/전체 제외를 합성 DB로 검증했다. 숨겨진 동료를 새 복구 근거로 사용하지 않는다. 최종 source·재검증 결과는 PR/작업 카드에 기록한다.

# 2026-10-14 · Codex 공통 화면 연결 (#148)

- 관련 테스트 69개·전체 단위 테스트 432개, 타입 검사, 웹+데스크톱 빌드, 포맷 검사, MCP 5도구 smoke 통과.
- 독립 리뷰에서 조회가 느린 다른 화면 때문에 선택한 제목이 오래될 수 있는 경계와 부분 조회 실패로 중복 후보가 사라지는 경계를 재현했다. inventory 완료 후 선택 화면의 프로세스/호스트/제목 재확인과 `uncertain` 판정으로 수정했으며 재리뷰 통과. 첫 커밋 원격 CI는 UI 217 통과/개인기록 의존 1 제외까지 성공했다.
- 테스트 범위: 정확한 현재 제목 ID, 별도 전송/이동 목적지, named tmux 우선, 오래된 resume 인수 무시, 대화 전환의 fresh 조회, 중복 화면, 프로세스/호스트 종료, PID 재사용, foreground/PTY 소유자 확인, 공개 응답의 private 주소 제외, 기존 Claude 전송/입력/이동 회귀.
- 실제 tmux smoke: 임시 native codex 형태의 C 테스트 화면으로 OSC 제목→프로세스→named tmux 패널 발견, 공통 이동, 제목의 대화 변경으로 이전 대상 해제, 종료 후 대상 해제를 확인했다. 실제 사용자 Codex 화면이나 모델 입력을 변경하지 않았다. 임시 tmux 서버/바이너리는 정리했다.
- Orca smoke: 합성 응답 검증은 통과했다. 격리 worktree에 테스트 화면을 만들려는 CLI 요청이 `Timed out waiting for terminal handle after creation`으로 실패했다. 이후 해당 worktree의 live terminal 목록은 비어 있었다. 실제 Orca 이동은 이번 검증에서 성공으로 보고하지 않는다.
- 현재 ID가 없는 Codex 제목과 중복 화면은 자동 이동하지 않는다. 제목 설정은 사용자가 `/title` 또는 기존 `[tui].terminal_title`에서 적용하며 앱은 설정 파일을 변경하지 않는다. 화면 검증 직후의 대화 전환을 원자적으로 막는 호스트 API는 없다.

# 대화 스크롤 및 이전 대화 자동 로딩 · 2026-10-14 (Issue #144)

- 최신 main b2ad14c에서 별도 worktree와 Vite5196을 사용했다. 빠른 위로 wheel, 느린 페이지 로딩 중 추가 이동, 스크롤바 없는 도구 페이지에서 자동 로딩이 실패하는 것을 합성 데이터로 재현했다.
- 신규 UI6 통과: 자동 이동 직후 wheel/PageUp, 아래로 돌아오면 최신 대화 따라가기, 상단 cooldown 뒤 자동 재개, 상단을 벗어나면 예약 취소, 느린 응답 중 읽던 메시지 위치 보존, 숨긴 도구 페이지 자동 탐색 및 끝 표시 제거. 기존 관련 UI40(업무 카드·팝업·북마크·페이징·초안) 통과. PageUp 뒤 Mac Chromium의 End 키가 스크롤하지 않아 복귀 검수는 실제 wheel 입력으로 확인한다.
- 단위421, typecheck/build/format/MCP 통과. 실제 Electron의 합성 Claude120개 이력과 수집기·IPC로 위로 wheel, 클릭 없이 가장 오래된 메시지까지 페이지 조회, 버튼 제거를 검증하고 전체 native smoke 통과. 독립 리뷰·원격 CI·clean DMG 및 설치 앱 교체 결과는 PR/작업 카드에 기록한다.
- 원본 checkout의 미커밋 변경과 실제 사용자 DB는 테스트에 사용하지 않았다.

# 맥북 앞 미니 로봇 앱 아이콘 · 2026-10-13 (Issue #122)
- 사용자 승인한 D 로봇+맥북 시안을 투명 PNG1024px로 정규화하고 Mac ICNS16–1024px로 변환했다. ICNS에서 추출한1024px PNG와 원본 PNG의 SHA256이 같고 재생성 ICNS도 동일하다.
- 번들은 ICNS, Mac 런타임 Dock은 dist/icon.png, 브라우저 favicon은 같은 PNG를 사용한다. 이전 미사용 SVG는 제거했다. 메뉴바 흑백 template 심벌은 유지한다. npm run icon:mac으로 재생성한다.
- 단위380·build/format·native 합성3종/설정IPC/격리/온보딩/모드 전환 Dock 유지 통과. DMG 설치 검사에는 실제 번들의 CFBundleIconFile이 지정한 파일과 public/icon.icns의 SHA256 비교를 추가했다.
- 최신 main de3df5d 기준으로 작업했다. 독립 리뷰·CI·clean DMG 및 설치 앱 교체/아이콘 검수 결과는 PR/작업 카드에 남긴다. 원본 작업 폴더 미커밋 변경·개인DB·이전 설치앱은 보존한다.

# 말풍선 표·목록·줄바꿈 복원 · 2026-10-13 (Issue #98)
- 원인: InlineMarkdown이 ul/ol/li/table을 unwrap하고 문단을 span으로 이어 붙였다. BubbleMarkdown은 제목·문단·soft break·중첩/번호/체크리스트·표를 보존하며 이미지·HTML·비웹 링크는 활성화하지 않는다. 기존 물결표/웹 링크/개인정보/원문 복사 정책을 유지한다.
- 본문은 div로 바꿔 블록 요소를 유효하게 담고, 각 모드의 접힌 2/3/5줄 분량 및 펼친 92/96/112px 높이를 유지한다. 표는 자체 가로 스크롤과 정렬을 유지하고 방향키를 책상 넘김에 전달하지 않는다. snapshot 갱신에도 표 스크롤을 보존한다.
- 새 UI8개: 네 모드의 문단/한 줄 바꿈/목록/번호 시작/중첩/체크리스트/물결표/높이/복사/접기, 좁은 창의 넓은 표와 키보드/갱신/링크, 실제 #card 표 유지, 개인정보 가림, 비활성 HTML/이미지/링크. 기존 검수2개는 b 본문 대신 의미 있는 .speech-text를 선택한다.
- 단위379·type/build/format 통과. 최종 전체 UI163 통과/개인기록 의존1 제외(CI=1); 이전 실행의 실패는 오래된 b 선택자와 수집기 없는 검수 환경이었다. 선택자를 고치고 개인 수집기 없이 CI 조건으로 전체 재검수했다. 새 기능8개와 팝업/답장/열람/호버/선택·링크/페이징 회귀 모두 통과.
- 합성 list-expanded/table-expanded 화면을 확인했다. 검수는 독립 worktree의 Vite5187만 사용했고 원본 미커밋 변경·개인DB를 보존한다. 독립 리뷰·원격CI·최종 Mac 앱/DMG 설치 검수 결과는 PR/작업 카드에 기록한다.

# 한 줄 사무실 말풍선 다듬기 · 2026-10-13

- 한 줄·바닥 책상의 오른쪽 답장 도구에서 하늘색 배경을 빼고, 말풍선 호버·키보드 포커스·답장 작성 중에만 표시한다. 숨은 답장/닫기 도구는 클릭을 받지 않고 키보드 포커스로 나타난다. 포커스가 있는 책상의 겹침 순서도 올린다.
- 공유 말풍선의 빨간 점은 아직 열지 않은 미읽음 새 소식에만 점멸한다. 열어봄·읽음·이전 소식에는 점멸하지 않는다. 호출 후광과 움직임 줄이기도 같은 경계를 따른다. 펼침 화살표 경로에 view receipt를 추가했으며 seenAt/미해결 질문 상태는 자동 변경하지 않는다.
- 답장 입력 중 Esc는 먼저 입력 포커스를 벗어나 초안을 유지하고 다음 Esc로 닫는다. 입력창 초안 확인 질문은 먼저 취소하는 기존 순서를 보존한다.
- 새 UI 8개: 도구 배경/호버/포커스/클릭 통과, 초안 Esc/오발송 없음, 줄·바닥·큰 사무실 펼침 view/접은 뒤 점멸 중단/새 메시지 다시 표시, 미해결 질문 후광, 움직임 줄이기. 기존 숨은 도구를 바로 클릭하던 4개 검수는 말풍선에 마우스를 올린 뒤 실제 버튼을 누르도록 조정했다.
- 관련 UI33·단위379·type/build/format·native 합성3종/IPC/격리/Dock 유지/팝업 및 MCP5 도구 통과. 전체 UI는152 통과/개인기록 의존1 제외/페이징13 테스트1 실패. main385cdca의 CI38235495054와 같은 이전 대화 버튼 타임아웃이며 변경한 말풍선 범위 밖이다. 해당 페이징을 분리해 재검수하고 결과를 PR에 기록한다.
- 독립 리뷰에서 첫 Esc가 body로 포커스를 보내 펫·큰 사무실에서 두 번째 Esc가 답장 폼에 도달하지 않는 회귀를 재현했다. 첫 Esc는 폼에 포커스를 유지하도록 보완하고 펫/큰 사무실의 초안 유지→두 번째 Esc 닫기 검수를 추가했다. 관련 UI35·type/format 통과. 페이징 분리4개와 첫 커밋의 CI 한 실행은 통과했으며 다른 실행은 동일 baselinepaging13 실패였다.
- 시각 검수: 합성 fixture의 .local/row-idle.png와 row-hover.png 확인. 검수 서버는 독립 worktree의 5186 포트/Vite만 사용하며 개인 수집기와 DB를 공유하지 않는다. 목록·줄바꿈 뭉침은 기존 이슈98 후속으로 남긴다.

# 팝업 업무 카드를 채팅형으로 · 2026-10-12 (Issue #86)
- 2차(사용자 시안 선택: 글래스 + C 배치): 머리줄 인수인계·원본 아이콘, 최근 작업 2줄 + 더 보기, 탭 4개 + 진행 소식 스위치(기억), 아래 버튼 줄(이동·고정·큰 사무실) + 입력창, 말풍선 색 띠 제거, macOS vibrancy. UI 8건(시안 구성·스위치 기억·Enter·메뉴 키보드·터미널 없음·기다림이면 이동이 주 버튼·개인정보·필터) 2회 반복 통과
- 시안: https://claude.ai/artifact/VD16PfkCGeVMB1TCYDiawP (D·E·F)
- UI(`tests/ui/card.spec.ts`, 브라우저에서 데스크톱 브리지로 `#card`를 연다): 머리줄 한 줄·지금 카드/아래 버튼 줄 없음·작업 정보 기본 접힘·탭 3개(대화 기본)·입력창이 카드 맨 아래 / Enter 보내기·Shift+Enter 줄바꿈 / 카드 메뉴의 인수인계·이동·꾸미기·이름 바꾸기, Esc는 메뉴만 닫음, 인수인계 대화상자 열림 / 터미널이 없으면 이유 안내
- 큰 사무실 패널은 그대로(기존 ux·paging·office·usage-life·i18n 통과). `Inspector`는 조각으로 나눠 패널과 카드가 순서만 달리 조립
- 단위: `readCardSize`(정상·이상한 값), 기억한 크기로 열림
- desktop: 카드 창이 크기 조절되고, 바꾼 크기(560)로 다시 열림. 기억 메모 키보드 입력 유지
- 화면 확인: `.local/card-chat-folded.png`, `.local/card-chat.png`
- 리뷰 반영
  - Codex: 필터를 접으면 필터한 대화가 자동 스크롤되지 않음 → 고침
  - 독립 리뷰
    - '나를 기다려요' 칩을 누르면 터미널로 이동한다(입력창이 받을 수 없는 권한 확인 등)
    - '새 소식 n · 읽음으로 표시' 이름
    - 카드 최소 높이를 창 최소(480)에 맞춤(덜 맞추면 창이 아래로 자라 책상을 덮음)
    - 크기는 바꾼 축만 저장
    - 머리줄 두 번 클릭으로 최대화 막음
    - 메뉴 키보드(첫 항목 포커스·화살표·Home/End·Tab·Esc 후 버튼으로 복귀)
    - 접기 화살표
    - 개인정보 모드에서 페르소나 선택 유지
    - 좁은 크기에서 상태 한 줄·작업 정보 높이 제한·입력 안내 한 줄
  - UI: 칩 2개 동작, 개인정보, 필터 접기, 메뉴 키보드와 두 번째 Esc는 카드 닫기 요청(실제 기록 확인). 2회 반복 통과

# 스크롤 깜박임 + 펼친 말풍선 자동 접기 · 2026-10-12 (Issue #85)
- 스크롤: 데모(여러 창 폭)로는 재현되지 않았다. 원인 후보를 구조적으로 막았다
  - 화면 맞춤에서는 `.scene-viewport`가 스크롤하지 않음(`is-fit` → overflow hidden, scene-size 100%)
  - 측정은 스크롤바 영향 없는 부모(`.office-card`)를 정수로, 같으면 갱신 없음
  - UI(`office.spec.ts`): 맞춤에서 overflow hidden이고 30프레임 동안 scale·client 크기 불변, 확대하면 auto, 다시 맞춤이면 hidden
- 말풍선: UI(`helpers-peek.spec.ts`) 큰 사무실에서 안쪽 클릭은 유지·바깥 클릭과 창 blur는 접힘, 책상 줄에서 답장 칸을 눌러도 펼친 채 유지
- 리뷰 반영
  - 책상 줄에서 하나를 펼친 채 다른 말풍선 글자를 누르면 첫 클릭이 사라졌다. 접기로 줄이 다시 그려지면서 `InlineMarkdown`이 렌더마다 새 컴포넌트로 글자를 갈아 끼웠기 때문 → 컴포넌트를 모듈 상수로(UI, 수정 전 실패 확인)
  - 확대 모드에서 카드 바깥 크기로 재서 양 축이 스크롤바 폭만큼 넘쳤다 → 내용 크기 + min 100%. 스크롤바를 보이게 한 별도 파일 `office-scroll.spec.ts`(headless는 스크롤바가 자리를 차지하지 않아 원래 버그를 못 잡음, 수정 전 실패 확인)
  - 다른 책상의 답장 칸은 안쪽으로 보지 않음(Codex)
  - 펫도 바깥 클릭·blur에 접힘(UI)
- 전체: 단위 294, 화면 통과(실제 수집기 1개 제외), desktop 통과

# 한도 소진 시 책상 소등 · 2026-10-08 (Issue #29)
- 단위(`tests/quota-lights.test.ts`): 범위(계정 전체·모델 한정, 모델 모르면 미적용, 다른 도구 무관), 99.9%·실패·미지원·미수집·오래된 조회는 소진 아님, 재설정 시각 지나면 회복, 여러 창이면 마지막 재설정에 회복, 재설정 모름, 일하는/부르는/오류 책상은 안 어두워짐, 모델이 조회를 실음
- UI(`tests/ui/quota-lights.spec.ts`): 큰 사무실 소등(모니터·그늘)·배지 툴팁(마우스·키보드)·눌러도 카드 안 열림·일하는/부르는 책상은 배지만·Codex 책상 무관 / 가짜 시계로 재설정 지나면 다시 켜짐 / 조회 실패는 소등 아님 / 개인정보 모드는 조회 0회 / 책상 줄·바닥·펫 배지 `data-solid`. 3회 반복 통과
- 화면 확인: 큰 사무실·책상 줄·바닥 책상·펫 툴팁 스크린샷
- 독립 리뷰 반영: #75 뒤 라이트 테마에서 설명이 검은 배경에 어두운 글자라 안 읽혔다 → 테마와 상관없는 고정 색(UI 라이트 테마 테스트). 이웃 구역 말풍선이 설명을 덮었다 → 그 구역을 올림. 설명 위로 커서를 옮기면 사라졌다 → 다리 + 표시 중 pointer-events. Esc로 닫힘. 도구 하나만 실패해도 15분이 되던 것 → 읽힌 도구가 없을 때만(UI). Codex 다른 limit ID는 내부 이름이라 적용 보류(단위). 3회 반복 통과
- Codex 리뷰 반영(UI): 조회가 실패하면 받아 둔 값을 비워 다시 켜짐, 실패 뒤 15분 안에는 창을 다시 보여도 읽지 않음(가짜 시계·visibilitychange, 수정 전 코드에서 실패 확인). 데모를 나가는 순간 남은 데모 설정으로 읽지 않도록 서비스가 준 snapshot일 때만 개인정보 설정을 믿는다

# 순정 맥(Sonoma) 네이티브 UI · 2026-10-09 (Issue #73)
- 셸: 상단 바·아이콘 레일·하단 상태 줄을 macOS 소스 목록 사이드바 + 열마다 통합 툴바로 교체. 공간 전환은 툴바 세그먼트(포털), 사이드바가 현재 공간을 비춘다
- 토큰: 라이트 기본, 시스템 다크 자동. 기존 토큰 이름 유지로 크롬 전체가 따라옴. 장면 픽셀 아트 색은 그대로
- 단위 291 통과. UI 102 통과(신규 `tests/ui/native.spec.ts` 9개: 사이드바 공간·기록 전환과 현재 공간 표시, 할 일 항목 → 첫 동료, 프로젝트 필터 시 좌표 불변, 툴바 슬롯, 시스템 라이트/다크, 다른 화면에서 고른 프로젝트, 저장된 공간의 첫 표시, 가리기 시 검색어 비우기, 페이지 안 대화상자가 창 전체를 덮음)
- 기존 테스트 조정 4건(의미 유지): 하단 바 제거로 방 하단 기준을 창 높이(970)로, 같은 이름의 사이드바 항목과 구분하려 요약 타일을 `.stats-grid`로 한정, 방이 100%보다 크게 그려질 때 1px 낭독 전용 상자의 배율 반영, 검색 버튼에 접근 이름 부여(글자가 숨겨져도 이름 유지)
- typecheck·format·build, Electron smoke(펫·줄·바닥·IPC·격리·첫 실행 안내·Dock 아이콘) 통과. 확인: 1440·1280·1050 폭, 390 폭, 라이트/다크, 가이드·팔레트·소식함·설정·기억 서랍·활동 기록·라운지
- 독립 리뷰 반영: 컨테이너 쿼리를 툴바로 옮겨 페이지 안 모달이 메인 열에 갇히던 문제(High) 수정, 데스크 펫·책상 줄은 시스템 모양과 관계없이 어두운 HUD 토큰, 사이드바 프로젝트는 창 이벤트 대신 요청 상태로 넘겨 다른 화면에서도 적용·정확한 프로젝트 범위(부분 문자열 아님), 첫 표시 공간을 저장값에서 읽음, 가리기 켜면 검색어 비움, 반투명 사이드바는 macOS 창에서만, 카드 창 머리줄 드래그 해제, 대화상자 no-drag, 병합 PR 색 대비
- 한계: 실제 macOS 창의 vibrancy 재질은 설정으로만 확인(사용자 화면 캡처는 하지 않음)

# 데모도 시간에 따라 상태를 다시 계산 · 2026-10-08 (Issue #16)
- 원인: 데모는 상태가 고정이라 2분이 지나면 자세는 '대기'인데 라벨은 '일하는 중'으로 남았다(라이브는 서비스 `decorate`가 계산)
- 변경: `deriveDemo(snapshot, now)`가 서비스와 같은 `deriveState`로 상태를 계산하고, `useOffice`가 데모일 때 15초 시계마다 적용해 내보낸다. 들고 있는 데모 원본은 관측 상태 그대로
- 단위(`tests/demo.test.ts`): 시작 직후는 관측 그대로, 3분 뒤 일·생각 → 대기(`derived`)이고 자세도 대기, 부르는 동료는 그대로, 원본 불변, 40분 뒤 쉬는 중, 모델의 인원 수도 같은 상태
- UI(`tests/ui/ux.spec.ts`): 데모에서 시계를 3분 앞당기면 자세와 라벨이 함께 '대기 중'. 수정 전 코드에서는 라벨이 '일하는 중'에 남아 실패 확인
- 리뷰 반영: 바뀐 게 없으면 같은 객체를 돌려준다(`demoDeriver`). 매 틱 새 객체면 '기억 서랍'이 15초마다 다시 검색해 깜박였다(가짜 시계 1분에 4회 → 0회). 구역도 서비스처럼 시간으로 계산(몇 시간 뒤 퇴근하면 라운지로), `observedStatus` 기록. 시작 직후 보관 공간 샘플은 라이브처럼 '쉬는 중' → '퇴근'으로 보인다(단위에 고정). 보관하면 '보관됨'

# 보조 책상 개별 가리기 · 2026-10-08 (Issue #35)
- 단위(`tests/veil.test.ts`): 보조 하나만 가리면 동료·다른 보조는 장면에 남고 인원 수에서 빠짐, `veiledHelpers`에 실림, 자기 최종 응답(background로 저장돼도)으로 돌아옴, 가린 보조의 새 소식은 펫이 되지 않음, 동료를 가리면 보조 모두 가려지고 개별 목록엔 안 실림, 부르는 보조는 가려도 보임, '모두 다시 보기' 대상에 포함
- UI(`tests/ui/helpers-peek.spec.ts`): 큰 사무실 보조 책상 호버 → 눈 버튼(부르는 보조엔 없음), 눌러도 업무 카드 안 열림, 키보드 Enter, '가린 동료'에 'Coco의 보조'로 나오고 하나만 되돌림 / ×N 목록 줄마다 가리기(×5 → ×4) / 책상 줄·바닥 책상 눈 버튼(`data-solid`)과 '가림 n' 칩 복원
- 화면 확인: 큰 사무실 호버 설명, ×N 목록(줄 호버 시 눈), 가린 동료 목록, 책상 줄 스크린샷
- 리뷰 반영: 업무 카드가 안 열렸는지는 인스펙터 머리말 없음으로 확인(큰 사무실은 선택해도 URL이 바뀌지 않아 예전 단언은 무력), 숨은 눈 버튼은 클릭을 받지 않음(책상 모서리를 눌러도 가려지지 않게), 보조 설명은 위로 열려 바닥 책상 띠 안에 들어감, 역할이 같은 보조도 '역할 · 이름'으로 구분, ×N 목록 줄 호버 때 상태 점이 눈 옆에 남음, 형제 보조가 불러 동료가 보여도 따로 가린 보조는 목록에 남음(단위). 책상 줄 테스트는 Playwright가 띠를 스크롤해 hover가 풀리지 않게 실제 마우스 좌표로 이동, 6회 반복 통과
- #48 후속: 데스크톱 스모크가 펫에 커서를 올리지 않고 '사무실 펼치기'(펫 도구)를 눌러, 숨은 도구가 클릭을 받지 않게 된 뒤로 마우스 위치에 따라 실패했다(`desk-pet-stage intercepts pointer events`). 실제 사용처럼 펫을 가리킨 뒤 누르게 고쳤고 2회 연속 통과

# 펫 호버 도구가 펼치기 탭을 덮지 않게 · 2026-10-08 (Issue #48)
- 원인: 도구 줄(펫 창 위쪽 가로줄)이 말풍선 아래 가운데의 '전체 보기' 탭 위에 겹쳐 새로고침 버튼이 클릭을 가로챘다. 숨어 있을 때도(투명) 클릭을 받았다
- 변경: 도구를 펫 오른쪽 세로 줄로 옮기고, 숨어 있을 때는 클릭을 받지 않게 했다. 안내 문구 '위 도구' → '옆 도구'
- UI(`tests/ui/helpers-peek.spec.ts`): 펫에 커서를 올리면 도구가 응답 말풍선·펼치기 탭·내 요청 말풍선과 겹치지 않고 펫 창 안에 있음, 펼치기 탭을 **마우스로** 눌러 펼침(전에는 키보드로 우회), 펼친 말풍선도 도구와 겹치지 않음, 커서가 떠나면 도구가 클릭을 받지 않음. 예전 배치에서는 겹침 단언이 실패하는 것을 확인
- 화면 확인: 펫 창(300×350) 호버·펼침 스크린샷
- 리뷰 반영(UI): 답장 칸을 열면 도구가 숨고 입력란·닫기를 마우스로 누를 수 있음(전에는 닫기 자리에 '바닥 책상' 버튼이 잡힘), 말풍선에서 도구로 천천히 내려와도 hover 유지(다리가 없으면 실패 확인), 숨은 도구 자리는 `elementFromPoint`로도 잡히지 않음. 영어 안내 문구가 280px 말풍선에서 잘리지 않음(scrollWidth = clientWidth)

# 작업 위치 = 실행 경로 + 작업 흔적 · 2026-10-08 (Issue #19)
- 원인: 둘러보려는 `cd ~/.claude/… && …` 한 번에 책상이 `.claude` 구역으로 갔고, 이후 기록엔 cd가 없어 돌아오지 못했다
- 단위(`tests/usage-workspace.test.ts`): 둘러보기 cd·workdir·조회 명령은 위치 없음 / commit·push·switch -c·gh pr create·`git -C`·worktree add·`rtk proxy` 접두 / 새 브랜치 아닌 checkout 무시 / 동적 경로 무시 / Edit·apply_patch(상대경로) / 에이전트 설정·스크래치 제외 / `Shell cwd was reset` 마지막 줄만 / 래핑 실행 / Codex 세션 파싱 / Claude 셸 위치 유지·되돌림 / store partial은 예전 cd 위치를 버리고 새 흔적은 유지
- 실데이터: 이 세션 transcript를 다시 파싱하면 `~/.claude/…/memory` 대신 polyp(`git-write`). 실제 수집기 snapshot에서도 'UI 담당'·'기능 담당'이 agent-office, `~/.claude`에서 실행한 세션은 `.claude`
- 리뷰 반영 검증(단위): 레코드 cwd 기준(유지·되돌린 cd, partial에서도), 거부·실패·결과 대기 호출 제외, 백그라운드 목록, 읽기 전용 git(--dry-run·--help), 저장소 지정 옵션과 -C 순서, 환경 변수 여러 개(종료), worktree --reason, JSON apply_patch, 지원 폴더(설정 환경 변수·임시 폴더, 실행 경로 안은 인정), store windowed 유지·전체 읽기 정리

# 커서를 올리면 내 요청 말풍선 · 2026-10-07 (Issue #42)
- 단위(`tests/office-row.test.ts`): 최신 내 요청(닫은 것 포함)·백그라운드 제외·다시 보기에도 실림·말풍선이 '내 요청'이면 없음·상주 세션의 다른 실행 요청·요청 없음
- UI(`tests/ui/helpers-peek.spec.ts`): 큰 사무실은 응답 말풍선에 커서를 올릴 때만 인용이 생기고 떠나면 사라짐(말풍선은 유지). 책상 줄은 캐릭터를 가리키면 인용, 개인정보 모드는 본문 없음
- 화면 확인: 2배율 스크린샷(큰 사무실·책상 줄·펫)
- 별도 말풍선으로 바꾼 뒤(UI): 세 화면에서 요청 말풍선이 동료 말풍선 바로 위, 큰 사무실 첫 줄은 사무실 안·책상 줄은 창 안·펫은 펫 창 안, 긴 요청도 전문이 DOM에 있음(스크롤), 펼치면 접힘
- 리뷰 반영 검증: 펫 인용은 호버할 때만·호버해도 펫 창 안, 첫 줄 책상에서 펼쳐도 사무실 안(UI). 답하는 요청 선택·후속 요청 무시·같은 실행 우선·백그라운드 말풍선엔 인용 없음(단위). `cleanPrompt`가 task-notification·중단 표시를 지움(office-policy)

# 첫 실행 안내·사용 가이드 · 2026-10-07

- 큰 사무실 최초 방문에 4단계 안내, 왼쪽 가이드·명령 검색으로 재열기, 11개 기능 카드에서 실제 화면/설정 항목으로 이동한다. README 두 언어와 기능 정책을 같은 범위로 갱신했다.
- UI 자동 검수: 최초 실행·완료/건너뛰기·재실행·수동 재열기·명령 검색·기존 저장값 보존·데모/실제 분리·연결 없음·업무 카드/펫·소식함/기억/사용량/활동/단축키 및 설정 항목 이동, 영어·440×580 창·Tab 포커스·Esc 검수. 전체 78개 통과, 개인 로컬 기록이 필요한 1개는 CI 모드에서 제외했다.
- 단위 236개, format/type/build 및 read-only MCP 4개 도구·search/handoff/stale revision 검수 통과. Native smoke에 최초 안내 닫기·저장 확인을 추가했으며 합성 3종·IPC·격리·모드별 Dock 유지·팝업 입력도 검수한다.
- native 최종 단독 검수에서 최초 안내 저장·3종/IPC/격리·Dock 유지·팝업 키보드 입력 통과. 앞선 동시 검수 한 번은 팝업 표시 대기에서 타임아웃이 발생했으며 같은 빌드의 단독 재검수는 통과했다. 타임아웃 원인은 확정하지 않았고 기존 팝업 동작은 변경하지 않았다.
- 독립 리뷰에서 샘플→실제 사무실의 앱 내 전환 경로가 첫 안내를 빠뜨리는 문제를 확인해 demo 변경 시 live 방문을 검사하도록 보완했다. 설정 이동 요청도 적용 후 소비해 일반 설정 재진입을 보존한다. 보강한 온보딩 7개 검수·type/format 통과.
- 시각 검수: 합성 데이터의 [첫 화면](../images/onboarding.png), 소식 단계·펫 펼침 예시·기능 카드 확인. 예시에는 실제 개인 기록을 넣지 않는다. 모션 줄이기는 기존 sprite/Modal 스타일을 따른다.
- 개인 기록/UI 프로필은 검수에 쓰지 않고 독립 fixture와 임시 DB/profile을 사용한다. 최종 패키지 source SHA/설치 여부는 PR 및 결과 카드에 별도 기록한다.

# macOS Dock 아이콘 유지 회귀 · 2026-10-07

- 사용자 재현: 아이콘이 잠깐 나타난 뒤 사라졌지만 설치 앱 프로세스는 살아 있었고 Launch Services 타입은 UIElement였다. 실행 직후 Foreground 확인만으로 모드 전환 뒤 아이콘 유지를 검증하지 못했다.
- Electron 44.5.1의 `setVisibleOnAllWorkspaces({ visibleOnFullScreen: true })` 기본 동작은 앱 전체 `DockHide()`를 호출한다. 데스크 펫과 팝업 카드 모두 해당 호출을 사용했다. [공식 구현](https://github.com/electron/electron/blob/v44.5.1/shell/browser/native_window_mac.mm), [API](https://www.electronjs.org/docs/latest/api/browser-window#winsetvisibleonallworkspacesvisible-options).
- macOS 보조 창을 panel로 만들고 `skipTransformProcessType: true`로 전체 화면/Spaces 설정에서 앱의 타입을 바꾸지 않는다. Windows의 창 타입은 그대로 유지한다.
- native 회귀 검수는 실제 `app.dock.isVisible()`를 시작·펫·책상 줄·바닥 책상·팝업 카드·전체 복귀마다 확인한다. 기존 빌드에서는 desk pet 단계에서 false로 실패해 재현했고 수정 빌드의 모드 전환은 통과했다. 팝업 panel의 포커스와 키보드 입력도 검증한다.
- 팝업 QA에서는 사용자 다른 앱의 포커스 전환과 경쟁하지 않도록 테스트 창의 blur 자동 닫기만 해제한다. 제품의 blur 닫기 동작은 유지하며 테스트는 실제 panel 포커스·키보드 입력을 확인한다.
- 재생성한 clean 10b1ae4 DMG의 실제 설치본에서도 Dock 모드별 유지·팝업 입력·3종·IPC·격리 검증을 통과했다.
- 팝업을 포함하도록 smoke를 확장하면서 기하 검수 대상도 `alwaysOnTop` 첫 창이 아니라 mini URL의 책상 창으로 특정했다.

# 터미널로 보내기 기본 켜짐 · 2026-10-07

- 변경: 데스크탑 프로필의 `terminal-send.json`이 없으면 켜짐, 사용자가 끈 선택은 `{"enabled":false}`로 남김. 파일을 읽을 수 없거나 깨져 있으면 꺼짐으로 봄(끈 선택이 실수로 풀리지 않게). 다시 켤 때는 지금처럼 네이티브 확인창
- 임시 Electron 검증(별도 프로필, 확인창은 가로채 응답): 새 프로필 → 켜짐(파일은 만들지 않음), 끄기 → `{"enabled":false}`(0600), 다시 켜기 취소 → 꺼짐 유지, 확인 → 켜짐(확인창 두 번 모두 거침), 끈 뒤 재시작 → 꺼짐, 깨진 파일 → 꺼짐, 파일 삭제 → 켜짐
- 문구: 설정의 터미널 안내와 '이 컴퓨터 안에서만' 문구(영어·한국어), README 두 언어, TERMINAL·ARCHITECTURE·기능 정책서·골든 정책·프로젝트 맥락
- 단위 228, Playwright 72, desktop·MCP 스모크 통과

# macOS DMG preview · 2026-10-07

- 기준: origin/main 501fe72 위 별도 `feat/macos-release` worktree. 기존 실행 앱과 사용자 checkout은 보존했다.
- macOS 26.6.2 / Apple Silicon / Node 24.5.0에서 build·package·DMG 생성·hdiutil verify·ad-hoc codesign deep/strict 검증 통과. 첫 개발 빌드는 메타데이터에 sourceDirty=true로 표시했다.
- DMG를 읽기 전용으로 mount하고 임시 경로에 복사한 실제 앱 실행 통과: 합성 3종 연결, 언어 변경, IPC 저장, 데스크 펫·책상 줄·바닥 책상, renderer 격리. 원본 사용자 데이터는 검수에 사용하지 않았다.
- 단위 227/227, format 통과. 배포 파일 이름의 버전·아키텍처·SHA 유효성과 정확한 파일 hash·누락 파일 실패를 추가 검증했다.
- 최종 전달본은 커밋 뒤 깨끗한 checkout에서 재생성하고 같은 설치본 검증을 수행한다. 원격 CI·Intel 검수는 workflow 실행 결과로 별도 확인한다.
- 현재 Mac에 Developer ID 인증서가 없어 preview는 ad-hoc 서명·미공증이다. 인터넷 전달 Gatekeeper 검수, 실제 개인 DB 업그레이드, 공개 Release 게시·자동 업데이트는 이번 합성 설치본 검증에 포함하지 않는다.
- 절차와 복구: [macOS 배포](MACOS-RELEASE.md).

# 보조 묶음·닫은 말풍선 다시 보기 · 2026-10-07 (Issue #21)
- 단위(`tests/office-row.test.ts`): `helperSlots` 경계(3명 각자·4명 묶음), 두 레이아웃에서 묶음 한 칸(줄 너비·사무실 높이), 닫음·만료 말풍선은 평소 없음·가리키면 peek(최신 소식, 원래 모양), 살아 있는 말풍선은 peek 아님, 소식 없으면 진행 문구. 기존 'Every desk and helper' 레이아웃 테스트는 묶음 안의 id까지 센다
- UI(`tests/ui/helpers-peek.spec.ts`): 보조 5명 → 큰 사무실·책상 줄·바닥 책상에 묶음 1개·×5·부르는 보조가 대표·명단 5개·항목 열기·Esc 닫기. 보조 3명 → 각자 책상. 닫은 말풍선 → 평소 없음, 가리키면 '닫은 말풍선'(접기 없음), 말풍선 위로 옮겨도 유지, 떠나면 사라짐(큰 사무실·책상 줄)
- 스크린샷: `.local/helper-stack-*.png`
- 닫기 직후 다시 보기가 곧바로 되살아나던 문제를 기존 UI 테스트가 잡아 수정. 닫은 뒤 커서가 떠났다 돌아오면 다시 보기(UI)
- 실행 메모: `test:ui`가 띄우는 `npm run dev`(수집기 4318 + vite 5173)는 다른 세션이 같은 포트를 쓰면 중간에 꺼져 `ERR_CONNECTION_REFUSED`가 연달아 난다. 이 작업 폴더에서 dev 서버를 따로 띄워 두고 다시 돌리면 59개 모두 통과
- 주의: 명단 이름에 `span` 선택자를 쓰면 캐릭터 그림(`span.sprite-window`)까지 늘어난다. 이름은 전용 클래스(`.helper-stack-name`)

# 최신 UI 통합 · 2026-10-07

- 기준: kys42/global 864d94b, 별도 detached worktree `agent-office-pets-latest`.
- 단위 207개, TypeScript, Prettier, production/desktop build, MCP, 기존 Electron smoke 통과.
- Playwright 최신 office/effects/i18n + pets 35개: 첫 실행 34개 통과; 신규 저장/모드 테스트의 중복 navigation을 제거한 후 8개(pets 3 + i18n 5) 재확인. 확장한 영어 편집/저장/한국어 변경 확인도 통과.
- App·DeskDock·DockCard context, shared useOffice prefs merge/persistence, individual Sprite 전파 및 locale 카탈로그를 독립 리뷰에서 확인.
- 추가 Electron 검증: 설정 화면에서 민트 슬라임+새싹 저장, 한 줄 사무실 반영, 팝업 카드에서 개별 조약돌 저장 후 카드·전체·데스크 방송 반영, 바닥 모드 및 IPC/격리 통과. 이 QA만 카드 blur 자동 닫기를 끄고 사용자 preview의 포커스 이동 영향을 배제했다. 제품 코드의 blur 동작은 유지. 스크립트와 로그는 `.local/latest-pet-desktop.mjs`, `.local/latest-pet-desktop.log`.
- 최신 데모 꾸미기 캡처 `docs/images/pet-customizer.png`. 실제 앱은 별도 userData의 preview로 실행 중. 사용자 개발 서버/실행 앱은 보존했다.

# 캐릭터 선택·꾸미기 · 2026-10-07

- 단위 128개 통과. 새 6개 테스트는 모든 캐릭터·색·장식 에셋의 RGBA/프레임 계약, provider/actor 우선순위, 키 단위 병합과 초기화, 잘못된 값 복구, 재수집·SQLite 재시작 유지 및 원본 분리, RPC 입력 검증을 확인한다.
- UI 전체 40개 중 38개가 첫 실행 통과. 기존 실연결 테스트는 QA 포트가 dev collector 허용 Host와 달라 실패했고 독립 collector 5190 + changeOrigin QA proxy에서 재검증했다. 기존 짧은 창 대화 높이 테스트는 추가 버튼 행으로 240px 미만이 되어 버튼을 기존 헤더 영역으로 옮긴 뒤 통과했다.
- 실패 2개와 새 꾸미기 3개를 함께 재실행해 5개 통과. 새 테스트는 저장/재열기/미니/라운지, 개별 꾸미기와 도구 기본 변경·복구, 취소/390px/모션 감소/포커스 복귀를 검증하며, 장식 선택 후 몸·모자의 실제 CSS animation startTime 및 backgroundPositionX 일치를 검사한다.
- TypeScript, Prettier, diff whitespace, production/desktop build, MCP 읽기 4개 계약 통과. 기존 5173 서버와 실행 중 사용자 앱을 보존하며 QA 환경은 .local에만 둔다.
- Electron은 실행 중 사용자 앱의 single-instance lock 때문에 기본 smoke가 바로 종료되어, 임시 엔트리에서 별도 userData를 설정한 동일 빌드로 검증했다. 3종 연결·IPC·renderer 격리·미니 smoke 통과에 더해 실제 preload preferences 저장으로 Claude를 민트 슬라임+새싹으로 바꾸고 전체/미니 창 반영을 확인했다. 제품 main의 lock이나 사용자 앱은 변경하지 않았다.
- 독립 리뷰 통과. 장식 처음 선택 시 서로 다른 animation timeline을 쓰던 P2를 수정했고 실제 Chromium에서 동기화를 재확인했다.
- 합성 데모 [꾸미기 화면](../images/pet-customizer.png), [캐릭터 비교](../../public/sprites/character-preview.png). 실제 세션 원문·개인 캡처는 Git에 포함하지 않는다.

# 도착·집중 연출 · 2026-10-07 (Issue #17)
- 원인: 도착 연출이 큰 사무실에만 있었고, '이전 snapshot에 없던 요청' 비교라서 창이 숨겨져 있거나 화면을 다시 그리면 놓쳤다. 집중 연출은 반투명 불꽃 2단계뿐이라 잘 안 보였다
- 단위(`tests/desk-effects.test.ts`): 도착 15초 경계·bootstrap/접음/다른 종류 제외·상주 세션·최신 우선·'내 요청' 말풍선, 집중 4단계 경계(4·6·16·29·31분)와 대기/완료/오래된 기록 0, 서류 더미(1·9·12·35분, 최대 8, 대기 중 유지, 쉬는 중·호출·보관 0), 펫 도착 수(가린 책상 제외)
- UI(`tests/ui/effects.spec.ts`, RPC 가로채기): 35분 작업 → 큰 사무실·책상 줄·바닥 책상 모두 `focus-level-3`, 불꽃 7·땀 3·김 3·불똥 6, 서류 7장, '불타는 중'. 2초 전 요청 → 세 화면 도착 연출과 '내 요청' 말풍선, 펫 "새 요청". 16초 전 요청 → 연출 없음. 움직임 줄이기 → 연출 애니메이션 0개
- 스크린샷: `.local/effects-*.png`
- 리뷰 반영 검증: 늦게 수집된 오래된 요청·백그라운드 실행은 연출 없음, 부르는 중·오류는 말풍선·자세 유지(단위). 시작 직후 처음 수집된 세션은 bootstrap이 아니고 첫 요청이 도착으로 잡힘, 오래된 세션의 첫 수집은 그대로 bootstrap(`office-policy`). 책상 줄 도착이 15초에 사라짐·개인정보 모드에서 요청 내용 숨김·펫 움직임 줄이기(UI)

# 말풍선 선택·복사·링크 · 2026-10-07

- 말풍선 본문을 `<button>`에서 role=button 영역으로 바꿔 글 선택 가능. 드래그·더블클릭 선택 중에는 열거나 펼치지 않음
- 링크: 마크다운 링크·평문 URL → http·https만 기본 브라우저로(`webLink`, IPC `office:open-link`). `setWindowOpenHandler`도 웹 링크는 외부로 열어, 막혀 있던 기존 `target=_blank` 링크(요금표 등)도 동작
- 오른쪽 클릭 메뉴(복사·모두 선택·잘라내기·붙여넣기, 링크 열기·주소 복사), 펼친 말풍선 전체 복사(IPC `office:copy`)
- 테스트
  - 단위: `tests/links.test.ts`(file:·앱 주소·javascript:·자격 증명 포함 주소·초장문 거부)
  - UI: `tests/ui/bubble-text.spec.ts`(드래그 선택은 열지 않음, 링크는 브라우저로 열고 카드는 안 엶, 일반 클릭은 엶)
  - Electron: 복사 IPC가 클립보드에 기록(테스트 후 원래 클립보드 복원), file:·vscode:·javascript: 거부, file: `target=_blank` 링크로 새 창 안 생김
- **주의(검증 환경):** 같은 기기의 다른 워크트리가 5173·4318 포트를 쓰고 있었다. 기본 Playwright 설정(`reuseExistingServer`)이 그 서버를 재사용해서, 이날 앞서 기록한 "Playwright 47 통과" 중 팝업 카드 이후 결과는 다른 코드 기준이었다. 이 브랜치 코드를 5181 포트로 다시 돌린 결과는 46 통과다. 실패 1개는 실제 수집기 연결 테스트로, 4318 포트를 다른 수집기가 쓰고 있어서였다
- **main 이식(다국어 이후)**: 오른쪽 클릭 메뉴·전체 복사 버튼·링크 거부 문구를 카탈로그로 옮김(`desktop.menu`, `desktop.webLinksOnly`, `desk.bubble.copyAll`·`copyAllLabel`·`copied`, 내용 숨김은 기존 `desk.hidden`). 5173·4318이 비어 있는 상태에서 단위 228, Playwright 72, desktop·MCP 스모크 통과. 임시 Electron 검증: 복사 IPC가 클립보드에 기록(원래 클립보드 복원)·20만 자 초과는 거부, file:·vscode:·javascript:는 열지 않음(영어·한국어 오류 문구), `window.open`은 http·https만 외부 브라우저로 넘기고 새 창은 생기지 않음, 오른쪽 클릭 메뉴 글자가 언어 변경을 따름

# 상태 보존·DB 잠김·새로고침 · 2026-10-07

- 계기: 같은 데이터를 쓰는 인스턴스가 하나 더 떠 있을 때 앱 시작이 "database is locked"로 실패(수집기 워커 사망, 이후 모든 호출 실패). 사용자는 고정·가리기가 껐다 켜면 사라지는 것처럼 느낌
- 원인 조사
  - 재시작 후 고정·가리기 보존은 정상(임시 데이터 재현). 함께 떠 있던 다른 워크트리 앱은 별도 임시 데이터 폴더를 써서, 그 창에서 바꾼 상태는 이 앱에 없음
  - 팝업 모드는 고정·가리기 실패를 조용히 삼킴. 페르소나 동료는 대표 실행이 바뀌면 고정이 안 보였음
- 수정과 테스트(단위 **185개**, 신규 `tests/persistence.test.ts` 4개)
  - 고정·가리기 재시작 보존
  - 페르소나 동료 단위 고정(예전 코드에서는 실패하는 경우)
  - 다른 프로세스가 4초간 쓰기 잠금을 잡아도 저장소 시작 성공
  - 죽은 수집기가 다음 호출에서 다시 시작
- 팝업 모드: 새로고침 버튼, 결과·실패 알림
- Playwright 47, Electron·MCP 스모크 통과

# 팝업 모드: 말풍선 펼치기·답장, 책상 도구 · 2026-10-07

- 사용자 피드백 반영: 말풍선은 누르면 그 자리에서 펼치고, 보낼 수 있으면 답장. 업무 카드와 터미널 이동은 책상 도구(가리기·고정 줄)로
- 앱(격리 프로필, 실제 기록 읽기만, 보내지 않음)
  - 한 줄 사무실 12자리 중 이동 가능한 7자리에 "터미널로 이동", 쉬는 세션 2개 말풍선에 답장 아이콘
  - 말풍선 클릭 → 펼침(카드 안 열림) → 답장 버튼 → 답장 칸("Orca 터미널에 바로 입력돼요") → Esc는 답장 칸만 닫고 말풍선·모드는 유지
  - "팝업으로 보기" → 카드
- 카드 리뷰 반영(독립·Codex)
  - 카드에서 연 저장 창 때문에 카드가 닫히며 저장이 취소되던 문제 → 카드가 띄운 대화상자 동안은 닫지 않음(대체 대화상자로 확인)
  - 연 직후 0.5초 동안의 바깥 클릭을 영구히 무시하던 문제 → 그 뒤 포커스를 다시 확인
  - 같은 동료를 말풍선→책상 순으로 열면 소식 탭이 남던 문제 → 열 때마다 새 카드
  - 숨긴 카드가 계속 상세를 조회하고 다음 열기에 이전 동료가 비치던 문제 → 숨길 때 비움(확인: 숨긴 뒤 Inspector 없음)
  - 카드 안 모달 배경이 둥근 모서리 밖까지 칠해지던 문제

# 팝업 모드 업무 카드 · 2026-10-07

- 단위/계약 **181개** 통과(카드 위치 `cardBounds` 2개 추가: 책상 위 가운데·화면 높이에 맞춰 줄임·위가 좁으면 옆·작업 영역 안)
- 앱(격리 프로필, 실제 기록 읽기만)
  - 한 줄 사무실에서 책상 클릭 → 카드 창이 책상 위(420×680)에 뜨고 같은 Inspector 표시. Orca 세션이라 "Orca로 이동"이 보임
  - 말풍선 클릭 → 소식 탭부터
  - Esc로 닫힘, 다른 창으로 포커스가 가면 닫힘, 다시 열림
  - 전체 모드 → 큰 사무실이 같은 세션을 선택한 채 열리고 독·카드는 숨김
  - 처음 열 때 포커스 이동을 '다른 곳 클릭'으로 오인해 닫히던 문제를 발견해, 페이지 준비 후 표시 + 직후 0.5초 blur 무시로 수정

# Codex 보내기·말풍선 답장 리뷰 반영 · 2026-10-07

- 듀얼 리뷰(독립·Codex) 반영 후 단위 **146개** 통과
  - Codex 대상: 이름이 `codex`인 프로세스가 연 잠금만 인정(종료 세션의 남은 잠금·다른 프로세스 제외)
  - 캐시 동작: 폴링은 호스트 확인 재사용, 보내기·이동은 다시 확인, 기록 상태 변화 반영, 실패한 프로세스 조사는 다시 시도
  - Orca 확인을 `terminal list` 1회로
- 실측
  - `-c` 옵션으로 띄운 Codex 화면은 내장 서버 모드(화면 경고로 확인). 그래도 `codex queue`가 화면에 전달되고 응답함 → "맡은 프로세스가 있는가"로 판정 변경
  - 종료한 세션의 잠금 파일이 남아 있는 것을 확인. 새 판정에서는 제외되고, 실행 중인 내장 모드 세션은 대상(0.1~0.3초)
  - 앱: Codex 말풍선 답장 창에 글을 쓴 채 22초(여러 번 갱신) 유지 → Enter로 전달·응답. Codex CLI 세션의 카드 버튼은 "재개 명령 복사"
- 테스트 중 Codex 첫 실행 표시값(`[tui] screen_reader_detection_done`)과 임시 폴더 신뢰가 `~/.codex/config.toml`에 기록됨 → 테스트 후 해당 줄만 되돌림

# Codex 보내기·말풍선 빠른 답장 · 2026-10-07

- 단위/계약 **144개** 통과(신규 `tests/codex-queue.test.ts` 5개)
  - 기록 머리말로 터미널 CLI(`codex-tui`)만 고름(데스크탑 앱·exec·보조 세션 제외), 데몬 잠금이 없거나 데몬이 죽었거나 pid가 재사용되면 대상 아님
  - `codex queue` 인수(`--thread=`·`--message=`), 응답 확인, 제어문자 거부
- 실측 Codex CLI 0.158 / 데몬 0.160.1 (임시 세션)
  - 화면 쉬는 중 0.8초 안에 표시·응답, 작업 중에 넣으면 끝난 뒤 처리, 화면을 닫아도 데몬에 올라와 있으면 처리
  - 데몬에서 내려간 세션은 받아 두기만 하고 처리하지 않음 → 대상에서 제외
  - 앱 모듈을 최소 PATH(node만)로 실행: 데몬 바이너리 선택, 데몬 확인(현지 시각), 세션 찾기 6ms, `--`로 시작하는 두 줄 글 전달·응답
- 앱(격리 프로필, 미리 켠 opt-in)
  - 말풍선 답장 버튼: tmux Claude 세션 "바로 답장 · tmux · …", Codex 세션 "바로 답장 · Codex · 세션 대기열". 작업 중인 Claude 세션에는 없음
  - 버튼 → 입력 → Enter: Claude 0.3초, Codex 0.85초 만에 닫히고 각 터미널에 답이 옴. 보낸 직후 Claude 버튼은 작업 중이라 숨겨짐. Esc로 닫힘
  - 답장 창 글자색이 말풍선 글자색(어두움)을 물려받아 안 보이던 문제를 캡처로 발견해 수정
- 테스트 중 사고와 조치
  - 앞선 세션 종료로 임시 폴더가 비워져 tmux 테스트 세션이 홈 폴더에서 시작됐고, Codex 폴더 신뢰 확인을 수락하면서 `~/.codex/config.toml`에 홈 폴더 신뢰가 추가됨 → 백업 후 그 항목과 어제 추가한 임시 폴더 신뢰 항목만 제거(Claude는 홈 폴더 신뢰를 저장하지 않아 변경 없음)
  - Codex 업데이트 안내가 늦게 떠 Enter가 "Update now"를 골라 `npm install -g @openai/codex`가 실행됐으나, 8/7부터 남아 있던 이전 실패 잔여물(`@openai/.codex-QDftHxCm`) 때문에 시작 단계에서 실패. 기존 설치(0.158.0)는 바뀌지 않음. 이후 테스트는 업데이트 확인을 끄고 첫 메시지를 실행 인자로 넘김

# 원래 터미널 이동·바로 보내기 · 2026-10-06

- 첫 구현: 단위/계약 **134개** 통과(신규 `tests/terminals.test.ts` 12개)
  - 세션 기록 형식·pid 일치·PID 재사용(UTC lstart) 거부
  - 인수 속 가짜 환경변수 무시, tmux tty 불일치·Orca 탭 불일치/끊김/쓰기 불가 거부
  - handle 없는 렌더러 뷰, 제어문자 제거·4000자 제한
  - Orca/tmux 명령 인자와 순서, 작업 중·shell 상태 거부, 공유 서비스(웹 RPC)에서 터미널 메서드 거부와 opt-in 기본값 꺼짐
- Playwright **37개**, TypeScript·formatter·production build, MCP smoke(4개 읽기 도구) 통과
- Electron smoke(3종·미니·IPC·격리) 통과. 같은 앱이 메인 체크아웃에서 실행 중이라 단일 인스턴스 잠금을 피하려고 별도 `--user-data-dir`로 실행했다
- 실측: 이 워크트리에 임시 Orca 터미널(`claude -n ao-send-test`)과 detached tmux(`claude -n ao-tmux-test`)를 띄워 확인했다. 개인 세션에는 보내지 않았다
  - 실행 중 세션 23개가 모두 세션 기록 파일과 매칭되고, 조회는 Orca 약 0.3초, tmux 약 0.07초
  - Orca 탭 전환(`navigated: true`)과 tmux 패널 선택 동작
  - 두 줄 입력이 한 번의 사용자 메시지로 기록되고 응답이 돌아옴(Orca·tmux 모두). 작업 중 두 번째 보내기는 거부됨
  - 격리 프로필의 앱에서 IPC `terminal`·`jump`·`send`, 설정이 꺼져 있을 때 거부, 입력창 클릭·⌘↵ 보내기와 보낸 직후 작업 중 표시를 확인했다
- 듀얼 리뷰(독립·Codex) 반영 후 단위 **17개**(`tests/terminals.test.ts`)
  - pty 소유자 확인(screen·zellij·nvim 안의 Claude 제외), tmux 표식이 있으면 Orca로 대체하지 않음
  - 전면 소유 확인(멈춤·다른 프로세스 그룹 거부), `--text=` 형식, 거부 사유 전달(0이 아닌 종료 포함)
  - tmux stdin 버퍼(`;` 보존), Enter 직전 재확인, paste 실패 시 버퍼 삭제, Orca `navigated:false`, tmux `switch-client`
  - opt-in이 공유 설정에서 거부되고 저장되지 않음
- 리뷰 반영 실측
  - Claude의 Ctrl+Z(셸 안 tmux) → 멈춤 `T`, 셸 전면, 기록은 `idle` → 보내기 거부, 셸에 입력 없음. `fg` 후 다시 보내기·응답 확인
  - Orca에 `--`로 시작하는 두 줄 글, tmux에 끝이 `;`인 글이 그대로 제출·응답됨
  - 사용자 실제 Orca 세션 1개는 조회만 확인(보내기 없음). 반복 조회 Orca 약 0.55초, tmux 약 0.03초
  - 격리 프로필 앱: 새 프로필은 꺼짐·보내기 거부. 미리 켠 테스트 프로필에서 카드 ⌘↵ 보내기 → 작업 중 표시 → 응답 후 다시 입력 가능
  - 네이티브 확인창으로 켜는 흐름은 수동 확인 대상으로 남겼다
- 한계: Codex·Ghostty·Warp·VS Code 내장 터미널은 대상이 아니다(기존 재개 동작 유지). tmux 이동은 해당 tmux를 띄운 터미널 앱을 앞으로 가져오지 않는다. 세션 기록 파일은 Claude Code의 비공개 형식이라 바뀌면 기존 재개로 돌아간다. 그 밖의 한계는 [터미널 연결](TERMINAL.md#알려진-한계)

# 상태 정책: 대기 중 단계와 정책서 분리 · 2026-10-07 (Issue #12)

- 상태 사다리: 일하는 중(2분) → **대기 중**(기본 30분, 설정 10·20·30·60) → 쉬는 중 → **퇴근**(4시간, 기존 '대기 중' 라벨 변경) → 보관. 호출·오류는 시간이 지나도 유지
- 단위/계약 **155개** 통과. 신규 `tests/status-policy.test.ts` 4개:
  - 사다리 경계(1·5·29·31분, 4시간, 대기 5·60분 설정, 호출·오류·보관)
  - 대기 자세와 할 일 그룹(재계산 전 원시 상태 포함, 40분 지난 원시 work는 쉬는 중)
  - 일정 문구와 순서 검증
  - 서비스 설정 범위(5–240, 퇴근보다 짧음), 거부되면 저장 안 함, 저장소 상태가 설정을 따름
  - 기존 테스트 3개는 새 규칙으로 갱신(20분 지난 work는 이제 대기 중, counts에 standby, 할 일 순서에 대기 중)
- Playwright: 신규 1개(책상 이름표와 명단 '대기 중' 그룹, 대기 자세, 설정 선택과 일정 문구, 라운지 '퇴근'). 설정 일정 문구 테스트 갱신
- 골든 문서: `STATUS-POLICY.md`(상태 정책서)와 `FEATURE-POLICY.md`(기능 정책서) 신설. 사무실 정책서 5절의 기능 항목을 옮기고 링크로 연결. 관측 규격 예시와 문서 지도 갱신

# 바닥 책상 모드 · 2026-10-06 (Issue #10)

- 단위/계약 **151개** 통과. 신규 테스트:
  - 바닥 배치: 한 줄 사무실과 같은 토폴로지, 구역 사이 깃발 간격 56
  - 바닥 기하: 장면이 책상 발에서 끝나고, 창이 도구 띠까지 담으며, 한 줄 사무실보다 낮다
- Playwright **44개** 통과. 신규: `#mini=floor`
  - 러그와 이름표 카드 0개, 깃발 수 = 구역 수, 깃발에 구역 이름, 명패에 이름
  - 책상 다리가 창 바닥에서 8px 이내, 말풍선이 도구 띠 아래
  - 바닥에서도 고정·가리기 동작
  - 보기 전환(사무실 줄 ↔ 바닥 책상), Esc 후 펫을 누르면 마지막 모습, 펫의 '바닥 책상 펼치기'
- Electron smoke 2회: floor 모드 창이 작업 영역 폭이고 하단에 맞닿으며, 한 줄 사무실보다 낮다. 캡처 `.local/native-floor.png`
- MCP smoke, TypeScript, formatter, build 통과.

# 동료 가리기와 펫 말풍선 · 2026-10-06

- 단위/계약 **125개** 통과. 신규 `tests/veil.test.ts` 4개:
  - 다음 공개 대화까지 가림(이전 소식·상태 문구는 무시, 페르소나 멤버 대화 포함)
  - 장면·펫에서 빠지고 목록에는 남음
  - 확인 요청 동료는 가리지 않음, 보조는 부모를 따르고 보조의 오류는 부모까지 다시 보임
  - 펫 말풍선 선택(2분 신선도·미확인·bootstrap/접음/진행 소식 제외·가린 동료 제외·최신 우선)
- 기존 대표 우선순위 테스트는 오래된 소식으로 바꿨다. 방금 온 소식이 펫을 바꾸는 것은 의도된 새 규칙이다.
- Playwright **35개** 통과. 신규 2개:
  - 큰 사무실: 눈 버튼과 즉시 설명 → 가린 동료 사라짐 → 부르는 동료는 가려지지 않음 → 하단 '가린 동료'에서 모두 다시 보기
  - 책상 줄: 가리기 → '가림 n'으로 복귀
  - 접힌 펫: RPC를 가로채 방금 온 결과를 주면 그 동료로 바뀌고 말풍선, 접기 후 원래대로
- Electron smoke 2회, MCP smoke, TypeScript·formatter·build 통과. 펫 창은 펼친 말풍선이 들어가도록 200×350으로 커졌다(투명 부분은 클릭 통과).
- 후속 보강:
  - Codex 리뷰 반영: 펫이 깨어난 소식 그대로 말함(`stationSpeech` focus), 동료 안에서도 도착 시각 기준으로 최신 소식 선택
  - 펫 이름표와 마우스를 올리면 나오는 정보(이름·상태·프로젝트·브랜치·미확인 수)
  - 말풍선 펼치기 탭(공통). "처음 도착/열어봄/읽음" 글자는 화면에서 빼고 미확인 점·흐린 테두리로 표시
  - 단위 126개, UI 35개(+실데이터 1개 CI 스킵) 통과. 펼치기 탭만큼 말풍선이 높아져서, 책상 줄의 말풍선 위 여유를 16px 늘렸다(도구 띠와 겹치지 않음을 UI 테스트로 확인)
- 독립 세션 리뷰 반영 (3ba080e 대상):
  - M1(깨운 소식과 다른 말풍선): 81c3e87에서 수정. 접으면 원래 펫으로 돌아오는 테스트 추가
  - M2: 예약·내부 실행, 보조, background 소식으로는 가림이 풀리지 않게
  - 해제 조건을 다음 대화(새 요청·최종 응답·확인 요청/오류)로 좁힘. 진행 메모 제외
  - 사무실로 데려오면 가림 해제
  - 부르는 동료에게는 눈 버튼 없음. '모두 다시 보기'는 가림 시각이 있는 모든 세션 대상
  - 펫: 확인 요청 우선, 열어본 소식 제외
  - 움직임 줄이기가 말하는 펫 애니메이션까지 멈춤
  - 펫 위치를 발밑 지점으로 저장(v2, 예전 형식 자동 변환), 펫 도구가 말풍선 위로
  - 가리기는 서비스 `veil` 요청: 한 트랜잭션, 서비스 시각, snapshot 1회
  - 가린 동료는 J/K와 명단 스포트라이트에서 제외. 툴팁 겹침과 aria 연결, README 문장 정리
- 이후 검증: 단위 **131개**(store veil 원자성, 가림 규칙, 펫 우선순위, desk-pet.json 변환), UI 35개, Electron smoke 2회, MCP 통과
- 말풍선 원문과 가로 확장:
  - 원인: 말풍선이 마크다운 기호를 모두 지운 요약본을 보여줘서 `9/28~10/2`의 물결이 사라졌다
  - 수정: snapshot이 말하는 메시지를 함께 싣고, 말풍선은 원문을 인라인 스타일로 그린다. 한 글자 `~`는 그대로 둔다. 소식 요약은 바꾸지 않아 버전 변경으로 재알림이 생기지 않는다
  - 펼치거나 펫에 마우스를 올리면 옆으로도 넓어진다. 펫 창 폭 300, 책상 줄 양끝 여백 48
  - 검증: 단위 133개, UI 36개(물결·굵게·코드·가로 확장), Electron smoke, MCP 통과
- 말풍선 종류별 모양과 고정 버튼:
  - `stationSpeech().tone`: 내 요청 / 생각 / 진행 / 최종 응답 / 응답 필요 / 확인 필요 / 그 밖. 종류마다 다른 CSS 모양과 아이콘을 쓴다. 생각은 구름 꼬리, 진행은 타이핑 점
  - 공통 `PinButton`: 큰 사무실·책상 줄의 눈 버튼 아래. `pinned` 토글, 고정되면 늘 보임. 책상 줄 이름표에도 핀 표시
  - 검증: 단위 134개(종류 판단), UI 38개(6종 모양·생각 꼬리·타이핑 점, 고정/해제와 설명), Electron smoke, MCP 통과

# 데스크 펫·책상 줄과 코어 공유 · 2026-10-06

- 단위/계약 **121개** 통과. 신규 테스트:
  - `tests/office-model.test.ts`: 큰 사무실과 같은 투영·좌석 순서, 명단과 같은 할 일 그룹, 펫 대표 우선순위, 보조 동료의 background 오류가 펫을 부름, 페르소나 멤버 → 자리 주인, 개인정보 라벨
  - `tests/office-row.test.ts`: 큰 사무실과 같은 구역·책상·좌석 토폴로지, 긴 책상과 구역 겹침 없음, 보조 책상이 긴 책상을 끊지 않음, 말풍선 판단(소식 우선·3시간 만료·소식이 있으면 진행 문장 숨김)
  - `tests/dock-geometry.test.ts`: 줄 bounds, 펫 기본·저장 위치, 화면 밖 복귀, 축척 clamp
  - 기존 `office-layout` 6개는 토폴로지 분리 후에도 그대로 통과
- Playwright **33개** 통과. 신규: 900px 폭에서 책상 164px 유지·오른쪽 화살표로 넘김·←로 복귀·도구 띠가 말풍선 위. 미니 테스트를 교체했다: 헤더 → 펫(기다려요) → 6개 책상이 같은 높이 한 줄, 여러 구역·공동 책상·말풍선·소식 표시, 전체 폭·하단 맞닿음 → Esc/접기 → 캐릭터 클릭 시 큰 사무실 상세 → `#mini=row` 직접 열기. 큰 사무실의 기존 시나리오는 말풍선/보조 책상 컴포넌트를 분리한 뒤에도 변경 없이 통과했다.
- Electron smoke: 펫 창(작은 크기·항상 위) → 펼친 뒤 창 x·폭이 작업 영역과 같고 하단에 맞닿음 → 접으면 원래 자리 → 큰 사무실 복귀, 렌더러 격리. 임시 `--user-data-dir`로 실행해 이미 떠 있는 Agent Office의 단일 인스턴스 잠금과 분리했다. 9회 중 첫 1회가 실패했는데 출력이 잘려 원인을 확인하지 못했다. 이후 8회는 연속 통과했다.
- TypeScript·formatter·production build, MCP smoke 통과. 문서 이미지 [데스크 펫](../images/desk-pet.png)과 [책상 줄](../images/desk-row.png)은 합성 데모 기록만 사용했다.
- 리뷰 반영(독립 세션 + Codex):
  - 보조 동료의 확인 요청이 펫·카운트에서 빠지던 문제
  - 같은 모드로 다시 띄울 때 클릭 통과 캐시가 남던 문제
  - 책상 칸의 투명한 부분이 클릭을 가로채던 문제
  - 창 모드 기준을 main으로 일원화, 로드 직후 모드 재전송
  - 연결 오류 표시, 드래그 중 재배치 건너뜀, 창 생성 시 `show:false`, 미확인 소식 인덱스를 1회만 계산
- 자동화로 확인하지 못한 것: 실제 마우스 드래그 이동, OS 수준 클릭 통과(forward), 다중 디스플레이 전환. 수동 확인 대상이다.

# UX 재설계(할 일 흐름) · 2026-10-05

- 단위/계약 **107개** 통과(신규 `tests/triage.test.ts` 6개: 돌아온 시점으로 고정한 요약 구간, 할 일 그룹 순서, 진행/읽음/보조·단계 불명 응답 제외, 페르소나 실행의 미해결 질문 승격, 관측된 작업 시작 기반 경과 시간, 자리 비운 사이 요약의 bootstrap/읽음/이전 수신 제외).
- Playwright **32개** 통과(신규 `tests/ui/ux.spec.ts` 9개: 한글 입력 상태의 물리 키 단축키와 입력칸 Esc, 공간 단축키 재적용 방지, 할 일 명단·숫자 이동, 지금 카드의 재개/읽음, 팔레트의 동료·명령 실행과 순위, J/K/R·도움말·입력 중 무시와 읽음 후 커서 고정, 패널 탭, 스포트라이트 시 가구 좌표 불변, `page.clock`으로 자리 비운 사이 요약).
- 1280×720에서 대화 영역 240px 계약을 지키도록 지금 카드·헤더·하단 버튼의 짧은 창 모드 추가. 390px overflow 없음.
- TypeScript·formatter·production build, Electron smoke(3종·미니·IPC·격리), MCP smoke(4개 읽기 도구) 통과.
- 독립 리뷰 반영: 요약 구간 고정·0건 자동 해제, 페르소나 실행 전체 기준의 지금 카드/R, R은 확인 요청 제외, `e.code` 기반 단축키, 공간 요청 1회 적용, 명단과 같은 J/K 그룹 내 순서, 팔레트 로딩 정리, 동료 전환 시 펼침 초기화, 미니/로딩 중 ⌘K 무시, 패널 전환을 버튼 그룹으로. 기존 Modal 포커스 재설정·입력 중 Esc 패널 닫힘도 수정.
- 실제 로컬 기록에서 미확인 최종 응답이 많은 경우 모든 동료가 ‘확인할 결과’로 묶이고, 요약 숫자는 겹치는 사실(일하는 중 포함)로 표시되는 것을 확인.

# 사용량·비용·실행 위치·연출 검증 · 2026-10-05

- 단위/계약 109개 통과. 구독 창의 기간/미관측/복수 bucket, lazy 조회·동시 요청 결합·실패 캐시, probe handshake/timeout, streaming/partial/restart 비용 중복, native Codex 우선, literal workdir/cd·Git worktree·detached HEAD·장식 상태 검증.
- 합성 UI 25개 시나리오 확인: 전체 실행에서 합성 24개 통과 후 기존 요청 도착 테스트의 제한 시간을 12초 연출+5초 UI tick에 맞춰 수정해 재실행 통과. 새 3개 시나리오는 quota dock/개인정보/390px, 서류·최신 요청·집중, 비용과 실제 worktree 상세를 검증. 다른 worktree가 쓰는 5173을 보존하고 독립 5181에서 실행했다.
- 실제 연결 테스트는 별도 포트의 Origin 차단 때문에 해당 화면 부분이 실패했다. 보안 허용 목록을 느슨하게 하지 않고 production 4319에서 별도 검증: Claude/Codex/OpenClaw 연결, 실제 사용량 패널 3개 공급자/3개 한도 창, 브라우저 오류 0. 당시 관측 세션 236개 중 비용 표본 76개, 검증된 실행 위치 123개. 시간에 따라 변하는 표본 수다.
- Claude OAuth 실제 5시간/주간, Codex 앱 bundled CLI 실제 주간 한도 읽기 성공. PATH npm launcher의 바이너리 누락 발견 후 설치 앱 CLI 우선 사용. 계정이 제공하지 않은 창은 생성하지 않음.
- build/typecheck/formatter, Electron 3종/미니/IPC/격리, MCP 읽기 4개/검색/인수인계/stale revision 거부 통과. 독립 diff 리뷰의 streaming revision·최신 요청 선택 지적 수정 및 재리뷰에서 추가 중·고위험 이슈 없음.
- production 4319 재시작, Tailnet HTTPS는 IP 지정+정상 TLS로 200 확인. 일반 DNS 경로는 별도 성공 주장하지 않음. 실제 캡처/로그는 .local에만 보존. 새로운 worktree는 만들지 않았고 다른 작업의 5173 서버는 보존한다.

# 퇴근·보관 설정과 보조 자리 수명 · 2026-10-05

- 단위/계약 101개 통과. 기간 경계·자동 보관 끄기·핀/수동 보관 우선순위·잘못된 설정 조합의 API 거부·저장 재개 검증.
- 보조 응답 직후 유지 → 도구/폴링에는 유지 → 부모 새 요청에서 접힘 → 상세 결과 계속 접근. 중첩 부모·미수집 부모·메인 대기·진행 중/확인 필요 예외·새 보조 요청 재참여를 검증.
- 220개 도구 이벤트 이후에도 부모의 taskStartedAt을 보존하며 fragment merge/compact snapshot/재수집에서 경계가 회귀하지 않음.
- Playwright 전체 실행 22개 통과 후 새 설정 테스트의 native option matcher를 toHaveJSProperty(disabled,true)로 정정하고 해당 1개 재실행 통과. 실제 옵션의 disabled 속성은 처음부터 정상. 합계 23개 시나리오 확인.
- 설정의 일 단위 선택·보관 끄기·복귀 시 요약·대기 역전 방지·390px overflow 없음. 합성 캡처는 .local/office-settings-lifecycle.png.
- TypeScript 포함 production build, formatter, Electron(IPC/미니/격리) 및 MCP(4개 읽기 도구/검색/인수인계) smoke 통과. 변경 diff 읽기 리뷰에서 새 중·고위험 회귀 없음.

# 동료 투영·소식 열람·에셋 확장 검증 · 2026-10-05

- 단위/계약 테스트 **96개**, Playwright **21개**, TypeScript 포함 production build, formatter 통과.
- Electron smoke: 3종 세션·미니 모드·IPC 영속성·renderer isolation 통과. MCP smoke: 읽기 도구 4개·검색·인수인계·오래된 revision 거절 통과.
- 추가 회귀: 최신 진행 우선, X 이후 과거 말풍선 재생 방지, version별 열람/읽음/접기, 재시작 복원, OpenClaw 페르소나 대표 교체와 안정 좌석, SQLite optional cron 메타데이터, cross-persona key 관계, 최신 fragment의 메타데이터 누락, 일반 guardian 이름과 내부 origin 구분.
- UI: 페르소나 실행 선택이 실제 세션 상세로 연결되고 한 자리만 강조됨. 내부 실행은 접힌 기록에서 접근. 라운지 침대/펫 에셋·프로젝트 이름표, 390px 화면 overflow 없음. 작업 중 표식과 휴식 구분, 명시적 열람 배지 확인.
- 합성 데모 캡처를 docs/images에 갱신. 실제 화면은 .local에만 보관. 실서버 확인 당시 canonical 234개 → 표시 동료 37명, 접힌 보조 82개. OpenClaw 120개 실행 → 페르소나 5명. 수집 제한/시간에 따라 변하는 관측값이며 제품 상수 아님.
- 로컬 production preview 4319의 화면/API 200, 세 공급자 연결, 실제 화면 JS 오류 0. Tailscale Serve HTTPS/API는 노드 IP를 지정하고 정상 인증서 검증을 유지한 요청으로 200 확인. 이 컴퓨터의 일반 DNS 조회는 ENOTFOUND여서 기본 DNS 경로의 외부 접속 성공으로 주장하지 않음. OS DNS 설정은 변경하지 않음.
- 범위 한정 독립 읽기 리뷰에서 추가 고위험 회귀 없음. 내부 링크 116개 확인. 색상/소품 편집 및 영구 꾸미기 저장 UI는 아직 범위 밖이며 확장 계약만 구현.

# 첫 PR 검증 · 2026-10-05

[PR #1](https://github.com/kys42/agent-branch-office/pull/1), 첫 구현 커밋 `1300bff` 기준으로 로컬 단위 88개·UI 18개·전체 빌드·포맷·MCP·Electron smoke가 통과했다. GitHub Actions의 Node 24 / Ubuntu에서도 포맷·단위·빌드·MCP·UI 검증을 통과했다. UI의 실제 로컬 기록 연결 1개는 CI에서 제외하며 나머지는 합성 fixture를 사용한다.

독립 읽기 전용 리뷰에서 identity/continuation, phase/receipt, renderer/HTTP 경계, CI 이식성, 새 프로젝트 맥락·세션 분석 문서를 확인했고 차단 이슈는 발견되지 않았다. 개인 실기록과 캡처는 Git에서 제외하고 데모 이미지로 갱신했다. 이후 문서·이미지 보완 커밋의 CI는 PR 체크를 기준으로 확인한다.

---

# 대화 분류·중요 소식 검증 · 2026-10-05

- `npm test`: **88/88 통과**. 공통 대화 분류, 서로 다른 phase의 같은 문장 보존, Claude/Codex/OpenClaw 완료/진행 근거 매핑, 중요 소식 숫자, 기존 phase 없는 소식의 읽음/접기 보존, 스트리밍 최종 전환, 버전 경합, observed-only cursor의 재분류 시 과거 소식 재생성 방지 포함.
- `npm run test:ui`: **18/18 통과**. 실제 3종 연결을 포함한 기존 16개 + 대화 종류 전환/확장 보존/도구 기본 숨김/실시간 필터 유지, 진행 20개를 제외한 최종+질문 2건 배지/분류별 일괄 읽음/읽은 기록 재표시 검증. 스크롤 배치·보관 발췌 보완 뒤 전체 재실행 통과. 마지막 필터 위치 조정 후 관련 4개 시나리오 재검증 통과.
- 현재 수집 구간 밖 최종 응답은 저장된 소식에서 보완하되 보관된 발췌·원문 일부 라벨을 표시. 원본 이벤트가 돌아오면 중복 없이 전체 원문을 우선하는 회귀 테스트 통과.
- 1280×720에서 PR 카드가 있는 업무 카드의 대화 스크롤 영역이 240px 이상이고 필터가 화면에 보이는지 검증. 390px 모바일 가로 넘침 없음.
- 타입 검사·웹/Electron/MCP 빌드 통과. native 3종/미니/IPC persistence/isolation, MCP 4개 read-only 도구/search/handoff 계약 통과. macOS arm64 패키지 갱신.
- 실제 preview에 반영. 확인 시 전체 소식 기록과 별개로 중요 미확인 배지는 21~22건(새 실제 응답에 따라 변동), 3종 235세션 연결. 기존 미확인 124건을 자동 읽음/삭제로 줄인 것이 아니라 공통 중요 소식 selector로 표시 범위를 줄였다. 동일 시각/본문인 기존 기록의 receipt 변경 0건. 실제 과거 receipt는 모두 미확인이어서 읽음/접기 이관 증거는 합성 store 재시작 테스트가 보완한다.
- 분류 보완 초기에 observed-only 과거 메시지가 전체 기록에 다시 나타나는 경로를 확인해 cursor 버전 전환 회귀 테스트를 추가했다. 수정 후 과거 관측만 있던 메시지의 분류 변경으로 새 소식을 만들지 않는다. 완료 여부 불명 응답은 중요 배지에 포함하지 않는다.
- 골든 정책 v3와 공통 관측 규격 갱신. 원본 미지원 단계는 기타 응답으로 보존하고 최종 응답을 추측하지 않음. `error` kind의 원본 매핑은 기존과 같이 예약 상태이며 일반 도구 오류를 최종 실패 알림으로 바꾸지 않는다.

---

# 동적 가구·브랜치 표시 검증 · 2026-10-04

최신 실행 코드 기준. 아래 이력과 구분한다.

- `npm test`: **81/81 통과**. 기존 수집/정체성/소식 계약 + 희소 좌석 토큰, 활동 갱신 배치 안정성, 1/7/24/120개 주 세션과 5개 보조 세션의 구역 겹침·누락 검사, 실제 Git named/detached/unborn fixture, 기록/현재 Git 우선순위와 커밋 수집 회귀.
- `npm run test:ui`: **16/16 통과**. 18개 주 세션 + 보조 4개를 모두 화면 내부에 배치, 프로젝트 구역/책상/의자 DOM 확인, 폴링 순서 변경과 상세창 개방 시 가구 좌표 유지, 확대→전체 보기, 390px 모바일 가로 넘침 없음. 기존 소식/대화/검색/미니/개인화/실제 3종 수집 테스트 포함.
- `npm run build`: 타입 검사, 웹·Electron·MCP 번들 통과.
- `npm run test:desktop`: 3 provider, mini, IPC persistence, renderer isolation 통과.
- `npm run test:mcp`: 4 read-only tools, search/handoff, stale revision 거부 통과.
- `node scripts/package.mjs`: macOS arm64 패키지 갱신. 기존 optional `.icon` 경고만 있음.
- preview 재시작 후 실제 RPC: 총 235개 기록, Claude 4 / Codex 111 / OpenClaw 120 모두 connected. 당시 사무실 주 세션 7개 + 보조 3개가 메인 화면 하나에 표시됨. 시간 경과·실제 활동에 따라 현재 인원은 달라진다.
- TaskDeck 2f06/836c worktree는 실제 detached HEAD이며 원본 branch=null, gitCommit=7b880ba…와 현재 HEAD가 일치. 화면 `HEAD · 7b880ba` 확인. 이름이 있는 다른 작업은 원본 main 표시. 원본과 Git checkout은 변경하지 않음.
- 로컬 4319 실제 브라우저 확인, Tailscale HTTPS 4319 HTTP 200. 실제 대화가 포함된 브라우저 캡처는 로컬 `.local/pr-private-screenshots/office-dynamic-v2.png`에만 보관. 18+4 밀도 fixture는 `.local/dynamic-office-dense.png`.
- 전체 보기는 모든 동료가 보이는 것을 우선하므로 인원이 많을수록 이름/말풍선이 작아진다. 확대와 명단/오른쪽 상세를 함께 제공한다. 미니 창은 실제 주 동료 최대 6개이며 메인 제한과 다르다.

---

# 수집 모듈 재사용 검증 · 2026-10-04

- `npm test`: **75/75 통과**. 기존 48개 + Orca 원본 origin suite 17개 + ingestion conformance 10개.
- `npm run typecheck`, `npm run build`, 최종 backend `npm run build:desktop`: 통과.
- `npm run test:desktop`: 3 provider fixture, mini, IPC persistence, renderer isolation 통과.
- `npm run test:mcp`: 4 read-only tools, search, handoff, stale revision 거부 통과.
- `node scripts/package.mjs`: macOS arm64 패키지 갱신. 기존 optional .icon 형식 경고 외 실패 없음.
- 원본 DB는 read-only backup으로 임시 복제한 뒤 새 수집기로 replay. Claude 4 / Codex 111 / OpenClaw 120, 모두 connected. 현재 대화는 source 3개 → canonical 1개, 기존 seat 2 유지, 문제의 continuation ghost 0개. 두 번째 refresh에서 notice 수 증가 없음(75 → 75). 당시 실제 읽음/닫음 receipt는 0개였으므로 receipt 이관 증거는 합성 회귀 테스트에 한정한다.
- 실행 중 preview를 새 backend로 재시작 후 실제 RPC에서도 같은 source 3 → 1, seat 2, ghost 0과 세 플랫폼 연결 정상 확인. 로컬/Tailscale HTTPS 페이지 모두 HTTP 200.
- UI 레이아웃 변경은 없어서 이번에는 전체 UI 15개를 재실행하지 않았다. 이전 UI 결과는 아래 과거 기록이며 이번 native IPC/snapshot 검증과 구분한다.
- 초기 대형 header 복구 테스트에서 공유 FileHandle을 Node stream iterator가 닫는 EBADF를 발견. bounded async byte generator를 주입해 수정했고 해당 재현 포함 전체 테스트가 통과했다.
- 외부 모듈 원본, 커밋, 라이선스, 실제 도입/이식/제외 범위: [수집 레퍼런스 감사](../research/INGESTION-REFERENCE-AUDIT.md).

---

# 로컬 검증 기록 · 2026-10-04

대상: Agent Office 0.1.0, Apple Silicon macOS, Electron 44.5.1. 로컬 실행 산출물 검증이며 서명·공증된 외부 배포 검증은 아니다.

| 검증 | 결과 |
|---|---|
| 단위·회귀 테스트 | 31개 통과 |
| Playwright 화면 테스트 | 10개 시나리오 통과 |
| TypeScript / 프로덕션 빌드 | 통과 |
| 네이티브 Electron | 3종 fixture 수집, IPC 저장, 미니 창 복귀, renderer 격리 통과 |
| MCP stdio | 읽기 도구 4개, 검색, 인수인계, 오래된 revision 거부 통과 |
| 패키징된 .app 실연결 | Claude 3 / Codex 120 / OpenClaw 120, 총 243개. 세 공급자 connected |
| 의존성 감사 | npm audit 취약점 0개 |
| Tailscale 미리보기 | HTTPS 4319 응답 200, 같은 origin의 RPC 및 3종 실제 세션 연결 확인 |

세션 수는 2026-10-04 후속 핵심 UX 검증 관측값이며 실행 중 바뀔 수 있다. OpenClaw는 최근 120개 한도다. 패키지 시작부터 첫 수집 완료까지 이번 측정은 4.6초였다. 이후 변경분을 캐시하고 5초 간격으로 확인한다. 최초 UI에는 저장된 세션이 먼저 표시될 수 있다.

## 조용한 실행 (`AGENT_OFFICE_QUIET=1`)

데스크톱 스모크는 기본으로 조용한 실행이다(`scripts/quiet-smoke.mjs`). 사람이 일하는 옆에서 돌므로 앱 창이 **사람에게 보이거나 방해가 되면 안 된다**. `desktop/quiet.ts` `quietStart`가 한 곳에서 처리한다:

- `browser-window-created`로 앱이 만드는 **모든 창**(큰 사무실·카드·팝업·설정·펫/책상 줄)을 만들자마자 투명(`setOpacity(0)`)·클릭 통과(`setIgnoreMouseEvents(true)`)로 만들고, 앱이 나중에 투명도·마우스 설정을 바꿔도 되돌리지 못하게 막는다. `show()`는 늘 `showInactive()`, `focus()`·`moveTop()`·`app.focus()`는 아무 일도 하지 않는다. macOS에서는 Dock·앱 전환기에도 나오지 않는다.
- 그 밖은 실제와 같다: 창은 보이는 상태(`isVisible()`)·자리·크기를 갖고, 층(`setAlwaysOnTop`·레벨·모든 Space)도 실제로 바뀐다. 그래서 '맨 위 고정' 같은 층을 `isAlwaysOnTop()`으로 검사할 수 있고, 보이지 않고 클릭이 통과하는 창이라 맨 위에 떠도 사람의 작업을 가리지 않는다.
- 페이지는 계속 그려지므로 `webContents.capturePage()`와 Playwright 스크린샷이 동작한다(`npm run test:desktop`이 투명도 0과 `capturePage`를 확인한다).
- 조용한 실행이 검사하지 못하는 것은 OS 포커스(어느 창이 키보드를 가졌는지, `document.hasFocus()`)뿐이다. 그 단계는 화면이 비어 있을 때 `AGENT_OFFICE_FOCUS_TESTS=1`이나 CI에서만 돈다(`npm run test:cards` 전체가 그렇다).

## 화면 확인

- 1440×970: 사무실·좌석·명단·하단 상태를 확인.
- 390×844: 가로 넘침 없음.
- 840×218: 투명 미니 창, 6개 책상, 원래 사무실로 복귀.
- 이름 편집, 메모 저장, 검색, 도구 필터, 내용 숨기기, 수집 중지, 움직임 줄이기, 인수인계 미리보기 검증.
- 문서 이미지에는 합성 데모 기록만 사용했다. [사무실](../images/ko/office.png), [업무 카드](../images/ko/detail.png), [데스크 펫](../images/ko/desk-pet.png), [대기 라운지](../images/ko/lounge.png). 2026-10-07부터 `scripts/screenshots.mjs`가 `docs/images/{en,ko}/`에 언어별로 생성한다.

## 독립 리뷰에서 보강한 부분

1. OpenClaw transcript 재작성 시 seq가 유지되어도 rewrite watermark로 캐시 무효화.
2. 손상된 세션 메타데이터 한 건이 다른 세션 수집을 중단하지 않도록 격리.
3. 미니 창에서 큰 창으로 복귀하면 미니 창을 숨기고, 창 재생성 시 로드 후 선택 전달.

## 핵심 UX 후속 검증

- 좌석: 정렬·필터·고정·새 세션 유입·저장소 재시작으로 기존 번호 유지. 같은 프로젝트 빈 자리 우선.
- 생애주기: 기본 4시간 대기 / 7일 보관, 고정·복귀·설정 변경 검증. 수동 열람은 원본 활동 시각을 바꾸지 않음.
- 이름: Codex native name 우선순위와 Claude custom-title / index fixture 검증. 현재 채팅은 에이전트 사무실로 확인.
- 대화: 사용자/에이전트 분리, 독립 더 보기, 새 이벤트 수신, 상세 재조회 실패 시 tail 병합, 미저장 메모 유지, 최신 대화로 스크롤 검증.
- GitHub 카드: 허용 URL·실제 href·외부 열기 격리 검증. 공개 Codex 이슈 읽기로 실제 제목 및 closed 상태 조회 확인. 데모 예시 링크는 별도 표시.
- 단위 31개 통과. UI 10개 중 신규 회귀의 mock 참조 공유 오류를 고쳐 해당 테스트 재실행 통과, 스크롤 보강 후 관련 2개 재실행 통과.
- 네이티브 3종 fixture / IPC / 미니 창 / renderer 격리 및 읽기 MCP 계약 통과. 최신 패키지 실수집 243개 확인.

## 재현

```bash
npm test
npm run test:ui
npm run build
npm run test:desktop
npm run test:mcp
npm run package
node scripts/package-smoke.mjs
npm audit
```

`package-smoke.mjs`와 실제 연결 UI 테스트는 이 Mac의 기록을 읽는다. 나머지 핵심 테스트는 임시 합성 fixture를 사용한다. CI 설정은 추가했지만 아직 원격 저장소에서 실행하지 않았다.

## 남아 있는 범위

2026-10-04 후속 실사용 수정: 파생 Codex rollout에 포함된 부모 metadata 때문에 세션 ID가 충돌하고 오래된 중복이 최신 기록을 덮어쓰던 문제를 수정했다. 파일 UUID/명시적 ID를 정본으로 유지하고 최신 updatedAt을 가진 중복을 선택한다. 현재 작업 세션이 고정 좌석에서 표시되며 `일하는 중`으로 갱신됨을 실제 API와 브라우저에서 확인했다. 독립 리뷰에서도 추가 중·고위험 문제 없음.

서명·공증·자동 업데이트, Windows/Linux 패키지, 장시간 메모리/전력 측정, 공식 hook 기반 실제 승인·프로세스 제어, 모델 요약·의미 검색·예약 회고는 별도 검증과 구현이 필요하다. 패턴 기반 비밀값 가리기는 모든 비밀정보 제거를 보장하지 않는다. 프로젝트 제외는 조회 정책이며 원본/저장 데이터 삭제가 아니다.

최종 미리보기 재시작 후 기존 사무실 좌석 번호 보존을 API로 확인했다. 현재 채팅 이름 에이전트 사무실 / 작업 중 / 기존 좌석 2 유지. 로컬 4319와 Tailscale HTTPS는 최신 빌드로 제공한다.

진행 설명 후속 개선: 단위 38개 통과(신규 7개), UI 11개 시나리오 검증. 신규 UI mock에 설정 저장 동작을 추가하고 다중 노출된 문구 선택자를 대화 영역으로 한정한 뒤 관련 2개 재실행 통과. 공개 메시지 우선, 연속 도구 호출 후 유지, 새 턴 분리, 오래된 설명 라벨, 내부 분석 제외, 개인정보 모드 확인. 사무실·상세 스크린샷 갱신, 독립 리뷰에서 추가 고위험 문제 없음.

최종 실제 연결: 243개 세션에 activity 생성 확인. 현재 Codex 채팅의 방금 사용자용 진행 메시지가 주 설명으로, exec가 보조 도구로 표시되며 기존 좌석 2 유지. 브라우저에서도 진행 설명 카드 확인. 로컬/Tailscale 최신 빌드 및 macOS 패키지 갱신.


## 2026-10-04 — 공통 관측 v1 / 공간과 소식

이전 파일 UUID 우선 방침은 폐기하고 native 대화 소유 메타데이터로 교체했다. continuation은 한 대화로 합치고 실제 fork/subagent는 독립 관계로 보존한다. 현재 대화의 두 continuation ID가 독립 세션 목록에 없고 원래 제목 `에이전트 사무실`, 기존 좌석 2, 실제 보조 동료 1개가 연결됨을 재시작한 API에서 확인했다.

- 단위 48/48: 3종 어댑터, continuation/분기/상속 이력, ambient wrapper 제외, 같은 입력의 공통 상태, unknown branch/worktree 구분, 순환·누락 부모, SQLite 소식 bootstrap·스트리밍 버전·read/dismiss·재시작, 실제 Git worktree의 공통 저장소 키.
- UI 15/15: 기존 11개 시나리오 + 도킹 영역 분리·배경 동료 클릭·모바일 쌓기, 말풍선 접기와 미확인 보존, 공동/보조 책상과 부모 이동, 새 요청 효과의 bootstrap/폴링 중복 방지. 최종 소식 탭 스크롤과 버튼 스타일 수정 후 관련 3개 재실행 통과.
- 타입/프로덕션 빌드 성공. Electron 3종 fixture, 소식 read/dismiss IPC, 미니 창, 렌더러 격리 통과. 읽기 전용 MCP 4개 계약 통과.
- 실제 연결: Claude 4, Codex 111, OpenClaw 120개 기록. 원본 소스를 읽기 전용으로 확인. 오염된 in-app-browser-context 제목 0, 확인한 continuation 가짜 ID 0.
- 로컬 4319 / Tailscale HTTPS 200, 최신 arm64 앱 패키지 생성. 시안 테마 갤러리는 보존.
- 독립 리뷰를 새로 실행한 것은 아님. 이번 별도 위임은 읽기 전용 세션 관계 조사 1건이며 본체가 구현·테스트·화면 검수했다.

구현 계약과 남은 후보는 GOLDEN-OFFICE-POLICY.md / OFFICE-OBSERVATION-PROTOCOL.md를 정본으로 본다.

최종 소식 탭에서는 반복 요약을 생략하고 하단 동작을 한 줄로 정리했다. 관련 공개 진행/편집·인수인계/소식 UI 3개를 추가 재실행해 통과했다. 실제 대화가 포함된 최종 화면은 로컬 `.local/pr-private-screenshots/office-policy-v1.png`에만 보관.
