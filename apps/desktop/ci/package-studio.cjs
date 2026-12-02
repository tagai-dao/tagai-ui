const { execFileSync } = require("node:child_process");
const path = require("node:path");

module.exports = async ({ electronPlatformName, appOutDir, packager }) => {
  if (electronPlatformName !== "darwin")
    throw new Error("Studio requires macOS");
  const resources = path.join(
    appOutDir,
    packager.appInfo.productFilename + ".app",
    "Contents",
    "Resources",
    "studio",
  );
  execFileSync(
    "/bin/bash",
    [path.join(__dirname, "prepare-studio.sh"), resources],
    { stdio: "inherit" },
  );
};
