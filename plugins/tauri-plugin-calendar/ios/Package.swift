// swift-tools-version: 5.9

import PackageDescription

let package = Package(
  name: "tauri-plugin-calendar",
  // swift-rs builds plugins for iOS 15 whatever the floor declared here; the
  // iOS 17 access API is behind `#available`.
  platforms: [.iOS(.v15)],
  products: [
    .library(name: "tauri-plugin-calendar", type: .static, targets: ["tauri-plugin-calendar"])
  ],
  dependencies: [
    .package(name: "Tauri", path: "../.tauri/tauri-api")
  ],
  targets: [
    .target(name: "tauri-plugin-calendar", dependencies: [.byName(name: "Tauri")], path: "Sources")
  ]
)
