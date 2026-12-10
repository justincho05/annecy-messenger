# 회사 서버 연결 준비

공동 작업자 컴퓨터의 테스트 주소는 **http://172.30.1.98:18769/** 입니다. 이 서버의 업데이트와 연결 상태는 [테스트 서버 안내](docs/test-server.md)를 따릅니다. 아래 내용은 추후 직원용 운영 서버를 연결할 때의 안내입니다.

현재는 연결 준비용 설정입니다. 실제 회사 서버나 외부 접속 주소에 배포하지 않았습니다.

직원들은 하나의 HTTPS 주소와 같은 서버의 대화 DB를 사용합니다. GitHub에서 코드를 받는 것은 프로그램 업데이트이며, 각 PC의 대화 DB를 서로 합치는 기능은 아닙니다.

## 연결 시 필요한 정보

- Linux 서버의 관리 권한과 Docker Compose 설치 여부
- 사용할 회사 도메인/서브도메인 및 DNS 관리 권한
- 서버의 80/443 포트 사용 여부와 기존 홈페이지·프록시 구성
- 처음 사용할 대화 DB 또는 기존 대화 데이터의 이전 범위

기존 웹서버가 80/443 포트를 사용 중이면 아래 구성을 그대로 실행하지 말고 기존 HTTPS 프록시에 메신저를 연결합니다. 기존 서비스의 설정을 덮어쓰지 않습니다.

## 새 서버에서 시작하는 예시

1. 서버에서 최신 `main`을 받습니다.
2. `deploy.env.example`을 `.env`로 복사하고 `MESSENGER_DOMAIN`에는 실제 도메인(예: `chat.example.com`), `CHAT_INVITE_CODE`에는 직원에게만 공유할 임의의 긴 초대 코드를 넣습니다. `.env`는 GitHub에 올리지 않습니다.
3. 해당 도메인의 DNS를 서버로 연결하고 80/443 접속 경로를 확인합니다.
4. `docker compose up -d --build`로 실행하고 `docker compose ps` 및 `docker compose logs --tail=50 messenger web`으로 상태를 확인합니다.
5. HTTPS 주소에서 로그인·초대·메시지·파일 업로드·알림을 확인한 뒤 직원에게 같은 주소를 안내합니다.

이 구성은 메신저의 8766 포트를 외부에 직접 공개하지 않고 Caddy를 통해 HTTPS로 접속합니다. 실제 서버 환경에서 Docker 이미지 빌드와 HTTPS 연결을 확인해야 합니다. 구성 방식은 [Docker Compose 변수 설정](https://docs.docker.com/compose/how-tos/environment-variables/variable-interpolation/)과 [Caddy 환경변수 문법](https://caddyserver.com/docs/caddyfile/concepts#environment-variables)을 참고했습니다.

## 업데이트

서버의 수정 사항을 보존한 뒤 최신 `main`을 받고 `docker compose up -d --build`로 재시작합니다. 직원에게는 새로고침 안내가 표시됩니다. GitHub에 올리는 것만으로 실행 중인 회사 서버가 배포되지는 않습니다.

## 데이터와 백업

- 대화와 첨부 파일은 `messenger_data` 볼륨의 `/data/workspace.sqlite3`에 저장합니다.
- 서버 시작 시와 이후 24시간마다 SQLite의 백업 기능으로 스냅샷을 만들고, 정상 여부를 검사한 최근 7개를 `/data/backups`에 보관합니다. 같은 날 여러 번 재시작하면 백업도 여러 개 생깁니다.
- 서버 디스크 장애까지 대비하려면 회사의 기존 백업 서비스로 이 폴더를 별도 저장소에도 복사하도록 연결해야 합니다. 그 외부 복사는 아직 설정하지 않았습니다.
- 데이터가 필요한 서버에서는 `docker compose down -v`를 실행하지 않습니다. 이 옵션은 대화 볼륨을 삭제합니다.
- 복원은 서버를 정지하고 현재 DB를 별도로 보존한 다음, 선택한 백업을 `workspace.sqlite3`로 되돌리는 절차로 진행합니다. 실행 중인 DB에 파일을 덮어쓰지 않습니다.

## 알림 동작 범위

브라우저의 컴퓨터 알림은 HTTPS 접속과 사용자의 알림 허용이 필요합니다. 현재 알림은 메신저 페이지를 열어 둔 동안 동작합니다. 브라우저를 완전히 닫은 상태의 모바일 푸시는 별도 앱/푸시 서버 연결이 필요합니다.
