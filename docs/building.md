# Building thinkpol for Android

You need Git, `make`, [Go](https://go.dev/dl/) 1.21 or later, Python 3, Node.js, a JDK 17 or later, and the Android SDK with platform 37, build tools 37.0.0, CMake 3.22.1 and NDK 28.2.13676358. `ANDROID_HOME` says where the SDK is.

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

## A version's file

`make release` makes `dist/thinkpol.apk` and its checksum. This checkout and thinkpol-vpn's have to be at the same version tag, with nothing changed in them. `make release VERSION=v0.5.0-try` is for trying it without a tag. Keep the key: Android takes an update only if it is signed with the same one.
