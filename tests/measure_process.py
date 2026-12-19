#!/usr/bin/env python3
import resource
import subprocess
import sys
completed=subprocess.run(sys.argv[1:])
usage=resource.getrusage(resource.RUSAGE_CHILDREN)
print(f"BENCH_RESOURCE user_s={usage.ru_utime:.4f} system_s={usage.ru_stime:.4f} max_rss_KiB={usage.ru_maxrss}",file=sys.stderr)
sys.exit(completed.returncode)
