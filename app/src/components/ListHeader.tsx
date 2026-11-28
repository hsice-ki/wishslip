import type { ReactNode } from 'react';
import { View } from 'react-native';

import { ThemeMark } from './ThemeMark';
import { styles, T } from './ui';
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
  const meta = [
    list.ownerName,
    list.eventDate ? formatDate(list.eventDate) : null,
    wishCount(count),
  ].filter(Boolean);
  return (
    <View style={styles.between}>
      <ThemeMark theme={list.theme} />
      <View style={styles.grow}>
        <T variant="title">{list.title}</T>
        <T variant="small" muted>
          {meta.join(' · ')}
        </T>
      </View>
      {action}
    </View>
  );
}
