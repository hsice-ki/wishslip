import { createElement, useId } from 'react';
import { Platform, View } from 'react-native';

import { useTheme } from './theming';
import { Field, Label, T } from './ui';
import { formatDate } from '@/lib/wishes';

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
  const id = useId();
  if (Platform.OS !== 'web') {
    return (
      <Field
        label="Date (optional)"
        placeholder="2027-03-14"
        hint={`Year-month-day, from ${formatDate(min)} to ${formatDate(max)}`}
        value={value}
        onChangeText={onChange}
        maxLength={10}
        keyboardType="numbers-and-punctuation"
      />
    );
  }
  const hintId = `${id}hint`;
  type Input = { value: string; validity: { badInput: boolean } };
  const report = (input: Input) =>
    onChange(input.validity.badInput ? INCOMPLETE_DATE : input.value);
  return (
    <View style={{ gap: 4 }}>
      <Label htmlFor={id}>Date (optional)</Label>
      {createElement('input', {
        id,
        type: 'date',
        'aria-describedby': hintId,
        // Uncontrolled, so React never wipes the parts already typed.
        defaultValue: value === INCOMPLETE_DATE ? '' : value,
        min,
        max,
        onChange: (event: { target: Input }) => report(event.target),
        onBlur: (event: { target: Input }) => report(event.target),
        style: {
          minHeight: 44,
          padding: '0 12px',
          border: `1px solid ${colors.control}`,
          borderRadius: 10,
          background: colors.card,
          color: colors.ink,
          font: '16px HankenGrotesk_400Regular, sans-serif',
        },
      })}
      {/* The browser input shows its own date format, so the hint gives only the range. */}
      <T variant="small" muted id={hintId}>
        Pick a date from {formatDate(min)} to {formatDate(max)}.
      </T>
    </View>
  );
}
