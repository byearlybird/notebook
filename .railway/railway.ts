import { defineRailway, github, image, preserve, project, service, volume } from "railway/iac";

// Applied with `railway config apply`, not by pushing. Anything in the linked environment that
// isn't declared here gets deleted, but for what this can't declare: domains, and that `site` is a
// Website (README.md).
export default defineRailway(() => {
  // Every account, and all it synced
  const starlingData = volume("starling-data", { sizeMB: 5000, region: "us-east4-eqdc4a" });

  const starling = service("starling", {
    source: image("ghcr.io/byearlybird/starling:0.7.1"),
    healthcheck: "/up",
    replicas: { "us-east4-eqdc4a": 1 },
    // The image runs in /storage and keeps its data in ./data
    volumeMounts: { "/storage/data": starlingData },
    env: {
      // Set in Railway, so the password stays out of git
      ADMIN_PASSWORD: preserve(),
      TRUST_PROXY: "x-real-ip",
    },
  });

  const notebook = service("notebook", {
    // Waits for the Test workflow, then deploys
    source: github("byearlybird/notebook", { branch: "main", checkSuites: true }),
    build: { builder: "RAILPACK" },
    healthcheck: "/",
    // One, as recaps are counted in its memory (server/ai), and beside Starling
    replicas: { "us-east4-eqdc4a": 1 },
    env: {
      // Set in Railway, so the key stays out of git
      OPENAI_API_KEY: preserve(),
      // Its own environment's Starling, by its custom domain where it has one
      // eslint-disable-next-line @typescript-eslint/restrict-template-expressions, @typescript-eslint/no-base-to-string -- Railway resolves the reference
      STARLING_URL: `https://${starling.env.RAILWAY_PUBLIC_DOMAIN}`,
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

  return project("notebook", { resources: [notebook, site, starling, starlingData] });
});
