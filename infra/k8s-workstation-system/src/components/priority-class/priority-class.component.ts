/**
 * 단일 노드 메모리 압박용 PriorityClass.
 *
 * `workload-batch`(음수, Never): Coder 워크스페이스·qBit·백업 Job 희생 티어.
 * 플랫폼 보호는 기존 `k8s-cluster-critical` / 차트 기본(ztunnel·cni의
 * `system-node-critical`)을 재사용 — 새 1e9 클래스는 만들지 않는다.
 *
 * @see docs/issues/active/2026-09-13-priority-class-resource-protection.md
 */
import * as utils from '@common/utils/src';
import * as kubernetes from '@pulumi/kubernetes';
import * as pulumi from '@pulumi/pulumi';

export const WORKLOAD_BATCH_PRIORITY_CLASS_NAME = 'workload-batch';
export const PLATFORM_CRITICAL_PRIORITY_CLASS_NAME = 'k8s-cluster-critical';

interface PriorityClassComponentArgsShape {
  providers: {
    kubernetes: kubernetes.Provider;
  };
}

export type PriorityClassComponentArgs =
  utils.types.DeepPulumiInput<PriorityClassComponentArgsShape>;

export const PriorityClassComponent = utils.functions.defineComponent(
  'priorityClass',
  (
    args: PriorityClassComponentArgs,
    opts: pulumi.ComponentResourceOptions,
    resourceName: string,
  ) => {
    const workloadBatch = new kubernetes.scheduling.v1.PriorityClass(
      `${resourceName}-workloadBatch`,
      {
        metadata: {
          name: WORKLOAD_BATCH_PRIORITY_CLASS_NAME,
        },
        value: -100,
        globalDefault: false,
        preemptionPolicy: 'Never',
        description:
          'Batch/sacrificial workloads (Coder workspace, qBittorrent, backup Jobs). Evicted before default and platform pods under memory pressure.',
      },
      {
        ...opts,
        provider: args.providers.kubernetes,
      },
    );

    return {
      output: pulumi.output({
        workloadBatchName: workloadBatch.metadata.name,
        platformCriticalName: PLATFORM_CRITICAL_PRIORITY_CLASS_NAME,
      }),
      secret: pulumi.secret({}),
    };
  },
);
