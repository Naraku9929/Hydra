"""Isolated-mode entry point for Windows shortcuts."""
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import lab

if __name__ == "__main__":
    try:
        lab.main(sys.argv[1:] or ["install"])
    except KeyboardInterrupt:
        sys.exit(130)
    except Exception as exc:
        print(f"Lab failed: {exc}", file=sys.stderr)
        sys.exit(1)
