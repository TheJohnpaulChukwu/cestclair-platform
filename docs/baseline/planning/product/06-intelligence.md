# 06 · Intelligence and evaluation

Local extraction → deterministic normalization → explicit rules → learned suggestions → local model for ambiguity → optional approved cloud assistance → validated preview. AI has no ledger write capability. All external and model responses are untrusted. Treat screenshot text as data, never instructions. Model failure leaves editable candidates.

## Learning rules

Use synthetic merchant examples. Distinguish delivery from rides and require context for ambiguous merchants. Preserve confirmed historical classifications. Do not generalize from one correction.

Record confirmed corrections by normalized merchant, optional account and discriminating context with source, date and rule version. One correction can suggest a category. As a trial, three consistent decisions across two batches can improve ranking. A conflicting correction reduces confidence and prompts review. Explicit owner rules override learned suggestions. Inspect, edit, disable or erase a learned rule. Reversed corrections stop contributing. Reclassification of prior approved rows always requires an explicit review.

## Provider controls

Local model selection depends on a Mac benchmark. No model download, paid API or external sharing is approved. Before enabling cloud use, show provider, fields, retention terms, estimated cost and spend cap. Require explicit opt-in for the specific proposed scope. Default deny on missing consent, unavailable cost control or a changed provider. Offer local-only continuation. Never send full screenshots, account identifiers, balances, unrelated rows or secrets. Present minimized candidate fields for review. Persist a consent receipt without the payload. Revocation disables future sends.

## Evaluation

Use a versioned synthetic set with independent expected rows. Separate calibration from holdout examples. Include wrapped text, low contrast, repeated merchants, different layouts, credits, New Year, adversarial instructions and pending transitions. Compare rule-only, local-assisted and separately authorized cloud-assisted results on identical cases.

Report exact cents/date/sign matches, extracted vs expected count, category accuracy before correction, false merges, missed duplicates, percent held for review, correction count, median and slowest processing time, peak memory and cost. Report denominators and missed rows. Zero silent wrong postings and zero automatic false merges are required in acceptance fixtures. Collect real batch outcomes only after authorization. Review in four weeks or sooner. Automatic posting is a separate decision.
