# 메신저 화면 구성 기준

Annecy Talk 개인 실험 버전의 대화 화면과 기능 창에 적용한 기준이다.

- 검색은 왼쪽 탐색의 맨 위, 채널별 관리 기능은 대화 제목 옆 **더 보기**에 둔다.
- 언어·알림·채널 설정은 가운데 창에 둔다. 제목과 닫기는 위, 저장·취소는 아래에 고정하고 내용만 스크롤한다.
- 사진 및 파일, 멤버 상태, 저장·고정 메시지, 답글, 대화 요약은 폭 380px 이내의 오른쪽 패널에 둔다. 내용에 맞춰 높이를 잡으며 최대 높이는 560px이다.
- 프로필은 폭 420px의 가운데 창에 작은 사진·기본 정보와 2열 입력칸을 배치한다. 기본 설정 창은 420px, 언어 창은 480px, 검색·쪽지는 560px 이내로 제한한다.
- 상단에는 브랜드와 AI 원형 버튼만 둔다. 쪽지·알림 설정·내 프로필의 중복 버튼을 만들지 않는다. 언어 및 번역과 안 읽은 메시지 요약은 AI 버튼에서 열고, 일반 대화 도구는 채널의 더 보기로 이동한다.
- 쪽지함과 쪽지 쓰기는 메신저 안에서 열고 받은 쪽지·보낸 쪽지·쓰기 탭으로 이동한다. 기존 쪽지 전용 주소도 유지한다.
- 검색·설정은 이름을 함께 표시하고 반복되는 메시지 동작은 아이콘과 도움말을 사용한다. 접근성 이름과 키보드 닫기·초점 복귀를 유지한다.
- 작은 화면에서는 창 폭을 화면에 맞추고 본문을 스크롤해 닫기·저장 버튼이 밖으로 밀리지 않게 한다.

## 글자와 명칭

본문은 Pretendard 14px/400, 채팅은 15px/400, 보조 설명은 12–13px, 창 제목은 17px/700을 사용한다. 서체에 없는 언어 문자는 운영체제의 지원 서체로 표시한다.

## 움직임

[Apple HIG Motion](https://developer.apple.com/design/human-interface-guidelines/motion)과 [접근성의 동작 줄이기](https://developer.apple.com/design/human-interface-guidelines/accessibility)를 참고했다. 움직임은 누름과 창의 출입을 설명하는 짧은 피드백에만 사용한다.

- 버튼은 누르는 동안 96%로 줄어들고 놓으면 돌아온다. 원형 AI 버튼은 92%로 줄어든다.
- 창과 메뉴는 140–220ms 동안 투명도와 작은 이동·크기 변화로 열리고 닫힌다. 닫는 방향은 여는 방향과 이어지며 입력을 기다리게 하는 지연은 넣지 않는다.
- OS·브라우저의 `prefers-reduced-motion: reduce`에서는 이동·확대·축소와 전환을 끈다. 상태는 텍스트·색·초점으로 계속 확인할 수 있다.
- 웹용 전환값은 이 앱에서 정한 값이다. Apple의 비공개 애니메이션 상수나 자산을 복제하지 않는다.

| 이전 이름 | 표시 이름 |
| --- | --- |
| 대화 검색 | 메시지 검색 |
| 다이렉트 메시지 | 개인 메시지 |
| 사진·파일 모아보기 | 사진 및 파일 |
| 언어 설정 | 언어 및 번역 |
| 메시지 스레드 | 답글 |
| 나를 부른 메시지만 | 멘션만 |

다른 언어 메뉴에도 대응 명칭을 적용한다. 언어 선택이 대화 원문이나 사용자가 정한 채널 이름을 변경하지는 않는다.

## 참고 자료와 무료 자산

- [Slack 사이드바 구성](https://slack.com/help/articles/212596808-Adjust-your-sidebar-preferences): 검색과 대화 탐색, 섹션 구분 참고.
- [Fluent 글자 체계](https://fluent2.microsoft.design/typography): 제목·본문·보조 정보의 크기와 굵기 구분 참고.
- [Fluent 대화상자](https://fluent2.microsoft.design/components/web/react/core/dialog/usage), [서랍형 패널](https://fluent2.microsoft.design/components/web/react/core/drawer/usage): 제목·본문·버튼 영역과 문맥에 따른 위치 참고.
- [Lucide](https://lucide.dev/license/) 1.90.0의 아이콘 29개를 SVG 스프라이트로 묶었다. ISC 및 해당 Feather 유래 아이콘의 MIT 고지를 `assets/icons/LICENSE-lucide.txt`에 포함했다.
- [Pretendard](https://github.com/orioncactus/pretendard) v1.3.9 가변 폰트를 자체 제공한다. SIL Open Font License 1.1 전문은 `assets/fonts/LICENSE-Pretendard.txt`에 있다.

자산의 공식 다운로드 주소·버전·SHA-256은 `assets/sources.json`에 기록한다. 실행 시 외부 폰트·아이콘 CDN에 연결하지 않는다. Docker 이미지에도 자산을 포함하며 파일 변경은 앱 업데이트 버전에 반영한다.
