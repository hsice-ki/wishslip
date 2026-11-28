import { createElement, useId } from 'react';
import { Platform, View } from 'react-native';

import { useTheme } from './theming';
import { Field, Label, T } from './ui';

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
  const hintId = `${id}hint`;
  const hint = `Year-month-day, from ${min} to ${max}`;
  if (Platform.OS !== 'web') {
    return (
      <Field
        label="Date (optional)"
        placeholder="2027-03-14"
        hint={hint}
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
      <T variant="small" muted id={hintId}>
        {hint}
      </T>
    </View>
  );
}
