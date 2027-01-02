<p align="center"><img src="docs/banner.svg" width="100%" alt="CodePulse — Local code review and security assistant"></p>

<p align="center"><strong>Creator & Developer</strong> &nbsp; Raghuvaran · <a href="https://github.com/ragucreation">@ragucreation</a></p>

<p align="center">
  <a href="#guide-pdf">Guide PDF</a> &middot; <a href="#video-walkthroughs">Videos</a> &middot; <a href="#quick-start">Install</a> · <a href="#first-review">Try a sample</a> · <a href="#screenshots">Screenshots</a> · <a href="#tools-and-technologies">Tools</a> · <a href="#ai-and-privacy">AI & privacy</a> · <a href="#development">Development</a>
</p>

CodePulse turns a source ZIP into a review you can follow from a project overview down to a single line. Run local checks, inspect the evidence, and decide which findings need work. An optional AI assistant explains selected results. You can run your first review without an API key.

![Project overview showing scan coverage, priority findings, a risk map and scanner status](docs/screenshots/overview.png)

## Guide PDF

**[View PDF](guide/CodePulse-Guide.pdf)** · **[Download PDF](https://github.com/ragucreation/code_pluse-ai/raw/refs/heads/main/guide/CodePulse-Guide.pdf)** · [Guide folder](guide/)

Follow the 10-page Windows guide to install CodePulse, scan the sample ZIP, inspect flagged lines and export your first report. Turn to page 10 for privacy settings and troubleshooting.

## Video walkthroughs

### Ten Minutes to Release

Checkout says the order went through. The order list is empty. With ten minutes left before release, follow the trail from the Buy button to the database call in CodePulse.

https://github.com/user-attachments/assets/7ba8ce69-4d91-4cdb-994d-480c3c9b25cd

[Download Ten Minutes to Release](guide/CodePulse-Deadline.mp4?raw=true) · 30 seconds

### CodePulse in action

Follow a sample order from ZIP upload to flagged lines, Data Flow and Guided Code Tour.

https://github.com/user-attachments/assets/49248224-864f-4911-9d6f-d019c782618f

[Download the narrated walkthrough](guide/CodePulse-Story.mp4?raw=true) · 30 seconds

### Launch video

See the review workspace, scanner results and report in a short visual tour.

https://github.com/user-attachments/assets/0aa8b0dd-7738-4caa-8b37-56d878e16737

[Download the launch video](guide/CodePulse-Launch.mp4?raw=true) · 30 seconds

## Quick start

These instructions target **Windows PowerShell**. Use Python 3.12, Node.js 22.22 with npm, Git, and [Gitleaks 8.28.0](https://github.com/gitleaks/gitleaks/releases/tag/v8.28.0). Put the extracted gitleaks.exe on PATH or in the project's `.tools` directory. The Python requirements install Ruff, Bandit and Semgrep. npm installs ESLint and the frontend dependencies.

```powershell
git clone https://github.com/ragucreation/code_pluse-ai.git
Set-Location code_pluse-ai

py -3.12 -m venv .venv
.\.venv\Scripts\python.exe -m pip install --upgrade pip
.\.venv\Scripts\python.exe -m pip install -r requirements.txt

npm.cmd ci
npm.cmd run build
.\.venv\Scripts\python.exe -m uvicorn app:app --host 127.0.0.1 --port 8000
```

Open **[CodePulse](http://127.0.0.1:8000/)**. Keep the terminal open. FastAPI serves the compiled interface and the API on the same port. On subsequent launches, run the final command from the repository root. Rebuild after frontend changes. Stop the server with Ctrl+C.

## First review

1. Choose **New chat** and upload [CodePulse-orders.zip](samples/CodePulse-orders.zip). This small, intentionally incomplete example contains a React button, a Python endpoint and a database call. It is input for static review, not a runnable store.
2. Read the validation result and choose **Run scan**. Follow the progress indicator, then check **Overview** for incomplete tools or excluded files.
3. Open **Result** and select a finding. Check the scanner, rule, file, line and message. Open the file to inspect available context. **My Tasks** tracks work independently of the scan. Assignments are local labels.
4. In **Data Flow**, choose **Guided Code Tour**. Pick a starting step, move between related snippets and leave notes. The diagram infers relationships from source. It cannot establish the exact runtime order.
5. Open **Report**, review the optional AI commentary, then export PDF, Word, HTML or JSON. Filters narrow the on-screen findings. Downloads contain the full report.
6. Return through **Scan History → Continue Review** to resume a saved position in this browser.

Try [the seven-file mixed project](samples/CodePulse-mind-map.zip) for the overview shown above or [the 50-file demo](samples/CodePulse-demo.zip) for filtering and review practice.

## Screenshots

These images show the built application with local sample scan results in a separate browser profile. The capture uses replayed scanner results and simulated upload validation. No personal projects or live AI conversations appear here.

| Upload and validation | Report and export |
| --- | --- |
| [![Upload a project ZIP](docs/screenshots/upload.png)](docs/screenshots/upload.png) | [![Read a scan report](docs/screenshots/report.png)](docs/screenshots/report.png) |

### Follow a request through the code

![Data flow for the sample order project](docs/screenshots/workflow.png)

<details>
<summary>Open the guided walkthrough</summary>

![Code tour showing the current step and local notes](docs/screenshots/tour.png)

![Code viewer with sample order code](docs/screenshots/code.png)

</details>

## How it works

```mermaid
flowchart LR
    A[Source ZIP] --> B{Validate}
    B -->|Rejected| C[File and reason]
    B -->|Accepted| D[Local scanners]
    D --> E[Findings and coverage]
    E --> F[Review workspace]
    F --> G[Report]
    F -->|Optional| H[AI explanation]
    H -->|If included| G
```

## Tools and technologies

A ZIP scan reads source files without running the uploaded application. CodePulse selects checks by file type. Start with **Overview** to see which tools finished, then open **Result** to read the rule, file, line and message behind each finding.

### What runs automatically?

| Tool | What is it? | What does CodePulse check? |
| --- | --- | --- |
| **[Ruff](https://docs.astral.sh/ruff/)** | A Python linter that flags likely mistakes and hard-to-maintain code. | The ZIP pipeline selects `E4`, `E7`, `E9`, `F` and `C901`. Examples include unused imports, undefined names and functions with too many decision paths. |
| **[ESLint](https://eslint.org/)** | A rule-based checker for JavaScript. The TypeScript ESLint parser lets it read TypeScript too. | For JS, JSX, MJS, CJS, TS and TSX, it flags unreachable code, duplicate keys or imports, debugger statements, constant conditions, loose equality and complexity above 10. See the [seven rules](scripts/lint.mjs). |
| **[Bandit](https://bandit.readthedocs.io/)** | A Python security scanner that examines the structure of source code. | CodePulse enables only [B101](https://bandit.readthedocs.io/en/latest/plugins/b101_assert_used.html), which flags `assert` statements. Python can remove assertions in optimized runs. Check whether the application relies on one for a required validation step. |
| **[Semgrep](https://semgrep.dev/docs/)** | A static analysis tool that matches code against patterns. | Two [local rules](scripts/quality.yml) look for conditional expressions that return the same value on both sides in Python and JavaScript or TypeScript. These are logic checks. |
| **[Gitleaks](https://github.com/gitleaks/gitleaks)** | A scanner for text that resembles a credential or secret. | It checks temporary copies of accepted text files and hides matched values. It does not inspect Git history. A possible secret or incomplete secret check can prevent a source preview. |

**Reading a result.** Suppose Semgrep flags `isMember ? 10 : 10`. Both branches return 10. Check the pricing requirement before editing. If everyone gets the same discount, simplify the expression. If members should get a different rate, correct the values and test both cases.

### What needs your input?

| Feature | What is it? | How to use it |
| --- | --- | --- |
| **[OSV](https://osv.dev/)** | An open database of published vulnerabilities in software packages. | Local dependency checks read manifests. In **Security > Dependencies**, select exact package versions to look up online. A range without a resolved version can remain unchecked. Local only blocks the online lookup. |
| **[OWASP Top 10](https://owasp.org/www-project-top-ten/)** | A list of common web application security risks that guides manual review. | Record your assessment and notes in **Security**. For access control, document which users should be able to open a record and what evidence you checked. Marking a category reviewed records a decision without running another test. |
| **AI assistant** | An optional language model that explains findings and suggests changes. | Choose Gemini, Claude, OpenAI, Ollama or a local OpenAI-compatible server. Review the proposed change against the source and run your tests before accepting it. |

### What powers the app?

| Area | Tools and their roles |
| --- | --- |
| Browser interface | **React 19** builds interactive components. **React DOM** displays them in the browser. **TypeScript** checks types during the build. |
| Layout and motion | **Tailwind CSS** styles the workspace. **clsx** combines conditional styles and **tailwind-merge** resolves conflicting classes. **Lucide** supplies icons, **Motion** animates transitions and **react-markdown** displays formatted AI replies. |
| Data Flow | **Dagre** positions connected steps in the diagram. The [import parser](scripts/imports.mjs) helps identify file relationships. Use the source to confirm the inferred path. |
| Build and automation | **npm** installs JavaScript dependencies. **Node.js** runs the lint and parsing scripts. **Vite** bundles the interface. The [Python CLI](scripts/codepulse_ci.py) runs checks from a terminal or CI job. |
| Local server | **Python** coordinates the scanners. **FastAPI** defines the API, **Pydantic** validates structured inputs and **Uvicorn** runs the server. Scan progress arrives as newline-delimited JSON. |
| Configuration and connections | **python-dotenv** loads local settings from `.env`. **HTTPX** sends requests to configured providers and OSV. On Windows, **pywin32** gives the app access to Windows data protection for stored provider keys. |
| Saved reviews | **SQLite** stores local summaries and settings. **IndexedDB** keeps detailed review data in the browser profile. A summary alone cannot restore the original source. |
| Reports | **ReportLab** creates PDFs and **python-docx** creates editable Word documents. HTML is available for browser viewing and JSON for further processing. |

See the [ZIP pipeline](backend/review.py), [Python requirements](requirements.txt) and [JavaScript dependencies](package.json) for the exact configuration.

The quality gate evaluates displayed findings against configured thresholds. A partial scan cannot pass. Check coverage before interpreting a low count. Reports are limited to the first 200 findings. See the [technical handover](docs/HANDOVER.md) for the API and workflow.

## AI and privacy

Use **Settings → AI provider** to choose Gemini, Claude, OpenAI, Ollama or a local OpenAI-compatible server. Local servers must already be running with a suitable model. Default ports are 11434 for Ollama and 1234 for the compatible server.

For cloud providers, use the Windows settings UI or set the matching environment variable in a local `.env` file. Restart the server after changing environment settings.

| Optional variable | Purpose |
| --- | --- |
| `GEMINI_API_KEY` | Gemini requests |
| `ANTHROPIC_API_KEY` | Claude requests |
| `OPENAI_API_KEY` | OpenAI requests |
| `CODEPULSE_PASSWORD` | Require a shared local login with username `codepulse` |

- **Local only** blocks cloud AI and online advisory checks. Turn on **AI preview** to inspect outgoing prompts. Global chat can use project names and scan summaries.
- **Review these lines** asks before sharing an excerpt. **Fix File** can send an entire selected file after confirmation. Review suggested edits before using them.
- The browser can retain source, previews, messages, reviews, bookmarks and tour notes. A summary-only database record cannot reconstruct missing code. Treat AI commentary as potentially sensitive because it may contain chat questions or quoted source.
- Use trusted, authorized inputs on a private workstation. Uploaded projects are analyzed statically. There is no OS-level scanner sandbox or per-user tenant isolation. Keep the service on loopback. A passing gate is not a security certification.

## Development

| Path | Contents |
| --- | --- |
| [app.py](app.py) and [backend/](backend/) | API, archive validation, scanner orchestration, policies, providers and exports |
| [src/](src/) and [public/](public/) | Workspace, code viewer, project diagrams, reports and assets |
| [scripts/](scripts/) | CLI, JS parsing, lint runner, Semgrep rules and optional AI evaluation |
| [tests/](tests/) | Backend regression tests |
| [evaluation/accuracy.md](evaluation/accuracy.md) | Historical AI review of a small synthetic sample |

Run from the repository root after building the frontend.

```powershell
.\.venv\Scripts\python.exe -m unittest discover -s tests -t .
.\.venv\Scripts\python.exe scripts\codepulse_ci.py --path samples\CodePulse-orders.zip --json review.json
```

The CLI returns `0` on pass, `1` when the quality gate fails and `2` for an input or processing error. Sample projects contain deliberate findings, so a failing gate can be expected.

### Troubleshooting

| Symptom | Check |
| --- | --- |
| Missing dist directory | Run `npm.cmd ci` and `npm.cmd run build` before starting Uvicorn. |
| Missing scanner or partial result | Open [tool status](http://127.0.0.1:8000/api/tools), verify Node and Gitleaks, and use the same virtual environment for installation and launch. |
| Missing source preview | Re-scan in the same browser. A possible secret or incomplete secret check can prevent previews. |
| AI unavailable | Verify the provider, selected model, local server or key, and Local only setting. |

### ZIP validation policy

A single unsupported, oversized, invalid UTF-8 or binary file rejects the whole upload before scanning. Use a source-only ZIP without generated assets, images, nested archives or private environment files. The same validation runs for preflight and the scan itself. The current project defaults in [backend/review.py](backend/review.py) are:

- Language checks: py, js, jsx, ts, tsx, mjs, cjs.
- Additional text for project context and secret checks: html, htm, css, scss, vue, svelte, sql, java, go, rs, rb, php, cs, json, jsonc, yaml, yml, toml, ini, cfg, xml, md, mdx, rst, txt, svg.
- Named files: README, LICENSE, NOTICE, Dockerfile, Makefile, .gitignore, .dockerignore, .editorconfig, .env.example, yarn.lock, pnpm-lock.yaml, poetry.lock, uv.lock, Pipfile, Pipfile.lock, Cargo.lock, go.mod, go.sum.

Matching is case-insensitive. Inclusion does not imply full language analysis. Confirm the list with the project owner before acceptance.
