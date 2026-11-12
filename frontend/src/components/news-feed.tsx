import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useId, useState } from "react";
import { ChevronDown, ChevronUp, Newspaper } from "lucide-react";
import { api, errorText } from "@/lib/api";
import { Button } from "@/components/ui/button";

type News = { id: number; text: string; source_url: string; source_date: string | null; published_at: string | null };

function PostText({ text }: { text: string }) {
  const [expanded, setExpanded] = useState(false);
  const contentId = useId();
  const long = text.length > 320;
  const excerpt = text.slice(0, 320).replace(/\s+\S*$/, "").trimEnd();
  const showFull = expanded || !long;
  return <div className="grid min-w-0 grid-cols-1 gap-3">
    <p id={contentId} className="min-w-0 whitespace-pre-wrap [overflow-wrap:anywhere] leading-relaxed">{(showFull ? text : `${excerpt}…`) || "Публикация с медиа — откройте оригинал в Telegram."}</p>
    {long && <Button
      variant="ghost"
      className="w-fit gap-2 px-0 text-primary hover:bg-transparent"
      aria-expanded={expanded}
      aria-controls={contentId}
      onClick={() => setExpanded(value => !value)}
    >
      {expanded ? "Свернуть" : "Развернуть пост"}
      {expanded ? <ChevronUp className="size-4" aria-hidden /> : <ChevronDown className="size-4" aria-hidden />}
    </Button>}
  </div>;
}

const sources = [
  { channel: "sandbox_ru", title: "Sandbox · АСУ ТП" },
  { channel: "asutp_best", title: "АСУ ТП: новости и статьи" },
  { channel: "club_automate", title: "Автоматика и робототехника" },
];

export function NewsFeed({ moderation = false }: { moderation?: boolean }) {
  return <div className="grid min-w-0 grid-cols-1 gap-6">
    <header>
      <h1 className="text-2xl font-semibold">{moderation ? "Модерация новостей АСУ ТП" : "Новости АСУ ТП"}</h1>
      <p className="mt-2 text-sm text-muted-foreground">{moderation ? "Публикуйте или удаляйте новости отдельно для каждого источника." : "Три источника новостей промышленной автоматизации."}</p>
    </header>
    <div className="grid min-w-0 grid-cols-1 items-start gap-5 xl:grid-cols-3">
      {sources.map(source => <NewsColumn key={source.channel} {...source} moderation={moderation} />)}
    </div>
  </div>;
}

function NewsColumn({ moderation, channel, title }: { moderation: boolean; channel: string; title: string }) {
  const [page, setPage] = useState(0);
  const client = useQueryClient();
  const query = useQuery({
    queryKey: ["news", moderation, channel, page],
    queryFn: () => api<News[]>(`${moderation ? "/admin/news" : "/news"}?channel=${channel}&offset=${page * 20}&limit=20`),
    refetchInterval: 60000,
  });
  const action = useMutation({
    mutationFn: ({ id, publish }: { id: number; publish: boolean }) => api(`/admin/news/${id}${publish ? "/publish" : ""}`, { method: publish ? "POST" : "DELETE" }),
    onSuccess: () => client.invalidateQueries({ queryKey: ["news"] }),
  });
  const refresh = useMutation({
    mutationFn: () => api<{ added: number }>(`/admin/news/import?channel=${channel}`, { method: "POST" }),
    onSuccess: () => { setPage(0); return client.invalidateQueries({ queryKey: ["news"] }); },
  });
  return <section aria-label={title} className="grid min-w-0 grid-cols-1 gap-5">
    <div className="min-w-0 xl:min-h-16">
      <h2 className="text-lg font-semibold">{title}</h2>
      <a href={`https://t.me/${channel}`} target="_blank" rel="noopener noreferrer" className="text-sm text-primary underline">@{channel}</a>
    </div>
    {moderation && <div className="grid min-w-0 grid-cols-1 gap-2">
      <Button className="h-auto min-h-9 w-full min-w-0 whitespace-normal px-3 py-2 text-center" onClick={() => refresh.mutate()} disabled={refresh.isPending}>{refresh.isPending ? "Получаем новости…" : "Получить новости из Telegram"}</Button>
      <p role="status" className="min-h-5 text-sm text-muted-foreground">{refresh.isSuccess ? `Добавлено в очередь: ${refresh.data.added}` : "\u00a0"}</p>
    </div>}
    {(query.error || action.error || refresh.error) && <p role="alert" className="text-destructive">{errorText(query.error || action.error || refresh.error, "Не удалось загрузить новости")}</p>}
    {query.isPending && <p role="status">Загрузка…</p>}
    {query.data?.length === 0 && <p className="rounded-xl border p-6 text-muted-foreground">{moderation ? "Нет новостей на модерации." : "Опубликованных новостей пока нет."}</p>}
    {query.data?.map(post => <article key={post.id} className="grid min-w-0 grid-cols-1 gap-4 overflow-hidden rounded-2xl border bg-card p-5 shadow-sm sm:p-6">
      <div className="flex items-center gap-3">
        <div className="flex size-10 shrink-0 items-center justify-center rounded-full bg-primary/10 text-primary"><Newspaper className="size-5" aria-hidden /></div>
        <div className="min-w-0">
          <div className="font-semibold">{title}</div>
          <div className="text-xs text-muted-foreground">{channel} · {post.source_date ? new Date(post.source_date).toLocaleString("ru-RU") : "Дата не указана"}</div>
        </div>
      </div>
      <PostText text={post.text} />
      <a href={post.source_url} target="_blank" rel="noopener noreferrer" className="min-w-0 text-sm font-medium text-primary underline [overflow-wrap:anywhere]">Открыть оригинал в Telegram ↗</a>
      {moderation && <div className="flex flex-wrap gap-2">
        <Button disabled={action.isPending} onClick={() => action.mutate({ id: post.id, publish: true })}>Опубликовать</Button>
        <Button variant="destructive" disabled={action.isPending} onClick={() => action.mutate({ id: post.id, publish: false })}>Удалить</Button>
      </div>}
    </article>)}
    <div className="flex justify-between gap-3">
      <Button variant="outline" disabled={page === 0 || query.isFetching} onClick={() => setPage(p => p - 1)}>Назад</Button>
      <Button variant="outline" disabled={query.data?.length !== 20 || query.isFetching} onClick={() => setPage(p => p + 1)}>Далее</Button>
    </div>
  </section>;
}
