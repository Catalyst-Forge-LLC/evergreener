import { defineFilepressConfig } from "getfilepress";

const github = "https://github.com/Catalyst-Forge-LLC/evergreener";

export default defineFilepressConfig({
  title: "Evergreener",
  description:
    "A read-only, local-first scan for what in a repository is no longer current: dependencies, runtimes, CI, docs, facts, and agent files. It stays offline unless you pass --network.",
  tagline: "Know what in your repo has gone stale.",
  lede: "A read-only scan for what in a repository is no longer current.",
  url: "https://evergreener.dev",
  author: "Catalyst Forge LLC",
  logo: "/logo.png",
  ogImage: "/logo.png",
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
