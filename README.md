# dsh-sculta

Zero-bloat 3D CAD, polyhedral mesh, Sculta-Pipe, studio quad-view PNG preview, SVG engineering drawing, and 20-format 3D converter plugin for DeepSeek Harness.

## Highlights

- **Zero Eager Schema Bloat by Default (`exposureMode: "skill-bridge"`):** Registers **0** eager tools on `ctx.tools` and spawns **0** background MCP processes at startup. Exposes a single keyword-rich DSH skill (`sculta-3d`) backed by a pure-Node CLI bridge.
- **One-Time Skill Manager Auto-Hide:** On first run, atomically adds `sculta-3d` to `~/.dsh/dsh-skill-manager/<profile>/skills.json` and records `seededSkillHidden: true` in `~/.dsh/dsh-sculta/state.json` so user preferences are never overwritten.
- **Optional Native On-Demand MCP (`exposureMode: "mcp-on-demand"`):** Optionally registers `sculta-mcp` on `ctx.mcpManager` with `toolLoading: 'on-demand'` inside a disposable effect.
- **SHA-256 Verified Auto-Installer:** Downloads Sculta `v0.5.1` release binaries (`sculta` & `sculta-mcp`) for Linux/macOS/Windows and verifies the SHA-256 checksum strictly before extracting into `~/.dsh/dsh-sculta/bin/`.
- **Settings UI:** Adds a `Sculta 3D` section in DSH Settings with binary status/version, exposure mode switch, default units (`mm`/`m`), Auto-Install button, and MCP Probe button.

## Bridge CLI Usage

```bash
node bin/sculta-bridge.mjs status
node bin/sculta-bridge.mjs setup
node bin/sculta-bridge.mjs list-tools [--search <query>]
node bin/sculta-bridge.mjs describe <tool>
node bin/sculta-bridge.mjs call <tool> '<jsonArgs>' [--out-dir <dir>] [--root <dir>]
node bin/sculta-bridge.mjs eval <args...>
node bin/sculta-bridge.mjs render <args...>
node bin/sculta-bridge.mjs convert <args...>
node bin/sculta-bridge.mjs inspect <args...>
node bin/sculta-bridge.mjs lint <args...>
node bin/sculta-bridge.mjs draw <args...>
node bin/sculta-bridge.mjs spec
```

## Testing

```bash
node --test test/*.test.js
```

## License

MIT
