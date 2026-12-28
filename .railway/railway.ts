import { defineRailway, preserve, project, service } from "railway/iac";

// Applied with `railway config apply`, not by pushing. Anything in the linked project that isn't
// declared here gets deleted, so it has its own, apart from Starling's.
export default defineRailway(() => {
  // No source: the Deploy workflow uploads the code, so a push never deploys.
  const notebook = service("notebook", {
    build: { builder: "DOCKERFILE", dockerfilePath: "apps/notebook/Dockerfile" },
    healthcheck: "/",
    // One, as recaps are counted in its memory (packages/ai), and beside Starling
    replicas: { "us-east4-eqdc4a": 1 },
    env: {
      // Set in Railway, so the key stays out of git
      OPENAI_API_KEY: preserve(),
    },
  });

  return project("notebook", { resources: [notebook] });
});
