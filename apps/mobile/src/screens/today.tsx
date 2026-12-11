import { Ionicons } from '@expo/vector-icons';
import {
  addDays,
  computeCurrentStreak,
  formatDisplayDate,
  getLocalDateString,
  selectLocalFlashback,
} from '@withink/core';
import { useRouter } from 'expo-router';
import * as React from 'react';
import {
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  View,
} from 'react-native';

import { Screen } from '@/components/screen';
import { ThemedText } from '@/components/themed-text';
import {
  Card,
  Divider,
  EmptyState,
  InstrumentHeader,
  MeridianRule,
  Skeleton,
  StatReadout,
  TickRule,
} from '@/components/ui';
import { Radii, Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { readFlashbackHistory } from '@/lib/flashback-history';
import { useDiary } from '@/providers/diary-provider';

export function TodayScreen() {
  const theme = useTheme();
  const router = useRouter();
  const {
    session,
    entries,
    pending,
    loadingData,
    syncing,
    syncState,
    syncNotice,
    lastSyncedAt,
    syncNow,
    revision,
  } = useDiary();

  const today = getLocalDateString();
  const yesterday = addDays(today, -1);
  const todayEntry = entries.find((entry) => entry.date === today);
  const yesterdayEntry = entries.find((entry) => entry.date === yesterday);
  const recent = entries.slice(0, 5);
  const streak = computeCurrentStreak(
    entries.map((entry) => entry.date),
    today,
  );

  const [flashback, setFlashback] = React.useState<{
    date: string;
    label: string;
  } | null>(null);

  React.useEffect(() => {
    let cancelled = false;
    void (async () => {
      const history = await readFlashbackHistory();
      const result = selectLocalFlashback(
        entries.map((entry) => entry.date),
        today,
        history,
      );
      if (!cancelled) setFlashback(result.pick);
    })();
    return () => {
      cancelled = true;
    };
  }, [entries, today, revision]);

  const openEntry = React.useCallback(
    (date: string) => {
      router.push({ pathname: '/entries/[date]', params: { date } });
    },
    [router],
  );

  const firstName =
    (session?.user.name ?? '').trim().split(/\s+/)[0] || 'Writer';

  const flashbackEntry = flashback
    ? entries.find((entry) => entry.date === flashback.date)
    : undefined;

  return (
    <Screen>
      <ScrollView
        contentContainerStyle={styles.content}
        refreshControl={
          <RefreshControl
            onRefresh={() => void syncNow()}
            refreshing={syncing}
            tintColor={theme.accent}
          />
        }
        showsVerticalScrollIndicator={false}
      >
        <InstrumentHeader
          readout={
            <>
              <ThemedText type="readout" themeColor="textSecondary">
                {formatDisplayDate(today, {
                  weekday: 'long',
                  month: 'long',
                  day: 'numeric',
                })}
              </ThemedText>
              <ThemedText type="readout" themeColor="textSecondary">
                ·{' '}
              </ThemedText>
              <SyncReadout
                lastSyncedAt={lastSyncedAt}
                pending={pending}
                syncNotice={syncNotice}
                syncState={syncState}
              />
            </>
          }
          title={<HeroTitle firstName={firstName} />}
        />

        <View style={styles.todayBlock}>
          <MeridianRule height={72} nodes={3} />
          <Pressable
            accessibilityLabel={
              todayEntry ? "Open today's entry" : "Write today's entry"
            }
            accessibilityRole="button"
            onPress={() => openEntry(today)}
            style={({ pressed }) => [styles.todayBody, { opacity: pressed ? 0.6 : 1 }]}
          >
            <ThemedText type="readout" themeColor="accent">
              {todayEntry ? 'Today · written' : 'Today · awaiting'}
            </ThemedText>
            <ThemedText type="h2" style={styles.todayTitle}>
              {todayEntry
                ? todayEntry.title || 'Untitled Reflection'
                : 'A page waiting to be written'}
            </ThemedText>
            <ThemedText
              numberOfLines={4}
              type="journal"
              themeColor="textSecondary"
            >
              {todayEntry
                ? todayEntry.snippet ||
                  (todayEntry.contentText
                    ? todayEntry.contentText.slice(0, 220)
                    : 'This entry is empty. Open it to write your thoughts.')
                : 'Start with a sentence. The rest will follow.'}
            </ThemedText>
            <View style={styles.todayAction}>
              <ThemedText type="title" themeColor="accent">
                {todayEntry ? 'Edit entry' : "Write today's entry"}
              </ThemedText>
              <Ionicons color={theme.accent} name="arrow-forward" size={16} />
            </View>
          </Pressable>
        </View>

        {!loadingData && entries.length === 0 ? (
          <Card style={styles.noticeCard}>
            <ThemedText type="title">Restore journal</ThemedText>
            <ThemedText type="body" themeColor="textSecondary">
              This device has no local pages yet. Pull the encrypted archive
              from your account — it stays encrypted until it reaches this
              phone.
            </ThemedText>
            <Pressable
              accessibilityRole="button"
              disabled={syncing}
              onPress={() => void syncNow()}
              style={({ pressed }) => [
                styles.inlineAction,
                { borderColor: theme.border, opacity: pressed ? 0.6 : 1 },
              ]}
            >
              <ThemedText type="title">
                {syncing ? 'Restoring…' : 'Restore from cloud'}
              </ThemedText>
            </Pressable>
          </Card>
        ) : null}

        {!yesterdayEntry && !loadingData && entries.length > 0 ? (
          <Pressable
            accessibilityLabel="Write yesterday's reflection"
            accessibilityRole="button"
            onPress={() => openEntry(yesterday)}
            style={({ pressed }) => [
              styles.gapRow,
              {
                borderColor: theme.border,
                backgroundColor: theme.card,
                opacity: pressed ? 0.65 : 1,
              },
            ]}
          >
            <View style={styles.flex}>
              <ThemedText type="readout" themeColor="accent">
                Yesterday is blank
              </ThemedText>
              <ThemedText type="title">Write yesterday&apos;s reflection</ThemedText>
              <ThemedText type="helper" themeColor="textSecondary">
                A few lines are enough to keep the thread.
              </ThemedText>
            </View>
            <Ionicons color={theme.tick} name="arrow-forward" size={18} />
          </Pressable>
        ) : null}

        <View style={styles.readouts}>
          <StatReadout label="Streak" value={`${streak}d`} />
          <StatReadout label="Pages" value={String(entries.length)} />
          <StatReadout
            label="Waiting"
            value={pending > 0 ? String(pending) : '—'}
          />
        </View>
        <TickRule ticks={7} />

        {flashback ? (
          <View style={styles.section}>
            <View style={styles.flashbackHead}>
              <ThemedText type="readout" themeColor="textSecondary">
                Flashback · {flashback.label}
              </ThemedText>
            </View>
            <Pressable
              accessibilityLabel="Open flashback"
              accessibilityRole="button"
              onPress={() => router.push('/flashbacks')}
              style={({ pressed }) => ({ opacity: pressed ? 0.6 : 1 })}
            >
              <ThemedText type="h3">
                {flashbackEntry?.title || 'A reflection from your archives'}
              </ThemedText>
              <ThemedText type="readout" themeColor="textSecondary" style={styles.meta}>
                {formatDisplayDate(flashback.date, {
                  month: 'long',
                  day: 'numeric',
                  year: 'numeric',
                })}
                {flashbackEntry ? ` / ${flashbackEntry.wordCount} WORDS` : ''}
              </ThemedText>
              {flashbackEntry?.snippet ? (
                <ThemedText
                  numberOfLines={3}
                  type="journal"
                  themeColor="textSecondary"
                  style={styles.flashbackBody}
                >
                  {flashbackEntry.snippet}
                </ThemedText>
              ) : null}
            </Pressable>
          </View>
        ) : (
          <View style={styles.section}>
            <ThemedText type="readout" themeColor="textSecondary">
              Flashbacks
            </ThemedText>
            <ThemedText type="body" themeColor="textSecondary">
              Once your archive holds older pages, they return here to be re-read.
            </ThemedText>
          </View>
        )}

        <View style={styles.section}>
          <View style={styles.sectionHead}>
            <ThemedText type="h3">Recent pages</ThemedText>
            <Pressable
              accessibilityRole="button"
              hitSlop={8}
              onPress={() => router.push('/entries')}
            >
              <ThemedText type="title" themeColor="accent">
                The archive
              </ThemedText>
            </Pressable>
          </View>
          <Divider />

          {loadingData && entries.length === 0 ? (
            <View style={styles.skeletonList}>
              <Skeleton height={48} />
              <Skeleton height={48} />
              <Skeleton height={48} />
            </View>
          ) : recent.length === 0 ? (
            <EmptyState
              title="The index is empty"
              body="Today's page starts it."
            />
          ) : (
            recent.map((entry) => (
              <Pressable
                key={entry.date}
                accessibilityRole="button"
                onPress={() => openEntry(entry.date)}
                style={({ pressed }) => [
                  styles.recentRow,
                  { borderBottomColor: theme.border, opacity: pressed ? 0.6 : 1 },
                ]}
              >
                <ThemedText type="readout" themeColor="textSecondary" style={styles.recentDate}>
                  {formatDisplayDate(entry.date, {
                    month: 'short',
                    day: 'numeric',
                  })}
                </ThemedText>
                <View style={styles.recentText}>
                  <ThemedText numberOfLines={1} type="title">
                    {entry.title || 'Untitled Reflection'}
                  </ThemedText>
                  <ThemedText type="helper" themeColor="textSecondary">
                    {entry.wordCount} {entry.wordCount === 1 ? 'word' : 'words'}
                  </ThemedText>
                </View>
                {entry.mood ? <MoodDot mood={entry.mood} /> : null}
              </Pressable>
            ))
          )}
        </View>

        <View style={{ height: Spacing.five }} />
      </ScrollView>
    </Screen>
  );
}

function HeroTitle({ firstName }: { firstName: string }) {
  const theme = useTheme();
  return (
    <>
      The observatory of{' '}
      <ThemedText type="hero" style={{ color: theme.accent, fontStyle: 'italic' }}>
        {firstName}
      </ThemedText>
    </>
  );
}

function SyncReadout({
  pending,
  syncNotice,
  syncState,
  lastSyncedAt,
}: {
  pending: number;
  syncNotice: string | null;
  syncState: string;
  lastSyncedAt: number | null;
}) {
  const theme = useTheme();
  const text =
    syncNotice ??
    (pending > 0
      ? `${pending} ${pending === 1 ? 'change' : 'changes'} waiting`
      : syncState === 'offline'
        ? 'Offline · safe on device'
        : lastSyncedAt
          ? 'Synced'
          : 'Sync starts with your first page');
  const dot =
    syncNotice || syncState === 'offline'
      ? theme.warning
      : pending > 0
        ? theme.accent
        : theme.success;
  return (
    <View style={styles.syncRow}>
      <View style={[styles.syncDot, { backgroundColor: dot }]} />
      <ThemedText type="readout" themeColor="textSecondary">
        {text}
      </ThemedText>
    </View>
  );
}

function MoodDot({ mood }: { mood: number }) {
  const theme = useTheme();
  const level = Math.min(5, Math.max(1, mood)) as 1 | 2 | 3 | 4 | 5;
  return (
    <View
      accessibilityLabel={`Mood ${mood} of 5`}
      style={[
        styles.moodDot,
        {
          backgroundColor: theme.mood[level].background,
          borderColor: theme.mood[level].border,
        },
      ]}
    >
      <View style={[styles.moodDotCore, { backgroundColor: theme.mood[level].solid }]} />
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  content: { paddingBottom: Spacing.five },
  todayBlock: {
    flexDirection: 'row',
    gap: Spacing.three,
    paddingTop: Spacing.four,
  },
  todayBody: { flex: 1, gap: Spacing.two },
  todayTitle: { marginTop: 2 },
  todayAction: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.one,
    marginTop: Spacing.one,
  },
  noticeCard: { marginTop: Spacing.four, gap: Spacing.two },
  inlineAction: {
    alignSelf: 'flex-start',
    minHeight: 44,
    justifyContent: 'center',
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: Radii.md,
    paddingHorizontal: Spacing.three,
  },
  gapRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.three,
    marginTop: Spacing.three,
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: Radii.lg,
    padding: Spacing.three,
  },
  readouts: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    gap: Spacing.three,
    paddingTop: Spacing.five,
    paddingBottom: Spacing.three,
  },
  section: { gap: Spacing.two, paddingTop: Spacing.four },
  sectionHead: {
    flexDirection: 'row',
    alignItems: 'baseline',
    justifyContent: 'space-between',
    gap: Spacing.three,
  },
  flashbackHead: { flexDirection: 'row', alignItems: 'center', gap: Spacing.two },
  flashbackBody: { marginTop: Spacing.one },
  meta: { marginTop: 2 },
  skeletonList: { gap: Spacing.three },
  recentRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.three,
    minHeight: 56,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  recentDate: { width: 52 },
  recentText: { flex: 1, gap: 1 },
  syncRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  syncDot: { width: 6, height: 6, borderRadius: 3 },
  moodDot: {
    width: 16,
    height: 16,
    borderRadius: 8,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  moodDotCore: { width: 6, height: 6, borderRadius: 3 },
});
