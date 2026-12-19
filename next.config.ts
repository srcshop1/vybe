import type { NextConfig } from "next";

const repositoryName = process.env.GITHUB_REPOSITORY?.split("/")[1];
const isGitHubPagesBuild = process.env.GITHUB_ACTIONS === "true";
const isUserOrOrganizationSite = repositoryName?.endsWith(".github.io") ?? false;
const basePath =
  isGitHubPagesBuild && repositoryName && !isUserOrOrganizationSite
    ? `/${repositoryName}`
    : "";

const nextConfig: NextConfig = {
  output: "export",
  basePath,
  env: {
    NEXT_PUBLIC_BASE_PATH: basePath,
    NEXT_PUBLIC_PAGES_DEPLOYED: String(isGitHubPagesBuild),
  },
  trailingSlash: true,
  images: {
    unoptimized: true,
  },
  allowedDevOrigins: ["*.e2b.app"],
};

export default nextConfig;
