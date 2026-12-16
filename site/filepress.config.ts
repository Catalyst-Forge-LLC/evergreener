import { defineFilepressConfig } from "getfilepress";

const github = "https://github.com/Catalyst-Forge-LLC/evergreener";

export default defineFilepressConfig({
  title: "Evergreener",
  description: "Local-first scanner for anything in a repository that has gone stale: dependencies, outdated approaches, runtimes and CI, docs, facts, and agent instructions.",
  tagline: "Find what went stale.",
  lede: "A read-only CLI plus a local dashboard. The model endpoint is yours.",
  url: "https://evergreener.dev",
  author: "Catalyst Forge LLC",
  logo: null,
  homePage: "home",
  nav: [
    { label: "Home", href: "/" },
    { label: "Install", href: "/install" },
    { label: "CLI", href: "/cli" },
    { label: "Checks", href: "/checks" },
    { label: "Config", href: "/config" },
    { label: "CI", href: "/ci" },
    { label: "GitHub", href: github, icon: "github" },
  ],
  footerLinks: [
    { label: "See the rest of the Catalyst Forge shelf.", href: "https://catalystforge.com/tools/" },
    { label: "GitHub", href: github, icon: "github" },
  ],
  topics: [],
});
