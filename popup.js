const hoverToggle = document.getElementById("hoverToggle");
const searchInput = document.getElementById("searchInput");
const listContainer = document.getElementById("listContainer");
const countLabel = document.getElementById("countLabel");
const exportBtn = document.getElementById("exportBtn");
const tokenInput = document.getElementById("tokenInput");
const saveTokenBtn = document.getElementById("saveTokenBtn");
const tabButtons = document.querySelectorAll(".tab");

let readingList = [];
let activeFilter = "all";

const KIND_LABELS = {
  arxiv: "arXiv",
  hf_model: "HF Model",
  hf_dataset: "HF Dataset",
  github: "GitHub",
};

function matchesFilter(item) {
  if (activeFilter === "arxiv" && item.kind !== "arxiv") return false;
  if (activeFilter === "github" && item.kind !== "github") return false;
  if (activeFilter === "hf" && item.kind !== "hf_model" && item.kind !== "hf_dataset") {
    return false;
  }

  const q = searchInput.value.trim().toLowerCase();
  if (!q) return true;
  return (
    (item.title || "").toLowerCase().includes(q) ||
    (item.id || "").toLowerCase().includes(q) ||
    (item.subtitle || "").toLowerCase().includes(q)
  );
}

function renderList() {
  const filtered = readingList.filter(matchesFilter);
  countLabel.textContent = `${readingList.length} saved`;
  listContainer.textContent = "";

  if (filtered.length === 0) {
    const empty = document.createElement("div");
    empty.className = "empty";
    empty.textContent =
      readingList.length === 0
        ? "No saved items yet. Hover any arXiv, Hugging Face, or GitHub link and click '+ Save'."
        : "No items match your filter.";
    listContainer.appendChild(empty);
    return;
  }

  filtered.forEach((item) => {
    const row = document.createElement("div");
    row.className = "item";

    const main = document.createElement("div");
    main.className = "item-main";

    const meta = document.createElement("div");
    meta.className = "item-meta";

    const badge = document.createElement("span");
    badge.className = `badge badge-${item.kind}`;
    badge.textContent = KIND_LABELS[item.kind] || item.kind;
    meta.appendChild(badge);

    if (item.subtitle) {
      const sub = document.createElement("span");
      sub.className = "sub";
      sub.textContent = item.subtitle;
      meta.appendChild(sub);
    }

    const link = document.createElement("a");
    link.className = "item-title";
    link.href = item.url;
    link.target = "_blank";
    link.rel = "noopener noreferrer";
    link.textContent = item.title || item.id;

    main.append(meta, link);

    const removeBtn = document.createElement("button");
    removeBtn.type = "button";
    removeBtn.className = "remove-btn";
    removeBtn.title = "Remove";
    removeBtn.textContent = "×";
    removeBtn.addEventListener("click", () => removeItem(item.url));

    row.append(main, removeBtn);
    listContainer.appendChild(row);
  });
}

async function removeItem(url) {
  readingList = readingList.filter((item) => item.url !== url);
  await chrome.storage.local.set({ readingList });
  renderList();
}

async function init() {
  const stored = await chrome.storage.local.get([
    "hoverEnabled",
    "readingList",
    "githubToken",
  ]);
  hoverToggle.checked = stored.hoverEnabled !== false;
  readingList = Array.isArray(stored.readingList) ? stored.readingList : [];
  if (stored.githubToken) tokenInput.value = stored.githubToken;
  renderList();
}

hoverToggle.addEventListener("change", async () => {
  await chrome.storage.local.set({ hoverEnabled: hoverToggle.checked });
});

searchInput.addEventListener("input", renderList);

tabButtons.forEach((btn) => {
  btn.addEventListener("click", () => {
    tabButtons.forEach((b) => b.classList.remove("active"));
    btn.classList.add("active");
    activeFilter = btn.dataset.filter;
    renderList();
  });
});

saveTokenBtn.addEventListener("click", async () => {
  await chrome.storage.local.set({ githubToken: tokenInput.value.trim() });
  saveTokenBtn.textContent = "Saved!";
  setTimeout(() => {
    saveTokenBtn.textContent = "Save";
  }, 1500);
});

exportBtn.addEventListener("click", async () => {
  const filtered = readingList.filter(matchesFilter);
  if (filtered.length === 0) return;

  const md = filtered
    .map((item) => `- **[${KIND_LABELS[item.kind] || item.kind}]** [${item.title}](${item.url})`)
    .join("\n");

  await navigator.clipboard.writeText(md);
  exportBtn.textContent = "Copied!";
  setTimeout(() => {
    exportBtn.textContent = "Copy Markdown";
  }, 1500);
});

init();
