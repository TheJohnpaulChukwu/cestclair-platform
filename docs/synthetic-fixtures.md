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
