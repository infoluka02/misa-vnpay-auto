import { bindings, defineConfig, triggers } from "cf/config";
import * as entrypoint from "./src/index.ts" with { type: "cf-worker" };

export default defineConfig({
  worker: {
    name: "misa-vnpay-telemetry",
    entrypoint,
    compatibilityDate: "2026-12-26",
    observability: {
      enabled: true,
      traces: { enabled: true },
    },
    env: {
      DB: bindings.d1({ name: "misa-vnpay-logs" }),
      READ_LOG_TOKEN: bindings.secret(),
    },
    triggers: [triggers.scheduled({ schedule: "0 18 * * *" })],
  },
});
