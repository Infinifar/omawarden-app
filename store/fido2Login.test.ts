import { expect, test } from "nsh/test";
import { OmawardenBridge } from "omawarden-app/native";
import * as store from "./appStore";

const tick = (ms = 0) => new Promise<void>(resolve => setTimeout(resolve, ms));

// Keep the native read pending across the real store's deferred submit. A
// headless app step waits for its module stand-ins to settle before returning.
for (const [kind, provider] of [
  ["password", null],
  ["twoFactor", 7],
  ["twoFactor", 0],
  ["newDevice", 0],
] as const) {
  test(`FIDO2 drains the active probe before ${kind} (provider ${provider})`, async () => {
    const initial = store.snapshot();
    const { checkFido2Status, authenticate } = OmawardenBridge;
    let finish!: (value: string) => void;
    const pending = new Promise<string>(resolve => { finish = resolve; });
    const calls: string[] = [];
    try {
      OmawardenBridge.checkFido2Status = () => {
        calls.push("probe");
        return pending;
      };
      OmawardenBridge.authenticate = input => {
        calls.push(input.kind);
        return { ...initial, error: "Please try again." };
      };
      store.snapshot.set({
        ...initial,
        phase: "twoFactor",
        twoFactor: { email: "", providers: [], selectedProvider: 7, newDevice: false },
      });
      store.loginStep.set("secondFactor");
      store.selectTwoFactorProvider(7);
      if (kind === "password") store.backToCredentials();
      if (provider === 0) store.selectTwoFactorProvider(0);
      store.authenticate({
        kind, provider, email: "", password: "", clientId: "", clientSecret: "",
        code: "", rememberEmail: false, newDeviceOtp: null,
      });

      // Restoring from the tray must not queue another read during submission.
      store.setKeyWindowVisible(false);
      store.setKeyWindowVisible(true);
      await tick(100);
      expect(calls).toEqual(["probe"]);
      expect(store.isSubmitting()).toBe(true);

      finish("no_device");
      await tick();
      expect(calls).toEqual(["probe", kind]);
      expect(store.isSubmitting()).toBe(false);
      expect(store.fido2Status()).toBe(null);
    } finally {
      finish("other_error");
      await tick();
      OmawardenBridge.checkFido2Status = checkFido2Status;
      OmawardenBridge.authenticate = authenticate;
      store.setKeyWindowVisible(true);
      store.backToCredentials();
      store.snapshot.set(initial);
      store.selectedProvider.set(0);
      store.authError.set(null);
    }
  });
}
