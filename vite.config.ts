// @lovable.dev/vite-tanstack-config already includes the following — do NOT add them manually
// or the app will break with duplicate plugins:
//   - TanStack devtools (dev-only, first), tanstackStart, viteReact, tailwindcss, tsConfigPaths,
//     nitro (build-only using cloudflare as a default target), VITE_* env injection, @ path alias,
//     React/TanStack dedupe, error logger plugins, and sandbox detection (port/host/strictPort).
// You can pass additional config via defineConfig({ vite: { ... }, etc... }) if needed.
import { defineConfig } from "@lovable.dev/vite-tanstack-config";

export default defineConfig({
  plugins: [{
    name: "webpiending:protect-three-source-props",
    configResolved(config) {
      // DOM source attributes are not valid R3F props. Keep tagging elsewhere.
      const sourcePlugin = config.plugins.find((plugin) => plugin.name === "@tanstack/devtools:inject-source");
      const transform = sourcePlugin?.transform;
      if (!sourcePlugin || !transform || typeof transform === "function") return;
      sourcePlugin.transform = {
        ...transform,
        handler(code, id, options) {
          if (id.replaceAll("\\", "/").includes("/src/components/room/")) return null;
          return transform.handler.call(this, code, id, options);
        },
      };
    },
  }],
  tanstackStart: {
    // Redirect TanStack Start's bundled server entry to src/server.ts (our SSR error wrapper).
    // nitro/vite builds from this
    server: { entry: "server" },
  },
});
