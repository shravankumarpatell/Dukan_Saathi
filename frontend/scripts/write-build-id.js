const fs = require("fs");
const path = require("path");

const buildId =
  process.env.VERCEL_GIT_COMMIT_SHA ||
  process.env.GITHUB_SHA ||
  `b${Date.now()}`;

const file = path.join(__dirname, "..", "public", "build-id.json");
fs.writeFileSync(file, JSON.stringify({ buildId }));
