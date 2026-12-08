/**
 * Lane A (dr) — PVC VolumeSnapshot → tar.zst → rclone Crypt CronJob
 *
 * dest: k8s-backup/{cluster}/{lane}/{namespace}/{pvc}/{timestamp}/
 * 스크립트: templates/pvc-snapshot-archive.v1/
 *
 * `targets`는 preview에 CronJob이 보이도록 concrete 배열이어야 한다 (Output 금지).
 *
 * @see docs/issues/active/2026-09-15-pcloud-pvc-encrypted-backup.md
 */
import fs from 'node:fs';
import path from 'node:path';
import * as utils from '@common/utils/src';
import * as k8s from '@pulumi/kubernetes';
import * as pulumi from '@pulumi/pulumi';

const CUSTOM_RESOURCES_PACKAGE_NAME = '@common/custom-resources';
const TEMPLATE_DIR = 'pvc-snapshot-archive.v1';

const CRUD_VERBS = [
  'get',
  'list',
  'watch',
  'create',
  'update',
  'patch',
  'delete',
] as const;

function resolveCustomResourcesPackageRoot(): string {
  let dir = __dirname;
  while (true) {
    const packageJsonPath = path.join(dir, 'package.json');
    if (fs.existsSync(packageJsonPath)) {
      const pkg = JSON.parse(fs.readFileSync(packageJsonPath, 'utf8')) as {
        name?: string;
      };
      if (pkg.name === CUSTOM_RESOURCES_PACKAGE_NAME) {
        return dir;
      }
    }
    const parent = path.dirname(dir);
    if (parent === dir) {
      break;
    }
    dir = parent;
  }
  throw new Error(
    `could not resolve ${CUSTOM_RESOURCES_PACKAGE_NAME} package root from ${__dirname}`,
  );
}

const ASSETS_DIR = path.join(
  resolveCustomResourcesPackageRoot(),
  'templates',
  TEMPLATE_DIR,
);

export interface PvcSnapshotArchiveTargetShape {
  /**
   * Pulumi·CronJob 리소스 이름용 안정 키 (Output 금지).
   * 예: `config`
   */
  id: string;
  pvcName: string;
  /**
   * 클론 PVC override. 생략 시 원본 PVC의 storageClass·capacity(없으면 requests)를 따름.
   * 원본이 Retain StorageClass면 Delete 클래스를 지정한다. 상속하면 cleanup 후에도 clone PV·볼륨이 남는다.
   */
  clone?: {
    storageClassName?: string;
    size?: string;
  };
  schedule: {
    cron: string;
    timezone: string;
  };
  /** 예: `14d` */
  keepWithin: string;
  /**
   * worker Job (tar.zst → rclone). 생략 시 소형 PVC 기본값.
   * 대용량 config (예: jellyfin-config)는 memory·/work emptyDir 상향.
   */
  worker?: {
    resources?: {
      requests?: { cpu?: string; memory?: string };
      limits?: { cpu?: string; memory?: string };
    };
    /** `/work` emptyDir sizeLimit. 예: `8Gi` */
    workEmptyDirSize?: string;
    /** worker.sh zstd 인자. 기본 `-T1 -6` */
    zstdArgs?: string;
  };
}

const DEFAULT_WORKER_ENV: Record<string, string> = {
  WORKER_CPU_REQUEST: '100m',
  WORKER_MEM_REQUEST: '256Mi',
  WORKER_CPU_LIMIT: '1',
  WORKER_MEM_LIMIT: '1Gi',
  WORK_WORK_SIZE_LIMIT: '',
  ZSTD_ARGS: '-T1 -6',
};

/** Alpine CDN hang 시 apk가 무한 대기하지 않도록 (busybox timeout) */
const APK_INSTALL_TIMEOUT_SEC = 600;
/**
 * Forbid + deadline 없음이면 stalled Job이 다음 Cron을 영구 차단.
 * jellyfin-config(~2Gi upload) 여유 포함.
 */
const ORCHESTRATOR_ACTIVE_DEADLINE_SECONDS = 7200;

function workerEnvForTarget(
  target: PvcSnapshotArchiveTargetShape,
): Array<{ name: string; value: string }> {
  const w = target.worker ?? {};
  const req = w.resources?.requests ?? {};
  const lim = w.resources?.limits ?? {};
  return [
    {
      name: 'WORKER_CPU_REQUEST',
      value: req.cpu ?? DEFAULT_WORKER_ENV.WORKER_CPU_REQUEST,
    },
    {
      name: 'WORKER_MEM_REQUEST',
      value: req.memory ?? DEFAULT_WORKER_ENV.WORKER_MEM_REQUEST,
    },
    {
      name: 'WORKER_CPU_LIMIT',
      value: lim.cpu ?? DEFAULT_WORKER_ENV.WORKER_CPU_LIMIT,
    },
    {
      name: 'WORKER_MEM_LIMIT',
      value: lim.memory ?? DEFAULT_WORKER_ENV.WORKER_MEM_LIMIT,
    },
    {
      name: 'WORK_WORK_SIZE_LIMIT',
      value: w.workEmptyDirSize ?? DEFAULT_WORKER_ENV.WORK_WORK_SIZE_LIMIT,
    },
    {
      name: 'ZSTD_ARGS',
      value: w.zstdArgs ?? DEFAULT_WORKER_ENV.ZSTD_ARGS,
    },
  ];
}

interface PvcSnapshotArchiveV1ArgsShape {
  /**
   * K8s 리소스 이름 prefix (DNS-1123).
   * 예: `qbittorrent-backup-dr`, `jellyfin-config-backup`
   */
  namePrefix: string;
  namespace: string;
  targets: PvcSnapshotArchiveTargetShape[];
  platform: {
    namespace: string;
    configMapName: string;
    /**
     * platform credentials Secret 이름.
     * Pulumi로 워크로드 Secret 안 만듦. Job이 런타임 get 후
     * worker에는 base64 env로만 전달 (크로스-NS secretKeyRef 불가).
     */
    credentialsSecretName: string;
    slackSecretName: string;
    drLeaseName: string;
    volumeSnapshotClassName: string;
  };
  /**
   * true면 target마다 CronJob과 동일 스펙의 one-shot Job 생성 (배포 직후 확인용).
   * 기본 false. Job은 create 시에만 돌고 spec 변경은 ignore (재실행 안 함).
   * 다시 돌리려면 Job 삭제 후 up, 또는 이 플래그를 false→true 전환.
   */
  runOnceOnCreate?: boolean;
  /**
   * 성공 시 #infra-info Slack. 기본 true.
   * false면 실패(#infra-error)만 전송.
   */
  notifyOnSuccess?: boolean;
  providers: {
    kubernetes: k8s.Provider;
  };
}

export type PvcSnapshotArchiveV1Args =
  utils.types.DeepPulumiInput<PvcSnapshotArchiveV1ArgsShape>;

export const PvcSnapshotArchiveV1Component = utils.functions.defineComponent(
  'pvc-snapshot-archive-v1',
  (
    args: PvcSnapshotArchiveV1Args,
    opts: pulumi.ComponentResourceOptions,
    resourceName: string,
  ) => {
    if (pulumi.Output.isInstance(args.targets)) {
      throw new Error(
        'pvc-snapshot-archive-v1: targets must be a concrete array (not Output) so CronJobs appear in preview',
      );
    }
    if (pulumi.Output.isInstance(args.namePrefix)) {
      throw new Error(
        'pvc-snapshot-archive-v1: namePrefix must be a concrete string (not Output)',
      );
    }

    const namePrefix = args.namePrefix as string;
    const targets = args.targets as PvcSnapshotArchiveTargetShape[];
    const runOnceOnCreate = args.runOnceOnCreate === true;
    const notifyOnSuccess = args.notifyOnSuccess !== false;
    const k8sOpts = {
      ...opts,
      provider: args.providers.kubernetes,
    };

    const sharedLabels = {
      'app.kubernetes.io/name': namePrefix,
      'app.kubernetes.io/part-of': 'pcloud-backup',
      'backup.apexcaptain.com/lane': 'dr',
    };

    const serviceAccount = new k8s.core.v1.ServiceAccount(
      `${resourceName}-sa`,
      {
        metadata: {
          name: namePrefix,
          namespace: args.namespace,
          labels: sharedLabels,
        },
      },
      k8sOpts,
    );

    const role = new k8s.rbac.v1.Role(
      `${resourceName}-role`,
      {
        metadata: {
          name: namePrefix,
          namespace: args.namespace,
          labels: sharedLabels,
        },
        rules: [
          {
            apiGroups: ['snapshot.storage.k8s.io'],
            resources: ['volumesnapshots'],
            verbs: [...CRUD_VERBS],
          },
          {
            apiGroups: [''],
            resources: ['persistentvolumeclaims'],
            verbs: [...CRUD_VERBS],
          },
          {
            apiGroups: ['batch'],
            resources: ['jobs'],
            verbs: [...CRUD_VERBS],
          },
          {
            apiGroups: [''],
            resources: ['pods', 'pods/log'],
            verbs: ['get', 'list', 'watch'],
          },
        ],
      },
      k8sOpts,
    );

    const roleBinding = new k8s.rbac.v1.RoleBinding(
      `${resourceName}-roleBinding`,
      {
        metadata: {
          name: namePrefix,
          namespace: args.namespace,
          labels: sharedLabels,
        },
        roleRef: {
          apiGroup: 'rbac.authorization.k8s.io',
          kind: 'Role',
          name: role.metadata.name,
        },
        subjects: [
          {
            kind: 'ServiceAccount',
            name: serviceAccount.metadata.name,
            namespace: args.namespace,
          },
        ],
      },
      {
        ...k8sOpts,
        dependsOn: [role, serviceAccount],
      },
    );

    // platform NS: Lease · ConfigMap(clusterName) · credentials Secret
    const platformRole = new k8s.rbac.v1.Role(
      `${resourceName}-platformRole`,
      {
        metadata: {
          name: `${namePrefix}-platform`,
          namespace: args.platform.namespace,
          labels: sharedLabels,
        },
        rules: [
          {
            apiGroups: ['coordination.k8s.io'],
            resources: ['leases'],
            resourceNames: [args.platform.drLeaseName as pulumi.Input<string>],
            verbs: ['get', 'update', 'patch'],
          },
          {
            apiGroups: [''],
            resources: ['configmaps'],
            resourceNames: [
              args.platform.configMapName as pulumi.Input<string>,
            ],
            verbs: ['get'],
          },
          {
            apiGroups: [''],
            resources: ['secrets'],
            resourceNames: [
              args.platform.credentialsSecretName as pulumi.Input<string>,
              args.platform.slackSecretName as pulumi.Input<string>,
            ],
            verbs: ['get'],
          },
        ],
      },
      k8sOpts,
    );

    const platformRoleBinding = new k8s.rbac.v1.RoleBinding(
      `${resourceName}-platformRoleBinding`,
      {
        metadata: {
          name: `${namePrefix}-platform`,
          namespace: args.platform.namespace,
          labels: sharedLabels,
        },
        roleRef: {
          apiGroup: 'rbac.authorization.k8s.io',
          kind: 'Role',
          name: platformRole.metadata.name,
        },
        subjects: [
          {
            kind: 'ServiceAccount',
            name: serviceAccount.metadata.name,
            namespace: args.namespace,
          },
        ],
      },
      {
        ...k8sOpts,
        dependsOn: [platformRole, serviceAccount],
      },
    );

    const scriptConfigMap = new k8s.core.v1.ConfigMap(
      `${resourceName}-script`,
      {
        metadata: {
          name: `${namePrefix}-script`,
          namespace: args.namespace,
          labels: {
            ...sharedLabels,
            'app.kubernetes.io/component': 'script',
          },
        },
        data: {
          'run.sh': fs.readFileSync(path.join(ASSETS_DIR, 'run.sh'), 'utf8'),
          'worker.sh': fs.readFileSync(
            path.join(ASSETS_DIR, 'worker.sh'),
            'utf8',
          ),
          'backup-slack-notify.v1.sh': fs.readFileSync(
            path.join(
              resolveCustomResourcesPackageRoot(),
              'templates',
              'backup-slack-notify.v1.sh',
            ),
            'utf8',
          ),
        },
      },
      {
        ...k8sOpts,
        // 고정 metadata.name — create-before-delete replace는 AlreadyExists
        deleteBeforeReplace: true,
      },
    );

    const buildOrchestratorPodTemplate = (
      target: PvcSnapshotArchiveTargetShape,
      labels: Record<string, string>,
    ) => ({
      metadata: {
        labels: {
          ...labels,
          'backup.apexcaptain.com/role': 'orchestrator',
        },
        annotations: {
          'backup.apexcaptain.com/pvc': target.pvcName,
          'sidecar.istio.io/inject': 'false',
        },
      },
      spec: {
        restartPolicy: 'Never' as const,
        serviceAccountName: serviceAccount.metadata.name,
        // 메모리 압박 시 플랫폼보다 먼저 축출 (@see PriorityClass workload-batch)
        priorityClassName: 'workload-batch',
        containers: [
          {
            name: 'orchestrator',
            image: utils.configs.containerImages.alpine,
            imagePullPolicy: 'IfNotPresent' as const,
            command: ['/bin/sh', '-ec'],
            args: [
              [
                'echo "https://dl-cdn.alpinelinux.org/alpine/v3.21/community" >> /etc/apk/repositories',
                `timeout ${APK_INSTALL_TIMEOUT_SEC} apk add --no-cache bash curl jq kubectl coreutils tzdata`,
                'exec bash /scripts/run.sh',
              ].join('\n'),
            ],
            env: [
              { name: 'NS', value: args.namespace },
              { name: 'SRC_PVC', value: target.pvcName },
              {
                name: 'SNAP_CLASS',
                value: args.platform.volumeSnapshotClassName,
              },
              {
                name: 'CLONE_STORAGE_CLASS',
                value: target.clone?.storageClassName ?? '',
              },
              {
                name: 'CLONE_SIZE',
                value: target.clone?.size ?? '',
              },
              {
                name: 'CRED_SECRET',
                value: args.platform.credentialsSecretName,
              },
              {
                name: 'SLACK_SECRET_NAME',
                value: args.platform.slackSecretName,
              },
              {
                name: 'BACKUP_NOTIFY_LABEL',
                value: pulumi.interpolate`${args.namespace}/${target.pvcName}`,
              },
              {
                name: 'SLACK_NOTIFY_ON_SUCCESS',
                value: notifyOnSuccess ? 'true' : 'false',
              },
              {
                name: 'SA',
                value: serviceAccount.metadata.name,
              },
              { name: 'LANE', value: 'dr' },
              {
                name: 'KEEP_WITHIN',
                value: target.keepWithin,
              },
              {
                name: 'PLATFORM_NS',
                value: args.platform.namespace,
              },
              {
                name: 'LEASE_NAME',
                value: args.platform.drLeaseName,
              },
              {
                name: 'PLATFORM_CONFIG_CM',
                value: args.platform.configMapName,
              },
              {
                name: 'SCRIPT_CM',
                value: scriptConfigMap.metadata.name,
              },
              { name: 'RESOURCE_PREFIX', value: namePrefix },
              {
                name: 'ALPINE_IMAGE',
                value: utils.configs.containerImages.alpine,
              },
              ...workerEnvForTarget(target),
            ],
            volumeMounts: [
              {
                name: 'scripts',
                mountPath: '/scripts',
                readOnly: true,
              },
            ],
            // VPA 2026-10-12: qBit mem target 237Mi / cpu 271m, Vikunja mem 105Mi / cpu 296m.
            // 공유 잡이라 더 큰 target을 덮음. upperBound 스파이크는 쓰지 않음
            resources: {
              requests: { cpu: '100m', memory: '256Mi' },
              limits: { cpu: '1', memory: '512Mi' },
            },
          },
        ],
        volumes: [
          {
            name: 'scripts',
            configMap: {
              name: scriptConfigMap.metadata.name,
              defaultMode: 0o755,
            },
          },
        ],
      },
    });

    const sharedDependsOn = [
      scriptConfigMap,
      serviceAccount,
      role,
      roleBinding,
      platformRole,
      platformRoleBinding,
    ];

    const cronJobNames: string[] = [];
    const onceJobNames: string[] = [];

    for (const target of targets) {
      if (pulumi.Output.isInstance(target.id)) {
        throw new Error(
          'pvc-snapshot-archive-v1: target.id must be a concrete string (not Output)',
        );
      }
      const targetId = target.id as string;
      const labels = {
        ...sharedLabels,
        'backup.apexcaptain.com/target': targetId,
      };
      const cronJobName = `${namePrefix}-${targetId}`;
      cronJobNames.push(cronJobName);
      const podTemplate = buildOrchestratorPodTemplate(target, labels);

      new k8s.batch.v1.CronJob(
        `${resourceName}-cron-${targetId}`,
        {
          metadata: {
            name: cronJobName,
            namespace: args.namespace,
            labels,
            annotations: {
              'backup.apexcaptain.com/pvc': target.pvcName,
            },
          },
          spec: {
            schedule: target.schedule.cron,
            timeZone: target.schedule.timezone,
            concurrencyPolicy: 'Forbid',
            successfulJobsHistoryLimit: 1,
            failedJobsHistoryLimit: 3,
            jobTemplate: {
              metadata: {
                labels: {
                  ...labels,
                  'backup.apexcaptain.com/role': 'orchestrator',
                },
                annotations: {
                  'backup.apexcaptain.com/pvc': target.pvcName,
                },
              },
              spec: {
                backoffLimit: 1,
                activeDeadlineSeconds: ORCHESTRATOR_ACTIVE_DEADLINE_SECONDS,
                ttlSecondsAfterFinished: 86400,
                template: podTemplate,
              },
            },
          },
        },
        {
          ...k8sOpts,
          dependsOn: sharedDependsOn,
        },
      );

      if (runOnceOnCreate) {
        const onceJobName = `${cronJobName}-once`;
        onceJobNames.push(onceJobName);
        new k8s.batch.v1.Job(
          `${resourceName}-once-${targetId}`,
          {
            metadata: {
              name: onceJobName,
              namespace: args.namespace,
              labels: {
                ...labels,
                'backup.apexcaptain.com/role': 'bootstrap',
              },
              annotations: {
                'backup.apexcaptain.com/pvc': target.pvcName,
              },
            },
            spec: {
              backoffLimit: 1,
              activeDeadlineSeconds: ORCHESTRATOR_ACTIVE_DEADLINE_SECONDS,
              ttlSecondsAfterFinished: 86400,
              template: podTemplate,
            },
          },
          {
            ...k8sOpts,
            // create 시에만 실행. 이후 스크립트/env 변경으로 Job 재실행 방지
            deleteBeforeReplace: true,
            ignoreChanges: ['spec'],
            dependsOn: sharedDependsOn,
          },
        );
      }
    }

    return {
      output: pulumi.output({
        namespace: args.namespace,
        namePrefix,
        scriptConfigMapName: scriptConfigMap.metadata.name,
        serviceAccountName: serviceAccount.metadata.name,
        cronJobNames,
        onceJobNames,
        runOnceOnCreate,
        notifyOnSuccess,
      }),
      secret: pulumi.secret({}),
    };
  },
);
