# 단일 노드 PriorityClass 및 kubelet eviction 가드레일

| 항목 | 내용 |
|---|---|
| **등록일** | 2026-09-13 |
| **재검토 예정** | **2027-01-04** — 보호 대상 memory 실측 → Guaranteed QoS (`limit=request`). VPA 4차와 같은 주 |
| **영역** | workstation-0 단일 노드. `k8s-workstation-system/tools/apps` · Coder 템플릿 · Kubespray kubelet |
| **관련 코드** | `infra/k8s-workstation-system` (`priority-class`, Vault·Istio Helm), `infra/k8s-workstation-tools` (qBit, Coder `assets/coder/kata-ubuntu/*/main.tf`), `ansible/workstation/inventory/group_vars/k8s_cluster/k8s-cluster.yml` |
| **관련** | [VPA 월간 ops](../../ops/vpa-monthly.md) — request 재조정. 이력: [resolved](../resolved/2026-09-08-vpa-resource-rightsizing-followup.md). 이 이슈는 축출 순서·kubelet 가드레일 |
| **상태** | **적용** — PriorityClass·kubelet 가드레일 라이브. Guaranteed만 실측 후 남음 |
| **점검일** | 2026-12-08 |

## 배경

workstation-0은 물리 RAM ~48GB(capacity ~46Gi) 단일 노드다. limits 합은 capacity를 넘는 overcommit. Coder 워크스페이스 피크(과거 ~11Gi), qBittorrent, Jellyfin 트랜스코딩이 플랫폼 워크로드와 같은 노드에 있다.

2026-09-12 메모리 증설 이후 당장 MemoryPressure는 없다. 구조는 그대로라 피크가 겹치면 kubelet eviction 또는 커널 OOM이 난다. 미지정 Pod는 priority 0이라, 그때 누가 죽는지가 정해져 있지 않다. 축출 순서와 kubelet 가드레일 설계는 본 이슈가 SSOT다.

## 문제

1. PriorityClass가 거의 없다. IaC에서 명시하는 건 LXCFS mount-recovery의 `system-node-critical`뿐(이후 삭제).
2. 커널 OOM은 PriorityClass를 보지 않는다. `oom_score_adj`는 QoS와 memory request 비율이다.
3. kubelet eviction도 “낮은 priority 먼저”가 아니다. **request를 넘긴 Pod가 먼저**이고, 그 안에서 priority.
4. 클러스터에 이미 `k8s-cluster-critical`(1000000000), `longhorn-critical`(1000000000)이 있다. 같은 값의 `platform-critical`을 추가하면 순서가 없다.

## 현재 상태 (2026-12-08)

| 항목 | 내용 |
|---|---|
| 노드 | workstation-0, K8s **1.36.5**, containerd 2.3.7, capacity ~46Gi |
| PriorityClass | 기존 4개 + **`workload-batch` (-100, Never)** 생성됨 |
| 부여 | Vault·istiod → `k8s-cluster-critical`. ztunnel·istio-cni → 차트 기본 **`system-node-critical`**(더 높음, 유지). qBit·Coder 템플릿·백업 CronJob/Job → `workload-batch`(기존 Coder 워크스페이스는 재시작/재빌드 후 반영) |
| kubelet (라이브) | reserved kube/system **2Gi+2Gi**. evictionHard memory **2Gi**. evictionSoft memory **4Gi** / grace **1m30s**. configz 확인 (2026-12-08 Kubespray) |
| Guaranteed QoS | 미착수 (실측 후. 추측으로 limit=request 금지) |

### Working set 계산 (2026-12-08)

라이브 kubelet: reserved 4Gi (kube 2Gi + system 2Gi) + hard 2Gi.

- capacity ≈ **47070 Mi**
- headroom `(capacity − 4Gi − 2Gi)` ≈ **40926 Mi**
- 보호 대상 request 합(실측 Running): vault 192 + istiod 128 + ztunnel 64 + longhorn-manager 384 + cilium ~488 + coredns 70 ≈ **~1326 Mi** (cilium 단위 M 포함 시 ≈838~1326)

**합 ≪ headroom** → 수용 기준 충족.

## 목표

메모리 압박 시 영향 범위를 “클러스터 다운”이 아니라 “Coder·qBit 재시작”으로 줄인다. 보호 대상 working set이 `(capacity − reserved − eviction threshold)` 안에 들어가게 한다.

PriorityClass는 보조다. 본체는 kubelet이 커널 OOM보다 먼저 움직이게 하는 것과, 희생 워크로드가 request를 넘게 하는 것이다.

## 접근 비교

| 안 | 내용 | 장점 | 단점 |
|---|---|---|---|
| A. 5티어 신설 (`platform-critical` 1e9 포함) | 커스텀 3개 + 빌트인 + default 0 | 이름이 설명적 | 기존 1e9와 충돌. 티어 과다 |
| B. 클래스만 부여, requests/QoS/kubelet 그대로 | Coder·qBit에 음수 priority | 변경 작음 | eviction·OOM과 안 맞음 |
| **C. 빌트인·기존 1e9 재사용 + 음수 1개 + kubelet 가드레일 + 보호 대상 Guaranteed** | 아래 추천 | 충돌 없음 | Ansible kubelet 필요 |

**추천·진행: C.**

## 추천 (적용 내용)

### 클래스

| 클래스 | value | preemption | 대상 |
|---|---|---|---|
| 빌트인 `system-node-critical` / `system-cluster-critical` | 기존 | 기존 | Cilium, CoreDNS, Istio CNI, **ztunnel**(차트 기본) |
| 기존 `k8s-cluster-critical` / `longhorn-critical` | 1000000000 | 기존 | Vault, istiod, Longhorn |
| 신규 `workload-batch` | **-100** | `Never` | Coder 워크스페이스, qBittorrent, 백업 CronJob/Job |
| 미지정 | 0 | — | Authentik, ingress, CNPG, 앱, 관측 |

### kubelet (라이브)

`k8s-cluster.yml` → `pnpm kubespray:upgradeCluster -e '{"drain_nodes": false}'` (2026-12-08, ok=667 changed=62 failed=0):

- `kube_memory_reserved` / `system_memory_reserved`: **2Gi**
- `eviction_hard.memory.available`: **2Gi** (+ disk 기본 임계 유지)
- `kubelet_config_extra_args.evictionSoft.memory.available`: **4Gi**, grace **1m30s**

Coder 워크스페이스 Pod 안에서의 실행은 금지(메인 PC/클러스터 밖 세션만).

### QoS

보호 대상 Guaranteed는 **아직 안 함**. 실측 후.

### 적용 순서

1. ~~kubelet 인벤토리 + Kubespray~~ (2026-12-08, configz 확인)
2. ~~`workload-batch` 생성~~ (2026-12-08)
3. ~~Coder·qBit 부여~~ (2026-12-08)
4. ~~Vault / istiod `k8s-cluster-critical`~~. ztunnel은 차트 `system-node-critical` 유지
5. ~~백업 Job `workload-batch`~~ (2026-12-08)
6. Guaranteed — 미착수

## 수용 기준

- [x] 2026-12 초 재개
- [x] 클러스터에 `workload-batch`(-100, `Never`). `platform-critical` 1e9 없음
- [x] qBittorrent `workload-batch`. Coder 템플릿 `workload-batch`(라이브 Pod는 재시작 후)
- [x] 백업 CronJob/Job(`pvc-snapshot-archive`·`vault-raft-archive`) `workload-batch`
- [x] Vault / istiod = `k8s-cluster-critical`. ztunnel = `system-node-critical`(동등 이상). Longhorn ≠ `system-node-critical`로 올리지 않음
- [x] kubelet eviction-hard·reserved **라이브 반영** (configz: hard 2Gi, soft 4Gi, reserved 2Gi+2Gi). 노드 Ready
- [x] working set 계산 (위 절)
- [x] system·tools `pulumi up` 후 Vault·istiod·qBit Ready. kubelet Ansible 후 Ready 재확인

## 범위 밖

- qBit / Jellyfin / Coder **request 값 변경** — VPA ops
- 관측 스택 전용 `ops-standard`
- cert-manager critical 승격
- VPA updater/admission, MemoryQoS, LimitRange, ResourceQuota
- Longhorn을 `system-node-critical`로 승격
- “백본 100% 생존”을 수용 기준으로 쓰는 것

## 타임라인

| 일시 | 내용 |
|---|---|
| 2026-09-13 | 등록. 추천안 C. IaC 미착수 |
| 2026-09-13 | 재검토를 2026-12 초로 확정. 그 전 적용 없음. 상태 보류 |
| 2026-09-13 | 출처 표기 제거. 이 이슈가 SSOT |
| 2026-10-06 | LXCFS mount-recovery DaemonSet 삭제(0.2.8 self-heal). 설계 변경 아님 |
| 2026-10-31 | 노드 1.35.9. Coder `kata-ubuntu`. VPA 2차 반영 |
| 2026-12-08 | 재검토일 도래. VPA 3차 완료 → 착수 가능 |
| 2026-12-08 | **IaC 적용**: `workload-batch` 생성. Vault·istiod `k8s-cluster-critical`. qBit·Coder 템플릿 `workload-batch`. ztunnel/cni는 차트 `system-node-critical` 유지. system·tools prod up. qBit Ready |
| 2026-12-08 | kubelet 인벤토리(reserved 2Gi+2Gi, hard 2Gi, soft 4Gi) 작성. **Kubespray 미실행** — 메인 PC에서 적용 필요. Guaranteed 미착수. 상태 **진행중** |
| 2026-12-08 | 백업 CronJob/Job(`pvc-snapshot-archive`·`vault-raft-archive`)에 `workload-batch` 부여. 범위 밖 항목에서 제거 |
| 2026-12-08 | **Kubespray**: `upgradeCluster -e '{"drain_nodes": false}'` 성공 (ok=667 changed=62 failed=0). configz hard 2Gi·soft 4Gi·reserved 2Gi+2Gi. 노드 Ready v1.36.5. qBit scale 0→1. 상태 **적용**. Guaranteed만 남음 |
| 2026-12-08 | Guaranteed 재검토일을 **2027-01-04**로 확정 (VPA 4차와 같은 주). schedule 달력 반영 |
