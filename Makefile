# The checkout of thinkpol-vpn whose agent goes in, and where the Android SDK is.
THINKPOL_VPN ?= ../thinkpol-vpn
export ANDROID_HOME ?= $(HOME)/Library/Android/sdk
NDK := $(ANDROID_HOME)/ndk/28.2.13676358
GRADLE := ./gradlew --no-daemon --max-workers=2
APK := app/build/outputs/apk/release/app-release.apk

FILES := python3 -B $(THINKPOL_VPN)/release/files.py
CHECKOUTS := . $(THINKPOL_VPN)
# The texts of what is inside React Native's libraries, which don't bring them: look again at a new one.
NATIVE := licences/react-native-$(shell sed -n 's/.*"react-native": "\(.*\)".*/\1/p' window/package.json)
# Go writes the path that it builds a module at into the program, so that is one that says nothing.
NEUTRAL = /tmp/thinkpol-$(shell git -C $(THINKPOL_VPN) rev-parse --short=12 HEAD)

.PHONY: help agent apk release dist install test-device

help: ## list targets
	@grep -E '^[a-z-]+:.*##' $(MAKEFILE_LIST) | awk -F':.*## ' '{printf "  %-10s %s\n", $$1, $$2}'

agent: ## the agent as a library, from THINKPOL_VPN (needs Go and a JDK in PATH)
	mkdir -p app/libs build/tools
	cd $(THINKPOL_VPN)/mobile && CGO_ENABLED=0 GOBIN=$(CURDIR)/build/tools go install golang.org/x/mobile/cmd/gobind golang.org/x/mobile/cmd/gomobile
	mkdir -p $(NEUTRAL) && test -O $(NEUTRAL) && ln -sfn "$(abspath $(THINKPOL_VPN))" $(NEUTRAL)/thinkpol-vpn
	cd $(NEUTRAL)/thinkpol-vpn/mobile && PATH="$(CURDIR)/build/tools:$$PATH" ANDROID_NDK_HOME=$(NDK) CGO_ENABLED=1 gomobile bind -target=android/arm64 -androidapi 33 \
		-javapkg org.thinkpol.agent -trimpath -ldflags="-s -w" -o $(CURDIR)/app/libs/agent.aar .

apk: ## the app, signed with THINKPOL_KEYSTORE (needs `make agent` and `npm ci` in window/)
	test -d $(NATIVE)
	mkdir -p app/build/licences build/agent
	unzip -oq app/libs/agent.aar 'jni/*' -d build/agent
	numbers="$$($(FILES) number $(if $(filter command,$(origin VERSION)),--version '$(VERSION)') $(CHECKOUTS))" && \
	set -- $$numbers && set -- "-PthinkpolVersion=$$1" "-PthinkpolCode=$$2" && \
	$(GRADLE) "$$@" :app:libraries :app:createBundleReleaseJsAndAssets && \
	$(FILES) licences --text LICENSE --text $(THINKPOL_VPN)/LICENSE --built build/agent/jni/arm64-v8a/libgojni.so \
		--bundle app/build/generated/sourcemaps/react/release/index.android.bundle.map --maven app/build/libraries.txt \
		$(foreach text,$(wildcard $(NATIVE)/*.txt),--other $(basename $(notdir $(text))) $(text)) > app/build/licences/licences.txt && \
	$(GRADLE) "$$@" :app:assembleRelease
	@ls -l $(APK)

# VERSION=v0.5.0-try makes it without a tag. After the build the checkouts are
# looked at again: nothing may have changed meanwhile.
RELEASE_VERSION = $(FILES) version $(if $(filter command,$(origin VERSION)),--try '$(VERSION)') $(CHECKOUTS)

release: export GOWORK := off
release: ## the file of a version for its release page, into dist/ (needs the signing key)
	@test -f "$$THINKPOL_KEYSTORE" || { echo "THINKPOL_KEYSTORE is no file"; exit 1; }
	@version=$$($(RELEASE_VERSION)) && $(MAKE) --no-print-directory VERSION=$$version dist && $(RELEASE_VERSION)

dist:
	cd window && npm ci
	$(MAKE) --no-print-directory agent
	$(MAKE) --no-print-directory apk
	mkdir -p dist && cp $(APK) dist/thinkpol.apk
	$(FILES) check dist $(VERSION) $(CHECKOUTS)
	$(ANDROID_HOME)/build-tools/37.0.0/apksigner verify --print-certs dist/thinkpol.apk

install: ## the app onto the device that adb sees
	adb install -r $(APK)

test-device: ## what leaks, on the emulator that adb sees: the app installed, in a space and connected (needs THINKPOL_VPN)
	mkdir -p build/test
	$(NDK)/toolchains/llvm/prebuilt/*/bin/aarch64-linux-android33-clang -O2 -o build/test/burst test/burst.c
	cd $(THINKPOL_VPN) && CGO_ENABLED=0 GOOS=android GOARCH=arm64 go build -trimpath -o $(CURDIR)/build/test/thinkpol ./cmd/thinkpol
	adb root && adb wait-for-device && adb push build/test/burst build/test/thinkpol test/leaks.sh /data/local/tmp/
	adb shell sh /data/local/tmp/leaks.sh $(CHECKS)
