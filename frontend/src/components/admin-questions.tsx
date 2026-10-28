import { useQuery, useSuspenseQuery } from "@tanstack/react-query";
import { Eye, Search } from "lucide-react";
import { useMemo, useState } from "react";
import { ExercisePreview, type PreviewItem } from "@/components/exercise-preview";
import { ErrorMessage, Loading } from "@/components/page-state";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { STATUS_LABEL, TYPE_LABEL, type ExerciseType } from "@/lib/admin";
import { errorText } from "@/lib/api";
import { adminContentQuery, adminCourseExercisesQuery } from "@/lib/queries";
import type { AdminCourseExercise } from "@/lib/types";

const ALL_TYPES = "all";

const caption = (e: AdminCourseExercise) =>
  `Раздел ${e.section.number}. ${e.section.title} · Урок ${e.lesson.number}. ${e.lesson.title} · задание ${e.position + 1}`;

/** Все вопросы курса: поиск, фильтр по типу и просмотр любого из них глазами ученика. */
export function AdminQuestions() {
  const { data: courses } = useSuspenseQuery(adminContentQuery);
  const [courseId, setCourseId] = useState<number | undefined>(courses[0]?.id);
  const [search, setSearch] = useState("");
  const [type, setType] = useState<ExerciseType | typeof ALL_TYPES>(ALL_TYPES);
  const [previewIndex, setPreviewIndex] = useState<number | null>(null);

  const exercises = useQuery({ ...adminCourseExercisesQuery(courseId ?? 0), enabled: courseId !== undefined });

  const filtered = useMemo(() => {
    const needle = search.trim().toLowerCase();
    return (exercises.data ?? []).filter(
      (e) =>
        (type === ALL_TYPES || e.type === type) &&
        (!needle || e.prompt.toLowerCase().includes(needle) || e.lesson.title.toLowerCase().includes(needle)),
    );
  }, [exercises.data, search, type]);
  const items: PreviewItem[] = useMemo(() => filtered.map((e) => ({ id: e.id, caption: caption(e) })), [filtered]);

  if (courses.length === 0) return <p className="text-muted-foreground">Курсов пока нет.</p>;

  return (
    <div className="grid gap-4" data-testid="admin-questions">
      <div className="flex flex-wrap items-end gap-3">
        <div className="grid gap-2">
          <Label htmlFor="questions-course">Курс</Label>
          <Select
            value={courseId === undefined ? undefined : String(courseId)}
            onValueChange={(value) => {
              setCourseId(Number(value));
              setPreviewIndex(null);
            }}
          >
            <SelectTrigger id="questions-course" className="w-64">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {courses.map((c) => (
                <SelectItem key={c.id} value={String(c.id)}>
                  {c.number}. {c.title}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <div className="grid gap-2">
          <Label htmlFor="questions-type">Тип</Label>
          <Select value={type} onValueChange={(value) => setType(value as typeof type)}>
            <SelectTrigger id="questions-type" className="w-44">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={ALL_TYPES}>Все типы</SelectItem>
              {Object.entries(TYPE_LABEL).map(([value, label]) => (
                <SelectItem key={value} value={value}>
                  {label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <div className="grid min-w-52 flex-1 gap-2">
          <Label htmlFor="questions-search">Поиск</Label>
          <div className="relative">
            <Search className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
            <Input
              id="questions-search"
              type="search"
              className="pl-8"
              placeholder="Текст вопроса или название урока"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </div>
        </div>
      </div>

      {exercises.isError && <ErrorMessage>{errorText(exercises.error, "Не удалось загрузить вопросы")}</ErrorMessage>}
      {exercises.isPending && courseId !== undefined && <Loading label="Загружаем вопросы…" />}

      {exercises.data && (
        <>
          <p className="text-sm text-muted-foreground" data-testid="questions-count">
            Найдено: {filtered.length} из {exercises.data.length}
          </p>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className="w-24">Где</TableHead>
                <TableHead className="w-36">Тип</TableHead>
                <TableHead>Вопрос</TableHead>
                <TableHead />
              </TableRow>
            </TableHeader>
            <TableBody>
              {filtered.map((e, index) => (
                <TableRow key={e.id} className="cursor-pointer" onClick={() => setPreviewIndex(index)}>
                  <TableCell className="align-top tabular-nums" title={caption(e)}>
                    {e.section.number}.{e.lesson.number}.{e.position + 1}
                  </TableCell>
                  <TableCell className="align-top">{TYPE_LABEL[e.type]}</TableCell>
                  <TableCell className="align-top whitespace-normal">
                    {e.prompt}
                    <div className="text-xs text-muted-foreground">
                      {e.lesson.title}
                      {e.lesson.status !== "published" && (
                        <Badge variant="secondary" className="ml-2">
                          {STATUS_LABEL[e.lesson.status]}
                        </Badge>
                      )}
                    </div>
                  </TableCell>
                  <TableCell className="text-right align-top">
                    <Button
                      variant="link"
                      size="sm"
                      onClick={(event) => {
                        event.stopPropagation();
                        setPreviewIndex(index);
                      }}
                    >
                      <Eye aria-hidden />
                      Просмотр
                    </Button>
                  </TableCell>
                </TableRow>
              ))}
              {filtered.length === 0 && (
                <TableRow>
                  <TableCell colSpan={4} className="text-muted-foreground">
                    Ничего не найдено.
                  </TableCell>
                </TableRow>
              )}
            </TableBody>
          </Table>
        </>
      )}

      <ExercisePreview exercises={items} index={previewIndex} onIndexChange={setPreviewIndex} />
    </div>
  );
}
