"""Типы заданий: проверка структуры, безопасное представление для клиента и проверка ответов.

Формат в базе (JSONB):
  payload — условие; answer — правильный ответ (никогда не отдаётся клиенту до ответа).

Пять типов (раздел 6 MVP):
  choice        — выбор ответа
  matching      — сопоставление пар
  ordering      — расстановка по порядку
  build_scheme  — сборка лестничной схемы
  find_error    — поиск ошибки (в списке строк или в схеме)

Авторский формат (контент-файлы) короче; `from_author` приводит его к формату базы.
"""
import random
from typing import Any

EXERCISE_TYPES = ("choice", "matching", "ordering", "build_scheme", "find_error")
SYMBOLS = ("no", "nc", "coil", "lamp")


class ExerciseError(ValueError):
    """Ошибка структуры задания (показывается автору контента)."""


# ---------------------------------------------------------------- вспомогательное

def _require(cond: bool, message: str) -> None:
    if not cond:
        raise ExerciseError(message)


def _str_list(value: Any, name: str, min_len: int = 2) -> list[str]:
    _require(isinstance(value, list) and len(value) >= min_len, f"{name}: нужен список не короче {min_len}")
    _require(all(isinstance(x, str) and x.strip() for x in value), f"{name}: элементы должны быть непустыми строками")
    _require(len(set(value)) == len(value), f"{name}: элементы должны быть уникальными")
    return value


def _rung_slots(rung: Any) -> list[str]:
    """Возвращает id слотов из описания ступени, проверяя структуру."""
    _require(isinstance(rung, list) and rung, "rung: нужен непустой список")
    ids: list[str] = []
    for item in rung:
        if isinstance(item, str):
            ids.append(item)
        else:
            _require(isinstance(item, dict) and set(item) == {"parallel"}, "rung: элемент — id слота или {parallel: [...]}")
            branches = item["parallel"]
            _require(isinstance(branches, list) and len(branches) >= 2, "rung.parallel: нужно минимум две ветви")
            for branch in branches:
                _require(isinstance(branch, list) and branch, "rung.parallel: ветвь — непустой список id слотов")
                for slot in branch:
                    _require(isinstance(slot, str), "rung.parallel: id слота должен быть строкой")
                    ids.append(slot)
    _require(len(set(ids)) == len(ids), "rung: id слотов не должны повторяться")
    return ids


def _validate_scheme(scheme: dict, *, filled_allowed: bool = True) -> list[str]:
    """Проверяет блок схемы (rung/slots/elements/filled). Возвращает id слотов ступени."""
    _require(isinstance(scheme, dict), "схема должна быть объектом")
    slot_ids = _rung_slots(scheme.get("rung"))
    slots = scheme.get("slots", {})
    _require(isinstance(slots, dict), "slots: нужен объект id → подпись")
    _require(set(slots) <= set(slot_ids), "slots: подписи для несуществующих слотов")
    elements = scheme.get("elements")
    _require(isinstance(elements, list) and elements, "elements: нужен непустой список")
    element_ids = []
    for el in elements:
        _require(isinstance(el, dict) and {"id", "symbol", "label"} <= set(el), "elements: нужны поля id, symbol, label")
        _require(el["symbol"] in SYMBOLS, f"elements: символ должен быть из {SYMBOLS}")
        element_ids.append(el["id"])
    _require(len(set(element_ids)) == len(element_ids), "elements: id должны быть уникальными")
    filled = scheme.get("filled", {})
    _require(isinstance(filled, dict), "filled: нужен объект слот → элемент")
    _require(filled_allowed or not filled, "filled здесь не поддерживается")
    for slot, el_id in filled.items():
        _require(slot in slot_ids, f"filled: нет слота {slot}")
        _require(el_id in element_ids, f"filled: нет элемента {el_id}")
    return slot_ids


# ---------------------------------------------------------------- проверка структуры

def validate_exercise(type_: str, payload: dict, answer: dict) -> None:
    _require(type_ in EXERCISE_TYPES, f"неизвестный тип задания: {type_}")
    _require(isinstance(payload, dict) and isinstance(answer, dict), "payload и answer должны быть объектами")
    _require(isinstance(payload.get("prompt"), str) and payload["prompt"].strip(), "prompt: нужен текст вопроса")

    if type_ == "choice":
        options = _str_list(payload.get("options"), "options")
        _require(len(options) <= 6, "options: не больше 6 вариантов")
        correct = answer.get("correct")
        _require(isinstance(correct, int) and 0 <= correct < len(options), "answer.correct: индекс варианта")

    elif type_ == "matching":
        left = _str_list(payload.get("left"), "left")
        right = _str_list(payload.get("right"), "right")
        _require(len(left) == len(right), "left и right должны быть одной длины")
        pairs = answer.get("pairs")
        _require(isinstance(pairs, dict) and set(pairs) == set(left), "answer.pairs: ключи должны совпадать с left")
        _require(sorted(pairs.values()) == sorted(right), "answer.pairs: значения должны совпадать с right")

    elif type_ == "ordering":
        items = _str_list(payload.get("items"), "items")
        _require(answer.get("order") == items, "answer.order должен совпадать с items в правильном порядке")

    elif type_ == "build_scheme":
        slot_ids = _validate_scheme(payload)
        filled = payload.get("filled", {})
        to_fill = [s for s in slot_ids if s not in filled]
        _require(to_fill, "build_scheme: нет ни одного пустого слота")
        slots_answer = answer.get("slots")
        _require(isinstance(slots_answer, dict) and set(slots_answer) == set(to_fill),
                 "answer.slots: нужен элемент для каждого пустого слота")
        element_ids = {el["id"] for el in payload["elements"]}
        _require(set(slots_answer.values()) <= element_ids, "answer.slots: неизвестный элемент")

    elif type_ == "find_error":
        has_items = "items" in payload
        has_scheme = "rung" in payload
        _require(has_items != has_scheme, "find_error: либо items, либо схема (rung)")
        target = answer.get("target")
        _require(isinstance(target, str), "answer.target: id строки или слота")
        if has_items:
            items = payload["items"]
            _require(isinstance(items, list) and len(items) >= 2, "items: минимум две строки")
            ids = []
            for it in items:
                _require(isinstance(it, dict) and isinstance(it.get("id"), str) and isinstance(it.get("text"), str),
                         "items: элементы вида {id, text}")
                ids.append(it["id"])
            _require(len(set(ids)) == len(ids), "items: id должны быть уникальными")
            _require(target in ids, "answer.target: нет такой строки")
        else:
            slot_ids = _validate_scheme(payload)
            filled = payload.get("filled", {})
            _require(set(slot_ids) == set(filled), "find_error: схема должна быть заполнена целиком (filled)")
            _require(target in slot_ids, "answer.target: нет такого слота")


# ---------------------------------------------------------------- авторский формат → база

def from_author(item: dict) -> dict:
    """Приводит короткий авторский формат к {type, payload, answer, explanation}."""
    if "payload" in item and "answer" in item:  # уже формат базы
        result = {k: item[k] for k in ("type", "payload", "answer")}
        result["explanation"] = item.get("explanation", "")
        validate_exercise(result["type"], result["payload"], result["answer"])
        return result

    type_ = item.get("type")
    explanation = item.get("explanation", "")
    prompt = item.get("prompt", "")
    if type_ == "choice":
        payload = {"prompt": prompt, "options": item.get("options")}
        answer = {"correct": item.get("correct")}
    elif type_ == "matching":
        pairs = item.get("pairs") or []
        payload = {"prompt": prompt, "left": [p[0] for p in pairs], "right": [p[1] for p in pairs]}
        answer = {"pairs": {p[0]: p[1] for p in pairs}}
    elif type_ == "ordering":
        payload = {"prompt": prompt, "items": item.get("items")}
        answer = {"order": item.get("items")}
    elif type_ == "build_scheme":
        payload = {"prompt": prompt, **{k: item[k] for k in ("rung", "slots", "elements", "filled") if k in item}}
        answer = {"slots": item.get("answer")}
    elif type_ == "find_error":
        if "items" in item:
            lines = item["items"]
            payload = {"prompt": prompt, "items": [{"id": f"i{i}", "text": t} for i, t in enumerate(lines)]}
            answer = {"target": f"i{item.get('error')}"}
        else:
            payload = {"prompt": prompt, **{k: item[k] for k in ("rung", "slots", "elements", "filled") if k in item}}
            answer = {"target": item.get("error")}
    else:
        raise ExerciseError(f"неизвестный тип задания: {type_}")
    validate_exercise(type_, payload, answer)
    return {"type": type_, "payload": payload, "answer": answer, "explanation": explanation}


# ---------------------------------------------------------------- представление для клиента

def _shuffled(items: list, rng: random.Random, keep_different_from: list | None = None) -> list:
    result = list(items)
    for _ in range(10):
        rng.shuffle(result)
        if keep_different_from is None or result != keep_different_from or len(result) < 2:
            break
    return result


def public_payload(type_: str, payload: dict, rng: random.Random | None = None) -> dict:
    """Условие для клиента: без ответа, с перемешанными списками."""
    rng = rng or random.Random()
    data = dict(payload)
    if type_ == "matching":
        data["right"] = _shuffled(payload["right"], rng)
    elif type_ == "choice":
        data["options"] = _shuffled(payload["options"], rng)
    elif type_ == "ordering":
        data["items"] = _shuffled(payload["items"], rng, keep_different_from=payload["items"])
    elif type_ == "build_scheme":
        data["elements"] = _shuffled(payload["elements"], rng)
    return data


# ---------------------------------------------------------------- проверка ответа

def check_answer(type_: str, payload: dict, answer: dict, submitted: dict) -> bool:
    """Клиент отправляет текст выбранного варианта (варианты перемешиваются на сервере)."""
    if not isinstance(submitted, dict):
        return False
    if type_ == "choice":
        return submitted.get("choice") == payload["options"][answer["correct"]]
    if type_ == "matching":
        return submitted.get("pairs") == answer["pairs"]
    if type_ == "ordering":
        return submitted.get("order") == answer["order"]
    if type_ == "build_scheme":
        return submitted.get("slots") == answer["slots"]
    if type_ == "find_error":
        return submitted.get("target") == answer["target"]
    return False


def correct_text(type_: str, payload: dict, answer: dict) -> str:
    """Человекочитаемый правильный ответ (показывается после ответа)."""
    if type_ == "choice":
        return payload["options"][answer["correct"]]
    if type_ == "matching":
        return "; ".join(f"{left} — {right}" for left, right in answer["pairs"].items())
    if type_ == "ordering":
        return " → ".join(answer["order"])
    if type_ == "build_scheme":
        labels = {el["id"]: el["label"] for el in payload["elements"]}
        return "; ".join(f"{payload.get('slots', {}).get(slot, slot)}: {labels[el]}" for slot, el in answer["slots"].items())
    if type_ == "find_error":
        if "items" in payload:
            return next(it["text"] for it in payload["items"] if it["id"] == answer["target"])
        return payload.get("slots", {}).get(answer["target"], answer["target"])
    return ""
