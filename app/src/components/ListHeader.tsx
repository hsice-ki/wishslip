import type { ReactNode } from 'react';
import { View } from 'react-native';

import { ThemeMark } from './ThemeMark';
import { Header, styles, T } from './ui';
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
    <Header>
      {/* Buttons drop to their own row before they squeeze the title. */}
      <View style={[styles.between, { flexWrap: 'wrap' }]}>
        <ThemeMark theme={list.theme} />
        <View style={{ flexGrow: 1, flexShrink: 1, flexBasis: 180 }}>
          <T variant="title">{list.title}</T>
          <T variant="small" muted>
            {meta.join(' · ')}
          </T>
        </View>
        {action}
      </View>
    </Header>
  );
}
