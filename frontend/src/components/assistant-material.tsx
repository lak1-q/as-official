import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { errorText } from "@/lib/api";
import { assistantHistoryQuery, assistantMaterialQuery, gradeQuiz, type Material } from "@/lib/assistant";

function SourceLink({ source, children }: { source: Material["sources"][number]; children: React.ReactNode }) {
  if (source.kind === "local") {
    const match = /^\/(courses|exams)\/(\d+)$/.exec(source.url);
    if (!match) return <span>{children}</span>;
    return <Link to={match[1] === "courses" ? "/courses/$courseId" : "/exams/$courseId"}
      params={{ courseId: Number(match[2]) }} className="text-primary underline underline-offset-4">{children}</Link>;
  }
  // История содержит внешний текст: разрешаем только обычные HTTP(S)-ссылки.
  try {
    const url = new URL(source.url);
    if (!["http:", "https:"].includes(url.protocol) || url.username || url.password) return <span>{children}</span>;
  } catch {
    return <span>{children}</span>;
  }
  return <a href={source.url} target="_blank" rel="noopener noreferrer" className="text-primary underline underline-offset-4">{children}</a>;
}

function Citations({ ids, sources }: { ids: string[]; sources: Material["sources"] }) {
  return <span className="inline-flex flex-wrap gap-2 text-xs">{sources.map((source, index) =>
    ids.includes(source.id) ? <SourceLink key={source.id} source={source}>[{index + 1}]</SourceLink> : null,
  )}</span>;
}

export function AssistantMaterial({ material }: { material: Material }) {
  const queryClient = useQueryClient();
  const [answers, setAnswers] = useState<(number | null)[]>(() => material.review?.answers ?? material.questions.map(() => null));
  const [reviewing, setReviewing] = useState(material.review !== null);
  const grade = useMutation({
    mutationFn: () => gradeQuiz(material.id, answers as number[]),
    onSuccess: (data) => {
      queryClient.setQueryData(assistantMaterialQuery(data.id).queryKey, data);
      void queryClient.invalidateQueries({ queryKey: assistantHistoryQuery.queryKey });
      setReviewing(true);
    },
  });
  const answered = answers.filter((answer) => answer !== null).length;

  return <article className="grid gap-5" aria-label="Учебный материал">
    <div className="grid gap-2">
      <p className="text-xs text-muted-foreground">{new Date(material.created_at).toLocaleString("ru-RU")} · Личный материал</p>
      <h2 className="text-xl font-semibold break-words">{material.title}</h2>
      <p className="text-sm text-muted-foreground break-words">Запрос: {material.topic}</p>
    </div>
    <Card>
      <CardHeader><CardTitle>Краткий конспект</CardTitle></CardHeader>
      <CardContent className="grid gap-5">
        {material.summary.map((section, index) => <section key={index} className="grid gap-2">
          <h3 className="font-semibold">{section.heading}</h3>
          <p className="whitespace-pre-wrap break-words text-sm leading-relaxed">{section.body}</p>
          <Citations ids={section.source_ids} sources={material.sources} />
        </section>)}
      </CardContent>
    </Card>
    <Card>
      <CardHeader><CardTitle>Тест для закрепления</CardTitle></CardHeader>
      <CardContent>
        <form className="grid gap-6" onSubmit={(event) => { event.preventDefault(); if (answered === answers.length) grade.mutate(); }}>
          {material.questions.map((question, index) => <fieldset key={index} disabled={reviewing || grade.isPending} className="grid min-w-0 gap-2">
            <legend className="mb-3 text-sm font-semibold">{index + 1}. {question.prompt}</legend>
            {question.options.map((option, optionIndex) => {
              const correct = reviewing && question.correct_index === optionIndex;
              const wrong = reviewing && answers[index] === optionIndex && !correct;
              return <label key={optionIndex} className={`flex cursor-pointer items-start gap-3 rounded-lg border p-3 text-sm ${correct ? "border-primary bg-primary/10" : wrong ? "border-destructive bg-destructive/10" : ""}`}>
                <input type="radio" name={`question-${index}`} value={optionIndex} checked={answers[index] === optionIndex}
                  onChange={() => setAnswers((previous) => previous.map((answer, i) => i === index ? optionIndex : answer))}
                  className="mt-0.5 shrink-0 accent-primary" />
                <span className="min-w-0 break-words">{option}{correct && <span className="block font-medium">Верный ответ</span>}{wrong && <span className="block text-destructive">Ваш ответ — неверно</span>}</span>
              </label>;
            })}
            {reviewing && <div className="mt-1 grid gap-2 text-sm" role="note"><p className="whitespace-pre-wrap break-words">{question.explanation}</p><Citations ids={question.source_ids} sources={material.sources} /></div>}
          </fieldset>)}
          {reviewing && material.review ? <div className="grid gap-3" aria-live="polite">
            <p className="font-semibold" role="status">Верно {material.review.correct} из {material.review.total}</p>
            <Button type="button" variant="outline" onClick={() => { setReviewing(false); setAnswers(material.questions.map(() => null)); grade.reset(); }}>Пройти ещё раз</Button>
          </div> : <div className="grid gap-2">
            <p className="text-sm text-muted-foreground" aria-live="polite">Отвечено: {answered} из {answers.length}</p>
            <Button type="submit" disabled={answered !== answers.length || grade.isPending}>{grade.isPending ? "Проверяем…" : "Проверить ответы"}</Button>
          </div>}
          {grade.isError && <p role="alert" className="text-sm text-destructive">{errorText(grade.error, "Не удалось проверить ответы")}</p>}
        </form>
      </CardContent>
    </Card>
    <section className="grid gap-2" aria-label="Источники">
      <h3 className="font-semibold">Источники</h3>
      <ol className="grid gap-2 text-sm">{material.sources.map((source, index) => <li key={source.id} className="break-words">
        <SourceLink source={source}>[{index + 1}] {source.title}</SourceLink>
        <span className="ml-2 text-xs text-muted-foreground">{source.kind === "local" ? "Наша база" : "Интернет"}</span>
      </li>)}</ol>
    </section>
  </article>;
}
