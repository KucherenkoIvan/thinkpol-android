# thinkpol for Android

The agent of [thinkpol-vpn](https://github.com/KucherenkoIvan/thinkpol-vpn) on a phone: join a space by a link, reach its machines by name, send the internet through its exit. Android 13 or later, arm64.

## Three processes

| Process | What it is | What it has |
|---|---|---|
| the window | React Native, `window/` | is given no key; closed, its process is gone |
| `:holder` | Kotlin, `Vpn.kt`, `Keep.kt` and `Tile.kt` | Android's VPN, the notification, the quick settings tile, the phone's networks |
| `:core` | the agent, thinkpol-vpn's `mobile/` | the node: its keys, links and routing |

The window calls the agent's local API by method name, in protobuf's JSON (`window/src/NativeAgent.ts`), so what a call means is known only to the window, but for connecting, disconnecting and the status, which the notification and the tile have too (`Look.kt`). The core makes no VPN itself: it describes one and the holder has Android make it.

While the core is away the holder keeps the VPN open, so traffic waits and doesn't go around; the core keeps a copy for a holder that dies. If both die at once, the VPN is gone until Android starts one of them again, which takes 1 to 11 seconds. Traffic also goes around it between the phone's start and the app's, for a moment while the app is updated, and for a fraction of a second when a new VPN replaces the old, as in a switch to another space. "Block connections without VPN" in Android's settings covers all of that, but for some 15 ms.

The processes are apart against crashes, not against each other: all three run as one Android user.

With the screen off and nothing to send, the agent closes its links, and the next packet opens them again. When the phone changes networks they are dialed anew at once.

When a site gets another rule, the holder has Chrome drop the site's name and its connections, or an open page would go on the old way. Android has no call for that, so it is told that the VPN has no network under it, and with a change on a later visit to the window that it has one again. In the first state the VPN counts as metered and not as Wi-Fi: what waits for Wi-Fi waits, and with Data Saver on, or background data off for an app, apps in the background have no network. It ends when the screen goes off, at the latest.

After the phone has started, the agent connects if *Connect at start* is on.

The notification and the quick settings tile connect and disconnect with the window closed: a tap starts the core and calls the agent as the window does. After a disconnect the notification stays until it is swiped away, and no process stays for it or for the tile.

*Apps* are the only ones that use the tunnel, picked on the phone or by the space; without a list every app does. The others stay outside, and what they send by binding to the tunnel's interface is dropped. What Android downloads for an app goes that app's way. Dropped as well is what Android names no owner for: pings, and all lookups with a private DNS provider set by name in Android's settings ("Automatic" works). "Block connections without VPN" leaves the apps outside the list with no network.

## Build

Needs the Android SDK (platform 37, build tools 37.0.0, CMake 3.22.1, NDK 28.2.13676358), a JDK 17 or later, Go and Node.

```sh
make agent THINKPOL_VPN=../thinkpol-vpn   # the core, as app/libs/agent.aar
(cd window && npm ci)
export THINKPOL_KEYSTORE=… THINKPOL_KEYSTORE_PASSWORD=… THINKPOL_KEY_ALIAS=…
make apk install
```

## Test

`make test-device THINKPOL_VPN=../thinkpol-vpn` counts what leaves around the VPN while a part of the app is killed or updated or the VPN changes, on an emulator that adb sees, with the app in a space and connected. With a list of apps, `com.android.shell` has to be on it. `CHECKS="core holder"` runs some of it. The window's own tests: `npm test` in `window/`. The Kotlin ones: `./gradlew testReleaseUnitTest`.
