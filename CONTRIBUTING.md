# Contributing

This is a personal project, kept up in spare time. Small fixes are welcome as they are. Before a big change, open an issue and say what you plan: it may not fit, and an answer may take a while.

## Build and test

The [front page](README.md#try-it) says what the build needs, and has its commands.

```sh
(cd window && npm ci && npm run check && npm test)   # the window
./gradlew testReleaseUnitTest                        # the Kotlin code; after `make agent`
```

`make test-device THINKPOL_VPN=../thinkpol-vpn` counts what leaves around the VPN while a part of the app is killed or updated, or the VPN changes. It needs an emulator that adb sees and can make root, with the app installed, in a space and connected. If only some apps use the VPN there, `com.android.shell` has to be one of them. `CHECKS="core holder"` runs some of it.

There is no CI. Run the checks and tests above yourself before you open a pull request.

## What a change needs

- A test that fails without it, where a test can see it. A change of the looks needs pictures, light and dark.
- The docs that it makes wrong, corrected in the same change.
- As little code as does the job. A new npm package or Android library needs a reason.
- No new way for traffic to leave around the VPN. Say on which Android version you tried it.
- What the VPN itself does is in [thinkpol-vpn](https://github.com/KucherenkoIvan/thinkpol-vpn), in `mobile`. Change it there.

## Commits

[Conventional commits](https://www.conventionalcommits.org) in English: `fix: keep the kill switch on while a map changes`. Name a branch after what it does. One change for each pull request.

Nothing private goes into code, tests, docs or commit messages: no keys, no join links, no names or addresses of real people, servers and networks. Use `192.0.2.1`, `2001:db8::1` and `example.net`.

What you send is under the repository's [licence](LICENSE).
