# Dataset notes

All assessment text and labels in this folder are newly authored synthetic examples for the RubricLens demonstration, produced with AI assistance. No real student responses or private university project data are included.

- `benchmark.json`: 12 training and 5 held-out question groups with two rubric criteria and 9 examples per group.
- `challenge.json`: 20 additional stress answers linked to held-out groups only; authored after fitting. They were not used for model selection or tuning.
- `model.json`: fitted IDF, scaler and classifier coefficients. The SHA-256 fingerprint identifies the exact benchmark JSON bytes.
- `results.json`: fixed split evaluation.
- `audit.json`: challenge metrics and known raw failure cases.

Labels are illustrative and not independent instructor judgments. Any future real dataset must be appropriately consented, anonymized and independently annotated. No separate reuse license has been selected.
