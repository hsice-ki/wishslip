import { createElement, useId, useState } from 'react';
import { Keyboard, Platform, Pressable, StyleSheet, View } from 'react-native';

import { useTheme } from './theming';
import { Button, Label, Sheet, styles, T } from './ui';
import { formatDate, isRealDate, monthCells, shiftMonth } from '@/lib/wishes';

type Props = {
  value: string;
  onChange: (value: string) => void;
  /** First and last day that can be picked. */
  min: string;
  max: string;
};

/** A half-typed browser date reports as empty, which must not read as "remove the date". */
export const INCOMPLETE_DATE = 'incomplete';

const LABEL = 'Date (optional)';

/** Browsers have a date picker built in. Phones get the calendar below. */
export function DateField(props: Props) {
  const { value, onChange } = props;
  // Remounts the browser input, which keeps its own copy of the date.
  const [version, setVersion] = useState(0);
  return (
    <View style={styles.section}>
      {Platform.OS === 'web' ? (
        <WebDate key={version} {...props} />
      ) : (
        <PhoneDate {...props} />
      )}
      {value ? (
        <Button
          label="Remove date"
          onPress={() => {
            onChange('');
            setVersion((n) => n + 1);
          }}
        />
      ) : null}
    </View>
  );
}

function WebDate({ value, onChange, min, max }: Props) {
  const { colors } = useTheme();
  const id = useId();
  const hintId = `${id}hint`;
  type Input = { value: string; validity: { badInput: boolean }; showPicker?: () => void };
  const report = (input: Input) =>
    onChange(input.validity.badInput ? INCOMPLETE_DATE : input.value);
  return (
    <View style={styles.field}>
      <Label htmlFor={id}>{LABEL}</Label>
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
        // A click anywhere opens the picker, not only on its small icon.
        onClick: (event: { target: Input }) => event.target.showPicker?.(),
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
      {/* The browser input shows numbers in its own format, so the chosen day is also in words. */}
      <T variant="small" muted id={hintId}>
        {isRealDate(value)
          ? formatDate(value)
          : `Pick a date from ${formatDate(min)} to ${formatDate(max)}.`}
      </T>
    </View>
  );
}

function PhoneDate({ value, onChange, min, max }: Props) {
  const { colors } = useTheme();
  const [open, setOpen] = useState(false);
  const shown = value ? formatDate(value) : 'Pick a date';
  return (
    <View style={styles.field}>
      <Label htmlFor="date">{LABEL}</Label>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`${LABEL}, ${value ? shown : 'not set'}`}
        onPress={() => {
          Keyboard.dismiss();
          setOpen(true);
        }}
        style={[
          styles.input,
          local.field,
          { borderColor: colors.control, backgroundColor: colors.card },
        ]}
      >
        <T muted={!value}>{shown}</T>
      </Pressable>
      {open ? (
        <Sheet title="Pick a date" closeLabel="Cancel" dismissOutside onClose={() => setOpen(false)}>
          <Calendar
            value={value}
            min={min}
            max={max}
            onPick={(day) => {
              onChange(day);
              setOpen(false);
            }}
          />
        </Sheet>
      ) : null}
    </View>
  );
}

const monthName = (month: string) =>
  new Date(`${month}-01T00:00:00Z`).toLocaleDateString('en-US', {
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  });

const MONTHS = 'Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec'.split(' ');

/** One month of days. The month's name opens year and month choices, for far dates. */
function Calendar({
  value,
  min,
  max,
  onPick,
}: {
  value: string;
  min: string;
  max: string;
  onPick: (day: string) => void;
}) {
  const { colors } = useTheme();
  const first = min.slice(0, 7);
  const last = max.slice(0, 7);
  const clamp = (month: string) => (month < first ? first : month > last ? last : month);
  const [month, setMonth] = useState(() => clamp(value ? value.slice(0, 7) : first));
  const [jumping, setJumping] = useState(false);
  const year = month.slice(0, 4);

  const cell = (
    label: string,
    name: string,
    onPress: () => void,
    { selected = false, off = false, style = local.day as object } = {},
  ) => (
    <Pressable
      key={name}
      accessibilityRole="button"
      accessibilityLabel={name}
      accessibilityState={{ selected, disabled: off }}
      disabled={off}
      onPress={onPress}
      style={({ pressed }) => [
        style,
        selected && { backgroundColor: colors.accent },
        { opacity: off ? 0.35 : pressed ? 0.6 : 1 },
      ]}
    >
      <T style={selected && { color: colors.onAccent }}>{label}</T>
    </Pressable>
  );

  if (jumping) {
    const years = Array.from(
      { length: Number(max.slice(0, 4)) - Number(min.slice(0, 4)) + 1 },
      (_, i) => String(Number(min.slice(0, 4)) + i),
    );
    return (
      <View style={styles.section}>
        <View style={local.grid}>
          {years.map((y) =>
            cell(y, y, () => setMonth(clamp(`${y}-${month.slice(5)}`)), {
              selected: y === year,
              style: local.jump,
            }),
          )}
        </View>
        <View style={local.grid}>
          {MONTHS.map((label, i) => {
            const next = `${year}-${String(i + 1).padStart(2, '0')}`;
            return cell(
              label,
              monthName(next),
              () => {
                setMonth(next);
                setJumping(false);
              },
              { selected: next === month, off: next < first || next > last, style: local.jump },
            );
          })}
        </View>
      </View>
    );
  }

  return (
    <View>
      <View style={styles.between}>
        {cell('‹', 'Previous month', () => setMonth(shiftMonth(month, -1)), { off: month <= first, style: local.step })}
        <Button kind="quiet" label={monthName(month)} accessibilityHint="Choose month and year" onPress={() => setJumping(true)} />
        {cell('›', 'Next month', () => setMonth(shiftMonth(month, 1)), { off: month >= last, style: local.step })}
      </View>
      <View style={local.grid}>
        {['S', 'M', 'T', 'W', 'T', 'F', 'S'].map((day, i) => (
          <T key={i} variant="small" muted accessible={false} style={local.weekday}>
            {day}
          </T>
        ))}
        {monthCells(month).map((day, i) =>
          day ? (
            cell(String(Number(day.slice(8))), formatDate(day), () => onPick(day), {
              selected: day === value,
              off: day < min || day > max,
            })
          ) : (
            <View key={`blank${i}`} style={local.day} />
          ),
        )}
      </View>
    </View>
  );
}

const local = StyleSheet.create({
  field: { justifyContent: 'center' },
  grid: { flexDirection: 'row', flexWrap: 'wrap' },
  weekday: { width: '14.28%', textAlign: 'center' },
  day: { width: '14.28%', height: 44, alignItems: 'center', justifyContent: 'center', borderRadius: 10 },
  step: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center', borderRadius: 10 },
  jump: { width: '25%', height: 44, alignItems: 'center', justifyContent: 'center', borderRadius: 10 },
});
