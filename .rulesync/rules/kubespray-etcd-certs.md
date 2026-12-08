---
root: false
targets:
  - '*'
description: Kubespray 실행 시 etcd leaf Gen_certs changed는 force_etcd_cert_refresh 기본 true라 정상. false로 고치지 말 것
globs:
  - ansible/**
cursor:
  alwaysApply: false
  description: Kubespray 실행 시 etcd leaf Gen_certs changed는 force_etcd_cert_refresh 기본 true라 정상. false로 고치지 말 것
  globs:
    - ansible/**
---

# Kubespray etcd 인증서 재발급

Kubespray를 돌리면 `etcd : Gen_certs`가 changed로 나오고 `/etc/ssl/etcd/ssl/` admin·member·node leaf mtime이 갱신될 수 있다. **버그가 아니다.**

- 원인: upstream `force_etcd_cert_refresh: true` (파일 있어도 재발급)
- 이 레포 결정 (**A**, 2026-12-08): 기본값 유지. 인벤토리에 `false` 오버라이드 **넣지 않는다**
- 실측: leaf만 바뀌고 etcd 유닛 재시작은 안 함 (단일 노드)
- `false`로 바꾸면 duration을 줄일 때 만료 갱신을 따로 챙겨야 한다

상세: `docs/issues/resolved/2026-11-06-etcd-cert-regeneration-on-kubespray-run.md`
