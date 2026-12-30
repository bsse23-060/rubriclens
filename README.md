# RubricLens · Explainable short-answer assessment lab

**Review the reasoning, not just the score.** A browser-first applied NLP research prototype that decomposes short answers into rubric criteria, retrieves matching reference passages, shows model contributions, and routes ambiguous outputs to human review.

[![GitHub repository](https://img.shields.io/badge/GitHub-bsse23--060%2Frubriclens-172936?logo=github)](https://github.com/bsse23-060/rubriclens)
![Node.js 20+](https://img.shields.io/badge/Node.js-20%2B-224f43?logo=node.js&logoColor=white)
![Runtime dependencies](https://img.shields.io/badge/runtime_dependencies-0-126f61)

**[Try the interactive demo](https://bsse23-060.github.io/rubriclens/)** · [Full dashboard screenshot](docs/dashboard.png) · [Mobile screenshot](docs/mobile.png) · [Model card](docs/model-card.md)

![RubricLens dashboard preview showing the assessment workflow and benchmark](docs/preview.png)

## Why this project?

A single predicted grade hides important details: which learning criterion was recognised, what reference passage was retrieved, and where the model is uncertain. RubricLens treats grading assistance as an **inspectable classification and retrieval problem**, not an invitation to blindly automate academic decisions.

This is an independent, AI-assisted portfolio prototype with an originally authored synthetic dataset. It does not incorporate university/team project code, real student records, proprietary learning materials, an LLM API, or a paid service.

## What you can do

- Use seventeen built-in question groups across computing domains, or enter a custom question, plaintext/Markdown reference notes, a rubric, and an answer.
- Review candidate criterion points (0/1), matched tokens, model scores, signed feature contributions, and exact source passages ranked with BM25.
- Inspect review flags triggered by borderline scores, negation cues, or absent matching source passages. Add independent human decisions and rationales; a reviewer-selected total appears only after all criteria have been reviewed.
- Compare synthetic gold labels and model suggestions, including **known stress-test failures**.
- Export a structured JSON assessment report, with model version, dataset fingerprint, rubric, input, evidence and review reasons and separate reviewer decisions.
- Export a compact human-reviewed feedback text only after all reviewer decisions and required rationales are complete. The output recomputes the reviewed total, omits the answer, full reference and model scores, and does not authenticate the reviewer. Duplicate rubric labels are rejected to prevent double-counting. A custom worked rubric references [Python docs §5.1.2](https://docs.python.org/3/tutorial/datastructures.html#using-lists-as-queues) via factual paraphrases, not actual student data.
- **Moderate a second human review:** open “Compare a second human review” in the results panel and select the other reviewer’s exported JSON. Question, source, answer, ordered rubric and model/benchmark must match. See both decisions and explanations per criterion, including disagreement hidden by equal totals. An unmarked criterion or missing required rationale is incomplete, not disagreement. Your decisions are never replaced, and the second report is not included in exports. It stays in memory until removed, inputs change, or the page closes. A comparison is descriptive, not proof of independent reviewers or grading reliability.
- Resume a saved report locally: the same model version and benchmark are required; all model outputs and review completion totals are recomputed. Imported human decisions are unauthenticated notes, not verified grades.
- Run the same engine offline in Node.js and the browser. Answer and source text are processed locally, not transmitted to a scoring service.

> Human review is always required before any actual educational decision. Candidate points are not final grades. A reference passage is not proof of what a learner understands.

## Reproducible results

The main dataset has **17 question groups, 153 authored answers, and 306 binary criterion labels**. Twelve full question groups (216 labels) are used to train; five separate groups (90 labels) are held out. The split is by question, not by answer. Neither held-out answers nor their rubric vocabulary enter IDF fitting or model training. No calibration or threshold optimisation was performed on the test labels.

| Evaluation | Criterion accuracy | F1 | Coverage |
| --- | ---: | ---: | ---: |
| Fixed lexical baseline | 70.0% (63/90) | 0.649 | 100% |
| Learned logistic classifier | 82.2% (74/90) | 0.800 | 100% |
| Learned + unflagged subset | 91.5% (54/59) | 0.906 | 65.6% (59/90) |
| **Separate challenge audit** | **55.0% (22/40)** | 0.654 | 100% |
| Challenge unflagged subset | 46.7% (7/15) | 0.636 | 37.5% (15/40) |

**Interpretation:** the learned model improves on the fixed token-coverage rule on the main synthetic benchmark. However, it fails on harder phrasing: the additional 20-answer frozen-model stress audit includes cases of role reversal, keyword stuffing, paraphrase and correct/incorrect negation. In the main set, 26/45 complete answers have no review flags; four of those are not exact matches, including two incorrect full-credit suggestions. In the stress set, two of six unflagged answers incorrectly receive full credit. **Abstention does not make it safe for deployment.** The stress test was added after training and was deliberately not used to tune the model.

These are small, synthetic, AI-assisted examples with illustrative labels and shared templates, **not independently adjudicated student responses or production performance**. Blank responses are included in the benchmark. See [the model card](docs/model-card.md), [raw benchmark results](data/results.json), and [raw stress audit](data/audit.json).

## Architecture

```mermaid
flowchart LR
  A[Question and rubric] --> F[Criterion features]
  B[Learner answer] --> F
  F --> L[Standardised L2 logistic model]
  D[Reference notes] --> R[Passage splitting and BM25]
  A --> R
  L --> G[Review heuristics]
  R --> G
  G --> UI[Evidence and candidate score]
  UI --> J[JSON report]
  T[Training question groups] --> IDF[Fit IDF and model]
  IDF --> L
  H[Held-out and challenge cases] --> V[Reproducible evaluation]
  L --> V
```

The core is a shared ES module. **No runtime dependencies** are required; Playwright is the sole development test dependency. The model is trained using batch gradient descent on z-scored lexical features, with L2 regularization and a fixed decision boundary. Reference retrieval uses Okapi BM25 with document frequency computed per submitted corpus. See [technical notes](docs/architecture.md) for formulas, data flow and design choices.

## Run locally

Requires Node.js **20 or later**. No API key or build step.

```bash
git clone https://github.com/bsse23-060/rubriclens.git
cd rubriclens
npm start
# Open http://127.0.0.1:4173
```

The local server binds only to loopback and serves an allowlist of static assets. Opening the HTML directly through `file://` may prevent JSON loading, so use the provided server or hosted demo.

### Retrain and verify

```bash
npm run train        # fit IDF and model on training groups; write model/results
npm run audit        # test frozen model on the 20 additional stress cases
npm test             # Node's built-in runner
npm ci --ignore-scripts
npx playwright install chromium
npm run smoke        # headless desktop/mobile functional test
```

If Google Chrome is installed, use it instead of downloading Chromium: set `PLAYWRIGHT_CHANNEL=chrome` in your shell before running the smoke test. Set `CAPTURE=1` to regenerate the screenshots.

The integration test exercises real UI controls (example selection, rubric parsing, source-file upload, review flags, known failure exploration, rationale-gated reviewer decisions, report download, blank answers and mobile viewport). It verifies that evaluation does not issue external network requests. CI retrains the model, regenerates metrics, checks unit and browser tests, and verifies the committed artifacts against fresh results.

## Repository structure

| Path | Responsibility |
| --- | --- |
| `src/engine.mjs` | Tokenization, IDF features, classifier, BM25 retrieval, review and metrics |
| `scripts/train.mjs` | Deterministic training and grouped holdout evaluation |
| `scripts/audit.mjs` | Frozen-model stress evaluation |
| `data/benchmark.json`, `data/challenge.json` | Synthetic questions, criterion rubrics and answers with labels |
| `data/model.json`, `data/results.json`, `data/audit.json` | Trained parameters and reproducible evaluation artifacts |
| `index.html`, `app.mjs`, `styles.css` | Accessible responsive demo |
| `scripts/serve.mjs` | Loopback development server |
| `tests/engine.test.mjs`, `scripts/smoke.mjs` | Unit, reproducibility and browser interaction tests |
| `docs/` | Technical notes, model card and screenshots |

## Next steps

- Have independent educators label a broader, consented and anonymised corpus, with adjudication and agreement reporting.
- Benchmark a licensed compact entailment/semantic encoder against the lexical model on a new locked split; test out-of-domain and adversarial examples.
- Define a review policy using validation-only calibration, coverage-versus-risk curves, and subgroup analysis; require human approval for real grading.
- Add source-grounding checks that distinguish evidence supporting a *criterion* from evidence supporting a student's *assertion*.

## References

- Robertson & Zaragoza (2009), [The Probabilistic Relevance Framework: BM25 and Beyond](https://doi.org/10.1561/1500000019).
- Dzikovska et al. (2013), [SemEval Task 7: Joint Student Response Analysis and Recognizing Textual Entailment Challenge](https://aclanthology.org/S13-2045/).
- [Logistic regression objective and regularization](https://scikit-learn.org/stable/modules/linear_model.html#logistic-regression) (reference for the method; this project implements its own dependency-free trainer).

**Project provenance:** initial implementation and synthetic examples were created with AI assistance. Metrics are computed by the repository scripts rather than invented. No independent human validation is claimed.

## A 90-second investigation
1. Reset the sample, compare its illustrative labels, and expand model features. A matched reference passage does not establish that a learner's assertion is correct.
2. Open the stress audit and inspect a failed answer. Explore **risk-coverage trade-off**: fixed score floors reject additional criteria already passing existing review flags. Risk is the fraction of retained predictions that are wrong; coverage is the fraction of all criteria retained.
3. Make an independent reviewer decision and record a rationale. Export and restore the review report locally; recalculation protects against stale derived totals but does not authenticate the reviewer.

The diagnostic adapts the risk-coverage concept from [El-Yaniv & Wiener (JMLR 2010)](https://jmlr.org/papers/v11/el-yaniv10a.html). These fixed score floors are illustrative and were not selected using the main held-out or challenge sets. No score threshold is endorsed for deployment; the model has not been calibrated or independently validated.
