export const SKILL_NAME = 'sculta-3d';

export const SKILL_DESCRIPTION =
  '3D modeling, CAD, polyhedral mesh design, Sculta, Sculta-Pipe parametric parts, gears, brackets, enclosures, booleans, CSG, GLB, STEP, STL, 3MF, OBJ, studio quad-view PNG preview, SVG blueprint drawings, and 20-format 3D converter.';

export function buildSkillContent({bridgePath, defaultUnits = 'mm'}) {
  return `# Sculta 3D Modeling & CAD Skill

Use the zero-bloat Sculta bridge CLI at \`${bridgePath}\` to author parametric 3D CAD models, polyhedral meshes, multi-part scenes, studio quad-view PNG previews, SVG engineering drawings, and 20-format 3D conversions (GLB, STEP, STL, 3MF, OBJ, PLY, OFF, etc.).

## Bridge Commands

All commands run via Node with zero external dependencies:

- Check installation & binary versions:
  \`node "${bridgePath}" status\`
- Auto-install Sculta v0.5.1 (SHA-256 verified):
  \`node "${bridgePath}" setup\`
- Discover MCP tools on demand (\`eval\`, \`inspect\`, \`tx\`, \`export\`):
  \`node "${bridgePath}" list-tools [--search <query>]\`
- Inspect a tool's exact JSON input schema before calling:
  \`node "${bridgePath}" describe <tool>\`
- Call an MCP tool (saves any returned PNG preview images to \`--out-dir\` and prints their file paths):
  \`node "${bridgePath}" call <tool> '<jsonArgs>' [--out-dir <dir>] [--root <dir>]\`
  \`node "${bridgePath}" call <tool> --args-file <args.json> [--out-dir <dir>] [--root <dir>]\`
- Direct CLI passthrough to \`sculta\`:
  \`node "${bridgePath}" eval <args...>\`
  \`node "${bridgePath}" render <args...>\`
  \`node "${bridgePath}" convert <args...>\`
  \`node "${bridgePath}" inspect <args...>\`
  \`node "${bridgePath}" lint <args...>\`
  \`node "${bridgePath}" draw <args...>\`
  \`node "${bridgePath}" spec [args...]\`

## Sculta-Pipe Best Practices

1. **Coordinate System & Units**:
   - Sculta is **Z-up**. Always declare \`units("${defaultUnits}")\` at the top of every script so dimensions are explicit and consistent.
   - Prefer realistic millimeter dimensions (e.g., wall thickness ≥ 1.5–2.0 mm for 3D-printed parts, clearances 0.2–0.4 mm).
2. **Strict Validation & Critique**:
   - Run with \`--strict --critique --scene\` (or MCP \`eval\` with critique enabled) to catch non-manifold edges, self-intersections, floating geometry, or degenerate faces early.
   - Always check \`node "${bridgePath}" spec\` if you need the exact Sculta-Pipe syntax for a primitive, boolean, bevel, fillet, extrude, revolve, loft, or material.
3. **Iterative Visual Verification**:
   - Render a **studio quad-view PNG preview** (front, side, top, isometric) alongside your exported \`.glb\` / \`.step\` / \`.stl\`.
   - Call \`read_image\` on the rendered PNG to visually inspect proportions, booleans, alignment, and chamfers before delivering the final model.
4. **Multi-Part Scenes & Transactions**:
   - Name sub-parts clearly in multi-part assemblies and assign distinct materials/colors so parts are visually legible in quad-view previews.
   - For iterative edits on complex scenes, use MCP \`eval\`, \`inspect\`, \`tx\`, and \`export\` via \`call\`.
5. **Delivering Outputs**:
   - After visual inspection passes, use \`present\` to attach the final \`.glb\`, \`.step\`, \`.stl\`, \`.3mf\`, \`.svg\`, and quad-view \`.png\` preview files for the user.
`;
}
