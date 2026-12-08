import * as customResources from '@common/custom-resources/src';
import * as utils from '@common/utils/src';
import * as kubernetes from '@pulumi/kubernetes';
import * as pulumi from '@pulumi/pulumi';
import * as random from '@pulumi/random';

interface CoderBaseComponentArgsShape {
  pvc: {
    postgresqlCluster: {
      storageClass: string;
      size: string;
    };
  };
  providers: {
    kubernetes: kubernetes.Provider;
  };
}

export type CoderBaseComponentArgs =
  utils.types.DeepPulumiInput<CoderBaseComponentArgsShape>;

export const CoderBaseComponent = utils.functions.defineComponent(
  'coderBase',
  (
    args: CoderBaseComponentArgs,
    opts: pulumi.ComponentResourceOptions,
    resourceName: string,
  ) => {
    // Namespaces
    const namespace = new kubernetes.core.v1.Namespace(
      `${resourceName}-namespace`,
      {
        metadata: {
          name: 'coder',
          labels: {
            'istio.io/dataplane-mode': 'ambient',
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

    // Kata 워크스페이스는 ambient가 아니라 파드별 sidecar로 메시에 참여 (Kata는 ambient 리다이렉션이 안 걸림).
    const kataUbuntuNamespace = new kubernetes.core.v1.Namespace(
      `${resourceName}-kataUbuntuNamespace`,
      {
        metadata: {
          name: 'coder-kata-ubuntu',
        },
      },
      {
        ...opts,
        provider: args.providers.kubernetes,
        ...utils.configs.statefulResourceOptions,
      },
    );

    const kataUbuntuTestNamespace = new kubernetes.core.v1.Namespace(
      `${resourceName}-kataUbuntuTestNamespace`,
      {
        metadata: {
          name: 'coder-kata-ubuntu-test',
        },
      },
      {
        ...opts,
        provider: args.providers.kubernetes,
      },
    );

    // Postgresql Cluster
    const postgresqlUsername = 'coder';
    const postgresqlDatabase = 'coder';
    const postgresqlPassword = new random.RandomPassword(
      `${resourceName}-postgresqlPassword`,
      {
        length: 32,
        special: false,
      },
      {
        ...opts,
      },
    );
    const postgresqlAuthSecretUsernameKey = 'username';
    const postgresqlAuthSecretPasswordKey = 'password';

    const posgresqlAuthSecret = new kubernetes.core.v1.Secret(
      `${resourceName}-postgresqlAuthSecret`,
      {
        metadata: {
          name: 'postgresql-auth',
          namespace: namespace.metadata.name,
        },
        stringData: {
          [postgresqlAuthSecretUsernameKey]: postgresqlUsername,
          [postgresqlAuthSecretPasswordKey]: postgresqlPassword.result,
        },
        type: 'kubernetes.io/basic-auth',
      },
      {
        ...opts,
        provider: args.providers.kubernetes,
        dependsOn: [namespace],
      },
    );

    const postgresqlClusterName = 'coder-postgresql-cluster';
    const postgresqlCluster =
      new customResources.resources.k8s.crd.cnpg.ClusterV1(
        `${resourceName}-postgresqlCluster`,
        {
          metadata: {
            name: postgresqlClusterName,
            namespace: namespace.metadata.name,
          },
          spec: {
            instances: 1,
            imageName: 'ghcr.io/cloudnative-pg/postgresql:18.4-system-trixie',
            bootstrap: {
              initdb: {
                database: postgresqlDatabase,
                owner: postgresqlUsername,
                secret: {
                  name: posgresqlAuthSecret.metadata.name,
                },
              },
            },
            storage: {
              size: args.pvc.postgresqlCluster.size,
              storageClass: args.pvc.postgresqlCluster.storageClass,
            },
            // PG18 io_method=sync + 접속 여유 (authentik-db와 동일 정책)
            postgresql: {
              parameters: {
                io_method: 'sync',
                max_connections: '300',
              },
            },
            // idle ~79Mi
            resources: {
              requests: {
                cpu: '100m',
                memory: '128Mi',
              },
              limits: {
                cpu: '500m',
                memory: '512Mi',
              },
            },
            inheritedMetadata: {
              labels: {
                // PG는 sidecar 없이 동작 — ambient ztunnel 제외
                'istio.io/dataplane-mode': 'none',
              },
            },
          },
        },
        {
          ...opts,
          provider: args.providers.kubernetes,
          dependsOn: [posgresqlAuthSecret],
          ...utils.configs.statefulResourceOptions,
        },
      );
    const postgresqlReadWriteFqdn = pulumi.interpolate`${postgresqlClusterName}-rw.${namespace.metadata.name}.svc.cluster.local`;
    const postgresqlUrlSecretKey = 'postgresql-url';
    const postgresqlUrlSecret = new kubernetes.core.v1.Secret(
      `${resourceName}-postgresqlUrlSecret`,
      {
        metadata: {
          name: 'postgresql-url',
          namespace: namespace.metadata.name,
        },
        stringData: {
          [postgresqlUrlSecretKey]: pulumi.interpolate`postgresql://${postgresqlUsername}:${postgresqlPassword.result}@${postgresqlReadWriteFqdn}/${postgresqlDatabase}?sslmode=require`,
        },
      },
      {
        ...opts,
        provider: args.providers.kubernetes,
        dependsOn: [postgresqlCluster],
      },
    );

    return {
      output: pulumi.output({
        namespace: namespace.metadata.name,
        kataUbuntuNamespace: kataUbuntuNamespace.metadata.name,
        kataUbuntuTestNamespace: kataUbuntuTestNamespace.metadata.name,
      }),
      secret: pulumi.secret({
        postgresqlDatabase,
        postgresqlReadWriteFqdn,
        postgresqlAuthSecretName: posgresqlAuthSecret.metadata.name,
        postgresqlAuthSecretUsernameKey,
        postgresqlAuthSecretPasswordKey,
        postgresqlUrlSecretName: postgresqlUrlSecret.metadata.name,
        postgresqlUrlSecretKey,
      }),
    };
  },
);
