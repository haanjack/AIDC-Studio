export const SOFTWARE_RDMA_PY = String.raw`"""Report an RDMA read/write check between two prepared software RDMA endpoints."""
import argparse
import ipaddress
import json
import re
import subprocess
import uuid
from datetime import datetime, timezone
from pathlib import Path

COUNT = 4
PORT = 7174
ROOT = Path(__file__).resolve().parents[1]


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--source", required=True, type=ipaddress.ip_address, help="Local software RDMA IP")
    parser.add_argument("--peer", required=True, type=ipaddress.ip_address, help="Lab listener IP")
    args = parser.parse_args()
    if args.source == args.peer or args.source.version != args.peer.version:
        parser.error("Provide two distinct IP addresses of the same family")

    expected = json.loads((ROOT / "inventory" / "expected.json").read_text(encoding="utf-8"))
    report = {key: expected[key] for key in ("projectId", "designFingerprint", "scopeId", "scopeName")}
    timestamp = datetime.now(timezone.utc).strftime("%Y%m%dT%H%M%SZ")
    run_id = f"software-rdma-{timestamp}-{uuid.uuid4().hex[:8]}"
    check = {"id": "software-rdma.rping", "measured": None, "pass": None}
    command = ["rping", "-c", "-I", str(args.source), "-a", str(args.peer), "-p", str(PORT),
               "-v", "-V", "-C", str(COUNT), "-S", "512"]
    try:
        run = subprocess.run(command, text=True, encoding="utf-8", errors="replace", capture_output=True, timeout=15)
        replies = {int(n) for n in re.findall(r"^ping data: rdma-ping-(\d+):", run.stdout, re.MULTILINE)}
        check["measured"] = len(replies)
        check["pass"] = run.returncode == 0 and replies == set(range(COUNT))
        check["note"] = f"{len(replies)} of {COUNT} verified RDMA read/write round trips"
        if not check["pass"] and run.stderr.strip():
            check["note"] += ": " + run.stderr.strip().splitlines()[-1][:160]
    except FileNotFoundError:
        check["note"] = "Install rping on the software RDMA lab client."
    except subprocess.TimeoutExpired:
        check["pass"] = False
        check["note"] = "The lab peer did not complete the transfer within 15 seconds."

    report.update(schema="aidc-testkit/2", runId=run_id, evidenceKind="software-rdma", checks=[check])
    output = ROOT / "results" / run_id / "results.json"
    output.parent.mkdir(parents=True)
    output.write_text(json.dumps(report, indent=2) + "\n", encoding="utf-8")
    print(output)
    return 0 if check["pass"] is True else 2 if check["pass"] is None else 1


if __name__ == "__main__":
    raise SystemExit(main())
`;
