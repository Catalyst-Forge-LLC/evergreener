import { defineFilepressConfig } from "getfilepress";

const github = "https://github.com/Catalyst-Forge-LLC/evergreener";

export default defineFilepressConfig({
  title: "Evergreener",
  description:
    "Evergreener asks whether something in a repository is still current. It is not a bug finder. The scan is read-only and stays offline unless you pass --network.",
  tagline: "It is not a bug finder.",
  lede: "A read-only scan for what in a repository is no longer current.",
  url: "https://evergreener.dev",
  author: "Catalyst Forge LLC",
  // No logo.png in static/ yet. null keeps the text wordmark. Drop logo.png in static/ and set both paths when the mark is final.
  logo: null,
  homePage: "home",
  nav: [
    { label: "Home", href: "/" },
    { label: "Docs", href: "/docs" },
    { label: "Install", href: "/docs/install" },
    { label: "About", href: "/about" },
    { label: "GitHub", href: github, icon: "github" },
  ],
  footerLinks: [
    { label: "See the rest of the Catalyst Forge shelf.", href: "https://catalystforge.com/tools/" },
    { label: "GitHub", href: github, icon: "github" },
    { label: "xFacts", href: "https://xfacts.dev/" },
    { label: "AppFacts", href: "https://appfacts.dev/" },
  ],
  paths: [{ url: "/docs", dir: "docs/dist" }],
  redirects: [
    { from: "/install", to: "/docs/install", status: 301 },
    { from: "/cli", to: "/docs/cli", status: 301 },
    { from: "/checks", to: "/docs/checks", status: 301 },
    { from: "/config", to: "/docs/config", status: 301 },
    { from: "/ci", to: "/docs/ci", status: 301 },
    { from: "/ollanet", to: "/docs/ollanet", status: 301 },
  ],
  topics: [],
});
