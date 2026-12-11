/**
 * Helm 차트·컨테이너 이미지 버전 SSOT.
 *
 * 같은 소프트웨어 버전은 여기 상수 하나만 참조한다. 값을 바꾸면 이 상수를 쓰는 모든 스택을 preview한다.
 * floating 태그(busybox 등)는 아직 여기로 옮기지 않았다.
 * @see docs/issues/resolved/2026-10-17-version-pin-ssot.md
 */

/** Vault 서버·CLI 공통. provider `vaultVersionOverride`, Helm `server.image.tag`, Job 이미지가 모두 이 값을 쓴다. */
export const vaultVersion = '2.0.4';

/** Istio 차트 = control plane = sidecar proxyv2. 올린 뒤에는 sidecar 워크로드를 재시작한다. */
export const istioVersion = '1.32.1';

export const helmChartVersions = Object.freeze({
  gpuOperator: 'v26.7.3',
  certManager: 'v1.21.3',
  snapshotController: '5.4.1',
  vault: '0.35.0',
  istio: istioVersion,
  postgresqlOperator: '0.30.0',
  redisOperator: '0.28.0',
  longhorn: '1.13.0',
  authentik: '2026.11.0',
  vpa: '5.2.1',
  goldilocks: '11.3.2',
  vaultSecretOperator: '1.6.2',
  reloader: '2.2.21',
  argoRollouts: '2.43.12',
  argoCd: '10.20.9',
  opentelemetryOperator: '0.131.0',
  victoriaMetrics: '0.53.0',
  loki: '22.0.0',
  tempo: '3.2.2',
  grafana: '15.0.0',
  jellyfin: '3.7.0',
  coder: '2.40.1',
  vikunja: '0.16.0',
} as const);

export const containerImages = Object.freeze({
  vault: `hashicorp/vault:${vaultVersion}`,
  alpine: 'alpine:3.21',
  atmozSftp:
    'atmoz/sftp:alpine@sha256:a6cb3eb29202ca7f57e73bb7e527286e66e0e822fff65609207c7e0ef2d135a3',
  alpineK8s: 'docker.io/alpine/k8s:1.35.4',
  argoCdRedis: 'quay.io/opstree/redis:v7.0.15',
  otelCollectorContrib:
    'ghcr.io/open-telemetry/opentelemetry-collector-releases/opentelemetry-collector-contrib:0.156.0',
  vuetorrentMod: 'ghcr.io/vuetorrent/vuetorrent-lsio-mod:2.36.1',
  /**
   * qBittorrent NordLynx sidecar. floating `:v3` 금지 —
   * 라우팅/방화벽 동작이 태그마다 달라질 수 있음 (eth0 bind stall).
   */
  gluetun: 'qmcgaw/gluetun:v3.41.3',
  /** sidecar 주입 템플릿의 istio-validation을 덮어쓸 때(Kata 워크스페이스) 쓰는 이미지. istiod 기본 hub(`docker.io/istio`)·distroless */
  istioProxyv2: `docker.io/istio/proxyv2:${istioVersion}-distroless`,
  cloudflared:
    'cloudflare/cloudflared:2026.10.4@sha256:c6c7ae1d5dfdcb094ad344ed68ccffc26635c9c6be80965664c33baf064b0515',
} as const);
