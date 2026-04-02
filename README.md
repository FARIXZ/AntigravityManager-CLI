# Antigravity Manager CLI

Antigravity Manager CLI is a standalone Node.js command-line interface tool designed to seamlessly manage your IDE's integration and hardware-bound tokens. It provides a robust suite of tools for intelligent account management, background process integration, and hardware fingerprint spoofing.

## Features

- **Account Management & OAuth Authentication**: Easily add, switch, and manage multiple accounts via automated OAuth flows.
- **Smart Quota Warmup**: Background scheduler to keep accounts active and effectively monitor usages.
- **Device & IDE Process Management**: Advanced hardware fingerprint spoofing and smooth environment restarts.
- **SQLite Database Integration**: Transparently inject state and tokens directly into the IDE.
- **Interactive Dashboard**: A beautiful, colored CLI interface tracking quotas, reset times, and model limits.
- **Background Daemon**: Can run as a daemon (`--daemon`) to perform continuous background operations like the smart quota warmup.

## Getting Started

### Prerequisites

- [Node.js](https://nodejs.org/) (v16 or higher recommended)
- An active Internet connection for OAuth and quota checks.

### Installation

To set up the CLI in your environment, simply run the included batch script:

```bat
install dependencies.bat
```

Or install manually using npm:

```bash
npm install
```

### Usage

Run the provided start script to launch the interactive CLI dashboard:

```bat
start.bat
```

Alternatively, you can start the application manually:

```bash
node src/index.js
```

To run the smart warmup periodically in the background:

```bash
node src/index.js --daemon
```

## Credits

This Node.js CLI implementation is heavily based on and inspired by the original Rust/Tauri UI codebase. A huge thanks to the original author for the foundation and functionality!

- Original Rust Application: [Antigravity-Manager by lbjlaq](https://github.com/lbjlaq/Antigravity-Manager)
