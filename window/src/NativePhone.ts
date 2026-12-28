import type { TurboModule } from 'react-native';
import { TurboModuleRegistry } from 'react-native';

/** What only Android can answer. */
export interface Spec extends TurboModule {
  /** Asks the member whether the app may be the VPN, unless it may already. */
  askForVpn(): Promise<boolean>;
  /** Whether the app is Android's Always-on VPN. */
  alwaysOn(): Promise<boolean>;
}

export default TurboModuleRegistry.get<Spec>('Phone');
