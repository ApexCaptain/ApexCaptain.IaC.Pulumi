/**
 * Vault Helm 배포 + bootstrap
 *
 * - HashiCorp Vault Helm (Raft, TLS, OCI KMS auto-unseal)
 * - cert-manager 내부 CA·서버 인증서
 * - bootstrap orphan root 토큰 (Pod exec, PVC에 enc 저장)
 *
 * @pulumi/vault Provider는 vaultServiceMesh ingress(`https://vault.{domain}`) 경유.
 * Vault namespace는 Istio mesh 밖 (sidecar 미주입).
 */
import * as customResources from '@common/custom-resources/src';
import * as utils from '@common/utils/src';
import * as kubernetes from '@pulumi/kubernetes';
import * as pulumi from '@pulumi/pulumi';
import dedent from 'dedent';
import _ from 'lodash';

interface VaultHelmChartComponentArgsShape {
  helm: {
    vault: {
      version: string;
      repositoryUrl: string;
    };
  };
  kms: {
    oci: {
      keyId: string;
      cryptoEndpoint: string;
      managementEndpoint: string;
    };
  };
  unsealAuth: {
    userOcid: string;
    tenancyOcid: string;
    fingerprint: string;
    privateKey: string;
    region: string;
  };
  pvc: {
    server: {
      storageClass: string;
      size: string;
    };
  };
  bootstrapToken: {
    kubeconfig: string;
    bootstrapTokenEncryptionKey: string;
  };
  /** 플랫폼 보호 티어. 기존 Kubespray `k8s-cluster-critical` 재사용 */
  priorityClassName: string;
  providers: {
    kubernetes: kubernetes.Provider;
  };
}

export type VaultHelmChartComponentArgs =
  utils.types.DeepPulumiInput<VaultHelmChartComponentArgsShape>;

export const VaultHelmChartComponent = utils.functions.defineComponent(
  'vaultHelmChart',
  async (
    args: VaultHelmChartComponentArgs,
    opts: pulumi.ComponentResourceOptions,
    resourceName: string,
  ) => {
    const namespace = new kubernetes.core.v1.Namespace(
      `${resourceName}-namespace`,
      {
        metadata: {
          name: 'vault',
          labels: {
            'goldilocks.fairwinds.com/enabled': 'true',
          },
        },
      },
      {
        ...opts,
        provider: args.providers.kubernetes,
        ...utils.configs.statefulResourceOptions,
      },
    );

    // Configuration — Helm chart·bootstrap·인증서 SAN과 이름을 맞춘다.
    const vaultServiceName = 'vault';
    const vaultOciCredentialsSecretName = 'vault-oci-credentials';
    /** Helm `app.kubernetes.io/name` label (Pod selector용). Pod 이름(`vault-0`)과 다름 */
    const vaultPodName = 'vault';
    const vaultContainerName = 'vault';
    const vaultHeadlessServiceName = 'vault-internal';
    const vaultServicePort = 8200;
    const vaultClusterPort = 8201;
    const vaultReplicas = 1;
    const vaultMountPath = '/vault/data';
    const vaultRootCaSecretName = 'vault-ca-secret';
    const vaultServerCertificateSecretName = 'vault-server-certificate-secret';

    const toServiceDnsNames = (name: string) => [
      name,
      pulumi.interpolate`${name}.${namespace.metadata.name}`,
      pulumi.interpolate`${name}.${namespace.metadata.name}.svc`,
      pulumi.interpolate`${name}.${namespace.metadata.name}.svc.cluster.local`,
    ];

    const toPodDnsNames = (podName: string) => [
      podName,
      pulumi.interpolate`${podName}.${vaultHeadlessServiceName}`,
      pulumi.interpolate`${podName}.${vaultHeadlessServiceName}.${namespace.metadata.name}`,
      pulumi.interpolate`${podName}.${vaultHeadlessServiceName}.${namespace.metadata.name}.svc`,
      pulumi.interpolate`${podName}.${vaultHeadlessServiceName}.${namespace.metadata.name}.svc.cluster.local`,
    ];

    const vaultServerCertificateDnsNames = [
      ...toServiceDnsNames(vaultServiceName),
      ..._.range(vaultReplicas).flatMap(replicaIndex =>
        toPodDnsNames(`${vaultPodName}-${replicaIndex}`),
      ),
    ];

    // Certs — self-signed root CA → internal issuer → Vault server TLS
    const vaultRootIssuer =
      new customResources.resources.k8s.crd.certManager.IssuerV1(
        `${resourceName}-vaultRootIssuer`,
        {
          metadata: {
            name: 'vault-root-issuer',
            namespace: namespace.metadata.name,
          },
          spec: {
            selfSigned: {},
          },
        },
        {
          ...opts,
          dependsOn: [namespace],
          provider: args.providers.kubernetes,
        },
      );

    const vaultCaCertificate =
      new customResources.resources.k8s.crd.certManager.CertificateV1(
        `${resourceName}-vaultCaCertificate`,
        {
          metadata: {
            name: 'vault-ca-certificate',
            namespace: namespace.metadata.name,
          },
          spec: {
            isCA: true,
            commonName: 'vault-internal-ca',
            secretName: vaultRootCaSecretName,
            // CA 사본(istio·VSO·sftp)은 배포 시점 복사라 CA 키가 바뀌면 깨진다.
            // 장수명 + 키 고정으로 회전을 없앤다 (leaf는 기본 90일 + Reloader).
            // @see docs/issues/active/2026-10-25-vault-ca-rotation-trust-propagation.md
            duration: '87600h',
            privateKey: {
              rotationPolicy: 'Never',
            },
            issuerRef: {
              name: vaultRootIssuer.metadata.name,
              kind: 'Issuer',
            },
          },
        },
        {
          ...opts,
          dependsOn: [vaultRootIssuer],
          provider: args.providers.kubernetes,
        },
      );

    const vaultInternalIssuer =
      new customResources.resources.k8s.crd.certManager.IssuerV1(
        `${resourceName}-vaultInternalIssuer`,
        {
          metadata: {
            name: 'vault-internal-issuer',
            namespace: namespace.metadata.name,
          },
          spec: {
            ca: {
              secretName: vaultRootCaSecretName,
            },
          },
        },
        {
          ...opts,
          dependsOn: [vaultCaCertificate],
          provider: args.providers.kubernetes,
        },
      );

    const vaultServerCertificate =
      new customResources.resources.k8s.crd.certManager.CertificateV1(
        `${resourceName}-vaultServerCertificate`,
        {
          metadata: {
            name: 'vault-server-certificate',
            namespace: namespace.metadata.name,
          },
          spec: {
            secretName: vaultServerCertificateSecretName,
            issuerRef: {
              name: vaultInternalIssuer.metadata.name,
              kind: 'Issuer',
            },
            dnsNames: vaultServerCertificateDnsNames,
          },
        },
        {
          ...opts,
          dependsOn: [vaultInternalIssuer],
          provider: args.providers.kubernetes,
        },
      );

    // OCI API key — seal "ocikms" auto-unseal용 (VaultKmsComponent에서 발급한 자격 증명)
    const vaultOciCredentialsSecret = new kubernetes.core.v1.Secret(
      `${resourceName}-vaultOciCredentialsSecret`,
      {
        metadata: {
          name: vaultOciCredentialsSecretName,
          namespace: namespace.metadata.name,
        },
        stringData: pulumi
          .all([
            args.unsealAuth.userOcid,
            args.unsealAuth.tenancyOcid,
            args.unsealAuth.fingerprint,
            args.unsealAuth.privateKey,
            args.unsealAuth.region,
          ])
          .apply(
            ([
              resolvedUserOcid,
              resolvedTenancyOcid,
              resolvedFingerprint,
              resolvedPrivateKey,
              resolvedRegion,
            ]) => ({
              'config': dedent`
                [DEFAULT]
                user=${resolvedUserOcid}
                fingerprint=${resolvedFingerprint}
                tenancy=${resolvedTenancyOcid}
                region=${resolvedRegion}
                key_file=/vault/userconfig/${vaultOciCredentialsSecretName}/oci_api_key.pem
              `,
              'oci_api_key.pem': resolvedPrivateKey,
            }),
          ),
      },
      {
        ...opts,
        provider: args.providers.kubernetes,
        dependsOn: [namespace],
      },
    );

    // Helm Chart — HA Raft, TLS listener, injector 비활성
    const vaultRelease = new kubernetes.helm.v3.Release(
      `${resourceName}-vaultRelease`,
      {
        name: 'vault',
        chart: 'vault',
        version: args.helm.vault.version,
        namespace: namespace.metadata.name,
        repositoryOpts: {
          repo: args.helm.vault.repositoryUrl,
        },
        waitForJobs: true,
        values: {
          global: {
            tlsDisable: false,
          },
          server: {
            image: {
              tag: utils.configs.vaultVersion,
            },
            dataStorage: {
              enabled: true,
              size: args.pvc.server.size,
              mountPath: vaultMountPath,
              storageClass: args.pvc.server.storageClass,
            },
            dev: {
              enabled: false,
            },
            // Helm 기본 OnDelete는 Reloader가 STS annotation만 패치해도 Pod를 안 굴린다.
            // replica 1 + ocikms auto-unseal이라 RollingUpdate 한 번이면 된다.
            updateStrategyType: 'RollingUpdate',
            statefulSet: {
              annotations: {
                'secret.reloader.stakater.com/reload':
                  vaultServerCertificateSecretName,
              },
            },
            extraEnvironmentVars: {
              OCI_CONFIG_FILE: `/vault/userconfig/${vaultOciCredentialsSecretName}/config`,
            },
            extraVolumes: [
              {
                type: 'secret',
                name: vaultServerCertificateSecretName,
              },
              {
                type: 'secret',
                name: vaultOciCredentialsSecretName,
              },
            ],
            // VPA 2026-12-08 3차: target 156Mi / upper 158Mi (live ~113Mi). 2주기 연속 OVER → 축소
            resources: {
              requests: {
                cpu: '100m',
                memory: '192Mi',
              },
              limits: {
                cpu: '500m',
                memory: '256Mi',
              },
            },
            // PriorityClass — docs/issues/active/2026-09-13-priority-class-resource-protection.md
            priorityClassName: args.priorityClassName,

            ha: {
              enabled: true,
              replicas: vaultReplicas,
              raft: {
                enabled: true,
                config: pulumi
                  .all([
                    args.kms.oci.keyId,
                    args.kms.oci.cryptoEndpoint,
                    args.kms.oci.managementEndpoint,
                  ])
                  .apply(
                    ([
                      resolvedKeyId,
                      resolvedCryptoEndpoint,
                      resolvedManagementEndpoint,
                    ]) => {
                      return dedent`
                        ui = true
                        disable_mlock = true

                        listener "tcp" {
                          tls_disable = false
                          tls_cert_file = "/vault/userconfig/${vaultServerCertificateSecretName}/tls.crt"
                          tls_key_file  = "/vault/userconfig/${vaultServerCertificateSecretName}/tls.key"
                          address = "[::]:${vaultServicePort}"
                          cluster_address = "[::]:${vaultClusterPort}"
                          telemetry {
                            unauthenticated_metrics_access = true
                          }
                        }

                        telemetry {
                          prometheus_retention_time = "24h"
                          disable_hostname = true
                        }

                        storage "raft" {
                          path = "${vaultMountPath}"
                        }

                        seal "ocikms" {
                          auth_type_api_key = true
                          key_id = "${resolvedKeyId}"
                          crypto_endpoint = "${resolvedCryptoEndpoint}"
                          management_endpoint = "${resolvedManagementEndpoint}"
                        }
                      `;
                    },
                  ),
              },
            },
          },
          injector: {
            enabled: false,
          },
        },
      },
      {
        ...opts,
        provider: args.providers.kubernetes,
        dependsOn: [
          namespace,
          vaultOciCredentialsSecret,
          vaultServerCertificate,
        ],
        ...utils.configs.statefulResourceOptions,
      },
    );

    // Bootstrap token — Command stdout을 state에 고정 (Pod exec·rotation은 스크립트)
    const bootstrapToken = new customResources.resources.vault.BootstrapTokenV1(
      `${resourceName}-bootstrapToken`,
      {
        namespace: namespace.metadata.name,
        podName: vaultPodName,
        serviceName: vaultServiceName,
        servicePort: vaultServicePort,
        containerName: vaultContainerName,
        kubeconfig: args.bootstrapToken.kubeconfig,
        tokenDirPath: vaultMountPath,
        bootstrapTokenEncryptionKey:
          args.bootstrapToken.bootstrapTokenEncryptionKey,
        expirationMinutes: 60 * 24 * 31, // 1 Month
        vaultServerCertificateSecretName,
      },
      {
        ...opts,
        dependsOn: [vaultRelease],
      },
    );

    return {
      output: pulumi.output({
        namespace: namespace.metadata.name,
        services: {
          vault: {
            name: vaultRelease.name,
            ports: {
              vault: vaultServicePort,
            },
          },
        },
        tls: {
          serverName: pulumi.interpolate`${vaultServiceName}.${namespace.metadata.name}.svc.cluster.local`,
          rootCaSecretName: vaultRootCaSecretName,
        },
      }),
      secret: pulumi.secret({
        bootstrapToken: pulumi.secret({
          token: bootstrapToken.token,
        }),
      }),
    };
  },
);
