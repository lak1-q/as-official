"""Кириллица в прямом запросе сохраняется при чтении из аргумента и UTF-8 файла."""
import importlib.util
import json
from pathlib import Path

import httpx
import pytest


@pytest.mark.parametrize("from_file", [False, True])
def test_direct_request_preserves_russian(monkeypatch, tmp_path, capsys, from_file):
    script = Path(__file__).resolve().parents[2] / "output" / "sharellm_request.py"
    spec = importlib.util.spec_from_file_location("sharellm_request", script)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    question = "Объясни принцип работы ПИД-регулятора: ошибка, ёмкость и обратная связь."
    if from_file:
        question_file = tmp_path / "question.txt"
        question_file.write_text(question, encoding="utf-8-sig")
        argv = [str(script), "--question-file", str(question_file)]
    else:
        argv = [str(script), "--question", question]
    monkeypatch.setattr("sys.argv", argv)
    monkeypatch.setattr(module, "dotenv_values", lambda *args, **kw: {
        "SHARELLM_API_KEY": "secret-test-key", "SHARELLM_MODEL": "test-model"})
    def post(url, *, headers, content, timeout):
        assert url == "https://sharellm.net/v1/chat/completions"
        assert headers["Content-Type"] == "application/json; charset=utf-8"
        # На проводе ASCII-совместимый JSON, после разбора — исходный русский вопрос.
        assert content.isascii()
        assert json.loads(content)["messages"][1]["content"] == question
        return httpx.Response(200, json={"choices": [{"message": {"content": "Русский ответ secret-test-key"}}]})
    monkeypatch.setattr(module.httpx, "post", post)
    module.main()
    output = capsys.readouterr().out
    assert question in output
    assert "secret-test-key" not in output
    assert "HTTP: 200" in output
