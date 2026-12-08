# Kubernetes 1.35.4 → 1.36 점진 업그레이드

| 항목 | 내용 |
|---|---|
| **등록일** | 2026-10-13 |
| **영역** | `workstation-0` 단일 노드 (control-plane 겸 worker), Kubespray 기반 클러스터 |
| **관련 코드** | `ansible/workstation/inventory/group_vars/k8s_cluster/k8s-cluster.yml` (`kube_version`), `ansible/third_party/kubespray` (submodule, `release-2.32` 브랜치), `package.json` (`kubespray:upgradeCluster`) |
| **예정일** | Phase 1: 2026-10-30 예정이었으나 **2026-10-21 앞당겨 완료** (v1.35.9). 관찰 종료 확인 **2026-10-24**. Phase 2: 선행 조건(Kata 확인·Sysbox 스택 제거) **2026-11-06 충족**. 착수일 미정. 2027-01-15 Sysbox 지원 대기는 폐기 |
| **상태** | **해결** — 서버 v1.36.5 (2026-11-06) |
| **해결일** | 2026-11-06 |

## 해결 요약

- 2026-10-21 Phase 1 1.35.4 → 1.35.9, 2026-11-06 Kubespray `42aebca4d`로 1.35.9 재적용(Cilium 1.20.3·containerd 2.3.7) 후 같은 날 Phase 2 1.35.9 → **1.36.5**. 세 번 모두 failed=0, 공통 검증 체크리스트·`pulumi preview` 통과
- Phase 2를 막던 Sysbox는 Kata로 이전 후 2026-11-06 제거 ([Sysbox 대체](2026-10-24-sysbox-runtime-replacement.md))
- 진단 기준 갱신: Pluto target `1.37.0` (deprecated·removed API 없음), Nova 재생성
- 후속: [etcd 인증서 재발급](2026-11-06-etcd-cert-regeneration-on-kubespray-run.md) — 2026-12-08 **A(기본값 유지)로 해결**. 1.37 업그레이드는 범위 밖 (필요 시 새 이슈)

## 배경

등록 당시 `kubectl version` 기준 서버 v1.35.4, 클라이언트 v1.37.1이었다. Phase 1 이후 서버는 **v1.35.9**. 최종 목표는 서버를 1.36.x로 올리는 것이다.
클라이언트 1.37은 서버를 1.36으로 올리면 +1 minor가 되어 skew 경고가 사라진다.

Nova 진단(`docs/diagnosis/nova.diagnosis.md`)에서 apiserver·controller-manager·scheduler 이미지의 최신 패치가 v1.35.9로 나온다. Pluto 진단(`docs/diagnosis/pluto.diagnosis.md`)은 target v1.36.0 기준 deprecated·removed API 없음으로 나왔다 (2026-10-13 03:51Z).

## 현재 상태 (2026-11-06 갱신)

| 항목 | 값 |
|---|---|
| 노드 | `workstation-0` 1대, Ready, **v1.36.5** (2026-11-06), Ubuntu 26.04, kernel 7.0.0-38, containerd **2.3.7** (2026-11-06) |
| 설치 도구 | Kubespray (`kube_version: 1.36.5`). submodule은 `release-2.32` 추적, **`42aebca4d`** (2026-11-06) |
| Kubespray가 아는 버전 | kubelet/kubeadm 체크섬에 1.35.4~1.35.9, 1.36.0~1.36.5 존재. **1.36.5가 상한** |
| CNI | Cilium **1.20.3** (2026-11-06), `cilium_kube_proxy_replacement: true`, `socketLB.hostNamespaceOnly: true` (Kata ClusterIP용, 2026-10-31) |
| 컨트롤 플레인 | kube-apiserver / controller-manager / scheduler static Pod, kube-vip(ARP) VIP |
| 컨트롤 플레인 재시작 | 과거 높은 재시작 수는 라우터 링크 끊김 ([해결 기록](../resolved/2026-10-23-router-reboot-link-flap-leader-election.md)) |
| Coder 런타임 | **Kata** production (`Primary-Kata`, RuntimeClass `kata`). Sysbox 호스트·RuntimeClass·템플릿은 2026-11-06 제거 |
| Sysbox | **2026-11-06 제거 완료** (호스트·RuntimeClass `sysbox-runc`·템플릿·lxcfs·generic-device-plugin). 클러스터 RuntimeClass는 `kata`·`nvidia*`만 |
| Kata | 3.32.0 (Kubespray `kata_containers_enabled`), RuntimeClass `kata` (Pulumi). default_memory 1024, free page reporting on |
| Longhorn | 1.13.0 차트, 운영 PVC `replicas=1`, 엔진 `v1.13.0` 일괄 완료 ([해결 기록](../resolved/2026-10-07-longhorn-1-13-0-upgrade.md)). Jellyfin 백업용 clone VolumeSnapshot PVC는 [pCloud 백업](../active/2026-09-15-pcloud-pvc-encrypted-backup.md) 이슈 |
| Istio | ambient 1.30.x, 2026-10-12에 재부팅 후 리다이렉트 유실 이슈 해결 ([해결 기록](../resolved/2026-10-12-ambient-reboot-redirect.md)). Kata 워크스페이스는 사이드카 |

## 문제와 위험

단일 노드라 업그레이드 동안 API 서버와 워크로드 중단이 불가피하다. 노드를 나눠 롤링할 수 없다.

| 위험 | 내용 | 대응 방향 |
|---|---|---|
| drain 중단 | Kubespray `upgrade-cluster`는 기본 `drain_nodes: true`. 단일 노드 drain은 전 워크로드 evict. PDB·Longhorn attach 때문에 timeout(360s) 가능 | 아래 "drain 정책" |
| replica 1 볼륨 | Longhorn 운영 볼륨 전부 replica 1. kubelet·containerd 재시작 시 attach 끊김 가능 | 하드 백업 선행, 쓰기 큰 워크로드 scale 0 검토 |
| 재부팅·CNI | 재시작 후 Cilium → istio-cni 체인과 ambient 리다이렉트 복구 확인 필요 | 2026-10-12 이슈의 검증 절차 재사용 |
| Sysbox | 공식 지원은 v1.32~v1.35. v1.36은 지원 목록 밖. 호스트 설치라 DaemonSet 버전 게이트는 안 탐 | Kata로 이전 완료. Sysbox 스택은 **2026-11-06** 제거 완료. 지원 등재는 더 이상 기다리지 않음 |
| 애드온 호환 | Cilium 1.20.2, Longhorn 1.13.0, Istio 1.30.x, metrics-server 0.9.0, VSO 등의 K8s 1.36 지원 여부 | Phase 0에서 각 릴리스 노트 확인 |
| Kubespray 버전 | submodule이 `release-2.32` 추적. 1.36 체크섬은 있으나 업그레이드 경로 실검증 없음 | 실행 직전 submodule 상태·`kube_version_min_required` 재확인 |

## 접근 비교

| 안 | 내용 | 장점 | 단점 |
|---|---|---|---|
| A | 1.35.4 → 1.36.5 한 번에 | 중단 1회 | 패치 건너뛰기 + minor 동시 변경, 문제 원인 분리 어려움 |
| **B (추천)** | 1.35.4 → 1.35.9 → 1.36.5 두 단계 | 첫 단계로 절차·drain·복구를 저위험(패치)에서 리허설. 실패 원인 분리 쉬움 | 중단 2회 |
| C | 1.36.0으로 먼저 올린 뒤 패치 | 없음 | 1.36.0은 초기 릴리스. 이점 없음 |

Kubespray 문서상 minor는 한 단계씩만 올린다. 1.35 → 1.36은 한 단계이므로 B가 이를 만족한다. 1.37은 이번 범위에 넣지 않는다. Phase 2는 Sysbox 스택 제거가 끝나기 전에는 실행하지 않는다 (아래 "현재 결정").

## Sysbox로 인한 1.36 제동

[Sysbox Kubernetes 설치 문서](https://github.com/nestybox/sysbox/blob/master/docs/user-guide/install-k8s.md) (2026-10-13 확인)의 지원 범위는 다음뿐이다.

- Kubernetes v1.32.*
- Kubernetes v1.33.*
- Kubernetes v1.34.*
- Kubernetes v1.35.*

그 외 버전은 지원하지 않는다고 적혀 있다. v1.36 지원 요청 [nestybox/sysbox#1036](https://github.com/nestybox/sysbox/issues/1036)은 2026-08-24에 열렸고 아직 open이다.

등록 당시 Coder 워크스페이스는 Sysbox(`sysbox-runc`)에 의존했다. 그래서 API를 1.36으로 올리는 Phase 2는 upstream이 1.36을 지원 목록에 넣기 전에는 하지 않기로 했다. Phase 1(1.35.4 → 1.35.9)은 같은 minor이고 Sysbox 지원 안이라 진행했다. 2026-10-31 이후는 아래 "현재 결정".

Kubernetes 1.35 일정 ([릴리스 페이지](https://kubernetes.io/releases/1.35/)):

| 구분 | 날짜 |
|---|---|
| maintenance mode 시작 | 2026-12-28 |
| End of Life | 2027-02-28 |

**결정 (2026-10-13, 폐기):** 2027-01-15까지 Sysbox 지원 문서에 Kubernetes 1.36이 없으면, Sysbox를 버리고 다른 컨테이너 런타임으로 이전한 뒤 1.36 업그레이드를 재개한다.

확인 방법: `install-k8s.md`의 Kubernetes Version Requirements에 v1.36이 들어가는지, [#1036](https://github.com/nestybox/sysbox/issues/1036)이 지원 추가로 닫히는지.

**현재 결정 (2026-10-31, 일정 2026-11-06 갱신):** Kata production으로 이전했다 ([Sysbox 대체](../resolved/2026-10-24-sysbox-runtime-replacement.md)). Sysbox 1.36 지원 대기(2027-01-15)는 쓰지 않는다. Phase 2는 아래 순서가 끝난 뒤에만 한다.

1. ~~2026-11-06까지 Kata 실사용 이상 없음~~ — **확인됨** (2026-11-06 점검)
2. ~~Sysbox 기반 Coder 템플릿 제거~~ — **완료** (2026-11-06, 11-08에서 당김)
3. ~~lxcfs, Sysbox, generic-device-plugin 제거~~ — **완료** (2026-11-06)

제거 전 이상 재발하면 Phase 2 보류.

## 계획

각 Phase 사이에 안정화 기간을 둔다. 날짜는 사용자와 합의 후 확정한다.

### Phase 0 — 사전 점검 (클러스터 변경 없음)

- [x] 하드 백업 최신 여부 확인. Longhorn 이슈와 마찬가지로 replica 1 + Longhorn 백업 없음 상태이므로 사용자가 직접 수행 — 2026-10-20 사용자가 주요 데이터 백업 완료
- [x] etcd 스냅샷 수동 생성 — 2026-10-20 17:56 KST. 아래 "etcd 스냅샷"
- [x] 스냅샷을 호스트 밖으로 복사 (다른 PC·pCloud 등, 사용자 수행) — 2026-10-20 사용자 완료. devcontainer가 `workstation-0` 위에서 돌아서 `./tmp`는 같은 디스크다
- [x] Phase 1 당일 착수 직전에 스냅샷을 다시 뜬다 (10-20 스냅샷은 그때 10일 지난 상태) — 2026-10-21 23:05 KST `tmp/snapshots/etcd-pre-1.35.9-20261021-230500/`
- [x] 호환성 확인 (릴리스 노트 대조, 결과를 이 문서에 표로 추가) — 아래 "호환성 표"
- [x] 1.36 deprecation·removal 항목 대조 (feature gate, kubelet 플래그, `kubeadm` 설정 API). Pluto 통과는 API 버전만 본다 — 아래 "1.36 deprecation·removal 대조"
- [x] kube-vip·containerd·cgroup(v2)·swap 설정이 Kubespray 1.36 기본값과 충돌하는지 확인 (`kubelet_fail_cgroup_v1`, `kubelet_fail_swap_on`) — 아래 "노드·Kubespray 설정 대조"
- [x] 현재 이미지·버전 기록 (`kubectl get pods -A -o wide`, 노드 describe) — 스냅샷과 같은 디렉터리. 기록 시점에 Running·Completed가 아닌 Pod 없음
- [x] 시간대 선택: 사용 적은 시간. 사용자 1인 클러스터라 사전 공지 불필요 (2026-10-20 결정) — 해당 없음. 당일 사용자가 편한 시간에 진행
- [x] drain 정책 결정 (아래) — 2026-10-20 확정
- [x] 실행 위치 결정 — 2026-10-20 메인 PC로 확정 (아래 "실행 위치")
- [x] 메인 PC 실행 환경 준비 (아래 "실행 위치"의 준비 항목) — 2026-10-21 완료

### etcd 스냅샷

| 항목 | 값 |
|---|---|
| 위치 | 최신: `tmp/snapshots/etcd-pre-1.35.9-20261021-225644/` (메인 PC, revision 82660233, 2887 keys, 173 MB). 이전: `tmp/etcd-snapshot/pre-1.35.9-20261020-175649/` (로컬 사본 없음, 호스트 밖 사본만). gitignore. Secret이 평문으로 들어 있으니 커밋·공유 금지 |
| 파일 | `etcd.db`, `SNAPSHOT.txt`(sha256·리비전), `cluster-state.txt`, `images.txt`, `node-describe.txt` |
| 검증 | 노드의 `etcdutl snapshot status`: revision 82072356, keys 2804, 170 MB. 노드 원본과 sha256 일치 |
| etcd | 3.6.15, Kubespray `etcd_deployment_type: host` (systemd `etcd.service`, 설정은 `/etc/etcd.env`) |

생성 방법 (노드에서, sudo 비밀번호 불필요):

```bash
sudo /usr/local/bin/etcdctl.sh snapshot save /tmp/etcd-<ts>.db   # Kubespray 래퍼, 인증서 경로 포함
/usr/local/bin/etcdutl snapshot status /tmp/etcd-<ts>.db -w table
```

devcontainer에서 SSH할 때는 인벤토리처럼 `WORKSTATION_BOOTSTRAP_NODE_0_EXTERNAL_SSH_PORT`를 쓴다 (22번은 열려 있지 않다).

복원 절차(단일 노드, 큰 줄기만): `etcd.service`와 kubelet 중지 → 기존 data dir(`/etc/etcd.env`의 `ETCD_DATA_DIR`) 이동 → `etcdutl snapshot restore etcd.db --data-dir <ETCD_DATA_DIR> --name <etcd_member_name> --initial-cluster <name>=https://<ip>:2380 --initial-advertise-peer-urls https://<ip>:2380` → 소유권 맞춤 → etcd, kubelet 기동. 실제 복원은 아직 리허설하지 않았다. Phase 2 전에 한 번 문서로 다시 확인한다 (위 "롤백").

**Phase 2 전 재확인 (2026-11-06).** 노드 `/etc/etcd.env` 기준 값: `ETCD_DATA_DIR=/var/lib/etcd` (root:root 700), `ETCD_NAME=workstation-0`, `ETCD_INITIAL_CLUSTER`·`ETCD_INITIAL_ADVERTISE_PEER_URLS`는 노드 IP:2380. `/var/lib` 여유 307G. IP는 문서에 적지 않고 복원 시 env 파일에서 읽는다.

```bash
# 노드에서 (sudo). <snap>은 호스트 밖 사본에서 다시 올린 etcd.db
set -a; . /etc/etcd.env; set +a
systemctl stop kubelet etcd
mv "$ETCD_DATA_DIR" "${ETCD_DATA_DIR}.bak-$(date +%Y%m%d%H%M)"
etcdutl snapshot restore <snap> --data-dir "$ETCD_DATA_DIR" \
  --name "$ETCD_NAME" --initial-cluster "$ETCD_INITIAL_CLUSTER" \
  --initial-advertise-peer-urls "$ETCD_INITIAL_ADVERTISE_PEER_URLS"
chmod 700 "$ETCD_DATA_DIR"
systemctl start etcd kubelet
```

minor 다운그레이드가 안 되므로, 1.36으로 바뀐 static Pod 매니페스트·kubelet 바이너리 상태에서 1.35 스냅샷을 복원하면 버전이 섞인다. 복원은 Kubespray 1.35.9 재실행과 함께 쓰는 마지막 수단이다.

### 호환성 표 (2026-10-20 확인)

버전은 클러스터에서 실제 실행 중인 이미지 기준이다 (차트 버전은 `common/utils/src/configs/versions.config.ts`). Phase 1(1.35.9)은 모든 항목의 지원 범위 안이다. 아래 판정은 Phase 2(1.36) 기준이다.

| 컴포넌트 | 실행 버전 | 1.36 | 근거 |
|---|---|---|---|
| Cilium | v1.20.2 (Kubespray) | ✅ | [v1.20 compatibility](https://docs.cilium.io/en/v1.20/network/kubernetes/compatibility/): 1.33–1.36 e2e 테스트 |
| Longhorn | v1.13.0 | ✅ | [1.13.0 best practices](https://longhorn.io/docs/1.13.0/best-practices/): 1.33–1.36 테스트. 최소 버전은 1.34 (CSI provisioner v6.3.0) |
| Istio | 1.30.7 | ✅ | [supported releases](https://istio.io/latest/docs/releases/supported-releases/): 1.32–1.36 지원. 1.30 EOL은 2026-12 예상. 클러스터 `pilot`/`proxyv2` 1.30.7 (2026-11-04) |
| metrics-server | v0.9.0 (Kubespray) | ✅ | [README 호환표](https://github.com/kubernetes-sigs/metrics-server): 0.9.x는 1.34 이상 |
| Vault Secrets Operator | 1.6.0 | ✅ | [CHANGELOG 1.6.0](https://github.com/hashicorp/vault-secrets-operator/blob/main/CHANGELOG.md): 1.33–1.37 테스트 |
| NVIDIA GPU Operator | v26.7.2 | ✅ | [platform support](https://docs.nvidia.com/datacenter/cloud-native/gpu-operator/latest/platform-support.html): Ubuntu 26.04 베어메탈에서 1.33–1.37 |
| Argo Rollouts | v1.10.2 (2026-11-06 실측. 10-20 기록은 v1.10.1) | ⚠️ | v1.10.1 태그의 e2e 매트릭스(`.github/workflows/testing.yaml`)는 1.32–1.35. main은 1.34–1.37을 테스트한다. Phase 2 전에 1.36을 테스트한 릴리스가 나왔는지 다시 보고 있으면 먼저 올린다. **2026-11-06 재확인:** 안정판 v1.10.2(11-04)도 1.32–1.35. 1.36 테스트는 v1.11.0-rc1(11-05, 1.34–1.37)뿐 |
| VPA | recommender 1.7.1 | ✅ | [installation.md](https://github.com/kubernetes/autoscaler/blob/master/vertical-pod-autoscaler/docs/installation.md): 1.7.x는 1.35–1.37 |
| cert-manager | v1.21.2 | ✅ | [supported releases](https://cert-manager.io/docs/releases/): 1.33–1.36 지원·테스트 |
| CloudNativePG | 1.30.1 | ✅ | [supported releases](https://cloudnative-pg.io/docs/devel/supported_releases): 1.30.x는 1.34–1.36 |
| Coder | v2.38.0 | ✅ | [K8s 설치 문서](https://coder.com/docs/install/kubernetes): 1.19 이상, 상한 없음. 운영 런타임은 Kata |
| Kata | 3.32.0 | ✅ | containerd shim. K8s 마이너에 덜 묶임 |
| Sysbox | — | 제거됨 | 2026-11-06 제거 완료. Phase 2 선행 조건 충족 |
| kube-vip | v1.0.3 (Kubespray static Pod) | ⚠️ | 공식 K8s 호환표 없음. Kubespray `release-2.32`가 1.36.5까지 이 버전을 기본값으로 쓴다. Phase 2 직후 VIP 응답을 확인한다 |
| CoreDNS | Kubespray 관리 | ✅ | Kubespray `coredns_supported_versions`가 1.36에서 1.14.2로 자동 전환 |
| 기타 (Reloader v1.4.22, redis-operator v0.27.0, OTel operator 0.161.0, snapshot-controller v8.7.0, Authentik, 모니터링 차트 등) | — | ➖ | 공식 호환표는 확인하지 않았다. Pluto는 1.36 기준 deprecated·removed API 없음. 공통 검증 체크리스트로 확인한다 |

결론: Phase 1에는 막는 항목이 없었다. Phase 2를 막던 잔존 Sysbox 스택(템플릿·lxcfs·호스트·generic-device-plugin)은 2026-11-06 제거 완료. Argo Rollouts와 kube-vip은 막지는 않지만 Phase 2 전후에 다시 확인한다.

### Phase 2 사전 확인 (2026-11-06)

**Kubespray submodule.** 현재 `867694464`(2026-09-26). upstream `release-2.32`는 5커밋 앞(`42aebca4d`, 2026-11-06). 1.36 체크섬 상한은 upstream도 **1.36.5** 그대로다.

| 커밋 | 내용 | 이 클러스터 영향 |
|---|---|---|
| `42aebca4d` (#13719) | ansible-core 2.19+에서 etcd 인증서가 매 실행 재발급되던 버그 수정 | Phase 1 1차 실행 때 etcd admin·member 인증서 재발급(타임라인 2026-10-21)이 이 버그로 보인다. 받는 게 좋다 |
| `1beca518d` (#13661) | Cilium 1.20.2 → 1.20.3, cilium-envoy 1.37 → 1.38 | 인벤토리에 `cilium_version` 오버라이드 없음 → upgrade-cluster 때 같이 바뀐다 |
| `96578b96f` (#13645) | 패치 체크섬 추가. containerd 최신 2.3.5 → **2.3.7** | `containerd_version`이 체크섬 첫 키라 같이 바뀐다 (오버라이드 없음) |
| `ca3953640` (#13656) | `system_upgrade_reboot: always`가 apt에서도 동작 | `system_upgrade` 미사용. 영향 없음 |
| `637869c3b` | exoscale terraform | 영향 없음 |

etcd(3.6.15), kube-vip(1.0.3)은 변화 없다.

| 안 | 내용 | 장점 | 단점 |
|---|---|---|---|
| **A (추천)** | submodule 올린 뒤 `kube_version: 1.35.9` 그대로 upgrade-cluster 1회 → Cilium 1.20.3·containerd 2.3.7·etcd 인증서 수정 먼저 적용, 안정 확인 후 Phase 2 | 패치급 변경을 1.36과 분리. Phase 2 실패 시 원인 분리 쉬움 | 중단 1회 추가 |
| B | submodule 올리고 Phase 2에서 한 번에 | 중단 1회 | CNI·런타임·K8s minor 동시 변경 |
| C | submodule 그대로 Phase 2 | 변경 최소 | etcd 인증서 재발급 버그 그대로 |

**Argo Rollouts.** 안정판은 v1.10.2(2026-11-04)·v1.9.3까지 e2e 1.32–1.35. 1.36을 테스트한 건 **v1.11.0-rc1**(2026-11-05, 1.34–1.37)뿐이다. Pluto 1.36 통과(사용 API 문제 없음)라 차단하지 않는다. **추천:** Phase 2를 막지 않고 직후 Rollout 컨트롤러 로그·Rollout 리소스 상태를 확인한다. v1.11.0 GA가 나오면 별도로 올린다.

**kube-vip.** 변경 없음. Phase 2 직후 VIP 응답 확인 (기존 계획 유지).

### 1.36 deprecation·removal 대조 (2026-10-20 확인)

근거는 [CHANGELOG-1.36.md](https://github.com/kubernetes/kubernetes/blob/master/CHANGELOG/CHANGELOG-1.36.md)의 "Changelog since v1.35.0"이다. Phase 2에만 해당한다. Phase 2 직전에 1.36.x 패치 노트를 다시 본다.

| 변경 | 이 클러스터 | 판정 |
|---|---|---|
| Service `.spec.externalIPs` deprecated (경고만, 제거 아님) | `istio-system/istio-ingressgateway`가 사용 (`infra/k8s-workstation-system/src/components/istio/istio.helm-chart.component.ts`의 `externalIPs: [args.workstationIpV4Address]`) | ⚠️ 1.36에서는 경고만 나온다. 제거 시점이 정해지면 LoadBalancer IP(Cilium L2, `loadBalancerIPs: true`)만으로 충분한지 검토하는 후속 이슈로 분리 |
| `gitRepo` volume 플러그인 기본 비활성 | 사용 Pod 0개 | ✅ |
| kubeadm flex-volume 지원 제거, in-tree Portworx 제거 | flexVolume PV 0개, Longhorn CSI 사용 | ✅ |
| 제거된 feature gate (`WatchFromStorageWithoutResourceVersion`, `HonorPVReclaimPolicy`, kubeadm `ControlPlaneKubeletLocalMode` 등) | kubelet `featureGates` 없음, apiserver `--feature-gates` 없음, 인벤토리에 feature gate 오버라이드 없음 | ✅ |
| kubelet deprecated 설정 플래그 제거 | 1.37로 연기됨 | ✅ (1.37 이슈에서 다시 확인) |
| kubeadm: etcd < 3.6 미지원 | Kubespray가 1.35·1.36 모두 etcd 3.6.x (`etcd_supported_versions`, host 배포) | ✅ |
| kubeadm 설정 API | Kubespray 템플릿이 이미 `kubeadm.k8s.io/v1beta4` | ✅ |
| `StrictIPCIDRValidation` 기본 활성 (IP·CIDR 앞자리 0 거부) | 인벤토리 CIDR·IP는 env 주입, 앞자리 0 표기 없음 | ✅ |
| 메트릭 이름 변경·제거 (`volume_operation_total_errors` → `volume_operation_errors_total`, cadvisor `container_cpu_load_average_10s` 등) | `infra`·`common`에서 해당 메트릭 참조 없음 | ✅ |
| `scheduling.k8s.io/v1alpha1` Workload, `SnapshotMetadataService` v1alpha1, `WebhookAdmissionConfiguration` v1alpha1 제거 | 사용 안 함 (Pluto 1.36 통과) | ✅ |

### 노드·Kubespray 설정 대조 (2026-10-20 확인)

| 항목 | 실측 | Kubespray 기본값 | 판정 |
|---|---|---|---|
| cgroup | `/sys/fs/cgroup`이 `cgroup2fs`, kubelet `cgroupDriver: systemd` | `kubelet_fail_cgroup_v1: true` | ✅ v2라 충돌 없음 |
| swap | kubelet `failSwapOn: true`로 정상 기동 중 (swap 꺼짐) | `kubelet_fail_swap_on: true` | ✅ |
| containerd | 2.3.5 | `release-2.32` 체크섬 최신값 2.3.5 | ✅ 업그레이드 중 교체 없음 |
| kube-vip | v1.0.3 static Pod | `kube_vip_version: 1.0.3` | ✅ 버전 변화 없음 |
| nvidia 런타임 (sysbox는 2026-11-06 제거) | `containerd_additional_runtimes`로 등록 (`SystemdCgroup: 'true'`, `group_vars/all/all.yml`) | — | ✅ Kubespray가 containerd 설정을 다시 써도 인벤토리 값으로 유지 |

### drain 정책 (2026-10-20 확정)

| 선택지 | 내용 | 비고 |
|---|---|---|
| 기본 drain | `drain_nodes: true`, timeout 360s | Longhorn·PDB에 걸려 실패 가능. 실패 시 `upgrade_node_fail_if_drain_fails: true`라 중단 |
| drain 생략 | `-e drain_nodes=false` | 단일 노드에서 evict는 어차피 같은 노드에 재스케줄. 재시작 시 기존 Pod는 kubelet 재기동 후 유지됨. 재부팅 이슈와 동일하게 drain 없는 경로로 이미 검증된 적 있음 |
| 수동 선행 | 큰 쓰기 워크로드(qBit, Coder 등)를 먼저 scale 0 | 볼륨 detach로 replica 1 위험 감소 |

**추천:** Phase 1에서 drain 생략 + 쓰기 큰 워크로드 scale 0으로 시작해 영향 관찰. 확정은 Phase 0 마지막에.

**결정 (2026-10-20):** drain 생략(`-e drain_nodes=false`) + 아래 선행 정지.

| 대상 | 방법 | 이유 |
|---|---|---|
| Coder 워크스페이스 | Coder UI 또는 `coder stop <workspace>`. `kubectl scale`은 Coder 상태와 어긋나므로 쓰지 않는다 | Longhorn PVC 3개(data·docker·home)에 쓰기가 많다. `coder` Deployment(컨트롤 플레인)만 0으로 내리면 워크스페이스 Pod는 그대로 돈다 |
| qBittorrent | `kubectl scale --replicas=0` | PVC 4개, 다운로드 쓰기 |
| Coder 서버·postgres | 유지 | 쓰기가 적고, 워크스페이스 stop·start에 필요 |

### 실행 위치 (2026-10-20 결정: 메인 PC)

평소 작업 세션은 Coder 워크스페이스(Sysbox) 안의 devcontainer다. 여기서 `kubespray:upgradeCluster`를 돌리면 kubelet·containerd 재시작이나 워크스페이스 정지 때 Ansible도 같이 죽고, 클러스터가 반쯤 업그레이드된 상태로 남을 수 있다. 위의 선행 정지 대상에 워크스페이스가 들어가므로 같은 세션에서는 실행할 수 없다.

| 안 | 내용 | 판단 |
|---|---|---|
| **A (선택)** | 메인 PC에서 Ansible 실행 | 클러스터와 완전히 분리 |
| B | 노드 호스트에 SSH 후 호스트 tmux에서 실행 | 호스트에 Ansible·레포 필요 |
| C | 워크스페이스 devcontainer에서 실행 | 워크스페이스가 흔들리면 중단. 배제 |

메인 PC 준비 (당일 전에 완료):

- [x] 레포 클론 + `git submodule update --init ansible/third_party/kubespray` (현재 커밋 `867694464`) — 2026-10-21 커밋 일치, 로컬 변경 없음
- [x] Python venv에 `requirements.txt` 설치 (ansible 12.3.0, ansible-core 2.19.x) — 2026-10-21 `.venv`에 ansible 12.3.0 / core 2.19.14
- [x] devcontainer `.env`의 `WORKSTATION_*` 변수와 SSH 키(`WORKSTATION_SSH_PRIVATE_KEY_FILE_ABSOLUTE_PATH`)를 메인 PC로 옮겨서 셸 env로 로드
- [x] SSH 접속 확인: `WORKSTATION_DOMAIN_IPTIME` + `WORKSTATION_BOOTSTRAP_NODE_0_EXTERNAL_SSH_PORT` (22번은 막혀 있음). 사내망에서 DDNS hairpin이 안 되면 `ansible_host`를 노드 내부 IP로 덮어쓴다
- [x] 리허설: `ansible -i ansible/workstation/inventory/inventory.ini all -m ping -b` — 2026-10-21 `pong` (become 포함)
- [x] `kubectl` (kubeconfig)도 메인 PC에서 동작하는지 확인. 업그레이드 직후 검증을 워크스페이스 재기동 전에 해야 한다

### Phase 1 — 1.35.4 → 1.35.9 (패치, 절차 리허설)

1. `k8s-cluster.yml`의 `kube_version`을 `1.35.9`로 변경
2. `pnpm kubespray:upgradeCluster` 실행 (필요 시 `-e drain_nodes=false`)
3. 검증 (아래 공통 체크리스트)
4. 1~3일 관찰. 문제 없으면 Phase 2

2026-10-20 확정 절차 (위 1~4를 대체하지 않고 구체화):

1. 워크스페이스 세션에서 `kube_version: 1.35.9` 변경을 커밋·푸시 (메인 PC가 같은 커밋을 쓰도록)
2. 메인 PC에서 etcd 스냅샷 재생성 → 호스트 밖 보관
3. Coder 워크스페이스 stop, qBittorrent scale 0
4. 메인 PC에서 `pnpm kubespray:upgradeCluster -e '{"drain_nodes": false}'` (`-e drain_nodes=false`는 문자열로 들어가 ansible-core 2.19에서 `Conditionals must have a boolean result`로 실패한다) (pnpm이 없으면 `package.json`의 같은 `ansible-playbook` 명령)
5. 메인 PC `kubectl`로 공통 체크리스트 중 노드·kube-system·Cilium·Longhorn 먼저 확인
6. qBittorrent scale 1, Coder 워크스페이스 start → 나머지 체크리스트 (Sysbox 워크스페이스 기동 포함)

### Phase 2 — 1.35.9 → 1.36.5 (minor)

Kata 실사용 이상 없음 확인, Sysbox 스택(템플릿·lxcfs·Sysbox·generic-device-plugin) 제거 모두 2026-11-06 완료. 선행 조건 충족. 착수일은 사용자 결정.

1. 사전 재확인: Phase 1 결과, Sysbox 스택 제거 완료, submodule 변경 여부, 새 릴리스 노트(1.36.x 패치)
2. `kube_version`을 `1.36.5`로 변경
3. `pnpm kubespray:upgradeCluster`
4. 공통 체크리스트 + 1.36 신규 deprecation 경고 로그 확인
5. 로컬 `kubectl` skew 경고 해소 확인

### Phase 3 — 후속 정리

- [x] Nova 진단 재생성 — 2026-11-06. apiserver·scheduler·controller-manager는 v1.36.5 → 최신 v1.37.2로 남음 (1.37 범위)
- [x] `docs/diagnosis` 재생성, Pluto target `1.37.0`으로 갱신 — 2026-11-06
- [x] Sysbox·Longhorn·Cilium 등 호환성 표 확정본 반영 — 2026-11-06
- [x] 1.37 업그레이드는 별도 이슈로 분리 — 범위 밖으로 두고 필요 시 등록 (2026-11-06)

### 공통 검증 체크리스트 (각 Phase 직후)

- [ ] `kubectl get nodes` Ready, 버전 일치
- [ ] kube-system Pod 전부 Running, 재시작 횟수 급증 없음 (apiserver·etcd·kube-vip VIP 응답)
- [ ] Cilium: `cilium status` 정상, Service·NodePort·L2 announcement(LoadBalancer IP) 동작
- [ ] Longhorn: 모든 볼륨 attached/healthy, CSI Pod 정상, 새 PVC 생성·attach 테스트
- [ ] Istio ambient: ztunnel·istio-cni Ready, `coder`·`goldilocks`·`monitoring` Pod에 `15008` listen (2026-10-12 이슈 검증 방법)
- [ ] Coder 외부 접속 200, Kata RuntimeClass 워크스페이스 기동·내부 Docker 실행 (Sysbox 제거 후면 Sysbox 검증은 해당 없음)
- [ ] Vault `VaultConnection` Healthy, VSO 동기화
- [ ] 모니터링 스택(VM·Grafana·OTel) 수집 재개, 알림 오탐 정리
- [ ] GPU: nvidia device plugin·dcgm-exporter 정상, GPU 워크로드 1개 기동
- [ ] `pulumi preview` (`k8s-workstation-system`, `k8s-workstation-tools`) 드리프트 없음

### 롤백

kubeadm은 minor 다운그레이드를 지원하지 않는다. 실패 시 복구는 (1) 같은 minor 내 재실행, (2) etcd 스냅샷 복원, (3) 하드 백업 기반 재구축 순이다. 따라서 Phase 2 전에 etcd 복원 절차를 한 번 문서로 확인해 둔다.

## 수용 기준

- [x] 서버 버전 v1.36.x, `kubectl version` skew 경고 없음 — 2026-11-06
- [x] 공통 검증 체크리스트 전부 통과 — 2026-11-06
- [x] `k8s-cluster.yml`의 `kube_version`이 실제 버전과 일치 — 2026-11-06
- [x] 호환성 확인 결과가 이 문서에 기록됨 — 2026-11-06

## 범위 밖

- Kubernetes 1.37 업그레이드 (별도 이슈)
- Sysbox 스택 제거 ([Sysbox 대체](../resolved/2026-10-24-sysbox-runtime-replacement.md). 2026-11-06 완료)
- Cilium 1.21, CoreDNS·nodelocaldns·kube-vip 이미지 최신화 (Nova 항목. K8s 업그레이드와 분리해 순차 진행)
- 노드 증설·HA 구성

## 타임라인

| 일시 | 내용 |
|---|---|
| 2026-10-13 | 등록. 현황 실측(노드·Kubespray 지원 버전·CNI) 후 2단계(1.35.9 → 1.36.5) 계획 작성 |
| 2026-10-13 | Phase 1 착수일을 2026-10-30으로 확정. 그 전에 Phase 0(백업·etcd 스냅샷·호환성 표·drain 정책) 완료 |
| 2026-10-13 | Sysbox 공식 지원은 K8s 1.32~1.35뿐 ([install-k8s.md](https://github.com/nestybox/sysbox/blob/master/docs/user-guide/install-k8s.md)). 1.36 요청 [#1036](https://github.com/nestybox/sysbox/issues/1036)은 open. Phase 2 착수 금지. K8s 1.35는 2026-12-28 maintenance, EOL 2027-02-28. 2027-01-15까지 1.36 지원이 없으면 Sysbox를 버리고 다른 런타임으로 이전 |
| 2026-10-15 | Longhorn 볼륨 엔진 `v1.13.0`은 10-13 일괄 완료로 종료. 수요일 분할 일정·Phase 1 겹침 회피 문구 제거. Jellyfin VolumeSnapshot clone PVC는 pCloud 백업 이슈와 분리 |
| 2026-10-20 | Phase 0 진행. 사용자 하드 백업 완료, 1인 클러스터라 사전 공지 생략. 호환성 표 작성: Phase 1 차단 없음, Phase 2 차단은 Sysbox뿐. Argo Rollouts v1.10.1(e2e 1.35까지)·kube-vip은 Phase 2 전후 재확인 |
| 2026-10-20 | 1.36 deprecation·removal 대조, 노드·Kubespray 설정 대조 완료. 차단 항목 없음. istio-ingressgateway의 Service `externalIPs`는 1.36에서 경고만 나오며, 제거 일정이 나오면 후속 이슈로 분리 |
| 2026-10-20 | etcd 스냅샷 생성·검증(revision 82072356), 현재 클러스터 상태·이미지 기록. 저장 위치는 `tmp/etcd-snapshot/` (같은 디스크라 호스트 밖 복사는 사용자 몫). Phase 1 당일 재스냅샷 예정 |
| 2026-10-20 | drain 정책 확정(drain 생략 + Coder 워크스페이스 stop + qBit scale 0). 작업 세션이 Coder 워크스페이스 안의 devcontainer라서 Ansible 실행 위치를 메인 PC로 확정. 메인 PC 준비 항목 추가. 작업 시간대는 미정 |
| 2026-10-20 | 작업 시간대 항목은 1인 클러스터라 해당 없음으로 정리. 남은 Phase 0 항목은 메인 PC 준비, 당일 etcd 재스냅샷 |
| 2026-10-20 | 10-20 etcd 스냅샷 호스트 밖 복사 완료 (사용자) |
| 2026-10-21 | 10-20 스냅샷 로컬 사본(`tmp/etcd-snapshot/`)이 없어진 것 확인. 메인 PC(현재 작업 환경)에서 etcd 스냅샷 다시 뜸: `tmp/snapshots/etcd-pre-1.35.9-20261021-225644/` (revision 82660233, 노드 원본과 sha256 일치, 노드 `/tmp` 임시 파일 삭제). Phase 1 당일 재스냅샷은 그대로 진행 |
| 2026-10-21 | 메인 PC 준비 완료: env·SSH 키 로드, SSH(외부 포트)·sudo 비밀번호 없음, `.venv` ansible 12.3.0 / core 2.19.14, `ansible ... -m ping -b` pong, `kubectl` 동작, submodule `867694464` 일치. 남은 Phase 0 항목은 당일 etcd 재스냅샷뿐 |
| 2026-10-21 | Phase 1 앞당겨 실행 (메인 PC). Coder `Primary` stop, qBit scale 0 후 etcd 재스냅샷(revision 82666199). 1차 `-e drain_nodes=false`는 drain 조건식에서 실패(문자열 → ansible-core 2.19 boolean 강제). rescue로 uncordon, 노드 v1.35.4 유지. 그 전 단계에서 etcd admin·member 인증서 재발급(CA 동일), `resolved.conf.d/kubespray.conf` 재작성 |
| 2026-10-21 | 2차 `-e '{"drain_nodes": false}'` 성공 (failed=0). 노드·apiserver·controller-manager·scheduler v1.35.9, uncordon 확인. 비정상 Pod 없음, Cilium OK, LB IP 유지, Longhorn 16 attached healthy(qBit 복구 후), CSI sidecar·kube-vip·cilium-operator 재시작 +1~2(apiserver 교체 시 리더 선출), VaultConnection valid, GPU allocatable 1, ambient `15008` LISTEN(coder·goldilocks·loki-canary 등), Coder `/healthz` 200. qBit scale 1 복구. 남은 확인: 워크스페이스 Start 후 Sysbox·내부 Docker, `pulumi preview` 드리프트, 1~3일 관찰 |
| 2026-10-21 | Coder `Primary` Start: `sysbox-runc` Pod Running, 내부 Docker 29.7.1(cgroup v2) `hello-world` OK. `pulumi preview --refresh` 3스택(system·tools·apps) 모두 성공. 업그레이드 관련 드리프트 없음. 남은 차이는 무관: TTL로 지워진 sftp keys-bootstrap Job 재생성(tools qbittorrent, apps jellyfin), Vault `GroupAlias` 2개 create(system, System User·System Manager OIDC alias), Cloudflare `ZeroTrustDeviceDefaultProfile` update(tools, secret 필드). `pulumi up`은 하지 않음. Phase 1 남은 일은 1~3일 관찰 |
| 2026-10-21 | 관찰은 며칠 더 이어가기로 결정 (사용자). 클라이언트 1.37 skew 경고는 Sysbox 1.36 지원 전까지 감수. tools 스택 vikunja 차트 등 무관 변경은 당분간 무시 |
| 2026-10-21 | 관찰 기간 3일로 확정. 2026-10-24에 관찰 종료 확인 |
| 2026-10-23 | 관찰 중 점검: 07:00 KST 리더 선출 컨트롤러 일제 재시작은 업그레이드와 무관. 라우터 재부팅 링크 끊김 → 노드 IP 제거 → apiserver↔etcd 단절이 원인 (업그레이드 전부터 발생, 현재 상태 표의 controller-manager·scheduler 재시작 수도 같은 원인). 후속은 [라우터 재부팅 링크 끊김](../resolved/2026-10-23-router-reboot-link-flap-leader-election.md). Phase 1 관찰 판정에서 제외 |
| 2026-10-23 | 라우터 재부팅 링크 끊김 이슈 해결 → [resolved](../resolved/2026-10-23-router-reboot-link-flap-leader-election.md). 07:00 KST 컨트롤 플레인 재시작은 더 이상 관찰 노이즈로 보지 않음 |
| 2026-10-24 | Phase 1(1.35.9) 관찰 종료. 특이사항 없음 (사용자 확인). 10-23 07:00 리더 선출 재시작은 라우터 링크 끊김으로 판정 제외. Phase 2(1.36)는 Sysbox 1.36 지원 확인(2027-01-15) 전 착수 금지 유지 |
| 2026-10-24 | Sysbox 1.36 공식 지원 없음 재확인. 대체 런타임 선정을 [Sysbox 대체 런타임](../resolved/2026-10-24-sysbox-runtime-replacement.md)으로 분리 (추천 Kata, 2026-12 PoC). 2027-01-15 판단은 그 PoC 결과와 함께 |
| 2026-10-31 | 사용자: Kata 베이스 재구성 완료. Sysbox는 당장 유지. 2026-11-06까지 이상 없으면 Sysbox 스택 제거 후 Phase 2. 2027-01-15 지원 대기는 폐기 |
| 2026-10-31 | 현재 상태 표 갱신: 노드 v1.35.9, Cilium hostNamespaceOnly, 운영 런타임 Kata(`Primary-Kata`). 호환성 표 Sysbox는 잔존·제거 선행 |
| 2026-11-04 | active 점검: 노드 v1.35.9 Ready, Kata `Primary-Kata` Running, Sysbox 워크스페이스 Pod 없음·옛 PVC 3개 Bound. 호환성 표 Istio 1.30.6→1.30.7 (클러스터 pilot/proxyv2 일치) |
| 2026-11-06 | [Sysbox 대체](../resolved/2026-10-24-sysbox-runtime-replacement.md): Kata 실사용 이상 없음 확인. Sysbox 제거 착수일을 **2026-11-08**로 확정. Phase 2는 그 제거 완료 후 |
| 2026-11-06 | [Sysbox 대체](../resolved/2026-10-24-sysbox-runtime-replacement.md): 사용자 결정으로 Sysbox 제거를 11-08에서 오늘로 당겨 착수. Phase 2는 제거 적용 완료 후 |
| 2026-11-06 | Sysbox 스택 제거 완료. Phase 2 선행 조건 충족. 착수일은 사용자 결정 |
| 2026-11-06 | 본문의 Sysbox "2026-11-08 제거 착수" 표기를 11-06 완료 기준으로 정리. 클러스터 실측: 노드 v1.35.9 Ready, RuntimeClass `kata`·`nvidia*`만, 비정상 Pod 없음 |
| 2026-11-06 | Phase 2 사전 확인: Kubespray upstream 5커밋(etcd 인증서 재발급 수정, Cilium 1.20.3, containerd 2.3.7). 1.36 상한 1.36.5 유지. 추천 A(submodule 갱신 + 1.35.9 재적용 선행). Argo Rollouts 안정판은 아직 1.36 미테스트(v1.11.0-rc1만), 비차단 |
| 2026-11-06 | 추천 A 실행 (사용자 결정). submodule `867694464` → `42aebca4d`. 22:04 KST etcd 스냅샷(revision 98306808, 2828 keys, 180 MB, 노드 원본과 sha256 일치) → `tmp/snapshots/etcd-pre-cilium-1.20.3-20261106-220359/`. Coder 워크스페이스는 이미 정지, qBit scale 0 |
| 2026-11-06 | `pnpm kubespray:upgradeCluster -e '{"drain_nodes": false}'` (kube 1.35.9 유지) 성공: ok=671 changed=63 failed=0. containerd 2.3.7, Cilium·operator 1.20.3, cilium-envoy 1.38. **etcd admin·member 인증서는 이번에도 재발급**(22:17, CA `ca.pem` 2026-06-17 그대로, etcd active) — #13719 수정 후에도 재발생. 다음 실행에서 또 재발급되는지 보고, 되면 원인 확인 |
| 2026-11-06 | 검증: 노드 Ready v1.35.9, 비정상 Pod 0, 컨트롤 플레인 재시작 증가 없음, `cilium-dbg status` OK, LB IP 유지, Longhorn 16 attached healthy(qBit 복구 후), ztunnel·istio-cni Running, coder·goldilocks·loki 15008 LISTEN, VaultConnection valid, GPU allocatable 1, Coder `/healthz` 200. qBit scale 1 복구. Warning 이벤트는 재시작 중 프로브 실패·Longhorn 엔진 재attach 중 snapshot 삭제 지연뿐. 남은 확인: `pulumi preview` 드리프트, Coder 워크스페이스 Start(Kata) 후 내부 Docker, 관찰 후 Phase 2 |
| 2026-11-06 | `pulumi preview --refresh` 3스택 성공: system 263 unchanged, tools·apps는 TTL로 지워진 sftp keys-bootstrap Job 재생성 1건씩(qbittorrent, jellyfin, 10-21과 같은 무관 차이). 재적용 관련 드리프트 없음. `pulumi up` 안 함. 남은 확인: Coder 워크스페이스(Kata) Start 후 내부 Docker, 관찰 후 Phase 2 |
| 2026-11-06 | Coder 워크스페이스(Kata) Start: Pod Running(restarts 0, istio-proxy sidecar), 게스트 커널 6.18.35, 내부 Docker 29.7.1(cgroup v2, overlayfs) `hello-world` OK. 재적용 검증 완료. 남은 일: 관찰 후 Phase 2 |
| 2026-11-06 | Phase 2 실행 (관찰 생략, 사용자 결정). 1.36.1~1.36.5 패치 노트 차단 없음, etcd 복원 절차를 `/etc/etcd.env` 기준으로 재확인·문서화. 22:31 KST etcd 스냅샷(revision 98327021, 2953 keys, sha256 일치) → `tmp/snapshots/etcd-pre-1.36.5-20261106-223129/`. 워크스페이스 stop, qBit scale 0 → `kube_version: 1.36.5` → `pnpm kubespray:upgradeCluster -e '{"drain_nodes": false}'` 성공 (ok=676 changed=64 failed=0) |
| 2026-11-06 | Phase 2 검증: 서버·노드 v1.36.5, 클라이언트 v1.37.2 skew 경고 없음. 비정상 Pod 0, 컨트롤 플레인·CoreDNS 교체, kube-vip VIP `/readyz` 200, Cilium OK·LB IP 유지, Longhorn 16 attached healthy, ambient 15008 LISTEN(coder·goldilocks·loki), VaultConnection valid, GPU 1, Coder `/healthz` 200, Kata 워크스페이스 기동·내부 Docker 29.9.3 `hello-world` OK. Argo Rollouts v1.10.2는 apiserver 교체 중 lease 조회 에러 후 리더 재획득, 이후 에러 0. deprecated API 요청은 core `v1 Endpoints`뿐(제거 예정 없음). `pulumi preview --refresh` 3스택: system 263 unchanged, tools·apps는 sftp keys-bootstrap Job 재생성 1건씩(기존 무관 차이). etcd admin·member 인증서는 **세 번째 연속 재발급** (#13719 반영 후에도) — 원인 확인 필요 |
| 2026-11-06 | etcd 인증서 반복 재발급 원인 확인: Kubespray 기본값 `force_etcd_cert_refresh: true` (버그 아님). 위 "#13719로 해결" 기대는 틀림. [별도 이슈](2026-11-06-etcd-cert-regeneration-on-kubespray-run.md)로 분리 |
| 2026-11-06 | Pluto target `1.36.0` → `1.37.0` (`.devcontainer/commands/initializeCommand.sh`, `scripts/generate-pluto-diagnosis.script.ts` 기본값). Pluto 1.37 기준 deprecated·removed API 없음. Nova 재생성. 사용자 결정으로 해결 처리·아카이브 |
