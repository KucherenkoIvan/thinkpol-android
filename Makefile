# The checkout of thinkpol-vpn whose agent goes in, and where the Android SDK is.
THINKPOL_VPN ?= ../thinkpol-vpn
export ANDROID_HOME ?= $(HOME)/Library/Android/sdk
NDK := $(ANDROID_HOME)/ndk/28.2.13676358
GRADLE := ./gradlew --no-daemon --max-workers=2
APK := app/build/outputs/apk/release/app-release.apk

.PHONY: help agent apk install

help: ## list targets
	@grep -E '^[a-z-]+:.*##' $(MAKEFILE_LIST) | awk -F':.*## ' '{printf "  %-10s %s\n", $$1, $$2}'

agent: ## the agent as a library, from THINKPOL_VPN (needs Go and a JDK in PATH)
	mkdir -p app/libs build/tools
	cd $(THINKPOL_VPN)/mobile && CGO_ENABLED=0 GOBIN=$(CURDIR)/build/tools go install golang.org/x/mobile/cmd/gobind golang.org/x/mobile/cmd/gomobile
	cd $(THINKPOL_VPN)/mobile && PATH="$(CURDIR)/build/tools:$$PATH" ANDROID_NDK_HOME=$(NDK) CGO_ENABLED=1 gomobile bind -target=android/arm64 -androidapi 33 \
		-javapkg org.thinkpol.agent -trimpath -ldflags="-s -w" -o $(CURDIR)/app/libs/agent.aar .

apk: ## the app, signed with THINKPOL_KEYSTORE (needs `make agent` and `npm ci` in window/)
	$(GRADLE) :app:assembleRelease
	@ls -l $(APK)

install: ## the app onto the device that adb sees
	adb install -r $(APK)
