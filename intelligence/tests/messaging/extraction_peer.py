"""Cross-runtime fixtures, including a separately written v1 producer."""

import json
import sys

from intelligence.config.app_config import APP_CONFIG
from intelligence.messaging.extraction_frame_codec import encode_frame, parse_frame
from intelligence.messaging.job_claim import JobClaim


def main() -> None:
    """Check shared cases and emit independent worker frames."""
    cases = json.load(sys.stdin)
    ids = cases["ids"]
    if cases["maxFileBytes"] > APP_CONFIG.source_bytes:
        raise AssertionError("upload limit exceeds worker source limit")
    for frame in cases["ok"]:
        if parse_frame(
            frame.encode(),
            ids,
            "job" if json.loads(frame)["type"] == "job" else "reply",
        ) != json.loads(frame):
            raise AssertionError("accepted payload changed")
    for raw in [s.encode() for s in cases["bad"]] + [bytes([255])]:
        try:
            parse_frame(raw, ids, "job" if b'"type":"job"' in raw else "reply")
        except ValueError as exc:
            if str(exc) != "invalid extraction frame":
                raise AssertionError("unsafe diagnostic") from exc
        else:
            raise AssertionError("unexpected acceptance")
    base = dict(version=1, **ids)
    row = dict(
        page=1,
        box=[0, 5, 10000, 900],
        description="Café du Lac",
        amount="24,50",
        issues=["direction", "date"],
    )
    messages = [
        dict(base, type="job", storageKey="d" * 32, format="png"),
        dict(base, type="result", pages=1, engine="fixture-1", rows=[row], gaps=[]),
        dict(base, type="error", code="unreadable"),
    ]
    old_job = JobClaim(ids, cases["ok"][0].encode(), 100, 10, "fixture", 1, "b" * 64)
    try:
        parse_frame(old_job.frame, ids, "reply")
    except ValueError:
        pass
    else:
        raise AssertionError("job accepted as result")
    frames = [
        encode_frame(m, ids, "job" if i == 0 else "reply").decode()
        for i, m in enumerate(messages)
    ]
    json.dump(frames, sys.stdout)


if __name__ == "__main__":
    main()
