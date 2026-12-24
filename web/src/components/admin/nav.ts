import type { IconName } from "../ui/icon";

export interface NavItem {
  to: string;
  label: string;
  icon: IconName;
  end?: boolean;
}

export const NAV_GROUPS: { label: string; items: NavItem[] }[] = [
  {
    label: "Nội dung",
    items: [
      { to: "/admin", label: "Tổng quan", icon: "home", end: true },
      { to: "/admin/sources", label: "Nguồn & sinh", icon: "layers" },
      { to: "/admin/drafts", label: "Duyệt nháp", icon: "check" },
      { to: "/admin/questions", label: "Câu hỏi", icon: "file" },
      { to: "/admin/concepts", label: "Khái niệm", icon: "book" },
      { to: "/admin/topics", label: "Chủ đề", icon: "book" },
    ],
  },
  {
    label: "Đề",
    items: [{ to: "/admin/exams", label: "Đề kiểm tra", icon: "target" }],
  },
  {
    label: "Hệ thống",
    items: [{ to: "/admin/users", label: "Tài khoản", icon: "users" }],
  },
];

/** Path segment → breadcrumb label, longest path first for nested routes. */
export const PATH_LABELS: Record<string, string> = {
  "/admin": "Tổng quan",
  "/admin/sources": "Nguồn & sinh",
  "/admin/drafts": "Duyệt nháp",
  "/admin/questions": "Câu hỏi",
  "/admin/concepts": "Khái niệm",
  "/admin/topics": "Chủ đề",
  "/admin/exams": "Đề kiểm tra",
  "/admin/users": "Tài khoản",
};
