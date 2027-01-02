// swift-tools-version: 5.9
import PackageDescription

let package = Package(
    name: "ScientificaCore",
    platforms: [
        .macOS(.v14),
        .iOS(.v17)
    ],
    products: [
        .library(
            name: "ScientificaCore",
            targets: ["ScientificaCore"]
        )
    ],
    targets: [
        .target(
            name: "ScientificaCore",
            linkerSettings: [
                .linkedLibrary("sqlite3"),
                .linkedFramework("PDFKit"),
                .linkedFramework("Security"),
                .linkedFramework("Vision"),
                .linkedFramework("CoreSpotlight"),
                .linkedFramework("AppIntents")
            ]
        ),
        .testTarget(
            name: "ScientificaCoreTests",
            dependencies: ["ScientificaCore"]
        )
    ]
)
