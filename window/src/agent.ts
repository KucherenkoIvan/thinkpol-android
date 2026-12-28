import NativeAgent from './NativeAgent';

/** A refusal's code, and what it says besides. */
export type Failure = { code: string; details: string[] };

function failure(error: unknown): Failure {
  const { code, userInfo } = error as { code?: string; userInfo?: Record<string, unknown> | null };
  return { code: code || 'not_running', details: Object.values(userInfo ?? {}).map(String) };
}

/** Rejects with a Failure. */
export async function call<Answer>(method: string, request: object): Promise<Answer> {
  let answer;
  try {
    answer = await NativeAgent.call(method, JSON.stringify(request));
  } catch (error) {
    throw failure(error);
  }
  return JSON.parse(answer);
}

/** Follows a stream until its end or the returned call. */
export function watch<Message>(
  method: string,
  request: object,
  show: (message: Message) => void,
  ended: () => void,
): () => void {
  let id: string | undefined;
  let stopped = false;
  const listening = NativeAgent.onMessage(event => {
    if (stopped || event.id !== id) return;
    if (event.message !== undefined) return show(JSON.parse(event.message));
    stop();
    ended();
  });
  const stop = () => {
    stopped = true;
    listening.remove();
  };
  NativeAgent.watch(method, JSON.stringify(request)).then(
    opened => {
      id = opened;
      if (stopped) NativeAgent.unwatch(opened);
    },
    () => {
      if (stopped) return;
      stop();
      ended();
    },
  );
  return () => {
    if (stopped) return;
    stop();
    if (id !== undefined) NativeAgent.unwatch(id);
  };
}
