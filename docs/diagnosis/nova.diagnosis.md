# Nova Diagnosis Report

Generated at ```2026-12-11```

## Nova CLI Version Mismatch

Remote version ```3.12.5``` is greater than local version ```3.12.4```

Please update your Nova CLI to the latest version.

## Context: ```ws```

### Outdated or Deprecated Helm Releases

| Release | Chart | Namespace | Installed Version | Latest Version | Outdated | Deprecated |
| ------- | ----- | --------- | ----------------- | -------------- | -------- | ---------- |
| argo-cd | argo-cd | argo-cd | 10.20.2 (app: v3.6.3) | 10.20.9 (app: v3.6.6) | Yes | No |
| authentik | authentik | authentik | 2026.8.7 (app: 2026.8.7) | 2026.11.0 (app: 2026.11.0) | Yes | No |
| coder | coder | coder | 2.39.5 (app: 2.39.5) | 2.40.1 (app: 2.40.1) | Yes | No |
| istio-base | base | istio-system | 1.30.8 (app: 1.30.8) | 1.32.1 (app: 1.32.1) | Yes | No |
| istio-cni | cni | istio-system | 1.30.8 (app: 1.30.8) | 1.32.1 (app: 1.32.1) | Yes | No |
| istio-ingressgateway | gateway | istio-system | 1.30.8 (app: 1.30.8) | 1.32.1 (app: 1.32.1) | Yes | No |
| istiod | istiod | istio-system | 1.30.8 (app: 1.30.8) | 1.32.1 (app: 1.32.1) | Yes | No |
| ztunnel | ztunnel | istio-system | 1.30.8 (app: 1.30.8) | 1.32.1 (app: 1.32.1) | Yes | No |
| cilium | cilium | kube-system | 1.20.3 (app: 1.20.3) | 1.21.0-pre.5 (app: 1.21.0-pre.5) | Yes | No |
| grafana | grafana | monitoring | 14.7.0 (app: 13.3.2) | 15.0.0 (app: 13.4.0) | Yes | No |
| loki | loki | monitoring | 21.6.4 (app: 3.7.11) | 22.0.0 (app: 3.7.11) | Yes | No |
| opentelemetry-operator | opentelemetry-operator | monitoring | 0.130.0 (app: 0.164.0) | 0.131.0 (app: 0.165.0) | Yes | No |
| tempo | tempo | monitoring | 3.2.1 (app: 3.1.1) | 3.2.2 (app: 3.1.2) | Yes | No |
| victoria-metrics | victoria-metrics-single | monitoring | 0.52.0 (app: v1.157.0) | 0.53.0 (app: v1.158.0) | Yes | No |
| postgresql-operator | cloudnative-pg | postgresql-operator | 0.29.2 (app: 1.30.2) | 0.30.0 (app: 1.31.0) | Yes | No |
| redis-operator | redis-operator | redis-operator | 0.27.0 (app: 0.27.0) | 0.28.0 (app: 0.28.0) | Yes | No |
| vault-secrets-operator | vault-secrets-operator | vault-secrets-operator | 1.6.2 (app: 1.6.2) | 2.0.0 (app: 2.0.0) | Yes | No |

### Outdated Container Images

| Image | Current Version | Latest Version | Latest Minor | Latest Patch |
| ----- | --------------- | -------------- | ------------ | ------------ |
| ghcr.io/cloudnative-pg/cloudnative-pg | 1.30.2 | 1.31.0 | 1.31.0 | 1.30.3 |
| ghcr.io/goauthentik/proxy | 2026.8.7 | 2026.11.0 | 2026.11.0 | 2026.8.7 |
| ghcr.io/kube-vip/kube-vip | v1.0.3 | v1.3.2 | v1.3.2 | v1.0.4 |
| registry.k8s.io/cpa/cluster-proportional-autoscaler | v1.10.3 | v1.11.0 | v1.11.0 | v1.10.3 |
| registry.k8s.io/autoscaling/vpa-recommender | 1.7.1 | 1.8.1 | 1.8.1 | 1.7.3 |
| ghcr.io/open-telemetry/opentelemetry-operator/opentelemetry-operator | 0.164.0 | 0.165.0 | 0.164.0 | 0.164.0 |
| registry.k8s.io/metrics-server/metrics-server | v0.9.0 | v0.9.1 | v0.9.0 | v0.9.1 |
| registry.k8s.io/coredns/coredns | v1.14.2 | v1.15.0 | v1.15.0 | v1.14.7 |
| registry.k8s.io/dns/k8s-dns-node-cache | 1.25.0 | 1.27.1 | 1.27.1 | 1.25.0 |
| ghcr.io/goauthentik/server | 2026.8.7 | 2026.11.0 | 2026.11.0 | 2026.8.7 |
| quay.io/opstree/redis-operator | v0.27.0 | v0.28.0 | v0.27.0 | v0.27.0 |
| docker.io/rancher/local-path-provisioner | v0.0.37 | v0.0.38 | v0.0.37 | v0.0.38 |
| docker.io/longhornio/csi-resizer | v2.2.1 | v2.3.1 | v2.3.1 | v2.2.1 |
| docker.io/longhornio/csi-node-driver-registrar | v2.18.0 | v2.18.1 | v2.18.1 | v2.18.1 |
| registry.k8s.io/kube-controller-manager | v1.36.5 | v1.37.4 | v1.37.4 | v1.36.8 |
| registry.k8s.io/kube-scheduler | v1.36.5 | v1.37.4 | v1.37.4 | v1.36.8 |
| registry.k8s.io/kube-apiserver | v1.36.5 | v1.37.4 | v1.37.4 | v1.36.8 |
| quay.io/opstree/redis | v7.0.15 | v8.10.1 | v7.4.11 | v7.0.15 |
| docker.io/longhornio/csi-provisioner | v6.3.0 | v6.4.1 | v6.4.1 | v6.3.0 |
| hashicorp/vault | 2.0.3 | 2.2.2 | 2.2.2 | 2.0.4 |
| docker.io/alpine/k8s | 1.35.4 | 1.37.3 | 1.37.3 | 1.35.11 |
| docker.io/longhornio/livenessprobe | v2.20.0 | v2.20.1 | v2.20.1 | v2.20.1 |
| registry.istio.io/release/ztunnel | 1.30.8-distroless | 1.30.9-distroless | 1.30.9-distroless | 1.30.9-distroless |
| registry.istio.io/release/install-cni | 1.30.8-distroless | 1.30.9-distroless | 1.30.9-distroless | 1.30.9-distroless |
| registry.istio.io/release/pilot | 1.30.8-distroless | 1.30.9-distroless | 1.30.9-distroless | 1.30.9-distroless |
| registry.istio.io/release/proxyv2 | 1.30.4-distroless | 1.30.9-distroless | 1.30.9-distroless | 1.30.9-distroless |
| registry.istio.io/release/proxyv2 | 1.30.8-distroless | 1.30.9-distroless | 1.30.9-distroless | 1.30.9-distroless |
| docker.io/curlimages/curl | 8.23.0 | 8.24.0 | 8.24.0 | 8.23.0 |
| docker.io/longhornio/csi-attacher | v4.13.0 | v4.13.1 | v4.13.1 | v4.13.1 |
| hashicorp/vault | 2.0.4 | 2.2.2 | 2.2.2 | 2.0.4 |
| docker.io/longhornio/csi-snapshotter | v8.6.0 | v8.7.1 | v8.7.1 | v8.6.0 |
| hashicorp/vault-secrets-operator | 1.6.2 | 2.0.0 | 1.6.2 | 1.6.2 |
| docker.io/library/memcached | 1.6.45-alpine | 1.6.46-alpine | 1.6.46-alpine | 1.6.46-alpine |
| us-docker.pkg.dev/fairwinds-ops/oss/goldilocks | v4.16.5 | v4.16.6 | v4.16.6 | v4.16.6 |
| victoriametrics/victoria-metrics | v1.157.0 | v1.158.0 | v1.158.0 | v1.157.0 |
| docker.io/grafana/grafana | 13.3.2-distroless | 13.4.0-distroless | 13.4.0-distroless | 13.3.3-distroless |
| ghcr.io/coder/coder | v2.39.5 | v2.40.1 | v2.40.1 | v2.39.6 |
| ghcr.io/open-telemetry/opentelemetry-collector-releases/opentelemetry-collector-contrib | 0.156.0 | 0.167.0 | 0.156.0 | 0.156.0 |
| quay.io/argoproj/argo-rollouts | v1.10.2 | v1.11.0 | v1.11.0 | v1.10.2 |
| quay.io/brancz/kube-rbac-proxy | v0.18.1 | v0.23.1 | v0.18.1 | v0.18.2 |
