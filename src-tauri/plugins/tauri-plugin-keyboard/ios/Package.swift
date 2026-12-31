// swift-tools-version: 5.9

import PackageDescription

let package = Package(
  name: "tauri-plugin-keyboard",
  // swift-rs builds plugins for iOS 15 whatever the floor declared here.
  platforms: [.iOS(.v15)],
  products: [
    .library(name: "tauri-plugin-keyboard", type: .static, targets: ["tauri-plugin-keyboard"])
  ],
  dependencies: [
    .package(name: "Tauri", path: "../.tauri/tauri-api")
  ],
  targets: [
    .target(name: "tauri-plugin-keyboard", dependencies: [.byName(name: "Tauri")], path: "Sources")
  ]
)
