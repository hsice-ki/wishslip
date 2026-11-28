import type { ReactNode } from 'react';
import { View } from 'react-native';

import { ThemeMark } from './ThemeMark';
import { Header, styles, T, useBeside } from './ui';
import type { List } from '@/lib/types';
import { formatDate, wishCount } from '@/lib/wishes';

export function ListHeader({
  list,
  count,
  action,
}: {
  list: List;
  count: number;
  action: ReactNode;
}) {
  const beside = useBeside();
  const meta = [
    list.ownerName,
    list.eventDate ? formatDate(list.eventDate) : null,
    wishCount(count),
  ].filter(Boolean);
  return (
    <Header>
      {/* Not flex-wrap: native layout squeezes the title and splits words instead of wrapping. */}
      <View style={beside ? styles.between : styles.section}>
        <View style={[styles.inline, beside && styles.grow]}>
          <ThemeMark theme={list.theme} />
          <View style={styles.grow}>
            <T variant="title">{list.title}</T>
            <T variant="small" muted>
              {meta.join(' · ')}
            </T>
          </View>
        </View>
        {action}
      </View>
    </Header>
  );
}
