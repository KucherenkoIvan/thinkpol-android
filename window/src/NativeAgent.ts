import type { CodegenTypes, TurboModule } from 'react-native';
import { TurboModuleRegistry } from 'react-native';

/**
 * The agent's local API as it is: methods are LocalService's by their names
 * ("SetMode"), messages are protobuf's JSON of localapi.proto's.
 */
export interface Spec extends TurboModule {
  /**
   * One call. Rejects with the refusal's code as the error's `code` and its
   * ErrorInfo's metadata as `userInfo`; the agent out of reach is "not_running".
   */
  call(method: string, request: string): Promise<string>;
  /** Opens a stream; its id is there before its first message. One opened while the agent is away waits for it. */
  watch(method: string, request: string): Promise<string>;
  unwatch(id: string): void;
  /**
   * A stream's next message, or its end: `error` is the code it ended with,
   * empty for a clean end. Nothing comes after the end or after unwatch.
   */
  readonly onMessage: CodegenTypes.EventEmitter<{ id: string; message?: string; error?: string }>;
}

export default TurboModuleRegistry.getEnforcing<Spec>('NativeAgent');
