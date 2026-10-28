export type User = {
  id: number;
  email: string;
  daily_goal_minutes: number;
  reminder_enabled: boolean;
  reminder_time: string;
  timezone: string;
  is_admin: boolean;
  /** Курс, который пользователь проходит; null — ещё не выбран. */
  current_course_id: number | null;
};

/** Карточка на экране выбора курса. */
export type CourseSummary = {
  id: number;
  slug: string;
  title: string;
  description: string;
  lessons_total: number;
  lessons_completed: number;
  current: boolean;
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
  course: { id: number; slug: string; title: string };
  sections: CourseSection[];
  current_lesson_id: number | null;
  lessons_total: number;
  lessons_completed: number;
  streak: number;
  today: Today;
};

// ---------------------------------------------------------------- схемы (лестничная логика)

export type SchemeSymbol =
  | "no"
  | "nc"
  | "coil"
  | "lamp"
  | "resistor"
  | "capacitor"
  | "inductor"
  | "fuse"
  | "switch"
  | "diode"
  | "diode_rev"
  | "led"
  | "led_rev";
export type SchemeElement = { id: string; symbol: SchemeSymbol; label: string };
export type RungItem = string | { parallel: string[][] };
export type Scheme = {
  rung: RungItem[];
  slots?: Record<string, string>;
  elements: SchemeElement[];
  filled?: Record<string, string>;
  /** Подписи левой и правой шины, например ["+5 В", "0 В"]. */
  rails?: [string, string];
};

// ---------------------------------------------------------------- задания

export type ChoicePayload = { prompt: string; options: string[] };
export type MatchingPayload = { prompt: string; left: string[]; right: string[] };
export type OrderingPayload = { prompt: string; items: string[] };
export type BuildSchemePayload = { prompt: string } & Scheme;
export type FindErrorPayload = { prompt: string; items?: { id: string; text: string }[] } & Partial<Scheme>;

/** Пример (открытый тест) задачи на код: вызов функции или ввод-вывод программы. */
export type CodeExample = { args?: unknown[]; check?: string; expected?: unknown; raises?: string; stdin?: string; stdout?: string };
export type CodePayload = {
  prompt: string;
  mode: "function" | "io";
  function?: string;
  starter: string;
  examples: CodeExample[];
};
export type PredictPayload = { prompt: string; code: string };
export type FillPayload = { prompt: string; code: string };

export type Exercise =
  | { id: number; type: "choice"; payload: ChoicePayload }
  | { id: number; type: "matching"; payload: MatchingPayload }
  | { id: number; type: "ordering"; payload: OrderingPayload }
  | { id: number; type: "build_scheme"; payload: BuildSchemePayload }
  | { id: number; type: "find_error"; payload: FindErrorPayload }
  | { id: number; type: "code"; payload: CodePayload }
  | { id: number; type: "predict"; payload: PredictPayload }
  | { id: number; type: "fill"; payload: FillPayload };

/** Результат запуска кода на сервере. */
export type RunResult = {
  stdout: string;
  stderr: string;
  exit_code: number | null;
  timed_out: boolean;
  truncated: boolean;
  duration_ms: number;
};

/** Результат одного теста задачи на код (у скрытых тестов нет входа и ответа). */
export type TestResult = { ok: boolean; hidden: boolean; input?: string; expected?: string; got?: string | null; error: string | null };
export type CodeDetails = { passed: boolean; tests: TestResult[]; stdout: string; stderr: string };

/** Ответ пользователя в формате, который принимает сервер. */
export type Answer = Record<string, unknown>;

export type StartedLesson = {
  attempt_id: number;
  max_mistakes: number;
  lesson: { id: number; course_id: number; title: string; section_title: string; exercises: Exercise[] };
};

export type AnswerResult = {
  correct: boolean;
  /** Задача на код не прошла тесты: ошибка не засчитана, можно исправить и проверить снова. */
  retry: boolean;
  details: CodeDetails | null;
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

/** Общая статистика для главной: по всем курсам. */
export type Summary = { total_xp: number; streak: number; today: Today };

/** Строка таблицы лидеров: имя скрыто маской, me — текущий пользователь. */
export type LeaderboardRow = { place: number; name: string; xp: number; me: boolean };
export type Leaderboard = { top: LeaderboardRow[]; me: LeaderboardRow; total: number };

export type Progress = {
  course: { id: number; title: string };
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
export type AdminSection = { id: number; course_id: number; number: number; title: string; lessons: AdminLesson[] };
export type AdminCourse = {
  id: number;
  slug: string;
  number: number;
  title: string;
  description: string;
  status: "draft" | "published" | "archived";
  sections: AdminSection[];
};
export type AdminExercise = {
  id: number;
  position: number;
  type: Exercise["type"];
  payload: Record<string, unknown>;
  answer: Record<string, unknown>;
  explanation: string;
};
export type AdminLessonFull = AdminLesson & { exercises: AdminExercise[] };
/** Задание в общем списке вопросов курса. */
export type AdminCourseExercise = {
  id: number;
  type: Exercise["type"];
  prompt: string;
  position: number;
  section: { number: number; title: string };
  lesson: { id: number; number: number; title: string; status: AdminLesson["status"] };
};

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
    course: string;
    section: number;
    lesson: number;
    position: number;
    type: string;
    answered: number;
    accuracy: number;
    flagged: boolean;
  }[];
};
