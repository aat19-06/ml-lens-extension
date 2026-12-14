(() => {
  if (window.__mlLensLoaded) return;
  window.__mlLensLoaded = true;

  let hoverEnabled = true;
  let savedUrls = new Set();

  chrome.storage.local.get(["hoverEnabled", "readingList"], (res) => {
    hoverEnabled = res.hoverEnabled !== false;
    const list = Array.isArray(res.readingList) ? res.readingList : [];
    savedUrls = new Set(list.map((item) => item.url));
  });

  chrome.storage.onChanged.addListener((changes) => {
    if (changes.hoverEnabled) {
      hoverEnabled = changes.hoverEnabled.newValue !== false;
      if (!hoverEnabled) hideCard();
    }
    if (changes.readingList) {
      const list = Array.isArray(changes.readingList.newValue) ? changes.readingList.newValue : [];
      savedUrls = new Set(list.map((item) => item.url));
      if (currentCardData && saveBtnEl) {
        updateSaveButton(saveBtnEl, currentCardData.url);
      }
    }
  });

  // Shadow DOM container so page CSS cannot break the hover card
  const host = document.createElement("div");
  host.id = "ml-lens-shadow-host";
  Object.assign(host.style, {
    position: "fixed",
    top: "0px",
    left: "0px",
    zIndex: "2147483647",
    pointerEvents: "none",
  });

  const shadow = host.attachShadow({ mode: "open" });
  const style = document.createElement("style");
  style.textContent = `
    .card {
      position: fixed;
      width: 340px;
      max-width: calc(100vw - 24px);
      background: #0f172a;
      color: #f8fafc;
      border: 1px solid #334155;
      border-radius: 12px;
      box-shadow: 0 16px 40px rgba(2, 6, 23, 0.45);
      padding: 12px 14px;
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
      font-size: 12.5px;
      line-height: 1.45;
      pointer-events: auto;
      display: none;
      box-sizing: border-box;
    }
    .card.visible {
      display: block;
    }
    .top-row {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      margin-bottom: 6px;
    }
    .badge {
      font-size: 10.5px;
      font-weight: 700;
      letter-spacing: 0.03em;
      text-transform: uppercase;
      padding: 2px 7px;
      border-radius: 999px;
    }
    .badge-arxiv { background: #991b1b; color: #fee2e2; }
    .badge-hf_model { background: #854d0e; color: #fef9c3; }
    .badge-hf_dataset { background: #065f46; color: #d1fae5; }
    .badge-github { background: #1e40af; color: #dbeafe; }
    .metric {
      font-size: 11px;
      font-weight: 600;
      color: #94a3b8;
    }
    .title {
      display: block;
      font-size: 13.5px;
      font-weight: 700;
      color: #f8fafc;
      text-decoration: none;
      margin-bottom: 4px;
      word-break: break-word;
    }
    .title:hover {
      color: #38bdf8;
    }
    .subline {
      font-size: 11px;
      color: #94a3b8;
      margin-bottom: 6px;
    }
    .pills {
      display: flex;
      flex-wrap: wrap;
      gap: 5px;
      margin-bottom: 7px;
    }
    .pill {
      font-size: 10.5px;
      background: #1e293b;
      color: #cbd5e1;
      border: 1px solid #334155;
      border-radius: 5px;
      padding: 1px 6px;
    }
    .desc {
      margin: 0 0 10px;
      color: #cbd5e1;
      font-size: 12px;
      display: -webkit-box;
      -webkit-line-clamp: 4;
      -webkit-box-orient: vertical;
      overflow: hidden;
    }
    .actions {
      display: flex;
      align-items: center;
      gap: 6px;
      flex-wrap: wrap;
      border-top: 1px solid #1e293b;
      padding-top: 8px;
    }
    .btn {
      border: 1px solid #334155;
      background: #1e293b;
      color: #f8fafc;
      border-radius: 6px;
      padding: 4px 9px;
      font-size: 11px;
      font-weight: 600;
      cursor: pointer;
      text-decoration: none;
      display: inline-flex;
      align-items: center;
      gap: 4px;
      font-family: inherit;
    }
    .btn:hover {
      background: #334155;
    }
    .btn-save.saved {
      background: #065f46;
      border-color: #10b981;
      color: #ecfdf5;
    }
    .btn-accent {
      background: #0f766e;
      border-color: #14b8a6;
      color: #f0fdfa;
    }
    .btn-accent:hover {
      background: #115e59;
    }
    .loading, .error {
      color: #94a3b8;
      font-size: 12px;
      padding: 6px 0;
    }
    .error {
      color: #fca5a5;
    }
  `;

  const cardEl = document.createElement("div");
  cardEl.className = "card";
  shadow.append(style, cardEl);

  function ensureHostMounted() {
    if (!document.body.contains(host)) {
      document.body.appendChild(host);
    }
  }

  let activeLink = null;
  let openTimer = null;
  let closeTimer = null;
  let cardHovered = false;
  let currentRequestHref = null;
  let currentCardData = null;
  let saveBtnEl = null;

  function formatCompactNumber(n) {
    if (typeof n !== "number") return "";
    if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M`;
    if (n >= 1_000) return `${(n / 1_000).toFixed(1)}k`;
    return String(n);
  }

  function positionCard(rect) {
    const cardWidth = 340;
    const cardHeight = cardEl.offsetHeight || 220;
    const margin = 10;

    let left = rect.left;
    if (left + cardWidth > window.innerWidth - margin) {
      left = window.innerWidth - cardWidth - margin;
    }
    if (left < margin) left = margin;

    let top = rect.bottom + 8;
    if (top + cardHeight > window.innerHeight - margin) {
      top = rect.top - cardHeight - 8;
    }
    if (top < margin) top = margin;

    cardEl.style.left = `${Math.round(left)}px`;
    cardEl.style.top = `${Math.round(top)}px`;
  }

  function hideCard() {
    clearTimeout(openTimer);
    clearTimeout(closeTimer);
    activeLink = null;
    currentRequestHref = null;
    currentCardData = null;
    saveBtnEl = null;
    cardEl.classList.remove("visible");
  }

  function scheduleClose() {
    clearTimeout(closeTimer);
    closeTimer = setTimeout(() => {
      if (!cardHovered && !activeLink) {
        hideCard();
      }
    }, 220);
  }

  function updateSaveButton(btn, url) {
    const isSaved = savedUrls.has(url);
    btn.classList.toggle("saved", isSaved);
    btn.textContent = isSaved ? "Saved ✓" : "+ Save";
  }

  async function toggleSaveItem(data, btn) {
    const res = await chrome.storage.local.get(["readingList"]);
    const list = Array.isArray(res.readingList) ? res.readingList : [];
    const exists = list.some((item) => item.url === data.url);

    let nextList;
    if (exists) {
      nextList = list.filter((item) => item.url !== data.url);
    } else {
      nextList = [
        {
          kind: data.kind,
          id: data.id,
          url: data.url,
          title: data.title,
          subtitle:
            data.category ||
            data.pipelineTag ||
            data.language ||
            (data.kind === "hf_dataset" ? "dataset" : ""),
          savedAt: new Date().toISOString(),
        },
        ...list,
      ];
    }

    await chrome.storage.local.set({ readingList: nextList });
    savedUrls = new Set(nextList.map((item) => item.url));
    updateSaveButton(btn, data.url);
  }

  function renderLoading(kind) {
    cardEl.textContent = "";
    const badgeLabels = {
      arxiv: "arXiv Paper",
      hf_model: "HF Model",
      hf_dataset: "HF Dataset",
      github: "GitHub Repo",
    };

    const top = document.createElement("div");
    top.className = "top-row";
    const badge = document.createElement("span");
    badge.className = `badge badge-${kind}`;
    badge.textContent = badgeLabels[kind] || "ML Link";
    top.appendChild(badge);

    const msg = document.createElement("div");
    msg.className = "loading";
    msg.textContent = "Fetching metadata...";

    cardEl.append(top, msg);
    cardEl.classList.add("visible");
  }

  function renderError(text) {
    cardEl.textContent = "";
    const msg = document.createElement("div");
    msg.className = "error";
    msg.textContent = text;
    cardEl.appendChild(msg);
    cardEl.classList.add("visible");
  }

  function renderCard(data) {
    currentCardData = data;
    cardEl.textContent = "";

    const badgeLabels = {
      arxiv: "arXiv Paper",
      hf_model: "HF Model",
      hf_dataset: "HF Dataset",
      github: "GitHub",
    };

    // Header row
    const topRow = document.createElement("div");
    topRow.className = "top-row";

    const badge = document.createElement("span");
    badge.className = `badge badge-${data.kind}`;
    badge.textContent = badgeLabels[data.kind] || data.kind;
    topRow.appendChild(badge);

    const metric = document.createElement("span");
    metric.className = "metric";
    if (data.kind === "github") {
      metric.textContent = `★ ${formatCompactNumber(data.stars)} · ⑂ ${formatCompactNumber(data.forks)}`;
    } else if (data.kind === "hf_model" || data.kind === "hf_dataset") {
      const parts = [];
      if (data.downloads !== null) parts.push(`↓ ${formatCompactNumber(data.downloads)}`);
      if (data.likes !== null) parts.push(`♥ ${formatCompactNumber(data.likes)}`);
      metric.textContent = parts.join(" · ");
    } else if (data.kind === "arxiv") {
      const parts = [];
      if (data.upvotes !== null) parts.push(`▲ ${data.upvotes} HF upvotes`);
      if (data.published) parts.push(data.published);
      metric.textContent = parts.join(" · ");
    }
    topRow.appendChild(metric);

    // Title
    const titleEl = document.createElement("a");
    titleEl.className = "title";
    titleEl.href = data.url;
    titleEl.target = "_blank";
    titleEl.rel = "noopener noreferrer";
    titleEl.textContent = data.title;

    cardEl.append(topRow, titleEl);

    // Authors subline for papers
    if (data.kind === "arxiv" && Array.isArray(data.authors) && data.authors.length > 0) {
      const sub = document.createElement("div");
      sub.className = "subline";
      const shown = data.authors.slice(0, 3).join(", ");
      sub.textContent = data.authors.length > 3 ? `${shown} et al.` : shown;
      cardEl.appendChild(sub);
    }

    // Metadata pills
    const pills = [];
    if (data.category) pills.push(data.category);
    if (data.pipelineTag) pills.push(data.pipelineTag);
    if (data.language) pills.push(data.language);
    if (data.license) pills.push(`License: ${data.license}`);
    if (data.sizeCategory) pills.push(`Rows: ${data.sizeCategory}`);
    if (data.gated) pills.push("Gated");
    if (Array.isArray(data.topics)) {
      data.topics.forEach((t) => pills.push(`#${t}`));
    }

    if (pills.length > 0) {
      const pillsEl = document.createElement("div");
      pillsEl.className = "pills";
      pills.slice(0, 5).forEach((text) => {
        const pill = document.createElement("span");
        pill.className = "pill";
        pill.textContent = text;
        pillsEl.appendChild(pill);
      });
      cardEl.appendChild(pillsEl);
    }

    // Description
    const descEl = document.createElement("p");
    descEl.className = "desc";
    descEl.textContent = data.description;
    cardEl.appendChild(descEl);

    // Actions
    const actionsEl = document.createElement("div");
    actionsEl.className = "actions";

    const saveBtn = document.createElement("button");
    saveBtn.type = "button";
    saveBtn.className = "btn btn-save";
    updateSaveButton(saveBtn, data.url);
    saveBtn.addEventListener("click", () => toggleSaveItem(data, saveBtn));
    saveBtnEl = saveBtn;
    actionsEl.appendChild(saveBtn);

    if (data.pdfUrl) {
      const pdfLink = document.createElement("a");
      pdfLink.className = "btn";
      pdfLink.href = data.pdfUrl;
      pdfLink.target = "_blank";
      pdfLink.rel = "noopener noreferrer";
      pdfLink.textContent = "PDF";
      actionsEl.appendChild(pdfLink);
    }

    if (data.githubUrl) {
      const codeLink = document.createElement("a");
      codeLink.className = "btn btn-accent";
      codeLink.href = data.githubUrl;
      codeLink.target = "_blank";
      codeLink.rel = "noopener noreferrer";
      codeLink.textContent = "Code Repo ↗";
      actionsEl.appendChild(codeLink);
    }

    if (data.arxivUrl) {
      const paperLink = document.createElement("a");
      paperLink.className = "btn btn-accent";
      paperLink.href = data.arxivUrl;
      paperLink.target = "_blank";
      paperLink.rel = "noopener noreferrer";
      paperLink.textContent = "arXiv Paper ↗";
      actionsEl.appendChild(paperLink);
    }

    cardEl.appendChild(actionsEl);
    cardEl.classList.add("visible");
  }

  cardEl.addEventListener("mouseenter", () => {
    cardHovered = true;
    clearTimeout(closeTimer);
  });

  cardEl.addEventListener("mouseleave", () => {
    cardHovered = false;
    scheduleClose();
  });

  document.addEventListener(
    "mouseover",
    (event) => {
      if (!hoverEnabled) return;
      if (event.target === host || host.contains(event.target)) return;

      const link = event.target.closest?.("a[href]");
      if (!link) return;

      const parsed = window.MLLensUrlParser?.parseTargetUrl(link.href);
      if (!parsed) return;

      clearTimeout(closeTimer);
      if (activeLink === link && cardEl.classList.contains("visible")) return;

      activeLink = link;
      clearTimeout(openTimer);

      openTimer = setTimeout(async () => {
        if (activeLink !== link) return;
        ensureHostMounted();
        const rect = link.getBoundingClientRect();
        currentRequestHref = link.href;

        renderLoading(parsed.kind);
        positionCard(rect);

        try {
          const response = await chrome.runtime.sendMessage({
            action: "FETCH_PREVIEW",
            href: link.href,
          });
          if (currentRequestHref !== link.href) return;

          if (!response || !response.supported) {
            hideCard();
            return;
          }
          if (response.error) {
            renderError(response.error);
            positionCard(rect);
            return;
          }
          renderCard(response.data);
          positionCard(rect);
        } catch {
          if (currentRequestHref === link.href) {
            renderError("Could not fetch preview.");
            positionCard(rect);
          }
        }
      }, 280);
    },
    true
  );

  document.addEventListener(
    "mouseout",
    (event) => {
      if (!activeLink) return;
      const related = event.relatedTarget;
      if (related && (activeLink.contains(related) || related === host || host.contains(related))) {
        return;
      }
      if (event.target === activeLink || activeLink.contains(event.target)) {
        clearTimeout(openTimer);
        activeLink = null;
        scheduleClose();
      }
    },
    true
  );

  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape") {
      hideCard();
    }
  });
})();
