# GitOps 레포를 submodule 대신 gitignore 로컬 클론으로 관리

| 항목 | 내용 |
|------|------|
| **등록일** | 2026-10-21 |
| **영역** | 개발 환경 (devcontainer bootstrap, AI 에이전트 hooks) |
| **관련 코드** | `scripts/toolchain/bootstrap-local-env.script.ts`, `scripts/hooks/gitops-git-guard.sh`, `.rulesync/hooks.jsonc`, `.rulesync/rules/use-gitops-repo.md`, `.projenrc.ts` (gitignore·rulesync targets), `.devcontainer/commands/common/synchronizeProject.sh` |
| **상태** | **적용** — GitOps 원격·로컬 모두 빈 레포. CI 이미지 태그 자동 push 연결 후 hook behind 검사 실검증 남음 |
| **점검일** | 2026-12-08 |

## 배경

IaC와 Argo CD 소스 레포 `ApexCaptain.IaC.GitOps`를 한 작업공간에서 다루고 싶다. 참고 구현(jisung-it.dev-infra.iac)은 gitops를 git submodule로 넣고, Jenkins `main` 직접 push 때문에 생기는 포인터 drift를 guard hook·pre-push 스크립트로 메운다.

## 접근 비교

| 방식 | 장점 | 단점 |
|------|------|------|
| git submodule | 커밋 고정·재현성 (이론상) | Argo는 `main` HEAD를 봐서 포인터가 배포와 무관. CI push마다 drift, bump 커밋 잡음 |
| gitignore 로컬 클론 | 한 작업공간 유지, 포인터 없음, 실패해도 부트스트랩 안 막힘 | 클론 최신화는 스크립트·pull 의존 |
| 레포 합치기 | 원자적 변경 | CI가 IaC 레포 쓰기 권한 필요, 이력 오염 |

**추천·결정:** gitignore 로컬 클론 (`repos/gitops`). guard hook도 지금 넣는다 — 추후 CI가 GitOps `main`에 태그를 push할 예정.

## 현재 상태

- `pnpm script:bootstrapLocalEnv`가 clone(없으면) 또는 `pull --ff-only`(로컬 변경 없음·`main`·원격 브랜치 있음일 때만). 실패는 경고만. devcontainer `synchronizeProject.sh`가 동기화 시 호출.
- `gitops-git-guard.sh` (Claude Code PreToolUse / Cursor beforeShellExecution): `repos/gitops` commit/push 시 `origin/main`보다 behind면 deny, push는 ask. 빈 레포·오프라인이면 behind 검사만 건너뛰고 push ask 유지. 생성물 `.cursor/hooks.json`·`.claude/settings.json`에 연결됨.
- `/repos` gitignore. 로컬 클론 `repos/gitops` 존재 (이 워크스페이스 기준 2026-11-06 clone 관측).
- **2026-12-08 재확인:** GitHub `ApexCaptain.IaC.GitOps` `size: 0`, `pushed_at` 2026-09-13. 로컬 `repos/gitops`는 `main`에 커밋 없음, `origin/main [gone]`. 상태 불변.
- 레포 자체는 `@infra/github`가 생성·`protect`. Argo deploy key·webhook은 `@infra/k8s-workstation-system`이 붙이지만, GitOps 내용(앱 매니페스트)과 CI→태그 자동 push는 아직 없음.
- CI 이미지 태그 자동 push 파이프라인은 미착수 — behind deny 실검증 대기.

## 수용 기준

- [x] `repos/` gitignore, `.claude/settings.json`·`.cursor/hooks.json` 생성물 gitignore
- [x] bootstrap clone·재실행 시 빈 레포 경고
- [x] hook: push ask, commit allow, behind deny (로컬 bare 레포로 시뮬레이션)
- [ ] CI 자동 push 연결 후 실제 behind deny 확인

## 범위 밖

- CI(이미지 빌드 → GitOps 태그 갱신) 파이프라인 자체 — 별도 이슈.
- GitOps 레포 초기 커밋·앱 매니페스트·Argo Application 본문.

## 타임라인

| 일시 | 내용 |
|------|------|
| 2026-10-21 | 등록. 로컬 클론·bootstrap·guard hook·rule 적용 |
| 2026-11-11 | 재확인. 원격·로컬 모두 빈 레포 유지. CI 자동 push 없음. 수용 기준·스케줄 트리거 동일. 관련 경로에 synchronizeProject·생성 hooks 반영 |
| 2026-12-08 | 재확인. 원격 size 0·로컬 커밋 0·`origin/main [gone]`. CI 자동 push 없음. 트리거 불변 |
