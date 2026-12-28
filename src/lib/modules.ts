export const ACTIONS = ["view", "create", "edit", "export", "manage"] as const;
export type Action = (typeof ACTIONS)[number];

/** Permission areas. Attendance is personal data, so it has its own. */
export const PERMISSION_AREAS = {
  dashboard: "Dashboard",
  vendor_enquiry: "Vendor Enquiry",
  trainer_evaluation: "Trainer Evaluation",
  training_feedback: "Training Feedback",
  training_reports: "Training Reports",
  master_data: "Master Data",
  integrations: "AI provider",
  administration: "Administration",
  settings: "Application settings",
  attendance: "Attendance records",
} as const;
export type Area = keyof typeof PERMISSION_AREAS;

/** The actions the app checks in each area. The permission pages offer only these. */
export const CHECKED_ACTIONS: Record<Area, readonly Action[]> = {
  dashboard: ["view"],
  vendor_enquiry: ["view", "create", "edit"],
  trainer_evaluation: ["view", "create"],
  training_feedback: ["view", "create"],
  training_reports: ["view", "export"],
  master_data: ["view", "export", "manage"],
  integrations: ["view", "manage"],
  administration: ["view", "create", "edit", "export", "manage"],
  settings: [],
  attendance: ["view"],
};
export const PERMISSION_ROWS = (Object.keys(PERMISSION_AREAS) as Area[]).filter(
  (a) => CHECKED_ACTIONS[a].length > 0,
);

export type ModuleDef = {
  area: Area;
  name: string;
  href: string;
  summary: string;
};

export const MODULES: ModuleDef[] = [
  {
    area: "dashboard",
    name: "Dashboard",
    href: "/dashboard",
    summary: "The year's trainings at a glance.",
  },
  {
    area: "vendor_enquiry",
    name: "Vendor Enquiry",
    href: "/vendor-enquiry",
    summary: "Turns a training requirement into an email to vendors.",
  },
  {
    area: "trainer_evaluation",
    name: "Trainer Evaluation",
    href: "/trainer-evaluation",
    summary: "Fills the Hexaware External Trainer Evaluation Form as an editable Word document.",
  },
  {
    area: "training_feedback",
    name: "Training Feedback",
    href: "/training-feedback",
    summary: "The training feedback form, filled in from the ratings in CTaDel Metrics.",
  },
  {
    area: "training_reports",
    name: "Training Reports",
    href: "/training-reports",
    summary: "Monthly and annual reports in Excel and PowerPoint.",
  },
  {
    area: "master_data",
    name: "Master Data",
    href: "/master-data",
    summary: "The two Excel workbooks behind the reports.",
  },
  {
    area: "administration",
    name: "Administration",
    href: "/administration",
    summary: "Users, permissions and the audit log.",
  },
];

/** The signed-in person as the server describes them. */
export type CurrentUser = {
  id: string;
  email: string;
  fullName: string;
  roleKey: string;
  roleName: string;
  mustChangePassword: boolean;
  permissions: string[];
};
/** Only decides what to show. The server and the database check every request themselves. */
export const can = (user: CurrentUser, area: Area, action: Action) =>
  user.permissions.includes(`${area}.${action}`);
