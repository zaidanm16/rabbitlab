#!/usr/bin/env python3
"""Disposable single-broker integration environment. Binds only loopback ports."""
import os
import secrets
import signal
import subprocess
import sys
import tempfile
import time
import urllib.request
import threading
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
PORT = {"postgres": 55473, "rabbit": 55673, "management": 55672, "metrics":55692, "order": 58080, "inventory": 58081,
        "provider": 58082, "audit": 58083, "payment": 58084, "notification": 58085, "store": 54173}
POSTGRES = "postgres:17-alpine@sha256:a14efa697bb582f59212a4f2005ba9429e8d5d1211c0473420c5355b81413006"
RABBIT = "rabbitmq:4.2.2-management@sha256:ec89397aca0559e8bfe6df98f633ae120abf5301dfb7356fae138aed4c011e89"

def run(*args, **kwargs):
    try:
        return subprocess.run(args, check=True, cwd=ROOT, **kwargs)
    except subprocess.CalledProcessError as error:
        raise RuntimeError(f"{args[0]} {args[1]} exited {error.returncode}") from None

def available(url):
    for _ in range(90):
        try:
            with urllib.request.urlopen(url, timeout=1):
                return
        except OSError:
            time.sleep(1)
    raise RuntimeError(f"Service startup timeout {url}")

def main():
    if len(sys.argv) != 2 or sys.argv[1] not in {"test", "serve"}:
        raise SystemExit("Usage: scripts/local.py {test|serve}")
    with tempfile.TemporaryDirectory(prefix="rabbitlab-") as directory:
        stem = "rabbitlab-" + Path(directory).name.rsplit("-", 1)[-1].lower()
        work = Path(directory)
        db_name, amqp_name = stem+"-db", stem+"-broker"
        password = secrets.token_hex(24)
        operator = os.getenv("OPERATOR_TOKEN") or secrets.token_hex(32)
        if len(operator.encode())<32: raise SystemExit("OPERATOR_TOKEN harus minimal 32 byte")
        base=f"http://127.0.0.1:{PORT['store']}"
        env = os.environ | {
            "LAB_LOCAL":"1", "HTTP_HOST":"127.0.0.1", "OPERATOR_TOKEN":operator, "SESSION_SECRET":secrets.token_hex(32),
            "AMQP_URL":f"amqps://lab:{password}@127.0.0.1:{PORT['rabbit']}/commerce?heartbeat=15",
            "AMQP_SERVER_NAME":"localhost","AMQP_CA_FILE":str(work/"ca.crt"),"SSL_CERT_FILE":str(work/"ca.crt"),
            "PUBLIC_ORIGIN":base, "ORDER_API_ORIGIN":f"http://127.0.0.1:{PORT['order']}",
            "INVENTORY_URL":f"http://127.0.0.1:{PORT['inventory']}",
            "NOTIFICATION_URL":f"http://127.0.0.1:{PORT['notification']}",
            "PROVIDER_URL":f"http://127.0.0.1:{PORT['provider']}",
            "EVENT_SCHEMA":str(ROOT/"contracts/schemas/event.json"),
            "LAB_DELAY_NOTIFICATION": "0",
        }
        processes,containers,logs=[],[],[]
        keep_logs = os.getenv("RABBITLAB_EVIDENCE")
        chaos_results=[]
        def start(role, command, database, port=8080, fault=None):
            child=env | {"ROLE":role, "PORT":str(port), "DATABASE_URL":f"postgres://lab:{password}@127.0.0.1:{PORT['postgres']}/{database}?sslmode=disable"}
            if role=="audit":
                child["AUDIT_READ_DATABASE_URL"]=child["DATABASE_URL"]
            if fault:
                child[fault[0]]=fault[1]
            f=(work/f"{role}.log").open("a")
            logs.append(f)
            process=subprocess.Popen(command,cwd=ROOT,env=child,stdout=f,stderr=f)
            processes.append(process)
            if fault:
                def restart():
                    code=process.wait()
                    if code==fault[2]:
                        chaos_results.append(code)
                        start(role,command,database,port)
                threading.Thread(target=restart,daemon=True).start()
        collector=None
        try:
            if os.getenv("RABBITLAB_TRACE")=="1":
                sys.path.insert(0,str(ROOT/"tests"))
                from trace_capture import TraceCapture
                collector=TraceCapture()
                env["OTEL_EXPORTER_OTLP_ENDPOINT"]=collector.url
            # The Go/Rust HTTP ports can be separate on the same host.
            run("npm","--prefix","apps/node","ci","--ignore-scripts")
            run("npm","--prefix","apps/store","ci","--ignore-scripts")
            run("npm","--prefix","apps/store","run","build",env=env)
            run("go","-C","apps/go","build","-mod=readonly","-o",str(work/"worker"),"./cmd/worker")
            run("cargo","build","--locked","--manifest-path","apps/payment/Cargo.toml")
            if os.getenv("RABBITLAB_BENCHMARK")=="1":
                run("go","-C","apps/go","build","-mod=readonly","-o",str(work/"benchmark"),"./cmd/benchmark")
            with (work/"definitions.json").open("w") as f:
                run("python3","scripts/topology.py","local",stdout=f)
            run("openssl","req","-x509","-newkey","rsa:2048","-nodes","-keyout",str(work/"tls.key"),
                "-out",str(work/"ca.crt"),"-subj","/CN=RabbitLab Local", "-days","3",
                "-addext","subjectAltName=IP:127.0.0.1,DNS:localhost",stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL)
            # The disposable test key must be readable by the broker's container UID.
            (work/"tls.key").chmod(0o644)
            (work/"advanced.config").write_text("[{rabbit,[{dead_letter_worker_publisher_confirm_timeout,5000}]}].\n")
            (work/"enabled_plugins").write_text("[rabbitmq_management,rabbitmq_prometheus].\n")
            (work/"rabbitmq.conf").write_text(
                "listeners.tcp = none\nlisteners.ssl.default = 5671\n"
                "ssl_options.cacertfile = /lab/ca.crt\nssl_options.certfile = /lab/ca.crt\nssl_options.keyfile = /lab/tls.key\n"
                "ssl_options.verify = verify_none\nssl_options.fail_if_no_peer_cert = false\n"
                "definitions.import_backend = local_filesystem\n"
                "definitions.local.path = /lab/definitions.json\n"
                "default_user = lab\n"
                f"default_pass = {password}\n")
            run("docker","run","--rm","-d","--name",db_name,"--label",f"rabbitlab.run={stem}",
                "-e","POSTGRES_USER=lab","-e",f"POSTGRES_PASSWORD={password}",
                "-p",f"127.0.0.1:{PORT['postgres']}:5432",POSTGRES,stdout=subprocess.DEVNULL)
            containers.append(db_name)
            run("docker","run","--rm","-d","--name",amqp_name,"--label",f"rabbitlab.run={stem}",
                "-e","RABBITMQ_DEFAULT_USER=lab","-e",f"RABBITMQ_DEFAULT_PASS={password}",
                "-p",f"127.0.0.1:{PORT['rabbit']}:5671","-p",f"127.0.0.1:{PORT['management']}:15672",
                "-p",f"127.0.0.1:{PORT['metrics']}:15692",
                "-v",f"{work}/definitions.json:/lab/definitions.json:ro","-v",f"{work}/rabbitmq.conf:/etc/rabbitmq/rabbitmq.conf:ro",
                "-v",f"{work}/enabled_plugins:/etc/rabbitmq/enabled_plugins:ro",
                "-v",f"{work}/advanced.config:/etc/rabbitmq/advanced.config:ro",
                "-v",f"{work}/ca.crt:/lab/ca.crt:ro","-v",f"{work}/tls.key:/lab/tls.key:ro",
                RABBIT,stdout=subprocess.DEVNULL)
            containers.append(amqp_name)
            for _ in range(30):
                if subprocess.call(["docker","exec",db_name,"pg_isready","-h","127.0.0.1","-U","lab","-d","postgres"],
                                   stdout=subprocess.DEVNULL)==0:
                    break
                time.sleep(1)
            else:
                raise RuntimeError("PostgreSQL startup timeout")
            for service in ("order","inventory","payment","provider","audit","notification"):
                run("docker","exec",db_name,"createdb","-U","lab",service)
                run("bash","scripts/migrate.sh",service,env=env|{"PGHOST":"127.0.0.1","PGPORT":str(PORT["postgres"]),"PGDATABASE":service,"PGUSER":"lab","PGPASSWORD":password})
            run("docker","exec",amqp_name,"rabbitmqctl","await_startup","--timeout","60",stdout=subprocess.DEVNULL)
            run("docker","exec",amqp_name,"rabbitmqctl","add_user","lab",password,stdout=subprocess.DEVNULL) if subprocess.call(
                ["docker","exec",amqp_name,"rabbitmqctl","authenticate_user","lab",password],
                stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL)!=0 else None
            run("docker","exec",amqp_name,"rabbitmqctl","set_user_tags","lab","administrator",stdout=subprocess.DEVNULL)
            run("docker","exec",amqp_name,"rabbitmqctl","set_permissions","-p","commerce","lab",".*",".*",".*",stdout=subprocess.DEVNULL)
            if os.getenv("RABBITLAB_BENCHMARK")=="1":
                run("docker","exec",amqp_name,"rabbitmqctl","add_vhost","commerce-bench",stdout=subprocess.DEVNULL)
                run("docker","exec",amqp_name,"rabbitmqctl","set_permissions","-p","commerce-bench","lab",".*",".*",".*",stdout=subprocess.DEVNULL)
                env["LAB_BENCH_URL"]=env["AMQP_URL"].replace("/commerce?","/commerce-bench?")
                env["LAB_BENCH_GO"]=str(work/"benchmark")
            node=["node","apps/node/src/main.ts"]
            go=[str(work/"worker")]
            rust=[str(ROOT/"apps/payment/target/debug/rabbitlab-payment")]
            for role in ("order-api","order-worker","order-relay","notification-api","notification-worker"):
                group=role.split("-")[0]
                fault=("LAB_EXIT_AFTER_PUBLISH","order-relay",74) if role=="order-relay" and os.getenv("RABBITLAB_CHAOS")=="1" else None
                start(role,node,group,PORT.get(group,8080),fault)
            for role,command in [("inventory",go),("audit",go),("payment",rust),("provider",rust)]:
                fault=("LAB_EXIT_AFTER_COMMIT","inventory",73) if role=="inventory" and os.getenv("RABBITLAB_CHAOS")=="1" else None
                start(role,command,role,PORT[role],fault)
            f=(work/"store.log").open("w")
            logs.append(f)
            processes.append(subprocess.Popen(["node","node_modules/vite/bin/vite.js","preview","--host","127.0.0.1","--port",str(PORT["store"]),"--strictPort"],
                                              cwd=ROOT/"apps/store",env=env,stdout=f,stderr=f))
            for role in ("order","inventory","payment","provider","notification","audit"):
                available(f"http://127.0.0.1:{PORT[role]}/readyz")
            available(base+"/api/v1/catalog")
            print("Local RabbitLab:",base,flush=True)
            if sys.argv[1]=="test":
                test_env=env | {"LAB_URL":base,"LAB_PG_CONTAINER":db_name,"LAB_AMQP_CONTAINER":amqp_name,
                                "LAB_AUDIT_URL":f"http://127.0.0.1:{PORT['audit']}/internal/audit",
                                "LAB_RABBIT_MANAGEMENT":f"http://127.0.0.1:{PORT['management']}/api",
                                "LAB_RABBIT_METRICS":f"http://127.0.0.1:{PORT['metrics']}/metrics/per-object",
                                "LAB_RABBIT_PASSWORD":password}
                run("python3","tests/integration.py",env=test_env)
                run("python3","tests/delivery.py",env=test_env)
                run("python3","tests/restore.py",env=test_env)
                if collector: collector.verify()
                if os.getenv("RABBITLAB_CONNECTIVITY")=="1": run("python3","-u","tests/connectivity.py",env=test_env)
                if os.getenv("RABBITLAB_RETRY_WINDOWS")=="1": run("python3","tests/retry_windows.py",env=test_env)
                if os.getenv("RABBITLAB_CHAOS")=="1":
                    assert sorted(chaos_results)==[73,74],chaos_results
                    print("LULUS crash-after-commit dan crash-after-confirm: kedua proses keluar, restart, dan saldo tetap benar",flush=True)
                if os.getenv("RABBITLAB_BENCHMARK")=="1": run("node","tests/benchmark.mjs",env=test_env)
                if os.getenv("RABBITLAB_BROWSER")=="1":
                    run("node","tests/browser.mjs",env=test_env)
            else:
                while all(proc.poll() is None for proc in processes): time.sleep(1)
        finally:
            for process in processes:
                if process.poll() is None: process.send_signal(signal.SIGTERM)
            for process in processes:
                try: process.wait(timeout=4)
                except subprocess.TimeoutExpired: process.kill(); process.wait()
            if collector: collector.close()
            for f in logs: f.close()
            if keep_logs:
                # Keep app logs only. Secrets and runtime config remain in the temporary directory.
                target=Path(keep_logs).resolve()
                target.mkdir(parents=True,exist_ok=True)
                for log in work.glob("*.log"):
                    content=log.read_text().replace(password,"[redacted]").replace(operator,"[redacted]")
                    (target/log.name).write_text(content)
            for container in reversed(containers):
                subprocess.run(["docker","stop","--time","5",container],stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL)
if __name__=="__main__":
    signal.signal(signal.SIGTERM,lambda *_: (_ for _ in ()).throw(SystemExit(143)))
    main()
