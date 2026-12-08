# VPA 월간 리소스 재조정

| 항목 | 내용 |
|---|---|
| **주기** | **매월 초** |
| **다음** | **2027-01 초** |
| **영역** | workstation 클러스터 워크로드 requests/limits · Pulumi IaC |
| **관련 코드** | `infra/k8s-workstation-{system,tools,apps}`, `common/custom-resources/.../sftp.v3.component.ts` |
| **이력** | [1·2차 스냅·패치 기록](../issues/resolved/2026-09-08-vpa-resource-rightsizing-followup.md) · [Goldilocks+VPA 배포](../issues/resolved/2026-09-08-goldilocks-vpa-deploy.md) |
| **관련** | [PriorityClass·eviction](../issues/active/2026-09-13-priority-class-resource-protection.md) — 축출 순서. request는 여기 |

마감 조건 없음. 매월 돌리고 `다음`·`docs/schedule.md`만 갱신한다.

## 정책

- **메모리**: VPA `target`(+ 필요 시 `upperBound`) 기준 IaC `requests` 조정. request ≤ limit.
- **CPU**: VPA target idle 편향(~15–25m) → 기존 CPU request/limit 유지. limit < target일 때만 limit 올림.
- **버스티** (jellyfin, qbittorrent, coder): upperBound·Grafana 피크와 교차 확인 후 축소/증가. 피크 여유는 유지 가능.
- **축소**: 두 주기 연속 OVER일 때만. 한 주기 OVER·재시작 직후 짧은 윈도는 보류.
- **바닥값**: target `100Mi` / `15m`은 recommender 바닥. 실사용이 더 낮다는 뜻만 있음 → 판단하지 않음.
- **CronJob**: upperBound 스파이크 무시. target만, limit은 target ≈ 2배.
- **범위 밖**: 차트/CR에 resource values 없는 것(Longhorn CSI·UI, Authentik outpost 등). VPA updater/admission Off 유지. CPU 일괄 축소 금지.

## 체크리스트

- [ ] `kubectl get vpa -A` / Goldilocks UI로 추천 성숙도 확인
- [ ] requests vs target 갭 재분석
- [ ] jellyfin / qbittorrent / coder — Grafana·실사용 피크 교차
- [ ] 직전 주기 OVER 후보 — 두 번째 OVER면 축소 (2027-01: grafana 1차 OVER 재확인)
- [ ] missing requests 중 IaC로 건드릴 수 있는 것만 선별
- [ ] 안전 항목만 Pulumi 패치 → `pulumi up` → Ready 확인
- [ ] 본문 `다음` + `docs/schedule.md` 다음 달로 갱신
- [ ] 아래 **실행 로그**에 한 줄 append

## 2026-12-08 3차 스냅 (요약)

OOMKilled 없음. CPU 변경 없음.

| 방향 | 컨테이너 | request / limit → | VPA target / upper · live | 결정 |
|---|---|---|---|---|
| OVER×2 | vault | 384/512 → **192/256** | 156/158 · ~113Mi | **축소** |
| OVER×2 | argo applicationset | 320/384 → **160/192** | 121/123 · ~91Mi | **축소** |
| OVER×2 | reloader | 224/320 → **160/224** | 138/140 · ~106Mi | **축소** |
| request&lt;target | argo server | 192/256 → **256/320** | 237/241 | **상향** |
| OVER×1 | grafana | 896/1280 유지 | 335/341 · ~280Mi | 보류 (10-30 UNDER 직후 첫 OVER) |
| OVER 정책 | qbittorrent | 512/2Gi 유지 | 138/266 · ~94Mi | 유지 (재해시 여유) |
| OVER 정책 | coder | 1Gi/2Gi 유지 | 422/429 · ~275Mi | 유지 (피크 여유) |
| OK | jellyfin | 640/3Gi 유지 | 640/654 · ~503Mi | 유지 |
| FLOOR UNDER | cloudflared | 32/128 유지 | 100(바닥) · ~20Mi | 유지 |
| OVER×1 | loki-sc-rules | 160/192 유지 | 105/107 | 보류 (첫 OVER) |

Missing(Longhorn CSI·UI, Authentik outpost, CronJob orchestrator 미실행): IaC values 없거나 Cron 정책 → 미패치.

`k8s-workstation-system` prod `pulumi up`: Release 3 updated (vault·argo-cd·reloader). Pod Ready 확인.

## 실행 로그

| 일시 | 요약 |
|---|---|
| 2026-10-05 | 1차. 메모리 중심 IaC. 상세는 이력 이슈 |
| 2026-10-12 | 중간 스냅. 상세는 이력 이슈 |
| 2026-10-30 | 2차. grafana·jellyfin·vmsingle UNDER만 반영. OVER(vault·applicationset·reloader) 보류 |
| 2026-12-08 | 3차. vault·applicationset·reloader 축소, argo server 상향. grafana·qBit·coder 보류. system#prod 3 Release updated |
