import type * as api from './gen/localapi_pb';
import type { Failure } from './words';
import { clean, failureText, problemText } from './words';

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
  /** It picks transports, which are dialed then. */
  dials?: boolean;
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
  /** Those this phone is in. */
  spaces: Space[];
  page:
    | { kind: 'nothing' }
    | { kind: 'join'; hasLink: boolean }
    | { kind: 'joining'; joinCode: string; until?: string }
    | { kind: 'space'; controls: Controls };
};

export type Space = {
  id: string;
  /** Unlike every other’s. */
  name: string;
  /** Empty where its files don’t read: it can only be left. */
  mode: string;
  active: boolean;
};

export type Controls = {
  space: { id: string; name: string };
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
  /** Android’s, to reach machines in the local network. */
  hasLocalNetworkPermission: boolean;
  entryNodes: EntryNode[];
  /** Other devices with an open link to this one. */
  devices: { name: string; link: string }[];
};

export type EntryNode = {
  nodeId: string;
  name: string;
  transports: api.EntryNodeTransportJson[];
  choice: api.TransportChoiceJson;
  /** Off: there is none to speak of, being not connected or turned off. */
  link: 'off' | 'down' | 'connecting' | 'unused' | 'rest' | { up: string };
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

/** What the agent shows, being away for a moment to go on in another space or in none. */
type Move = { title: string; says: string; isOver: (status: api.StatusJson) => boolean };

/** What the window knows, from what the agent answers and what was tapped. */
export class Model {
  private status?: api.StatusJson;
  private silentSince: number;
  /** Its stream has ended, and the next one has said nothing yet. */
  private isAway = true;
  /** What was tapped, until the first status after its answer: the agent may have kept what it refused. */
  private pending: Pending[] = [];
  private failure?: string;
  /** When transports were last picked. */
  private picked?: number;
  private upSince?: number;
  private firstAnswerDue = false;
  /** A link that was opened and waits for the form. */
  private link?: string;
  private join?: api.JoinProgressJson;
  hasLocalNetworkPermission = true;
  /** Until the agent says it is there: it may still say the space it goes from. */
  private move?: Move;

  constructor(now: number) {
    this.silentSince = now;
  }

  heard(status: api.StatusJson, now: number) {
    if (this.move && !this.move.isOver(status) && !lasted(this.silentSince, now, START)) return;
    this.move = undefined;
    // What was tapped, or refused, was the other space's.
    const moved = this.status !== undefined && this.status.spaceId !== status.spaceId;
    if (moved) this.failure = undefined;
    this.pending = this.pending.filter(({ answered }) => !answered && !moved);
    if (moved) this.picked = undefined;
    const wasUp = !this.status || (isRunning(this.status) && !moved);
    if (!isRunning(status)) this.upSince = undefined;
    else if (!wasUp) this.upSince = now;
    this.firstAnswerDue = [this.picked, this.upSince].some(
      since => since !== undefined && !lasted(since, now, FIRST_ANSWER),
    );
    this.silentSince = now;
    this.isAway = false;
    this.status = status;
    if (inSpace(status)) this.join = undefined;
  }

  private moves(move: Move, now: number) {
    this.move = move;
    this.failure = undefined;
    this.silentSince = now;
  }

  /** Nothing else changes for a space that isn’t the active one. */
  left(id: string, now: number) {
    if (this.status?.spaceId !== id) return;
    this.moves({ title: 'thinkpol', says: 'Starting…', isOver: status => status.spaceId !== id }, now);
  }

  switches({ id, name }: Space, now: number) {
    this.link = undefined;
    this.moves({ title: name, says: 'Switching…', isOver: status => status.spaceId === id }, now);
  }

  /** It goes on where it was, unless it is there already. */
  switchRefused({ id }: Space, failure: Failure) {
    if (this.status?.spaceId === id) return;
    this.move = undefined;
    this.failed(failure);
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
    if (pending.action.dials) this.picked = now;
    this.heard(status, now);
  }

  refused(pending: Pending, failure: Failure) {
    pending.answered = true;
    this.failed(failure);
  }

  failed(failure: Failure) {
    // The agent ends for it, and what else it was asked with it.
    if (this.move) return;
    this.failure = failureText(failure);
  }

  linkOpened(link: string) {
    this.failure = undefined;
    this.link = link;
  }

  turned() {
    this.forgetFailure();
    this.link = undefined;
  }

  forgetFailure() {
    this.failure = undefined;
  }

  /** The space of a join link that was refused because the phone is in it. */
  isIn({ code, details }: Failure): Space | undefined {
    return code === 'already_in_space' ? spacesOf(this.status ?? {}).find(({ id }) => details.includes(id)) : undefined;
  }

  /** The request with what the member chose for the phone, which leaving a space may forget. */
  rejoinRequest(request: api.JoinRequestJson): api.JoinRequestJson {
    const { sources, connectOnBoot = false } = this.status ?? {};
    return sources?.connect_on_boot === 'member' ? { ...request, connectOnBoot } : request;
  }

  /** On its way to another space or to none. */
  isMoving(): boolean {
    return this.move !== undefined;
  }

  /** The form's request with the opened link, which the form doesn't show. */
  joinRequest(form: api.JoinRequestJson): api.JoinRequestJson {
    return { ...form, link: this.link ?? form.link };
  }

  /** The agent took the link, and leaves the space it was in. */
  joining(progress: api.JoinProgressJson, now: number) {
    this.link = this.failure = undefined;
    this.join = progress;
    if (!this.status || !inSpace(this.status)) return;
    const { spaceId } = this.status;
    this.moves({ title: 'Reaching the space…', says: '', isOver: status => status.spaceId !== spaceId }, now);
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
    if (!this.status || this.isAway || this.move) return false;
    return goes(this.join) || (!this.join && hasProblem(this.status, 'joining'));
  }

  look(now: number): Look {
    const silentFor = now - this.silentSince;
    if (this.move && silentFor < START) return this.nothing('busy', this.move.says, this.move.title);
    const joined = this.join?.state === 'JOIN_STATE_APPROVED' || this.join?.state === 'JOIN_STATE_JOINED';
    if (!this.status || silentFor >= (joined ? START : UNNOTICED)) {
      const starting = silentFor < START;
      return this.nothing(starting ? 'busy' : 'shut', starting ? 'Starting…' : 'Not running');
    }
    if (!isMember(this.status)) return this.nothing('shut', 'Unknown state');
    if (!inSpace(this.status)) return this.outside(this.status);
    // Nothing happens to the space until Join.
    if (this.link !== undefined) return { ...this.nothing('shut', ''), page: { kind: 'join', hasLink: true } };
    return this.inside(this.status);
  }

  private nothing(eye: Eye, says: string, title = 'thinkpol'): Look {
    return { eye, title, says, failure: this.failure, lines: [], spaces: [], page: { kind: 'nothing' } };
  }

  private outside(status: api.StatusJson): Look {
    const unheard = hasProblem(status, 'joining') ? 'JOIN_STATE_CONNECTING' : 'JOIN_STATE_UNSPECIFIED';
    const { eye, title, says = '' } = JOIN_LOOKS[this.join?.state ?? unheard];
    const { joinCode = '', until, failure = 'JOIN_FAILURE_UNSPECIFIED' } = this.join ?? {};
    const hasLink = this.link !== undefined;
    const form = hasLink || eye === 'shut';
    return {
      eye,
      title,
      // Not one joining's end over another's form.
      says: hasLink ? '' : says,
      failure: this.failure,
      lines: form ? [] : JOIN_FAILURES[failure],
      spaces: spacesOf(status),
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
      title: activeName(status) || 'thinkpol',
      says,
      failure: this.failure === says ? undefined : this.failure,
      lines: [...new Set(lines)],
      spaces: spacesOf(status),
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
    if (isSilent(status)) return { eye: 'alarm', says: 'No answer from the space' };
    if (worst) return { eye: 'alarm', says: problemText(worst) };
    if (lan) return { eye: 'open', says: 'LAN' };
    return { eye: 'open', says: status.exit ? `Internet through ${status.exit}` : 'Connected' };
  }

  private controls(status: api.StatusJson, lan: boolean, showsLinks: boolean): Controls {
    const controls: Controls = {
      space: { id: status.spaceId ?? '', name: activeName(status) || 'the space' },
      on: status.connection !== 'CONNECTION_STATE_STOPPED',
      lan,
      exits: (status.exits ?? []).map(exit => exit.name ?? ''),
      exit: status.exit ?? '',
      splitTunnel: status.splitTunnel ?? '',
      rules: status.addressRules ?? [],
      apps: status.apps ?? [],
      areAppsOfSpace: status.sources?.apps === 'space',
      connectOnBoot: status.connectOnBoot ?? false,
      hasLocalNetworkPermission: this.hasLocalNetworkPermission,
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
    let link: EntryNode['link'] = 'down';
    if (!showsLink || choice.off) link = 'off';
    else if (neighbor?.state === 'NEIGHBOR_STATE_UP') link = { up: linkText(neighbor) };
    else if (neighbor?.state === 'NEIGHBOR_STATE_CONNECTING') link = 'connecting';
    else if (neighbor?.state === 'NEIGHBOR_STATE_NEVER_USED') link = 'unused';
    else if (neighbor?.state === 'NEIGHBOR_STATE_SUSPENDED') link = 'rest';
    return { nodeId, name: name || nodeId, transports, choice, link };
  }
}

type JoinLook = { eye: Eye; title: string; says?: string };
const IN_NO_SPACE: JoinLook = { eye: 'shut', title: 'In no space' };
const JOIN_LOOKS: Record<api.JoinStateJson, JoinLook> = {
  JOIN_STATE_UNSPECIFIED: IN_NO_SPACE,
  JOIN_STATE_CONNECTING: { eye: 'wait', title: 'Reaching the space…' },
  JOIN_STATE_WAITING: { eye: 'wait', title: 'Waiting for approval' },
  JOIN_STATE_APPROVED: { eye: 'busy', title: 'Approved' },
  JOIN_STATE_JOINED: { eye: 'busy', title: 'Approved' },
  JOIN_STATE_USED: { ...IN_NO_SPACE, says: 'Another machine used the join link' },
  JOIN_STATE_DECLINED: { ...IN_NO_SPACE, says: 'Declined' },
  JOIN_STATE_ENDED: { ...IN_NO_SPACE, says: 'The join link has ended' },
};

const JOIN_FAILURES: Record<api.JoinFailureJson, string[]> = {
  JOIN_FAILURE_UNSPECIFIED: [],
  JOIN_FAILURE_UNREACHABLE: ['Can’t reach the space'],
  JOIN_FAILURE_NO_MAP: ['The space’s map doesn’t come'],
};

/** By names that tell them apart: a space’s id is beside a name that isn’t its alone. */
function spacesOf({ spaces = [] }: api.StatusJson): Space[] {
  const names = spaces.map(({ name = '' }) => clean(name).trim());
  return spaces.map(({ id = '', mode, active = false, unreadable }, i) => {
    const name = names[i]!;
    const isAlone = name !== '' && names.indexOf(name) === names.lastIndexOf(name);
    return {
      id,
      name: isAlone ? name : `${name || 'No name'} (${id.slice(0, 8)})`,
      mode: unreadable ? '' : mode === 'MODE_LAN' ? 'LAN' : 'Tunnel',
      active,
    };
  });
}

function activeName(status: api.StatusJson): string {
  const spaces = spacesOf(status);
  return (spaces.length > 1 && spaces.find(({ active }) => active)?.name) || status.spaceName || '';
}

function devices(status: api.StatusJson): Controls['devices'] {
  const { neighbors = [], peers = [] } = status.dataPlane ?? {};
  const isEntryNode = (id?: string) => status.entryNodes?.some(node => node.nodeId === id);
  return neighbors
    .filter(n => n.state === 'NEIGHBOR_STATE_UP' && !isEntryNode(n.nodeId))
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
