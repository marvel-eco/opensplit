# mobile-android

SplitEco's Android app: a Capacitor shell (`eco.marvel.spliteco`) that loads
the live site and adds native sign-in, push, share-in and the balance widget.

This component builds one thing, the signed release: an APK, and an AAB for the
Play Store. It runs only when someone starts a release. It deploys nothing.

## Depends on

Nothing in this repository at build time. At run time the app loads
**web-console-next** in `prod`.

## Depended on by

Nothing. The older Trusted Web Activity in `/android` is a separate app with
its own workflow.
