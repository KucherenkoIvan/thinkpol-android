import type { TurboModule } from 'react-native';
import { TurboModuleRegistry } from 'react-native';

/** An app by its package name. */
export type InstalledApp = {
  app: string;
  /** Empty for one of the system that isn’t opened. */
  name: string;
};

/** What only Android can answer. */
export interface Spec extends TurboModule {
  /** Asks the member whether the app may be the VPN, unless it may already. */
  askForVpn(): Promise<boolean>;
  /** True the first time it is called in the app’s life. */
  takeFirstAskForLocalNetwork(): Promise<boolean>;
  /** Then Android asks one more time. False before the first refusal, and after the second. */
  wasLocalNetworkRefusedOnce(): Promise<boolean>;
  /** All but this one. */
  installedApps(): Promise<InstalledApp[]>;
}

export default TurboModuleRegistry.getEnforcing<Spec>('Phone');
