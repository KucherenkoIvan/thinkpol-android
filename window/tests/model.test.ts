// The cases are those beside the desktop app's model.rs, so that the two say the same.
import type * as api from '../src/gen/localapi_pb';
import type { Action, Controls, Look, Space } from '../src/model';
import { choiceText, Model, tapped } from '../src/model';
import type { Failure } from '../src/words';
import { clean, dateText, machineName } from '../src/words';
import { connected, SCENES, silent } from './standin';

const noSpace = () => SCENES['no space']!.status;

/** Milliseconds, seconds after some moment. */
const at = (seconds: number) => 1_000_000_000_000 + seconds * 1000;

function hearing(status: api.StatusJson): Model {
  const model = new Model(at(0));
  model.heard(status, at(0));
  return model;
}
const look = (status: api.StatusJson) => hearing(status).look(at(0));

function controls({ page }: Look): Controls {
  if (page.kind !== 'space') throw new Error(`no controls, but ${page.kind}`);
  return page.controls;
}

const refusal = (code: string, ...details: string[]): Failure => ({ code, details });
const mode = (picked: api.ModeJson): Action => ({
  method: 'SetMode',
  request: { mode: picked },
  shows: c => (c.lan = picked === 'MODE_LAN'),
});
const pick = (choice: api.TransportChoiceJson): Action => ({
  method: 'SetTransports',
  request: { nodeId: 'a1', choice },
  shows: c => (c.entryNodes[0]!.choice = choice),
  tries: choice.off ? undefined : 'a1',
});
const progress = (state: api.JoinStateJson): api.JoinProgressJson => ({ state, joinCode: '417 702' });

test.each([
  ['connected', 'open', 'Internet through relay-home'],
  ['disconnected', 'shut', 'Not connected'],
  ['connecting', 'busy', 'Connecting…'],
  ['no server answers', 'alarm', 'No server answers'],
  ['lan', 'open', 'LAN'],
  ['no space', 'shut', ''],
  ['reaching', 'wait', ''],
  ['waiting', 'wait', ''],
  ['approved', 'busy', ''],
  ['declined', 'shut', 'Declined'],
  ['used', 'shut', 'Another machine used the join link'],
  ['ended', 'shut', 'The join link has ended'],
  ['problems', 'open', 'Internet through relay-home'],
  ['exit node silent', 'alarm', 'The exit node doesn’t answer'],
  ['transports picked', 'open', 'Internet through relay-home'],
  ['device linked', 'open', 'Internet through relay-home'],
  ['no exit', 'open', 'LAN'],
  ['no exit in use', 'open', 'Connected'],
  ['retrying', 'alarm', 'Can’t connect'],
  ['removed', 'shut', 'Removed from the space'],
])('%s has its eye', (name, eye, says) => {
  const { status, join } = SCENES[name]!;
  const model = hearing(status);
  if (join) model.joining(join, at(0));
  expect(model.look(at(0))).toMatchObject({ eye, says });
});

test('a split tunnel the space can’t do is never open', () => {
  const problems = ['dns_not_protected', 'split_tunnel_unavailable'];
  const status = { ...connected(), health: { level: 'HEALTH_LEVEL_DEGRADED', problems } as const };
  expect(look(status)).toMatchObject({
    eye: 'alarm',
    says: 'The space can’t do this split tunnel',
    lines: ['DNS may go around the tunnel'],
  });
  expect(look({ ...status, mode: 'MODE_LAN' }).eye).toBe('open');
  // The choice was refused and kept: one line says it.
  const model = new Model(at(0));
  model.heard(status, at(0));
  model.failed(refusal('split_tunnel_unavailable'));
  expect(model.look(at(0)).failure).toBeUndefined();
});

test.each(['route_table_not_enforced', 'exit_node_no_handshake', 'something_new'])(
  'up but down for the agent (%s) is never open',
  problem => {
    const shown = look({ ...connected(), health: { level: 'HEALTH_LEVEL_DOWN', problems: [problem] } });
    expect(shown.eye).toBe('alarm');
    expect(shown.says).not.toMatch(/^Internet/);
    expect(shown.lines).toEqual([]);
  },
);

test('problems are said once, by their causes where there are any', () => {
  expect(look(SCENES.problems!.status).lines).toEqual([
    'Private DNS set by hand',
    'Split tunnel not in place',
    'A new one',
  ]);
  const health: api.HealthJson = { problems: ['neighbor_down', 'dns_no_upstream', 'dns_upstreams_stale'] };
  expect(look({ ...connected(), health }).lines).toEqual(['Some names may not resolve']);
});

test('a joined machine waits for the agent to start in the space', () => {
  const model = hearing(noSpace());
  model.joining(progress('JOIN_STATE_APPROVED'), at(0));
  model.away();
  expect(model.look(at(10))).toMatchObject({ eye: 'busy', title: 'Approved' });
  expect(model.look(at(30)).says).toBe('Not running');
});

test('an agent that is silent for a moment isn’t missed', () => {
  const model = new Model(at(0));
  expect(model.look(at(0)).says).toBe('Starting…');
  expect(model.look(at(20)).says).toBe('Not running');
  model.heard(connected(), at(30));
  expect(model.look(at(34)).says).toBe('Internet through relay-home');
  expect(model.look(at(35)).says).toBe('Starting…');
  expect(model.look(at(50)).says).toBe('Not running');
  // The time the app was closed isn't the agent's.
  model.opened(at(500));
  expect(model.look(at(504)).says).toBe('Internet through relay-home');
  expect(model.look(at(505)).says).toBe('Starting…');
});

test('a tunnel just up connects until a server had its time to answer', () => {
  let model = hearing({ ...connected(), connection: 'CONNECTION_STATE_STARTING' });
  model.heard(silent(), at(1));
  expect(model.look(at(1)).eye).toBe('busy');
  model.heard(silent(), at(12));
  expect(model.look(at(12)).eye).toBe('alarm');
  // One that was up when the app was opened, or answered before, had it.
  expect(look(silent()).eye).toBe('alarm');
  model = hearing(connected());
  model.heard(silent(), at(1));
  expect(model.look(at(1)).eye).toBe('alarm');
});

test('a tap shows until the agent says what became of it', () => {
  const model = hearing(connected());
  const lan = () => controls(model.look(at(2))).lan;
  let tap = model.begin(mode('MODE_LAN'));
  expect(lan()).toBe(true);
  // An older status in between doesn't flip it.
  model.heard(connected(), at(1));
  expect(lan()).toBe(true);

  model.refused(tap, refusal('start_failed', 'route_table'));
  expect(model.look(at(2)).failure).toBe('Can’t connect: route table');
  // Kept or not is for the next status to say.
  expect(lan()).toBe(true);
  model.heard(connected(), at(2));
  expect(lan()).toBe(false);
  expect(model.look(at(2)).failure).toBe('Can’t connect: route table');

  tap = model.begin(mode('MODE_LAN'));
  expect(model.look(at(2)).failure).toBeUndefined();
  model.done(tap, SCENES.lan!.status, at(3));
  expect(lan()).toBe(true);
});

test('links show how they do only while connected', () => {
  const links = (status: api.StatusJson) => controls(look(status)).entryNodes.map(node => node.link);
  const status = connected();
  status.dataPlane!.neighbors![1]!.up = false;
  expect(links(status)).toEqual([{ up: 'udp, 14 ms' }, 'down']);
  delete status.dataPlane!.neighbors![0]!.rtt;
  status.dataPlane!.neighbors!.pop();
  expect(links(status)).toEqual([{ up: 'udp' }, 'down']);
  expect(links({ ...status, connection: 'CONNECTION_STATE_STOPPED' })).toEqual(['off', 'off']);
});

test('a device shows only while there is an open link to it', () => {
  const devices = (status: api.StatusJson) => controls(look(status)).devices;
  const { status } = structuredClone(SCENES['device linked']!);
  expect(devices(status)).toEqual([{ name: 'old-laptop', link: 'p2p, 7 ms' }]);
  expect(devices(connected())).toEqual([]);
  expect(devices({ ...status, connection: 'CONNECTION_STATE_STOPPED' })).toEqual([]);
  status.dataPlane!.peers = [];
  expect(devices(status)).toEqual([{ name: 'c3', link: 'p2p, 7 ms' }]);
  status.dataPlane!.neighbors![1]!.up = false;
  expect(devices(status)).toEqual([]);
});

test('picked transports that don’t answer are said to once they had their time', () => {
  const status = connected();
  status.dataPlane!.neighbors![0]!.up = false;
  const model = hearing(connected());
  const link = (seconds: number) => controls(model.look(at(seconds))).entryNodes[0]!.link;

  let tap = model.begin(pick({ order: ['reality'] }));
  model.heard(status, at(1));
  expect(link(1)).toBe('off');
  model.done(tap, status, at(1));
  model.heard(status, at(9));
  expect(link(9)).toBe('off');
  model.heard(status, at(12));
  expect(link(12)).toBe('down');

  // A pick that was refused is not tried.
  tap = model.begin(pick({ order: ['udp'] }));
  model.refused(tap, refusal('unknown_transport'));
  model.heard(status, at(13));
  expect(link(13)).toBe('down');

  // Picked once more, it is tried once more.
  tap = model.begin(pick({ order: ['reality'] }));
  model.done(tap, status, at(20));
  expect(link(20)).toBe('off');
  model.heard(connected(), at(21));
  expect(link(21)).toEqual({ up: 'udp, 14 ms' });
});

test('a pick for the only server is connecting before it is no answer', () => {
  const model = hearing(connected());
  model.done(model.begin(pick({ order: ['udp'] })), silent(), at(1));
  expect(model.look(at(1)).says).toBe('Connecting…');
  model.heard(silent(), at(12));
  expect(model.look(at(12)).says).toBe('No server answers');
  // Nothing is on its way up after an Off.
  model.done(model.begin(pick({ off: true })), silent(), at(13));
  expect(model.look(at(13)).says).toBe('No server answers');
});

test('a server that is off has no line', () => {
  const { entryNodes } = controls(look(SCENES['transports picked']!.status));
  expect(entryNodes.map(node => choiceText(node.choice))).toEqual(['udp, reality', 'Off']);
  expect(entryNodes.map(node => node.link)).toEqual([{ up: 'udp, 14 ms' }, 'off']);
});

test.each<[api.TransportChoiceJson, string, api.TransportChoiceJson, string]>([
  [{}, 'udp', { order: ['udp'] }, 'Automatic'],
  [{ off: true }, 'udp', { order: ['udp'] }, 'Off'],
  [{ order: ['udp'] }, 'reality', { order: ['udp', 'reality'] }, 'udp'],
  [{ order: ['udp', 'reality'] }, 'udp', { order: ['reality'] }, 'udp, reality'],
  [{ order: ['udp'] }, 'udp', { off: true }, 'udp'],
])('a tap on a transport adds it at the end or takes it out: %j, %s', (before, transport, after, says) => {
  expect(choiceText(before)).toBe(says);
  expect(tapped(before, transport)).toEqual(after);
});

test('a link opens the form and the joining goes to its end', () => {
  const joining = SCENES.waiting!.status;
  const model = hearing(noSpace());
  const page = () => model.look(at(1)).page;
  expect(page()).toEqual({ kind: 'join', hasLink: false });
  model.linkOpened('thinkpol://join/x');
  expect(page()).toEqual({ kind: 'join', hasLink: true });
  expect(model.joins()).toBe(false);

  model.failed(refusal('bad_link'));
  expect(model.look(at(0)).failure).toBe('Not a whole join link');
  model.joining(progress('JOIN_STATE_CONNECTING'), at(0));
  expect(model.look(at(0)).failure).toBeUndefined();
  expect(model.joins()).toBe(true);
  model.heard(joining, at(1));
  model.joinMoved(progress('JOIN_STATE_WAITING'));
  expect(model.look(at(1))).toMatchObject({ title: 'Waiting for approval', page: { joinCode: '417 702' } });

  model.joinMoved(progress('JOIN_STATE_JOINED'));
  model.joinEnded();
  expect(model.joins()).toBe(false);
  // Until the status has the space.
  expect(model.look(at(1)).eye).toBe('busy');
  model.heard(connected(), at(2));
  expect(model.look(at(2)).says).toBe('Internet through relay-home');
});

test('an app opened again finds the joining that goes on', () => {
  const model = hearing(SCENES.waiting!.status);
  expect(model.look(at(0))).toMatchObject({ eye: 'wait', page: { kind: 'joining', joinCode: '' } });
  expect(model.joins()).toBe(true);
});

test('an opened link is joined whole', () => {
  const link = `thinkpol://join/${'x'.repeat(300)}`;
  const model = hearing(noSpace());
  expect(model.joinRequest({ link: 'typed', name: 'pixel' })).toEqual({ link: 'typed', name: 'pixel' });
  model.linkOpened(link);
  // The form has no field for it then.
  expect(model.joinRequest({ link: '', name: 'pixel' })).toEqual({ link, name: 'pixel' });
  // How an earlier joining ended isn't said over this one's form.
  model.joining(progress('JOIN_STATE_DECLINED'), at(0));
  model.linkOpened(link);
  expect(model.look(at(0)).says).toBe('');
});

test('an empty status is nothing to rely on', () => {
  expect(look({})).toMatchObject({ eye: 'shut', page: { kind: 'nothing' } });
});

test('a joining given up elsewhere is forgotten, but not while the agent is only away', () => {
  const model = hearing(noSpace());
  model.joining(progress('JOIN_STATE_WAITING'), at(0));
  model.joinEnded();
  expect(model.look(at(0)).eye).toBe('shut');

  model.joining(progress('JOIN_STATE_WAITING'), at(0));
  model.away();
  model.joinEnded();
  model.heard(noSpace(), at(2));
  expect(model.joins()).toBe(true);
});

test('a link opened in a space opens the form, and the space goes on until Join', () => {
  const model = hearing(connected());
  model.linkOpened('thinkpol://join/x');
  model.heard(connected(), at(1));
  expect(model.look(at(1))).toMatchObject({ says: '', spaces: [], page: { kind: 'join', hasLink: true } });
  model.failed(refusal('already_in_space'));
  expect(model.look(at(1))).toMatchObject({ failure: 'Already in this space', page: { kind: 'join' } });
  model.turned();
  expect(model.look(at(1)).page.kind).toBe('space');

  // The space it leaves for the joining may say something yet.
  model.linkOpened('thinkpol://join/x');
  model.joining(progress('JOIN_STATE_CONNECTING'), at(2));
  model.heard(connected(), at(3));
  expect(model.look(at(3))).toMatchObject({ eye: 'busy', title: 'Reaching the server…', page: { kind: 'nothing' } });
  expect(model.joins()).toBe(false);
  model.heard(SCENES.waiting!.status, at(4));
  expect(model.look(at(4)).page.kind).toBe('joining');
  expect(model.joins()).toBe(true);
});

test('spaces have names that can’t be mixed up', () => {
  const names = (...spaces: api.SpaceJson[]) => look({ ...noSpace(), spaces }).spaces.map(({ name }) => name);
  const [a, b] = ['aaaaaaaa11', 'bbbbbbbb22'];
  expect(names({ id: a, name: 'home' }, { id: b, name: 'office' })).toEqual(['home', 'office']);
  expect(names({ id: a, name: 'home' }, { id: b, name: 'ho\u200bme ' })).toEqual(['home (aaaaaaaa)', 'home (bbbbbbbb)']);
  expect(names({ id: a }, { id: b, unreadable: true })).toEqual(['No name (aaaaaaaa)', 'No name (bbbbbbbb)']);

  // The one on the main screen, and the one that Leave asks about.
  const spaces = [{ id: a, name: 'home' }, { id: b, name: 'home', active: true }];
  const shown = look({ ...connected(), spaceId: b, spaces });
  expect(shown.title).toBe('home (bbbbbbbb)');
  expect(controls(shown).space).toEqual({ id: b, name: 'home (bbbbbbbb)' });
});

test('a switch says where it goes until the agent is there', () => {
  const model = hearing(connected());
  const [home, office] = look(connected()).spaces as [Space, Space];
  const tap = model.begin(mode('MODE_LAN'));
  model.switches(office, at(1));
  model.away();
  // What the agent was asked before ends with it, which is no failure.
  model.refused(tap, refusal('not_running'));
  model.heard(connected(), at(2));
  const going = { eye: 'busy', title: 'office', says: 'Switching…', failure: undefined, page: { kind: 'nothing' } };
  expect(model.look(at(20))).toMatchObject(going);
  expect(model.look(at(21)).says).toBe('Not running');

  // Up at once there, no server has had its time to answer.
  const spaces = [{ id: home.id, name: 'home' }, { id: office.id, name: 'office', active: true }];
  const there = { ...silent(), spaceId: office.id, spaces };
  model.heard(there, at(3));
  expect(model.look(at(3))).toMatchObject({ title: 'office', says: 'Connecting…' });
  expect(controls(model.look(at(3))).lan).toBe(false);
  model.switchRefused(office, refusal('not_running'));
  expect(model.look(at(3)).failure).toBeUndefined();

  model.switches(home, at(20));
  model.switchRefused(home, refusal('space_unreadable'));
  model.heard(there, at(21));
  expect(model.look(at(21))).toMatchObject({ title: 'office', failure: 'The space can’t be read' });
  // An agent that stays where it was is believed in the end.
  model.switches(home, at(30));
  model.heard(there, at(50));
  expect(model.look(at(50)).title).toBe('office');
});

test('a link that waits gives way to a tap on a space', () => {
  const model = hearing({ ...noSpace(), spaces: connected().spaces });
  model.linkOpened('thinkpol://join/x');
  model.switches(model.look(at(0)).spaces[0]!, at(0));
  model.heard(connected(), at(1));
  expect(model.look(at(1)).page.kind).toBe('space');
});

test.each([
  [refusal('start_failed', 'route_table'), 'Can’t connect: route table'],
  [refusal('dns_not_protected', 'DNS set by hand on "Wi-Fi"'), 'DNS may go around the tunnel'],
  [refusal('split_tunnel_incomplete'), 'Split tunnel not in place'],
  [refusal('no_exit'), 'No exit offered'],
  [refusal('closed_off'), 'Closed off'],
  // One of a newer agent's.
  [refusal('out_of_tea'), 'Out of tea'],
  [refusal('out_of_tea', 'coffee'), 'Out of tea: coffee'],
])('a refusal reads by its code and details: %j', (failure, says) => {
  const model = hearing(connected());
  model.failed(failure);
  expect(model.look(at(0)).failure).toBe(says);
});

test('strings lose what could disguise them', () => {
  expect(clean('a\u001b[31mb\u202ec\nd\u0085\u200b')).toBe('a[31mbcd');
  expect(clean('x'.repeat(1000))).toHaveLength(100);
});

test('a machine’s name is one a space takes', () => {
  expect(machineName('Olya’s Pixel 9 (2)')).toBe('olyas-pixel-9-2');
  expect(machineName('  Оля  ')).toBe('');
  expect(machineName(`${'a'.repeat(62)}-b`)).toBe('a'.repeat(62));
});

test('a date is short', () => {
  expect(dateText(new Date(2027, 0, 3, 1, 40))).toBe('Jan 3 at 01:40');
});
