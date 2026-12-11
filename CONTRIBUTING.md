# 아네시 메신저 공동 작업 규칙

공동 기준은 `origin/main`이다. 작업 브랜치에 수정 내용을 올리고 Pull Request(PR)의 자동 검사를 통과한 뒤 `Squash and merge`로 합친다. 사용자는 요청한 수정을 AI가 검증·공유하고 최신 버전으로 동기화하는 작업을 계속 승인했다.

## 사용자가 알아둘 점

- **GitHub 반영:** 두 작업자가 같은 코드를 받을 수 있게 공유하는 것.
- **테스트 서버 반영:** 공동 작업자 컴퓨터의 http://172.30.1.98:18769/ 에서 실제로 새 버전을 실행하는 것.
- **운영 배포:** 직원들이 실제 업무에 쓸 회사 서버에 설치하는 것. 추후 별도 진행한다.

GitHub 병합만으로 다른 PC의 코드·대화 DB가 자동으로 합쳐지지는 않는다. 테스트 서버 반영은 별도로 확인해야 한다.

## 작업 순서

1. 최신 main에서 작업 하나에 브랜치 하나를 만든다. 접두어는 `feature/`, `fix/`, `chore/`다.
2. 요청한 변경만 수정한다. 공용 파일인 `server.py`, `messenger_api.py`, `index.html` 수정은 필요한 범위로 제한한다.
3. 최신 main을 다시 반영한 뒤 아래 검사를 실행한다.
4. PR의 정확한 커밋에서 GitHub `test` 검사가 성공했는지 확인하고 squash 병합한다.
5. 즉시 로컬 main을 동기화하고 실행 코드가 바뀌면 테스트 서버도 갱신한다.

명령은 [작업 안내](docs/workflow-branch.md), AI 지침은 [AGENTS.md](AGENTS.md)를 따른다. DB·배포 변경과 충돌 해결은 PR에 적는다. 직접 연락은 사용자가 요청한 경우에만 한다.

## 검사

일반 채팅은 Python 표준 라이브러리로 실행한다. AI 기능 검사를 포함하려면 `python -m pip install -r requirements-ai.txt`로 공식 SDK를 설치한다. Python 3.9 이상, 화면 코드 검사에 Node.js 24가 필요하다. 테스트는 실제 외부 API를 호출하지 않는다.

| 명령 | 검사 내용 |
| --- | --- |
| `python -X utf8 scripts/check_pr_guards.py` | 기존 DB SQL 변경·삭제, 새 SQL 번호, 비밀 파일, 알려진 인증키 형태 |
| `python -X utf8 -m unittest discover -s tests -v` | 메시지·권한·백업·DB 변경 등 |
| `node scripts/check-javascript.mjs` | HTML 내부 및 features.js·ui-icons.js의 JavaScript 문법 |
| `node scripts/test-ui-language.mjs` | 메뉴 번역의 자리표시·사용자 이름 보존·미등록 문구 처리 |
| `git diff --check` | 공백 오류 |

CI는 PR과 main push에서 실행한다. 테스트 서버와 같은 Python 3.9와 Docker용 3.12에서 검사한다. 안전 검사는 보조 장치이며 모든 종류의 비밀정보를 탐지하지는 못한다.

## GitHub 강제 제한

2026-12-10 소유자 계정에서 squash 전용 병합과 병합 후 브랜치 자동 삭제를 적용했다. 비공개 저장소의 main 보호 설정은 GitHub가 현재 요금제에서 HTTP 403으로 거절했다. 요금제 변경 후 [관리자 설정 안내](docs/github-settings.md)에 따라 PR 필수와 test 통과 조건을 적용한다. 그전에도 두 작업자 모두 최신 main과 해당 PR 커밋의 test 통과를 확인하고 병합한다.

## DB 변경

- 기준 파일 `schema.sql`, `feature_schema.sql`과 server.py의 기존 초기화 구문은 보존한다.
- 새 변경은 `migrations/YYYYMMDDHHMMSS_설명.sql`에 영문 소문자·숫자·밑줄 이름으로 추가한다. 예: `20261211090000_add_message_labels.sql`. 기존 번호보다 큰 번호를 사용한다.
- 서버는 기존 초기화 이후 새 SQL을 한 번씩 적용하고 해시를 기록한다. 이미 합쳐진 SQL은 변경·삭제·이름 변경하지 않는다. 수정도 새 파일로 한다.
- SQL에 트랜잭션 제어(BEGIN/COMMIT/ROLLBACK)를 넣지 않는다. 로더가 각 파일의 적용과 기록을 하나의 트랜잭션으로 처리한다.
- 새 컬럼에는 기본값 또는 NULL 허용을 사용한다. 삭제·이름 변경은 먼저 코드에서 사용을 중단한 후 후속 PR로 한다.
- 코드를 되돌려도 DB는 자동 복원되지 않는다. 이전 코드 호환성과 기존 DB 업그레이드를 검증하고 적용 전에 백업한다.
- 실제 대화 DB, 첨부파일, 백업, 로그, 비밀번호, 인증 토큰, 초대 코드는 커밋하지 않는다.

## 충돌과 버전

공개한 브랜치는 `git merge origin/main`으로 갱신한다. 강제 push·강제 초기화로 상대방 변경을 덮어쓰지 않는다. 충돌은 양쪽 의도를 보존하고 검사를 다시 실행한다. 불명확할 때만 사용자에게 묻는다.

버전 파일을 손으로 올리지 않는다. 앱은 실행 파일 내용의 해시로 버전을 계산한다. 서버 반영 시에는 Git 커밋 SHA와 실행 버전을 기록한다.
