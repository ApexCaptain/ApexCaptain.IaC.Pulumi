import * as utils from '@common/utils/src';
import * as kubernetes from '@pulumi/kubernetes';
import * as pulumi from '@pulumi/pulumi';

interface ReloaderHelmChartComponentArgsShape {
  helm: {
    reloader: {
      version: string;
      repositoryUrl: string;
    };
  };
  providers: {
    kubernetes: kubernetes.Provider;
  };
}

export type ReloaderHelmChartComponentArgs =
  utils.types.DeepPulumiInput<ReloaderHelmChartComponentArgsShape>;

export const ReloaderHelmChartComponent = utils.functions.defineComponent(
  'reloaderHelmChart',
  (
    args: ReloaderHelmChartComponentArgs,
    opts: pulumi.ComponentResourceOptions,
    resourceName: string,
  ) => {
    const namespace = new kubernetes.core.v1.Namespace(
      `${resourceName}-namespace`,
      {
        metadata: {
          name: 'reloader',
          labels: {
            'goldilocks.fairwinds.com/enabled': 'true',
          },
        },
      },
      {
        ...opts,
        provider: args.providers.kubernetes,
      },
    );

    new kubernetes.helm.v3.Release(
      `${resourceName}-reloaderHelmChartRelease`,
      {
        name: 'reloader',
        chart: 'reloader',
        version: args.helm.reloader.version,
        namespace: namespace.metadata.name,
        repositoryOpts: {
          repo: args.helm.reloader.repositoryUrl,
        },
        waitForJobs: true,
        values: {
          reloader: {
            deployment: {
              // VPA 2026-12-08 3차: target 138Mi / upper 140Mi (live ~106Mi). 2주기 연속 OVER → 축소
              resources: {
                requests: {
                  cpu: '20m',
                  memory: '160Mi',
                },
                limits: {
                  cpu: '200m',
                  memory: '224Mi',
                },
              },
            },
          },
        },
      },
      {
        ...opts,
        provider: args.providers.kubernetes,
        dependsOn: [namespace],
      },
    );

    return {
      output: pulumi.output({
        namespace: namespace.metadata.name,
      }),
      secret: pulumi.secret({}),
    };
  },
);
