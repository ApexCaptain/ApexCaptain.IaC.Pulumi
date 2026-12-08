/**
 * Workstation "앱" 스택 — Jellyfin 등 사용자 서비스
 *
 * `k8s-workstation-system` output( mesh gateway, storage class, Authentik group )을 참조.
 * PROD 스택에서만 Jellyfin을 올린다 — dev/staging은 비용·노이즈 줄이기.
 */
import { authentik } from '@common/bridged-provider';
import * as nexus from '@common/nexus';
import * as utils from '@common/utils';
import { cloudflareContract } from '@infra/cloudflare/src/contract';
import { k8sWorkstationSystemContract } from '@infra/k8s-workstation-system/src/contract';
import * as kubernetes from '@pulumi/kubernetes';
import * as pulumi from '@pulumi/pulumi';
import * as vault from '@pulumi/vault';
import CronTime from 'cron-time-generator';
import Timezone from 'timezone-enum';
import * as components from './components';

export const k8sWorkstationAppsContract = new nexus.classes.Contract(
  __filename,
  async () => {
    // ESC
    const commonEsc = nexus.esc.commonEsc;
    const projectEsc = nexus.esc.k8sWorkstationAppsEsc;

    // K8s Provider
    const workstationK8sProvider = new kubernetes.Provider(
      'workstationK8sProvider',
      {
        kubeconfig: nexus.esc.commonEsc.esc.workstationKubeconfig,
      },
    );
    const authentikProvider = new authentik.Provider(
      'authentikProvider',
      k8sWorkstationSystemContract.secret.providerConfigs.authentik,
    );
    const vaultProvider = new vault.Provider(
      'vaultProvider',
      k8sWorkstationSystemContract.secret.providerConfigs.vault,
    );

    // Production Only Apps
    if (pulumi.getStack() === utils.enums.StackStage.PROD) {
      const jellyfinHost =
        cloudflareContract.output.zones.ayteneve93com.records.jellyfin;
      const authentikHost =
        cloudflareContract.output.zones.ayteneve93com.records.auth;

      // Jellyfin
      const jellyfinAuthentik =
        new components.jellyfin.JellyfinAuthentikComponent(
          'jellyfinAuthentik',
          {
            hosts: {
              jellyfin: jellyfinHost,
              authentik: authentikHost,
            },
            oidcProviderName: 'authentik',
            authentik: {
              allowedGroupId:
                k8sWorkstationSystemContract.output.authentik.groupIds
                  .applicationUserGroup,
              flow: {
                authorizationFlowId:
                  k8sWorkstationSystemContract.output.authentik.flow
                    .defaultProviderAuthorizationImplicitConsentId,
                invalidationFlowId:
                  k8sWorkstationSystemContract.output.authentik.flow
                    .defaultInvalidationFlowId,
              },
            },
            providers: {
              authentik: authentikProvider,
            },
          },
        );

      const jellyfinHelmChart =
        new components.jellyfin.JellyfinHelmChartComponent(
          'jellyfinHelmChart',
          {
            helm: {
              jellyfin: {
                version: utils.configs.helmChartVersions.jellyfin,
                repositoryUrl:
                  commonEsc.esc.helmRepositoryUrls[
                    'jellyfin.github.io/jellyfin-helm'
                  ],
              },
            },
            sftpUserName: commonEsc.esc.adapter.sftp.userName,
            sftp: {
              issuerGroupName: 'System Manager',
              issuerIdentityGroupId:
                k8sWorkstationSystemContract.output.vault.identityGroupIds.apply(
                  ids => ids['System Manager'],
                ),
              hostPrincipals: [
                commonEsc.esc.workstationIptimeDomain,
                commonEsc.esc.workstationIpV4Address,
              ],
              userCaMount:
                k8sWorkstationSystemContract.secret.vault.ssh.userCaMount,
              hostCaMount:
                k8sWorkstationSystemContract.secret.vault.ssh.hostCaMount,
              kvMount: k8sWorkstationSystemContract.secret.vault.kvMount,
              slackWebhookUrl: projectEsc.esc.slackWebhookUrlVaultInfraWarning,
              vaultConnectionRef:
                k8sWorkstationSystemContract.output.vaultSecretsOperator
                  .vaultConnectionRef,
              kubernetesAuthMountPath:
                k8sWorkstationSystemContract.secret.vault
                  .kubernetesAuthMountPath,
              vault: {
                address:
                  k8sWorkstationSystemContract.secret.vault.cluster.address,
                tlsServerName:
                  k8sWorkstationSystemContract.secret.vault.cluster
                    .tlsServerName,
                ca: {
                  namespace:
                    k8sWorkstationSystemContract.secret.vault.cluster.namespace,
                  secretName:
                    k8sWorkstationSystemContract.secret.vault.cluster
                      .rootCaSecretName,
                },
              },
            },
            directGateway: {
              gatewayPath:
                k8sWorkstationSystemContract.output.gatewayPaths
                  .directGatewayPath,
              jellyfinSftp: {
                port: commonEsc.esc.istioNetwork.workstationDirectGateway
                  .jellyfinSftpPort,
              },
            },
            pvc: {
              jellyfinConfig: {
                storageClass:
                  k8sWorkstationSystemContract.output.storageClasses
                    .longhornSsdRetain,
                size: '10Gi',
              },
              jellyfinMedia: {
                storageClass:
                  k8sWorkstationSystemContract.output.storageClasses
                    .longhornHddRetain,
                size: '2Ti',
              },
              jellyfinCache: {
                storageClass:
                  k8sWorkstationSystemContract.output.storageClasses
                    .longhornSsd,
                size: '10Gi',
              },
            },
            gpu: {
              runtimeClassName:
                k8sWorkstationSystemContract.output.gpu.runtimeClassName,
            },
            providers: {
              kubernetes: workstationK8sProvider,
              vault: vaultProvider,
            },
          },
          {
            dependsOn: [jellyfinAuthentik],
          },
        );

      new components.jellyfin.JellyfinServiceMeshComponent(
        'jellyfinServiceMesh',
        {
          namespace: jellyfinHelmChart.output.namespace,
          authorizationPolicy: {
            from: {
              istioIngress: {
                namespace: k8sWorkstationSystemContract.output.namespaces.istio,
                serviceAccountName:
                  k8sWorkstationSystemContract.output.serviceAccounts
                    .istioIngressGateway,
              },
            },
          },
          ingress: {
            jellyfinWebUi: {
              host: jellyfinHost,
              serviceName: jellyfinHelmChart.output.services.jellyfin.name,
              gatewayPath:
                k8sWorkstationSystemContract.output.gatewayPaths
                  .ingressGatewayPath,
              port: jellyfinHelmChart.output.services.jellyfin.port.webUi,
            },
          },
          providers: {
            kubernetes: workstationK8sProvider,
          },
        },
        {
          dependsOn: [jellyfinHelmChart],
        },
      );

      new components.jellyfin.JellyfinBackupComponent(
        'jellyfinBackup',
        {
          namespace: jellyfinHelmChart.output.namespace,
          runOnceOnCreate: false,
          notifyOnSuccess: false,
          dr: {
            targets: [
              {
                id: 'config',
                pvcName: jellyfinHelmChart.output.pvcs.config.name,
                // 원본이 longhorn-ssd-retain — 상속하면 clone PV가 Released로 남는다
                clone: {
                  storageClassName:
                    k8sWorkstationSystemContract.output.storageClasses
                      .longhornSsd,
                },
                schedule: {
                  // 목 12:00 KST — DR 4종 요일 분산
                  cron: CronTime.everyThursdayAt(12),
                  timezone: Timezone['Asia/Seoul'],
                },
                keepWithin: '30d',
                worker: {
                  resources: {
                    requests: { cpu: '100m', memory: '512Mi' },
                    limits: { cpu: '2', memory: '3Gi' },
                  },
                  workEmptyDirSize: '8Gi',
                },
              },
            ],
          },
          platform: {
            namespace:
              k8sWorkstationSystemContract.output.pcloudBackup.namespace,
            configMapName:
              k8sWorkstationSystemContract.output.pcloudBackup.configMapName,
            credentialsSecretName:
              k8sWorkstationSystemContract.output.pcloudBackup
                .credentialsSecretName,
            slackSecretName:
              k8sWorkstationSystemContract.output.pcloudBackup.slackSecretName,
            drLeaseName:
              k8sWorkstationSystemContract.output.pcloudBackup.drLeaseName,
            volumeSnapshotClassName:
              k8sWorkstationSystemContract.output.pcloudBackup
                .volumeSnapshotClassName,
          },
          providers: {
            kubernetes: workstationK8sProvider,
          },
        },
        {
          dependsOn: [jellyfinHelmChart],
        },
      );
    }

    // Price Quest
    const priceQuestBase = new components.priceQuest.PriceQuestBaseComponent(
      'priceQuestBase',
      {
        providers: {
          kubernetes: workstationK8sProvider,
        },
      },
    );

    const priceQuestVault = new components.priceQuest.PriceQuestVaultComponent(
      'priceQuestVault',
      {
        namespace: priceQuestBase.output.namespace,
        projectName: priceQuestBase.output.projectName,
        vault: {
          oidcMountAccessor:
            k8sWorkstationSystemContract.secret.vault.oidcMountAccessor,
          coderJwtMountAccessor:
            k8sWorkstationSystemContract.secret.vault.coderJwtMountAccessor,
          kvMount: k8sWorkstationSystemContract.secret.vault.kvMount,
          vaultConnectionRef:
            k8sWorkstationSystemContract.output.vaultSecretsOperator
              .vaultConnectionRef,
          kubernetesAuthMountPath:
            k8sWorkstationSystemContract.secret.vault.kubernetesAuthMountPath,
        },
        providers: {
          authentik: authentikProvider,
          vault: vaultProvider,
          kubernetes: workstationK8sProvider,
        },
      },
      {
        dependsOn: [priceQuestBase],
      },
    );

    return {
      output: pulumi.output({}),
      secret: pulumi.secret({}),
    };
  },
);
