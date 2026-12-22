# Architecture and evaluation design

## Problem formulation

For each answer and a rubric containing k criteria, predict k independent binary labels: 1 means a candidate support suggestion; 0 means not demonstrated. This is a multilabel task factored into k binary classifications. It is not an estimate of partial-credit scales, concept mastery, semantic entailment or a final grade.

## Features and learning

A normalization pipeline uses Unicode NFKC, lowercasing, simple contraction handling, an explicit stopword list and light plural normalization. The original text is retained for display. Each criterion has a label and optional reference paraphrases.

For a token t, document frequency df(t) counts training texts containing t, with the smoothed inverse document frequency

    IDF(t) = 1 + ln((N + 1) / (df(t) + 1)).

Unseen tokens have weight 1. The seven features are maximum weighted token coverage across reference variants, maximum weighted cosine, maximum weighted Jaccard, exact contiguous content-phrase detection, total rubric vocabulary coverage, a local negation cue, and normalized answer length. They are deliberately simple; they do not solve semantics. Weighted set overlap uses IDF token weights. Features are standardized from the training rows only.

Given the standardized vector x, logistic regression predicts sigmoid(b + w · x). The trainer minimizes the mean binary cross entropy plus L2 regularization on weights (not bias), using deterministic full-batch gradient descent. The learning rate decays by a square-root schedule. Hyperparameters are fixed in the training script, and fitted values are rounded to ten decimal places for repeatability across environments. The raw binary threshold is 0.50. A blank answer is deliberately handled as a zero-point special case.

The model score is an uncalibrated classifier output. A signed feature contribution is w_j times standardized x_j, expressed in logit units, not percentages or causal explanations.

## Reference retrieval

The supplied notes are broken into bounded passages. BM25 computes lexical relevance for a query built from each criterion and its reference variants. Term document frequency is computed from the supplied source, using k1 = 1.2 and b = 0.75; no external knowledge store is consulted. Results include the original excerpt, passage ID, score and matched normalized terms. Scores are relative to the submitted corpus and not comparable across different sources.

The retrieval score does not participate in the trained classifier. It informs a missing-evidence review flag and helps a person inspect the source. P1 is an identifier for the locally split passage, not an external citation.

## Review policy

For nonblank answers, any of the following causes a criterion to require review:

- model score strictly between 0.30 and 0.70;
- a recognized negation cue somewhere in the answer;
- no positive lexical retrieval overlap for the criterion;
- a positive model suggestion without any matched rubric vocabulary.

An answer is flagged if any criterion is flagged. A flagged score is still shown as a *candidate* so reviewers can inspect failures. The human reviewer can explicitly select 0 or 1 for each criterion and record a rationale. A rationale is required when a criterion is flagged or the reviewer overrides the model. The reviewer-selected total is null until all criteria have been completed. Raw model outputs remain unchanged; reviewer choices and notes are stored separately in the export. A score outside the review band is not reliable certainty. The stress audit explicitly demonstrates incorrect unflagged full-credit suggestions. Neither this heuristic nor synthetic test accuracy authorizes automatic grading.

## Data lifecycle

Browser inputs live in JavaScript memory; the site does not send them to an API, use persistent browser storage, or track usage. Files are restricted to local text/Markdown and length-limited by the UI. Clicking Export saves a JSON file containing the entered answer, rubric and notes; handle that file as potentially sensitive. Browser hosting necessarily serves static assets; the site uses a restrictive content security policy and no remote scripts, styles, fonts or analytics.

Development server binds to 127.0.0.1 and permits only explicitly listed static routes. Tests use an isolated headless browser, synthetic fixtures and a temporary local port. No production system or student data is needed.

## Evaluation

The corpus is group-split by question. IDF and standardization statistics are fit inside the training split; test questions do not influence parameters. The deterministic baseline uses max weighted token coverage >= .65. The test data and stress cases share authored domains and templates, so the split does not demonstrate broad real-world generalization. Use the versioned source/model hashes, raw result JSON and reproducible commands to inspect metrics. Any future model tuning based on these cases must treat them as development cases and use a fresh locked test set.

References: [BM25](https://doi.org/10.1561/1500000019), [SemEval student-response analysis](https://aclanthology.org/S13-2045/). No implementation copied from these references.
