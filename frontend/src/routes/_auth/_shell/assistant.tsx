import { useState } from "react";
import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import { BookOpen, LoaderCircle, Sparkles } from "lucide-react";
import { AssistantMaterial } from "@/components/assistant-material";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { errorText } from "@/lib/api";
import { assistantHistoryQuery, assistantMaterialQuery, assistantStatusQuery, generateMaterial } from "@/lib/assistant";

export const Route = createFileRoute("/_auth/_shell/assistant")({ component: AssistantPage });

function AssistantPage() {
  const queryClient = useQueryClient();
  const [topic, setTopic] = useState("");
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const status = useQuery(assistantStatusQuery);
  const history = useInfiniteQuery(assistantHistoryQuery);
  const selected = useQuery(assistantMaterialQuery(selectedId));
  const generate = useMutation({
    mutationFn: generateMaterial,
    onSuccess: (material) => {
      queryClient.setQueryData(assistantMaterialQuery(material.id).queryKey, material);
      setSelectedId(material.id);
      void queryClient.invalidateQueries({ queryKey: assistantHistoryQuery.queryKey });
    },
    retry: false,
  });
  const configured = status.data?.configured === true;
  const items = history.data?.pages.flatMap((page) => page.items) ?? [];

  return <div className="grid gap-6" data-testid="assistant">
    <header className="grid gap-2">
      <div className="flex items-center gap-2"><Sparkles className="size-6 text-primary" aria-hidden /><h1 className="text-2xl font-semibold">ИИ-помощник</h1></div>
      <p className="text-muted-foreground">Разберитесь в учебной теме: краткий конспект, источники и пять вопросов для закрепления.</p>
    </header>
    <Card><CardContent className="pt-5">
      <form className="grid gap-3" onSubmit={(event) => { event.preventDefault(); if (topic.trim().length >= 3 && !generate.isPending) generate.mutate(topic.trim()); }}>
        <label htmlFor="assistant-topic" className="text-sm font-medium">Что хотите изучить?</label>
        <textarea id="assistant-topic" value={topic} onChange={(event) => setTopic(event.target.value)}
          minLength={3} maxLength={1000} required rows={3} placeholder="Например: принцип работы ПИД-регулятора"
          className="w-full resize-y rounded-lg border bg-background p-3 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring" />
        <p className="text-xs leading-relaxed text-muted-foreground">Сначала ищем в заданиях курсов и экзаменов. Если информации мало, обращаемся к интернету. Материал сохранится в вашей истории.</p>
        {status.isSuccess && !configured && <p role="status" className="text-sm text-muted-foreground">ИИ-помощник пока не настроен. Обратитесь к администратору. Сохранённые материалы доступны в истории.</p>}
        {status.isError && <p role="alert" className="text-sm text-destructive">{errorText(status.error, "Не удалось проверить доступность помощника")} <button type="button" className="underline" onClick={() => void status.refetch()}>Повторить</button></p>}
        <Button type="submit" size="lg" disabled={!configured || generate.isPending || topic.trim().length < 3}>
          {generate.isPending ? <LoaderCircle className="animate-spin" aria-hidden /> : <Sparkles aria-hidden />}
          {generate.isPending ? "Готовим материал…" : "Создать конспект и тест"}
        </Button>
        {generate.isPending && <p role="status" className="text-sm text-muted-foreground">Ищем источники и составляем материал. Это может занять несколько минут.</p>}
        {generate.isError && <p role="alert" className="text-sm text-destructive">{errorText(generate.error, "Не удалось создать материал. Попробуйте ещё раз.")}</p>}
      </form>
    </CardContent></Card>
    {selectedId !== null && <section className="grid gap-3" aria-label="Выбранный материал" aria-busy={selected.isPending}>
      {selected.isPending && <p role="status">Загружаем материал…</p>}
      {selected.isError && <p role="alert" className="text-sm text-destructive">{errorText(selected.error, "Не удалось загрузить материал")} <button className="underline" onClick={() => void selected.refetch()}>Повторить</button></p>}
      {selected.data && <AssistantMaterial key={selected.data.id} material={selected.data} />}
    </section>}
    <section className="grid gap-3" aria-label="История материалов">
      <h2 className="flex items-center gap-2 text-lg font-semibold"><BookOpen className="size-5" aria-hidden />Ваша история</h2>
      {history.isPending && <p role="status" className="text-sm text-muted-foreground">Загружаем историю…</p>}
      {history.isError && <p role="alert" className="text-sm text-destructive">{errorText(history.error, "Не удалось загрузить историю")} <button className="underline" onClick={() => void history.refetch()}>Повторить</button></p>}
      {history.isSuccess && items.length === 0 && <p className="text-sm text-muted-foreground">Здесь появятся ваши конспекты и тесты. Начните с темы выше.</p>}
      <div className="grid gap-2">{items.map((item) => <button key={item.id} type="button" aria-pressed={selectedId === item.id}
        onClick={() => setSelectedId(item.id)} className={`grid gap-1 rounded-xl border p-4 text-left transition-colors hover:bg-accent ${selectedId === item.id ? "border-primary bg-primary/5" : ""}`}>
        <span className="font-medium break-words">{item.title}</span>
        <span className="text-xs text-muted-foreground">{new Date(item.created_at).toLocaleDateString("ru-RU")} · {item.completed ? "Тест пройден" : "Тест не пройден"}</span>
      </button>)}</div>
      {history.hasNextPage && <Button variant="outline" disabled={history.isFetchingNextPage} onClick={() => void history.fetchNextPage()}>{history.isFetchingNextPage ? "Загружаем…" : "Показать ещё"}</Button>}
    </section>
  </div>;
}
