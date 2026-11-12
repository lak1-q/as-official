import { useMutation, useQuery, useQueryClient, useSuspenseQuery } from "@tanstack/react-query";
import { createFileRoute, Link } from "@tanstack/react-router";
import { cn } from "cn";
import { Download, Plus, TriangleAlert, Upload } from "lucide-react";
import { useState, type FormEvent, type ReactNode } from "react";
import { AdminQuestions } from "@/components/admin-questions";
import { ConfirmButton } from "@/components/confirm-button";
import { ErrorMessage, Loading } from "@/components/page-state";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Textarea } from "@/components/ui/textarea";
import { api, ApiError, errorText, tokenStore } from "@/lib/api";
import { STATUS_LABEL } from "@/lib/admin";
import { adminContentQuery, adminMetricsQuery } from "@/lib/queries";
import type { AdminCourse, AdminLesson } from "@/lib/types";

export const Route = createFileRoute("/_auth/_shell/admin/")({
  loader: ({ context }) => context.queryClient.ensureQueryData(adminContentQuery),
  component: AdminPage,
});

function AdminPage() {
  return (
    <div className="grid gap-6">
      <h1 className="text-2xl font-semibold">Админка</h1>
      <Link to="/admin/news" className="font-medium text-primary underline">Модерация новостей АСУ ТП</Link>
      <Tabs defaultValue="content">
        <TabsList>
          <TabsTrigger value="content">Контент</TabsTrigger>
          <TabsTrigger value="questions">Вопросы</TabsTrigger>
          <TabsTrigger value="metrics">Метрики</TabsTrigger>
        </TabsList>
        <TabsContent value="content" className="pt-4">
          <Content />
        </TabsContent>
        <TabsContent value="questions" className="pt-4">
          <AdminQuestions />
        </TabsContent>
        <TabsContent value="metrics" className="pt-4">
          <MetricsTab />
        </TabsContent>
      </Tabs>
    </div>
  );
}

/** Изменение контента: после успеха перечитываем список. */
function useContentAction<T>(action: (input: T) => Promise<unknown>) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: action,
    onSuccess: () => queryClient.invalidateQueries({ queryKey: adminContentQuery.queryKey }),
  });
}

/** Номер и название из формы «добавить раздел/урок». */
function numberAndTitle(form: HTMLFormElement) {
  const data = new FormData(form);
  return { number: Number(data.get("number")), title: String(data.get("title")) };
}

function Content() {
  const { data: courses } = useSuspenseQuery(adminContentQuery);
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [creating, setCreating] = useState(false);
  const [note, setNote] = useState("");
  // Выбранный курс; по умолчанию (и если его удалили) — первый.
  const course = courses.find((c) => c.id === selectedId) ?? courses[0];

  const addSection = useContentAction((body: { number: number; title: string }) =>
    api(`/admin/courses/${course.id}/sections`, { method: "POST", body }),
  );
  const removeCourse = useContentAction((id: number) => api(`/admin/courses/${id}`, { method: "DELETE" }));
  const addLesson = useContentAction(({ sectionId, ...body }: { sectionId: number; number: number; title: string }) =>
    api(`/admin/sections/${sectionId}/lessons`, { method: "POST", body }),
  );
  const setStatus = useContentAction(({ id, status }: { id: number; status: string }) =>
    api(`/admin/lessons/${id}`, { method: "PUT", body: { status } }),
  );
  const remove = useContentAction((id: number) => api(`/admin/lessons/${id}`, { method: "DELETE" }));
  const importJson = useContentAction(async (file: File) => {
    // Файл только с разделами загружается в выбранный курс; файл с курсами — по их кодам.
    const stats = await api<{ courses: number; sections: number; lessons: number; exercises: number }>(
      `/admin/import${course ? `?course_id=${course.id}` : ""}`,
      { method: "POST", body: JSON.parse(await file.text()) },
    );
    setNote(`Загружено: курсов ${stats.courses}, разделов ${stats.sections}, уроков ${stats.lessons}, заданий ${stats.exercises}`);
  });
  const exportJson = useMutation({
    mutationFn: async () => {
      const response = await fetch("/api/admin/export", { headers: { Authorization: `Bearer ${tokenStore.get()}` } });
      if (!response.ok) throw new ApiError(response.status, "Не удалось выгрузить контент");
      const url = URL.createObjectURL(await response.blob());
      Object.assign(document.createElement("a"), { href: url, download: "course.json" }).click();
      URL.revokeObjectURL(url);
    },
  });

  const failed = [addSection, removeCourse, addLesson, setStatus, remove, importJson, exportJson].find((m) => m.isError);

  const submit = (event: FormEvent<HTMLFormElement>, add: (input: { number: number; title: string }) => Promise<unknown>) => {
    event.preventDefault();
    const form = event.currentTarget;
    void add(numberAndTitle(form)).then(() => form.reset(), () => {});
  };

  return (
    <div className="grid gap-6">
      {failed && <ErrorMessage>{errorText(failed.error, "Ошибка")}</ErrorMessage>}
      {note && <p className="font-medium text-success">{note}</p>}

      <div className="flex flex-wrap gap-2">
        <Button variant="outline" asChild>
          <label>
            <Upload aria-hidden />
            Загрузить JSON
            <input
              type="file"
              accept="application/json,.json"
              hidden
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) importJson.mutate(file);
                e.target.value = "";
              }}
            />
          </label>
        </Button>
        <Button variant="outline" onClick={() => exportJson.mutate()} disabled={exportJson.isPending}>
          <Download aria-hidden />
          Выгрузить JSON
        </Button>
      </div>

      <div className="flex flex-wrap items-end gap-2">
        <div className="grid gap-2">
          <Label htmlFor="admin-course">Курс</Label>
          <Select
            value={course ? String(course.id) : undefined}
            onValueChange={(value) => {
              setSelectedId(Number(value));
              setCreating(false);
            }}
          >
            <SelectTrigger id="admin-course" className="w-72">
              <SelectValue placeholder="Курсов пока нет" />
            </SelectTrigger>
            <SelectContent>
              {courses.map((c) => (
                <SelectItem key={c.id} value={String(c.id)}>
                  {c.number}. {c.title}
                  {c.status !== "published" && ` (${STATUS_LABEL[c.status].toLowerCase()})`}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <Button variant="outline" onClick={() => setCreating(true)} disabled={creating}>
          <Plus aria-hidden />
          Новый курс
        </Button>
      </div>

      {creating && (
        <CourseForm
          key="new"
          title="Новый курс"
          initial={{ slug: "", number: Math.max(0, ...courses.map((c) => c.number)) + 1, title: "", description: "", status: "draft" }}
          onCancel={() => setCreating(false)}
          onSaved={(saved) => {
            setSelectedId(saved.id);
            setCreating(false);
          }}
        />
      )}

      {course && !creating && (
        <CourseForm
          key={course.id}
          title="Курс"
          courseId={course.id}
          initial={course}
          onSaved={() => {}}
          extra={
            <ConfirmButton
              title="Удалить курс?"
              description={`Курс «${course.title}» будет удалён вместе с разделами, уроками и историей попыток.`}
              confirmLabel="Удалить"
              onConfirm={() => removeCourse.mutate(course.id)}
            >
              Удалить курс
            </ConfirmButton>
          }
        />
      )}

      {course?.sections.map((section) => (
        <Card key={section.id} data-testid="admin-section">
          <CardHeader>
            <CardTitle className="text-lg">
              {section.number}. {section.title}
            </CardTitle>
          </CardHeader>
          <CardContent className="grid gap-4">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead className="w-10">№</TableHead>
                  <TableHead>Урок</TableHead>
                  <TableHead>Статус</TableHead>
                  <TableHead>Заданий</TableHead>
                  <TableHead>Версия</TableHead>
                  <TableHead />
                </TableRow>
              </TableHeader>
              <TableBody>
                {section.lessons.map((lesson) => (
                  <TableRow key={lesson.id}>
                    <TableCell>{lesson.number}</TableCell>
                    <TableCell className="whitespace-normal">{lesson.title}</TableCell>
                    <TableCell>
                      <Select value={lesson.status} onValueChange={(status) => setStatus.mutate({ id: lesson.id, status })}>
                        <SelectTrigger size="sm" aria-label={`Статус урока ${lesson.title}`}>
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          {Object.entries(STATUS_LABEL).map(([value, label]) => (
                            <SelectItem key={value} value={value}>
                              {label}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </TableCell>
                    <TableCell>{lesson.exercise_count}</TableCell>
                    <TableCell>{lesson.version}</TableCell>
                    <TableCell className="text-right">
                      <Button variant="link" size="sm" asChild>
                        <Link to="/admin/lessons/$lessonId" params={{ lessonId: lesson.id }}>
                          Задания
                        </Link>
                      </Button>
                      <DeleteLesson lesson={lesson} onConfirm={() => remove.mutate(lesson.id)} />
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
            <form className="flex flex-wrap gap-2" onSubmit={(e) => submit(e, (body) => addLesson.mutateAsync({ sectionId: section.id, ...body }))}>
              <Input name="number" type="number" min={1} required placeholder="№" aria-label="Номер урока" className="w-20" />
              <Input name="title" required placeholder="Название нового урока" aria-label="Название урока" className="min-w-48 flex-1" />
              <Button variant="outline">Добавить урок</Button>
            </form>
          </CardContent>
        </Card>
      ))}

      {course && (
        <Card>
          <CardHeader>
            <CardTitle className="text-lg">Новый раздел курса</CardTitle>
          </CardHeader>
          <CardContent>
            <form className="flex flex-wrap gap-2" onSubmit={(e) => submit(e, addSection.mutateAsync)}>
              <Input name="number" type="number" min={1} required placeholder="№" aria-label="Номер раздела" className="w-20" />
              <Input name="title" required placeholder="Название раздела" aria-label="Название раздела" className="min-w-48 flex-1" />
              <Button variant="outline">Добавить раздел</Button>
            </form>
          </CardContent>
        </Card>
      )}
    </div>
  );
}

type CourseFields = Pick<AdminCourse, "slug" | "number" | "title" | "description" | "status">;

/** Свойства курса: создание (без courseId) или правка. */
function CourseForm({
  title,
  courseId,
  initial,
  onSaved,
  onCancel,
  extra,
}: {
  title: string;
  courseId?: number;
  initial: CourseFields;
  onSaved: (course: AdminCourse) => void;
  onCancel?: () => void;
  extra?: ReactNode;
}) {
  const [fields, setFields] = useState<CourseFields>({
    slug: initial.slug,
    number: initial.number,
    title: initial.title,
    description: initial.description,
    status: initial.status,
  });
  const save = useContentAction((body: CourseFields) =>
    courseId === undefined
      ? api<AdminCourse>("/admin/courses", { method: "POST", body })
      : api<AdminCourse>(`/admin/courses/${courseId}`, { method: "PUT", body }),
  );
  const set = (patch: Partial<CourseFields>) => setFields((f) => ({ ...f, ...patch }));
  const prefix = courseId === undefined ? "new-course" : `course-${courseId}`;

  return (
    <Card data-testid="course-form">
      <CardHeader>
        <CardTitle className="text-lg">{title}</CardTitle>
      </CardHeader>
      <CardContent>
        <form
          className="grid gap-4"
          onSubmit={(e) => {
            e.preventDefault();
            save.mutate(fields, { onSuccess: (saved) => onSaved(saved as AdminCourse) });
          }}
        >
          <div className="flex flex-wrap gap-4">
            <div className="grid gap-2">
              <Label htmlFor={`${prefix}-number`}>№</Label>
              <Input
                id={`${prefix}-number`}
                type="number"
                min={1}
                required
                className="w-20"
                value={fields.number}
                onChange={(e) => set({ number: Number(e.target.value) })}
              />
            </div>
            <div className="grid min-w-48 flex-1 gap-2">
              <Label htmlFor={`${prefix}-title`}>Название курса</Label>
              <Input id={`${prefix}-title`} required value={fields.title} onChange={(e) => set({ title: e.target.value })} />
            </div>
            <div className="grid gap-2">
              <Label htmlFor={`${prefix}-slug`}>Код</Label>
              <Input
                id={`${prefix}-slug`}
                required
                pattern="[a-z0-9][a-z0-9\-]*"
                title="Латиница в нижнем регистре, цифры и дефис"
                placeholder="asutp"
                className="w-40 font-mono"
                value={fields.slug}
                onChange={(e) => set({ slug: e.target.value })}
              />
            </div>
            <div className="grid gap-2">
              <Label htmlFor={`${prefix}-status`}>Статус</Label>
              <Select value={fields.status} onValueChange={(status) => set({ status: status as CourseFields["status"] })}>
                <SelectTrigger id={`${prefix}-status`} className="w-40">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {Object.entries(STATUS_LABEL).map(([value, label]) => (
                    <SelectItem key={value} value={value}>
                      {label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>
          <div className="grid gap-2">
            <Label htmlFor={`${prefix}-description`}>Описание для экрана выбора курса</Label>
            <Textarea
              id={`${prefix}-description`}
              rows={2}
              value={fields.description}
              onChange={(e) => set({ description: e.target.value })}
            />
          </div>
          {save.isError && <ErrorMessage>{errorText(save.error, "Не удалось сохранить курс")}</ErrorMessage>}
          <div className="flex flex-wrap items-center gap-2">
            <Button disabled={save.isPending}>{courseId === undefined ? "Создать курс" : "Сохранить курс"}</Button>
            {onCancel && (
              <Button type="button" variant="ghost" onClick={onCancel}>
                Отмена
              </Button>
            )}
            {save.isSuccess && courseId !== undefined && <span className="text-sm text-success">Сохранено</span>}
            <div className="ml-auto">{extra}</div>
          </div>
        </form>
      </CardContent>
    </Card>
  );
}

function DeleteLesson({ lesson, onConfirm }: { lesson: AdminLesson; onConfirm: () => void }) {
  return (
    <ConfirmButton
      title="Удалить урок?"
      description={`Урок «${lesson.title}» будет удалён вместе с заданиями и историей попыток.`}
      confirmLabel="Удалить"
      onConfirm={onConfirm}
    >
      Удалить
    </ConfirmButton>
  );
}

function Target({ label, value, target, unit = "%" }: { label: string; value: number | null; target: number; unit?: string }) {
  const reached = value !== null && value >= target;
  return (
    <Card size="sm">
      <CardContent className="grid gap-1">
        <div className="text-2xl font-bold tabular-nums">{value === null ? "—" : `${value}${unit}`}</div>
        <div className="text-sm">{label}</div>
        <div className={cn("text-xs text-muted-foreground", value !== null && (reached ? "text-success" : "text-warning"))}>
          ориентир: от {target}
          {unit} {value === null ? "" : reached ? "✓" : "✗"}
        </div>
      </CardContent>
    </Card>
  );
}

function MetricsTab() {
  // Метрики грузим только при открытии вкладки.
  const { data: metrics, error } = useQuery(adminMetricsQuery);

  if (error) return <ErrorMessage>{errorText(error, "Не удалось загрузить метрики")}</ErrorMessage>;
  if (!metrics) return <Loading />;

  return (
    <div className="grid gap-6">
      <p className="text-muted-foreground">Пользователей: {metrics.users}. Ориентиры — из плана пилота.</p>
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
        <Target label="Первый урок" value={metrics.first_lesson_completion.rate} target={70} />
        <Target label="Удержание D1" value={metrics.retention_d1.rate} target={35} />
        <Target label="Удержание D7" value={metrics.retention_d7.rate} target={15} />
        <Target label="Завершение уроков" value={metrics.attempts.completion_rate} target={75} />
        <Target label="Средняя серия" value={metrics.avg_streak} target={3} unit=" дн." />
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="text-lg">Точность заданий</CardTitle>
          <p className="text-sm text-muted-foreground">
            Отмечены задания с точностью вне 40–90% (при 5+ ответах): слишком сложные или ошибочные.
          </p>
        </CardHeader>
        <CardContent>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Курс</TableHead>
                <TableHead>Раздел</TableHead>
                <TableHead>Урок</TableHead>
                <TableHead>Задание</TableHead>
                <TableHead>Тип</TableHead>
                <TableHead>Ответов</TableHead>
                <TableHead>Точность</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {metrics.exercises.map((e) => (
                <TableRow key={e.exercise_id} className={cn(e.flagged && "bg-warning/10")}>
                  <TableCell className="whitespace-normal">{e.course}</TableCell>
                  <TableCell>{e.section}</TableCell>
                  <TableCell>{e.lesson}</TableCell>
                  <TableCell>{e.position}</TableCell>
                  <TableCell>{e.type}</TableCell>
                  <TableCell>{e.answered}</TableCell>
                  <TableCell className="flex items-center gap-1">
                    {e.accuracy}%{e.flagged && <TriangleAlert className="size-4 text-warning" aria-label="Требует внимания" />}
                  </TableCell>
                </TableRow>
              ))}
              {metrics.exercises.length === 0 && (
                <TableRow>
                  <TableCell colSpan={7} className="text-muted-foreground">
                    Пока нет ответов.
                  </TableCell>
                </TableRow>
              )}
            </TableBody>
          </Table>
        </CardContent>
      </Card>
    </div>
  );
}
