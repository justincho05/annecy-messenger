# 저장소 소유자 설정

대상: https://github.com/justincho05/annecy-messenger

2026-12-10 확인: 작업 계정 go6613은 push 권한만 있다. 규칙 API는 비공개 저장소 요금제 제한을 반환했다. 아래 설정은 **소유자 확인이 필요한 미완료 항목**이다. 기존에 더 강한 제한이 있으면 유지한다.

[Settings](https://github.com/justincho05/annecy-messenger/settings)의 Branches 또는 Rules에서 main에 적용한다.

- PR을 거쳐 병합, 승인 수 0
- 필수 상태 검사 `test` (첫 CI 실행 이후 표시)
- 최신 main 반영 필수
- 관리자에게도 적용, 우회 불허
- 강제 push와 삭제 금지

General의 Pull Requests에서는 Squash merging만 켜고 병합한 브랜치 자동 삭제를 켠다. Secret scanning과 Push protection을 사용할 수 있으면 켠다. 자체 검사가 GitHub 비밀정보 보호를 완전히 대신하지는 않는다.

요금제 제한이 있으면 소유자가 필요한 변경을 결정한다. 코드를 공개로 전환하거나 유료 요금제를 임의로 구매하지 않는다. 설정/API와 PR 병합 가능 상태로 제한을 검증한다.

테스트 서버 자동 업데이트도 GitHub 설정만으로 연결되지 않는다. [서버 안내](test-server.md)의 실행 위치와 재시작 방법을 먼저 확인한다.

공식 안내: [보호 브랜치](https://docs.github.com/en/repositories/configuring-branches-and-merges-in-your-repository/managing-protected-branches/about-protected-branches), [설정 방법](https://docs.github.com/en/repositories/configuring-branches-and-merges-in-your-repository/managing-protected-branches/managing-a-branch-protection-rule).
