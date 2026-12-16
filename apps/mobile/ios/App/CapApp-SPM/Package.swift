// swift-tools-version: 5.9
import PackageDescription

// DO NOT MODIFY THIS FILE - managed by Capacitor CLI commands
let package = Package(
    name: "CapApp-SPM",
    platforms: [.iOS(.v15)],
    products: [
        .library(
            name: "CapApp-SPM",
            targets: ["CapApp-SPM"])
    ],
    dependencies: [
        .package(url: "https://github.com/ionic-team/capacitor-swift-pm.git", exact: "8.6.3"),
        .package(name: "CapacitorFirebaseMessaging", path: "../../../../../node_modules/.pnpm/@capacitor-firebase+messaging@8.7.0_@capacitor+core@8.6.3_firebase@12.19.0/node_modules/@capacitor-firebase/messaging"),
        .package(name: "SplitecoNativeAuth", path: "../../../plugins/native-auth"),
        .package(name: "SplitecoNativeDevice", path: "../../../plugins/native-device")
    ],
    targets: [
        .target(
            name: "CapApp-SPM",
            dependencies: [
                .product(name: "Capacitor", package: "capacitor-swift-pm"),
                .product(name: "Cordova", package: "capacitor-swift-pm"),
                .product(name: "CapacitorFirebaseMessaging", package: "CapacitorFirebaseMessaging"),
                .product(name: "SplitecoNativeAuth", package: "SplitecoNativeAuth"),
                .product(name: "SplitecoNativeDevice", package: "SplitecoNativeDevice")
            ]
        )
    ]
)
