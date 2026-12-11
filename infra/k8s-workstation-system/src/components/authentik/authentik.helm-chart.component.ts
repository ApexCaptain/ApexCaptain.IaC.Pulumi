/**
 * Authentik Helm — IdP 본체
 *
 * namespace에 `istio-injection: enabled` (레거시 라벨이지만 ambient와 공존).
 * PostgreSQL PVC는 Longhorn SSD SC — 그래서 longhornResources 이후에 배포한다.
 */
import * as customResources from '@common/custom-resources';
import * as utils from '@common/utils/src';
import * as kubernetes from '@pulumi/kubernetes';
import * as pulumi from '@pulumi/pulumi';
import * as time from '@pulumiverse/time';

interface AuthentikHelmChartComponentArgsShape {
  namespace: string;
  helm: {
    authentik: {
      version: string;
      repositoryUrl: string;
    };
  };
  secretKey: string;
  host: string;
  secrets: {
    bootstrap: {
      token: string;
      email: string;
      password: string;
    };
    postgresqlPassword: string;
  };
  pvc: {
    postgresql: {
      storageClass: string;
      size: string;
    };
  };
  providers: {
    kubernetes: kubernetes.Provider;
  };
}

export type AuthentikHelmChartComponentArgs =
  utils.types.DeepPulumiInput<AuthentikHelmChartComponentArgsShape>;

export const AuthentikHelmChartComponent = utils.functions.defineComponent(
  'authentikHelmChart',
  (
    args: AuthentikHelmChartComponentArgs,
    opts: pulumi.ComponentResourceOptions,
    resourceName: string,
  ) => {
    const namespace = new kubernetes.core.v1.Namespace(
      `${resourceName}-namespace`,
      {
        metadata: {
          name: args.namespace,
          labels: {
            'istio-injection': 'enabled',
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

    // Secrets
    const authentikBootstrapTokenSecret = new kubernetes.core.v1.Secret(
      `${resourceName}-authentikBootstrapTokenSecret`,
      {
        metadata: {
          name: 'authentik-bootstrap-token',
          namespace: namespace.metadata.name,
        },
        stringData: {
          AUTHENTIK_BOOTSTRAP_EMAIL: args.secrets.bootstrap.email,
          AUTHENTIK_BOOTSTRAP_TOKEN: args.secrets.bootstrap.token,
          AUTHENTIK_BOOTSTRAP_PASSWORD: args.secrets.bootstrap.password,
        },
      },
      {
        ...opts,
        provider: args.providers.kubernetes,
      },
    );

    const authentikPostgresqlPasswordSecretKey =
      'AUTHENTIK_POSTGRESQL_PASSWORD';
    const authentikPostgresqlPasswordSecret = new kubernetes.core.v1.Secret(
      `${resourceName}-authentikPostgresqlPasswordSecret`,
      {
        metadata: {
          name: 'authentik-postgresql-password',
          namespace: namespace.metadata.name,
        },
        stringData: {
          [authentikPostgresqlPasswordSecretKey]:
            args.secrets.postgresqlPassword,
        },
      },
      {
        ...opts,
        provider: args.providers.kubernetes,
      },
    );

    // Configuration
    const authentikServiceAccountName = 'authentik';
    const authentikPostgresqlCredSecretName = 'postgres-cred';
    const authentikPostgresqlCredSecretMountPath = '/postgres-creds';
    const authentikServerServiceName = 'authentik-server';
    const authentikServerServiceHttpPort = 80;

    const authentikDatabaseAuthSecret = new kubernetes.core.v1.Secret(
      `${resourceName}-authentikDatabaseAuthSecret`,
      {
        metadata: {
          name: 'authentik-db-auth',
          namespace: namespace.metadata.name,
        },
        type: 'kubernetes.io/basic-auth',
        stringData: {
          username: 'authentik',
          password: args.secrets.postgresqlPassword,
        },
      },
      {
        ...opts,
        provider: args.providers.kubernetes,
        dependsOn: [namespace],
      },
    );

    const authentikDatabaseCluster =
      new customResources.resources.k8s.crd.cnpg.ClusterV1(
        `${resourceName}-authentikDatabaseCluster`,
        {
          metadata: {
            name: 'authentik-db',
            namespace: namespace.metadata.name,
          },
          spec: {
            instances: 1,
            imageName: 'ghcr.io/cloudnative-pg/postgresql:18.4-system-trixie',
            bootstrap: {
              initdb: {
                database: 'authentik',
                owner: 'authentik',
                secret: {
                  name: authentikDatabaseAuthSecret.metadata.name,
                },
              },
            },
            storage: {
              size: args.pvc.postgresql.size,
              storageClass: args.pvc.postgresql.storageClass,
            },
            // PG18 기본 io_method=worker_io 가 이 호스트에서 SIGKILL/false recovery 유발.
            // max_connections: Authentik 워커·서버 동시 접속 + advisory lock 여유.
            // max_parallel_maintenance_workers=0: 소형 PVC·mmap DSM 환경에서
            // CREATE INDEX 가 BgworkerStartup 에 영구 hang (2026.11 events cov idx).
            // tcp_keepalives_*: 삭제된 pod 의 zombie 세션이 advisory lock 을
            // 수 시간 붙잡는 것 방지 (CNPG seccomp 로 pg_terminate_backend 불가).
            postgresql: {
              parameters: {
                io_method: 'sync',
                max_connections: '300',
                max_parallel_maintenance_workers: '0',
                tcp_keepalives_idle: '30',
                tcp_keepalives_interval: '10',
                tcp_keepalives_count: '3',
              },
            },
            inheritedMetadata: {
              labels: {
                'istio.io/dataplane-mode': 'none',
              },
              annotations: {
                'sidecar.istio.io/inject': 'false',
              },
            },
            resources: {
              requests: {
                cpu: '100m',
                memory: '512Mi',
              },
              limits: {
                cpu: '500m',
                memory: '768Mi',
              },
            },
          },
        },
        {
          ...opts,
          provider: args.providers.kubernetes,
          dependsOn: [
            authentikDatabaseAuthSecret,
            authentikPostgresqlPasswordSecret,
          ],
          ...utils.configs.statefulResourceOptions,
        },
      );

    // Helm Chart
    const authentikRelease = new kubernetes.helm.v3.Release(
      `${resourceName}-authentikRelease`,
      {
        name: 'authentik',
        chart: 'authentik',
        version: args.helm.authentik.version,
        namespace: namespace.metadata.name,
        repositoryOpts: {
          repo: args.helm.authentik.repositoryUrl,
        },
        waitForJobs: true,
        values: {
          global: {
            envFrom: [
              {
                secretRef: {
                  name: authentikBootstrapTokenSecret.metadata.name,
                },
              },
            ],
          },

          authentik: {
            secret_key: args.secretKey,
            postgresql: {
              host: 'authentik-db-rw.authentik.svc.cluster.local',
              port: 5432,
              name: 'authentik',
              user: 'authentik',
              password: `file://${authentikPostgresqlCredSecretMountPath}/${authentikPostgresqlPasswordSecretKey}`,
            },
          },
          server: {
            serviceAccountName: authentikServiceAccountName,
            service: {
              servicePortHttp: authentikServerServiceHttpPort,
            },
            // cri-containerd AppArmor가 gunicorn when_ready의 SIGUSR1을 DENY → Ready 실패.
            podAnnotations: {
              'container.apparmor.security.beta.kubernetes.io/server':
                'unconfined',
            },
            env: [
              {
                name: 'AUTHENTIK_HOST',
                value: pulumi.interpolate`https://${args.host}`,
              },
            ],
            volumes: [
              {
                name: authentikPostgresqlCredSecretName,
                secret: {
                  secretName: authentikPostgresqlPasswordSecret.metadata.name,
                },
              },
              {
                name: 'shm',
                emptyDir: {
                  medium: 'Memory',
                  sizeLimit: '512Mi',
                },
              },
            ],
            volumeMounts: [
              {
                name: authentikPostgresqlCredSecretName,
                mountPath: authentikPostgresqlCredSecretMountPath,
                readOnly: true,
              },
              {
                name: 'shm',
                mountPath: '/dev/shm',
              },
            ],
            // VPA 2026-10-12: target 826Mi / upper 856Mi
            resources: {
              requests: {
                cpu: '100m',
                memory: '896Mi',
              },
              limits: {
                cpu: '1',
                memory: '1280Mi',
              },
            },
          },
          worker: {
            // cri-containerd AppArmor가 worker 신호도 DENY — server와 동일 완화.
            podAnnotations: {
              'container.apparmor.security.beta.kubernetes.io/worker':
                'unconfined',
            },
            volumes: [
              {
                name: authentikPostgresqlCredSecretName,
                secret: {
                  secretName: authentikPostgresqlPasswordSecret.metadata.name,
                },
              },
            ],
            volumeMounts: [
              {
                name: authentikPostgresqlCredSecretName,
                mountPath: authentikPostgresqlCredSecretMountPath,
                readOnly: true,
              },
            ],
            // VPA 2026-10-12: target 523Mi / upper 543Mi
            resources: {
              requests: {
                cpu: '100m',
                memory: '576Mi',
              },
              limits: {
                cpu: '1',
                memory: '768Mi',
              },
            },
          },
          postgresql: {
            enabled: false,
          },
        },
      },
      {
        ...opts,
        provider: args.providers.kubernetes,
        dependsOn: [
          authentikBootstrapTokenSecret,
          authentikPostgresqlPasswordSecret,
          authentikDatabaseCluster,
        ],
      },
    );

    const authentikReleasePropagationDelay = new time.Sleep(
      `${resourceName}-authentikReleasePropagationDelay`,
      {
        createDuration: '90s',
      },
      {
        ...opts,
        dependsOn: [authentikRelease],
      },
    );

    // RBAC
    const authentikRole = new kubernetes.rbac.v1.Role(
      `${resourceName}-authentikRole`,
      {
        metadata: {
          name: 'authentik-role',
          namespace: namespace.metadata.name,
        },
        rules: [
          {
            apiGroups: [''],
            resources: ['pods', 'services', 'secrets'],
            verbs: [
              'get',
              'list',
              'watch',
              'create',
              'update',
              'patch',
              'delete',
            ],
          },
          {
            apiGroups: ['apps'],
            resources: ['deployments', 'statefulsets'],
            verbs: [
              'get',
              'list',
              'watch',
              'create',
              'update',
              'patch',
              'delete',
            ],
          },
        ],
      },
      {
        ...opts,
        provider: args.providers.kubernetes,
        dependsOn: [
          namespace,
          authentikReleasePropagationDelay,
          authentikDatabaseCluster,
        ],
      },
    );

    const authentikRoleBinding = new kubernetes.rbac.v1.RoleBinding(
      `${resourceName}-authentikRoleBinding`,
      {
        metadata: {
          name: 'authentik-role-binding',
          namespace: namespace.metadata.name,
        },
        roleRef: {
          apiGroup: 'rbac.authorization.k8s.io',
          kind: 'Role',
          name: authentikRole.metadata.name,
        },
        subjects: [
          {
            kind: 'ServiceAccount',
            name: authentikServiceAccountName,
            namespace: namespace.metadata.name,
          },
        ],
      },
      {
        ...opts,
        provider: args.providers.kubernetes,
        dependsOn: [authentikRole, authentikRelease],
      },
    );

    return {
      output: pulumi.output({
        namespace: namespace.metadata.name,

        services: {
          authentik: {
            name: authentikServerServiceName,
            port: {
              http: authentikServerServiceHttpPort,
            },
          },
        },
      }),
      secret: pulumi.secret({
        authentikProviderConfig: {
          url: pulumi.interpolate`https://${args.host}`,
          token: args.secrets.bootstrap.token,
        },
      }),
    };
  },
);
