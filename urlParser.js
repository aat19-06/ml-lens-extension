// Shared URL parser for content scripts and background service worker.
(function (root) {
  const HF_RESERVED = new Set([
    "datasets",
    "spaces",
    "papers",
    "docs",
    "blog",
    "settings",
    "organizations",
    "pricing",
    "tasks",
    "collections",
    "chat",
    "models",
    "login",
    "join",
    "enterprise",
    "spaces-leaderboard",
    "leaderboard",
  ]);

  const GH_RESERVED = new Set([
    "features",
    "marketplace",
    "explore",
    "topics",
    "trending",
    "collections",
    "sponsors",
    "settings",
    "notifications",
    "pulls",
    "issues",
    "codespaces",
    "orgs",
    "users",
    "login",
    "signup",
    "pricing",
    "about",
    "enterprise",
    "apps",
    "security",
    "site",
    "search",
    "new",
  ]);

  const NEW_ARXIV_RE = /^(\d{4}\.\d{4,5})(v\d+)?$/i;
  const OLD_ARXIV_RE = /^([a-z-]+(?:\.[a-z-]+)?\/\d{7})(v\d+)?$/i;

  function extractArxivId(raw) {
    const cleaned = raw.replace(/\.pdf$/i, "").replace(/\/+$/, "");
    if (NEW_ARXIV_RE.test(cleaned)) return cleaned;
    if (OLD_ARXIV_RE.test(cleaned)) return cleaned;
    return null;
  }

  function parseTargetUrl(href) {
    let url;
    try {
      url = new URL(href);
    } catch {
      return null;
    }

    if (url.protocol !== "http:" && url.protocol !== "https:") return null;

    const host = url.hostname.toLowerCase().replace(/^www\./, "");
    const segments = url.pathname.split("/").filter(Boolean);

    // 1. arXiv & ar5iv & HF Papers
    if (host === "arxiv.org" || host === "export.arxiv.org" || host === "ar5iv.labs.arxiv.org") {
      if (segments.length >= 2 && ["abs", "pdf", "html"].includes(segments[0].toLowerCase())) {
        const rest = segments.slice(1).join("/");
        const arxivId = extractArxivId(rest);
        if (arxivId) {
          return {
            kind: "arxiv",
            id: arxivId,
            baseId: arxivId.replace(/v\d+$/i, ""),
            cacheKey: `arxiv:${arxivId.toLowerCase()}`,
            url: `https://arxiv.org/abs/${arxivId}`,
          };
        }
      }
      return null;
    }

    // 2. Hugging Face
    if (host === "huggingface.co" || host === "hf.co") {
      if (segments.length === 0) return null;

      if (segments[0] === "papers" && segments[1]) {
        const arxivId = extractArxivId(segments[1]);
        if (arxivId) {
          return {
            kind: "arxiv",
            id: arxivId,
            baseId: arxivId.replace(/v\d+$/i, ""),
            cacheKey: `arxiv:${arxivId.toLowerCase()}`,
            url: `https://arxiv.org/abs/${arxivId}`,
          };
        }
        return null;
      }

      if (segments[0] === "datasets") {
        if (segments.length === 2) {
          const repoId = segments[1];
          return {
            kind: "hf_dataset",
            id: repoId,
            cacheKey: `hf_dataset:${repoId.toLowerCase()}`,
            url: `https://huggingface.co/datasets/${repoId}`,
          };
        }
        if (segments.length >= 3 && !["tree", "blob", "discussions"].includes(segments[2])) {
          const repoId = `${segments[1]}/${segments[2]}`;
          return {
            kind: "hf_dataset",
            id: repoId,
            cacheKey: `hf_dataset:${repoId.toLowerCase()}`,
            url: `https://huggingface.co/datasets/${repoId}`,
          };
        }
        return null;
      }

      if (segments.length >= 2 && !HF_RESERVED.has(segments[0].toLowerCase())) {
        const repoId = `${segments[0]}/${segments[1]}`;
        return {
          kind: "hf_model",
          id: repoId,
          cacheKey: `hf_model:${repoId.toLowerCase()}`,
          url: `https://huggingface.co/${repoId}`,
        };
      }
      return null;
    }

    // 3. GitHub Repositories
    if (host === "github.com") {
      if (segments.length < 2) return null;
      const owner = segments[0];
      const repo = segments[1].replace(/\.git$/i, "");
      if (!owner || !repo || GH_RESERVED.has(owner.toLowerCase())) return null;

      const fullName = `${owner}/${repo}`;
      return {
        kind: "github",
        id: fullName,
        owner,
        repo,
        cacheKey: `github:${fullName.toLowerCase()}`,
        url: `https://github.com/${fullName}`,
      };
    }

    return null;
  }

  root.MLLensUrlParser = { parseTargetUrl };
})(typeof self !== "undefined" ? self : window);
