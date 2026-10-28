"""Исходник курса «Python с нуля»: задания описаны здесь, JSON в content/python/ генерируется.

    python content_src/python_course.py      (из папки backend)

Ожидаемые результаты не пишутся вручную: вывод для «предскажи вывод» и ответы тестов
получаются запуском эталонных решений, поэтому расходиться с кодом они не могут.
Чтобы поправить курс, меняйте этот файл и перегенерируйте JSON.
"""
import json
import subprocess
import sys
from pathlib import Path

OUT = Path(__file__).resolve().parent.parent / "content" / "python"


def _python(code: str, stdin: str = "") -> str:
    done = subprocess.run([sys.executable, "-I", "-X", "utf8", "-c", code], input=stdin, capture_output=True,
                          text=True, encoding="utf-8", timeout=20)
    if done.returncode != 0:
        raise RuntimeError(f"эталон упал:\n{code}\n{done.stderr}")
    return done.stdout


def choice(prompt, options, explanation, correct=0):
    return {"type": "choice", "prompt": prompt, "options": options, "correct": correct, "explanation": explanation}


def matching(prompt, pairs, explanation):
    return {"type": "matching", "prompt": prompt, "pairs": pairs, "explanation": explanation}


def predict(prompt, code, explanation):
    return {"type": "predict", "prompt": prompt, "code": code, "output": _python(code).rstrip("\n"), "explanation": explanation}


def fill(prompt, code, blanks, explanation):
    return {"type": "fill", "prompt": prompt, "code": code, "blanks": blanks, "explanation": explanation}


def program(prompt, solution, inputs, explanation, starter="", hidden_from=1):
    """Задача «напиши программу»: тесты — входы; ожидаемый вывод даёт эталон. Тесты с hidden_from — скрытые."""
    tests = []
    for i, stdin in enumerate(inputs):
        test = {"stdin": stdin, "stdout": _python(solution, stdin).rstrip("\n")}
        if i >= hidden_from:
            test["hidden"] = True
        tests.append(test)
    return {"type": "code", "mode": "io", "prompt": prompt, "starter": starter, "tests": tests,
            "solution": solution, "explanation": explanation}


def function(prompt, name, solution, calls, explanation, starter=None, hidden_from=1):
    """Задача «напиши функцию/класс». calls — списки аргументов или {"check": код} / {"check": код, "raises": X}."""
    tests = []
    for i, call in enumerate(calls):
        if isinstance(call, dict) and "raises" in call:
            test = dict(call)
        elif isinstance(call, dict):
            test = {"check": call["check"]}
            probe = solution + "\nimport ast, json\n" + (
                "_t = ast.parse(" + repr(call["check"]) + ")\n_l = _t.body.pop()\n"
                "exec(compile(_t, 't', 'exec'))\nprint(json.dumps(eval(compile(ast.Expression(_l.value), 't', 'eval'))))"
            )
            test["expected"] = json.loads(_python(probe))
        else:
            test = {"args": call}
            test["expected"] = json.loads(_python(solution + f"\nimport json\nprint(json.dumps({name}(*{call!r})))"))
        if i >= hidden_from:
            test["hidden"] = True
        tests.append(test)
    return {"type": "code", "mode": "function", "function": name, "prompt": prompt,
            "starter": starter if starter is not None else f"def {name}():\n    pass\n",
            "tests": tests, "solution": solution, "explanation": explanation}


def lesson(number, title, *exercises):
    return {"number": number, "title": title, "exercises": list(exercises)}


SECTIONS = []


def section(number, title, *lessons):
    SECTIONS.append({"number": number, "title": title, "lessons": list(lessons)})


# =============================================================== 1. Первая программа
section(1, "Первая программа",
    lesson(1, "print и комментарии",
        choice("Что делает функция print?",
               ["Выводит значения на экран (в стандартный вывод)", "Читает строку с клавиатуры",
                "Сохраняет данные в файл", "Отправляет документ на принтер"],
               "print — главный способ увидеть результат работы программы. Всё, что она выводит, проверяют тесты в задачах."),
        predict("Что напечатает программа?", 'print("Привет")\nprint("мир")',
                "Каждый вызов print заканчивает строку переводом строки, поэтому слова окажутся на разных строках."),
        predict("Что напечатает программа с параметрами sep и end?",
                'print("a", "b", "c")\nprint("a", "b", sep="-")\nprint("x", end="")\nprint("y")',
                "По умолчанию print разделяет значения пробелом (sep=\" \") и заканчивает переводом строки (end=\"\\n\")."),
        choice("Как в Python пишут комментарий?", ["# текст до конца строки", "// текст", "/* текст */", "-- текст"],
               "Всё после # до конца строки Python игнорирует. Комментарии объясняют, зачем написан код."),
        fill("Выведите на экран фразу Hello, Python!", '___("Hello, Python!")', [["print"]],
             "print(...) — вызов функции: имя и аргументы в скобках."),
        program("Напишите программу, которая выводит две строки: «Я учу Python» и «Это интересно».",
                'print("Я учу Python")\nprint("Это интересно")', [""],
                "Два вызова print — две строки вывода.", starter="# Ваш код здесь\n"),
    ),
    lesson(2, "Переменные и типы",
        choice("Какой тип у значения 3.14?", ["float", "int", "str", "bool"],
               "int — целые числа, float — дробные, str — строки, bool — True/False."),
        predict("Что напечатает программа?", "x = 5\ny = x\nx = 10\nprint(x, y)",
                "y = x копирует значение 5. Новое присваивание x = 10 не меняет y."),
        predict("Какие типы у этих значений?", 'print(type(42).__name__, type("42").__name__, type(4.0).__name__)',
                "Кавычки делают значение строкой, даже если внутри цифры. 4.0 — дробное число."),
        choice("Какое имя переменной допустимо в Python?", ["total_sum", "2nd_value", "my-var", "class"],
               "Имя начинается с буквы или _, состоит из букв, цифр и _, и не должно быть ключевым словом (class, if, for…)."),
        fill('Создайте переменную name со значением "Аня" и выведите её.', 'name = ___\nprint(___)',
             [['"Аня"', "'Аня'"], ["name"]], "Строки пишут в кавычках. В print передаём имя переменной без кавычек."),
        program("Переменные a = 7 и b = 3 уже заданы. Выведите их сумму, а затем произведение — каждое на своей строке.",
                "a = 7\nb = 3\nprint(a + b)\nprint(a * b)", [""],
                "Арифметика записывается привычно: +, -, *, /.", starter="a = 7\nb = 3\n# выведите сумму и произведение\n"),
    ),
)

# =============================================================== 2. Ввод и арифметика
section(2, "Ввод и арифметика",
    lesson(1, "input и преобразование типов",
        choice("Что возвращает input()?", ["Всегда строку (str)", "Число, если ввели цифры", "Список слов", "Ничего"],
               "Даже «42» с клавиатуры — строка. Для вычислений её превращают в число: int(...) или float(...)."),
        predict("Что напечатает программа?", 'a = "5"\nb = "3"\nprint(a + b)\nprint(int(a) + int(b))',
                "Для строк + — склейка, для чисел — сложение."),
        fill("Прочитайте число и выведите его удвоенным.", "n = ___(input())\nprint(n * 2)", [["int"]],
             "Без int строка «7» * 2 дала бы «77»."),
        program("Прочитайте имя и выведите «Привет, <имя>!».", 'name = input()\nprint(f"Привет, {name}!")',
                ["Аня\n", "Борис\n"], "f-строка подставляет значения переменных в фигурные скобки.", starter="name = input()\n"),
        program("Прочитайте два целых числа (каждое на своей строке) и выведите их сумму.",
                "a = int(input())\nb = int(input())\nprint(a + b)", ["2\n3\n", "-5\n10\n", "100\n200\n"],
                "Каждый вызов input() читает одну строку ввода."),
    ),
    lesson(2, "Арифметика",
        matching("Сопоставьте оператор и его смысл.",
                 [["//", "Целочисленное деление"], ["%", "Остаток от деления"], ["**", "Возведение в степень"],
                  ["/", "Деление с дробным результатом"]],
                 "// и % часто используют вместе: 17 // 5 = 3 и 17 % 5 = 2, потому что 17 = 3·5 + 2."),
        predict("Что напечатает программа?", "print(7 // 2, 7 % 2, 7 / 2, 2 ** 10)",
                "/ всегда даёт float, даже если делится нацело: 4 / 2 = 2.0."),
        predict("А с отрицательными числами?", "print(-7 // 2, -7 % 2)",
                "// округляет вниз (к −∞), поэтому −7 // 2 = −4, а остаток неотрицательный: −7 = −4·2 + 1."),
        fill("Вычислите площадь круга радиуса r (π = 3.14) и округлите до двух знаков.",
             "r = float(input())\narea = 3.14 * r ___ 2\nprint(___(area, 2))", [["**"], ["round"]],
             "r ** 2 — квадрат радиуса, round(x, 2) — округление до двух знаков после запятой."),
        program("Прочитайте число секунд и выведите, сколько это полных минут и оставшихся секунд, через пробел.",
                "s = int(input())\nprint(s // 60, s % 60)", ["125\n", "59\n", "3600\n"],
                "Минуты — целая часть от деления на 60, секунды — остаток."),
        program("Прочитайте целое неотрицательное число и выведите его последнюю цифру.",
                "print(int(input()) % 10)", ["1234\n", "7\n", "90\n"],
                "Остаток от деления на 10 — последняя цифра."),
    ),
)

# =============================================================== 3. Условия
section(3, "Условия",
    lesson(1, "if и else",
        choice("Чем отличаются = и ==?", ["= присваивает значение, == сравнивает", "Ничем",
                                          "== присваивает, = сравнивает", "= сравнивает строки, == — числа"],
               "if x = 5 — синтаксическая ошибка; для сравнения нужно ==."),
        predict("Что напечатает программа?",
                'x = 15\nif x > 10:\n    print("больше")\nelse:\n    print("не больше")\nprint("готово")',
                "Последняя строка без отступа не относится к if/else и выполняется всегда."),
        choice("Что определяет, какие строки относятся к блоку if?",
               ["Отступ (обычно 4 пробела)", "Фигурные скобки", "Слово end в конце блока", "Пустая строка после блока"],
               "В Python отступы — часть синтаксиса: блок — это строки с одинаковым отступом после двоеточия."),
        fill("Выведите «чётное» или «нечётное».",
             'n = int(input())\nif n ___ 2 == 0:\n    print("чётное")\n___:\n    print("нечётное")', [["%"], ["else"]],
             "Число чётное, если остаток от деления на 2 равен нулю."),
        program("Прочитайте два числа (каждое на своей строке) и выведите большее из них.",
                "a = int(input())\nb = int(input())\nif a > b:\n    print(a)\nelse:\n    print(b)",
                ["3\n8\n", "10\n-2\n", "5\n5\n"], "Если числа равны, подойдёт любое — они одинаковые."),
    ),
    lesson(2, "elif и логические операторы",
        predict("Что напечатает программа?",
                't = 25\nif t < 0:\n    print("мороз")\nelif t < 20:\n    print("прохладно")\nelif t < 30:\n    print("тепло")\nelse:\n    print("жарко")',
                "Проверки идут сверху вниз; выполняется первая ветка с истинным условием."),
        predict("Что напечатают логические операторы?", "print(True and False, True or False, not True)",
                "and — истина, только если истинны обе части; or — если хотя бы одна; not меняет значение на противоположное."),
        choice("Какое условие проверяет, что x от 1 до 10 включительно?",
               ["1 <= x <= 10", "1 < x < 10", "x >= 1 or x <= 10", "x in 1..10"],
               "Python разрешает цепочки сравнений: 1 <= x <= 10 означает 1 <= x and x <= 10."),
        program("Прочитайте год и выведите YES, если он високосный, иначе NO. Високосный год делится на 4, но не на 100, либо делится на 400.",
                'y = int(input())\nif y % 4 == 0 and y % 100 != 0 or y % 400 == 0:\n    print("YES")\nelse:\n    print("NO")',
                ["2024\n", "1900\n", "2000\n", "2023\n"], "and связывает сильнее, чем or, поэтому скобки здесь не обязательны.",
                hidden_from=2),
        program("Прочитайте число баллов от 0 до 100 и выведите оценку: 90 и выше — «отлично», 75–89 — «хорошо», 60–74 — «удовлетворительно», ниже 60 — «неудовлетворительно».",
                'p = int(input())\nif p >= 90:\n    print("отлично")\nelif p >= 75:\n    print("хорошо")\nelif p >= 60:\n    print("удовлетворительно")\nelse:\n    print("неудовлетворительно")',
                ["95\n", "80\n", "60\n", "10\n", "75\n"], "Порядок проверок от большего к меньшему избавляет от двойных условий вида 75 <= p < 90.",
                hidden_from=2),
    ),
)

# =============================================================== 4. Циклы
section(4, "Циклы",
    lesson(1, "Цикл while",
        predict("Что напечатает программа?", "i = 1\nwhile i <= 3:\n    print(i)\n    i += 1",
                "Цикл повторяется, пока условие истинно. i += 1 — то же, что i = i + 1."),
        choice("Что произойдёт, если в цикле while забыть изменять переменную из условия?",
               ["Цикл станет бесконечным", "Цикл не выполнится ни разу", "Python сам увеличит переменную", "Будет синтаксическая ошибка"],
               "Условие никогда не станет ложным. В песочнице такую программу остановит ограничение по времени."),
        fill("Складывайте введённые числа, пока не введут 0, затем выведите сумму.",
             "total = 0\nn = int(input())\nwhile n ___ 0:\n    total ___ n\n    n = int(input())\nprint(total)",
             [["!="], ["+="]], "!= — «не равно», total += n добавляет n к сумме."),
        program("Прочитайте число n и выведите обратный отсчёт от n до 1 (каждое число на новой строке), затем «Старт!».",
                'n = int(input())\nwhile n > 0:\n    print(n)\n    n -= 1\nprint("Старт!")', ["3\n", "1\n", "5\n"],
                "Уменьшаем n на каждом шаге, пока оно больше нуля."),
        program("Прочитайте натуральное число и выведите сумму его цифр.",
                "n = int(input())\ns = 0\nwhile n > 0:\n    s += n % 10\n    n //= 10\nprint(s)",
                ["123\n", "9\n", "10001\n", "987654321\n"], "% 10 даёт последнюю цифру, // 10 отбрасывает её.", hidden_from=2),
    ),
    lesson(2, "Цикл for и range",
        predict("Что напечатает программа?", "for i in range(2, 10, 3):\n    print(i)",
                "range(начало, конец, шаг): конец не включается."),
        predict("Что напечатает программа с break?", 'for i in range(5):\n    if i == 3:\n        break\n    print(i, end=" ")',
                "break сразу завершает цикл. Пробел в конце вывода при проверке не важен."),
        choice("Сколько раз выполнится тело цикла for i in range(10)?", ["10", "9", "11", "Зависит от i"],
               "range(10) — числа от 0 до 9, их десять."),
        fill("Выведите только нечётные числа от 1 до 9.", "for i in range(1, 10):\n    if i % 2 == 0:\n        ___\n    print(i)",
             [["continue"]], "continue пропускает остаток тела и переходит к следующей итерации."),
        program("Прочитайте n и выведите таблицу умножения на n от 1 до 10 в формате «n x i = результат».",
                'n = int(input())\nfor i in range(1, 11):\n    print(f"{n} x {i} = {n * i}")', ["7\n", "2\n"],
                "range(1, 11) даёт числа от 1 до 10."),
        program("Прочитайте n и выведите n-е число Фибоначчи (F1 = 1, F2 = 1, каждое следующее — сумма двух предыдущих).",
                "n = int(input())\na, b = 1, 1\nfor _ in range(n - 1):\n    a, b = b, a + b\nprint(a)",
                ["1\n", "7\n", "30\n"], "a, b = b, a + b — одновременное присваивание: обе правые части вычисляются до записи."),
    ),
)

# =============================================================== 5. Строки
section(5, "Строки",
    lesson(1, "Индексы и срезы",
        predict("Что напечатает программа?", 's = "Python"\nprint(s[0], s[-1], s[1:4], len(s))',
                "Индексы с нуля, −1 — последний символ. Срез [1:4] берёт индексы 1, 2, 3."),
        predict("Что напечатают срезы с шагом?", 's = "abcdef"\nprint(s[::-1])\nprint(s[::2])',
                "Шаг −1 идёт с конца — так строку разворачивают. Шаг 2 берёт каждый второй символ."),
        choice('Что произойдёт при s = "кот"; s[0] = "р"?',
               ["Ошибка TypeError: строки неизменяемы", "Строка станет «рот»", "Строка станет «ркот»", "Ничего, ошибки нет"],
               'Строку нельзя изменить на месте — можно только создать новую: s = "р" + s[1:].'),
        fill("Выведите первые три символа строки.", "s = input()\nprint(s[___])", [[":3", "0:3"]],
             "Срез [:3] — от начала до индекса 3, не включая его."),
        program("Прочитайте слово и выведите YES, если это палиндром (читается одинаково в обе стороны), иначе NO.",
                'w = input()\nprint("YES" if w == w[::-1] else "NO")', ["шалаш\n", "python\n", "a\n", "аб\n"],
                "Сравниваем строку с её разворотом. Запись «A if условие else B» — условное выражение.", hidden_from=2),
    ),
    lesson(2, "Методы строк и f-строки",
        matching("Сопоставьте метод строки и его действие.",
                 [["upper()", "Все буквы — заглавные"], ["strip()", "Убрать пробелы по краям"],
                  ["split()", "Разбить на список слов"], ["replace(a, b)", "Заменить a на b"]],
                 "Методы не меняют исходную строку, а возвращают новую."),
        predict("Что напечатает программа?", 's = "  Привет, Мир  "\nprint(s.strip().lower())\nprint("-".join(["a", "b", "c"]))',
                "Методы можно вызывать цепочкой. join склеивает список строк через разделитель."),
        predict("Что напечатает f-строка?", 'name = "Аня"\nage = 20\nprint(f"{name}: {age + 1}")',
                "Внутри фигурных скобок f-строки можно писать любые выражения."),
        fill("Выведите цену с двумя знаками после запятой.", 'price = 12.5\nprint(f"Цена: {price:___}")', [[".2f"]],
             "После двоеточия в f-строке — формат: .2f означает два знака после запятой."),
        program("Прочитайте строку и выведите количество слов в ней (слова разделены пробелами, пробелов может быть несколько).",
                "print(len(input().split()))", ["я учу python\n", "один\n", "  много   пробелов  тут \n"],
                "split() без аргументов делит по любому числу пробелов и игнорирует пробелы по краям."),
        program("Прочитайте фамилию, имя и отчество через пробел и выведите фамилию с инициалами, например «Иванов И. И.».",
                'f, i, o = input().split()\nprint(f"{f} {i[0]}. {o[0]}.")',
                ["Иванов Иван Иванович\n", "Петрова Анна Сергеевна\n"],
                "Распаковка f, i, o = список записывает три слова в три переменные."),
    ),
)

# =============================================================== 6. Списки
section(6, "Списки",
    lesson(1, "Списки и перебор",
        predict("Что напечатает программа?", "a = [3, 1, 2]\na.append(5)\nprint(a, len(a), a[-1])",
                "append добавляет элемент в конец списка."),
        predict("Что напечатает программа? (ловушка!)", "a = [1, 2, 3]\nb = a\nb.append(4)\nprint(a)",
                "b = a не копирует список: обе переменные указывают на один объект. Копия — a.copy() или a[:]."),
        choice("Как получить список чисел из строки «1 2 3»?", ["list(map(int, s.split()))", "int(s)", "s.split(int)", "list(s)"],
               "split() даёт список строк, map(int, ...) превращает каждую в число."),
        fill("Сложите элементы списка в цикле.", "nums = [4, 8, 15]\ntotal = 0\nfor x ___ nums:\n    total += ___\nprint(total)",
             [["in"], ["x"]], "for x in список перебирает элементы по очереди."),
        program("Прочитайте числа в одной строке через пробел и выведите их сумму и максимум через пробел.",
                "nums = list(map(int, input().split()))\nprint(sum(nums), max(nums))", ["1 2 3\n", "-5 10 2\n", "7\n"],
                "sum и max работают с любым списком чисел."),
        program("Прочитайте числа через пробел и выведите только положительные, через пробел, в исходном порядке.",
                "nums = list(map(int, input().split()))\npos = []\nfor x in nums:\n    if x > 0:\n        pos.append(x)\nprint(*pos)",
                ["1 -2 3 0 5\n", "-1 -2\n", "4 4 -4\n"], "print(*список) печатает элементы через пробел."),
    ),
    lesson(2, "Сортировка и списковые включения",
        predict("Что напечатает программа?", "a = [5, 2, 8]\nb = sorted(a)\na.sort(reverse=True)\nprint(a, b)",
                "sorted создаёт новый список, sort меняет существующий."),
        predict("Что напечатает списковое включение?", "print([x * x for x in range(1, 6) if x % 2 == 1])",
                "[выражение for x in ... if условие] — короткая запись цикла с append."),
        choice("Чем отличаются a.sort() и sorted(a)?",
               ["sort() меняет список на месте и возвращает None, sorted() возвращает новый список", "Ничем",
                "sorted() меняет список на месте", "sort() работает только со строками"],
               "Частая ошибка: a = a.sort() — после этого a равно None."),
        fill("Получите список квадратов чисел от 1 до 10.", "squares = [___ for x in range(1, 11)]",
             [["x * x", "x ** 2"]], "Выражение перед for — что положить в список для каждого x."),
        program("Прочитайте числа через пробел и выведите их, отсортированными по убыванию, через пробел.",
                "print(*sorted(map(int, input().split()), reverse=True))", ["3 1 2\n", "10 -1 10 5\n"],
                "reverse=True сортирует по убыванию."),
        program("Прочитайте слова через пробел и выведите самое длинное (если таких несколько — первое из них).",
                "print(max(input().split(), key=len))", ["кот собака мышь\n", "аа бб в\n", "один\n"],
                "max с key=len сравнивает слова по длине и при равенстве возвращает первое."),
    ),
)

# =============================================================== 7. Словари и множества
section(7, "Словари и множества",
    lesson(1, "Словари",
        predict("Что напечатает программа?", 'd = {"a": 1, "b": 2}\nd["c"] = 3\nd["a"] += 10\nprint(d)',
                "Присваивание по новому ключу добавляет пару, по существующему — меняет значение."),
        predict("Что напечатают get и in?", 'd = {"x": 1}\nprint(d.get("y", 0), "x" in d)',
                "get возвращает значение по умолчанию, если ключа нет. in проверяет наличие ключа."),
        choice('Что будет при обращении d["нет"], если такого ключа нет?',
               ["Ошибка KeyError", "Вернётся None", "Вернётся 0", "Ключ создастся автоматически"],
               "Чтобы не получить ошибку, используйте d.get(ключ, значение_по_умолчанию) или проверку in."),
        fill("Переберите пары «ключ — значение».", 'prices = {"хлеб": 50, "молоко": 90}\nfor name, price in prices.___():\n    print(name, price)',
             [["items"]], "items() возвращает пары (ключ, значение)."),
        program("Прочитайте строку слов через пробел и выведите, сколько раз встречается каждое слово — в порядке первого появления, по строке «слово количество».",
                "counts = {}\nfor w in input().split():\n    counts[w] = counts.get(w, 0) + 1\nfor w, c in counts.items():\n    print(w, c)",
                ["a b a c b a\n", "мама мыла раму\n"], "Словари помнят порядок добавления ключей."),
        program("Прочитайте n, затем n строк «имя телефон» и в конце имя для поиска. Выведите телефон или «нет».",
                "book = {}\nfor _ in range(int(input())):\n    name, phone = input().split()\n    book[name] = phone\nprint(book.get(input(), 'нет'))",
                ["2\nАня 111\nБорис 222\nБорис\n", "1\nАня 111\nВера\n"], "Словарь — естественная «телефонная книга»: поиск по ключу мгновенный."),
    ),
    lesson(2, "Множества",
        predict("Что напечатает программа?", "s = {3, 1, 3, 2, 1}\nprint(len(s), sorted(s))",
                "Множество хранит только уникальные значения, порядок в нём не гарантирован — поэтому sorted."),
        predict("Что напечатают операции над множествами?", "a = {1, 2, 3}\nb = {2, 3, 4}\nprint(sorted(a & b), sorted(a | b), sorted(a - b))",
                "& — пересечение, | — объединение, − — разность."),
        choice("Почему проверка x in s для множества быстрее, чем для списка?",
               ["Множество устроено как хеш-таблица: поиск не перебирает все элементы", "Множество всегда отсортировано",
                "Множество хранит меньше элементов", "Это не так: скорость одинаковая"],
               "В списке in проверяет элементы по очереди, во множестве — сразу находит нужную «ячейку»."),
        program("Прочитайте числа через пробел и выведите количество различных чисел.",
                "print(len(set(input().split())))", ["1 2 2 3 3 3\n", "5 5 5\n", "1 2 3 4\n"],
                "set(...) убирает повторы."),
        program("Прочитайте две строки слов. Выведите через пробел в алфавитном порядке слова, которые есть в обеих строках, или «нет».",
                "common = set(input().split()) & set(input().split())\nprint(*sorted(common) if common else 'нет')",
                ["кот пёс мышь\nмышь сыр кот\n", "a b\nc d\n"], "Пересечение множеств — ровно «есть и там, и там»."),
    ),
)

# =============================================================== 8. Функции
section(8, "Функции",
    lesson(1, "Объявление и возврат",
        choice("Что вернёт функция без оператора return?", ["None", "0", "Пустую строку", "Ошибку"],
               "Функция без return (или с пустым return) возвращает None."),
        predict("Что напечатает программа?", "def f(x):\n    return x * 2\n\nprint(f(3) + f(4))",
                "Вызов функции подставляет её результат в выражение: 6 + 8."),
        fill("Допишите функцию, возвращающую сумму двух чисел.", "___ add(a, b):\n    ___ a + b", [["def"], ["return"]],
             "def объявляет функцию, return возвращает результат."),
        function("Напишите функцию is_even(n): True для чётного n, False для нечётного.", "is_even",
                 "def is_even(n):\n    return n % 2 == 0\n", [[4], [7], [0], [-3]],
                 "Сравнение само по себе — значение True или False, его можно сразу вернуть.",
                 starter="def is_even(n):\n    pass\n", hidden_from=2),
        function("Напишите функцию max_of_three(a, b, c), которая возвращает наибольшее из трёх чисел, не используя max.", "max_of_three",
                 "def max_of_three(a, b, c):\n    best = a\n    if b > best:\n        best = b\n    if c > best:\n        best = c\n    return best\n",
                 [[1, 5, 3], [9, 2, 4], [-1, -5, -3], [7, 7, 7]], "Запоминаем лучшее значение и обновляем его при сравнении.",
                 starter="def max_of_three(a, b, c):\n    pass\n", hidden_from=2),
        function("Напишите функцию count_vowels(s): сколько в строке гласных русских букв (а, е, ё, и, о, у, ы, э, ю, я) без учёта регистра.", "count_vowels",
                 "def count_vowels(s):\n    return sum(1 for ch in s.lower() if ch in 'аеёиоуыэюя')\n",
                 [["Привет"], ["ОБЛАКО"], ["xyz"], ["Ёлка и Юла"]], "lower() убирает разницу регистров, in проверяет принадлежность строке.",
                 starter="def count_vowels(s):\n    pass\n", hidden_from=2),
    ),
    lesson(2, "Параметры, области видимости, рекурсия",
        predict("Что напечатает программа?",
                'def greet(name, greeting="Привет"):\n    return f"{greeting}, {name}!"\n\nprint(greet("Аня"))\nprint(greet("Боб", "Здравствуй"))',
                "Параметр со значением по умолчанию можно не передавать."),
        predict("Какое значение x увидит программа после вызова функции?", "x = 10\n\ndef change():\n    x = 20\n    return x\n\nprint(change(), x)",
                "Присваивание внутри функции создаёт локальную переменную — глобальная x не меняется."),
        choice("Что обязательно должно быть в рекурсивной функции?",
               ["Базовый случай, при котором рекурсия останавливается", "Цикл while", "Глобальная переменная", "Не меньше двух параметров"],
               "Без базового случая функция вызывает себя бесконечно и падает с RecursionError."),
        function("Напишите рекурсивную функцию factorial(n): n! = 1·2·…·n, 0! = 1.", "factorial",
                 "def factorial(n):\n    if n == 0:\n        return 1\n    return n * factorial(n - 1)\n", [[0], [5], [10], [1]],
                 "Базовый случай — n = 0, шаг — n · (n − 1)!.", starter="def factorial(n):\n    pass\n", hidden_from=2),
        function("Напишите функцию average(numbers): среднее арифметическое списка, округлённое до 2 знаков; для пустого списка — 0.", "average",
                 "def average(numbers):\n    if not numbers:\n        return 0\n    return round(sum(numbers) / len(numbers), 2)\n",
                 [[[1, 2, 3, 4]], [[]], [[1, 2]], [[10, 0, 5]], [[1, 1, 2]]], "Пустой список — особый случай: делить на len([]) = 0 нельзя.",
                 starter="def average(numbers):\n    pass\n", hidden_from=2),
        function("Напишите функцию flatten(lst), которая превращает вложенный список любой глубины в плоский.", "flatten",
                 "def flatten(lst):\n    result = []\n    for x in lst:\n        if isinstance(x, list):\n            result.extend(flatten(x))\n        else:\n            result.append(x)\n    return result\n",
                 [[[1, [2, [3, 4]], 5]], [[]], [[[[[1]]], 2]], [[1, 2, 3]]], "Вложенный список обрабатываем той же функцией — это и есть рекурсия.",
                 starter="def flatten(lst):\n    pass\n", hidden_from=2),
    ),
)

# =============================================================== 9. Ошибки и исключения
section(9, "Ошибки и исключения",
    lesson(1, "Читаем ошибки",
        matching("Сопоставьте исключение и его причину.",
                 [["ZeroDivisionError", "Деление на ноль"], ["NameError", "Неизвестное имя переменной"],
                  ["TypeError", "Операция над неподходящими типами"], ["IndexError", "Индекс за границей списка"]],
                 "Название исключения — первая подсказка, что пошло не так."),
        choice("Где в трассировке (traceback) искать место и причину ошибки?",
               ["В конце: последние строки показывают строку кода и тип ошибки", "В самой первой строке",
                "Трассировка не показывает строку", "Всегда в третьей строке"],
               "Трассировку читают снизу вверх: последняя строка — тип и сообщение, над ней — где это случилось."),
        predict("Что напечатает программа?", 'try:\n    print(int("12a"))\nexcept ValueError:\n    print("не число")',
                "int() не может разобрать «12a» и выбрасывает ValueError — его перехватывает except."),
        fill("Исправьте ошибку типов: склейте строку и число.", 'age = 20\nprint("Мне " + ___(age) + " лет")', [["str"]],
             "Строку нельзя сложить с числом — число нужно превратить в строку. Альтернатива — f-строка."),
        program("Программа должна выводить среднее двух чисел, но в ней ошибка. Исправьте её.",
                "a = int(input())\nb = int(input())\nprint((a + b) / 2)", ["2\n4\n", "1\n2\n", "-3\n3\n"],
                "Деление выполняется раньше сложения, поэтому сумму нужно взять в скобки.",
                starter="a = int(input())\nb = int(input())\nprint(a + b / 2)\n"),
    ),
    lesson(2, "try/except и raise",
        predict("Что напечатает программа?",
                "def safe_div(a, b):\n    try:\n        return a / b\n    except ZeroDivisionError:\n        return None\n\nprint(safe_div(6, 3), safe_div(1, 0))",
                "Ошибка перехвачена, функция вернула None вместо падения программы."),
        predict("В каком порядке сработают блоки?",
                'try:\n    x = [1, 2][5]\nexcept IndexError:\n    print("A")\nelse:\n    print("B")\nfinally:\n    print("C")',
                "else выполняется, только если ошибки не было; finally — всегда."),
        choice("Когда выполняется блок finally?", ["Всегда: и при ошибке, и без неё", "Только если была ошибка",
                                                    "Только если ошибки не было", "Никогда, если внутри есть return"],
               "В finally освобождают ресурсы: закрывают файлы и соединения."),
        program("Читайте строки, пока не введут «стоп». Если строка — целое число, прибавляйте его к сумме, иначе пропускайте. Выведите сумму.",
                "total = 0\nwhile True:\n    line = input()\n    if line == 'стоп':\n        break\n    try:\n        total += int(line)\n    except ValueError:\n        pass\nprint(total)",
                ["1\n2\nабв\n3\nстоп\n", "стоп\n", "10\n-4\n1.5\nстоп\n"], "try/except ValueError отделяет числа от остальных строк."),
        function("Напишите функцию parse_age(text): вернуть возраст целым числом; если это не число или возраст вне 0–150 — выбросить ValueError.", "parse_age",
                 "def parse_age(text):\n    age = int(text)\n    if not 0 <= age <= 150:\n        raise ValueError('возраст вне диапазона')\n    return age\n",
                 [["42"], {"check": "parse_age('abc')", "raises": "ValueError"}, ["0"], {"check": "parse_age('200')", "raises": "ValueError"}],
                 "int() сам выбрасывает ValueError для нечисел, а диапазон проверяем вручную и выбрасываем ошибку raise.",
                 starter="def parse_age(text):\n    pass\n", hidden_from=2),
    ),
)

# =============================================================== 10. Классы и объекты
section(10, "Классы и объекты",
    lesson(1, "Классы",
        choice("Что такое self в методе класса?", ["Ссылка на объект, у которого вызван метод", "Имя класса",
                                                   "Глобальная переменная", "Ключевое слово для создания класса"],
               "d.bark() — то же, что Dog.bark(d): объект передаётся первым аргументом."),
        predict("Что напечатает программа?",
                'class Dog:\n    def __init__(self, name):\n        self.name = name\n\n    def bark(self):\n        return self.name + ": Гав!"\n\nd = Dog("Шарик")\nprint(d.bark())',
                "__init__ вызывается при создании объекта и задаёт его атрибуты."),
        fill("Допишите конструктор класса.", "class Point:\n    def ___(self, x, y):\n        ___.x = x\n        self.y = y",
             [["__init__"], ["self"]], "Конструктор называется __init__, атрибуты объекта записываются через self."),
        function("Напишите класс Rect: конструктор Rect(width, height), методы area() и perimeter().", "Rect",
                 "class Rect:\n    def __init__(self, width, height):\n        self.width = width\n        self.height = height\n\n    def area(self):\n        return self.width * self.height\n\n    def perimeter(self):\n        return 2 * (self.width + self.height)\n",
                 [{"check": "Rect(2, 3).area()"}, {"check": "Rect(2, 3).perimeter()"}, {"check": "Rect(5, 5).area()"}, {"check": "Rect(1, 10).perimeter()"}],
                 "Методы получают данные объекта через self.", starter="class Rect:\n    pass\n", hidden_from=2),
        function("Напишите класс BankAccount: баланс balance сначала 0, методы deposit(amount) и withdraw(amount). Снять больше, чем есть на счёте, нельзя — выбросите ValueError.", "BankAccount",
                 "class BankAccount:\n    def __init__(self):\n        self.balance = 0\n\n    def deposit(self, amount):\n        self.balance += amount\n\n    def withdraw(self, amount):\n        if amount > self.balance:\n            raise ValueError('недостаточно средств')\n        self.balance -= amount\n",
                 [{"check": "a = BankAccount()\na.deposit(100)\na.withdraw(30)\na.balance"},
                  {"check": "BankAccount().withdraw(1)", "raises": "ValueError"},
                  {"check": "a = BankAccount()\na.deposit(5)\na.deposit(5)\na.balance"}],
                 "Объект хранит состояние между вызовами методов — в этом смысл классов.",
                 starter="class BankAccount:\n    pass\n", hidden_from=2),
    ),
    lesson(2, "Наследование и итоговый проект",
        predict("Что напечатает программа?",
                'class Animal:\n    def sound(self):\n        return "..."\n\nclass Cat(Animal):\n    def sound(self):\n        return "Мяу"\n\nfor a in [Animal(), Cat()]:\n    print(a.sound())',
                "Наследник переопределяет метод родителя; вызывается версия класса конкретного объекта."),
        choice("Что делает super().__init__(...) в конструкторе наследника?",
               ["Вызывает конструктор родительского класса", "Создаёт новый родительский класс",
                "Удаляет атрибуты родителя", "Делает класс абстрактным"],
               "Так наследник сначала настраивает «родительскую часть» объекта, а затем добавляет свою."),
        function("Классы Square(side) и Circle(r) наследуют Shape и переопределяют area(). Для круга π = 3.14159, результат округлите до 2 знаков.", "Square",
                 "class Shape:\n    def area(self):\n        return 0\n\nclass Square(Shape):\n    def __init__(self, side):\n        self.side = side\n\n    def area(self):\n        return self.side ** 2\n\nclass Circle(Shape):\n    def __init__(self, r):\n        self.r = r\n\n    def area(self):\n        return round(3.14159 * self.r ** 2, 2)\n",
                 [{"check": "Square(3).area()"}, {"check": "Circle(1).area()"}, {"check": "isinstance(Circle(2), Shape)"}, {"check": "[round(s.area(), 2) for s in [Square(2), Circle(2)]]"}],
                 "Общий интерфейс area() позволяет обрабатывать разные фигуры одним циклом — это полиморфизм.",
                 starter="class Shape:\n    def area(self):\n        return 0\n\n# опишите Square и Circle\n", hidden_from=2),
        function("Напишите функцию word_stats(text), которая возвращает словарь: words — число слов, unique — число разных слов без учёта регистра, longest — самое длинное слово (первое из самых длинных).", "word_stats",
                 "def word_stats(text):\n    words = text.split()\n    return {\n        'words': len(words),\n        'unique': len({w.lower() for w in words}),\n        'longest': max(words, key=len) if words else '',\n    }\n",
                 [["Кот и кот и пёс"], [""], ["раз два три четыре"]], "Функция объединяет всё пройденное: строки, множества, словари.",
                 starter="def word_stats(text):\n    pass\n", hidden_from=2),
        program("Итоговый проект «Журнал оценок». Прочитайте n, затем n строк «имя оценка» (у ученика может быть несколько оценок). Выведите учеников по убыванию среднего балла (при равенстве — по алфавиту) в формате «имя средний», средний — с двумя знаками после запятой.",
                "grades = {}\nfor _ in range(int(input())):\n    name, mark = input().split()\n    grades.setdefault(name, []).append(int(mark))\nresult = sorted(grades.items(), key=lambda item: (-sum(item[1]) / len(item[1]), item[0]))\nfor name, marks in result:\n    print(f'{name} {sum(marks) / len(marks):.2f}')",
                ["4\nАня 5\nБорис 4\nАня 4\nВера 5\n", "3\nОля 3\nЯна 3\nИра 5\n", "1\nПётр 2\n"],
                "Словарь списков собирает оценки, sorted с ключом-кортежем задаёт сортировку по двум признакам.", hidden_from=1),
    ),
)

COURSE = {
    "slug": "python",
    "number": 4,
    "title": "Python с нуля",
    "description": "Программирование на Python: от первой программы до функций, исключений и классов. Код пишется в браузере и проверяется тестами на сервере.",
}


def main() -> None:
    OUT.mkdir(parents=True, exist_ok=True)
    for old in OUT.glob("*.json"):
        old.unlink()
    (OUT / "course.json").write_text(json.dumps(COURSE, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    total = 0
    for s in SECTIONS:
        path = OUT / f"{s['number']:02d}.json"
        path.write_text(json.dumps(s, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
        total += sum(len(l["exercises"]) for l in s["lessons"])
    print(f"Курс «{COURSE['title']}»: разделов {len(SECTIONS)}, уроков {sum(len(s['lessons']) for s in SECTIONS)}, заданий {total}")


if __name__ == "__main__":
    main()
