importScripts("urlParser.js");

const CACHE_TTL_MS = 15 * 60 * 1000;
const MAX_CACHE_ENTRIES = 200;

const previewCache = new Map();
const inflightRequests = new Map();

function decodeXmlEntities(str) {
  return str
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&#x([0-9a-fA-F]+);/g, (_, hex) => String.fromCharCode(parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (_, dec) => String.fromCharCode(parseInt(dec, 10)));
}

function cleanText(str) {
  return decodeXmlEntities(str || "").replace(/\s+/g, " ").trim();
}

function extractXmlTag(xml, tagName) {
  const re = new RegExp(`<${tagName}(?:\\s[^>]*)?>([\\s\\S]*?)<\\/${tagName}>`, "i");
  const match = xml.match(re);
  return match ? cleanText(match[1]) : "";
}

function parseArxivAtomXml(xmlText) {
  const entryMatch = xmlText.match(/<entry>([\s\S]*?)<\/entry>/i);
  if (!entryMatch) return null;

  const entry = entryMatch[1];
  const title = extractXmlTag(entry, "title");
  if (!title) return null;

  const summary = extractXmlTag(entry, "summary");
  const publishedRaw = extractXmlTag(entry, "published");
  const published = publishedRaw ? publishedRaw.slice(0, 10) : "";

  const authors = [];
  const authorRe = /<author>[\s\S]*?<name>([\s\S]*?)<\/name>[\s\S]*?<\/author>/gi;
  let authorMatch;
  while ((authorMatch = authorRe.exec(entry)) !== null) {
    const name = cleanText(authorMatch[1]);
    if (name) authors.push(name);
  }

  const primaryCatMatch = entry.match(/<arxiv:primary_category[^>]*\bterm="([^"]+)"/i);
  const fallbackCatMatch = entry.match(/<category[^>]*\bterm="([^"]+)"/i);
  const category = (primaryCatMatch && primaryCatMatch[1]) || (fallbackCatMatch && fallbackCatMatch[1]) || "";

  const pdfMatch = entry.match(/<link[^>]*title="pdf"[^>]*href="([^"]+)"/i);
  const pdfUrl = pdfMatch ? pdfMatch[1].replace(/^http:/, "https:") : "";

  return { title, summary, published, authors, category, pdfUrl };
}

async function fetchJsonWithTimeout(url, options = {}, timeoutMs = 8000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, { ...options, signal: controller.signal });
    return res;
  } finally {
    clearTimeout(timer);
  }
}

async function fetchArxivMetadata(target) {
  const arxivUrl = `https://export.arxiv.org/api/query?id_list=${encodeURIComponent(target.id)}`;
  const hfPaperUrl = `https://huggingface.co/api/papers/${encodeURIComponent(target.baseId)}`;

  const [arxivResult, hfResult] = await Promise.allSettled([
    fetchJsonWithTimeout(arxivUrl).then(async (res) => {
      if (!res.ok) throw new Error(`arXiv HTTP ${res.status}`);
      return parseArxivAtomXml(await res.text());
    }),
    fetchJsonWithTimeout(hfPaperUrl).then(async (res) => {
      if (!res.ok) return null;
      return res.json();
    }),
  ]);

  const arxiv = arxivResult.status === "fulfilled" ? arxivResult.value : null;
  const hfPaper = hfResult.status === "fulfilled" ? hfResult.value : null;

  if (!arxiv && !hfPaper) {
    throw new Error("Paper metadata unavailable");
  }

  const authors =
    arxiv?.authors?.length
      ? arxiv.authors
      : Array.isArray(hfPaper?.authors)
        ? hfPaper.authors.map((a) => a.name).filter(Boolean)
        : [];

  let githubUrl = "";
  if (hfPaper?.githubRepo) {
    githubUrl = hfPaper.githubRepo.startsWith("http")
      ? hfPaper.githubRepo
      : `https://github.com/${hfPaper.githubRepo}`;
  }

  return {
    kind: "arxiv",
    id: target.id,
    url: target.url,
    title: arxiv?.title || hfPaper?.title || `arXiv:${target.id}`,
    description: arxiv?.summary || hfPaper?.summary || "No abstract available.",
    authors,
    published: arxiv?.published || (hfPaper?.publishedAt ? hfPaper.publishedAt.slice(0, 10) : ""),
    category: arxiv?.category || "",
    pdfUrl: arxiv?.pdfUrl || `https://arxiv.org/pdf/${target.id}`,
    upvotes: typeof hfPaper?.upvotes === "number" ? hfPaper.upvotes : null,
    githubUrl,
  };
}

function formatLicense(cardLicense) {
  if (!cardLicense) return "";
  if (Array.isArray(cardLicense)) return cardLicense[0] || "";
  return String(cardLicense);
}

async function fetchHuggingFaceMetadata(target) {
  const endpoint = target.kind === "hf_dataset" ? "datasets" : "models";
  const apiUrl = `https://huggingface.co/api/${endpoint}/${target.id}`;
  const res = await fetchJsonWithTimeout(apiUrl);

  if (!res.ok) {
    throw new Error(`Hugging Face HTTP ${res.status}`);
  }

  const data = await res.json();
  const tags = Array.isArray(data.tags) ? data.tags : [];
  const arxivTag = tags.find((t) => typeof t === "string" && t.startsWith("arxiv:"));
  const sizeTag = tags.find((t) => typeof t === "string" && t.startsWith("size_categories:"));

  const cardData = data.cardData || {};
  const license = formatLicense(cardData.license);
  const languages = Array.isArray(cardData.language)
    ? cardData.language.slice(0, 3).join(", ")
    : cardData.language || "";

  const baseModel = Array.isArray(cardData.base_model)
    ? cardData.base_model[0]
    : cardData.base_model || "";

  const descParts = [];
  if (data.pipeline_tag) descParts.push(`Task: ${data.pipeline_tag}`);
  if (data.library_name) descParts.push(`Library: ${data.library_name}`);
  if (baseModel) descParts.push(`Base: ${baseModel}`);
  if (languages) descParts.push(`Lang: ${languages}`);

  return {
    kind: target.kind,
    id: data.id || target.id,
    url: target.url,
    title: data.id || target.id,
    description:
      descParts.length > 0
        ? descParts.join(" · ")
        : `${target.kind === "hf_dataset" ? "Dataset" : "Model"} hosted on Hugging Face Hub.`,
    downloads: typeof data.downloads === "number" ? data.downloads : null,
    likes: typeof data.likes === "number" ? data.likes : null,
    pipelineTag: data.pipeline_tag || "",
    license,
    gated: Boolean(data.gated),
    sizeCategory: sizeTag ? sizeTag.replace("size_categories:", "") : "",
    arxivUrl: arxivTag ? `https://arxiv.org/abs/${arxivTag.replace("arxiv:", "")}` : "",
  };
}

async function fetchGitHubMetadata(target) {
  const { githubToken } = await chrome.storage.local.get(["githubToken"]);
  const headers = {
    Accept: "application/vnd.github+json",
  };
  if (githubToken && githubToken.trim()) {
    headers.Authorization = `Bearer ${githubToken.trim()}`;
  }

  const apiUrl = `https://api.github.com/repos/${encodeURIComponent(target.owner)}/${encodeURIComponent(target.repo)}`;
  const res = await fetchJsonWithTimeout(apiUrl, { headers });

  if (res.status === 403 || res.status === 429) {
    throw new Error("GitHub rate limit reached (add optional token in ML Lens popup)");
  }
  if (!res.ok) {
    throw new Error(`GitHub HTTP ${res.status}`);
  }

  const data = await res.json();
  return {
    kind: "github",
    id: data.full_name || target.id,
    url: data.html_url || target.url,
    title: data.full_name || target.id,
    description: data.description || "No repository description provided.",
    stars: typeof data.stargazers_count === "number" ? data.stargazers_count : 0,
    forks: typeof data.forks_count === "number" ? data.forks_count : 0,
    language: data.language || "",
    license: data.license?.spdx_id && data.license.spdx_id !== "NOASSERTION"
      ? data.license.spdx_id
      : data.license?.name || "",
    topics: Array.isArray(data.topics) ? data.topics.slice(0, 3) : [],
    updatedAt: data.updated_at ? data.updated_at.slice(0, 10) : "",
  };
}

function setCache(key, data) {
  if (previewCache.size >= MAX_CACHE_ENTRIES) {
    const oldestKey = previewCache.keys().next().value;
    previewCache.delete(oldestKey);
  }
  previewCache.set(key, { data, expiresAt: Date.now() + CACHE_TTL_MS });
}

async function resolvePreview(href) {
  const target = self.MLLensUrlParser.parseTargetUrl(href);
  if (!target) {
    return { supported: false };
  }

  const cached = previewCache.get(target.cacheKey);
  if (cached && cached.expiresAt > Date.now()) {
    return { supported: true, data: cached.data };
  }

  if (inflightRequests.has(target.cacheKey)) {
    const data = await inflightRequests.get(target.cacheKey);
    return { supported: true, data };
  }

  const promise = (async () => {
    let data;
    if (target.kind === "arxiv") {
      data = await fetchArxivMetadata(target);
    } else if (target.kind === "hf_model" || target.kind === "hf_dataset") {
      data = await fetchHuggingFaceMetadata(target);
    } else if (target.kind === "github") {
      data = await fetchGitHubMetadata(target);
    }
    setCache(target.cacheKey, data);
    return data;
  })();

  inflightRequests.set(target.cacheKey, promise);
  try {
    const data = await promise;
    return { supported: true, data };
  } finally {
    inflightRequests.delete(target.cacheKey);
  }
}

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  if (message?.action === "FETCH_PREVIEW" && message.href) {
    resolvePreview(message.href)
      .then((result) => sendResponse(result))
      .catch((err) => sendResponse({ supported: true, error: err.message || "Failed to load preview" }));
    return true;
  }
  return false;
});
