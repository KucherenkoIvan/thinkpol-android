import type { ReactNode, Ref } from 'react';
import { Children, Fragment, useEffect, useState } from 'react';
import type { FlatListProps } from 'react-native';
import {
  ActivityIndicator,
  BackHandler,
  FlatList,
  Image,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  useColorScheme,
  View,
} from 'react-native';
import { ICON_SIDE } from './appIcon';
import type { Eye } from './model';
import { clean } from './words';

const LIGHT = {
  back: '#fbfcfe',
  card: '#eef1f6',
  line: '#d9dee7',
  text: '#191c20',
  dim: '#5a6270',
  off: '#9aa1ad',
  blue: '#1c62d6',
  onBlue: '#ffffff',
  soft: '#d8e4fb',
  onSoft: '#0c3a8a',
  green: '#2f8f4e',
  red: '#c5362b',
};
const DARK: typeof LIGHT = {
  back: '#111418',
  card: '#1c2026',
  line: '#2c323b',
  text: '#e4e7ec',
  dim: '#a3abb8',
  off: '#6c7480',
  blue: '#a9c7ff',
  onBlue: '#06295f',
  soft: '#28456f',
  onSoft: '#d8e4fb',
  green: '#7ccf94',
  red: '#ff9d92',
};
type Color = keyof typeof LIGHT;

export function useColors() {
  return useColorScheme() === 'dark' ? DARK : LIGHT;
}

const ICONS = {
  open: require('./icons/eye.xml'),
  busy: require('./icons/lid.xml'),
  alarm: require('./icons/alarm.xml'),
  wait: require('./icons/wait.xml'),
  shut: require('./icons/shut.xml'),
  chevron: require('./icons/chevron.xml'),
  back: require('./icons/back.xml'),
  remove: require('./icons/remove.xml'),
};

export function Icon({ name, size, color }: { name: keyof typeof ICONS; size: number; color: Color }) {
  return <Image source={ICONS[name]} style={{ width: size, height: size }} tintColor={useColors()[color]} />;
}

type SaysProps = { children: string; size?: number; color?: Color; bold?: boolean; center?: boolean };

/** The one way a string gets on the screen. */
export function Says({ children, size = 16, color = 'text', bold, center }: SaysProps) {
  const style = {
    fontSize: size,
    color: useColors()[color],
    fontWeight: bold ? '600' : '400',
    textAlign: center ? 'center' : 'auto',
  } as const;
  return <Text style={style}>{clean(children)}</Text>;
}

export function Tile({ eye, size }: { eye: Eye; size: number }) {
  const colors = useColors();
  const back = eye === 'open' ? 'blue' : eye === 'alarm' ? 'red' : 'card';
  const front = eye === 'open' ? 'onBlue' : eye === 'alarm' ? 'back' : 'dim';
  const style = { width: size, height: size, borderRadius: size * 0.31, backgroundColor: colors[back] };
  return (
    <View style={[styles.middle, style]}>
      <Icon name={eye} size={size * 0.7} color={front} />
      {eye === 'busy' && <ActivityIndicator size={size * 0.24} color={colors[front]} style={styles.over} />}
    </View>
  );
}

type PageProps = {
  title?: string;
  head?: ReactNode;
  onBack?: () => void;
  /** Stays there while the rest scrolls. */
  top?: ReactNode;
  lines: string[];
  /** Rows under the rest, of which only those near the screen are there. */
  list?: FlatListProps<any> & { ref: Ref<FlatList> };
  foot?: ReactNode;
  /** What a pull at the top does, until it ends. */
  onRefresh?: () => Promise<void>;
  children?: ReactNode;
};

/** A screen: its bar or its head, what is wrong, the rest, and the buttons at its foot. */
export function Page({ title, head, onBack, top, lines, list, foot, onRefresh, children }: PageProps) {
  const colors = useColors();
  useEffect(() => {
    if (!onBack) return;
    const listening = BackHandler.addEventListener('hardwareBackPress', () => {
      onBack();
      return true;
    });
    return () => listening.remove();
  }, [onBack]);
  const rest = (
    <>
      {head}
      {lines.length > 0 && (
        <View accessibilityLiveRegion="polite">
          <Card>
            {lines.map(line => (
              <Row key={line} label={line} color="red" />
            ))}
          </Card>
        </View>
      )}
      {children}
    </>
  );
  return (
    <View style={[styles.page, { backgroundColor: colors.back }]}>
      {title !== undefined && (
        <View style={styles.bar}>
          {onBack && <IconButton icon="back" label="Back" onPress={onBack} />}
          <View style={styles.title} accessibilityRole="header">
            <Says size={22}>{title}</Says>
          </View>
        </View>
      )}
      {top && <View style={styles.top}>{top}</View>}
      {list ? (
        <FlatList
          {...list}
          ListHeaderComponent={<View style={styles.rest}>{rest}</View>}
          contentContainerStyle={styles.body}
          keyboardShouldPersistTaps="handled"
          windowSize={5}
        />
      ) : (
        <ScrollView
          contentContainerStyle={[styles.body, styles.rest]}
          keyboardShouldPersistTaps="handled"
          refreshControl={onRefresh && <Pull onRefresh={onRefresh} />}
        >
          {rest}
        </ScrollView>
      )}
      {foot && <View style={styles.foot}>{foot}</View>}
    </View>
  );
}

/** React Native gives it the scrolling part to hold. */
function Pull({ onRefresh, ...holds }: { onRefresh: () => Promise<void> }) {
  const colors = useColors();
  const [refreshing, setRefreshing] = useState(false);
  const refresh = async () => {
    setRefreshing(true);
    await onRefresh();
    setRefreshing(false);
  };
  return (
    <RefreshControl
      {...holds}
      refreshing={refreshing}
      onRefresh={refresh}
      colors={[colors.blue]}
      progressBackgroundColor={colors.card}
    />
  );
}

export function Title({ children }: { children: string }) {
  return (
    <View style={styles.heading} accessibilityRole="header">
      <Says size={14} bold color="blue">
        {children}
      </Says>
    </View>
  );
}

export function Card({ children }: { children: ReactNode }) {
  const colors = useColors();
  return (
    <View style={[styles.card, { backgroundColor: colors.card }]}>
      {Children.toArray(children).map((row, i) => (
        <Fragment key={i}>
          {i > 0 && <View style={[styles.line, { backgroundColor: colors.line }]} />}
          {row}
        </Fragment>
      ))}
    </View>
  );
}

type SliceProps = { first: boolean; last: boolean; children: ReactNode };

/** One row of a card in a list. */
export function Slice({ first, last, children }: SliceProps) {
  const colors = useColors();
  return (
    <View style={[styles.slice, first && styles.sliceFirst, last && styles.sliceLast, { backgroundColor: colors.card }]}>
      {!first && <View style={[styles.line, { backgroundColor: colors.line }]} />}
      {children}
    </View>
  );
}

type RowProps = {
  label: string;
  /** The address of an app’s icon, which has its place even if there is none. */
  icon?: string;
  color?: Color;
  /** A line under the label, with a dot of its colour. */
  under?: { dot: Color; says: string };
  value?: string;
  /** Greyed out, and not to be pressed. */
  off?: boolean;
  /** Pressed, it opens something, unless it has a role of its own. */
  onPress?: () => void;
  role?: 'radio' | 'checkbox' | 'switch' | 'button';
  checked?: boolean;
  children?: ReactNode;
};

export function Row(props: RowProps) {
  const { label, icon, color = 'text', under, value, off = false, onPress, role, checked, children } = props;
  const colors = useColors();
  return (
    <Pressable
      accessible={onPress !== undefined}
      accessibilityRole={role ?? (onPress && 'button')}
      accessibilityState={{ disabled: off, checked }}
      disabled={off || !onPress}
      onPress={onPress}
      android_ripple={{ color: colors.line }}
      style={styles.row}
    >
      {icon !== undefined && <Image source={{ uri: icon }} style={styles.appIcon} />}
      <View style={styles.words}>
        <View style={styles.label}>
          <Says color={off ? 'off' : color}>{label}</Says>
          {under && (
            <View style={styles.under}>
              <View style={[styles.dot, { backgroundColor: colors[under.dot] }]} />
              <Says size={14} color="dim">
                {under.says}
              </Says>
            </View>
          )}
        </View>
        {value !== undefined && <Says color={off ? 'off' : 'dim'}>{value}</Says>}
      </View>
      {children}
      {onPress && !role && <Icon name="chevron" size={16} color={off ? 'off' : 'dim'} />}
    </Pressable>
  );
}

type ChoiceProps = {
  label: string;
  icon?: string;
  picked: boolean;
  /** Why it does nothing. */
  under?: string;
  value?: string;
  /** From 1, its place among those picked together; 0 where they have no order. */
  place?: number;
  off?: boolean;
  onPress?: () => void;
};

/** One of several to pick from. */
export function Choice({ label, icon, under, value, picked, place, off, onPress }: ChoiceProps) {
  const color = useColors()[off ? 'off' : picked ? 'blue' : 'dim'];
  return (
    <Row
      label={label}
      icon={icon}
      under={under === undefined ? undefined : { dot: 'off', says: under }}
      value={value}
      off={off}
      role={place === undefined ? 'radio' : 'checkbox'}
      checked={picked}
      onPress={onPress ?? (() => {})}
    >
      <View
        // A tick is said already, a place isn't.
        importantForAccessibility={place ? 'auto' : 'no-hide-descendants'}
        style={[styles.middle, styles.ring, { borderColor: color }, picked && { backgroundColor: color }]}
      >
        {picked && (
          <Says size={14} bold color="onBlue">
            {place ? String(place) : '✓'}
          </Says>
        )}
      </View>
    </Row>
  );
}

type SwitchProps = { label: string; on: boolean; onChange: (on: boolean) => void };

export function SwitchRow({ label, on, onChange }: SwitchProps) {
  return (
    <Row label={label} role="switch" checked={on} onPress={() => onChange(!on)}>
      <Track on={on} />
    </Row>
  );
}

export function Switch({ label, on, onChange }: SwitchProps) {
  return (
    <Pressable
      accessibilityRole="switch"
      accessibilityLabel={label}
      accessibilityState={{ checked: on }}
      onPress={() => onChange(!on)}
      style={styles.target}
    >
      <Track on={on} />
    </Pressable>
  );
}

function Track({ on }: { on: boolean }) {
  const colors = useColors();
  const track = { borderColor: colors[on ? 'blue' : 'off'], backgroundColor: on ? colors.blue : undefined };
  return (
    <View style={[styles.track, track]}>
      <View style={[on ? styles.knobOn : styles.knobOff, { backgroundColor: colors[on ? 'onBlue' : 'off'] }]} />
    </View>
  );
}

type SegmentsProps<Value> = {
  options: { value: Value; label: string; off?: boolean }[];
  picked?: Value;
  onPick: (value: Value) => void;
};

export function Segments<Value extends string>({ options, picked, onPick }: SegmentsProps<Value>) {
  const colors = useColors();
  return (
    <View accessibilityRole="radiogroup" style={styles.segments}>
      {options.map(({ value, label, off = false }, i) => {
        const on = value === picked;
        const shape = [
          styles.segment,
          { borderColor: colors.off },
          i === 0 ? styles.first : styles.joined,
          i === options.length - 1 && styles.last,
          on && { backgroundColor: colors.soft },
        ];
        return (
          <Pressable
            key={value}
            accessibilityRole="radio"
            accessibilityState={{ checked: on, disabled: off }}
            disabled={off}
            onPress={() => on || onPick(value)}
            style={styles.target}
          >
            <View style={shape}>
              <Says size={14} center bold={on} color={off ? 'off' : on ? 'onSoft' : 'text'}>
                {label}
              </Says>
            </View>
          </Pressable>
        );
      })}
    </View>
  );
}

type ButtonProps = { label: string; plain?: boolean; onPress: () => void };

export function Button({ label, plain, onPress }: ButtonProps) {
  const colors = useColors();
  return (
    <Pressable
      accessibilityRole="button"
      onPress={onPress}
      style={[styles.button, plain ? styles.plain : { backgroundColor: colors.blue }]}
    >
      <Says bold color={plain ? 'blue' : 'onBlue'}>
        {label}
      </Says>
    </Pressable>
  );
}

type IconButtonProps = { icon: 'back' | 'remove'; label: string; onPress: () => void };

export function IconButton({ icon, label, onPress }: IconButtonProps) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={clean(label)}
      onPress={onPress}
      style={[styles.middle, styles.icon]}
    >
      <Icon name={icon} size={24} color="text" />
    </Pressable>
  );
}

type FieldProps = {
  label: string;
  value: string;
  placeholder?: string;
  onChange: (value: string) => void;
  onSubmit?: () => void;
  /** Empties it at a tap. */
  clears?: boolean;
};

export function Field({ label, value, placeholder, onChange, onSubmit, clears }: FieldProps) {
  const colors = useColors();
  return (
    <View style={[styles.field, { borderColor: colors.off }]}>
      <View style={[styles.fieldLabel, { backgroundColor: colors.back }]}>
        <Says size={12} color="dim">
          {label}
        </Says>
      </View>
      <View style={styles.typed}>
        <TextInput
          accessibilityLabel={label}
          value={value}
          placeholder={placeholder}
          placeholderTextColor={colors.off}
          onChangeText={onChange}
          onSubmitEditing={onSubmit}
          submitBehavior={onSubmit ? 'submit' : 'blurAndSubmit'}
          autoCapitalize="none"
          autoCorrect={false}
          style={[styles.input, { color: colors.text }]}
        />
        {clears && value !== '' && <IconButton icon="remove" label="Clear" onPress={() => onChange('')} />}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  middle: { alignItems: 'center', justifyContent: 'center' },
  over: { position: 'absolute' },
  page: { flex: 1 },
  bar: { flexDirection: 'row', alignItems: 'center', minHeight: 64, paddingHorizontal: 8 },
  title: { flexShrink: 1, paddingHorizontal: 12 },
  icon: { width: 48, height: 48 },
  top: { paddingHorizontal: 16, paddingBottom: 8 },
  body: { paddingHorizontal: 16, paddingTop: 8, paddingBottom: 24 },
  rest: { gap: 16 },
  foot: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingVertical: 12,
  },
  heading: { paddingHorizontal: 6, marginBottom: -8 },
  card: { borderRadius: 20, overflow: 'hidden' },
  slice: { overflow: 'hidden' },
  sliceFirst: { marginTop: 16, borderTopLeftRadius: 20, borderTopRightRadius: 20 },
  sliceLast: { borderBottomLeftRadius: 20, borderBottomRightRadius: 20 },
  line: { height: StyleSheet.hairlineWidth },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    minHeight: 56,
    paddingHorizontal: 16,
    paddingVertical: 8,
    gap: 12,
  },
  appIcon: { width: ICON_SIDE, height: ICON_SIDE },
  // In large text a value goes under its label.
  words: { flex: 1, flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', columnGap: 12 },
  label: { flexGrow: 1, maxWidth: '100%' },
  under: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  dot: { width: 8, height: 8, borderRadius: 4 },
  ring: { minWidth: 24, minHeight: 24, borderRadius: 12, borderWidth: 2, paddingHorizontal: 4 },
  track: { width: 52, height: 32, borderRadius: 16, borderWidth: 2, justifyContent: 'center' },
  knobOn: { width: 24, height: 24, borderRadius: 12, marginLeft: 22 },
  knobOff: { width: 16, height: 16, borderRadius: 8, marginLeft: 6 },
  segments: { flexDirection: 'row', flexShrink: 1 },
  target: { minHeight: 48, justifyContent: 'center', flexShrink: 1 },
  // Narrow enough for three of them in large text.
  segment: { borderWidth: 1, minWidth: 48, minHeight: 36, paddingHorizontal: 10, justifyContent: 'center' },
  first: { borderTopLeftRadius: 18, borderBottomLeftRadius: 18 },
  joined: { marginLeft: -1 },
  last: { borderTopRightRadius: 18, borderBottomRightRadius: 18 },
  button: { minHeight: 48, borderRadius: 24, paddingHorizontal: 28, justifyContent: 'center' },
  plain: { paddingHorizontal: 12 },
  field: { borderWidth: 1, borderRadius: 14, marginTop: 6 },
  // On the border, and as far into the field as its text is large.
  fieldLabel: { alignSelf: 'flex-start', marginTop: -9, marginLeft: 12, paddingHorizontal: 4 },
  typed: { flexDirection: 'row', alignItems: 'center' },
  input: { flex: 1, fontSize: 16, minHeight: 48, paddingHorizontal: 16, paddingTop: 2 },
});
