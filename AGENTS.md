# 메신저 AI 작업자 지침

규칙은 [CONTRIBUTING.md](CONTRIBUTING.md), 명령은 [작업 안내](docs/workflow-branch.md)를 따른다. Codex와 Claude Code에 같은 규칙을 적용한다.

## 조규진 개인 실험의 기본 작업 규칙

- 일반 수정 및 최신화 요청의 기준은 `experiment/justin`이다. 이 브랜치와 여기서 분기한 작업에서는 CONTRIBUTING.md 및 작업 안내의 브랜치 예시에도 이 기준을 적용한다.
- 시작할 때 `git status --short --branch`와 `git fetch origin`으로 상태를 확인한다. 미커밋 변경을 보존하고 최신 `origin/experiment/justin`에서 요청 하나당 feature/, fix/, chore/ 작업 브랜치 하나를 만든다.
- PR 직전에 최신 대상 브랜치를 반영하고 안전 검사, Python 테스트, JavaScript 검사, diff 검사를 실행한다. 공개한 작업 브랜치는 merge로 갱신한다.
- 개인 PR은 `gh pr create --base experiment/justin`으로 올린다. 변경 내용, 검증 결과, DB·배포 영향과 충돌 해결 내용을 적는다. 최신 PR 커밋의 GitHub test 성공과 대상 브랜치 반영을 확인한 뒤 squash 병합한다.
- 병합 후 `git switch experiment/justin`, `git pull --ff-only origin experiment/justin`을 실행하고 로컬 HEAD와 원격 커밋을 대조한다. 개인 변경의 공유 서버 배포는 별도로 요청받을 때 진행한다.
- 조규진이 공동 버전 반영을 명시적으로 요청한 경우에만 최신 origin/main에서 작업 브랜치를 만들어 요청한 변경만 옮긴다. 개인용 AGENTS.md는 실험 브랜치에 유지한다. 공동 반영 PR은 main을 대상으로 동일한 검사와 squash 병합을 거치고 공동 배포 절차는 CONTRIBUTING.md를 따른다. 이후 개인 작업은 experiment/justin에서 이어간다.

## 충돌과 DB

- 강제 push, 강제 초기화, 다른 작업자의 변경 삭제로 충돌을 숨기지 않는다. 양쪽 의도를 보존하고 검사한다. 의도가 불분명할 때만 질문한다.
- 기준 schema.sql, feature_schema.sql 및 이미 합쳐진 migrations/*.sql은 수정·삭제하지 않는다. DB 변경은 새 번호의 SQL로 추가하고 이전 코드 호환성과 백업을 확인한다.
- 실제 대화 DB·첨부파일·백업·로그·비밀번호·인증 토큰·초대 코드는 커밋하지 않는다. DB를 새로 만들거나 테스트 데이터로 덮어써서 업데이트하지 않는다.

## 비밀정보와 외부 서비스

- 서비스 API 키·배포 인증정보는 환경 변수나 비밀 저장소로 전달한다. 코드·문서·화면·오류·로그에 실제 값을 남기거나 사용자에게 채팅으로 보내 달라고 하지 않는다.
- Cookie, Authorization, 입력창 값, 업무 메시지 본문을 진단 로그에 출력하지 않는다. 테스트에 실제 인증정보를 쓰지 않는다.
- 기존 직원 로그인·비밀번호 해시와 외부 서비스 API 키를 구분한다. 외부 서비스 키를 브라우저나 대화 DB에 넣는 기능은 만들지 않는다.
- 외부 AI API를 추가할 때는 공식 SDK와 서버 환경 변수를 사용한다. 테스트에서는 가짜 클라이언트를 사용하고 실제 API를 호출하지 않는다. 응답을 서버에서 검증하며 키가 없으면 해당 기능만 사용 불가로 처리한다.
- 실제 비밀정보 유출을 확인하면 사용자에게 알리고 키 교체가 필요함을 설명한다.

- AI가 만든 업무 기록은 사람이 내용을 확인한 뒤 저장하는 흐름을 기본으로 한다. AI 호출 로그는 모델명, 토큰 수, 소요 시간, 성공 여부만 기록한다.
