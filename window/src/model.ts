import type * as api from './gen/localapi_pb';
import type { Failure } from './words';
import { failureText, problemText } from './words';

/** A tunnel just up, or transports just picked, have this long until a missing answer counts. */
const FIRST_ANSWER = 10_000;
/** An agent that starts again is back before the member has to know. One that runs says something every second. */
const UNNOTICED = 5_000;
/** The agent's way up: at the app's opening, and from the end of a joining to its start as a member's. */
const START = 20_000;

/** A call that changes something and is answered with the new status. */
export type Action = {
  method: string;
  request: object;
  /** What it makes of the controls, shown until it is answered. */
  shows: (controls: Controls) => void;
  /** The entry node whose transports it picks. */
  tries?: string;
};

export type Eye = 'open' | 'busy' | 'alarm' | 'wait' | 'shut';

export type Look = {
  eye: Eye;
  title: string;
  says: string;
  /** Why the last action was refused. */
  failure?: string;
  /** The problems. */
  lines: string[];
  page:
    | { kind: 'nothing' }
    | { kind: 'join'; hasLink: boolean }
    | { kind: 'joining'; joinCode: string; until?: string }
    | { kind: 'space'; controls: Controls };
};

export type Controls = {
  space: string;
  /** Meant to be up, whether or not it is. */
  on: boolean;
  lan: boolean;
  exits: string[];
  exit: string;
  splitTunnel: string;
  rules: api.AddressRuleJson[];
  /** The only ones that use the tunnel, by package name; none is every app. */
  apps: string[];
  /** The space’s, until the member picks. */
  areAppsOfSpace: boolean;
  connectOnBoot: boolean;
  entryNodes: EntryNode[];
  /** Other devices with an open link to this one. */
  devices: { name: string; link: string }[];
};

export type EntryNode = {
  nodeId: string;
  name: string;
  transports: api.EntryNodeTransportJson[];
  choice: api.TransportChoiceJson;
  /** Off: there is none to speak of, being not connected, turned off or just picked. */
  link: 'off' | 'down' | 'rest' | { up: string };
};

export function choiceText({ off, order = [] }: api.TransportChoiceJson): string {
  if (off) return 'Off';
  return order.length === 0 ? 'Automatic' : order.join(', ');
}

/** The choice after a tap on a transport: in at the end, or out. None left is off. */
export function tapped({ order = [] }: api.TransportChoiceJson, transport: string): api.TransportChoiceJson {
  const left = order.filter(t => t !== transport);
  if (left.length === order.length) left.push(transport);
  return left.length === 0 ? { off: true } : { order: left };
}

type Pending = { action: Action; answered: boolean };

/** What the window knows, from what the agent answers and what was tapped. */
export class Model {
  private status?: api.StatusJson;
  private silentSince: number;
  /** Its stream has ended, and the next one has said nothing yet. */
  private isAway = true;
  /** What was tapped, until the first status after its answer: the agent may have kept what it refused. */
  private pending: Pending[] = [];
  private failure?: string;
  /** The entry nodes whose transports were just picked, and when. */
  private picks: { nodeId: string; since: number }[] = [];
  private upSince?: number;
  private firstAnswerDue = false;
  /** A link that was opened and waits for the form. */
  private link?: string;
  private join?: api.JoinProgressJson;
  /** Until the agent says that it is in none: it may still say the space it has just left. */
  private hasLeft = false;

  constructor(now: number) {
    this.silentSince = now;
  }

  heard(status: api.StatusJson, now: number) {
    if (this.hasLeft && inSpace(status)) return;
    this.hasLeft = false;
    this.pending = this.pending.filter(({ answered }) => !answered);
    this.picks = this.picks.filter(({ since }) => !lasted(since, now, FIRST_ANSWER));
    const wasUp = !this.status || isRunning(this.status);
    if (!isRunning(status)) this.upSince = undefined;
    else if (!wasUp) this.upSince = now;
    this.firstAnswerDue =
      this.picks.length > 0 || (this.upSince !== undefined && !lasted(this.upSince, now, FIRST_ANSWER));
    this.silentSince = now;
    this.isAway = false;
    this.status = status;
    if (inSpace(status)) {
      this.join = undefined;
      this.refuseLink();
    }
  }

  /** The agent is away for a moment then, which is a start as any other. */
  left(now: number) {
    this.hasLeft = true;
    this.status = this.failure = undefined;
    this.pending = [];
    this.silentSince = now;
  }

  away() {
    this.isAway = true;
  }

  /** The app is in front again: the time it wasn't is no silence. */
  opened(now: number) {
    this.silentSince = now;
  }

  begin(action: Action): Pending {
    const pending = { action, answered: false };
    this.failure = undefined;
    this.pending.push(pending);
    return pending;
  }

  done(pending: Pending, status: api.StatusJson, now: number) {
    pending.answered = true;
    const nodeId = pending.action.tries;
    if (nodeId) this.picks.push({ nodeId, since: now });
    this.heard(status, now);
  }

  refused(pending: Pending, failure: Failure) {
    pending.answered = true;
    this.failed(failure);
  }

  failed(failure: Failure) {
    this.failure = failureText(failure);
  }

  linkOpened(link: string) {
    this.failure = undefined;
    this.link = link;
    if (this.status && inSpace(this.status)) this.refuseLink();
  }

  turned() {
    this.forgetFailure();
    this.link = undefined;
  }

  forgetFailure() {
    this.failure = undefined;
  }

  private refuseLink() {
    if (this.link !== undefined) this.failed({ code: 'already_in_space', details: [] });
    this.link = undefined;
  }

  /** The form's request with the opened link, which the form doesn't show. */
  joinRequest(form: api.JoinRequestJson): api.JoinRequestJson {
    return { ...form, link: this.link ?? form.link };
  }

  /** The agent took the link. */
  joining(progress: api.JoinProgressJson) {
    this.link = this.failure = undefined;
    this.join = progress;
  }

  /** Nothing: it was stopped. */
  joinMoved(progress?: api.JoinProgressJson) {
    this.join = progress;
  }

  /** A joining that neither came to an end nor goes on was given up. */
  joinEnded() {
    const goesOn = this.isAway || (this.status && hasProblem(this.status, 'joining'));
    if (!goesOn && goes(this.join)) this.join = undefined;
  }

  /** Whether there is a joining to follow. */
  joins(): boolean {
    if (!this.status || this.isAway) return false;
    return goes(this.join) || (!this.join && hasProblem(this.status, 'joining'));
  }

  look(now: number): Look {
    const silentFor = now - this.silentSince;
    const joined = this.join?.state === 'JOIN_STATE_APPROVED' || this.join?.state === 'JOIN_STATE_JOINED';
    if (!this.status || silentFor >= (joined ? START : UNNOTICED)) {
      const starting = silentFor < START;
      return this.nothing(starting ? 'busy' : 'shut', starting ? 'Starting…' : 'Not running');
    }
    if (!isMember(this.status)) return this.nothing('shut', 'Unknown state');
    return inSpace(this.status) ? this.inside(this.status) : this.outside(this.status);
  }

  private nothing(eye: Eye, says: string): Look {
    return { eye, title: 'thinkpol', says, failure: this.failure, lines: [], page: { kind: 'nothing' } };
  }

  private outside(status: api.StatusJson): Look {
    const unheard = hasProblem(status, 'joining') ? 'JOIN_STATE_CONNECTING' : 'JOIN_STATE_UNSPECIFIED';
    const { eye, title, says = '' } = JOIN_LOOKS[this.join?.state ?? unheard];
    const { joinCode = '', until } = this.join ?? {};
    const hasLink = this.link !== undefined;
    const form = hasLink || eye === 'shut';
    return {
      eye,
      title,
      // Not one joining's end over another's form.
      says: hasLink ? '' : says,
      failure: this.failure,
      lines: [],
      page: form ? { kind: 'join', hasLink } : { kind: 'joining', joinCode, until },
    };
  }

  private inside(status: api.StatusJson): Look {
    const lan = status.mode === 'MODE_LAN';
    const { eye, says } = this.connection(status, lan);
    const lines = problems(status).filter(line => line !== says && line !== this.failure);
    const showsLinks = isRunning(status) && (eye === 'open' || eye === 'alarm');
    return {
      eye,
      title: status.spaceName || 'thinkpol',
      says,
      failure: this.failure === says ? undefined : this.failure,
      lines: [...new Set(lines)],
      page: { kind: 'space', controls: this.controls(status, lan, showsLinks) },
    };
  }

  private connection(status: api.StatusJson, lan: boolean): { eye: Eye; says: string } {
    const connecting = { eye: 'busy', says: 'Connecting…' } as const;
    const asked = this.pending.some(({ action }) => action.method === 'Connect');
    switch (status.connection) {
      case 'CONNECTION_STATE_STOPPED':
        return asked ? connecting : { eye: 'shut', says: 'Not connected' };
      case 'CONNECTION_STATE_REMOVED':
        return asked ? connecting : { eye: 'shut', says: 'Removed from the space' };
      case 'CONNECTION_STATE_STARTING':
        return connecting;
      case 'CONNECTION_STATE_RETRYING':
        return { eye: 'alarm', says: 'Can’t connect' };
      case 'CONNECTION_STATE_RUNNING':
        break;
      default:
        return { eye: 'shut', says: 'Unknown state' };
    }
    const down = status.health?.level === 'HEALTH_LEVEL_DOWN';
    // Without its split tunnel nothing gets out, which is only degraded to the agent.
    const blocks = (problem: string) => down || (problem === 'split_tunnel_unavailable' && !lan);
    const worst = status.health?.problems?.find(blocks);
    if (this.firstAnswerDue && (isSilent(status) || worst)) return connecting;
    if (isSilent(status)) return { eye: 'alarm', says: 'No server answers' };
    if (worst) return { eye: 'alarm', says: problemText(worst) };
    if (lan) return { eye: 'open', says: 'LAN' };
    return { eye: 'open', says: status.exit ? `Internet through ${status.exit}` : 'Connected' };
  }

  private controls(status: api.StatusJson, lan: boolean, showsLinks: boolean): Controls {
    const controls: Controls = {
      space: status.spaceName || 'the space',
      on: status.connection !== 'CONNECTION_STATE_STOPPED',
      lan,
      exits: (status.exits ?? []).map(exit => exit.name ?? ''),
      exit: status.exit ?? '',
      splitTunnel: status.splitTunnel ?? '',
      rules: status.addressRules ?? [],
      apps: status.apps ?? [],
      areAppsOfSpace: status.sources?.apps === 'space',
      connectOnBoot: status.connectOnBoot ?? false,
      entryNodes: (status.entryNodes ?? []).map(node => this.entryNode(status, node, showsLinks)),
      devices: showsLinks ? devices(status) : [],
    };
    // What was tapped stands until it is answered.
    this.pending.forEach(({ action }) => action.shows(controls));
    return controls;
  }

  private entryNode(status: api.StatusJson, node: api.EntryNodeJson, showsLink: boolean): EntryNode {
    const { nodeId = '', name, transports = [], choice = {} } = node;
    const neighbor = status.dataPlane?.neighbors?.find(n => n.nodeId === nodeId);
    // The link over what was just picked may still be on its way up.
    const triesPick =
      this.picks.some(pick => pick.nodeId === nodeId) || this.pending.some(({ action }) => action.tries === nodeId);
    let link: EntryNode['link'] = 'down';
    if (!showsLink || choice.off) link = 'off';
    else if (neighbor?.up) link = { up: linkText(neighbor) };
    else if (neighbor?.suspended) link = 'rest';
    else if (triesPick) link = 'off';
    return { nodeId, name: name || nodeId, transports, choice, link };
  }
}

type JoinLook = { eye: Eye; title: string; says?: string };
const IN_NO_SPACE: JoinLook = { eye: 'shut', title: 'In no space' };
const JOIN_LOOKS: Record<api.JoinStateJson, JoinLook> = {
  JOIN_STATE_UNSPECIFIED: IN_NO_SPACE,
  JOIN_STATE_CONNECTING: { eye: 'wait', title: 'Reaching the server…' },
  JOIN_STATE_WAITING: { eye: 'wait', title: 'Waiting for approval' },
  JOIN_STATE_APPROVED: { eye: 'busy', title: 'Approved' },
  JOIN_STATE_JOINED: { eye: 'busy', title: 'Approved' },
  JOIN_STATE_USED: { ...IN_NO_SPACE, says: 'Another machine used the join link' },
  JOIN_STATE_DECLINED: { ...IN_NO_SPACE, says: 'Declined' },
  JOIN_STATE_ENDED: { ...IN_NO_SPACE, says: 'The join link has ended' },
};

function devices(status: api.StatusJson): Controls['devices'] {
  const { neighbors = [], peers = [] } = status.dataPlane ?? {};
  const isEntryNode = (id?: string) => status.entryNodes?.some(node => node.nodeId === id);
  return neighbors
    .filter(n => n.up && !isEntryNode(n.nodeId))
    .map(n => ({
      name: peers.find(peer => peer.nodeId === n.nodeId)?.name || n.nodeId || '',
      link: linkText(n),
    }));
}

/** The transport and the delay, as far as they are known. */
function linkText({ links = [], rtt }: api.NeighborJson): string {
  const transport = links.find(link => link.active)?.transport;
  // A duration comes as `0.014s`.
  const ms = rtt ? parseFloat(rtt) * 1000 : 0;
  return [transport, ms > 0 && `${Math.max(1, Math.trunc(ms))} ms`].filter(Boolean).join(', ');
}

const SHOWN_ELSEWHERE = ['stopped', 'starting', 'retrying', 'removed_from_space', 'no_link_up', 'neighbor_down'];

/** The problems worth a line: those the rest of the look doesn't show. */
function problems({ health }: api.StatusJson): string[] {
  const { problems: codes = [], dnsCauses = [] } = health ?? {};
  const shown = codes.filter(code => !SHOWN_ELSEWHERE.includes(code));
  return shown.flatMap(code => {
    if (code === 'dns_not_protected' && dnsCauses.length > 0) return dnsCauses;
    return [problemText(code)];
  });
}

function lasted(since: number, now: number, long: number): boolean {
  // A clock set back would otherwise put it off for as long.
  return now < since || now - since >= long;
}

/** Whether there is a joining on its way. */
function goes(join?: api.JoinProgressJson): boolean {
  const { eye } = JOIN_LOOKS[join?.state ?? 'JOIN_STATE_UNSPECIFIED'];
  return eye === 'wait' || join?.state === 'JOIN_STATE_APPROVED';
}

function isRunning(status: api.StatusJson): boolean {
  return status.connection === 'CONNECTION_STATE_RUNNING';
}

function hasProblem(status: api.StatusJson, code: string): boolean {
  return status.health?.problems?.includes(code) ?? false;
}

function isMember(status: api.StatusJson): boolean {
  return status.mode !== undefined && status.mode !== 'MODE_UNSPECIFIED';
}

function inSpace(status: api.StatusJson): boolean {
  return isMember(status) && !hasProblem(status, 'no_space') && !hasProblem(status, 'joining');
}

function isSilent(status: api.StatusJson): boolean {
  const { entryNodes = 0, entryNodesUp = 0 } = status.reach ?? {};
  return hasProblem(status, 'no_link_up') || (entryNodes > 0 && entryNodesUp === 0);
}
