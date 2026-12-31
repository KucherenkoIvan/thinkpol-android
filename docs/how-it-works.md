# How the Android app works

The words: a **space** is a private network that thinkpol makes, a **node** a machine in it, the **agent** the program that makes a machine a node, and the **core** the agent on a phone.

## Three processes

| Process | What it is | What it has |
|---|---|---|
| the window | React Native, `window/` | is given no key; closed, its process is gone |
| `:holder` | Kotlin, `Vpn.kt`, `Keep.kt` and `Tile.kt` | Android's VPN, the notification, the quick settings tile, the phone's networks |
| `:core` | the agent, thinkpol-vpn's `mobile/` | the node: its keys, links and routing |

The window calls the agent's local API by method name, in protobuf's JSON (`window/src/NativeAgent.ts`), so what a call means is known only to the window, but for connecting, disconnecting and the status, which the notification and the tile have too (`Look.kt`). The core makes no VPN itself: it describes one and the holder has Android make it.

While the core is away the holder keeps the VPN open, so traffic waits and doesn't go around; the core keeps a copy for a holder that dies. If both die at once, the VPN is gone until Android starts one of them again, which takes 1 to 11 seconds. That happens too when a permission is taken from the app in Android's settings. Traffic also goes around it between the phone's start and the app's, for a moment while the app is updated, and for a fraction of a second when a new VPN replaces the old, as in a switch to another space. A phone in one space that accepts a join link sends everything around the VPN until the admin has approved, and so does one on which the agent can't start, until it can. "Block connections without VPN" in Android's settings covers all of that, but for some 15 ms.

The processes are apart against crashes, not against each other: all three run as one Android user.

With the screen off and nothing to send, the agent closes its links, and the next packet opens them again. When the phone changes networks they are dialed anew at once.

When a site gets another rule, the holder has Chrome drop the site's name and its connections, or an open page would go on the old way. Android has no call for that, so it is told that the VPN has no network under it, and with a change on a later visit to the window that it has one again. In the first state the VPN counts as metered and not as Wi-Fi: what waits for Wi-Fi waits, and with Data Saver on, or background data off for an app, apps in the background have no network. It ends when the screen goes off, at the latest.

From Android 17 on an app reaches the local network only if the member allows it, and without that no link to a machine there opens, nor what a rule for a site sends straight there. The window asks once, on joining or when it shows a space; after a refusal the space's page has a row for it. Once allowed, the links open by themselves: with the window open at once, otherwise within 5 minutes. A `p2p` link that failed for hours may take half an hour, or until the phone changes networks. The space's own addresses need no permission, in no app.

After the phone has started, the agent connects if *Connect at start* is on.

The notification and the quick settings tile connect and disconnect with the window closed: a tap starts the core and calls the agent as the window does. After a disconnect the notification stays until it is swiped away, and no process stays for it or for the tile.

*Apps* are the only ones that use the tunnel, picked on the phone or by the space; without a list every app does. The others stay outside, and what they send by binding to the tunnel's interface is dropped. What Android downloads for an app goes that app's way. Dropped as well is what Android names no owner for: pings, and all lookups with a private DNS provider set by name in Android's settings ("Automatic" works). "Block connections without VPN" leaves the apps outside the list with no network.
