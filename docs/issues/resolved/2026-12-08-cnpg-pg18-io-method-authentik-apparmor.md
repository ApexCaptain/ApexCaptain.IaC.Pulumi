# CNPG PG18 io_method·Authentik AppArmor — live 패치 IaC 고정

| 항목 | 내용 |
|---|---|
| **등록일** | 2026-12-08 |
| **영역** | CNPG (`authentik-db`, `coder-postgresql-cluster`, `vikunja-postgresql-cluster`), Authentik Helm |
| **관련 코드** | `infra/k8s-workstation-system/.../authentik.helm-chart.component.ts`, `infra/k8s-workstation-tools/.../coder.base.component.ts`, `vikunja.base.component.ts` |
| **상태** | **해결** |
| **해결일** | 2026-12-08 |

## 해결 요약

live 패치(CNPG `io_method=sync`·`max_connections=300`, Authentik AppArmor unconfined)를 IaC에 고정하고 system/tools `pulumi up`으로 state 동기화. 클러스터 healthy.

## 배경

노드 재부팅·PriorityClass 작업 이후 Authentik/CNPG가 연쇄로 깨짐. live에서 복구한 설정을 Pulumi가 다음 `up`에서 되돌리지 않도록 코드에 고정.

## 문제

1. **PG18 `io_method=worker_io`(기본)** — 이 호스트에서 백엔드 SIGKILL·false crash recovery·`pg_resetwal`까지 이어짐. live에서 `io_method=sync`로 완화.
2. **`max_connections` 부족** — Authentik 동시 접속으로 too many clients. live에서 `300`.
3. **Authentik Ready 실패** — `cri-containerd` AppArmor가 gunicorn `when_ready`의 SIGUSR1을 DENY (`PermissionError`). Deployment annotation `container.apparmor.security.beta.kubernetes.io/{server,worker}=unconfined`로 해소. Helm values에는 없어 다음 차트 upgrade 시 소실 위험.

GitOps 로컬 클론(`repos/gitops`)은 Authentik 소유 SSOT가 아님 (Pulumi Helm Release).

## 조치 (현재)

| 대상 | IaC |
|---|---|
| 세 CNPG Cluster | `spec.postgresql.parameters`: `io_method=sync`, `max_connections=300`. coder·vikunja에 `imageName` 18.4 명시 (live·authentik과 정렬) |
| Authentik server/worker | Helm `podAnnotations` AppArmor unconfined |

## 수용 기준

- [x] 세 ClusterV1에 parameters 고정
- [x] Authentik server/worker AppArmor annotation IaC
- [x] Authentik 유닛 테스트 regression
- [x] `k8s-workstation-system` / `k8s-workstation-tools` `pulumi up` (system ~2, tools ~2). live와 동일, replace 없음

## 범위 밖

- Vault AppArmor signal DENY (기존 resolved 이슈 메모). Guaranteed QoS.
- CNPG 인스턴스 AppArmor 프로필 전면 교체.

## 타임라인

| 일시 | 내용 |
|---|---|
| 2026-12-08 | 장애·live 복구 (scale0 → PG 정리 → max_connections·io_method → Authentik AppArmor) |
| 2026-12-08 | IaC·테스트 반영, 이슈 등록 |
| 2026-12-08 | system `pulumi up` (~2: authentik-db + Helm AppArmor). tools `pulumi up` (~2: coder·vikunja CNPG) |
| 2026-12-08 | 해결 — `docs/issues/resolved/` 이동 |
