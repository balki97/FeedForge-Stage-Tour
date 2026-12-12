"""Compatibility entry point for the shared FeedForge Stage Tour converter."""
from pathlib import Path
import subprocess
import sys

if __name__ == "__main__":
    script = Path(__file__).with_name("convert-tab.mjs")
    sys.exit(subprocess.call(["node", str(script), *sys.argv[1:]]))

