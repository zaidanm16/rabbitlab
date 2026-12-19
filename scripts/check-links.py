#!/usr/bin/env python3
import re
from pathlib import Path
root=Path(__file__).resolve().parents[1]
files=[*root.glob("*.md"),*root.glob("gitops/*.md"),*root.glob("docs/**/*.md"),*root.glob("apps/*/README.md"),*root.glob("contracts/*.md"),*root.glob("evidence/local/*.md")]
broken=[]
for path in files:
    for target in re.findall(r"\]\(([^\s)]+)\)",path.read_text()):
        if target.startswith(("https://","http://","#")):continue
        relative=target.split("#",1)[0]
        if relative and not (path.parent/relative).exists():broken.append(f"{path.relative_to(root)}: {target}")
if broken:raise SystemExit("\n".join(broken))
print(f"LULUS {len(files)} dokumen, link file relatif valid")
