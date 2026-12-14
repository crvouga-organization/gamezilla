// swift-tools-version: 6.0
import PackageDescription

let package = Package(
  name: "ui-semantic-client-swift",
  platforms: [.iOS(.v18), .macOS(.v15)],
  products: [
    .library(name: "SemanticUI", targets: ["SemanticUI"])
  ],
  targets: [
    .target(name: "SemanticUI", path: "src"),
    .testTarget(name: "SemanticUITests", dependencies: ["SemanticUI"], path: "tests"),
  ],
  swiftLanguageModes: [.v6]
)
