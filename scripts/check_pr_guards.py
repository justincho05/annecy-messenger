"""Inspect committed Git objects without printing secret values."""
import argparse
from datetime import datetime
import re
import subprocess
import sys

BASELINES = {"schema.sql", "feature_schema.sql"}
MIGRATION = re.compile(r"migrations/([0-9]{14})_[a-z][a-z0-9_]*\.sql$")
FORBIDDEN = [
    re.compile(r"(^|/)(?:[^/]*\.)?env(?:\.(?!example$)[^/]+)?$", re.I),
    re.compile(r"\.(?:sqlite3?|db)(?:$|[-.])", re.I),
    re.compile(r"\.(?:pem|p12|pfx|key|log)$", re.I),
    re.compile(r"(^|/)id_(?:rsa|ed25519)$", re.I),
    re.compile(r"(^|/)(?:backups|uploads)/", re.I),
]
SECRETS = [
    ("Anthropic API key", re.compile(rb"sk-ant-[A-Za-z0-9_-]{20,}")),
    ("OpenAI API key", re.compile(rb"\bsk-(?:proj-|svcacct-)?[A-Za-z0-9_-]{32,}")),
    ("AWS access key", re.compile(rb"\b(?:AKIA|ASIA)[0-9A-Z]{16}\b")),
    ("GitHub token", re.compile(rb"\bgh[pousr]_[A-Za-z0-9]{36,}")),
    ("GitHub fine-grained token", re.compile(rb"github_pat_[A-Za-z0-9_]{40,}")),
    ("private key", re.compile(rb"-----BEGIN [A-Z ]*PRIVATE KEY-----")),
]


def git(*args, cwd=None):
    return subprocess.run(["git", *args], cwd=cwd, check=True,
                          stdout=subprocess.PIPE, stderr=subprocess.PIPE).stdout


def paths(ref, cwd=None):
    return [p.decode("utf-8") for p in git("ls-tree", "-rz", "--name-only", ref, cwd=cwd).split(b"\0") if p]


def check(base="origin/main", cwd=None):
    if not base or base == "0" * 40:
        base = "HEAD^"
    if base.startswith("-"):
        raise ValueError("Base must be a Git revision")
    base = git("rev-parse", "--verify", base + "^{commit}", cwd=cwd).decode().strip()
    head = git("rev-parse", "--verify", "HEAD^{commit}", cwd=cwd).decode().strip()
    base_paths = paths(base, cwd)
    head_paths = paths(head, cwd)
    problems = []
    changes = git("diff", "--name-status", "-z", "--no-renames", base, head, "--", cwd=cwd).split(b"\0")
    previous_numbers = [MIGRATION.fullmatch(p).group(1) for p in base_paths if MIGRATION.fullmatch(p)]
    highest = max(previous_numbers, default="")
    for index in range(0, len(changes) - 1, 2):
        status, path = changes[index].decode(), changes[index + 1].decode("utf-8")
        protected = path in BASELINES or (path.startswith("migrations/") and path.endswith(".sql"))
        if protected and status != "A":
            problems.append("Existing DB SQL must not change: " + path)
        if status == "A" and path.startswith("migrations/") and path.endswith(".sql"):
            match = MIGRATION.fullmatch(path)
            if not match:
                problems.append("Invalid migration filename: " + path)
            else:
                try:
                    datetime.strptime(match.group(1), "%Y%m%d%H%M%S")
                except ValueError:
                    problems.append("Invalid migration timestamp: " + path)
                if match.group(1) <= highest:
                    problems.append("Migration must follow the latest main migration: " + path)
    numbers = set()
    for path in head_paths:
        match = MIGRATION.fullmatch(path)
        if match:
            if match.group(1) in numbers:
                problems.append("Duplicate migration number: " + path)
            numbers.add(match.group(1))
        if any(pattern.search(path) for pattern in FORBIDDEN):
            problems.append("Forbidden committed file: " + path)
            continue
        data = git("show", head + ":" + path, cwd=cwd)
        for label, pattern in SECRETS:
            for match in pattern.finditer(data):
                line = data[:match.start()].count(b"\n") + 1
                problems.append("{} detected at {}:{}".format(label, path, line))
    return problems


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--base", default="origin/main")
    args = parser.parse_args()
    try:
        problems = check(args.base)
    except (subprocess.CalledProcessError, ValueError, UnicodeError):
        print("Safety check failed: base revision or Git content could not be read. Fetch the base and retry.", file=sys.stderr)
        return 1
    if problems:
        print("\n".join(problems), file=sys.stderr)
        print("Safety check failed. Remove forbidden data; rotate any real exposed credential.", file=sys.stderr)
        return 1
    print("PR safety checks passed")
    return 0


if __name__ == "__main__":
    sys.exit(main())
