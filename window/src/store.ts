import { AppState, Linking, PermissionsAndroid, Platform } from 'react-native';
import type { Permission } from 'react-native';
import { call, watch } from './agent';
import type * as api from './gen/localapi_pb';
import type { Action, Look, Space } from './model';
import { Model } from './model';
import Phone from './NativePhone';
import type { Failure } from './words';

const { ACCESS_LOCAL_NETWORK, POST_NOTIFICATIONS } = PermissionsAndroid.PERMISSIONS;
/** Android 17: before it there is nothing to allow. */
const needsLocalNetwork = () => Number(Platform.Version) >= 37;

/** The model fed by the agent and the phone, for React to draw. Follows both only while the app is in front. */
export class Store {
  private model = new Model(Date.now());
  private listeners = new Set<() => void>();
  private stopStatus?: () => void;
  private stopJoin?: () => void;
  private clock?: ReturnType<typeof setInterval>;
  private isMoving = false;
  /** Joins again the space that is being left for it. */
  private rejoin?: () => void;
  look: Look = this.model.look(Date.now());

  readonly subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => void this.listeners.delete(listener);
  };

  /** Runs until the returned call. */
  run(): () => void {
    const links = Linking.addEventListener('url', ({ url }) => this.linkOpened(url));
    Linking.getInitialURL().then(url => url && this.linkOpened(url));
    const states = AppState.addEventListener('change', state => {
      if (state === 'active') {
        this.change(() => this.model.opened(Date.now()));
        this.follow();
      }
      if (state === 'background') {
        this.rest();
        this.model.forgetFailure();
      }
    });
    this.follow();
    return () => {
      links.remove();
      states.remove();
      this.rest();
    };
  }

  private follow() {
    this.rest();
    this.followStatus();
    this.checkLocalNetwork();
    // An agent that says nothing is noticed by the clock alone.
    this.clock = setInterval(() => {
      if (!this.stopStatus) this.followStatus();
      this.change(() => {});
    }, 1_000);
  }

  private followStatus() {
    this.stopStatus = watch<api.GetStatusResponseJson>(
      'WatchStatus',
      {},
      ({ status }) => {
        this.change(() => this.model.heard(status ?? {}, Date.now()));
        this.followJoin();
        this.left();
      },
      () => {
        this.stopStatus = undefined;
        this.change(() => this.model.away());
      },
    );
  }

  /** It may have been allowed since the last time, with the window closed too: the links that failed would wait for minutes. */
  private async checkLocalNetwork() {
    if (!needsLocalNetwork()) return;
    const isAllowed = await PermissionsAndroid.check(ACCESS_LOCAL_NETWORK);
    this.change(() => (this.model.hasLocalNetworkPermission = isAllowed));
    if (isAllowed) this.refresh();
  }

  /** The window shows a space, maybe for the first time since an update: a refusal leaves only the row. */
  spaceShown() {
    ask().catch(() => {});
  }

  /** Android asks, or if it doesn't any more its settings open. */
  async askForLocalNetwork() {
    const wasRefusedOnce = await Phone.wasLocalNetworkRefusedOnce();
    const answer = await PermissionsAndroid.request(ACCESS_LOCAL_NETWORK);
    if (answer === 'never_ask_again' && !wasRefusedOnce) Linking.openSettings();
    this.checkLocalNetwork();
  }

  private rest() {
    clearInterval(this.clock);
    this.stopStatus?.();
    this.stopJoin?.();
    this.stopStatus = this.stopJoin = undefined;
  }

  private followJoin() {
    if (this.stopJoin || !this.model.joins()) return;
    this.stopJoin = watch<api.WatchJoinResponseJson>(
      'WatchJoin',
      {},
      ({ progress }) => this.change(() => this.model.joinMoved(progress ?? {})),
      () => {
        this.stopJoin = undefined;
        this.change(() => this.model.joinEnded());
      },
    );
  }

  private change(what: () => void) {
    what();
    this.look = this.model.look(Date.now());
    this.listeners.forEach(listener => listener());
  }

  private linkOpened(url: string) {
    this.change(() => this.model.linkOpened(url));
  }

  /** Another page: the opened link and the last refusal had their turn. */
  turned() {
    this.change(() => this.model.turned());
  }

  /** Whether it was taken. */
  async act(action: Action): Promise<boolean> {
    const pending = this.model.begin(action);
    this.change(() => {});
    try {
      if (action.method === 'Connect') await allowVpn();
      const { status } = await call<api.GetStatusResponseJson>(action.method, action.request);
      this.change(() => this.model.done(pending, status ?? {}, Date.now()));
      return true;
    } catch (failure) {
      this.change(() => this.model.refused(pending, failure as Failure));
      return false;
    }
  }

  /**
   * Asks how every link is now. The status goes on saying what is wrong, so a failure of this says nothing.
   * The agent takes 10 s at most, but one that is away may never answer.
   */
  refresh(): Promise<void> {
    const answered = call<api.RefreshResponseJson>('Refresh', {}).then(
      ({ status }) => this.change(() => this.model.heard(status ?? {}, Date.now())),
      () => {},
    );
    return Promise.race([answered, new Promise<void>(late => setTimeout(late, 12_000))]);
  }

  /** One at a time takes the phone from one space to another, into one or out of it. */
  private async moving(ask: () => Promise<void>, refused = (failure: Failure) => this.model.failed(failure)) {
    if (this.isMoving) return;
    this.isMoving = true;
    try {
      await ask();
    } catch (failure) {
      this.change(() => refused(failure as Failure));
    } finally {
      this.isMoving = false;
    }
  }

  /** Asks to leave the link's space first where the phone is in it. */
  join(form: api.JoinRequestJson, askToLeave: (space: Space, onLeave: (id: string) => void) => void) {
    const request = this.model.joinRequest(form);
    return this.moving(
      async () => {
        await allowVpn();
        const { progress } = await call<api.JoinResponseJson>('Join', request);
        this.change(() => this.model.joining(progress ?? {}, Date.now()));
      },
      failure => {
        const space = this.model.isIn(failure);
        if (!space) return this.model.failed(failure);
        askToLeave(space, id => {
          const again = this.model.rejoinRequest(request);
          this.leave(id, () => this.join(again, askToLeave));
        });
      },
    );
  }

  async leave(spaceId: string, rejoin?: () => void) {
    await this.moving(async () => {
      if (!rejoin) this.turned();
      await call('Leave', { spaceId });
      this.change(() => this.model.left(spaceId, Date.now()));
      this.rejoin = rejoin;
    });
    this.left();
  }

  /** Once the phone is out, and the agent back. */
  private left() {
    if (this.isMoving || this.model.isMoving()) return;
    const { rejoin } = this;
    this.rejoin = undefined;
    rejoin?.();
  }

  switchTo(space: Space) {
    return this.moving(
      async () => {
        this.change(() => this.model.switches(space, Date.now()));
        await call('ActivateSpace', { spaceId: space.id });
      },
      failure => this.model.switchRefused(space, failure),
    );
  }

  async giveUpJoining() {
    try {
      await call('StopJoin', {});
      this.model.joinMoved();
      // The last status still has the joining, a new stream begins with one that hasn't.
      this.follow();
    } catch (failure) {
      this.change(() => this.model.failed(failure as Failure));
    }
  }
}

async function allowVpn() {
  const allowed = await Phone.askForVpn().catch(() => false);
  if (!allowed) throw { code: 'vpn_not_allowed', details: [] } satisfies Failure;
  // The holder's notification shows only if Android may show any. Nothing waits for the answer.
  ask(POST_NOTIFICATIONS).catch(() => {});
}

/** For these and, the first time, for the local network: all at once, or Android drops the second question. */
async function ask(...permissions: Permission[]) {
  if (needsLocalNetwork() && (await Phone.takeFirstAskForLocalNetwork())) permissions.push(ACCESS_LOCAL_NETWORK);
  if (permissions.length > 0) await PermissionsAndroid.requestMultiple(permissions);
}
