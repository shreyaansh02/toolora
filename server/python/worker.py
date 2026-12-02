"""
Toolora Python processing worker.

Protocol:
  stdin  : one JSON object {"operation", "jobId", "inputs":[{"path","name"}], "options", "outputDir"}
  stdout : newline-delimited JSON messages
           {"type":"progress","progress":int,"stage":str}
           {"type":"result", ...}   (exactly once on success)
           {"type":"error","message":str,"code":str}  (on failure, exit code 1)
"""
import json
import os
import sys
import traceback

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

try:
    sys.stdout.reconfigure(encoding="utf-8")
except Exception:  # pragma: no cover
    pass


class ToolError(Exception):
    def __init__(self, message, code="PROCESSING_ERROR"):
        super().__init__(message)
        self.code = code


def emit(payload):
    sys.stdout.write(json.dumps(payload) + "\n")
    sys.stdout.flush()


def progress(pct, stage):
    emit({"type": "progress", "progress": int(max(0, min(99, pct))), "stage": stage})


def main():
    raw = sys.stdin.read()
    try:
        request = json.loads(raw)
    except json.JSONDecodeError:
        emit({"type": "error", "message": "Invalid worker request payload.", "code": "BAD_REQUEST"})
        return 1

    operation = request.get("operation")
    import pdf_ops  # noqa: E402
    import doc_ops  # noqa: E402

    all_ops = {**pdf_ops.OPERATIONS, **doc_ops.OPERATIONS}
    handler = all_ops.get(operation)
    if handler is None:
        emit({"type": "error", "message": f"Unknown operation '{operation}'.", "code": "UNKNOWN_OPERATION"})
        return 1

    ctx = {
        "job_id": request.get("jobId") or "job",
        "inputs": request.get("inputs") or [],
        "options": request.get("options") or {},
        "output_dir": request.get("outputDir"),
        "progress": progress,
    }

    try:
        result = handler(ctx)
        result["type"] = "result"
        emit(result)
        return 0
    except pdf_ops.ToolError as err:
        emit({"type": "error", "message": str(err), "code": err.code})
        return 1
    except Exception as err:  # unexpected failure: report honestly, never fake success
        traceback.print_exc(file=sys.stderr)
        emit({"type": "error", "message": f"Processing failed: {err}", "code": "PROCESSING_ERROR"})
        return 1


if __name__ == "__main__":
    sys.exit(main())
