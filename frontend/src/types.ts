export type User = {
  id: number;
  email: string;
  daily_goal_minutes: number;
  reminder_enabled: boolean;
  reminder_time: string;
  timezone: string;
  is_admin: boolean;
};

export type LessonState = "completed" | "available" | "locked";

export type CourseLesson = {
  id: number;
  number: number;
  title: string;
  state: LessonState;
  exercise_count: number;
};

export type CourseSection = { id: number; number: number; title: string; lessons: CourseLesson[] };

export type Today = { xp: number; minutes: number; goal_minutes: number; goal_reached: boolean };

export type Course = {
  sections: CourseSection[];
  current_lesson_id: number | null;
  lessons_total: number;
  lessons_completed: number;
  streak: number;
  today: Today;
};

// ---------------------------------------------------------------- схемы (лестничная логика)

export type Symbol = "no" | "nc" | "coil" | "lamp";
export type SchemeElement = { id: string; symbol: Symbol; label: string };
export type RungItem = string | { parallel: string[][] };
export type Scheme = {
  rung: RungItem[];
  slots?: Record<string, string>;
  elements: SchemeElement[];
  filled?: Record<string, string>;
};

// ---------------------------------------------------------------- задания

export type ChoicePayload = { prompt: string; options: string[] };
export type MatchingPayload = { prompt: string; left: string[]; right: string[] };
export type OrderingPayload = { prompt: string; items: string[] };
export type BuildSchemePayload = { prompt: string } & Scheme;
export type FindErrorPayload = { prompt: string; items?: { id: string; text: string }[] } & Partial<Scheme>;

export type Exercise =
  | { id: number; type: "choice"; payload: ChoicePayload }
  | { id: number; type: "matching"; payload: MatchingPayload }
  | { id: number; type: "ordering"; payload: OrderingPayload }
  | { id: number; type: "build_scheme"; payload: BuildSchemePayload }
  | { id: number; type: "find_error"; payload: FindErrorPayload };

/** Ответ пользователя в формате, который принимает сервер. */
export type Answer = Record<string, unknown>;

export type StartedLesson = {
  attempt_id: number;
  max_mistakes: number;
  lesson: { id: number; title: string; section_title: string; exercises: Exercise[] };
};

export type AnswerResult = {
  correct: boolean;
  explanation: string;
  correct_answer: string;
  mistakes: number;
  hearts_left: number;
  failed: boolean;
};

export type CompleteResult = {
  xp: number;
  perfect: boolean;
  mistakes: number;
  streak: number;
  today: Today;
};

export type Progress = {
  total_xp: number;
  streak: number;
  lessons_completed: number;
  lessons_total: number;
  today: Today;
  last_days: { day: string; xp: number; minutes: number }[];
  accuracy_by_section: {
    section_id: number;
    number: number;
    title: string;
    answered: number;
    correct: number;
    accuracy: number | null;
  }[];
};

// ---------------------------------------------------------------- админка

export type AdminLesson = {
  id: number;
  section_id: number;
  number: number;
  title: string;
  status: "draft" | "published" | "archived";
  version: number;
  exercise_count: number;
};
export type AdminSection = { id: number; number: number; title: string; lessons: AdminLesson[] };
export type AdminExercise = {
  id: number;
  position: number;
  type: Exercise["type"];
  payload: Record<string, unknown>;
  answer: Record<string, unknown>;
  explanation: string;
};
export type AdminLessonFull = AdminLesson & { exercises: AdminExercise[] };

export type Rate = { cohort: number; returned: number; rate: number | null };
export type Metrics = {
  users: number;
  first_lesson_completion: { completed: number; of: number; rate: number | null };
  retention_d1: Rate;
  retention_d7: Rate;
  attempts: { started: number; completed: number; completion_rate: number | null };
  avg_streak: number | null;
  exercises: {
    exercise_id: number;
    section: number;
    lesson: number;
    position: number;
    type: string;
    answered: number;
    accuracy: number;
    flagged: boolean;
  }[];
};
