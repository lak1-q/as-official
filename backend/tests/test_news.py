from sqlalchemy import select

from app.models import NewsPost
from .conftest import register


def test_moderation_permissions_and_publication(client, seeded):
    from app.db import SessionLocal
    with SessionLocal() as db:
        db.add_all([NewsPost(source_id=1, source_url="https://t.me/sandbox_ru/1", text="Новость"),
                    NewsPost(source_id=2, source_url="https://t.me/sandbox_ru/2", text="Отклонить")])
        db.commit()
        ids = list(db.scalars(select(NewsPost.id).order_by(NewsPost.source_id)))
    user = register(client)
    admin = register(client, email="admin@example.com")
    assert client.get("/api/news").json() == []
    assert client.get("/api/admin/news").status_code == 401
    assert client.get("/api/admin/news", headers=user).status_code == 403
    assert client.post(f"/api/admin/news/{ids[0]}/publish", headers=user).status_code == 403
    assert client.delete(f"/api/admin/news/{ids[1]}", headers=user).status_code == 403
    assert len(client.get("/api/admin/news", headers=admin).json()) == 2
    assert client.post(f"/api/admin/news/{ids[0]}/publish", headers=admin).status_code == 200
    assert [p["text"] for p in client.get("/api/news").json()] == ["Новость"]
    assert client.delete(f"/api/admin/news/{ids[1]}", headers=admin).status_code == 200
    assert client.get("/api/admin/news", headers=admin).json() == []
    assert client.post(f"/api/admin/news/{ids[1]}/publish", headers=admin).status_code == 409


def test_import_deduplicates_and_keeps_rejected_posts(db, monkeypatch):
    from app import news
    from app.db import SessionLocal
    html = '''<div class="tgme_widget_message" data-post="sandbox_ru/123">
    <div class="tgme_widget_message_text">Тест<br>новости</div></div>'''
    monkeypatch.setattr(news, "fetch", lambda url: html)
    assert news.import_news() == {"added": 1}
    with SessionLocal() as session:
        post = session.scalar(select(NewsPost))
        assert post.status == "pending"
        assert post.text == "Тест\nновости"
        post.status = "deleted"
        session.commit()
    assert news.import_news() == {"added": 0}


def test_channel_isolation(client, monkeypatch):
    from app import news
    from app.db import SessionLocal
    monkeypatch.setattr(news, "fetch", lambda url: '<div class="tgme_widget_message" data-post="' + url.split("/")[-1] + '/123"><div class="tgme_widget_message_text">Пост</div></div>')
    for channel in news.CHANNELS:
        assert news.import_news(channel) == {"added": 1}
        assert news.import_news(channel) == {"added": 0}
    admin = register(client, email="admin@example.com")
    for channel in news.CHANNELS:
        rows = client.get(f"/api/admin/news?channel={channel}", headers=admin).json()
        assert len(rows) == 1 and rows[0]["channel"] == channel
        assert client.post(f"/api/admin/news/{rows[0]['id']}/publish", headers=admin).status_code == 200
        feed = client.get(f"/api/news?channel={channel}").json()
        assert len(feed) == 1 and feed[0]["channel"] == channel
    assert client.get("/api/news?channel=unknown").status_code == 422
