import { createElement } from 'react';
import { Platform, View } from 'react-native';

import { useTheme } from './theming';
import { Field, T } from './ui';

type Props = {
  value: string;
  onChange: (value: string) => void;
  /** First and last day the browser picker offers. */
  min: string;
  max: string;
};

/** A half-typed browser date reports as empty, which must not read as "remove the date". */
export const INCOMPLETE_DATE = 'incomplete';

/** Browsers have a date picker built in. Phones get a plain text field. */
export function DateField({ value, onChange, min, max }: Props) {
  const { colors } = useTheme();
  if (Platform.OS !== 'web') {
    return (
      <Field
        label="Date (optional)"
        placeholder="2027-03-14"
        hint={`Year-month-day, from ${min} to ${max}`}
        value={value}
        onChangeText={onChange}
        maxLength={10}
        keyboardType="numbers-and-punctuation"
      />
    );
  }
  type Input = { value: string; validity: { badInput: boolean } };
  const report = (input: Input) =>
    onChange(input.validity.badInput ? INCOMPLETE_DATE : input.value);
  return (
    <View style={{ gap: 4 }}>
      <T variant="small" muted>
        Date (optional)
      </T>
      {createElement('input', {
        type: 'date',
        'aria-label': 'Date (optional)',
        // Uncontrolled, so React never wipes the parts already typed.
        defaultValue: value === INCOMPLETE_DATE ? '' : value,
        min,
        max,
        onChange: (event: { target: Input }) => report(event.target),
        onBlur: (event: { target: Input }) => report(event.target),
        style: {
          minHeight: 44,
          padding: '0 12px',
          border: `1px solid ${colors.muted}`,
          borderRadius: 10,
          background: colors.card,
          color: colors.ink,
          font: '16px HankenGrotesk_400Regular, sans-serif',
        },
      })}
    </View>
  );
}
