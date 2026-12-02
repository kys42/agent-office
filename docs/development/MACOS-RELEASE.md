# macOS DMG 배포

개발용 **preview**와 **Developer ID 서명·Apple 공증** 경로를 분리한다. `package:dmg`는 서명·공증 경로이며, preview는 `package:preview` / `package:dmg:preview`로만 명시해서 실행한다. 내부 `package` 명령은 서명 모드가 없으면 실패한다. 서명/공증 실패 시 preview로 대체하지 않는다. 빌드는 사용자 세션이나 인증 파일을 포함하지 않는다. 자동 업데이트와 공개 게시는 별도 작업이다.

설치 앱은 사무실을 열 때 프로세스당 한 번 GitHub의 최신 정식 릴리스를 조회한다. `package.json` 버전을 올려 빌드하고 해당 설치 파일을 붙인 GitHub Release(태그 예: `v0.2.0`)를 정식으로 게시해야 이전 버전에 안내가 뜬다. 커밋·CI 산출물·초안·프리릴리스는 알림 대상이 아니다. 알림은 공식 릴리스 페이지를 열며 앱을 다운로드하거나 교체하지 않는다. ‘이 버전 건너뛰기’는 해당 기기의 프로필에 버전별로 기억한다. 이 기능이 없는 기존 설치본은 한 차례 수동 업데이트해야 한다. 설정 › 일반 › 업데이트의 ‘시작할 때 새 버전 확인’(기본 켬)을 끄면 조회 요청 자체를 보내지 않는다. 메인 프로세스가 수집기 환경설정을 먼저 읽고(아직 모르면 끈 것으로 취급) 그 뒤에만 요청한다.


## 로컬 생성과 설치

앱 아이콘 원본은 `public/icon.png`(투명 배경의 1024px PNG)다. 선택한 맥북 앞 미니 로봇 시안으로 교체했으며, 브라우저 favicon과 실행 중 Mac Dock도 같은 파일을 사용한다. 메뉴바의 흑백 template 심벌은 메뉴바용으로 유지한다. PNG를 변경하면 macOS에서 `npm run icon:mac`으로 16–1024px ICNS를 재생성해 `public/icon.icns`와 함께 커밋한다. 패키징은 커밋된 ICNS를 사용하며 Linux CI에서 Mac 변환 도구를 실행하지 않는다.

Node 24+와 macOS, 아래의 Developer ID 인증서·개인키·공증 프로필이 필요하다. 릴리스용 checkout에서 아래 명령을 실행한다. 전달할 최종 산출물은 커밋을 확정한 깨끗한 checkout에서 다시 생성한다. 릴리스 출력과 임시 볼륨에 각각 최소 3 GiB 여유가 없으면 사전 검사에서 중단한다. 서명 중 큰 파일을 다시 쓰므로 디스크 부족도 코드 서명 내부 오류로 나타날 수 있다.

```bash
npm ci
npm run package:dmg
npm run test:package
```

내부 디스크가 부족하면 **checkout 전체**를 여유 있는 볼륨에 두고 해당 빌드의 `TMPDIR`도 여유 있는 디렉터리로 지정한다. 산출물은 checkout 내부 `release/`에 있어야 하며, checkout 밖으로 향하는 링크는 공증 경로 검증에서 거부한다. 설치 smoke는 macOS의 외장 볼륨 안 image mount 거부를 피하려고 작은 mountpoint만 `/private/tmp`에 만들고, 대용량 앱 복사본과 프로필은 `TMPDIR`을 사용한다.

기본 아키텍처는 현재 Mac이다. `AGENT_OFFICE_ARCH=arm64` 또는 `x64`로 지정할 수 있다. 설치본 실행 검증은 해당 아키텍처의 Mac에서 수행한다. Intel은 별도 CI runner에서 패키징·실행한다.

`release/Agent-Branch-Office-<version>-macOS-<arch>-<sha7>.dmg`를 열고 `Agent Branch Office.app`을 Applications로 옮긴다. 기존 앱은 트레이 메뉴에서 종료하고 교체한다. 다운로드한 preview가 macOS에 막히면 출처를 확인한 뒤 시스템 설정 → 개인정보 보호 및 보안 → 그래도 열기를 사용한다. 설치 안내는 DMG의 `INSTALL.txt`에도 들어 있다.

앱과 함께 Applications 바로가기, 프로젝트 라이선스와 서드파티 고지가 포함된다. 앱 내부 `Contents/Resources/release.json`과 DMG 옆 JSON에 버전, 전체 source SHA, 작업 트리 변경 여부, 아키텍처, Electron 버전, 생성 시각, 채널, 서명·공증 상태를 기록한다. JSON에는 DMG 파일 크기와 SHA-256도 들어 있다.

```bash
cd release
shasum -a 256 -c SHA256SUMS-arm64.txt
```

체크섬은 파일 손상 확인용이며 배포자 인증을 대신하지 않는다. 앱 식별자는 `dev.kys.agentoffice`, 저장소는 `~/Library/Application Support/Agent Office/office.sqlite`를 유지한다. 빌드마다 기본 설정이나 DB를 초기화하지 않는다.

## GitHub Actions

워크플로: [macOS DMG Preview](../../.github/workflows/macos-dmg.yml).

- 일반 push/PR: 기존 Linux `Verify`가 format·unit·build·MCP·UI를 검사한다. macOS 패키징은 실행하지 않는다.
- 수동 실행: Actions에서 `macOS DMG Preview` → Run workflow → 검증할 ref와 `arm64`, `x64`, `both`를 선택한다.
- preview와 아래 **macOS Signed Release** 모두 수동 실행한다. 태그 생성만으로 서명을 시작하지 않는다.
- 두 경로 모두 Linux 품질 검사에 성공한 뒤 macOS job을 실행한다. arm64는 `macos-15`, x64는 `macos-15-intel`을 사용한다.
- 각 job은 최종 DMG를 mount → 앱을 임시 설치 경로로 복사 → 서명 검증 → 설치본 Electron 실행을 마친 뒤 DMG·JSON·체크섬을 30일 보관 artifact로 올린다.

이 파이프라인은 저장소 쓰기 권한이나 배포 비밀값을 요구하지 않는다. GitHub Release 공개 게시나 OTA 포인터 변경은 수행하지 않는다. 초기 내부 전달은 workflow artifact 또는 검증된 로컬 DMG를 사용한다.

## 설치본 검증과 복구

`npm run test:package`는 DMG hash와 설치본 메타데이터를 비교하고 `codesign --verify --deep --strict`를 실행한다. 임시 Claude·Codex·OpenClaw 합성 기록과 별도 앱 프로필·DB로 실행해 세 공급자 수집, 설정 저장, 언어 전환, 데스크 펫·책상 줄·바닥 책상, renderer 격리를 확인한다. 기본 로컬 quiet 실행은 사용자 작업을 방해하지 않으며 실제 OS 포커스/Dock 검사와 별도 카드 창 focus smoke는 생략한다. 화면을 사용하지 않는 전용 검수 환경에서 `AGENT_OFFICE_FOCUS_TESTS=1 npm run test:package` 또는 CI로 실행하면 macOS Dock 유지와 팝업 키보드 입력도 검사한다. 설정 창은 DOM 렌더링과 native 표시가 다른 시점임을 고려해 실제 표시를 확인한 뒤 blur 검사를 수행한다. 개발 Electron이나 브라우저 결과만으로 DMG 검증을 대신하지 않는다.

사용자 설치 뒤 첫 실행에서는 전체 사무실·트레이·펫 모드와 기존 세션 수집을 확인한다. 인터넷 다운로드의 Gatekeeper 검수와 Intel 검수는 해당 전달 경로 및 기기에서 별도로 확인한다. 테스트가 합성 DB에서 통과했다는 근거를 실제 개인 DB 업그레이드 검증으로 확대하지 않는다.

교체 전에 기존 앱과 종료된 앱의 데이터 폴더를 백업한다. 문제가 생기면 앱을 종료하고 이전 검증 앱으로 교체한다. DB 스키마가 달라지는 릴리스는 호환성을 먼저 확인하고 필요할 때 백업을 복원한다. 앱을 다운그레이드하며 DB를 자동 삭제하지 않는다.

## 정식 서명과 공증

앱 식별자는 `dev.kys.agentoffice`를 계속 사용한다. 같은 Apple Developer Team으로 서명하며, 인증서를 갱신할 때 Team ID를 바꾸지 않는다. `Developer ID Application` 인증서와 개인키가 필요하다. App Store용 Apple Distribution 인증서는 사용하지 않는다.

```bash
export AGENT_OFFICE_SIGNING=developer-id
export AGENT_OFFICE_SIGN_IDENTITY='Developer ID Application: YOUR NAME (TEAMID1234)'
export AGENT_OFFICE_TEAM_ID=TEAMID1234
# 이미 키체인에 등록한 notarytool 프로필 이름. 비밀번호를 셸 기록에 쓰지 않는다.
export AGENT_OFFICE_NOTARY_PROFILE=agent-office
npm ci
npm run package:dmg
npm run test:package
```

`npm run release:mac -- app`을 실행하면 로컬 진단용 **서명 완료·미공증 앱**을 만들 수 있다. `package:dmg`의 정식 모드는 깨끗한 커밋, 공증 프로필, 앱 서명 검증을 요구한다. 인증/네트워크 오류나 Apple 심사 거절을 성공으로 취급하지 않는다. 공증 대기에는 제출당 20분 제한이 있다. 시간 초과 뒤에는 아래 receipt 재개 절차를 사용한다.

순서는 **패키징 → 실행 파일 UUID 부여 → hardened runtime 서명 → 앱 ZIP 공증 → 앱 ticket staple/검증 → Gatekeeper 검사 → DMG 생성/서명 → DMG 공증/staple → 최종 체크섬 → DMG 설치본 실행 검수**다. 공증은 Apple에 앱/DMG 바이너리를 제출하는 작업이다. `scripts/entitlements.mac.plist`는 Electron JIT 권한만 선언한다. App Sandbox나 카메라·마이크·전체 디스크 권한을 일괄 부여하지 않는다.

앱의 봉인된 `release.json`은 서명 시점 기록이므로 `notarized: false`를 유지한다. 공증 뒤 이 파일을 고치면 서명이 깨진다. **현재 공증 여부는 stapled ticket과 DMG 옆 최종 manifest의 `notarized`, `notarization` 제출 ID**로 확인한다. `test:package`가 설치본과 DMG ticket을 검사한다. 단순히 JSON에 성공을 적는 것으로 검증을 대신하지 않는다.

### 기존 앱의 Apple 프로필 재사용

TaskDeck `native/macos-signing.json`과 반려주식 릴리스처럼 **Apple Team 신원은 재사용하고 앱 식별자·업데이트 키는 앱별로 유지**한다. 이 저장소는 비밀이 아닌 기존 프로필의 다섯 필드 `APPLE_API_ISSUER`, `APPLE_API_KEY`, `APPLE_API_KEY_PATH`, `APPLE_SIGNING_IDENTITY`, `APPLE_TEAM_ID`를 읽을 수 있다. `${HOME}` 접두 경로만 확장하고, API 키는 저장소 밖의 0600 일반 파일인지 확인한다. 사용자별 프로필과 키는 이 저장소에 복제하지 않는다. 기본 로컬 프로필은 `~/Library/Application Support/Agent Office/apple-signing.json`이며, 한 번 비밀이 아닌 좌표를 설정하면 이후 `npm run release:mac -- dmg`만으로 같은 신원을 사용한다. `AGENT_OFFICE_APPLE_PROFILE`은 이 기본 위치를 덮어쓰는 선택 사항이다. 다른 서버도 동일 형식의 프로필과 해당 키체인/키 파일을 별도 준비한다.

```bash
export AGENT_OFFICE_APPLE_PROFILE=/absolute/path/to/existing/macos-signing.json
npm run release:mac -- preflight   # 서명 신원 + 읽기 전용 Apple 인증 확인
npm run release:mac -- app         # 서명 앱만: 공증 성공으로 해석하지 않는다
npm run release:mac -- dmg         # preflight → build → 앱/DMG 공증
npm run release:mac -- resume      # 기존 산출물/제출 ID로 재개, 앱 재빌드 없음
```

공증 API가 `403: A required agreement is missing or has expired`를 반환하면 인증서를 재발급하거나 키를 임의로 바꾸지 않는다. 계정 소유자가 Apple Developer 계정의 계약·멤버십 안내를 확인하고 필요한 법적 동의를 직접 완료한 뒤 `preflight`를 재시도한다. 이 오류만으로 어떤 계약이 문제인지는 확정할 수 없다. 기존 유효 인증서로 서명하는 것과 Apple 공증 서비스 접근은 별개다.

### 중단 후 재개

TaskDeck의 receipt 방식을 적용해 제출 ID를 기다리기 **전에** `.local/notary/`에 저장한다. 로컬 receipt에는 바이너리 지문·빌드 context·제출 시각·ID·상태가 있고 키 원문은 없다. `.local`은 Git에 포함하지 않는다. 대기 시간 초과 뒤에는 `release:mac -- resume`이 같은 ID를 기다린다. 앱은 코드 서명 자원/실행 파일의 지문, DMG는 제출 전·staple 후 SHA-256으로 동일성을 확인한다. 미완료 receipt가 있으면 새 패키징으로 기존 산출물을 덮어쓰지 않는다.

`id:null`이면 업로드 결과가 불명확하다. receipt를 지우고 자동 재제출하지 말고 같은 프로필로 Apple `notarytool history`와 후보 `info`를 확인한다. 파일명·제출 시각이 유일하게 일치하는 ID만 receipt에 복원한 뒤 재개한다. `Invalid`는 `notarytool log <ID>`를 조사하고 원인 수정 후 새 빌드로 전환한다. 실패 산출물/receipt를 별도 보관한 후에만 작업 receipt를 정리한다.

CI timeout은 hosted runner가 사라지므로 로컬 재개와 다르다. 실패 시 receipt와 기존 앱/DMG를 제한된 artifact로 보존해야 같은 산출물을 받아 재개할 수 있다. 일반 배포 artifact는 검증 성공 뒤에만 게시하며 복구 artifact를 최종 배포로 전달하지 않는다.

### 다른 서버와 GitHub Actions

[macOS Signed Release](../../.github/workflows/macos-signed.yml)는 **소유자 `kys42`가 `main`에서 수동 요청**한다. 최초 실행자의 계정 ID `25008566`과 재실행자 `kys42`를 두 job에서 확인한다. 다른 사람, fork, feature ref, 태그에서는 서명 job을 실행하지 않는다. 요청 SHA가 검증 시작 시점의 최신 main인지 확인하고 두 job 모두 그 SHA를 checkout한다. 검증 중 main이 갱신되더라도 승인 대상은 처음 요청한 SHA다. action은 전체 commit SHA로 고정하고 checkout에 GitHub 토큰을 남기지 않는다.

서명 요청은 같은 저장소의 정확히 같은 SHA에 대한 main push CI의 성공한 core job(형식·단위·빌드·MCP·UI)을 확인한다. 진행 중이면 기다리고, 실패하거나 시간 안에 검증 기록을 찾지 못하면 중단한다. 이때 해당 main CI를 먼저 재실행한다. 서명 시점에 잠금 파일로 배포 의존성 경고를 다시 검사한 뒤, **소유자의 environment 승인**을 기다린다. 승인 후 일회용 macOS arm64/x64 runner에서 최종 서명·공증·실행을 검사한다. Linux/Windows 서버도 GitHub에 빌드를 요청하고 결과를 내려받을 수 있다. 개발 기기에 Apple 개인키나 Xcode를 설치할 필요는 없다. 직접 로컬에서 서명하는 경우에는 해당 macOS 빌더에 개인키가 필요하다. 기존 앱의 서명을 새 빌드에 복사할 수는 없다.

GitHub의 **`macos-release` environment를 먼저 생성**하고 다음 보호를 적용한다. 코드 안의 실행자 조건만으로 악의적인 workflow 변경을 막을 수 없으므로 environment 제한을 생략하지 않는다. 병합 전에 feature ref에 secret 접근을 열지 않는다.

| 설정 | 값과 이유 |
| --- | --- |
| Required reviewers | `kys42` 한 명. 다른 collaborator를 추가해도 서명 승인자는 자동으로 늘리지 않는다. |
| Prevent self-review | 끔. 단독 소유자가 직접 요청하고 승인할 수 있어야 한다. 승인 단계 자체는 유지한다. |
| Allow administrators to bypass | 끔. 실행 중 승인 우회를 허용하지 않는다. |
| Deployment branches and tags | Selected branches: **branch `main` 하나만**. 태그/와일드카드 없음. |
| Secrets 위치 | 아래 다섯 개 모두 **environment secrets**. repository/organization 범위로 복제하지 않는다. |

저장소 관리자와 소유자는 정책 자체를 변경할 수 있다. 이 구성은 저장소 소유자 계정 탈취를 방어하거나 같은 계정의 사람과 자동화 도구를 구별하는 별도 인증 장치가 아니다. 다른 서버에는 해당 저장소의 workflow 실행/조회에 필요한 최소 GitHub 권한만 주고 Apple 키는 두지 않는다. 2026-11-23 소유자는 이 저장소의 main macOS 서명 빌드에 한해 에이전트의 environment 승인 대행을 명시적으로 허용했다. 승인 전 요청된 source SHA, workflow·빌드 스크립트·의존성 변경, Linux 검증 성공, 실행자 kys42, main 전용 environment와 reviewer/bypass 보호 유지 여부를 확인한다. 기존 소유자 계정으로 승인하여 GitHub 감사 기록을 남기며 보호 규칙을 제거하지 않는다. Apple 법적 계약 동의는 이 위임에 포함하지 않는다. 공개 저장소의 artifact와 로그는 공개될 수 있으므로 사용자 세션·비밀값은 산출물에 포함하지 않는다.

현재 공개 저장소에서는 required reviewer 보호를 사용할 수 있다. 비공개 전환이나 GitHub 요금제 변경 시 같은 보호가 계속 지원되는지 먼저 확인한다. 지원되지 않는 경우 보호를 없애고 진행하지 말고 서명 경로를 중단한다. [GitHub environment 보호 규칙](https://docs.github.com/en/actions/how-tos/deploy/configure-and-manage-deployments/manage-environments).

| 구분 | 이름 | 내용 |
| --- | --- | --- |
| Environment variable | `MACOS_SIGN_IDENTITY` | Developer ID Application 인증서 전체 표시 이름 |
| Environment variable | `APPLE_TEAM_ID` | 10자리 Team ID |
| Environment secret | `MACOS_CERTIFICATE_P12_BASE64` | 암호화한 인증서+개인키 P12의 base64 |
| Environment secret | `MACOS_CERTIFICATE_PASSWORD` | P12 내보내기 암호 |
| Environment secret | `APPLE_API_KEY_P8` | 공증용 App Store Connect 팀 API 개인키 |
| Environment secret | `APPLE_API_KEY_ID` | 해당 API key ID |
| Environment secret | `APPLE_API_ISSUER_ID` | 해당 팀 issuer ID |

로컬 키체인의 개인키를 자동으로 추출하거나 GitHub에 업로드하지 않는다. 소유자가 허용한 서명 키만 등록한다. P12/키 원문·Apple 계정 비밀번호·프로필 인증값은 Git, Notion, 로그, 산출물에 넣지 않는다. CI는 임시 키체인에 가져오고 `notarytool store-credentials`로 API 키 유효성을 확인하며, 원본 P12/P8과 마지막 키체인을 정리한다. 이 스크립트는 일회용 hosted runner용이다. 기존 키체인을 공유하는 장기 self-hosted 서버에는 그대로 적용하지 않는다.

최초 등록은 **Developer ID Application 인증서와 연결된 개인키 하나만** 암호화 P12로 내보내어 처리한다. 키체인의 모든 개인키, Apple Development/Distribution 인증서까지 한 번에 내보내지 않는다. 공증용 P8은 기존 프로필의 승인된 키를 사용하며 암호·키 원문을 셸 인자나 대화에 붙여넣지 않는다. `gh secret set NAME --repo kys42/agent-branch-office --env macos-release`의 표준입력 또는 GitHub environment UI로 등록한다. P12는 base64로 인코딩하지만 base64 자체는 암호화가 아니다. 임시 P12·암호 파일은 권한 0600, 저장소 밖에 두고 등록 후 제거한다. 갱신도 동일한 다섯 secret 이름을 사용하며 secret 조회 API로 원문을 되읽을 수는 없다.

### 다른 컴퓨터에서 요청하고 받기

워크플로 변경이 main에 반영되고 다섯 secret이 준비된 뒤, `kys42`로 로그인한 GitHub CLI에서:

```bash
gh workflow run macos-signed.yml --repo kys42/agent-branch-office --ref main -f architecture=arm64
gh run list --repo kys42/agent-branch-office --workflow macos-signed.yml --limit 5
gh run view RUN_ID --repo kys42/agent-branch-office --web
# Linux 검증 후 Review deployments에서 본인이 macos-release 승인
gh run watch RUN_ID --repo kys42/agent-branch-office --exit-status
gh run download RUN_ID --repo kys42/agent-branch-office --pattern 'agent-office-signed-*' --dir ./agent-office-release
```

Intel Mac은 `architecture=x64`, 양쪽은 `both`를 선택한다. 실행 페이지에서 source SHA를 확인하고 성공한 run의 DMG·manifest·SHA256SUMS를 함께 받는다. `notary-recovery` artifact는 실패 복구 전용이며 설치본으로 전달하지 않는다. 다운로드한 아키텍처 폴더에서 `shasum -a 256 -c SHA256SUMS-arm64.txt`(Intel은 x64)로 확인한다. 공개 GitHub Release 게시와 설치 앱 교체는 이 workflow가 수행하지 않는다. 버전 알림을 배포하려면 별도 승인된 Release 절차로 넘어간다.

공증 API가 계약 403을 반환하면 서명 키를 바꾸거나 preview로 우회하지 않는다. 계정 소유자의 계약 확인 후 같은 요청 경로를 재실행한다. 서명 키 등록, CI 빌드 성공, 공증 성공, 설치·OS 권한 검증은 각각 따로 확인한다.

다른 Mac에서 로컬 빌드를 하려면 같은 팀의 유효한 Developer ID 인증서+개인키와 공증 프로필을 별도 안전 경로로 설치하고 위 명령을 실행한다. 별도 키체인은 `AGENT_OFFICE_SIGN_KEYCHAIN`으로 지정한다. 인증서가 있다는 사실만으로 해당 기기에 개인키가 있거나 CI가 준비됐다고 판단하지 않는다.

공증 프로필은 `xcrun notarytool store-credentials agent-office`의 대화형 입력 또는 승인된 API 키 파일로 등록한다. Apple ID 방식은 앱 전용 암호를 사용한다. CI는 위 팀 API 키 방식으로 통일한다. 개인 API 키(issuer 없는 방식)는 현재 CI 스크립트 범위 밖이다.

### 공증 사전 점검 실패

`release:mac -- preflight`는 업로드 없이 Apple history API 접근을 30초 안에 확인한다. 403 계약 오류는 소유자가 **해당 서명 팀**의 Apple Developer / App Store Connect Agreements를 확인한 뒤 재실행한다. 이미 동의했다면 다른 팀의 계약을 본 것은 아닌지 확인한다. 401은 팀 API 키 또는 keychain profile을 확인한다. 네트워크 timeout은 연결을 복구한 뒤 같은 preflight를 다시 실행한다. 이 단계 실패에는 제출 ID가 없으므로 resume이나 무조건 재제출로 해결하지 않는다. 분류되지 않은 실패는 notarytool의 stderr를 정리해 `(notarytool: …)`로 함께 보여 준다. 이때 설정된 키 경로·키 ID·issuer·프로필 이름, 인증 플래그 뒤의 값, 절대 경로, UUID는 지우고 500자로 자른다. 실패 로그에 원래 인증 인자와 개인 키 경로를 복사하지 않는다.

### 유지보수와 복구

- 인증서/Apple Developer 멤버십 만료 전에 갱신하고 새 P12로 실제 서명·공증·설치를 검증한다. 기존 인증서가 단순 갱신 대상이라면 즉시 revoke하지 않는다. 이미 배포한 앱의 타임스탬프와 권한 연속성도 확인한다.
- API 키 만료·폐기·역할 변경 시 공증 프로필과 CI secrets를 갱신한다. 서명은 성공했으나 공증이 안 된 앱을 정식 배포 완료로 표시하지 않는다.
- 최종 DMG와 manifest, checksums, source SHA, 공증 제출 ID를 함께 보존한다. artifact 보관은 30일이며 장기 배포 저장소는 별도 결정한다.
- macOS 권한은 OS·사용자별로 관리된다. 서명은 신원 안정화이며 권한 자동 승인이나 기기 간 권한 복사를 뜻하지 않는다. 임시 서명에서 최초 전환할 때 사용자의 재승인이 필요할 수 있다.
- 자동 서명과 앱 자동 업데이트(OTA)는 별개다. 이 workflow는 artifact까지만 만들며 GitHub Release 공개 게시나 설치된 앱의 자동 교체를 수행하지 않는다. Windows Authenticode도 별도 인증서·파이프라인이 필요하다.

## 업데이트마다 권한을 묻는 경우

새 컴퓨터의 첫 승인과 같은 컴퓨터에서 업데이트할 때 반복되는 승인을 구분한다. **설정 → 연결 → 앱 정보와 권한**에서 실제 `codesign` 검증 결과, 개발자 Team ID와 source commit을 확인한다. 진단 복사는 버전·서명·빌드 정보만 담으며 세션 내용, 경로, 인증값은 제외한다. 서명 확인은 이 탭을 열 때만 수행하고 앱 실행 중 결과를 재사용한다.

1. 반복되는 기기에서 설치 경로와 실행 파일을 확인한다. `/Applications/Agent Branch Office.app` 외에 예전 복사본이나 개발 Electron이 실행 중이지 않은지 본다.
2. 업데이트 전후 **Developer ID + 동일 Team ID + 동일 bundle ID**를 유지한다. 매 빌드의 CDHash는 달라질 수 있으므로 단순 hash 변경을 신원 변경으로 보지 않는다. preview를 정식 설치본에 덮어쓰지 않는다.
3. 다른 서버에서도 서명된 동일 DMG를 받아 설치하는 경로를 우선한다. 소스를 직접 빌드한다면 그 macOS 빌더에 같은 팀의 인증서 개인키·공증 프로필을 안전하게 준비해야 한다. 소스 저장소만 복제하면 키체인/OS 권한까지 복제되는 것은 아니다.
4. macOS의 파일 및 폴더, 로컬 네트워크, 터미널 조작 권한은 쓰는 기능에 맞게 사용자가 허용한다. 앱에서 해당 시스템 설정만 열어 주며 권한 승인 여부를 추측해서 녹색 체크로 표시하지 않는다. 전체 디스크 접근을 모든 사용자에게 일괄 요구하거나 TCC DB를 수정하지 않는다.
5. 동일 신원에서 계속 발생하면 UUID와 helper 서명, macOS 버전, 실제 차단 기능을 함께 조사한다. 권한 DB 초기화를 첫 해결책으로 사용하지 않는다.

2026-10-29 조사 당시 main은 임시 서명만 포함하고 정식 서명 PR235는 별도였다. 이는 과거 원인 후보 기록이며 현재 main의 서명 기능 부재를 뜻하지 않는다. 업데이트 후 반복 권한 문제는 해당 기기의 실제 설치본 신원과 빌드 출처를 위 절차로 확인한다.

## 로컬 네트워크 권한과 Electron UUID

`NSLocalNetworkUsageDescription`을 앱에 포함한다. 수동 등록한 다른 Office endpoint를 연결하는 현재 구현에는 Bonjour 탐색 선언을 추가하지 않는다. launchd agent로 실행한다면 `AssociatedBundleIdentifiers`에 실제 앱 식별자를 지정한다. 시스템 권한을 우회하는 전역 네트워크 예외나 TCC DB 직접 수정을 사용하지 않는다.

Electron의 같은 실행 파일을 여러 앱이 공유하면 bundle ID가 달라도 LC_UUID가 같다. Apple TN3178/3179는 이 상황에서 네트워크 신원 판단이 혼동될 수 있다고 설명한다. `scripts/macos-signing.mjs`는 **최초 패키징 직후, 서명 전** 각 앱/Helper 실행 파일의 기존 UUID와 해당 bundle ID를 해시해 앱별 UUID를 부여한다. 공유 framework의 UUID는 바꾸지 않는다. 단일 arm64/x64의 64비트 little-endian Mach-O만 지원하며 잘못된 형식은 실패한다. 같은 원본/식별자의 결과는 결정적이다. 이미 패치한 파일에 재적용하지 않고 매번 원본 Electron에서 패키징한다.

이는 Electron 소스를 새로 컴파일하는 대신 이 저장소에서 수행하는 바이너리 후처리다. Apple이 제공한 UUID 수정 도구가 아니며 서명 후 수행하면 서명이 무효화된다. 원본→결과 UUID 매핑을 앱 메타데이터에 보관한다. 향후 해당 실행 파일 dSYM을 사용하면 UUID를 맞춘 별도 심볼 처리도 필요하다. Electron 버전/패키저 변경 시 `dwarfdump --uuid`와 실제 권한 창을 회귀 검수한다.

검수는 기존 앱 종료/데이터 백업 → Applications의 동일 경로로 새 앱 교체 → 기존 프로필 실행 → 사용자 Local Network 허용 → 실제 원격 snapshot/detail 확인 순서로 한다. CLI에서 HTTPS가 성공한 사실만으로 GUI 앱 권한 성공을 주장하지 않는다. Apple의 안내와 맞는 원인 후보를 고친 것이며 기존 장애 원인 확정이나 권한 해결 완료는 실제 실행 근거가 필요하다.

참고: [Apple TN3179](https://developer.apple.com/documentation/technotes/tn3179-understanding-local-network-privacy), [Apple TN3178](https://developer.apple.com/documentation/technotes/tn3178-checking-for-and-resolving-build-uuid-problems), [Electron notarize](https://github.com/electron/notarize), [GitHub macOS 인증서 설치](https://docs.github.com/en/actions/how-tos/deploy/deploy-to-third-party-platforms/sign-xcode-applications).

## 적용한 서비스 운영 기준

my-service-management의 native CI 비용 분리와 application golden 중 시작·복구(APP-01), 입력·영속 저장(APP-02), 수동 OS 설치 및 복구(APP-03), 최종 OS 산출물 검수(APP-07)를 적용했다. 구현 범위는 preview 및 정식 서명/공증 경로·검증·artifact 전달이다. 자격증명 등록과 실제 공증 완료 여부는 실행별 근거로 판단한다. 공개 배포와 자동 업데이트는 후속이다. 구체적인 실행 결과는 [QA 기록](QA.md)에 날짜와 환경을 적고, 작업 상태는 Notion 프로젝트 작업 보드에서 관리한다.

runner 기준: [GitHub hosted runners](https://docs.github.com/en/actions/reference/runners/github-hosted-runners). 서명·공증 기준: [Electron distribution](https://www.electronjs.org/docs/latest/tutorial/distribution-overview).

### CI 키체인 검증

일회용 macOS runner는 임시 키체인을 사용자 검색 목록에 등록한 뒤 P12를 가져오고 codesign partition ACL을 설정한다. 명시적인 `--keychain`으로 인증서 조회에 성공해도 검색 목록에 없으면 서명 시 개인키를 찾지 못할 수 있다. 앱 빌드 전에 복사한 실행 파일에 실제 Developer ID 서명·타임스탬프·검증을 수행하고 즉시 제거한다. 임시 P12/P8/검증 파일은 실패 시에도 정리하고 키체인은 workflow의 always 단계에서 삭제한다. 이 검색 목록 변경은 장기 사용 중인 개인 Mac에서 실행하지 않는다. [GitHub 공식 키체인 설정 예제](https://docs.github.com/en/actions/how-tos/deploy/deploy-to-third-party-platforms/sign-xcode-applications).
