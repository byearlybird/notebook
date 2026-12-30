import { defineRailway, github, image, preserve, project, service, volume } from "railway/iac";

// Applied with `railway config apply`, not by pushing. Anything in the linked project that isn't
// declared here gets deleted.
export default defineRailway(() => {
  const notebook = service("notebook", {
    // Waits for the Test workflow, then deploys
    source: github("byearlybird/notebook", { branch: "main", checkSuites: true }),
    build: { builder: "DOCKERFILE" },
    healthcheck: "/",
    // One, as recaps are counted in its memory (server/ai), and beside Starling
    replicas: { "us-east4-eqdc4a": 1 },
    env: {
      // Set in Railway, so the key stays out of git
      OPENAI_API_KEY: preserve(),
    },
  });

  // Every account, and all it synced
  const starlingData = volume("starling-data", { sizeMB: 5000, region: "us-east4-eqdc4a" });

  // Its public address is in src/starling-url.ts
  const starling = service("starling", {
    source: image("ghcr.io/byearlybird/starling:0.7.0"),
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

  return project("notebook", { resources: [notebook, starling, starlingData] });
});
