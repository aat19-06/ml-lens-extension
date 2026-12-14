# ML Lens

A Chrome / Edge (Manifest V3) browser extension that previews **arXiv**, **Hugging Face**, and **GitHub** links on hover and saves them to a unified **ML Reading List**.

![ML Lens Preview](assets/preview.png)

## Features

- **Unified Hover Preview Cards** (Shadow DOM isolated):
  - **arXiv Papers** (`arxiv.org`, `ar5iv`, `huggingface.co/papers/...`): Title, authors, publication date, primary category, abstract, Hugging Face upvotes, PDF link, and linked GitHub code repository (when available).
  - **Hugging Face Models & Datasets** (`huggingface.co/...`): Download count, likes, pipeline task, library, license, language, dataset size category, and linked arXiv paper (when tagged).
  - **GitHub Repositories** (`github.com/owner/repo`): Stars, forks, primary language, license, topics, and description.
- **ML Reading List Popup**:
  - Save items directly from any hover card.
  - Search and filter by type (`All`, `Papers`, `HF`, `GitHub`).
  - Export filtered items as Markdown (`Copy Markdown`).
  - Toggle hover previews on/off anytime and optionally set a GitHub personal access token to raise API rate limits.

## Install Locally (Developer Mode)

1. Open `chrome://extensions` (or `edge://extensions`).
2. Enable **Developer mode**.
3. Click **Load unpacked** and select this `ml-lens-extension` folder.
4. *(Optional)* Open `demo-links.html` via a local HTTP server (`python -m http.server 8000`) or enable **Allow access to file URLs** in extension details to test locally.

## Privacy

- All saved reading-list items and settings stay locally in `chrome.storage.local`.
- Metadata lookups only call public APIs (`export.arxiv.org`, `huggingface.co/api`, `api.github.com`) when you hover over a matching link.
