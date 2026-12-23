import * as DocumentPicker from 'expo-document-picker';
import { File, Paths } from 'expo-file-system';
import * as Sharing from 'expo-sharing';
import { useState } from 'react';
import * as Haptics from 'expo-haptics';
import { Alert, Pressable, StyleSheet } from 'react-native';
import {
  NestedReorderableList,
  type ReorderableListReorderEvent,
  ScrollViewContainer,
  reorderItems as reorderArray,
  useReorderableDrag,
} from 'react-native-reorderable-list';

import { ItemEditorSheet } from '@/components/item-editor-sheet';
import { ThemedText } from '@/components/themed-text';
import { GlassCard } from '@/components/ui/glass-card';
import { Screen } from '@/components/ui/screen';
import { Button } from '@/components/ui/button';
import { Spacing } from '@/constants/theme';
import { exportBackup, importBackup, parseBackup } from '@/db/backup';
import { exportCsvSummary } from '@/db/csv';
import { listItems, reorderItems } from '@/db/items';
import { type Item } from '@/db/types';
import { useDbData } from '@/hooks/use-db-data';
import { useTabContentPadding } from '@/hooks/use-tab-content-padding';
import { todayKey } from '@/lib/dates';

export default function SettingsScreen() {
  const bottomPadding = useTabContentPadding();
  const { data: items, reload, db } = useDbData((db) => listItems(db, true));
  // Archived items stay at the bottom regardless, so only the active ones drag.
  const active = (items ?? []).filter((i) => !i.archived);
  const archived = (items ?? []).filter((i) => i.archived);

  const onReorder = async ({ from, to }: ReorderableListReorderEvent) => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    await reorderItems(
      db,
      reorderArray(active, from, to).map((i) => i.id),
    );
    reload();
  };

  const [sheet, setSheet] = useState<{ open: boolean; item: Item | null }>({
    open: false,
    item: null,
  });

  const onExport = async () => {
    try {
      const json = await exportBackup(db);
      const file = new File(Paths.cache, `paws-backup-${todayKey()}.json`);
      if (file.exists) file.delete();
      file.create();
      file.write(json);
      await Sharing.shareAsync(file.uri, {
        mimeType: 'application/json',
        dialogTitle: 'Export PAWS data',
        UTI: 'public.json',
      });
    } catch (e) {
      Alert.alert('Export failed', e instanceof Error ? e.message : String(e));
    }
  };

  const onExportCsv = async () => {
    try {
      const csv = await exportCsvSummary(db);
      const file = new File(Paths.cache, `paws-summary-${todayKey()}.csv`);
      if (file.exists) file.delete();
      file.create();
      file.write(csv);
      await Sharing.shareAsync(file.uri, {
        mimeType: 'text/csv',
        dialogTitle: 'Export PAWS summary (CSV)',
        UTI: 'public.comma-separated-values-text',
      });
    } catch (e) {
      Alert.alert('Export failed', e instanceof Error ? e.message : String(e));
    }
  };

  const onImport = async () => {
    try {
      const result = await DocumentPicker.getDocumentAsync({
        // Android file providers often label .json as octet-stream or
        // text/plain, which greys the file out under a strict json filter.
        // parseBackup() validates the contents anyway.
        type: ['application/json', 'text/plain', 'application/octet-stream', '*/*'],
        copyToCacheDirectory: true,
      });
      if (result.canceled) return;
      const backup = parseBackup(await new File(result.assets[0].uri).text());
      Alert.alert(
        'Replace all data?',
        `This backup contains ${backup.items.length} items and ${backup.intake_events.length} entries (exported ${backup.exportedAt.slice(0, 10)}). Importing REPLACES everything currently in the app.`,
        [
          { text: 'Cancel', style: 'cancel' },
          {
            text: 'Replace',
            style: 'destructive',
            onPress: async () => {
              try {
                const counts = await importBackup(db, backup);
                reload();
                Alert.alert(
                  'Import complete',
                  `Restored ${counts.items} items, ${counts.events} entries, and ${counts.days} nothing-taken days.`,
                );
              } catch (e) {
                Alert.alert('Import failed', e instanceof Error ? e.message : String(e));
              }
            },
          },
        ],
      );
    } catch (e) {
      Alert.alert('Import failed', e instanceof Error ? e.message : String(e));
    }
  };

  return (
    <Screen>
        <ScrollViewContainer contentContainerStyle={[styles.content, { paddingBottom: bottomPadding }]}>
          <ThemedText type="smallBold" themeColor="textSecondary" style={styles.sectionTitle}>
            THINGS I TAKE
          </ThemedText>
          <NestedReorderableList
            data={active}
            keyExtractor={(item) => String(item.id)}
            onReorder={onReorder}
            scrollEnabled={false}
            contentContainerStyle={styles.list}
            renderItem={({ item }) => (
              <ItemRow item={item} onPress={() => setSheet({ open: true, item })} />
            )}
          />
          {archived.map((item) => (
            <ItemRow key={item.id} item={item} onPress={() => setSheet({ open: true, item })} />
          ))}
          {(items ?? []).length === 0 ? (
            <ThemedText type="small" themeColor="textSecondary">
              Items you add here become available to log on the Today tab.
            </ThemedText>
          ) : null}
          <Button label="+ Add item" onPress={() => setSheet({ open: true, item: null })} />
          {active.length > 1 ? (
            <ThemedText type="small" themeColor="textSecondary">
              Hold and drag an item to change its order everywhere in the app.
            </ThemedText>
          ) : null}

          <ThemedText type="smallBold" themeColor="textSecondary" style={styles.sectionTitle}>
            DATA
          </ThemedText>
          <Button label="Export data…" variant="secondary" onPress={onExport} />
          <Button label="Export CSV summary…" variant="secondary" onPress={onExportCsv} />
          <Button label="Import data…" variant="secondary" onPress={onImport} />
          <ThemedText type="small" themeColor="textSecondary">
            Export saves a JSON backup via the share sheet (Files, AirDrop, …); Import restores one
            onto a fresh install, replacing whatever is here. The CSV summary is a one-way export of
            daily and weekly totals per item for spreadsheets.
          </ThemedText>
        </ScrollViewContainer>

      <ItemEditorSheet
        visible={sheet.open}
        item={sheet.item}
        knownRoutes={(items ?? []).flatMap((i) => i.routes)}
        onClose={() => setSheet({ open: false, item: null })}
        onSaved={reload}
      />
    </Screen>
  );
}

function ItemRow({ item, onPress }: { item: Item; onPress: () => void }) {
  // Archived rows render outside the list, where the drag hook would throw.
  return item.archived ? (
    <ItemRowContent item={item} onPress={onPress} />
  ) : (
    <DraggableItemRow item={item} onPress={onPress} />
  );
}

function DraggableItemRow({ item, onPress }: { item: Item; onPress: () => void }) {
  const drag = useReorderableDrag();
  return <ItemRowContent item={item} onPress={onPress} onDrag={drag} />;
}

function ItemRowContent({
  item,
  onPress,
  onDrag,
}: {
  item: Item;
  onPress: () => void;
  onDrag?: () => void;
}) {
  return (
    <Pressable onPress={onPress} onLongPress={onDrag} delayLongPress={200}>
      <GlassCard style={[styles.row, item.archived && styles.archived]}>
        <ThemedText style={styles.rowName}>
          {item.name}
          {item.archived ? '  (archived)' : ''}
        </ThemedText>
        {onDrag ? (
          <Pressable onPressIn={onDrag} hitSlop={8} style={styles.handle}>
            <ThemedText themeColor="textSecondary" style={styles.handleGlyph}>
              ≡
            </ThemedText>
          </Pressable>
        ) : null}
      </GlassCard>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  content: {
    padding: Spacing.three,
    gap: Spacing.two,
  },
  sectionTitle: {
    marginTop: Spacing.three,
    marginBottom: Spacing.one,
    letterSpacing: 1,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    padding: Spacing.three,
  },
  rowName: {
    flex: 1,
  },
  archived: {
    opacity: 0.5,
  },
  list: {
    gap: Spacing.two,
  },
  handle: {
    width: 44,
    height: 44,
    marginVertical: -Spacing.two,
    marginRight: -Spacing.two,
    alignItems: 'center',
    justifyContent: 'center',
  },
  handleGlyph: {
    fontSize: 28,
    lineHeight: 32,
  },
});
