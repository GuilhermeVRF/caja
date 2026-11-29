"""Static checks on the agent tool schemas.

The API validates every tool on every request, so one invalid schema breaks
the whole chat. Mocked agent tests never reach that validation; these do the
checks locally.
"""

import pytest

from app.agent.tools import HANDLERS, TOOLS

JSON_TYPES = {"string": str, "number": (int, float), "integer": int, "boolean": bool}


def _walk(schema: dict, path: str):
    yield path, schema
    for key, child in schema.get("properties", {}).items():
        yield from _walk(child, f"{path}.{key}")
    if "items" in schema:
        yield from _walk(schema["items"], f"{path}[]")
    for index, option in enumerate(schema.get("anyOf", [])):
        yield from _walk(option, f"{path}|{index}")


@pytest.mark.parametrize("tool", TOOLS, ids=lambda tool: tool["name"])
def test_tool_schema_is_strict_compatible(tool):
    for path, node in _walk(tool["input_schema"], tool["name"]):
        assert not isinstance(node.get("type"), list), f"{path}: use anyOf instead of a type list"
        if "enum" in node:
            expected = JSON_TYPES[node["type"]]
            assert all(isinstance(value, expected) for value in node["enum"]), f"{path}: enum values must match type"
        if node.get("type") == "object":
            assert node.get("additionalProperties") is False, f"{path}: needs additionalProperties: false"
            assert set(node.get("required", [])) == set(node.get("properties", {})), f"{path}: every property must be required"


def test_every_tool_has_a_handler():
    assert {tool["name"] for tool in TOOLS} == set(HANDLERS)
