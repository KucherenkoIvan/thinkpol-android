import type { ReactNode } from 'react';
import { useEffect, useRef, useState } from 'react';
import type { FlatList } from 'react-native';
import { Linking, Pressable, StyleSheet, View } from 'react-native';
import { iconOf } from './appIcon';
import type * as api from './gen/localapi_pb';
import type { Action, Controls, EntryNode, Look } from './model';
import { choiceText, tapped } from './model';
import type { InstalledApp } from './NativePhone';
import Phone from './NativePhone';
import { Button, Card, Choice, Field, Icon, IconButton, Page, Row, Says, Segments, Slice, Switch, SwitchRow, Tile, Title } from './parts';
import { askToLeave } from './Spaces';
import { clean } from './words';

/** The split tunnels by the agent's names, and as the app calls them. */
const SPLIT_TUNNELS = [
  ['space', 'Space’s rules'],
  ['off', 'Everything'],
  ['domestic-direct', 'All but domestic'],
];
const RULE_ACTIONS: { value: api.AddressActionJson; label: string }[] = [
  { value: 'ADDRESS_ACTION_DIRECT', label: 'Direct' },
  { value: 'ADDRESS_ACTION_TUNNEL', label: 'Tunnel' },
  { value: 'ADDRESS_ACTION_BLOCK', label: 'Blocked' },
];

type Act = (action: Action) => Promise<boolean>;
type SpaceProps = {
  look: Look;
  /** The list of them. */
  spaces: ReactNode;
  controls: Controls;
  act: Act;
  onRefresh: () => Promise<void>;
  onTurn: () => void;
  onLeave: (id: string) => void;
  onAskForLocalNetwork: () => void;
  onShown: () => void;
};
/** A page over the main one; an entry node's transports by its id. */
type Open = 'spaces' | 'exit' | 'split tunnel' | 'addresses' | 'apps' | { nodeId: string };

export function Space({ look, spaces, controls, act, onRefresh, onTurn, onLeave, onAskForLocalNetwork, onShown }: SpaceProps) {
  const [open, setOpen] = useState<Open>();
  useEffect(onShown, []);
  const turn = (to?: Open) => {
    onTurn();
    setOpen(to);
  };
  const back = () => turn();
  const refusal = look.failure ? [look.failure] : [];
  const page = { lines: refusal, back };
  if (open === 'spaces') return <Page title="Spaces" onBack={back} lines={refusal}>{spaces}</Page>;
  if (open === 'exit') {
    const pick = (name: string) => act({ method: 'SetExit', request: { exit: name }, shows: c => (c.exit = name) });
    const options = controls.exits.map(name => [name, name]);
    return <Picker {...page} title="Exit" options={options} picked={controls.exit} onPick={pick} />;
  }
  if (open === 'split tunnel') {
    const pick = (splitTunnel: string) =>
      act({ method: 'SetSplitTunnel', request: { splitTunnel }, shows: c => (c.splitTunnel = splitTunnel) });
    const title = 'Through the tunnel';
    return <Picker {...page} title={title} options={SPLIT_TUNNELS} picked={controls.splitTunnel} onPick={pick} />;
  }
  if (open === 'addresses') return <Addresses {...page} rules={controls.rules} act={act} />;
  if (open === 'apps') return <Apps {...page} apps={controls.apps} ofSpace={controls.areAppsOfSpace} act={act} />;
  const node = open && controls.entryNodes.find(n => n.nodeId === open.nodeId);
  if (node) return <Transports {...page} node={node} act={act} />;

  const { space, lan, exits, exit, rules, entryNodes, devices } = controls;
  const hasConnections = entryNodes.length + devices.length > 0;
  const splitTunnel = SPLIT_TUNNELS.find(([name]) => name === controls.splitTunnel)?.[1] ?? '';
  const toggle = (on: boolean) =>
    act({ method: on ? 'Connect' : 'Disconnect', request: {}, shows: c => (c.on = on) });
  const head = (
    <Head look={look} onPress={look.spaces.length > 1 ? () => turn('spaces') : undefined}>
      <Switch label="Connect" on={controls.on} onChange={toggle} />
    </Head>
  );
  return (
    <Page head={head} lines={[...refusal, ...look.lines]} onRefresh={onRefresh}>
      <Card>
        <Row label="Mode">
          <Segments
            // Without an exit there is only LAN to pick.
            options={[
              { value: 'MODE_TUNNEL', label: 'Tunnel', off: lan && exits.length === 0 },
              { value: 'MODE_LAN', label: 'LAN' },
            ]}
            picked={lan ? 'MODE_LAN' : 'MODE_TUNNEL'}
            onPick={mode =>
              act({ method: 'SetMode', request: { mode }, shows: c => (c.lan = mode === 'MODE_LAN') })
            }
          />
        </Row>
        <Row label="Exit" value={exit || 'None'} off={lan || exits.length === 0} onPress={() => turn('exit')} />
      </Card>
      <Title>Split tunnel</Title>
      <Card>
        <Row label="Through the tunnel" value={splitTunnel} off={lan} onPress={() => turn('split tunnel')} />
        <Row label="Addresses and sites" value={String(rules.length || 'None')} off={lan} onPress={() => turn('addresses')} />
        <Row label="Apps" value={String(controls.apps.length || 'All')} onPress={() => turn('apps')} />
      </Card>
      {hasConnections && <Title>Connections</Title>}
      {hasConnections && (
        <Card>
          {entryNodes.map(({ nodeId, name, choice, link }) => (
            <Row
              key={nodeId}
              label={name}
              under={linkLine(link)}
              value={choiceText(choice)}
              onPress={() => turn({ nodeId })}
            />
          ))}
          {devices.map(({ name, link }, i) => (
            <Row key={`device ${i}`} label={name} under={{ dot: 'green', says: link }} />
          ))}
        </Card>
      )}
      <Title>This phone</Title>
      <Card>
        <SwitchRow
          label="Connect at start"
          on={controls.connectOnBoot}
          onChange={on => act({ method: 'SetConnectOnBoot', request: { on }, shows: c => (c.connectOnBoot = on) })}
        />
        <Row label="Always-on VPN" onPress={() => Linking.sendIntent('android.net.vpn.SETTINGS')} />
        {!controls.hasLocalNetworkPermission && <Row label="Local network" value="Not allowed" onPress={onAskForLocalNetwork} />}
      </Card>
      <Card>
        <Row role="button" label={`Leave ${space.name}…`} onPress={() => askToLeave(space, onLeave)} />
      </Card>
    </Page>
  );
}

/** What is in use and how it does. */
export function Head({ look, onPress, children }: { look: Look; onPress?: () => void; children?: ReactNode }) {
  return (
    <View style={styles.head}>
      <Tile eye={look.eye} size={54} />
      <Pressable
        accessible={onPress !== undefined}
        accessibilityRole={onPress && 'button'}
        accessibilityLiveRegion="polite"
        disabled={!onPress}
        onPress={onPress}
        style={styles.texts}
      >
        <View style={styles.name}>
          <View style={styles.shrinks}>
            <Says size={20} bold>
              {look.title}
            </Says>
          </View>
          {onPress && <Icon name="chevron" size={16} color="dim" />}
        </View>
        <Says size={14} color={look.eye === 'alarm' ? 'red' : 'dim'}>
          {look.says}
        </Says>
      </Pressable>
      {children}
    </View>
  );
}

function linkLine(link: EntryNode['link']) {
  if (link === 'off') return undefined;
  if (link === 'connecting') return { dot: 'dim', says: 'connecting…' } as const;
  if (link === 'unused') return { dot: 'dim', says: 'not used yet' } as const;
  if (link === 'rest') return { dot: 'green', says: 'at rest' } as const;
  if (link === 'down') return { dot: 'red', says: 'no answer' } as const;
  return { dot: 'green', says: link.up } as const;
}

type SubPageProps = { lines: string[]; back: () => void };
type PickerProps = SubPageProps & {
  title: string;
  /** Values and their labels. */
  options: string[][];
  picked: string;
  onPick: (value: string) => void;
};

function Picker({ title, options, picked, onPick, lines, back }: PickerProps) {
  const pick = (value: string) => {
    onPick(value);
    back();
  };
  return (
    <Page title={title} onBack={back} lines={lines}>
      <Card>
        {options.map(([value, label]) => (
          <Choice key={value} label={label} picked={value === picked} onPress={() => pick(value)} />
        ))}
        {!options.some(([value]) => value === picked) && <Choice off picked label={picked || 'None'} />}
      </Card>
    </Page>
  );
}

function Transports({ node, lines, back, act }: SubPageProps & { node: EntryNode; act: Act }) {
  const { nodeId, name, transports, choice } = node;
  const order = choice.order ?? [];
  const pick = (picked: api.TransportChoiceJson) =>
    act({
      method: 'SetTransports',
      request: { nodeId, choice: picked },
      shows: ({ entryNodes }) => entryNodes.filter(n => n.nodeId === nodeId).forEach(n => (n.choice = picked)),
      dials: !picked.off,
    });
  return (
    <Page title={name} onBack={back} lines={lines}>
      <Card>
        <Choice label="Automatic" picked={!choice.off && order.length === 0} onPress={() => pick({})} />
      </Card>
      <Card>
        {transports.map(({ transport = '', fallbackOnly }) => (
          <Choice
            key={transport}
            label={transport}
            picked={order.includes(transport)}
            place={order.indexOf(transport) + 1}
            off={fallbackOnly}
            onPress={() => pick(tapped(choice, transport))}
          />
        ))}
      </Card>
      <Card>
        <Choice label="Off" picked={choice.off ?? false} onPress={() => pick({ off: true })} />
      </Card>
    </Page>
  );
}

function Addresses({ rules, lines, back, act }: SubPageProps & { rules: api.AddressRuleJson[]; act: Act }) {
  const [typed, setTyped] = useState('');
  const set = (changed: api.AddressRuleJson[]) =>
    act({ method: 'SetAddressRules', request: { rules: changed }, shows: c => (c.rules = changed) });
  const add = async () => {
    const what = typed.trim();
    if (!what) return;
    setTyped('');
    const match = /^[\d.]+(\/\d+)?$|:/.test(what) ? { prefix: what } : { name: what };
    const taken = await set([...rules, { ...match, action: 'ADDRESS_ACTION_DIRECT' }]);
    if (!taken) setTyped(now => now || what);
  };
  return (
    <Page title="Addresses and sites" onBack={back} lines={lines}>
      {rules.length > 0 && (
        <Card>
          {rules.map(({ name, prefix = '', action }, i) => (
            <View key={`${i} ${name || prefix}`} style={styles.rule}>
              <View style={styles.prefix}>
                <Says>{name || prefix}</Says>
              </View>
              <IconButton
                icon="remove"
                label={`Remove ${name || prefix}`}
                onPress={() => set(rules.filter((_, at) => at !== i))}
              />
              <Segments
                options={RULE_ACTIONS}
                picked={action}
                onPick={picked => set(rules.map((rule, at) => (at === i ? { ...rule, action: picked } : rule)))}
              />
            </View>
          ))}
        </Card>
      )}
      <Field
        label="Address or site"
        value={typed}
        placeholder="example.net or 198.51.100.0/24"
        onChange={setTyped}
        onSubmit={add}
      />
      <View style={styles.add}>
        <Button label="Add" onPress={add} />
      </View>
    </Page>
  );
}

/** Its push goes around every VPN. */
const GOOGLE_PUSH = 'com.google.android.gms';

type AppsProps = SubPageProps & { apps: string[]; ofSpace: boolean; act: Act };

function Apps({ apps, ofSpace, lines, back, act }: AppsProps) {
  const [installed, setInstalled] = useState<InstalledApp[]>();
  // Sent once, as the page closes: each list makes a new VPN, and those on the way would hold meanwhile.
  const [touched, setPicked] = useState<string[]>();
  const picked = touched ?? apps;
  const [typed, setTyped] = useState('');
  const list = useRef<FlatList>(null);
  useEffect(() => {
    const byName = (all: InstalledApp[]) => all.sort((a, b) => a.name.localeCompare(b.name));
    Phone.installedApps().then(all => setInstalled(byName(all)), () => setInstalled([]));
  }, []);
  const isSame = picked.length === apps.length && picked.every(app => apps.includes(app));
  const close = () => {
    back();
    if (isSame) return;
    act({
      method: 'SetApps',
      request: { apps: picked },
      shows: c => Object.assign(c, { apps: picked, areAppsOfSpace: false }),
    });
  };
  const tap = (app: string) => setPicked(picked.includes(app) ? picked.filter(a => a !== app) : [...picked, app]);
  const names = new Map(installed?.map(({ app, name }) => [app, name]));
  const others = (installed ?? []).filter(({ app, name }) => name && app !== GOOGLE_PUSH && !apps.includes(app));
  const wanted = typed.trim().toLowerCase();
  const matches = ({ app, name }: InstalledApp) => `${clean(name)}\n${app}`.toLowerCase().includes(wanted);
  // The picked ones of before are first, so no row moves under a finger.
  const rows = [apps.map(app => ({ app, name: names.get(app) ?? '' })), others]
    .map(some => some.filter(matches))
    .flatMap(some => some.map((app, i) => ({ ...app, first: i === 0, last: i === some.length - 1 })));
  const search = (text: string) => {
    setTyped(text);
    list.current?.scrollToOffset({ offset: 0, animated: false });
  };
  const stays = (app: string) =>
    app === GOOGLE_PUSH ? 'stays outside' : installed && !names.has(app) ? 'not on this phone' : undefined;
  return (
    <Page
      title="Apps through the tunnel"
      onBack={close}
      top={<Field label="Search" value={typed} onChange={search} clears />}
      lines={lines}
      list={{
        ref: list,
        data: rows,
        keyExtractor: ({ app }) => app,
        renderItem: ({ item: { app, name, first, last } }) => (
          <Slice first={first} last={last}>
            <Choice
              label={name || app}
              icon={iconOf(app)}
              under={stays(app)}
              picked={picked.includes(app)}
              place={0}
              onPress={() => tap(app)}
            />
          </Slice>
        ),
      }}
    >
      <View>
        {/* Also during a search: the last app unticked turns it on. */}
        <Card>
          <Choice label="All" picked={picked.length === 0} onPress={() => setPicked([])} />
        </Card>
        <View accessibilityLiveRegion="polite">
          {wanted && installed && rows.length === 0 && (
            <View style={styles.nothing}>
              <Says center color="dim">
                Nothing found
              </Says>
            </View>
          )}
        </View>
      </View>
      {!wanted && ofSpace && isSame && apps.length > 0 && <Title>Picked by the space</Title>}
    </Page>
  );
}

const styles = StyleSheet.create({
  nothing: { paddingTop: 24 },
  head: { flexDirection: 'row', alignItems: 'center', gap: 14, paddingTop: 8 },
  texts: { flex: 1, minHeight: 48, justifyContent: 'center' },
  name: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  shrinks: { flexShrink: 1 },
  rule: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', paddingLeft: 16, paddingVertical: 8 },
  prefix: { flexBasis: '70%', flexGrow: 1, flexShrink: 1 },
  add: { flexDirection: 'row', justifyContent: 'flex-end' },
});
