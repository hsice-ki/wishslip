import { View } from 'react-native';

import { useTheme } from './theming';
import { Screen, styles, T } from './ui';

export type LegalSection = { heading: string; body: string[] };

export function Legal({ title, sections }: { title: string; sections: LegalSection[] }) {
  return (
    <Screen documentTitle={`${title} · Wishslip`}>
      <T variant="title">{title}</T>
      <Draft />
      {sections.map((section) => (
        <View key={section.heading} style={styles.section}>
          <T variant="heading">{section.heading}</T>
          {section.body.map((paragraph) => (
            <T key={paragraph}>{paragraph}</T>
          ))}
        </View>
      ))}
    </Screen>
  );
}

function Draft() {
  const { colors } = useTheme();
  return (
    <View style={[styles.notice, { borderColor: colors.ink, borderWidth: 2 }]}>
      <T variant="heading">Draft, needs legal review</T>
    </View>
  );
}
