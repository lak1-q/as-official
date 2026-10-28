"""Команды управления:

  python -m app.cli seed [--force]            загрузить курсы из backend/content/<курс>/
  python -m app.cli create-admin EMAIL PASS   создать или повысить администратора
"""
import argparse
import sys
from pathlib import Path

from sqlalchemy import func, select

from .db import SessionLocal, init_db
from .importer import ContentError, import_content, read_content_dir
from .models import Course, User
from .security import hash_password

CONTENT_DIR = Path(__file__).resolve().parent.parent / "content"


def seed(force: bool) -> int:
    """Загружает курсы из файлов. Без --force — только те, которых ещё нет в базе
    (правки, сделанные в админке, не затираются); с --force — обновляет все."""
    init_db()
    with SessionLocal() as db:
        content = read_content_dir(CONTENT_DIR)
        if not content["courses"]:
            print(f"Нет курсов в {CONTENT_DIR} (нужна папка с course.json)")
            return 1
        if not force:
            existing = set(db.scalars(select(Course.slug)).all())
            content["courses"] = [c for c in content["courses"] if c["slug"] not in existing]
            if not content["courses"]:
                print("Все курсы уже загружены. Для обновления из файлов используйте --force.")
                return 0
        try:
            stats = import_content(db, content)
        except ContentError as exc:
            print(f"Ошибка в контенте: {exc}")
            return 1
        print(f"Загружено: курсов {stats['courses']}, разделов {stats['sections']}, уроков {stats['lessons']}, заданий {stats['exercises']}")
    return 0


def create_admin(email: str, password: str) -> int:
    init_db()
    with SessionLocal() as db:
        user = db.scalar(select(User).where(func.lower(User.email) == email.lower()))
        if user is None:
            user = User(email=email.lower(), password_hash=hash_password(password), is_admin=True)
            db.add(user)
            print(f"Создан администратор {email}")
        else:
            user.is_admin = True
            user.password_hash = hash_password(password)
            print(f"Пользователь {email} теперь администратор, пароль обновлён")
        db.commit()
    return 0


def main() -> int:
    parser = argparse.ArgumentParser(prog="app.cli")
    sub = parser.add_subparsers(dest="command", required=True)
    p_seed = sub.add_parser("seed")
    p_seed.add_argument("--force", action="store_true")
    p_admin = sub.add_parser("create-admin")
    p_admin.add_argument("email")
    p_admin.add_argument("password")
    args = parser.parse_args()
    if args.command == "seed":
        return seed(args.force)
    return create_admin(args.email, args.password)


if __name__ == "__main__":
    sys.exit(main())
