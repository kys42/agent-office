<div align="center">

<img src="docs/images/ko/desktop.gif" alt="바탕화면 구석의 데스크 펫에서 보기 메뉴를 열면 에디터와 터미널 아래로 픽셀 책상이 한 줄로 펼쳐지고, 말풍선을 펼친 뒤 프로젝트 깃발이 선 바닥 책상으로 바뀐다" width="100%" />

# Agent Office

### 내 AI 코딩 에이전트들이 바탕화면 위 작은 책상에서 일해요

Claude Code · Codex · OpenClaw의 **실제 로컬 세션**을 픽셀 동료로 보여줍니다.<br/>
화면 구석의 데스크 펫에서 보기 메뉴를 열면 모든 동료의 책상이 화면 아래로 쫙 펼쳐져서,<br/>
누가 일하는지, 누가 나를 기다리는지, 방금 무엇이 끝났는지 에디터를 떠나지 않고 볼 수 있어요.

[![macOS](https://img.shields.io/badge/macOS-Apple%20Silicon-111?style=flat-square&logo=apple&logoColor=white)](#download)
[![Windows](https://img.shields.io/badge/Windows-x64%20preview-0b3a66?style=flat-square)](docs/development/WINDOWS.md)
[![Electron](https://img.shields.io/badge/Electron-44-2b2e3a?style=flat-square&logo=electron&logoColor=9feaf9)](https://www.electronjs.org/)
[![React](https://img.shields.io/badge/React-19-20232a?style=flat-square&logo=react&logoColor=61dafb)](https://react.dev/)
[![TypeScript](https://img.shields.io/badge/TypeScript-strict-1e3a5f?style=flat-square&logo=typescript&logoColor=white)](https://www.typescriptlang.org/)
[![MCP](https://img.shields.io/badge/MCP-read--only-3b2f63?style=flat-square)](#-에이전트가-사무실-기억을-읽게-하기-mcp)
[![Local-first](https://img.shields.io/badge/data-stays%20on%20your%20computer-1f4d3a?style=flat-square)](#-로컬-우선-설계)
[![License: PolyForm Noncommercial](https://img.shields.io/badge/license-PolyForm%20Noncommercial-5b3a8c?style=flat-square)](#-라이선스)

**[홈페이지](https://kys42.github.io/agent-office/ko/)** · **[브라우저에서 샘플 사무실 입장](https://kys42.github.io/agent-office/demo/?demo&lang=ko)** · **[28초 데스크톱 하이라이트 보기](https://kys42.github.io/agent-office/assets/showcase/desktop-highlights-ko.mp4)**

[English](README.md) · **한국어**

</div>

---

<a id="download"></a>

## ⬇️ 데스크톱 프리뷰 받기

| 컴퓨터 | 다운로드 | 설치 |
| --- | --- | --- |
| macOS · Apple Silicon | [개발자 서명 및 Apple 공증 DMG](https://github.com/kys42/agent-office/releases/download/v0.1.0-preview.1/Agent-Office-0.1.0-macOS-arm64-a32ca77.dmg) | Agent Office를 응용 프로그램 폴더로 옮기세요. |
| Windows · x64 | [포터블 ZIP · 무서명](https://github.com/kys42/agent-office/releases/download/v0.1.0-preview.1/Agent-Office-0.1.0-Windows-x64-a32ca77.zip) | 폴더 전체를 풀고 `Agent Office.exe`를 실행하세요. |

[릴리스 노트와 SHA-256 체크섬](https://github.com/kys42/agent-office/releases/tag/v0.1.0-preview.1) · [Windows 지원 범위](docs/development/WINDOWS.md) · [소스에서 실행하기](#build)

설치한 앱을 열면 GitHub의 새 정식 버전을 확인합니다. 안내에서 릴리스 페이지를 열거나 그 버전을 건너뛸 수 있고, 설치 파일은 직접 받아 적용합니다. **설정 › 일반 › 업데이트 › 시작할 때 새 버전 확인**을 끄면 GitHub에 아무 요청도 보내지 않습니다.

## 👋 처음 사무실에 들어오면

첫 실행에는 **동료 만나기 → 할 일 살펴보기 → 데스크 펫 → 내 사무실 만들기**의 짧은 4단계 안내가 나와요. 끝내거나 건너뛰면 다음 실행부터 반복하지 않아요. 왼쪽 **가이드** 또는 **⌘K**에서 언제든 다시 볼 수 있고, 기능 카드에서 캐릭터 설정·기억 서랍·사용량 등으로 바로 이동해요. 샘플 사무실의 안내를 닫아도 실제 사무실의 첫 안내는 유지돼요.

## 🖥️ 바탕화면에 사는 팀

Agent Office는 계속 들여다봐야 하는 또 하나의 창이 아니에요. 바탕화면에 붙어 있다가, 나를 찾을 일이 생기면 알려줘요. 같은 팀을 네 가지 모습으로 곁에 둘 수 있어요.

<table>
  <tr>
    <td width="24%" align="center" valign="middle">
      <img src="docs/images/ko/desk-pet.png" alt="데스크 펫" /><br/>
      <sub><b>데스크 펫</b><br/>구석에서 기다리다 소식이 온 동료로 바뀌어요</sub>
    </td>
    <td width="76%" valign="middle">
      <img src="docs/images/ko/desk-row.png" alt="책상 줄" /><br/>
      <sub><b>책상 줄</b> — 팀 전체가 실제 크기로 화면 아래에 쫙 펼쳐져요.</sub><br/><br/>
      <img src="docs/images/ko/desk-floor.png" alt="바닥 책상" /><br/>
      <sub><b>바닥</b> — 더 낮게: 화면 맨 아래에 책상만 세우고, 프로젝트마다 깃발 하나.</sub><br/><br/>
      <img src="website/assets/showcase/tiny-ko.webp" alt="쪼꼬미 책상" /><br/>
      <sub><b>쪼꼬미</b> — 줄이나 바닥을 작은 책상으로 줄여도 상태 점과 인원 알약은 남아요.</sub>
    </td>
  </tr>
</table>

- 🐾 **소식을 아는 펫** — 세션이 끝나거나 질문하면 펫이 그 동료로 바뀌어 이름표와 말풍선으로 알려주고, 부르는 동료가 있으면 **!** 를 띄워요. 펫을 누르면 그 동료의 카드가 열리고, 옆 화살표로 동료를 넘겨 보고, 원하는 곳으로 끌어다 놓으면 돼요.
- 🪑 **큰 사무실 그대로, 한 줄로** — 같은 프로젝트 구역, 브랜치를 함께 쓰는 긴 책상, 서브에이전트의 작은 보조 책상까지. 화면보다 팀이 커지면 양옆 화살표로 넘겨요.
- 🚩 **깃발을 끌면 팀이 함께** — 프로젝트 표지나 바닥 깃발을 끌면 그 팀의 책상과 보조 동료가 함께 움직여요. 위치는 기억하고, 독 도구 막대에서 되돌릴 수 있어요.
- 💬 **바로 쓸 수 있는 말풍선** — 진행 상황이 사람이 읽는 문장으로 떠요. 그 자리에서 펼쳐 전문을 보고 복사하고, 글 속 링크는 브라우저로 열고, 업무 카드를 팝업으로 열고, 말풍선에서 바로 답장도 해요(데스크톱, 기본 켜짐).
- 🔥 **상태 표시등이 아니라 살아 있는 책상** — 새 요청이 오면 서류가 날아와 쌓이고, 오래 일할수록 *집중 중 → 몰입 중 → 불타는 중*으로 달아올라요.
- 🫥 **방해하지 않아요** — 투명한 곳의 클릭은 뒤의 에디터로 그대로 통과해요. 책상에 마우스를 올리면 고정하거나, 다음 대화까지 가릴 수 있어요.

<div align="center">
  <a href="https://kys42.github.io/agent-office/ko/#desk-modes"><img src="website/assets/showcase/features-ko.webp" alt="릴리스 메모를 쓰는 바탕화면. 화면 아래에는 쪼꼬미 동료들이 일하고 코코의 대화가 열려 있어요." width="82%" /></a><br/>
  <sub>네 가지 모드는 <a href="https://kys42.github.io/agent-office/ko/#desk-modes">홈페이지</a>에서 직접 만져 볼 수 있어요. 앱과 같은 책상 렌더러에 샘플 세션을 올려 보여 줘요.</sub>
</div>

## 🗨️ 팝업 대화

동료를 누르면 책상 바로 옆 작은 창에 대화가 열려요. 내 요청과 진행 소식, 최종 답변이 각각 이름표를 달고 모여 있어서 터미널 탭을 찾아다닐 필요가 없어요.

<table>
  <tr>
    <td width="50%" valign="top">
      <img src="website/assets/showcase/chat-ko.webp" alt="요청과 진행 소식, 최종 답변이 구분된 코코의 팝업 카드" /><br/>
      <b>방금 도착한 답변</b><br/>
      결과를 읽고 남길 문장은 책갈피로, 자주 보는 대화는 창으로 고정하고, 동료가 만든 파일은 산출물 칩에서 바로 열어요.
    </td>
    <td width="50%" valign="top">
      <img src="website/assets/showcase/reply-ko.webp" alt="같은 팝업 카드 입력창에 후속 요청을 작성한 모습" /><br/>
      <b>후속 요청 쓰기</b><br/>
      연결된 터미널로 바로 답장해요. 쓰던 초안은 이 컴퓨터에 동료별로 남아서, 다른 동료를 보러 다녀와도 그대로 이어 쓸 수 있어요.
    </td>
  </tr>
</table>

## 왜 Agent Office인가요?

에이전트 셋이 워크트리 둘에 걸친 터미널 다섯 개에서 돌고 있을 때, 어려운 건 코드가 아니라 **지금 나를 기다리는 게 뭔지 아는 것**입니다. Agent Office는 도구들이 이미 남기고 있는 세션 기록을 읽어서 세션마다 책상을 하나씩 내어줍니다.

- 🙋 **나를 기다려요** — 질문하거나 입력을 기다리는 세션은 동료가 손을 들어요.
- 📬 **확인할 결과** — 최종 응답이 오면 동료에게 점이 찍혀요. 카드를 열거나 말을 걸면 사라져요.
- ⌨️ **일하는 중** — 진행 상황이 도구 이름 대신 사람이 읽는 문장으로 말풍선에 떠요.
- ☕ **대기 중 → 퇴근** — 응답을 마친 동료는 30분 동안 대기하다 쉬고, 4시간 조용하면 대기 라운지로 퇴근, 일주일 뒤 보관 공간으로 옮겨가요.

설치할 hook도, CLI를 감싸는 래퍼도, 클라우드도 없습니다. 원본은 **읽기 전용**으로만 열고, 세션에 답장하는 건 설정에서 끌 수 있는 별도의 데스크톱 기능이에요. 내가 보낸 글만 입력해요.

<div align="center">
  <img src="docs/images/ko/office-map.png" alt="프로젝트는 바닥 구역, 세션은 책상에 앉은 픽셀 동료" width="72%" /><br/>
  <sub>프로젝트는 바닥 구역, 같은 브랜치·worktree는 긴 공동 책상, 서브에이전트는 부모 옆 낮은 책상에 앉아요.</sub>
</div>

## 🏢 큰 사무실

전체 그림이 필요할 땐 큰 사무실을 열어요. 프로젝트마다 바닥 구역이 있고, 명단은 나를 기다리는 순서로, 동료마다 업무 카드가 있어요. 도구 막대의 **데스크 펫** 버튼을 누르면 바로 바탕화면 독으로 돌아가요.

<img src="docs/images/ko/hero.gif" alt="큰 사무실 둘러보기: 업무 카드 열기, 명령 팔레트 검색" width="100%" />

<table>
  <tr>
    <td width="50%" valign="top">
      <img src="docs/images/ko/detail.png" alt="업무 카드" /><br/>
      <b>업무 카드</b><br/>
      동료를 누르면 사무실을 가리지 않는 오른쪽 패널이 열려요. 맨 위에 연결된 PR·이슈, 그 아래 대화·작업 정보·메모 탭. 대화에는 내 요청과 실시간 진행, 최종 응답이, 작업 정보에는 브랜치·worktree, 토큰과 API 환산 비용, 그 동료의 산출물이 있어요.
      작성 중인 채팅은 이 컴퓨터에 세션별로 저장되어 팝업 카드와 공유하고, 전송에 성공한 글만 비워요.
    </td>
    <td width="50%" valign="top">
      <img src="docs/images/ko/palette.png" alt="명령 팔레트" /><br/>
      <b>⌘K 명령 팔레트와 키보드 처리</b><br/>
      동료·기록·명령으로 바로 이동. <kbd>J</kbd>/<kbd>K</kbd> 이동, <kbd>R</kbd> 읽음, <kbd>?</kbd> 전체 단축키. 자리를 비웠다 돌아오면 그사이 온 결과를 요약해 줘요.
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <img src="docs/images/ko/lounge.png" alt="대기 라운지" /><br/>
      <b>대기 라운지와 보관 공간</b><br/>
      새 활동이 없는 동료는 4시간 뒤 소파로 퇴근하고, 7일 뒤 보관 공간으로 옮겨가요. 둘 다 설정 가능하고, 고정하면 책상을 지켜요.
    </td>
    <td width="50%" valign="top">
      <b>동료마다 점 하나</b><br/>
      터미널에서 이미 읽었는지는 알 수 없으니, 사무실은 동료마다 ‘마지막 결과를 봤는지’만 챙겨요. 명단의 점과 책상 표시로 알려 주고 개수는 세지 않아요. 업무 카드를 열거나, 말을 보내거나, 그 터미널로 이동하면 사라져요. 말풍선은 기본 3시간 유지돼요.
    </td>
  </tr>
</table>

### 💬 바로 이동하고 답장하기

- **세션 시작** 창 하나로 새 세션·이어가기·복제를 **Orca**·**tmux**·macOS **터미널 앱**·실험 기능인 **내장 터미널**·명령 복사 중 골라 띄워요. 쓸 수 없는 곳은 이유를 미리 알려 주고, 지난번에 고른 곳이 기본이에요. 프로젝트의 **+**나 업무 카드의 **터미널에서 이어가기**로 열고(이동할 터미널이 없으면 카드의 주 버튼도 이 창을 열어요), 실행 전에는 늘 네이티브 확인창으로 물어요. tmux는 터미널을 닫아도 계속 돌고, tmux와 에이전트 CLI가 필요해요.
- **Orca**·**tmux**·내장 터미널에서 돌고 있는 Claude Code 세션은 업무 카드에 *…로 이동* 버튼이 생겨요.
- **터미널로 보내기**(데스크톱 전용, 기본 켜짐)로 업무 카드나 말풍선의 답장 버튼에서 바로 이어서 말할 수 있어요. 설정에서 언제든 끌 수 있고, 다시 켤 때는 네이티브 확인창으로 한 번 더 물어요. Claude Code 세션은 그 터미널에 입력되고(작업 중이면 대기열에 들어가 이어서 반영, 승인 대기 중엔 막힘), 실행 중인 Codex CLI 세션은 `codex queue`로 전달돼요.
- 스스로 승인하는 일은 없어요. 질문·플랜 승인·권한 확인에 업무 카드에서 답하기는 따로 켜야 하고(기본 꺼짐, 종류별로 한 번 확인), 화면의 대화상자가 카드의 그 호출 하나와 정확히 같을 때, 내가 누른 한 번짜리 선택지(한 번 허락·거절·편집마다 묻는 플랜 승인)의 키만 눌러요. 계속 허락하는 선택지는 터미널에서 골라요. 그 밖에는 터미널 전면을 가진 세션의 Claude 입력창에만 입력하며(쉬는 중·작업 중, Enter 직전 화면으로 확인), 전달을 확인하지 못하면 그렇게 알려줘요. 대상 확인 과정: [터미널 연결](docs/development/TERMINAL.md).

## ⌨️ 내장 터미널 (실험)

<img src="website/assets/showcase/terminal-ko.webp" alt="터미널 관리 창: 왼쪽에 프로젝트별 세션 목록, 오른쪽에 Claude의 키보드 테스트 화면" width="100%" />

**설정 › 터미널과 답하기 › 내장 터미널(실험)**을 켜면 tmux나 Orca 없이 앱의 터미널에서 Claude Code나 Codex를 시작할 수 있어요(macOS·Linux). 여기서 시작한 대화는 창을 닫거나 숨겨도 계속 돌고, 카드에서 보낸 답장도 tmux처럼 전달돼요.

- **터미널 관리 창** — 실행 중인 세션을 프로젝트별로 묶어 별명과 마지막 메시지로 보여 줘요. <kbd>⌘1–9</kbd> 선택, <kbd>⌘⇧[</kbd> <kbd>⌘⇧]</kbd> 이동, <kbd>⌘W</kbd> 닫기. 쪼꼬미 인원 알약이나 트레이에서 열어요.
- **macOS 터미널처럼** — Option/⌘ 편집 키, 누를 수 있는 링크, 찾기, 글자 크기, 파일 드롭.
- **복원·숨기기·종료** — 창을 다시 열면 작업하던 화면이 복원되고, 종료하면 에이전트가 멈춰요. 설정에서 백그라운드로 도는 세션과 메모리 사용량을 볼 수 있어요.
- **프로젝트 미니 셸** — 깃발에서 그 폴더의 작은 셸을 열어 짧은 명령을 실행해요. 미니 셸은 tmux를 사용해요.

## 그 밖에

| | |
| --- | --- |
| 🧭 **실제 세션, 실제 이름** | 원본 세션 이름이 먼저, 프로젝트는 그 아래. 이어지는 대화는 합치고 실제 fork·서브에이전트는 관계를 유지해요. 실행 중인 Claude 세션은 카드 메뉴에서 제목을 바꿀 수 있어요(`/rename` 전송). |
| 🗂️ **모노레포용 사용자 지정 구역** | 워크트리·폴더 하위·브랜치 패턴(`team/lab-*`)·세션 단위로 바닥을 나누거나, 동료를 다른 구역으로 끌어다 놓으면 돼요. |
| 🌿 **Git을 아는 책상** | 기록 당시 브랜치/커밋과 지금 checkout을 구분해서 보여줘요 (`main · 현재`, `HEAD · 커밋`). |
| 🫥 **동료 가리기** | 눈 버튼으로 다음 대화가 올 때까지 책상을 가려요. 확인 요청·오류는 바로 보여요. |
| 💭 **뜻이 보이는 말풍선** | 내 요청·생각 중·진행 메모·최종 응답·응답 필요·확인 필요가 서로 다른 모양이고, 그 자리에서 펼쳐 봐요. |
| 📋 **선택·복사와 링크** | 말풍선 글을 드래그해 골라 복사하거나, 펼친 말풍선을 버튼 하나로 전체 복사해요. 말풍선과 대화 속 웹 링크는 기본 브라우저로 열리고(마우스를 올리면 실제 주소), http·https가 아닌 주소는 글자로만 남아요. 모든 창에서 고른 글을 오른쪽 클릭하면 복사·모두 선택, 링크 위에서는 링크 열기·링크 주소 복사. |
| 🧾 **여러 말풍선 한 번에** | 업무 카드 대화에서 말풍선을 오른쪽 클릭(또는 hover 버튼)해 **여기부터 선택**, 끝 말풍선을 누르면 그 사이가 모두 골라져요(Shift+클릭으로 조정, Esc로 취소). `나:`·동료 이름 머리를 붙여 한 번에 복사하거나, **동료에게 보내기**로 다른 동료의 입력창에 초안으로 넘겨요 — 그 동료 카드가 열리고, 보내기는 직접 해요. 도구 기록·진행 소식은 화면에 보이는 것만 들어가요. |
| 📌 **고정** | 오래 조용해도 사무실에 남겨요. |
| 🔎 **도구를 넘나드는 검색** | Claude Code · Codex · OpenClaw 기록을 키워드 하나로 검색. |
| 🔖 **메시지 북마크** | 대화에서 중요한 메시지를 북마크하면 기억 서랍과 동료의 메모 탭에 맥락·짧은 주석과 함께 모이고, 누르면 그 대화 위치로 바로 가요. 저장한 대화는 옆에 따로 뜨는 읽기 창으로 열어 사무실에서 일하면서 읽을 수 있어요. |
| 📦 **산출물** | 동료가 새로 만든 문서·페이지·이미지(md, html, pdf, csv, 이미지 등)와 Claude Artifact 링크를 기억 서랍 옆 **산출물** 탭에 프로젝트·동료별로 모아요. 고치기만 한 파일과 코드는 빼요. 대화에서도 그 파일을 만든 메시지 아래에 칩으로 붙어요. md는 읽기 창에서, html은 스크립트를 막은 샌드박스에서 미리 보고, 기본 앱으로 열기·Finder에서 보기·경로 복사를 해요. |
| 🤝 **인수인계 Markdown** | 메모·근거·연결된 결과를 묶어 미리보기·복사·저장. |
| 📊 **사용량과 비용** | Claude·Codex 구독 한도 조회, 세션별 토큰과 API 환산 비용. |
| 🔗 **PR·이슈 카드** | 세션의 GitHub 링크를 기존 `gh` 로그인으로 제목·상태까지 확인한 카드로. |
| 🎨 **내 동료로 꾸미기** | 설정에서 도구별 기본 캐릭터를 고르거나, 카드에서 동료 한 명만 꾸밀 수 있어요. 캐릭터 8종(슬라임·개발 고양이·조약돌·레트로 로봇·구름 등), 색 6가지, 작은 소품. |
| 📱 **모바일 웹과 Android** | 선택 기능: Tailscale로 휴대폰에서 사무실을 보고 보낼 수 있는 동료에게 답장해요. [모바일 웹](#mobile-web) 참고. |
| 🏘️ **여러 사무실 연결 베타** | 선택 기능: LAN으로 다른 컴퓨터의 동료도 한 층에 모아요. [여러 사무실](#multi-office) 참고. |
| 🙈 **프라이버시 제어** | 화면 공유용 내용 숨기기, 프로젝트 제외, 도구별 수집 중단, 움직임 줄이기. |
| 🌐 **English & 한국어** | 시스템 언어를 따르고(미지원 언어는 영어), 설정에서 언제든 바꿀 수 있어요. |

<a id="build"></a>

## 🚀 소스에서 실행하기

> **Apple Silicon macOS**와 **Node.js 24 이상**에서 개발·검증했습니다.

```bash
git clone https://github.com/kys42/agent-office.git
cd agent-office
npm ci
npm run build
npm start
```

앱을 한 번 열면 로컬 세션 수집을 시작합니다.

둘러보기만 하려면 수집기 없이 **합성 데모 데이터**로 UI만 실행하거나, [브라우저 샘플 사무실](https://kys42.github.io/agent-office/demo/?demo&lang=ko)을 여세요.

```bash
npx vite --host 127.0.0.1
# http://127.0.0.1:5173/?demo&lang=ko
```

실제 로컬 세션을 수집하는 개발 서버는 아래 명령으로 실행합니다.

```bash
npm run dev
# http://127.0.0.1:5173/?demo&lang=ko  한국어 데모 사무실
# http://127.0.0.1:5173/?demo          영어 데모 사무실
# http://127.0.0.1:5173                실제 세션
```

<details>
<summary><b>패키징 (macOS DMG, Windows 포터블)</b></summary>

로컬 테스트용 macOS preview 패키징:

```bash
npm run package:preview
open "release/Agent Office-darwin-arm64/Agent Office.app"
```

preview는 ad-hoc 서명입니다. 기존 정식 설치본을 preview로 덮어쓰면 권한을 다시 물을 수 있으므로, 계속 사용할 앱은 서명·공증 경로를 유지하세요. Developer ID 서명·Apple 공증 경로는 [macOS 배포 설정](docs/development/MACOS-RELEASE.md)을 참고하세요.

`npm run package:dmg`로 설치용 DMG를 만들고 `npm run test:package`로 DMG에서 꺼낸 실제 앱을 검증합니다. [macOS DMG Preview](.github/workflows/macos-dmg.yml)는 수동 실행으로 arm64 / Intel 산출물을 만들고, 버전 태그는 자격증명이 설정된 [macOS Signed Release](.github/workflows/macos-signed.yml)에서 처리합니다.

Windows: `npm ci` → `npm run package:win`을 실행한 뒤 `release/windows-*/` 아래의 `Agent Office.exe`를 엽니다. 서명되지 않은 portable 미리보기이며, 자세한 내용은 [Windows 안내](docs/development/WINDOWS.md)를 참고하세요.

</details>

## 🧩 동작 방식

```mermaid
flowchart LR
  subgraph SRC["내 컴퓨터 · 읽기 전용"]
    direction TB
    CC["Claude Code<br/>~/.claude/projects"]
    CX["Codex<br/>~/.codex/sessions + threads DB"]
    OC["OpenClaw<br/>~/.openclaw/agents SQLite / JSONL"]
  end
  subgraph WK["수집기 · 워커 스레드 · 5초마다"]
    direction TB
    AD["공급자 어댑터"] --> OP["공통 관측 규격 v1"] --> PO["사무실 정책<br/>구역 · 상태 · 소식 · 수명"]
  end
  CC & CX & OC --> AD
  PO --> DB[("office.sqlite<br/>+ FTS5")]
  PO --> UI["픽셀 사무실<br/>Electron · 브라우저"]
  DB --> MCP["읽기 전용 MCP 서버"] --> AG["내 에이전트"]
```

원본 형식은 어댑터에서 끝나고, 사무실은 하나의 공통 규격만 읽습니다. 공급자별 데이터 근거, 그룹·관계, 실행 상태, 소식 수명, 아직 지원하지 않는 범위는 [문서](#-문서)에 따로 정리했습니다.

- **Electron main → 샌드박스 preload IPC → 워커 스레드.** 렌더러는 파일·프로세스·Node API에 직접 접근하지 않아요.
- **추측하지 않고 관측합니다.** 상태는 기록에 남은 근거로만 판단해요. 응답 완료를 업무 완료로 단정하지 않고, 조용한 세션을 종료됐다고 확정하지 않아요.
- **범위를 정해 읽습니다.** 기본 도구별 최근 120개(설정에서 60~300개). 큰 파일은 처음·끝 구간과 최근 180개 이벤트를 보존하고 부분 기록임을 표시해요.

## 🔒 로컬 우선 설계

- macOS의 앱 저장소는 `~/Library/Application Support/Agent Office/office.sqlite`(디렉터리 `0700`, DB `0600`). 원본 세션은 **절대 수정하지 않아요.**
- 인증 정보를 앱 DB나 화면에 복제하지 않아요. **사용량** 버튼의 Claude 조회는 기존 OAuth credential을 메모리에서만 읽어 Anthropic의 고정 사용량 API로 보내고, Codex는 설치된 CLI의 읽기 전용 한도 RPC를 써요.
- PR·이슈 조회는 기존 `gh` 로그인으로 GitHub에 읽기 요청만 보내며, 데모와 화면 내용 숨기기에서는 생략해요.
- **터미널로 보내기**는 데스크톱 앱에서 기본 켜짐이고 설정에서 끌 수 있어요(다시 켤 때는 확인). 이 선택은 공유 설정이 아니라 데스크톱 프로필에 저장되며, 웹 미리보기와 MCP에서는 쓸 수 없어요.
- 내장 터미널·모바일 웹·여러 사무실 연결은 **기본 꺼짐**이에요. 내장 터미널 호스트는 이 컴퓨터의 비공개 소켓(디렉터리 `0700`, 토큰 `0600`)만 쓰고, 모바일 웹은 loopback이나 Tailscale 주소에만 열리며 접속 코드를 물어요. 여러 사무실 연결은 직접 설정한 컴퓨터에만 연결해요.
- 프로젝트 제외는 사무실·검색·인수인계·MCP에 함께 적용되는 조회 정책이에요. 삭제 기능은 아니에요.
- *화면 내용 숨기기*는 화면의 내용을 가리는 기능이에요. OS 캡처 차단이나 암호화가 아니에요.

| 환경 변수 | 기본값 | 용도 |
| --- | --- | --- |
| `CLAUDE_CONFIG_DIR` | `~/.claude` | Claude Code 세션 (`/projects`) |
| `CODEX_HOME` | `~/.codex` | Codex 세션 (`/sessions`)과 threads DB |
| `OPENCLAW_STATE_DIR` | `~/.openclaw` | OpenClaw 에이전트 (`/agents`) |
| `AGENT_OFFICE_DATA_DIR` | `~/Library/Application Support/Agent Office` | 앱 데이터베이스 |
| `AGENT_OFFICE_LOCALE` | 시스템 언어 | 수집기 언어 강제 지정 (`en` / `ko`) |

## 🤖 에이전트가 사무실 기억을 읽게 하기 (MCP)

같은 DB를 **읽기 전용**으로 여는 MCP 서버가 함께 들어 있어, 한 에이전트가 다른 에이전트의 작업을 찾아볼 수 있어요. 앱을 한 번 실행해 기록을 수집하고 빌드한 뒤, 사용할 도구의 MCP 설정에 추가하세요.

```json
{
  "mcpServers": {
    "agent-office": {
      "command": "/absolute/path/to/node",
      "args": ["/absolute/path/to/agent-office/dist-desktop/mcp.cjs"]
    }
  }
}
```

| 도구 | 하는 일 |
| --- | --- |
| `office_list_sessions` | 저장된 세션 목록 (실행 중임을 보장하지 않음) |
| `office_search` | 허용된 세션 기록 키워드 검색 |
| `office_get_session` | 세션 상세와 근거, 부분 수집 여부 |
| `office_prepare_handoff` | 같은 스냅샷의 인수인계 Markdown |
| `office_list_bookmarks` | 내가 북마크한 메시지와 그 요청 |

Node 24 이상. 데이터 위치를 바꿨다면 MCP 서버에도 `AGENT_OFFICE_DATA_DIR`을 같은 값으로 지정하세요. 자동 등록이나 기존 설정 덮어쓰기는 하지 않아요. 검색된 원문은 참고 자료일 뿐 실행 지시가 아니에요. Codex TOML 예시는 [연결 가이드](docs/development/MCP.md)에 있어요.

<a id="mobile-web"></a>

## 📱 Tailscale로 모바일 웹 보기

데스크톱 앱의 **설정 › 모바일 웹**에서 Tailscale 주소(기본 포트 4321)를 고르고 켠 뒤, 휴대폰에서 그 주소를 열어 화면에 표시된 접속 코드를 입력하세요. 사무실·프로젝트·상태·검색으로 동료를 골라 대화를 읽고, 데스크톱 앱에서 보낼 수 있는 동료에게 답장할 수 있어요. 기본 꺼짐이고, loopback이나 Tailscale IPv4 주소에만 열리며, 앱을 종료하면 함께 멈춰요. 자세한 내용: [모바일 웹](docs/development/MOBILE-WEB.md).

작은 [Android 앱](docs/development/ANDROID.md)은 같은 모바일 웹을 열어 주고, 주소를 기억하며, 선택적으로 최종 응답 알림(기본 꺼짐)을 보여 줘요.

개발용으로는 `npm run preview`가 여전히 [로컬 미리보기](http://127.0.0.1:4319/)(`?demo`는 예시 사무실)를 띄워요. 실제 세션 내용을 제공하므로 loopback에 두거나 tailnet ACL로 접근 범위를 관리하세요.

<a id="multi-office"></a>

## 🏘️ 여러 사무실 연결 베타 (데스크톱, 선택 기능)

같은 앱에서 LAN으로 직접 연결한 다른 컴퓨터의 관측 결과를 합쳐, 그 컴퓨터의 동료도 어느 컴퓨터인지 표시해 한 층에 보여 줘요. 기본 꺼짐이고, 별도 HTTPS API와 연결 설정을 쓰며, 원격 내용은 로컬 DB에 저장하지 않아요. 원격 사무실에 메시지를 보내거나 새 세션을 시작하려면 그 사무실에서 따로 허용해야 해요. [설정·격리·제한 사항](docs/development/MULTI-OFFICE.md)을 참고하세요. `npm run start:beta`는 격리된 개발 프로필로 worktree 빌드를 실행해요.

## 🌐 언어

기본·대체 언어는 영어이고 한국어를 완전히 지원해요. 기본 설정인 **시스템 언어**는 OS 언어를 따르며, **설정 → 언어**에서 언제든 바꿀 수 있어요. 미리보기 URL에 `?lang=ko` / `?lang=en`을 붙이면 언어를 고정해요. [홈페이지](https://kys42.github.io/agent-office/ko/)도 [한국어](https://kys42.github.io/agent-office/ko/)와 [영어](https://kys42.github.io/agent-office/)로 준비돼 있어요.

모든 문구는 [`src/shared/i18n/locales`](src/shared/i18n/locales)의 타입 있는 카탈로그에 있어요. 영어가 기준이고, 다른 언어는 키가 정확히 같아야 타입체크를 통과해요. 새 언어는 폴더 하나와 [`src/shared/i18n/index.ts`](src/shared/i18n/index.ts) 한 줄이면 추가돼요.

## 🧪 개발과 검증

```bash
npm test                         # 파서·상태·사용량·정책·저장·다국어
npm run typecheck
npm run test:ui                  # Playwright (필요하면 npm run dev 자동 실행)
npm run test:desktop             # build 후 Electron/IPC/데스크 펫·책상 줄 창, 합성 fixture
npm run test:mcp                 # build 후 MCP stdio 계약
node scripts/screenshots.mjs     # 데모 데이터로 README 캡처 재생성, 영/한 (npm run dev 필요)
node scripts/readme-hero.mjs ko  # 큰 사무실 투어 GIF (npm run dev + ffmpeg 필요)
node scripts/readme-desktop.mjs ko  # 바탕화면 장면 PNG·GIF (npm run dev + ffmpeg 필요)
```

개발 서버가 다른 포트에 있으면 캡처 스크립트에 `SCREENSHOT_URL`(기본 `http://127.0.0.1:5173`)을 지정하세요. 홈페이지 이미지와 데스크톱 영상은 별도 도구로 만들어요: [website/README.md](website/README.md).

로컬의 Electron 검사는 창을 뒤에 띄우고 포커스를 가져가지 않아요(`AGENT_OFFICE_QUIET`). 실제 OS 포커스를 보는 단계와 `test:cards`는 CI나 `AGENT_OFFICE_FOCUS_TESTS=1`에서만 실행해요.

테스트는 합성 데이터만 쓰고 원본을 수정하지 않아요. 실제 연결 UI smoke만 로컬 기록을 읽어요.

## 🗺️ 로드맵

아직 만들지 않았고, 화면에서 된 것처럼 꾸미지도 않는 것들: 자동 승인·Codex 질문에 답하기·Orca·tmux·내장 터미널 밖 세션의 제어, 모델 기반 요약·의미 검색, 회고 예약, 동료 성장, 계정 기반 원격 동기화, 자동 업데이트.

## 📄 라이선스

Agent Office는 [PolyForm Noncommercial License 1.0.0](LICENSE.md)에 따라 **비상업적 이용에 한해** 소스를 공개합니다. 개인 프로젝트·학습·연구·취미, 비영리 기관의 사용은 자유롭게 할 수 있지만 **상업적 이용은 허용하지 않습니다.**

앱에 포함된 서드파티 코드·폰트·에셋은 각자의 라이선스를 따릅니다 — [서드파티 고지](THIRD_PARTY_NOTICES.md).

## 📚 문서

[문서 지도](docs/README.md) · [프로젝트 맥락과 결정](docs/golden/PROJECT-CONTEXT.md) · [골든 사무실 정책](docs/golden/GOLDEN-OFFICE-POLICY.md) · [상태 정책서](docs/golden/STATUS-POLICY.md) · [기능 정책서](docs/golden/FEATURE-POLICY.md) · [공통 관측 규격 v1](docs/golden/OFFICE-OBSERVATION-PROTOCOL.md) · [세션 분석·모듈 출처](docs/development/SESSION-INGESTION.md) · [아키텍처](docs/development/ARCHITECTURE.md) · [터미널 연결](docs/development/TERMINAL.md) · [내장 터미널 호스트](docs/development/TERM-HOST.md) · [팝업 카드](docs/development/POPUP-CARDS.md) · [사용량과 실행 위치](docs/development/USAGE-AND-WORKSPACE.md) · [검증 기록](docs/development/QA.md) · [고지](THIRD_PARTY_NOTICES.md)

<div align="center">
<br/>
<sub>모니터보다 에이전트가 많은 모두를 위해 🧡</sub>
</div>
