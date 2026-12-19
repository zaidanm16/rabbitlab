"""Loopback OTLP JSON receiver for the integration run."""
from collections import defaultdict
from http.server import BaseHTTPRequestHandler,ThreadingHTTPServer
import json
from threading import Lock,Thread
import time

class TraceCapture:
    def __init__(self):
        self.traces=defaultdict(list)
        self.lock=Lock()
        capture=self
        class Handler(BaseHTTPRequestHandler):
            def do_POST(self):
                length=int(self.headers.get("Content-Length","0"))
                if self.path!="/v1/traces" or not 0<length<=262144:
                    self.send_error(400);return
                doc=json.loads(self.rfile.read(length))
                with capture.lock:
                    for group in doc["resourceSpans"]:
                        service=next(attr["value"]["stringValue"] for attr in group["resource"]["attributes"] if attr["key"]=="service.name")
                        for scope in group["scopeSpans"]:
                            for span in scope["spans"]:
                                capture.traces[span["traceId"]].append((service,span))
                self.send_response(200);self.send_header("Content-Length","2");self.end_headers();self.wfile.write(b"{}")
            def log_message(self,*_):
                pass
        self.server=ThreadingHTTPServer(("127.0.0.1",0),Handler)
        self.thread=Thread(target=self.server.serve_forever,daemon=True)
        self.thread.start()
    @property
    def url(self):return f"http://127.0.0.1:{self.server.server_port}"
    def verify(self):
        for _ in range(12):
            with self.lock:
                for events in self.traces.values():
                    services={name for name,_ in events}
                    if not {"order-api","inventory","payment"}<=services:continue
                    spans={span["spanId"]:span for _,span in events}
                    roots={span["spanId"] for name,span in events if name=="order-api"}
                    for name,span in events:
                        if name!="payment":continue
                        parent=span.get("parentSpanId")
                        if parent in spans and spans[parent].get("parentSpanId") in roots:
                            print("LULUS OTLP: satu trace checkout Node → Inventory Go → rekonsiliasi Rust",flush=True)
                            return
            time.sleep(.5)
        raise AssertionError("No connected Node/Go/Rust span chain")
    def close(self):
        self.server.shutdown()
        self.server.server_close()
        self.thread.join()
