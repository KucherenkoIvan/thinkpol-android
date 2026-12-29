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
  /** Asks the member whether the quick settings get the app’s tile, unless they have it. Whether they do then. */
  askForTile(): Promise<boolean>;
  /** All but this one. */
  installedApps(): Promise<InstalledApp[]>;
}

export default TurboModuleRegistry.getEnforcing<Spec>('Phone');
