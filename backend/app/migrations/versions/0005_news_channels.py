"""Separate sources; preserve existing sandbox_ru posts and moderation decisions."""
import sqlalchemy as sa
from alembic import op

revision = "0005"
down_revision = "0004"
branch_labels = None
depends_on = None


def upgrade():
    unique_name = next(c["name"] for c in sa.inspect(op.get_bind()).get_unique_constraints("news_posts")
                       if c["column_names"] == ["source_id"]) or "uq_news_posts_source_id"
    with op.batch_alter_table("news_posts", naming_convention={"uq": "uq_%(table_name)s_%(column_0_name)s"}) as batch:
        batch.add_column(sa.Column("channel", sa.String(64), nullable=False, server_default="sandbox_ru"))
        batch.drop_constraint(unique_name, type_="unique")
        batch.create_unique_constraint("uq_news_channel_source", ["channel", "source_id"])


def downgrade():
    # A single-channel schema cannot represent other channels with colliding IDs.
    op.execute("DELETE FROM news_posts WHERE channel <> 'sandbox_ru'")
    with op.batch_alter_table("news_posts") as batch:
        batch.drop_constraint("uq_news_channel_source", type_="unique")
        batch.drop_column("channel")
        batch.create_unique_constraint("uq_news_posts_source_id", ["source_id"])
