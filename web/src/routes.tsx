import { lazy, Suspense, type ReactNode } from "react";
import { createBrowserRouter, type RouteObject } from "react-router-dom";
import { RequireAdmin, RequireAuth } from "./auth/guards";
import { Spinner } from "./components/ui";

// Each screen and each layout is its own lazy chunk, so the user area never
// downloads admin code. The guards stay static: they are tiny and run first.
const Login = lazy(() => import("./pages/Login"));
const UserLayout = lazy(() => import("./components/UserLayout"));
const Today = lazy(() => import("./pages/user/Today"));
const Study = lazy(() => import("./pages/user/Study"));
const ReviewWrong = lazy(() => import("./pages/user/ReviewWrong"));
const Vocab = lazy(() => import("./pages/user/Vocab"));
const Insights = lazy(() => import("./pages/user/Insights"));
const Exams = lazy(() => import("./pages/user/Exams"));
const ExamPage = lazy(() => import("./pages/user/ExamPage"));
const AdminLayout = lazy(() => import("./components/AdminLayout"));
const Overview = lazy(() => import("./pages/admin/Overview"));
const AdminTopics = lazy(() => import("./pages/admin/Topics"));
const AdminUsers = lazy(() => import("./pages/admin/Users"));
const AdminQuestions = lazy(() => import("./pages/admin/Questions"));
const AdminConcepts = lazy(() => import("./pages/admin/Concepts"));
const AdminDrafts = lazy(() => import("./pages/admin/Drafts"));
const AdminSources = lazy(() => import("./pages/admin/Sources"));
const AdminExams = lazy(() => import("./pages/admin/Exams"));

const page = (element: ReactNode) => <Suspense fallback={<Spinner />}>{element}</Suspense>;

const userRoutes: RouteObject[] = [
  { path: "/", element: page(<Today />) },
  { path: "/study", element: page(<Study />) },
  { path: "/review-wrong", element: page(<ReviewWrong />) },
  { path: "/vocab", element: page(<Vocab />) },
  { path: "/insights", element: page(<Insights />) },
  { path: "/exams", element: page(<Exams />) },
  { path: "/exams/:id", element: page(<ExamPage />) },
];

const adminRoutes: RouteObject[] = [
  { path: "/admin", element: page(<Overview />) },
  { path: "/admin/topics", element: page(<AdminTopics />) },
  { path: "/admin/users", element: page(<AdminUsers />) },
  { path: "/admin/questions", element: page(<AdminQuestions />) },
  { path: "/admin/concepts", element: page(<AdminConcepts />) },
  { path: "/admin/drafts", element: page(<AdminDrafts />) },
  { path: "/admin/sources", element: page(<AdminSources />) },
  { path: "/admin/exams", element: page(<AdminExams />) },
];

function NotFound() {
  return (
    <main className="grid min-h-dvh place-content-center gap-2 p-6 text-center">
      <h1 className="font-display text-2xl font-semibold">Không tìm thấy trang</h1>
      <a href="/" className="text-accent underline">
        Về trang chủ
      </a>
    </main>
  );
}

export const router = createBrowserRouter([
  { path: "/login", element: page(<Login />) },
  {
    element: <RequireAuth />,
    children: [
      { element: page(<UserLayout />), children: userRoutes },
      {
        element: <RequireAdmin />,
        children: [{ element: page(<AdminLayout />), children: adminRoutes }],
      },
    ],
  },
  { path: "*", element: page(<NotFound />) },
]);
