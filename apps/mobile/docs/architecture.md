# mobile-android — architecture

- **The type is `turbo-package`.** The stack has no Android type. This one
  installs the workspace and then runs the command the component names, here
  `scripts/release-android.sh`.
- **It has an environment of its own**, `android-release`. Orun resolves a
  job's secrets before its first step, whatever its profile, so a component
  that holds a signing key cannot subscribe to an environment that pull
  requests run in. Only the trigger `github-android-release` activates this
  one, and no GitHub event matches that trigger.
- **The secrets are stored on `prod`** and referenced from there, like the
  other runtime secrets.
- **The script fails closed.** No key, no password or a bad version stops it
  before Gradle starts, and both signatures are checked afterwards. The key is
  written to a private temporary folder and removed when the script ends.
- **The runner supplies Java 21 and the Android SDK**; the workflow sets up
  Java and passes the version to the job as `APP_VERSION_NAME` and
  `APP_VERSION_CODE`.
- **Pull requests get a debug build** from a plain job in the same workflow. It
  needs no secret, so it is not part of this component.
