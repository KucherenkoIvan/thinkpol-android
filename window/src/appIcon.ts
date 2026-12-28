import { PixelRatio } from 'react-native';

/** The side of an app’s icon on the screen. */
export const ICON_SIDE = 40;

/** Where Icons.kt has it. */
export const iconOf = (app: string) =>
  `content://org.thinkpol.android.icons/${app}?size=${PixelRatio.getPixelSizeForLayoutSize(ICON_SIDE)}`;
