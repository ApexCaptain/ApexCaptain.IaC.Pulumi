# 호스트 inotify 한도 — Kata sandbox `too many open files`

| 항목 | 내용 |
|---|---|
| **등록일** | 2026-12-08 |
| **해결일** | 2026-12-08 |
| **영역** | workstation-0 호스트 sysctl · Coder Primary-Kata (`runtimeClass: kata`) |
| **관련 코드** | `ansible/workstation/roles/configure-inotify/`, `ansible/workstation/pre-configure.yml` |
| **상태** | **해결** |

## 해결 요약

`fs.inotify.max_user_instances` 기본 128이 containerd/Kata shim watcher 생성에 부족. 호스트를 1024로 올리고 Ansible `configure-inotify` 역할로 고정. Primary-Kata Pod `2/2 Running` 확인.

## 배경

Coder UI는 workspace Running이지만 agent 미연결. 리소스 그래프 비어 있음.

## 문제

- Pod `Init:0/3` ~40분. PVC attach/mount 정상.
- 이벤트: `FailedCreatePodSandBox` … `Creating watcher returned error too many open files`
- 호스트: `max_user_instances=128`, `max_user_watches=379629`, file-nr는 여유.

## 조치

1. `/etc/sysctl.d/99-k8s-inotify.conf` — instances **1024**, watches **524288**, `sysctl -p`
2. stuck Pod 삭제 → 재생성 후 Ready
3. Ansible role `configure-inotify`를 `pre-configure`에 추가 (재설치·재부팅 대비)

## 타임라인

| 일시 | 내용 |
|---|---|
| 2026-12-08 | Primary-Kata agent 미연결 보고. sandbox EMFILE 확인 |
| 2026-12-08 | 호스트 sysctl 상향 + Pod 재생성. Running 확인. Ansible·이슈 반영 |
