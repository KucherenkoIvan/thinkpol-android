# thinkpol for Android

The phone app of [thinkpol](https://github.com/KucherenkoIvan/thinkpol-vpn), a private network for your own people: your computers, phones and rented servers, wherever they are. Such a network is called a **space**. With this app a phone joins a space by a link, reaches its machines by name, and sends its internet traffic out through a server of the space, for all apps or for those you pick.

It is for the people who use a space. Without one the app does nothing. Whoever runs a space makes it with [thinkpol-admin](https://github.com/KucherenkoIvan/thinkpol-admin).

## How far it is

Early and little used. Nobody from outside has reviewed its security. It has to match the thinkpol on the space's other machines, so build all of them from their newest commits. It is in no app store and there is no file to download yet, so you build it yourself.

What it doesn't do:

- **Hide the VPN from other apps.** Android shows every app that one is on.
- **Hold all traffic at all times.** Some goes around the VPN while the phone starts, for a moment while the app is updated or the space changes, and after a crash of the whole app. When a phone that is in a space accepts a new join link, everything does until the admin has let it in. "Block connections without VPN" in Android's settings closes nearly all of that. [How it works](docs/how-it-works.md) has the details.
- **Disguise every connection.** What others can see of a space's traffic is on [thinkpol-vpn's page](https://github.com/KucherenkoIvan/thinkpol-vpn#what-it-hides-and-what-it-doesnt).

## What it runs on

Android 13 or later on a 64-bit ARM phone (arm64).

## Try it

You need Git, `make`, [Go](https://go.dev/dl/) 1.21 or later, Node.js, a JDK 17 or later, and the Android SDK with platform 37, build tools 37.0.0, CMake 3.22.1 and NDK 28.2.13676358. `ANDROID_HOME` says where the SDK is.

```sh
git clone https://github.com/KucherenkoIvan/thinkpol-vpn
git clone https://github.com/KucherenkoIvan/thinkpol-android
cd thinkpol-android
make agent                  # the VPN itself, built from thinkpol-vpn beside this folder
(cd window && npm ci)
```

Android installs only signed apps, so make a key once and keep it. An update has to be signed with the same one. `keytool` comes with the JDK and asks for a password:

```sh
keytool -genkeypair -keystore ~/thinkpol.keystore -alias thinkpol -keyalg RSA -keysize 3072 -validity 10000
export THINKPOL_KEYSTORE=~/thinkpol.keystore THINKPOL_KEY_ALIAS=thinkpol
export THINKPOL_KEYSTORE_PASSWORD='the password'
make apk
make install                # onto the phone that adb sees
```

## How it is put together

Three processes: the window in React Native, a small Kotlin one that holds Android's VPN, and the core, which is thinkpol-vpn's Go code. They are apart so that a crash of one doesn't open the VPN. More is in [How it works](docs/how-it-works.md).

It is one of five repositories; [thinkpol-vpn](https://github.com/KucherenkoIvan/thinkpol-vpn#how-it-is-put-together) says how they belong together.

## Problems

Something doesn't work: [open an issue](https://github.com/KucherenkoIvan/thinkpol-android/issues). A security hole: [report it privately](SECURITY.md). To change something: [CONTRIBUTING.md](CONTRIBUTING.md).

## Licence

[MIT](LICENSE)
