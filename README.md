# thinkpol for Android

The agent of [thinkpol-vpn](https://github.com/KucherenkoIvan/thinkpol-vpn) on a phone: join a space by a link, reach its machines by name, send the internet through its exit. Android 13 or later, arm64.

## Three processes

| Process | What it is | What it has |
|---|---|---|
| the window | React Native, `window/` | no key; closed, its process is gone |
| `:holder` | Kotlin, `Vpn.kt` and `Keep.kt` | Android's VPN, the notification, the phone's networks |
| `:core` | the agent, thinkpol-vpn's `mobile/` | the node: its keys, links and routing |

The window calls the agent's local API by method name, in protobuf's JSON (`window/src/NativeAgent.ts`), so nothing here knows what a call means. The core makes no VPN itself: it describes one and the holder has Android make it.

While the core is away the holder keeps the VPN open, so traffic waits and doesn't go around; the core keeps a copy for a holder that dies. If both die at once, the VPN is gone until Android starts one of them again: about a second, or four if it happens again within a minute. "Block connections without VPN" in Android's settings covers that, but for some 15 ms.

After the phone has started, the agent connects if its "connect on boot" is on.

## Build

Needs the Android SDK (platform 37, build tools 37.0.0, CMake 3.22.1, NDK 28.2.13676358), a JDK 17 or later, Go and Node.

```sh
make agent THINKPOL_VPN=../thinkpol-vpn   # the core, as app/libs/agent.aar
(cd window && npm ci)
export THINKPOL_KEYSTORE=… THINKPOL_KEYSTORE_PASSWORD=… THINKPOL_KEY_ALIAS=…
make apk install
```

## Test

`make test-device THINKPOL_VPN=../thinkpol-vpn` counts what leaves around the VPN while a part of the app is killed or the VPN changes, on an emulator that adb sees, with the app in a space and connected. The window's own tests: `npm test` in `window/`.
