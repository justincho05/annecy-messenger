# DB 변경 파일

기존 schema.sql과 feature_schema.sql은 보존한다. 이후 변경은 YYYYMMDDHHMMSS_영문설명.sql 파일을 추가한다. 서버는 migration_runner.py로 번호순 적용하고 완료 기록과 해시를 남긴다.

- 먼저 병합된 번호보다 큰 새 번호를 사용한다.
- 기존 SQL을 수정·삭제하지 않는다.
- 파일 안에 BEGIN, COMMIT, ROLLBACK, SAVEPOINT, RELEASE를 넣지 않는다.
- 새 컬럼의 기본값·NULL 허용, 이전 코드 호환성, 기존 DB 업그레이드를 확인한다.
- 적용 전에 DB를 백업한다. 코드를 되돌려도 DB는 자동으로 되돌아가지 않는다.
