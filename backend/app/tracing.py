import logging
from contextvars import ContextVar
from time import perf_counter

from langgraph.errors import GraphInterrupt

request_id = ContextVar("request_id", default="-")
logger = logging.getLogger("uvicorn.error")


def traced_node(workflow, node, handler):
    def run(state):
        started = perf_counter()
        outcome = "ok"
        try:
            return handler(state)
        except GraphInterrupt:
            outcome = "paused"
            raise
        except Exception as exc:
            outcome = type(exc).__name__
            raise
        finally:
            logger.info(
                "graph request_id=%s workflow=%s node=%s outcome=%s duration_ms=%.1f",
                request_id.get(), workflow, node, outcome, (perf_counter() - started) * 1000,
            )

    return run
