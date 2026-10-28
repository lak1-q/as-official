import { useMutation, useQueryClient, useSuspenseQuery } from "@tanstack/react-query";
import { createFileRoute, Link } from "@tanstack/react-router";
import { ArrowLeft, Eye, Plus } from "lucide-react";
import { useState } from "react";
import { ConfirmButton } from "@/components/confirm-button";
import { ExercisePreview } from "@/components/exercise-preview";
import { ErrorMessage } from "@/components/page-state";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Textarea } from "@/components/ui/textarea";
import { STATUS_LABEL, TEMPLATES, TYPE_LABEL, type ExerciseType } from "@/lib/admin";
import { api, errorText } from "@/lib/api";
import { adminLessonQuery } from "@/lib/queries";
import type { AdminExercise } from "@/lib/types";

export const Route = createFileRoute("/_auth/_shell/admin/lessons/$lessonId")({
  params: {
    parse: ({ lessonId }) => ({ lessonId: Number(lessonId) }),
    stringify: ({ lessonId }) => ({ lessonId: String(lessonId) }),
  },
  loader: ({ context, params }) => context.queryClient.ensureQueryData(adminLessonQuery(params.lessonId)),
  component: AdminLessonPage,
});

type Draft = { id: number | null; type: ExerciseType; position: string; payload: string; answer: string; explanation: string };

const pretty = (value: unknown) => JSON.stringify(value, null, 2);

function emptyDraft(type: ExerciseType = "choice"): Draft {
  return { id: null, type, position: "", payload: pretty(TEMPLATES[type].payload), answer: pretty(TEMPLATES[type].answer), explanation: "" };
}

class DraftError extends Error {}

function AdminLessonPage() {
  const { lessonId } = Route.useParams();
  const { data: lesson } = useSuspenseQuery(adminLessonQuery(lessonId));
  const queryClient = useQueryClient();
  const [draft, setDraft] = useState<Draft | null>(null);
  const [previewIndex, setPreviewIndex] = useState<number | null>(null);

  const reload = () => queryClient.invalidateQueries({ queryKey: adminLessonQuery(lessonId).queryKey });

  const save = useMutation({
    mutationFn: async (d: Draft) => {
      let payload: unknown;
      let answer: unknown;
      try {
        payload = JSON.parse(d.payload);
        answer = JSON.parse(d.answer);
      } catch {
        throw new DraftError("Условие и ответ должны быть корректным JSON");
      }
      const body = {
        type: d.type,
        payload,
        answer,
        explanation: d.explanation,
        position: d.position ? Number(d.position) - 1 : undefined,
      };
      if (d.id === null) await api(`/admin/lessons/${lessonId}/exercises`, { method: "POST", body });
      else await api(`/admin/exercises/${d.id}`, { method: "PUT", body });
    },
    onSuccess: async () => {
      setDraft(null);
      await reload();
    },
  });

  const remove = useMutation({
    mutationFn: (id: number) => api(`/admin/exercises/${id}`, { method: "DELETE" }),
    onSuccess: reload,
  });

  const open = (next: Draft) => {
    save.reset();
    setDraft(next);
  };

  const edit = (exercise: AdminExercise) =>
    open({
      id: exercise.id,
      type: exercise.type,
      position: String(exercise.position + 1),
      payload: pretty(exercise.payload),
      answer: pretty(exercise.answer),
      explanation: exercise.explanation,
    });

  const saveError = save.error instanceof DraftError ? save.error.message : errorText(save.error, "Не удалось сохранить задание");

  return (
    <div className="grid gap-6">
      <Button variant="link" className="justify-self-start px-0" asChild>
        <Link to="/admin">
          <ArrowLeft aria-hidden />
          Все уроки
        </Link>
      </Button>
      <div className="grid gap-2">
        <h1 className="text-2xl font-semibold">{lesson.title}</h1>
        <p className="flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
          <Badge variant="secondary">{STATUS_LABEL[lesson.status]}</Badge>
          <span>версия {lesson.version}. Правка опубликованного урока увеличивает версию.</span>
        </p>
      </div>

      {remove.isError && <ErrorMessage>{errorText(remove.error, "Не удалось удалить задание")}</ErrorMessage>}

      <Card>
        <CardContent>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className="w-10">№</TableHead>
                <TableHead>Тип</TableHead>
                <TableHead>Вопрос</TableHead>
                <TableHead />
              </TableRow>
            </TableHeader>
            <TableBody>
              {lesson.exercises.map((exercise, index) => (
                <TableRow key={exercise.id}>
                  <TableCell>{exercise.position + 1}</TableCell>
                  <TableCell>{TYPE_LABEL[exercise.type]}</TableCell>
                  <TableCell className="whitespace-normal">{String(exercise.payload.prompt ?? "")}</TableCell>
                  <TableCell className="text-right whitespace-nowrap">
                    <Button variant="link" size="sm" onClick={() => setPreviewIndex(index)}>
                      <Eye aria-hidden />
                      Просмотр
                    </Button>
                    <Button variant="link" size="sm" onClick={() => edit(exercise)}>
                      Изменить
                    </Button>
                    <ConfirmButton
                      title="Удалить задание?"
                      description="История ответов на это задание сохранится."
                      confirmLabel="Удалить"
                      onConfirm={() => remove.mutate(exercise.id)}
                    >
                      Удалить
                    </ConfirmButton>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </CardContent>
      </Card>

      <ExercisePreview exercises={lesson.exercises} index={previewIndex} onIndexChange={setPreviewIndex} />

      {!draft && (
        <Button className="justify-self-start" onClick={() => open(emptyDraft())}>
          <Plus aria-hidden />
          Добавить задание
        </Button>
      )}

      {draft && (
        <Card>
          <CardHeader>
            <CardTitle className="text-lg">{draft.id === null ? "Новое задание" : "Изменение задания"}</CardTitle>
          </CardHeader>
          <CardContent>
            <form
              className="grid gap-4"
              onSubmit={(e) => {
                e.preventDefault();
                save.mutate(draft);
              }}
            >
              <div className="flex flex-wrap gap-4">
                <div className="grid gap-2">
                  <Label htmlFor="ex-type">Тип</Label>
                  <Select
                    value={draft.type}
                    onValueChange={(value) => {
                      const type = value as ExerciseType;
                      // Для нового задания подставляем шаблон нового типа.
                      setDraft(
                        draft.id === null
                          ? { ...emptyDraft(type), position: draft.position, explanation: draft.explanation }
                          : { ...draft, type },
                      );
                    }}
                  >
                    <SelectTrigger id="ex-type" className="w-48">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {Object.entries(TYPE_LABEL).map(([value, label]) => (
                        <SelectItem key={value} value={value}>
                          {label}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
                <div className="grid gap-2">
                  <Label htmlFor="ex-position">Позиция</Label>
                  <Input
                    id="ex-position"
                    type="number"
                    min={1}
                    className="w-28"
                    value={draft.position}
                    placeholder="в конец"
                    onChange={(e) => setDraft({ ...draft, position: e.target.value })}
                  />
                </div>
              </div>
              <div className="grid gap-2">
                <Label htmlFor="ex-payload">Условие (JSON)</Label>
                <Textarea
                  id="ex-payload"
                  rows={10}
                  spellCheck={false}
                  className="font-mono text-sm"
                  value={draft.payload}
                  onChange={(e) => setDraft({ ...draft, payload: e.target.value })}
                />
              </div>
              <div className="grid gap-2">
                <Label htmlFor="ex-answer">Правильный ответ (JSON)</Label>
                <Textarea
                  id="ex-answer"
                  rows={4}
                  spellCheck={false}
                  className="font-mono text-sm"
                  value={draft.answer}
                  onChange={(e) => setDraft({ ...draft, answer: e.target.value })}
                />
              </div>
              <div className="grid gap-2">
                <Label htmlFor="ex-explanation">Объяснение после ответа</Label>
                <Textarea
                  id="ex-explanation"
                  rows={2}
                  value={draft.explanation}
                  onChange={(e) => setDraft({ ...draft, explanation: e.target.value })}
                />
              </div>
              {save.isError && <ErrorMessage>{saveError}</ErrorMessage>}
              <div className="flex gap-2">
                <Button disabled={save.isPending}>Сохранить</Button>
                <Button type="button" variant="ghost" onClick={() => setDraft(null)}>
                  Отмена
                </Button>
              </div>
            </form>
          </CardContent>
        </Card>
      )}
    </div>
  );
}
