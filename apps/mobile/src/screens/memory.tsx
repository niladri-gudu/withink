import type {
  MemoryDecision,
  MemoryEvidence,
  MemoryEvolutionPoint,
  MemoryResurfacingSection,
  MemoryThread,
} from '@withink/core/memory';
import { formatDisplayDate, getLocalDateString } from '@withink/core';
import { useRouter, type Href } from 'expo-router';
import * as React from 'react';
import {
  ActivityIndicator,
  Pressable,
  ScrollView,
  StyleSheet,
  View,
} from 'react-native';

import { Screen } from '@/components/screen';
import { ThemedText } from '@/components/themed-text';
import { Button, Divider, EmptyState, Field } from '@/components/ui';
import { Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import {
  dismissMobileMemories,
  readMobileDismissals,
} from '@/lib/memory-dismissals';
import { mobileMemoryInstrument } from '@/lib/memory-index';
import { mobileLocalStore } from '@/lib/local-store';
import { useDiary } from '@/providers/diary-provider';

/**
 * The Memory Instrument on the phone.
 *
 * Same engine and same evidence-only contract as the web surface: threads,
 * dated appearances of a term, explicitly marked decisions, and dismissible
 * resurfacing. Rows link to the real entry route; nothing is generated.
 *
 * Callers: `app/(app)/memory.tsx` (expo-router) and the More sheet.
 */

type ViewId = 'threads' | 'evolution' | 'decisions' | 'resurface';

const VIEWS: readonly { id: ViewId; label: string; note: string }[] = [
  {
    id: 'threads',
    label: 'Threads',
    note: 'Words that keep returning across different years.',
  },
  {
    id: 'evolution',
    label: 'Evolution',
    note: 'Every dated appearance of one word, in order.',
  },
  {
    id: 'decisions',
    label: 'Decisions',
    note: 'Only the lines you marked yourself with ^decision.',
  },
  {
    id: 'resurface',
    label: 'Resurface',
    note: 'Older history, offered without interruption.',
  },
];

interface Loadable<T> {
  data: T | null;
  loading: boolean;
  error: boolean;
}

/** One async capability read, keyed by its inputs and cancellable. */
function useLoadable<T>(
  key: string | null,
  run: () => Promise<T>,
): Loadable<T> & { reload: () => void } {
  const [nonce, setNonce] = React.useState(0);
  const [result, setResult] = React.useState<{
    requestKey: string;
    data: T | null;
    error: boolean;
  } | null>(null);
  const runRef = React.useRef(run);

  // Derived, never written during render: a key change or a retry is "loading"
  // until its own result lands, and stale results cannot render under a new key.
  const requestKey = key === null ? null : `${key}#${nonce}`;

  React.useEffect(() => {
    runRef.current = run;
  });

  React.useEffect(() => {
    if (requestKey === null) return;
    let cancelled = false;
    void runRef
      .current()
      .then((data) => {
        if (!cancelled) setResult({ requestKey, data, error: false });
      })
      .catch(() => {
        if (!cancelled) setResult({ requestKey, data: null, error: true });
      });
    return () => {
      cancelled = true;
    };
  }, [requestKey]);

  const current =
    requestKey !== null && result?.requestKey === requestKey ? result : null;

  return {
    data: current?.data ?? null,
    loading: requestKey !== null && current === null,
    error: current?.error ?? false,
    reload: () => setNonce((value) => value + 1),
  };
}

function describeDaysAgo(days: number): string {
  if (!Number.isFinite(days) || days <= 0) return 'today';
  if (days === 1) return 'yesterday';
  if (days < 30) return `${days} days ago`;
  if (days < 365) {
    const months = Math.max(1, Math.round(days / 30));
    return `${months} ${months === 1 ? 'month' : 'months'} ago`;
  }
  const years = Math.round(days / 365);
  return `about ${years} ${years === 1 ? 'year' : 'years'} ago`;
}

function SourceDate({ date }: { date: string }) {
  const router = useRouter();
  return (
    <Pressable
      accessibilityRole="link"
      accessibilityLabel={`Open the entry from ${date}`}
      onPress={() => router.push(`/entries/${date}` as Href)}
      style={styles.dateTarget}
    >
      <ThemedText type="readout" themeColor="textSecondary">
        {formatDisplayDate(date, {
          month: 'long',
          day: 'numeric',
          year: 'numeric',
        })}
      </ThemedText>
      <ThemedText type="readout" themeColor="accent">
        {' '}
        ›
      </ThemedText>
    </Pressable>
  );
}

function Evidence({ evidence }: { evidence: readonly MemoryEvidence[] }) {
  return (
    <View style={styles.evidence}>
      {evidence.map((item, index) => (
        <View key={`${item.date}:${item.anchor}:${index}`} style={styles.quote}>
          <SourceDate date={item.date} />
          <ThemedText type="hand">{item.excerpt}</ThemedText>
        </View>
      ))}
    </View>
  );
}

function Notice({
  text,
  action,
}: {
  text: string;
  action?: { label: string; onPress: () => void };
}) {
  return (
    <View style={styles.notice}>
      <ThemedText type="bodySmall" themeColor="textSecondary">
        {text}
      </ThemedText>
      {action ? (
        <Button
          label={action.label}
          onPress={action.onPress}
          variant="secondary"
          compact
        />
      ) : null}
    </View>
  );
}

function Loading({ label }: { label: string }) {
  const theme = useTheme();
  return (
    <View style={styles.loading}>
      <ActivityIndicator color={theme.foreground} />
      <ThemedText type="caption" themeColor="textSecondary">
        {label}
      </ThemedText>
    </View>
  );
}

export function MemoryScreen() {
  const theme = useTheme();
  const router = useRouter();
  const { masterKey, entries, revision } = useDiary();
  const today = getLocalDateString();

  const [view, setView] = React.useState<ViewId>('threads');
  const [termInput, setTermInput] = React.useState('');
  const [term, setTerm] = React.useState('');
  const [dismissed, setDismissed] = React.useState<ReadonlySet<string>>(
    new Set(),
  );

  const instrument = React.useMemo(
    () => (masterKey ? mobileMemoryInstrument(masterKey) : null),
    [masterKey],
  );

  React.useEffect(() => {
    let cancelled = false;
    void readMobileDismissals(mobileLocalStore).then((next) => {
      if (!cancelled) setDismissed(next);
    });
    return () => {
      cancelled = true;
    };
  }, [revision]);

  const dismiss = React.useCallback((hitIds: string[]) => {
    setDismissed((previous) => new Set([...previous, ...hitIds]));
    void dismissMobileMemories(mobileLocalStore, hitIds);
  }, []);

  const stamp = `${entries.length}:${revision}`;
  const threadsEnabled =
    Boolean(instrument) && (view === 'threads' || view === 'evolution');
  const threads = useLoadable<MemoryThread[]>(
    threadsEnabled ? `threads:${stamp}` : null,
    () => instrument!.threads({ minDocuments: 2, limit: 24 }),
  );
  const evolution = useLoadable<MemoryEvolutionPoint[]>(
    instrument && view === 'evolution' && term
      ? `evolution:${term}:${stamp}`
      : null,
    () => instrument!.evolution(term, { limit: 200 }),
  );
  const decisions = useLoadable<MemoryDecision[]>(
    instrument && view === 'decisions' ? `decisions:${today}:${stamp}` : null,
    () => instrument!.decisions({ today, limit: 200 }),
  );
  const resurface = useLoadable<MemoryResurfacingSection[]>(
    instrument && view === 'resurface' ? `resurface:${today}:${stamp}` : null,
    () => instrument!.resurface({ today }),
  );

  const activeNote = VIEWS.find((item) => item.id === view)?.note ?? '';

  function trace(next: string) {
    const clean = next.trim();
    setTerm(clean);
    setTermInput(clean);
    setView('evolution');
  }

  return (
    <Screen>
      <ScrollView
        contentContainerStyle={styles.content}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
      >
        <View style={styles.heading}>
          <ThemedText type="label" themeColor="textSecondary">
            05 · Memory
          </ThemedText>
          <ThemedText type="subtitle">Memory instrument.</ThemedText>
          <ThemedText type="small" themeColor="textSecondary">
            A private index of your own history. Every result is a dated excerpt
            from an entry you wrote, computed on this phone.
          </ThemedText>
        </View>

        <View
          accessibilityRole="tablist"
          style={[styles.tabs, { borderBottomColor: theme.border }]}
        >
          {VIEWS.map((item) => {
            const selected = view === item.id;
            return (
              <Pressable
                key={item.id}
                accessibilityRole="tab"
                accessibilityState={{ selected }}
                onPress={() => setView(item.id)}
                style={styles.tab}
              >
                <ThemedText
                  type={selected ? 'smallBold' : 'bodySmall'}
                  themeColor={selected ? 'text' : 'textSecondary'}
                >
                  {item.label}
                </ThemedText>
                {selected ? (
                  <View
                    style={[styles.tabRule, { backgroundColor: theme.accent }]}
                  />
                ) : null}
              </Pressable>
            );
          })}
        </View>

        <ThemedText type="caption" themeColor="textSecondary">
          {activeNote}
        </ThemedText>

        {view === 'threads' ? (
          threads.loading ? (
            <Loading label="Reading across your years" />
          ) : threads.error ? (
            <Notice
              text="The instrument could not read your history. Your journal is untouched."
              action={{ label: 'Try again', onPress: threads.reload }}
            />
          ) : (threads.data ?? []).length === 0 ? (
            <EmptyState
              title="No recurring subjects yet."
              body="A thread appears when the same word keeps returning across at least two different years."
            />
          ) : (
            (threads.data ?? []).map((thread) => (
              <View key={thread.term} style={styles.row}>
                <View style={styles.rowHead}>
                  <ThemedText type="h3">{thread.term}</ThemedText>
                  <ThemedText type="readout" themeColor="textSecondary">
                    {thread.documentCount} entries · {thread.yearCount} years
                  </ThemedText>
                </View>
                <View style={styles.range}>
                  <SourceDate date={thread.firstDate} />
                  <ThemedText type="readout" themeColor="textSecondary">
                    {' '}
                    —{' '}
                  </ThemedText>
                  <SourceDate date={thread.lastDate} />
                </View>
                <Evidence evidence={thread.evidence} />
                <Button
                  label="Trace its evolution"
                  onPress={() => trace(thread.term)}
                  variant="ghost"
                  compact
                  style={styles.rowAction}
                />
              </View>
            ))
          )
        ) : null}

        {view === 'evolution' ? (
          <View style={styles.row}>
            <Field
              label="A word or phrase to follow"
              placeholder="river, work, patience…"
              value={termInput}
              onChangeText={setTermInput}
              returnKeyType="search"
              onSubmitEditing={() => trace(termInput)}
            />
            <Button
              label="Trace it"
              onPress={() => trace(termInput)}
              variant="secondary"
              compact
            />
            {!term ? (
              (threads.data ?? []).length > 0 ? (
                <View style={styles.chips}>
                  <ThemedText type="caption" themeColor="textSecondary">
                    Or follow a thread the journal already keeps:
                  </ThemedText>
                  {(threads.data ?? []).slice(0, 8).map((thread) => (
                    <Button
                      key={thread.term}
                      label={thread.term}
                      onPress={() => trace(thread.term)}
                      variant="secondary"
                      compact
                    />
                  ))}
                </View>
              ) : (
                <EmptyState
                  title="Choose a word from your own writing."
                  body="Every appearance is listed in date order with the sentence around it. Nothing is summarised."
                />
              )
            ) : evolution.loading ? (
              <Loading label={`Finding every mention of ${term}`} />
            ) : evolution.error ? (
              <Notice
                text="The instrument could not read your history. Your journal is untouched."
                action={{ label: 'Try again', onPress: evolution.reload }}
              />
            ) : (evolution.data ?? []).length === 0 ? (
              <EmptyState
                title="No appearances in your journal."
                body="That word is not in any entry on this device. Try a word you remember writing."
              />
            ) : (
              <View>
                <ThemedText type="caption" themeColor="textSecondary">
                  {(evolution.data ?? []).length} dated appearances of {term}
                </ThemedText>
                {(evolution.data ?? []).map((point) => (
                  <View key={`${point.date}:${point.anchor}`} style={styles.row}>
                    <View style={styles.rowHead}>
                      <SourceDate date={point.date} />
                      <ThemedText type="readout" themeColor="textSecondary">
                        {point.count}×
                      </ThemedText>
                    </View>
                    <ThemedText type="hand">{point.excerpt}</ThemedText>
                    {point.title ? (
                      <ThemedText type="caption" themeColor="textSecondary">
                        from “{point.title}”
                      </ThemedText>
                    ) : null}
                  </View>
                ))}
              </View>
            )}
          </View>
        ) : null}

        {view === 'decisions' ? (
          decisions.loading ? (
            <Loading label="Reading your decisions" />
          ) : decisions.error ? (
            <Notice
              text="The instrument could not read your history. Your journal is untouched."
              action={{ label: 'Try again', onPress: decisions.reload }}
            />
          ) : (decisions.data ?? []).length === 0 ? (
            <EmptyState
              title="No decisions recorded yet."
              body="Write a line that begins with ^decision and it will be kept here, unjudged, for you to revisit later."
            />
          ) : (
            (decisions.data ?? []).map((decision) => (
              <View
                key={`${decision.date}:${decision.anchor}`}
                style={styles.row}
              >
                <View style={styles.rowHead}>
                  <SourceDate date={decision.date} />
                  <ThemedText type="readout" themeColor="textSecondary">
                    {describeDaysAgo(decision.daysAgo)}
                  </ThemedText>
                </View>
                <ThemedText type="body">{decision.text}</ThemedText>
                {decision.title ? (
                  <ThemedText type="caption" themeColor="textSecondary">
                    from “{decision.title}”
                  </ThemedText>
                ) : null}
              </View>
            ))
          )
        ) : null}

        {view === 'resurface'
          ? resurface.loading
            ? <Loading label="Looking back" />
            : resurface.error
              ? <Notice
                  text="The instrument could not read your history. Your journal is untouched."
                  action={{ label: 'Try again', onPress: resurface.reload }}
                />
              : (() => {
                  const sections = (resurface.data ?? [])
                    .map((section) => ({
                      ...section,
                      hits: section.hits.filter(
                        (hit) => !dismissed.has(hit.id),
                      ),
                    }))
                    .filter((section) => section.hits.length > 0);
                  if (sections.length === 0) {
                    return (
                      <EmptyState
                        title="Nothing to resurface today."
                        body="When an entry shares today's date, or a decision is old enough to be worth reading again, it will appear here. You can dismiss anything you would rather not see."
                      />
                    );
                  }
                  return sections.map((section) => (
                    <View key={section.kind} style={styles.row}>
                      <ThemedText type="h3">{section.title}</ThemedText>
                      {section.hits.map((hit) => (
                        <View key={hit.id} style={styles.quote}>
                          <View style={styles.rowHead}>
                            <SourceDate date={hit.date} />
                            <Button
                              label="Not now"
                              onPress={() => dismiss([hit.id])}
                              variant="ghost"
                              compact
                            />
                          </View>
                          {hit.title ? (
                            <ThemedText type="body">{hit.title}</ThemedText>
                          ) : null}
                          <Evidence evidence={hit.evidence} />
                        </View>
                      ))}
                    </View>
                  ));
                })()
          : null}

        <Divider />
        <Pressable
          accessibilityRole="button"
          onPress={() => router.push('/entries' as Href)}
          style={styles.back}
        >
          <ThemedText type="caption" themeColor="textSecondary">
            Search and open your entries from the Entries shelf.
          </ThemedText>
        </Pressable>
      </ScrollView>
    </Screen>
  );
}

const styles = StyleSheet.create({
  content: { paddingBottom: Spacing.six, gap: Spacing.three },
  heading: { gap: Spacing.one, paddingTop: Spacing.two },
  tabs: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: Spacing.four,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  tab: {
    paddingVertical: Spacing.two,
    minHeight: 44,
    justifyContent: 'center',
  },
  tabRule: { height: 2, marginTop: 4, borderRadius: 1 },
  row: { gap: Spacing.one, paddingVertical: Spacing.three },
  rowHead: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: Spacing.two,
  },
  rowAction: { alignSelf: 'flex-start' },
  range: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap' },
  evidence: { gap: Spacing.two, paddingLeft: Spacing.three },
  quote: { gap: 2 },
  dateTarget: { flexDirection: 'row', alignItems: 'center', minHeight: 32 },
  chips: { gap: Spacing.two, paddingTop: Spacing.two },
  notice: { gap: Spacing.two, paddingVertical: Spacing.three },
  loading: {
    alignItems: 'center',
    gap: Spacing.two,
    paddingVertical: Spacing.five,
  },
  back: { paddingVertical: Spacing.three },
});
