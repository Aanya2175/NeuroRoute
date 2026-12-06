"""Component modules. Importing them registers their components."""
import importlib
import logging

_MODULES = ["llm", "retriever", "tools", "media"]
_loaded = False


def load_all() -> None:
    global _loaded
    if _loaded:
        return
    for m in _MODULES:
        try:
            importlib.import_module(f"{__name__}.{m}")
        except Exception as e:  # a missing optional component must not take the system down
            logging.getLogger("neuroroute").warning("component module %s not loaded: %s", m, e)
    _loaded = True
