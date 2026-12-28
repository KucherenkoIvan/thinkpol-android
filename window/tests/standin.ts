import type * as api from '../src/gen/localapi_pb';

type Event = { id: string; message?: string; error?: string };
type Neighbor = api.NeighborJson;

const neighbor = (nodeId: string, transport: string, rtt: string): Neighbor => ({
  nodeId,
  state: 'NEIGHBOR_STATE_UP',
  rtt,
  links: [{ transport, active: true, up: true }],
});
const entryNode = (nodeId: string, name: string, fallbackOnly: boolean): api.EntryNodeJson => ({
  nodeId,
  name,
  transports: [{ transport: 'reality' }, { transport: 'udp', fallbackOnly }],
});

export const connected = (): api.StatusJson => ({
  connection: 'CONNECTION_STATE_RUNNING',
  spaceId: 'aaaaaaaa11',
  spaceName: 'home',
  spaces: [
    { id: 'aaaaaaaa11', name: 'home', mode: 'MODE_TUNNEL', active: true },
    { id: 'bbbbbbbb22', name: 'office', mode: 'MODE_LAN' },
  ],
  mode: 'MODE_TUNNEL',
  splitTunnel: 'space',
  exits: [{ name: 'relay-home' }, { name: 'relay-2' }],
  exit: 'relay-home',
  addressRules: [{ prefix: '203.0.113.0/24', action: 'ADDRESS_ACTION_DIRECT' }],
  entryNodes: [entryNode('a1', 'relay-home', false), entryNode('b2', 'relay-2', true)],
  reach: { entryNodes: 2, entryNodesUp: 2 },
  dataPlane: { neighbors: [neighbor('a1', 'udp', '0.014s'), neighbor('b2', 'reality', '0.048s')] },
});

const down = (...problems: string[]): api.HealthJson => ({ level: 'HEALTH_LEVEL_DOWN', problems });
const noSpace = (problem: string): api.StatusJson => ({
  mode: 'MODE_TUNNEL',
  connection: 'CONNECTION_STATE_STOPPED',
  health: down(problem),
});

export const silent = (): api.StatusJson => ({
  ...connected(),
  health: down('no_link_up'),
  reach: { entryNodes: 2 },
  dataPlane: { neighbors: connected().dataPlane!.neighbors!.map(n => ({ ...n, state: 'NEIGHBOR_STATE_DOWN' as const })) },
});

/** The screen has been off for a while: no link sends, and nothing is wrong. */
export const resting = (): api.StatusJson => ({
  ...connected(),
  dataPlane: { neighbors: connected().dataPlane!.neighbors!.map(n => ({ ...n, state: 'NEIGHBOR_STATE_SUSPENDED' as const })) },
});

/** An entry node with a link in each state but up. */
export const links = (): api.StatusJson => {
  const states: Record<string, api.NeighborStateJson> = {
    'one that rests': 'NEIGHBOR_STATE_SUSPENDED',
    'one being dialed': 'NEIGHBOR_STATE_CONNECTING',
    'one never used': 'NEIGHBOR_STATE_NEVER_USED',
    'one that failed': 'NEIGHBOR_STATE_DOWN',
  };
  return {
    ...connected(),
    entryNodes: Object.keys(states).map(name => entryNode(name, name, false)),
    dataPlane: { neighbors: Object.entries(states).map(([nodeId, state]) => ({ nodeId, state })) },
  };
};

type Scene = { status: api.StatusJson; join?: api.JoinProgressJson };
const joining = (state: api.JoinStateJson, problem = 'joining'): Scene => ({
  status: noSpace(problem),
  join: { state, joinCode: '417 702', until: '2027-01-03T01:40:00Z' },
});

/** Each state the agent can be in. */
export const SCENES: Record<string, Scene> = {
  connected: { status: connected() },
  disconnected: { status: { ...connected(), connection: 'CONNECTION_STATE_STOPPED' } },
  connecting: { status: { ...connected(), connection: 'CONNECTION_STATE_STARTING' } },
  'no server answers': { status: silent() },
  'at rest': { status: resting() },
  links: { status: links() },
  lan: { status: { ...connected(), mode: 'MODE_LAN', exit: '' } },
  'no space': { status: noSpace('no_space') },
  reaching: { ...joining('JOIN_STATE_CONNECTING'), join: { state: 'JOIN_STATE_CONNECTING' } },
  waiting: joining('JOIN_STATE_WAITING'),
  approved: joining('JOIN_STATE_APPROVED'),
  declined: joining('JOIN_STATE_DECLINED'),
  used: joining('JOIN_STATE_USED'),
  ended: joining('JOIN_STATE_ENDED'),
  problems: {
    status: {
      ...connected(),
      health: {
        level: 'HEALTH_LEVEL_DEGRADED',
        problems: ['dns_not_protected', 'split_tunnel_incomplete', 'a_new_one'],
        dnsCauses: ['Private DNS set by hand'],
      },
    },
  },
  'exit node silent': { status: { ...connected(), health: down('exit_node_no_handshake') } },
  'transports picked': {
    status: {
      ...connected(),
      entryNodes: [
        { ...entryNode('a1', 'relay-home', false), choice: { order: ['udp', 'reality'] } },
        { ...entryNode('b2', 'relay-2', true), choice: { off: true } },
      ],
    },
  },
  'device linked': {
    status: {
      ...connected(),
      dataPlane: {
        neighbors: [neighbor('a1', 'udp', '0.014s'), neighbor('c3', 'p2p', '0.007s')],
        peers: [{ nodeId: 'c3', name: 'old-laptop' }],
      },
    },
  },
  'no exit': { status: { ...connected(), mode: 'MODE_LAN', exits: [], exit: '' } },
  'no exit in use': { status: { ...connected(), exit: '' } },
  retrying: { status: { ...connected(), connection: 'CONNECTION_STATE_RETRYING', health: down('retrying') } },
  removed: { status: { ...connected(), connection: 'CONNECTION_STATE_REMOVED', health: down('removed_from_space') } },
};

/** Plays the agent behind NativeAgent: answers calls, keeps what was set, and streams it. */
export class Standin {
  status: api.StatusJson = {};
  join?: api.JoinProgressJson;
  /** Away, it neither answers nor ends anything. */
  running = true;
  /** The next call is refused with this. */
  refusal?: { code: string; userInfo?: Record<string, string> };
  /** How long a refresh takes. */
  refreshesIn = 0;
  calls: [string, any][] = [];
  private streams = new Map<string, string>();
  private listeners = new Set<(event: Event) => void>();
  private lastId = 0;

  play(scene: string) {
    const { status, join } = SCENES[scene]!;
    Object.assign(this, { status: structuredClone(status), join });
    this.tell();
  }

  /** Sends every stream what it is about. */
  tell() {
    for (const [id, method] of this.streams) this.send(id, method);
  }

  /** The agent ends, and its streams with it. */
  stop() {
    this.running = false;
    for (const id of this.streams.keys()) this.emit({ id, error: 'not_running' });
    this.streams.clear();
  }

  watched(): string[] {
    return [...this.streams.values()];
  }

  onMessage = (listener: (event: Event) => void) => {
    this.listeners.add(listener);
    return { remove: () => void this.listeners.delete(listener) };
  };

  watch = async (method: string): Promise<string> => {
    const id = String(++this.lastId);
    this.streams.set(id, method);
    const say = () => {
      if (!this.streams.has(id)) return;
      if (this.running) this.send(id, method);
      if (method === 'WatchStatus') setTimeout(say, 1_000);
    };
    setTimeout(say);
    return id;
  };

  unwatch = (id: string) => void this.streams.delete(id);

  call = async (method: string, request: string): Promise<string> => {
    const asked = JSON.parse(request);
    this.calls.push([method, asked]);
    const { refusal } = this;
    this.refusal = undefined;
    if (!this.running) throw { code: 'not_running' };
    if (refusal) throw refusal;
    if (method === 'Refresh') await new Promise<void>(done => setTimeout(done, this.refreshesIn));
    if (method === 'ActivateSpace') {
      this.restart(() => this.goTo(asked.spaceId));
      return '{}';
    }
    if (method === 'Join') {
      const { spaces, spaceId } = this.status;
      const waits = () => {
        this.play('waiting');
        this.status.spaces = spaces?.map(space => ({ ...space, active: false }));
      };
      if (spaceId) this.restart(waits);
      else waits();
      return JSON.stringify({ progress: SCENES.waiting!.join });
    }
    if (method === 'StopJoin') {
      this.play('no space');
      return '{}';
    }
    if (method === 'Leave' && asked.spaceId !== this.status.spaceId) {
      this.status.spaces = this.status.spaces!.filter(({ id }) => id !== asked.spaceId);
      this.tell();
      return '{}';
    }
    if (method === 'Leave') {
      // One more status of the space, then the agent is away until it is started again.
      setTimeout(() => {
        this.tell();
        this.stop();
      }, 5);
      return '{}';
    }
    this.set(method, asked);
    return JSON.stringify({ status: this.status });
  };

  /** One more status from before, then it is away for longer than an agent may be silent unnoticed. */
  private restart(goesOn: () => void) {
    setTimeout(() => {
      this.tell();
      this.stop();
    }, 5);
    setTimeout(() => {
      goesOn();
      this.running = true;
    }, 7_000);
  }

  private goTo(id: string) {
    const spaces = this.status.spaces!.map(space => ({ ...space, active: space.id === id }));
    const { name, mode } = spaces.find(({ active }) => active)!;
    this.join = undefined;
    this.status = { ...connected(), spaces, spaceId: id, spaceName: name, mode };
  }

  private set(method: string, asked: any) {
    const { status } = this;
    if (method === 'Connect') status.connection = 'CONNECTION_STATE_RUNNING';
    if (method === 'Disconnect') status.connection = 'CONNECTION_STATE_STOPPED';
    if (method === 'SetMode') status.mode = asked.mode;
    if (method === 'SetExit') status.exit = asked.exit;
    if (method === 'SetSplitTunnel') status.splitTunnel = asked.splitTunnel;
    if (method === 'SetApps') Object.assign(status, { apps: asked.apps, sources: { apps: 'member' } });
    if (method === 'SetConnectOnBoot') status.connectOnBoot = asked.on;
    if (method === 'SetAddressRules') status.addressRules = asked.rules;
    if (method === 'SetTransports') status.entryNodes!.find(n => n.nodeId === asked.nodeId)!.choice = asked.choice;
  }

  private send(id: string, method: string) {
    if (method === 'WatchJoin' && !this.join) {
      this.streams.delete(id);
      return this.emit({ id, error: 'not_joining' });
    }
    const message = method === 'WatchJoin' ? { progress: this.join } : { status: this.status };
    this.emit({ id, message: JSON.stringify(message) });
  }

  private emit(event: Event) {
    this.listeners.forEach(listener => listener(event));
  }
}
