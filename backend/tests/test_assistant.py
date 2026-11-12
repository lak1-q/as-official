"""Проверяем маршрутизацию источников, личную историю и сбои API без расхода квоты."""
import json

import httpx
import pytest
from alembic import command
from fastapi import HTTPException
from sqlalchemy import inspect, select

from app import ai_assistant as ai
from app.config import settings
from app.db import alembic_config
from app.models import AiMaterial, Course, Exercise, Lesson
from tests.conftest import register
from tests.test_migrations import _engine


@pytest.fixture(autouse=True)
def assistant_settings(monkeypatch):
    monkeypatch.setattr(settings, "sharellm_api_key", None)
    monkeypatch.setattr(settings, "sharellm_model", "test-model")
    monkeypatch.setattr(settings, "sharellm_search_model", "")
    monkeypatch.setattr(settings, "sharellm_base_url", "https://sharellm.net/v1")


def material(source_id="exercise:1"):
    return ai.Material(
        title="ПИД-регулятор",
        summary=[{"heading": f"Раздел {i}", "body": "Учебное объяснение", "source_ids": [source_id]} for i in range(2)],
        questions=[{"prompt": f"Вопрос {i}", "options": ["Да", "Нет", "Иногда", "Никогда"],
                    "correct_index": i % 4, "explanation": "Объяснение ответа", "source_ids": [source_id]} for i in range(5)],
    )


def fake_completion(monkeypatch, outputs):
    calls = []
    sequence = iter(outputs)

    def complete(instruction, data, schema, *, online=False):
        calls.append({"schema": schema, "data": data, "online": online})
        return next(sequence)

    monkeypatch.setattr(ai, "completion", complete)
    return calls


def test_local_retrieval_excludes_unpublished(seeded):
    rows = ai.retrieve(seeded, "ПИД-регулятор", ["регулирование"])
    assert rows and len(rows) <= 12
    ids = [int(row["id"].split(":")[1]) for row in rows]
    lesson = seeded.get(Lesson, seeded.get(Exercise, ids[0]).lesson_id)
    lesson.status = "draft"
    seeded.commit()
    excluded = {e.id for e in lesson.exercises}
    assert not excluded.intersection(int(row["id"].split(":")[1]) for row in ai.retrieve(seeded, "ПИД-регулятор", ["регулирование"]))
    for course in seeded.scalars(select(Course)):
        course.status = "draft"
    seeded.commit()
    assert ai.retrieve(seeded, "ПИД-регулятор", ["регулирование"]) == []


def test_local_first_without_web(seeded, monkeypatch):
    source = ai.retrieve(seeded, "ПИД-регулятор", ["регулирование"])[0]
    calls = fake_completion(monkeypatch, [ai.TopicPlan(educational=True, search_terms=["регулирование"]),
                                        ai.Draft(status="ready", material=material(source["id"]))])
    result, sources = ai.generate(seeded, "ПИД-регулятор")
    assert result.title and sources == [{key: source[key] for key in ("id", "kind", "title", "url")}]
    assert len(calls) == 2 and not any(c["online"] for c in calls)
    assert "answer" in calls[1]["data"]["sources"][0]


def test_web_only_after_insufficient_local_material(seeded, monkeypatch):
    calls = fake_completion(monkeypatch, [
        ai.TopicPlan(educational=True, search_terms=["регулирование"]),
        ai.Draft(status="needs_web", material=None),
        ai.Research(sources=[ai.WebSource(title="Учебник", url="https://example.edu/pid", excerpt="ПИД: теория")]),
        ai.Draft(status="ready", material=material("web:1")),
    ])
    _, sources = ai.generate(seeded, "ПИД-регулятор")
    assert [c["online"] for c in calls] == [False, False, True, False]
    assert sources[0]["url"] == "https://example.edu/pid" and sources[0]["kind"] == "web"


def test_missing_local_results_goes_to_web(db, monkeypatch):
    calls = fake_completion(monkeypatch, [
        ai.TopicPlan(educational=True, search_terms=["математика"]),
        ai.Research(sources=[ai.WebSource(title="Учебник", url="https://example.edu/math", excerpt="Определение")]),
        ai.Draft(status="ready", material=material("web:1")),
    ])
    ai.generate(db, "Математика")
    assert [c["online"] for c in calls] == [False, True, False]


def test_entertainment_rejected_before_retrieval(db, monkeypatch):
    calls = fake_completion(monkeypatch, [ai.TopicPlan(educational=False, search_terms=[])])
    with pytest.raises(HTTPException) as error:
        ai.generate(db, "Расскажи анекдот")
    assert error.value.status_code == 422 and len(calls) == 1


def test_unknown_citation_is_rejected(db, monkeypatch):
    fake_completion(monkeypatch, [
        ai.TopicPlan(educational=True, search_terms=["математика"]),
        ai.Research(sources=[ai.WebSource(title="Учебник", url="https://example.edu/math", excerpt="Определение")]),
        ai.Draft(status="ready", material=material("exercise:999999")),
    ])
    with pytest.raises(HTTPException) as error:
        ai.generate(db, "Математика")
    assert error.value.status_code == 502


def test_web_failure_is_not_replaced_by_unsupported_answer(db, monkeypatch):
    fake_completion(monkeypatch, [ai.TopicPlan(educational=True, search_terms=[]), ai.Research(sources=[])])
    with pytest.raises(HTTPException) as error:
        ai.generate(db, "Математика")
    assert error.value.status_code == 503


def test_private_history_grading_and_no_xp(client, seeded, monkeypatch):
    owner = register(client)
    other = register(client, "other@example.com")
    monkeypatch.setattr(ai, "generate", lambda db, topic: (material(), [
        {"id": "exercise:1", "kind": "local", "title": "Урок", "url": "/courses/1"}]))
    before = client.get("/api/me", headers=owner).json()
    response = client.post("/api/assistant/materials", headers=owner, json={"topic": "  ПИД-регулятор  "})
    assert response.status_code == 201, response.text
    data = response.json()
    assert data["topic"] == "ПИД-регулятор" and data["review"] is None
    assert "correct_index" not in data["questions"][0] and "explanation" not in data["questions"][0]
    url = f"/api/assistant/materials/{data['id']}"
    assert client.get(url, headers=other).status_code == 404
    assert client.post(url + "/quiz", headers=other, json={"answers": [0] * 5}).status_code == 404
    assert client.get("/api/assistant/materials", headers=other).json()["items"] == []
    assert client.post(url + "/quiz", headers=owner, json={"answers": [0]}).status_code == 422
    assert client.post(url + "/quiz", headers=owner, json={"answers": [True] * 5}).status_code == 422
    graded = client.post(url + "/quiz", headers=owner, json={"answers": [0, 1, 2, 3, 0]}).json()
    assert graded["review"]["correct"] == 5 and graded["questions"][0]["explanation"]
    assert client.get(url, headers=owner).json()["review"] == graded["review"]
    assert client.get("/api/assistant/materials", headers=owner).json()["items"][0]["completed"] is True
    assert client.get("/api/me", headers=owner).json() == before
    assert seeded.scalar(select(AiMaterial)).user_id is not None


def test_history_pagination(client, seeded):
    owner = register(client)
    user_id = client.get("/api/me", headers=owner).json()["id"]
    seeded.add_all([AiMaterial(user_id=user_id, topic="Тема", title=f"Конспект {i}", content={}, sources=[]) for i in range(32)])
    seeded.commit()
    first = client.get("/api/assistant/materials", headers=owner).json()
    assert len(first["items"]) == 30
    second = client.get(f"/api/assistant/materials?before={first['next_before']}", headers=owner).json()
    assert len(second["items"]) == 2 and second["next_before"] is None
    assert not {row["id"] for row in first["items"]} & {row["id"] for row in second["items"]}


def test_auth_and_input_and_unconfigured(client, monkeypatch):
    assert client.get("/api/assistant/materials").status_code == 401
    assert client.get("/api/assistant/status").status_code == 401
    owner = register(client)
    monkeypatch.setattr(settings, "sharellm_api_key", None)
    assert client.get("/api/assistant/status", headers=owner).json() == {"configured": False}
    for topic in ["  ", "x" * 1001]:
        assert client.post("/api/assistant/materials", headers=owner, json={"topic": topic}).status_code == 422
    assert client.post("/api/assistant/materials", headers=owner, json={"topic": "ПИД-регулятор"}).status_code == 503
    assert client.get("/api/assistant/materials", headers=owner).json()["items"] == []


@pytest.mark.parametrize("status, expected", [(400, 503), (401, 503), (402, 503), (403, 503), (404, 503), (422, 503), (429, 503), (500, 502), (502, 502), (503, 502)])
def test_provider_errors_do_not_expose_response_or_key(monkeypatch, status, expected):
    monkeypatch.setattr(settings, "sharellm_api_key", "secret-test-key")
    def post(*args, **kwargs):
        return httpx.Response(status, request=httpx.Request("POST", "https://sharellm.net/v1/chat/completions"),
                              text="ShareLLM Routeway secret-test-key: internal details")
    monkeypatch.setattr(httpx.Client, "post", post)
    with pytest.raises(HTTPException) as error:
        ai.completion("test", {}, ai.TopicPlan)
    assert error.value.status_code == expected and "secret-test-key" not in error.value.detail
    assert "sharellm" not in error.value.detail.casefold()
    assert "routeway" not in error.value.detail.casefold()


def test_provider_connection_error(monkeypatch):
    monkeypatch.setattr(settings, "sharellm_api_key", "secret-test-key")
    def post(*args, **kwargs):
        raise httpx.ConnectError("internal network details")
    monkeypatch.setattr(httpx.Client, "post", post)
    with pytest.raises(HTTPException) as error:
        ai.completion("test", {}, ai.TopicPlan)
    assert error.value.status_code == 502
    assert "Не удалось подключиться" in error.value.detail
    assert "internal network details" not in error.value.detail


def test_provider_timeout_and_invalid_json(monkeypatch):
    monkeypatch.setattr(settings, "sharellm_api_key", "secret-test-key")
    def post(*args, **kwargs):
        raise httpx.ReadTimeout("timeout")
    monkeypatch.setattr(httpx.Client, "post", post)
    with pytest.raises(HTTPException) as error:
        ai.completion("test", {}, ai.TopicPlan)
    assert error.value.status_code == 504
    monkeypatch.setattr(httpx.Client, "post", lambda *a, **kw: httpx.Response(
        200, request=httpx.Request("POST", "https://sharellm.net/v1/chat/completions"),
        json={"choices": [{"message": {"content": "not json"}}]}))
    with pytest.raises(HTTPException) as error:
        ai.completion("test", {}, ai.TopicPlan)
    assert error.value.status_code == 502


def test_provider_payload_and_fenced_json(monkeypatch):
    monkeypatch.setattr(settings, "sharellm_api_key", "secret-test-key")
    monkeypatch.setattr(settings, "sharellm_model", "test-model")
    def post(self, url, *, headers, content):
        payload = json.loads(content)
        assert url.endswith("/v1/chat/completions")
        assert headers["Authorization"] == "Bearer secret-test-key"
        assert headers["Content-Type"] == "application/json; charset=utf-8"
        assert content.isascii()
        assert payload["model"] == "test-model"
        assert len(payload["messages"]) == 2
        assert payload["stream"] is False
        assert payload["max_tokens"] == 1024
        return httpx.Response(200, request=httpx.Request("POST", url), json={"choices": [{
            "message": {"content": '```json\n{"educational":true,"search_terms":["ПИД"]}\n```'}, "finish_reason": "stop"}]})
    monkeypatch.setattr(httpx.Client, "post", post)
    assert ai.completion("test", {}, ai.TopicPlan).educational


def search_response(*, searched=True, cited=True, url="https://example.edu/pid"):
    return {"status": "completed", "output": [
        *([{"type": "web_search_call", "status": "completed", "action": {
            "sources": [{"type": "url", "url": url}] if cited else []}}] if searched else []),
        {"type": "message", "content": [{"type": "output_text", "text": json.dumps({
            "sources": [{"title": "Учебник", "url": url, "excerpt": "ПИД: теория"}]}), "annotations": []}]},
    ]}


def test_search_uses_responses_and_separate_model(monkeypatch):
    monkeypatch.setattr(settings, "sharellm_api_key", "secret-test-key")
    monkeypatch.setattr(settings, "sharellm_search_model", "search-model")
    def post(self, url, *, headers, content):
        payload = json.loads(content)
        assert url == "https://sharellm.net/v1/responses"
        assert headers["Authorization"] == "Bearer secret-test-key"
        assert headers["Content-Type"] == "application/json; charset=utf-8"
        assert content.isascii()
        assert payload["model"] == "search-model"
        assert payload["tools"] == [{"type": "web_search"}]
        assert payload["tool_choice"] == "required"
        assert "messages" not in payload and len(payload["input"]) == 2
        assert json.loads(payload["input"][1]["content"]) == {"topic": "ПИД"}
        return httpx.Response(200, request=httpx.Request("POST", url), json=search_response())
    monkeypatch.setattr(httpx.Client, "post", post)
    result = ai.completion("Поиск", {"topic": "ПИД"}, ai.Research, online=True)
    assert result.sources[0].url == "https://example.edu/pid"


@pytest.mark.parametrize("searched,cited", [(False, True), (True, False)])
def test_search_rejects_results_without_tool_evidence(monkeypatch, searched, cited):
    monkeypatch.setattr(settings, "sharellm_api_key", "secret-test-key")
    monkeypatch.setattr(httpx.Client, "post", lambda self, url, **kw: httpx.Response(
        200, request=httpx.Request("POST", url), json=search_response(searched=searched, cited=cited)))
    with pytest.raises(HTTPException) as error:
        ai.completion("Поиск", {}, ai.Research, online=True)
    assert error.value.status_code == 502


def test_search_rejects_invented_urls(monkeypatch):
    monkeypatch.setattr(settings, "sharellm_api_key", "secret-test-key")
    payload = search_response()
    payload["output"][0]["action"]["sources"][0]["url"] = "https://example.edu/another"
    monkeypatch.setattr(httpx.Client, "post", lambda self, url, **kw: httpx.Response(
        200, request=httpx.Request("POST", url), json=payload))
    with pytest.raises(HTTPException) as error:
        ai.completion("Поиск", {}, ai.Research, online=True)
    assert error.value.status_code == 502


def test_search_accepts_citation_annotations():
    payload = search_response(cited=False)
    payload["output"][1]["content"][0]["annotations"] = [
        {"type": "url_citation", "url": "https://example.edu/pid"}]
    _, urls = ai._online_result(payload)
    assert urls == {"https://example.edu/pid"}


def test_status_needs_both_key_and_model(client, monkeypatch):
    owner = register(client)
    monkeypatch.setattr(settings, "sharellm_api_key", "secret-test-key")
    assert client.get("/api/assistant/status", headers=owner).json() == {"configured": True}
    monkeypatch.setattr(settings, "sharellm_model", " ")
    assert client.get("/api/assistant/status", headers=owner).json() == {"configured": False}


@pytest.mark.parametrize("escaped_input", [False, True])
def test_russian_topic_survives_http_round_trip(client, seeded, monkeypatch, escaped_input):
    owner = register(client)
    topic = 'Объясни ПИД-регулятор: ёмкость, "ошибка" и обратная связь. ⚙️\nПриведи пример.'
    source_id = ai.retrieve(seeded, topic, ["ПИД-регулятор"])[0]["id"]
    monkeypatch.setattr(settings, "sharellm_api_key", "secret-test-key")
    requests = []
    real_client = httpx.Client

    def provider(request):
        assert request.content.isascii()
        assert request.headers["content-type"] == "application/json; charset=utf-8"
        payload = json.loads(request.content)
        user_data = json.loads(payload["messages"][1]["content"])
        assert user_data["topic"] == topic
        requests.append(request)
        if len(requests) == 1:
            result = {"educational": True, "search_terms": ["ПИД-регулятор"]}
        else:
            assert user_data["sources"]
            result = {"status": "ready", "material": material(source_id).model_dump()}
        return httpx.Response(200, json={"choices": [{"message": {
            "content": json.dumps(result, ensure_ascii=False)}, "finish_reason": "stop"}]})

    # Все внешние HTTP-запросы перехватываются в памяти, квота не расходуется.
    monkeypatch.setattr(ai.httpx, "Client", lambda **kw: real_client(transport=httpx.MockTransport(provider), **kw))
    response = client.post("/api/assistant/materials", headers={**owner, "Content-Type": "application/json; charset=utf-8"},
                           content=json.dumps({"topic": topic}, ensure_ascii=escaped_input).encode("utf-8"))
    assert response.status_code == 201, response.text
    assert len(requests) == 2
    assert response.json()["topic"] == topic
    assert response.json()["title"] == "ПИД-регулятор"
    stored = seeded.get(AiMaterial, response.json()["id"])
    assert stored.topic == topic


@pytest.mark.parametrize("url", ["javascript:alert(1)", "data:text/html,test", "https://user:pass@example.com", "https://example.com/\nbad"])
def test_bad_source_urls(url):
    assert not ai.safe_web_url(url)


def test_ai_history_migration_preserves_existing_users():
    engine = _engine()
    with engine.begin() as conn:
        command.upgrade(alembic_config(conn), "0003")
        command.upgrade(alembic_config(conn), "head")
        assert "ai_materials" in inspect(conn).get_table_names()
        command.downgrade(alembic_config(conn), "0003")
        assert "ai_materials" not in inspect(conn).get_table_names()
        assert "exam_attempts" in inspect(conn).get_table_names()
