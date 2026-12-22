# Model card — RubricLens 1.0.0

## Summary

**Type:** L2-regularized logistic regression over lexical features, with a separate BM25 passage retriever and heuristic review policy. No pretrained LLM, external inference service, or real student data.

**Intended use:** educational research / portfolio demonstration; a human reviewer can explore evidence and lexical model errors. **Not intended for consequential grading, admissions, ranking or feedback used without human evaluation.**

**Data:** 17 AI-assisted authored question groups with 2 binary criteria each, nine example answers per question (153 answers, 306 labels). Subjects include networking, databases, systems, software quality, security and ML. Correct, partial, unrelated, contradictory and blank examples are included. The dataset is synthetic and labels are illustrative, not independently adjudicated by instructors. No private course/project materials or real student answers were used.

**Split:** 12 training questions / 108 answers / 216 labels; 5 held-out questions / 45 answers / 90 labels. IDF, scaling and weights are fitted only on training groups. Hyperparameters and raw threshold are fixed; no validation or calibration. A separate 20-answer challenge corpus was authored after training and is evaluated on the frozen model, not optimized against it.

## Held-out confusion matrix

Rows are actual labels, columns are predicted (binary per criterion):

| | Predicted 0 | Predicted 1 |
| --- | ---: | ---: |
| Actual 0 | 42 | 8 |
| Actual 1 | 8 | 32 |

Accuracy: 74/90 = 82.2%. Precision: 0.80. Recall: 0.80. F1: 0.80. Baseline accuracy: 63/90 = 70.0%. For criteria not flagged for review, accuracy is 54/59 = 91.5% but coverage is 59/90 = 65.6%. Of 26 complete answers without flags, 22 match exactly; two receive incorrect full-credit suggestions.

## Stress audit

New, intentionally difficult cases are provided as transparent failure analysis. Raw accuracy is **22/40 = 55.0%**; unflagged accuracy 7/15 = 46.7%, coverage 15/40 = 37.5%. Only six complete answers have no flag, and two of those still incorrectly receive full credit. Do not read these numbers as model confidence or as independent data science validation.

Examples from the frozen model:

- **challenge-1** (low-overlap paraphrase): expected [1,1], model [1,0], unflagged. A correct paraphrase omitted a preferred term. Retrieval alone cannot solve semantic equivalence.
- **challenge-6** (swapped TLS concepts): expected [0,0], model [1,1], review flagged. Word overlap can reward a statement that reverses two concepts.
- **challenge-9** (wrong evaluation method): expected [1,0], model [1,1], unflagged. The answer says to fit on the held-out test set, but the lexical model recognizes relevant words without understanding their relationship.
- **challenge-12** (explicit contradiction): expected [0,0], model [1,1], review flagged. A negation rule helps surface the case but does not correct the classifier.

See [all audit cases](../data/audit.json) and [main benchmark JSON](../data/results.json) for exact predictions and counts.

## Limitations and recommendations

- Lexical matching cannot establish truth, logical entailment or factual correctness. Novel paraphrases, negation, irrelevant keyword lists and mixed claims are challenging.
- The small, patterned synthetic benchmark risks optimistic results. It has no representative demographic, multilingual, accessibility, or discipline-level fairness analysis.
- The model's probability-like output is uncalibrated. It is not a statistical probability of correctness for a submitted answer.
- The BM25 excerpts show why reference *terms* matched. They do not show where a claim is verified.
- Heuristic review is not a safety guarantee. Use human review for any real learner; obtain independent adjudication and consented validation data before considering more.
- Keep reported scores tied to a version and data fingerprint. If tuning against the challenge examples, create a new held-out set.

The initial model and dataset were developed with AI assistance as an independent portfolio prototype. No instructor validation, deployment to an institution, or measured learning impact is claimed.
