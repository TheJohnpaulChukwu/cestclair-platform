# Synthetic extraction answer key · v1

Use [the test corpus](../intelligence/tests/corpus/oracle.py) only for offline evaluation. It imports no worker or ledger code. The original documents are fixed test inputs. [SHA-256 values](../intelligence/tests/corpus/hashes.json) freeze their bytes and the separately written [answers](../intelligence/tests/corpus/answers.json). Never regenerate expectations from parser output. Review any changes against the visible documents and version changed cases separately.

Run `sh intelligence/verify.sh`. Future adapter tests should map observations into the following evaluation shape before calling `compare(filename, actual)`. Keep expected values outside the adapter. Comparison checks exact JSON values, row order and multiplicity. Object key order is irrelevant. The current checks validate the answer key and comparator only.

## Reading an answer

Rows contain the one-based printed page, one-based transaction position on that page, printed date, merchant or description with line breaks, printed amount, signed cents, printed balance, status and optional FX detail. For the long screenshot, use the printed page labels within the single image. For the gap, physical page two is printed page three. Group headings supply status and date. The document supplies currency. Null means the information cannot be established.

Count posted activity only in net cents. A positive card charge increases the amount owed. A positive deposit increases cash. Neither implies a spending category. Opening, closing and running balances are controls. Headers, footers, FX text, wrapped lines and balances never become extra transactions.

| Set      | Inputs                                                    | Check                                                                                                                                                                      |
| -------- | --------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Tuning   | chequing.pdf, scan.pdf, mixed.pdf, statement.jpg          | Same November statement in four representations. Digital text, raster only, text header with raster body, and compressed scroll. Six rows include two identical purchases. |
| Tuning   | missing.pdf                                               | Printed pages 1 and 3 of 3. The missing withdrawal and refund cancel exactly. Require incomplete status despite matching totals.                                           |
| Tuning   | phone.png                                                 | Dark phone with a wrapped pending item, adjacent dates and repeated posted charges. Only visible history is known.                                                         |
| Tuning   | encrypted.pdf, malformed.pdf, unsupported.gif, poster.png | No transaction rows. Identify encryption, broken input, unsupported format and unrelated content separately. Never try a password.                                         |
| Reserved | card.pdf                                                  | December card statement, payment, purchase and FX annotation.                                                                                                              |
| Reserved | tablet.jpg, clipped.png                                   | Light French tablet with decimal commas and an unsigned amount with no usable direction, status or currency in a separate crop.                                            |

Keep all representations of one statement in the same partition. Reserved cases are visible to engineers and excluded from parser tuning. They cannot substitute for independent hidden QA cases. A missing or incorrect answer fails the entire case. Never log actual financial rows.

## D40 · Offline OCR comparison protocol

**20 December 2026 · Deployment readiness.** Native Linux AMD64 OCR qualification is deferred until deployment preparation. V2.1.6 can proceed using clearly labeled local evidence. Before deployment, run the target protocol below on the intended decoder image and retain the results. Mac timings and Linux ARM64 isolation checks do not establish AMD64 readiness. The separate intake, security and independent review requirements remain in force.

The [comparison helpers](../intelligence/tests/corpus/ocr_comparison.py) verify the frozen manifest, load only statement.jpg, phone.png and poster.png as immutable bytes, and check the reference before scoring. The [regressions](../intelligence/tests/corpus/test_ocr_comparison.py) exercise substitution, duplicate charges, sign changes, unrelated content, coordinate disagreements and nearest-rank statistics. These are measurement checks only. No OCR engine, conversion, enhancement or model download runs in this suite.

1. Before execution record the approval, package origin and hashes for all wheels, models, dictionaries, conversion tooling and image layers. Verify against independently trusted digests. Record license text and redistribution terms for each item, including weights. Stop on missing approval, mismatches or runtime fetches. Record unsupported operations separately.
2. Freeze independent QA cases outside this partition before tuning. Use native PaddleOCR as the reference and ONNX CPU as the candidate. Require equivalent detector and recognizer weights, dictionaries, language settings, resizing, normalization, thresholds and decoding. Compare intermediates on identical inputs before attributing differences to the runtime.
3. Give isolated processes identical original bytes first. Freeze the same suspect crop coordinates for paired enhancement trials. Only retry low contrast, missing amounts, broken alignment or uncertain signs. Record the transform and map coordinates back to the original source. Preserve both readings on disagreement. Count unresolved cases as interventions. Neither confidence nor matching totals resolves a conflict.
4. Alternate runtime order on the same Linux AMD64 host with a single CPU thread and no network. Record CPU, OS, architecture, image size, package size, threads and limits. Separate cold process start through first result from warm inference. Plan 20 fresh processes and 30 warm samples per image and engine. Record sample counts, nearest-rank p50 and p95 elapsed time, CPU time and per-process peak resident bytes. Report timeouts, memory kills, unusable outputs and refusals separately. Retain the current eight-second and 512 MiB trial limits until explicitly revised. A failed run is never a zero-time observation.
5. Score exact signed printed amounts with multiplicity, missing and extra observations, sign and cent errors, gaps, status, ordering, location and review effort. The amount counter alone cannot detect swapped rows. Compare the complete ordered answer separately when reconstruction is available. Evaluate engineering, reserved and independent QA results separately. Select on correctness before resource cost. No runtime choice is supported until these measurements exist.

### D40 execution gates · 17 December 2026

Independent QA confirmed the holdout freeze. The commitment is recorded in the private engineering authorization document. Keep private evaluation solely in QA custody. The following conditions govern future implementation. This document does not enable either engine.

- Compare official mobile detection and Latin recognition graphs using native Paddle inference and ONNX CPU on identical tensors. Verify dictionary order, normalization, layout, blank tokens, resizing, padding, box expansion, reading order, confidence and decoding rules. Freeze exact parameters, supported operations, graph lineage, crop triggers and transforms before tuning. Start with identical FP32 inputs and require corresponding finite outputs with matching shapes and absolute difference at most 0.00001 plus 0.0001 times the absolute reference value. Report deviations, threshold crossings and decoded differences independently. A tensor tolerance never excuses a cent or sign difference. No unsupported conversions counted as accuracy losses.
- A successful pipe write can fit entirely in a buffer even if the child reads nothing. Before inference the trusted child wrapper must consume through EOF, check the expected bounded length and digest of the synthetic snapshot, and reject short, excess or changed input. Require a completion acknowledgement bound to the input before accepting results. No owner metadata enters the child. Test zero-read and prefix-only exits including a ten-byte source, timeout, overflow, cancellation, cleanup and the next valid attempt on target.
- Bind observations to input digest, physical page, source region and ordered position. Track omissions and extras, repeats, signs, decimal precision, status, multilingual and wrapped text, FX evidence, uncertainty and non-financial false positives. Record mapped boxes and raw text before and after enhancement. Detect row reversal and cross-page substitutions independently of the multiset score. No inferred transaction reconstruction or financial normalization. Mark unavailable metrics unassessed.
- Retain raw per-attempt timings, CPU, peak cgroup memory, engine order, environment, result and failure stage. Record failures over all scheduled and attempted runs separately, including timeouts and memory kills. Admit only finite positive successful durations to percentiles. Report count, p50, p95, maximum, paired deltas and spread per stratum. At 20 and 30 samples p95 ranks are 19 and 29. Repeat close results. Warm repetitions must stay within the same limits using identical synthetic input. Report infeasible warm sampling explicitly. No pooling across fixture partitions. A close or ambiguous comparison supports neither runtime.

### Local execution diagnostics

The test-only [CTC decoder](../intelligence/tests/corpus/ctc_decoder.py) takes an ordered alphabet without a blank, with model index zero reserved for the blank. A repeated label after a blank contributes another character. This matters for decimal zeros. The caller must validate finite scores, vocabulary width and dictionary order before decoding.

Local Apple Silicon execution exercises the two graph loaders, raw text and verified input path. Keep these observations separate from D40 qualification. Mac process RSS cannot establish Linux cgroup compliance. Timing out during a combined cold and warm run discards both outputs. Preserve the separate cold-only attempt and all failures.

### Offline detector memory check

Use the [detector tensor builder](../intelligence/benchmarks/ocr/detector_tensor.py) in the synthetic harness for either engine. Pass the result of `detector_tensor(cv2.resize(source, (width, height)))` directly to the detector. Keep the original resize rule, OpenCV BGR channels and the 960-pixel long edge. The 256-entry lookup per channel preserves the original FP32 outputs without allocating a full float64 raster. Changing model normalization requires a new reference check.

The benchmark uses the reviewed NumPy environment separately from application dependencies. Set `OCR_PYTHON` to the absolute path of that environment's interpreter. Run these additional checks from the repository root. The ordinary application suite runs without OCR packages.

```sh
cd intelligence/benchmarks/ocr
"$OCR_PYTHON" -B -m unittest -v
../../.venv/bin/ruff check .
../../.venv/bin/ruff format --check .
../../.venv/bin/mypy --strict --python-executable "$OCR_PYTHON" .
```

The allocation test measures traced tensor construction only. Compare fresh process peaks separately. Use the same immutable inputs, condition on clean exit and receipt, and compare every raw region including order, confidence and coordinates. Rerun qualification under the target Linux cgroup before drawing deployment conclusions. Storage and execution remain outside the tensor builder.

### Targeted enhancement experiment

The [offline second pass](../intelligence/benchmarks/ocr/targeted_enhancement.py) runs after all original regions have been read. Pass the decoded BGR raster, ordered (pixel box, text, mean confidence) tuples and the same recognition callable to `review_regions`. Store its returned records alongside the untouched original list and input digest. Include the computed conflict and unresolved flags when serializing. A zero-based region index distinguishes duplicates. Pixel boxes use left and top inclusive, right and bottom exclusive coordinates on the original raster.

- A nonflat crop with a byte range below 64 gets a linear stretch to 0–255. Otherwise a lone sign or a signed numeric token with missing or below 0.95 confidence gets one bicubic 2× enlargement. These are provisional engineering triggers. The confidence is for the whole reading.
- Skip flat and unflagged crops. Allow eight retries per raster and at most 262,144 input pixels per crop. Preserve failure, exhaustion and oversize outcomes. No recursive retries. The existing process deadline applies to both passes.
- Keep both readings, even on agreement. Any text difference is a conflict. Failed, empty, conflicting or still ambiguous retries remain unresolved. These flags are benchmark observations only. They trigger no user prompts or financial writes.
- Use the offline checks above. Freeze original raster digests, indices, crop boxes and transforms before paired comparisons. A different plan invalidates a pair. A missed region with no box and alignment across rows require separate layout evidence. The current experiment cannot detect them.

### Synthetic amount stress set

The [generator](../intelligence/benchmarks/ocr/stress_cases.py) produces 14 synthetic 720×720 rasters in memory. Both light and dark variants contain the same eight printed rows. Cases include a clear control, Gaussian blur, faint ink, quality-8 JPEG, reduced sign contrast, a faded prefix including part of the first digit, and combined blur, faint ink and compression. The [manifest](../intelligence/benchmarks/ocr/stress_manifest.json) pins expected text, byte counts and hashes. Run the offline tests above before using these images. Reuse frozen bytes if a platform encodes differently. Do not amend the original three-image receipt policy. Use a separate synthetic-only transport pinned to the stress hashes.

The [scorer](../intelligence/benchmarks/ocr/stress_score.py) uses known printed positions only after inference. Select amount-column boxes by horizontal midpoint at or beyond 360. Match vertical midpoints to 80-pixel bands centered at 100 through 660. Count exactly one unmodified matching token as a pass. A duplicate box, fragment or stray mark makes that row ambiguous even if one candidate matches. Count extras separately. Preserve original and retry strings without joining fragments. Count helpful and harmful substitutions only on single-candidate rows. Record unresolved, conflicting and budget-limited retries independently.

Count 112 printed positions once. Repeated processes and warm calls measure stability, not independent accuracy samples. These correlated engineering challenges cannot estimate customer accuracy. Keep this set separate from D40 qualification and independent QA. Agreement between OCR passes never verifies a value.

### D40 acceptance scoring

Use the amount multiset to diagnose missing or extra tokens. Separately call `ordered_amounts_match` with the actual source SHA-256 bytes and observed triples of printed page, printed row and exact signed text. Keep the original order. Assign slots from source coordinates independently of the expected text. Never derive positions from the answer key or sort a reversed result into a pass. This is a measurement on known engineering layouts and does not implement transaction reconstruction. A poster with zero signed readings still requires a separate document rejection check.

The percentile helper accepts positive integer durations only. Keep a record for every scheduled attempt. Record failures and refusals separately and include only successful durations in latency distributions. Preserve elapsed time through first result separately from warm inference and process teardown.
