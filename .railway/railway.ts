import { defineRailway, github, preserve, project, service, volume } from "railway/iac";

// Applied with `railway config apply`, not by pushing. Anything in the linked environment that
// isn't declared here gets deleted, but for what this can't declare: domains, and that `site` is a
// Website (README.md).
export default defineRailway(() => {
  // Every account, and all it synced
  const starlingData = volume("starling-data", { sizeMB: 5000, region: "us-east4-eqdc4a" });

  const notebook = service("notebook", {
    // Waits for the Test workflow, then deploys
    source: github("byearlybird/notebook", { branch: "main", checkSuites: true }),
    build: { builder: "RAILPACK" },
    healthcheck: "/",
    // One, as recaps are counted in its memory (server/ai), and only one process may use Starling's data
    replicas: { "us-east4-eqdc4a": 1 },
    volumeMounts: { "/data": starlingData },
    env: {
      // Set in Railway, so the key and the password stay out of git
      OPENAI_API_KEY: preserve(),
      ADMIN_PASSWORD: preserve(),
      DATA_DIR: "/data",
    },
  });

  // The landing page, at byearlybird.com/notebook
  const site = service("site", {
    source: github("byearlybird/notebook", { branch: "main", checkSuites: true }),
    build: { builder: "RAILPACK", buildCommand: "bun run build:site" },
    replicas: { "us-east4-eqdc4a": 1 },
    // Serves the folder as files. Without it, Railway runs the `start` script, which is the app's
    env: { RAILPACK_SPA_OUTPUT_DIR: "dist-site" },
    // Always on for a Website
    cdn: { enabled: true },
  });

  return project("notebook", { resources: [notebook, site, starlingData] });
});
