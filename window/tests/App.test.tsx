import { Alert, AppState, BackHandler, Image, Linking, PermissionsAndroid, Platform, Pressable, RefreshControl, StyleSheet, Text, TextInput } from 'react-native';
import type { ReactTestInstance, ReactTestRenderer } from 'react-test-renderer';
import { act, create } from 'react-test-renderer';
import { App } from '../src/App';
import { SCENES, Standin } from './standin';

let mockAgent: Standin;
const mockPhone = {
  askForVpn: jest.fn(async () => true),
  takeFirstAskForLocalNetwork: jest.fn(),
  wasLocalNetworkRefusedOnce: jest.fn(),
  installedApps: async () => [
    { app: 'org.example.mail', name: 'Mail' },
    { app: 'org.example.bank', name: 'Bank' },
    { app: 'org.example.part', name: '' },
    { app: 'com.google.android.gms', name: 'Google Play services' },
  ],
};
jest.mock('../src/NativeAgent', () => ({
  __esModule: true,
  get default() {
    return mockAgent;
  },
}));
jest.mock('../src/NativePhone', () => ({
  __esModule: true,
  get default() {
    return mockPhone;
  },
}));

const android = (sdk: 36 | 37) => jest.spyOn(Platform, 'Version', 'get').mockReturnValue(sdk);
const NOTIFICATIONS = 'android.permission.POST_NOTIFICATIONS';
const LOCAL_NETWORK = 'android.permission.ACCESS_LOCAL_NETWORK';

let app: ReactTestRenderer;
let openLink: (event: { url: string }) => void;
let appState: (state: string) => void;
let goBack: (() => boolean)[];

beforeEach(() => {
  jest.clearAllMocks();
  jest.useFakeTimers();
  mockAgent = new Standin();
  mockPhone.askForVpn.mockResolvedValue(true);
  goBack = [];
  jest.spyOn(Linking, 'getInitialURL').mockResolvedValue(null);
  jest.spyOn(Linking, 'sendIntent').mockResolvedValue();
  android(36);
  let asked = false;
  mockPhone.takeFirstAskForLocalNetwork.mockImplementation(async () => !asked && (asked = true));
  mockPhone.wasLocalNetworkRefusedOnce.mockResolvedValue(false);
  jest.spyOn(PermissionsAndroid, 'check').mockResolvedValue(false);
  jest.spyOn(PermissionsAndroid, 'request').mockResolvedValue('denied');
  jest.spyOn(PermissionsAndroid, 'requestMultiple').mockResolvedValue({} as any);
  jest.spyOn(Linking, 'openSettings').mockResolvedValue();
  jest.spyOn(Linking, 'addEventListener').mockImplementation(((_: string, listener: any) => {
    openLink = listener;
    return { remove: jest.fn() };
  }) as any);
  jest.spyOn(AppState, 'addEventListener').mockImplementation(((_: string, listener: any) => {
    appState = listener;
    return { remove: jest.fn() };
  }) as any);
  jest.spyOn(BackHandler, 'addEventListener').mockImplementation(((_: string, listener: any) => {
    goBack.push(listener);
    return { remove: () => goBack.splice(goBack.indexOf(listener), 1) };
  }) as any);
});

afterEach(() => act(() => app.unmount()));

const settle = (then: () => void = () => {}, ms = 10) =>
  act(async () => {
    then();
    await jest.advanceTimersByTimeAsync(ms);
  });
const pass = (ms: number) => settle(undefined, ms);

async function show(scene: string) {
  mockAgent.play(scene);
  await act(async () => void (app = create(<App />)));
  await settle();
}

const texts = () => app.root.findAllByType(Text).map(text => text.props.children as string);
// Pressable is a memo, which the tree has by what is in it.
const pressables = () =>
  app.root.findAll(({ type, props }) => type === (Pressable as any).type && props.onPress !== undefined);
const says = (p: ReactTestInstance): string =>
  p.props.accessibilityLabel ?? p.findAllByType(Text).map(text => text.props.children)[0];

function control(label: string): ReactTestInstance {
  const found = pressables().filter(p => says(p) === label);
  if (found.length !== 1) throw new Error(`${found.length} of ${label} in ${pressables().map(says)}`);
  return found[0]!;
}

async function press(label: string) {
  const { disabled, onPress } = control(label).props;
  if (disabled) throw new Error(`${label} is off`);
  await settle(onPress);
}

const isOff = (label: string) => control(label).props.disabled === true;
const isChecked = (label: string) => control(label).props.accessibilityState.checked;
const field = (label: string) => app.root.findAllByType(TextInput).find(f => f.props.accessibilityLabel === label)!;
const type = (label: string, text: string) => settle(() => field(label).props.onChangeText(text));

test.each([
  ['connected', ['home', 'Internet through relay-home', 'udp, 14 ms', 'reality, 48 ms', 'Always-on VPN']],
  ['no answer', ['No answer from the space', 'no answer']],
  ['at rest', ['Internet through relay-home', 'at rest']],
  ['links', ['at rest', 'connecting…', 'not used yet', 'no answer']],
  ['no space', ['Join a space', 'Join link', 'Reach other machines', 'Internet through the space']],
  ['reaching', ['Reaching the space…', '– – –', 'Stop joining']],
  ['waiting', ['Waiting for approval', '417 702', 'whoever sent the link', 'Until']],
  ['declined', ['Join a space', 'Declined']],
  ['problems', ['Private DNS set by hand', 'Split tunnel not in place', 'A new one']],
  ['transports picked', ['udp, reality', 'Off']],
  ['device linked', ['old-laptop', 'p2p, 7 ms']],
  ['no exit', ['LAN', 'None']],
])('%s is shown, with controls big enough to touch', async (scene, wanted) => {
  await show(scene);
  if (SCENES[scene]!.join) await settle();
  expect(texts()).toEqual(expect.arrayContaining(wanted));
  if (SCENES[scene]!.status.connection !== undefined) expect(pressables()).not.toEqual([]);
  for (const p of pressables()) {
    const { height, minHeight = height } = StyleSheet.flatten(p.props.style);
    expect([says(p), minHeight >= 48]).toEqual([says(p), true]);
  }
});

test('a pull on the main screen asks every link, until the agent has answered', async () => {
  const pull = () => app.root.findByType(RefreshControl).props;
  await show('connected');
  mockAgent.refreshesIn = 3_000;
  await settle(() => pull().onRefresh());
  expect([mockAgent.calls.at(-1), pull().refreshing]).toEqual([['Refresh', {}], true]);
  mockAgent.status.dataPlane!.neighbors![0]!.rtt = '0.021s';
  await pass(2_980);
  expect(pull().refreshing).toBe(true);
  await pass(20);
  expect([texts().includes('udp, 21 ms'), pull().refreshing]).toEqual([true, false]);

  // Disconnected there is nothing to ask, and a refusal says nothing.
  mockAgent.refreshesIn = 0;
  await settle(() => mockAgent.play('disconnected'));
  const before = texts();
  mockAgent.refusal = { code: 'unimplemented' };
  await settle(() => pull().onRefresh());
  expect([texts(), pull().refreshing]).toEqual([before, false]);

  mockAgent.refreshesIn = 1e9;
  await settle(() => pull().onRefresh());
  expect(pull().refreshing).toBe(true);
  await pass(12_000);
  expect(pull().refreshing).toBe(false);

  await press('Exit');
  expect(app.root.findAllByType(RefreshControl)).toEqual([]);
});

test('every choice of the main screen reaches the agent and is shown', async () => {
  await show('connected');
  const lastCall = () => mockAgent.calls.at(-1);

  await press('Connect');
  expect(lastCall()).toEqual(['Disconnect', {}]);
  expect([isChecked('Connect'), texts().includes('Not connected')]).toEqual([false, true]);
  await press('Connect');
  expect(lastCall()).toEqual(['Connect', {}]);
  expect(mockPhone.askForVpn).toHaveBeenCalledTimes(1);
  expect(PermissionsAndroid.requestMultiple).toHaveBeenCalledWith([NOTIFICATIONS]);

  await press('Exit');
  expect(isChecked('relay-home')).toBe(true);
  await press('relay-2');
  expect(lastCall()).toEqual(['SetExit', { exit: 'relay-2' }]);
  expect(texts()).toContain('Internet through relay-2');

  await press('Through the tunnel');
  await press('All but domestic');
  expect(lastCall()).toEqual(['SetSplitTunnel', { splitTunnel: 'domestic-direct' }]);
  expect(texts()).toContain('All but domestic');

  await press('LAN');
  expect(lastCall()).toEqual(['SetMode', { mode: 'MODE_LAN' }]);
  expect(['Exit', 'Through the tunnel', 'Addresses and sites'].map(isOff)).toEqual([true, true, true]);
  await press('Tunnel');
  expect(lastCall()).toEqual(['SetMode', { mode: 'MODE_TUNNEL' }]);

  await press('Connect at start');
  expect(lastCall()).toEqual(['SetConnectOnBoot', { on: true }]);
  expect(isChecked('Connect at start')).toBe(true);

  await press('Always-on VPN');
  expect(Linking.sendIntent).toHaveBeenCalledWith('android.net.vpn.SETTINGS');
});

test('transports are picked in order; one for when the others fail is grey', async () => {
  await show('connected');
  const choice = () => mockAgent.calls.at(-1)![1];
  await press('relay-home');
  await press('udp');
  await press('reality');
  expect(choice()).toEqual({ nodeId: 'a1', choice: { order: ['udp', 'reality'] } });
  const shown = (label: string) => control(label).findAllByType(Text).map(text => text.props.children);
  expect([shown('udp'), shown('reality')]).toEqual([['udp', '1'], ['reality', '2']]);
  await press('udp');
  await press('reality');
  expect(choice()).toEqual({ nodeId: 'a1', choice: { off: true } });
  expect(isChecked('Off')).toBe(true);
  await press('Automatic');
  expect(choice()).toEqual({ nodeId: 'a1', choice: {} });
  await press('Back');

  await press('relay-2');
  expect(isOff('udp')).toBe(true);
  // The page goes when its node does.
  await settle(() => {
    mockAgent.status.entryNodes!.pop();
    mockAgent.tell();
  });
  expect(texts()).toContain('This phone');
});

test('addresses are added, changed and removed; a refused one is back in the field', async () => {
  await show('connected');
  const rules = () => mockAgent.calls.at(-1)![1].rules;
  await press('Addresses and sites');
  await press('Add');
  expect(mockAgent.calls).toEqual([]);

  mockAgent.refusal = { code: 'bad_address_rule' };
  await type('Address or site', ' home ');
  await press('Add');
  expect(texts()).toContain('Not an address or a site');
  expect(field('Address or site').props.value).toBe('home');
  await settle(() => mockAgent.tell());

  await type('Address or site', '198.51.100.7');
  await press('Add');
  expect(rules()).toEqual([
    { prefix: '203.0.113.0/24', action: 'ADDRESS_ACTION_DIRECT' },
    { prefix: '198.51.100.7', action: 'ADDRESS_ACTION_DIRECT' },
  ]);
  expect(field('Address or site').props.value).toBe('');
  await type('Address or site', 'example.net');
  await press('Add');
  expect(rules().at(-1)).toEqual({ name: 'example.net', action: 'ADDRESS_ACTION_DIRECT' });
  await press('Remove example.net');
  await press('Remove 203.0.113.0/24');
  await press('Blocked');
  expect(rules()).toEqual([{ prefix: '198.51.100.7', action: 'ADDRESS_ACTION_BLOCK' }]);

  // Android's own back leaves the page.
  mockAgent.refusal = { code: 'bad_address_rule' };
  await type('Address or site', 'home');
  await press('Add');
  await settle(() => goBack.at(-1)!());
  expect(texts()).toContain('This phone');
  expect(texts()).not.toContain('Not an address or a site');
  expect(goBack).toEqual([]);
});

test('the space’s apps are ticked until the member picks', async () => {
  await show('connected');
  Object.assign(mockAgent.status, {
    apps: ['org.example.mail', 'org.example.gone', 'org.example.part'],
    sources: { apps: 'space' },
  });
  await settle(() => mockAgent.tell());
  const rows = () => pressables().map(says);
  expect(texts()).toContain('3');
  await press('Apps');
  const order = ['Back', 'All', 'Mail', 'org.example.gone', 'org.example.part', 'Bank'];
  expect(rows()).toEqual(order);
  expect(order.slice(1).map(isChecked)).toEqual([false, true, true, true, false]);
  expect(texts()).toContain('Picked by the space');
  expect(texts().filter(text => text === 'not on this phone')).toHaveLength(1);
  await press('Back');
  expect(mockAgent.calls).toEqual([]);

  // Only the list that is left counts, not those on the way to it.
  await press('Apps');
  for (const app of ['Mail', 'org.example.gone', 'org.example.part']) await press(app);
  expect(isChecked('All')).toBe(true);
  expect(texts()).not.toContain('Picked by the space');
  await press('Bank');
  expect(rows()).toEqual(order);
  expect(mockAgent.calls).toEqual([]);
  await press('Back');
  expect(mockAgent.calls).toEqual([['SetApps', { apps: ['org.example.bank'] }]]);
  expect(texts()).toContain('1');

  await press('Apps');
  await press('All');
  await press('Back');
  expect(mockAgent.calls.at(-1)).toEqual(['SetApps', { apps: [] }]);
  expect(texts()).toContain('All');
});

test('a search shows the apps that match and keeps what is picked', async () => {
  await show('connected');
  Object.assign(mockAgent.status, { apps: ['org.example.mail', 'org.example.gone'], sources: { apps: 'space' } });
  await settle(() => mockAgent.tell());
  await press('Apps');
  const rows = () => pressables().map(says);
  await type('Search', ' BAN');
  expect(rows()).toEqual(['Back', 'Clear', 'All', 'Bank']);
  await press('Bank');
  await type('Search', 'example.G');
  expect(rows()).toEqual(['Back', 'Clear', 'All', 'org.example.gone']);
  await press('org.example.gone');
  await type('Search', 'nowhere');
  expect(rows()).toEqual(['Back', 'Clear', 'All']);
  expect(texts()).toContain('Nothing found');
  await press('Clear');
  expect(rows()).toEqual(['Back', 'All', 'Mail', 'org.example.gone', 'Bank']);
  expect(['Mail', 'org.example.gone', 'Bank'].map(isChecked)).toEqual([true, false, true]);

  // Left with a search on, by Android's own back, all of the list is sent.
  await type('Search', 'gone');
  await settle(() => goBack.at(-1)!());
  expect(mockAgent.calls).toEqual([['SetApps', { apps: ['org.example.mail', 'org.example.bank'] }]]);

  // The last one unticked in a search turns on All, in sight.
  await press('Apps');
  await press('Bank');
  await type('Search', 'mail');
  expect(isChecked('All')).toBe(false);
  await press('Mail');
  expect(isChecked('All')).toBe(true);
});

test('each app has its own icon, also after a search', async () => {
  await show('connected');
  await press('Apps');
  const icon = (label: string) => control(label).findAllByType(Image).map(image => image.props.source.uri);
  const mail = [expect.stringContaining('/org.example.mail?size=')];
  expect([icon('Mail'), icon('All')]).toEqual([mail, []]);
  await type('Search', 'mail');
  expect(icon('Mail')).toEqual(mail);
});

test('of many apps only the rows near the screen are there', async () => {
  const many = Array.from({ length: 500 }, (_, i) => ({ app: `org.example.a${i}`, name: `App ${i}` }));
  jest.spyOn(mockPhone, 'installedApps').mockResolvedValueOnce(many);
  await show('connected');
  await press('Apps');
  expect(texts()).toContain('App 0');
  expect(pressables().length).toBeLessThan(100);
  await type('Search', 'aPP 499');
  expect(texts()).toContain('App 499');
});

test.each(['connected', 'removed'])('the member leaves the space, %s, and joins another', async scene => {
  await show(scene);
  const ask = jest.spyOn(Alert, 'alert').mockReturnValue();
  const answer = (text: string) => settle(() => ask.mock.lastCall![2]!.find(b => b.text === text)!.onPress?.());
  const methods = () => mockAgent.calls.map(([method]) => method);
  await press('Leave home…');
  expect(ask.mock.lastCall![0]).toBe('Leave home?');
  await answer('Cancel');
  expect(methods()).toEqual([]);

  mockAgent.refusal = { code: 'host_not_restored' };
  await answer('Leave');
  expect(texts()).toContain('Disconnected, but not all put back');
  expect(texts()).toContain('home');

  await answer('Leave');
  expect(mockAgent.calls).toEqual([1, 2].map(() => ['Leave', { spaceId: 'aaaaaaaa11' }]));
  expect(texts()).toContain('Starting…');
  await pass(15_000);
  expect(texts()).toContain('Starting…');
  expect(texts()).not.toContain('Not running');
  mockAgent.running = true;
  await settle(() => mockAgent.play('no space'), 1_100);
  expect(texts()).toContain('Join a space');
  expect(field('Join link')).toBeDefined();
});

const AWAY = 8_200;

test('the name opens the spaces, and a tap switches there and back', async () => {
  await show('connected');
  await press('home');
  expect(['home', 'office'].map(isChecked)).toEqual([true, false]);
  expect(texts()).toEqual(['Spaces', 'home', 'Tunnel', '✓', 'office', 'LAN']);
  await press('home');
  expect(mockAgent.calls).toEqual([]);

  await press('office');
  expect(mockAgent.calls).toEqual([['ActivateSpace', { spaceId: 'bbbbbbbb22' }]]);
  expect(texts()).toEqual(['office', 'Switching…']);
  await pass(6_500);
  expect(texts()).toEqual(['office', 'Switching…']);
  await pass(AWAY - 6_500);
  expect(texts()).toEqual(expect.arrayContaining(['office', 'LAN', 'Leave office…']));

  await press('office');
  mockAgent.refusal = { code: 'space_unreadable' };
  await press('home');
  expect(texts()).toContain('The space can’t be read');
  await press('home');
  await pass(AWAY);
  expect(texts()).toContain('Leave home…');
});

test('with one space the name opens nothing', async () => {
  await show('connected');
  await settle(() => {
    mockAgent.status.spaces!.pop();
    mockAgent.tell();
  });
  expect(pressables().map(says)).not.toContain('home');
});

test('what is half done in one space isn’t done in another', async () => {
  await show('connected');
  await press('Apps');
  await press('Mail');
  await settle(() => {
    Object.assign(mockAgent.status, { spaceId: 'bbbbbbbb22', spaceName: 'office' });
    mockAgent.tell();
  });
  expect(texts()).toContain('This phone');
  expect(mockAgent.calls).toEqual([]);
});

test('a link opened in a space is joined, and a tap on a space gives the joining up', async () => {
  await show('connected');
  await settle(() => openLink({ url: 'thinkpol://join/third' }));
  expect(texts()).toContain('Join a space');
  expect(texts()).not.toContain('Spaces');
  expect(mockAgent.calls).toEqual([]);
  await press('Cancel');
  expect(texts()).toContain('This phone');

  await settle(() => openLink({ url: 'thinkpol://join/third' }));
  mockAgent.refusal = { code: 'already_in_space' };
  await press('Join');
  expect(texts()).toContain('Already in this space');
  await press('Join');
  expect(texts()).toContain('Reaching the space…');
  await pass(AWAY);
  expect(texts()).toEqual(expect.arrayContaining(['Waiting for approval', '417 702', 'Spaces', 'home', 'office']));

  await press('home');
  expect(mockAgent.calls.at(-1)).toEqual(['ActivateSpace', { spaceId: 'aaaaaaaa11' }]);
  await pass(AWAY);
  expect(texts()).toContain('Leave home…');
});

test.each([
  ['the active space', 'home', 'aaaaaaaa11'],
  ['another space', 'office', 'bbbbbbbb22'],
])('a link to %s the phone is in joins it anew', async (_, name, id) => {
  await show('connected');
  Object.assign(mockAgent.status, { connectOnBoot: true, sources: { connect_on_boot: 'member' } });
  await settle(() => mockAgent.tell());
  const ask = jest.spyOn(Alert, 'alert').mockReturnValue();
  const answer = (text: string) => settle(() => ask.mock.lastCall![2]!.find(b => b.text === text)!.onPress?.());
  await settle(() => openLink({ url: 'thinkpol://join/again' }));
  await type('Name', 'phone-9');
  mockAgent.refusal = { code: 'already_in_space', userInfo: { name, space: id } };
  await press('Join');
  expect(ask.mock.lastCall![0]).toBe(`Leave ${name}?`);
  await answer('Cancel');
  expect(texts()).toContain('Join a space');
  expect(field('Name').props.value).toBe('phone-9');
  expect(mockAgent.calls).toHaveLength(1);

  await answer('Leave');
  if (name === 'home') {
    await pass(AWAY);
    expect(mockAgent.calls).toHaveLength(2);
    mockAgent.running = true;
    await settle(() => mockAgent.play('no space'));
  }
  await pass(AWAY);
  const form = { link: 'thinkpol://join/again', name: 'phone-9', lan: true, tunnel: true };
  expect(mockAgent.calls).toEqual([['Join', form], ['Leave', { spaceId: id }], ['Join', { ...form, connectOnBoot: true }]]);
  expect(texts()).toEqual(expect.arrayContaining(['Waiting for approval', '417 702']));
  expect(texts()).not.toContain(name);
});

test('a space that can’t be read is only left, and no other', async () => {
  await show('declined');
  mockAgent.status.spaces = [{ id: 'aaaaaaaa11', name: 'home', mode: 'MODE_TUNNEL' }, { id: 'cccccccc33', unreadable: true }];
  await settle(() => mockAgent.tell());
  const ask = jest.spyOn(Alert, 'alert').mockReturnValue();
  expect(texts()).toEqual(expect.arrayContaining(['Declined', 'home', 'Can’t be read']));
  await press('No name (cccccccc)');
  expect(ask.mock.lastCall![0]).toBe('Leave No name (cccccccc)?');
  await settle(() => ask.mock.lastCall![2]!.find(b => b.text === 'Leave')!.onPress?.());
  expect(mockAgent.calls).toEqual([['Leave', { spaceId: 'cccccccc33' }]]);
  expect(texts()).toContain('Declined');
  expect(texts()).not.toContain('Can’t be read');
});

test('without an exit there is only LAN to pick', async () => {
  await show('no exit');
  expect(isOff('Tunnel') && isOff('Exit')).toBe(true);
});

test('a pasted link is joined, waited for and given up', async () => {
  await show('no space');
  await type('Join link', ' thinkpol://join/x ');
  await type('Name', 'phone-9');
  await press('Internet through the space');
  mockAgent.refusal = { code: 'bad_link' };
  await press('Join');
  expect(texts()).toContain('Not a whole join link');
  // Two taps are one joining.
  const { onPress } = control('Join').props;
  await settle(() => {
    onPress();
    onPress();
  });
  expect(mockAgent.calls).toHaveLength(2);
  expect(mockAgent.calls.at(-1)).toEqual([
    'Join',
    { link: 'thinkpol://join/x', name: 'phone-9', lan: true, tunnel: false },
  ]);
  expect(texts()).toEqual(expect.arrayContaining(['Waiting for approval', '417 702']));

  await press('Stop joining');
  expect(mockAgent.calls.at(-1)).toEqual(['StopJoin', {}]);
  expect(texts()).toContain('Join a space');
});

test('an opened link needs no field, and can be let go', async () => {
  jest.mocked(Linking.getInitialURL).mockResolvedValue('thinkpol://join/opened');
  await show('no space');
  expect(field('Join link')).toBeUndefined();
  await press('Cancel');
  expect(field('Join link')).toBeDefined();
  await settle(() => openLink({ url: 'thinkpol://join/again' }));
  await press('Join');
  expect(mockAgent.calls.at(-1)![1].link).toBe('thinkpol://join/again');
});

test('the member who doesn’t allow the VPN is not connected', async () => {
  mockPhone.askForVpn.mockResolvedValue(false);
  await show('disconnected');
  await press('Connect');
  expect(mockAgent.calls).toEqual([]);
  expect(PermissionsAndroid.requestMultiple).not.toHaveBeenCalled();
  expect(texts()).toContain('VPN not allowed');
  await settle(() => mockAgent.tell());
  expect(isChecked('Connect')).toBe(false);
});

test('joining asks for the local network with the notifications, and the space’s page not again', async () => {
  android(37);
  await show('no space');
  await type('Join link', 'thinkpol://join/x');
  await press('Join');
  await settle(() => mockAgent.play('connected'));
  await settle();
  expect(jest.mocked(PermissionsAndroid.requestMultiple).mock.calls).toEqual([[[NOTIFICATIONS, LOCAL_NETWORK]]]);
});

test('a space’s page asks for the local network once, and then has a row until it is allowed', async () => {
  android(37);
  await show('connected');
  expect(jest.mocked(PermissionsAndroid.requestMultiple).mock.calls).toEqual([[[LOCAL_NETWORK]]]);
  await settle(() => app.unmount());
  await show('connected');
  expect(PermissionsAndroid.requestMultiple).toHaveBeenCalledTimes(1);

  // Android asks once more, and after that no refusal opens its settings but the next tap.
  mockPhone.wasLocalNetworkRefusedOnce.mockResolvedValueOnce(true);
  jest.mocked(PermissionsAndroid.request).mockResolvedValue('never_ask_again');
  await press('Local network');
  expect(PermissionsAndroid.request).toHaveBeenCalledWith(LOCAL_NETWORK);
  expect(Linking.openSettings).not.toHaveBeenCalled();
  await press('Local network');
  expect(Linking.openSettings).toHaveBeenCalledTimes(1);

  await settle(() => appState('background'));
  jest.mocked(PermissionsAndroid.check).mockResolvedValue(true);
  await settle(() => appState('active'));
  expect(texts()).not.toContain('Local network');
  expect(mockAgent.calls).toEqual([['Refresh', {}]]);
});

test('links that failed are dialed when the window opens and the local network was allowed meanwhile', async () => {
  android(37);
  jest.mocked(PermissionsAndroid.check).mockResolvedValue(true);
  await show('no answer');
  expect(texts()).not.toContain('Local network');
  expect(mockAgent.calls).toEqual([['Refresh', {}]]);
});

test('before Android 17 nothing is asked for the local network, and no row shown', async () => {
  await show('connected');
  expect(PermissionsAndroid.requestMultiple).not.toHaveBeenCalled();
  expect(texts()).not.toContain('Local network');
});

test('the agent is followed only while the app is in front, and again once it is back', async () => {
  await show('waiting');
  expect(mockAgent.watched()).toEqual(['WatchStatus', 'WatchJoin']);
  await settle(() => appState('background'));
  expect(mockAgent.watched()).toEqual([]);
  await settle(() => appState('active'));
  expect(mockAgent.watched()).toEqual(['WatchStatus', 'WatchJoin']);
  expect(texts()).toContain('417 702');

  // A refusal had its turn when the app is opened again.
  mockAgent.refusal = { code: 'start_failed' };
  await press('Stop joining');
  expect(texts()).toContain('Can’t connect');
  await settle(() => appState('background'));
  await settle(() => appState('active'));
  expect(texts()).not.toContain('Can’t connect');
});

test.each([
  ['ends', () => mockAgent.stop()],
  ['falls silent', () => void (mockAgent.running = false)],
])('an agent that %s isn’t shown as connected for long', async (_, goes) => {
  await show('connected');
  await pass(60_000);
  expect(texts()).toContain('Internet through relay-home');
  await settle(goes);
  await pass(6_000);
  expect(texts()).toContain('Starting…');
  await pass(20_000);
  expect(texts()).toContain('Not running');
  mockAgent.running = true;
  await pass(1_100);
  expect(texts()).toContain('Internet through relay-home');
  expect(mockAgent.watched()).toEqual(['WatchStatus']);
});
