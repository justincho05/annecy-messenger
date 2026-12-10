# 공동 작업 명령

규칙은 [CONTRIBUTING.md](../CONTRIBUTING.md)를 따른다. 미커밋 작업을 먼저 보존하고 각 명령이 성공한 뒤 다음 단계로 진행한다.

## 처음 준비

```powershell
git clone https://github.com/justincho05/annecy-messenger.git
cd annecy-messenger
python -X utf8 -m unittest discover -s tests -v
```

Python 표준 라이브러리만 사용한다. JavaScript 검사에는 Node.js 24가 필요하다. 로컬 실행은 `python -X utf8 server.py`다. 로컬 DB를 테스트 서버에 덮어쓰지 않는다.

## 작업 시작

```powershell
git status --short --branch
git fetch origin
git switch main
git pull --ff-only origin main
git switch -c feature/short-description
```

## 수정 후

요청한 파일만 add하고 커밋한다. 안전 검사는 커밋된 변경을 대상으로 한다.

```powershell
git fetch origin
git merge origin/main
python -X utf8 scripts/check_pr_guards.py
python -X utf8 -m unittest discover -s tests -v
node scripts/check-javascript.mjs
git diff --check
git status --short
git push -u origin HEAD
```

main 대상으로 PR을 만든다. 충돌을 해결하면 검사를 다시 수행한다. PR의 정확한 커밋에서 `test` 성공과 최신 main 반영을 확인한 뒤 Squash and merge한다. AI도 사용자의 기존 공유 승인에 따라 병합까지 진행한다. 검사 실행 자체가 승인 대기 중이면 저장소 관리자에게 필요한 작업을 설명한다.

## 병합 직후

```powershell
git switch main
git pull --ff-only origin main
git rev-parse HEAD
git ls-remote origin refs/heads/main
```

두 SHA가 같아야 동기화 완료다. 병합 확인 없이 브랜치를 강제 삭제하지 않는다. 상대방도 작업 시작 전에 최신 main을 받는다.

실행 코드 변경은 [테스트 서버 안내](test-server.md)에 따라 반영한다. 문서만 바뀌어 앱 버전이 같다면 불필요하게 메신저를 중단하지 않는다.

## 실패했을 때

- 검사 실패: PR Checks에서 원인을 확인하고 수정 후 push한다.
- 충돌: 양쪽 변경을 보존하고 해결한다. 공개한 브랜치는 merge로 갱신한다.
- 병합 후 오류: 되돌리는 PR을 만들어 검사·병합한다. main 강제 push는 하지 않는다.
- 서버 오류: 현재 DB를 보존하고 확인된 이전 코드로 재실행한다. 코드 복구와 DB 복구는 별개다.
