import { useLocalSearchParams, useRouter } from 'expo-router';
import { Coins, HardDrive, Settings2, Users } from 'lucide-react-native';
import { type ReactNode, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Pressable, StyleSheet, View } from 'react-native';
import {
  loadMembers,
  loadProjects,
  refreshSession,
  releaseProjectConsumables,
  shareProjectConsumables,
} from '@/functionality';
import type { ProjectId } from '@/types/id';
import { StatRing } from '@/ui/components/common/stat-ring';
import { ProjectMusic } from '@/ui/components/music/project-music';
import { MiniPlayer, useSongPlayer } from '@/ui/components/music/song-player';
import { MemberList } from '@/ui/components/people/member-list';
import { MemberSheet } from '@/ui/components/people/member-sheet';
import { InviteBlocks } from '@/ui/components/project/invite-blocks';
import { LabelsManager } from '@/ui/components/project/labels-manager';
import { confirmAction } from '@/ui/confirm';
import { money, moneyNumber, size, sizeParts } from '@/ui/format';
import { useAccount, useMembers, useProjectCard } from '@/ui/hooks';
import { Board, pageBody } from '@/ui/kit/chrome/bars';
import { BottomSheet } from '@/ui/kit/chrome/bottom-sheet';
import { Button, IconButton } from '@/ui/kit/controls/button';
import { Slider } from '@/ui/kit/controls/slider';
import { Card } from '@/ui/kit/primitives/card';
import { Text } from '@/ui/kit/primitives/text';
import { BackBar, Missing } from '@/ui/screens/chrome';
import { space, themed, useTheme } from '@/ui/theme';

type Metric = 'people' | 'storage' | 'money';

const MIB = 1024 ** 2;
const DOLLAR = 1_000_000_000;

export default function ProjectInfoScreen() {
  const { t } = useTranslation();
  const router = useRouter();
  const { color } = useTheme();
  const styles = useStyles();
  const player = useSongPlayer();
  const { id } = useLocalSearchParams<{ id: string }>();
  const projectId = id as ProjectId;
  const project = useProjectCard(projectId);
  const membersState = useMembers(projectId);
  const account = useAccount();
  const [metric, setMetric] = useState<Metric | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [storageMb, setStorageMb] = useState(1);
  const [moneyDollars, setMoneyDollars] = useState(1);

  useEffect(() => {
    void loadProjects();
    void loadMembers(projectId).catch(() => undefined);
  }, [projectId]);

  if (!project) {
    return <Missing title={t('project.title')} message={t('project.notFound')} />;
  }

  const members = membersState.members;
  const selected = selectedId
    ? (members.find((member) => member.userId === selectedId) ?? null)
    : null;
  const storage = project.consumables.storage;
  const funds = project.consumables.money;
  const ownStorage = account ? account.consumables.storage.available : 0;
  const ownMoney = account ? account.consumables.money.available : 0;
  const storageMax = Math.max(1, Math.floor(ownStorage / MIB));
  const storageValue = Math.min(storageMb, storageMax);
  const moneyMax = Math.max(1, Math.floor(ownMoney / DOLLAR));
  const moneyValue = Math.min(moneyDollars, moneyMax);
  const used = storage.used;
  const capacity = storage.total;
  const totalMoney = Math.max(0, funds.balance);
  const leftMoney = funds.available;
  const usedParts = sizeParts(used);
  const capacityParts = sizeParts(capacity);

  const shareStorage = () => {
    confirmAction({
      confirm: t('info.share'),
      onConfirm: () => {
        void shareProjectConsumables(projectId, { storage: storageValue * MIB }).then(() =>
          setStorageMb(1),
        );
      },
    });
  };

  const shareMoney = () => {
    confirmAction({
      confirm: t('info.share'),
      onConfirm: () => {
        void shareProjectConsumables(projectId, { money: moneyValue * DOLLAR }).then(() =>
          setMoneyDollars(1),
        );
      },
    });
  };

  const releaseStorage = () => {
    confirmAction({
      confirm: t('info.release'),
      onConfirm: () => {
        void releaseProjectConsumables(projectId, { storage: true });
      },
    });
  };

  const releaseMoney = () => {
    confirmAction({
      confirm: t('info.release'),
      onConfirm: () => {
        void releaseProjectConsumables(projectId, { money: true });
      },
    });
  };

  return (
    <View style={styles.root}>
      <Board
        body={player.song ? [pageBody, styles.bodyLifted] : pageBody}
        refresh={() =>
          Promise.allSettled([
            refreshSession(true),
            loadProjects(true),
            loadMembers(projectId, true),
          ])
        }
        bar={
          <BackBar
            title={project.title}
            right={
              <IconButton
                icon={Settings2}
                label={t('project.settings')}
                tone="surface"
                size={44}
                onPress={() =>
                  router.navigate({ pathname: '/project/[id]/settings', params: { id: projectId } })
                }
              />
            }
          />
        }
      >
        <Card style={styles.stats}>
          <Stat
            icon={<Users size={26} color={color.paper} />}
            value={project.memberCount > 0 ? project.sharedCount / project.memberCount : 0}
            label={`${project.sharedCount} / ${project.memberCount}`}
            onPress={() => setMetric('people')}
          />
          <Stat
            icon={<HardDrive size={26} color={color.paper} />}
            value={capacity > 0 ? used / capacity : 0}
            label={`${usedParts.value} / ${capacityParts.value} ${capacityParts.unit}`}
            onPress={() => setMetric('storage')}
          />
          <Stat
            icon={<Coins size={26} color={color.paper} />}
            value={totalMoney > 0 ? leftMoney / totalMoney : 0}
            label={`${moneyNumber(leftMoney)} / ${money(totalMoney)}`}
            onPress={() => setMetric('money')}
          />
        </Card>

        <MemberList
          members={members}
          loading={membersState.status === 'loading'}
          onSelect={(member) => setSelectedId(member.userId)}
          onAdd={() => setMetric('people')}
        />

        <LabelsManager projectId={projectId} />

        <ProjectMusic projectId={projectId} player={player} />

        <MemberSheet projectId={projectId} member={selected} onClose={() => setSelectedId(null)} />

        <BottomSheet visible={metric !== null} onClose={() => setMetric(null)}>
          {metric === 'people' ? (
            <InviteBlocks projectId={projectId} projectTitle={project.title} />
          ) : null}
          {metric === 'storage' ? (
            <>
              <Slider
                value={storageValue}
                onChange={setStorageMb}
                min={1}
                max={storageMax}
                valueLabel={size(storageValue * MIB)}
                minLabel={size(MIB)}
                maxLabel={size(storageMax * MIB)}
                label={t('info.shareStorage')}
              />
              <Button
                label={t('info.share')}
                variant="secondary"
                disabled={ownStorage < MIB}
                onPress={shareStorage}
              />
              <Button
                label={t('info.releaseStorage')}
                variant="secondary"
                disabled={capacity - used <= 0}
                onPress={releaseStorage}
              />
            </>
          ) : null}
          {metric === 'money' ? (
            <>
              <Slider
                value={moneyValue}
                onChange={setMoneyDollars}
                min={1}
                max={moneyMax}
                valueLabel={money(moneyValue * DOLLAR)}
                minLabel={money(DOLLAR)}
                maxLabel={money(moneyMax * DOLLAR)}
                label={t('info.shareMoney')}
              />
              <Button
                label={t('info.share')}
                variant="secondary"
                disabled={ownMoney < DOLLAR}
                onPress={shareMoney}
              />
              <Button
                label={t('info.releaseMoney')}
                variant="secondary"
                disabled={funds.available <= 0}
                onPress={releaseMoney}
              />
            </>
          ) : null}
        </BottomSheet>
      </Board>

      <MiniPlayer player={player} />
    </View>
  );
}

function Stat({
  icon,
  value,
  label,
  onPress,
}: {
  icon: ReactNode;
  value: number;
  label: string;
  onPress: () => void;
}) {
  const styles = useStyles();
  return (
    <Pressable onPress={onPress} accessibilityRole="button" style={styles.stat}>
      <StatRing value={value} size={68} stroke={6}>
        {icon}
      </StatRing>
      <Text role="meta" tone="muted" numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.7}>
        {label}
      </Text>
    </Pressable>
  );
}

const useStyles = themed(() =>
  StyleSheet.create({
    root: {
      flex: 1,
    },
    bodyLifted: {
      paddingBottom: 120,
    },
    stats: {
      flexDirection: 'row',
      padding: space.s4,
      gap: space.s3,
    },
    stat: {
      flex: 1,
      alignItems: 'center',
      gap: space.s2,
    },
  }),
);
