export const ACTIONS = ["view", "create", "edit", "export", "manage"] as const;
export type Action = (typeof ACTIONS)[number];

/** Permission areas. Vendor rates and attendance are sensitive data that sits inside other modules. */
export const PERMISSION_AREAS = {
  dashboard: "Dashboard",
  vendor_enquiry: "Vendor Enquiry AI",
  vendors: "Vendor Database",
  trainer_evaluation: "Trainer Evaluation",
  training_feedback: "Training Feedback",
  training_reports: "Training Reports",
  master_data: "Master Data Management",
  integrations: "Integrations",
  documents: "Document Repository",
  administration: "Administration",
  settings: "Application settings",
  vendor_commercials: "Vendor rates and costs",
  attendance: "Attendance records",
  assistant: "AI Assistant",
} as const;
export type Area = keyof typeof PERMISSION_AREAS;

/** The actions the app checks in each area. The permission pages offer only these. */
export const CHECKED_ACTIONS: Record<Area, readonly Action[]> = {
  dashboard: ["view"],
  vendor_enquiry: ["view", "create", "edit"],
  vendors: ["view", "create", "edit", "export", "manage"],
  trainer_evaluation: ["view", "create", "edit", "export"],
  training_feedback: ["view", "create", "edit", "export"],
  training_reports: ["view", "create", "export"],
  master_data: ["view", "export", "manage"],
  integrations: ["view", "manage"],
  documents: ["view", "create", "edit", "export", "manage"],
  administration: ["view", "create", "edit", "export", "manage"],
  settings: [],
  vendor_commercials: ["view", "create", "export"],
  attendance: ["view"],
  assistant: ["view"],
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
    summary: "Training and vendor activity at a glance.",
  },
  {
    area: "assistant",
    name: "AI Assistant",
    href: "/assistant",
    summary: "Answers questions from the records you are allowed to see.",
  },
  {
    area: "vendor_enquiry",
    name: "Vendor Enquiry AI",
    href: "/vendor-enquiry",
    summary:
      "Turns a training requirement into vendor enquiry emails your team can review, copy and send.",
  },
  {
    area: "vendors",
    name: "Vendor Database",
    href: "/vendors",
    summary: "Vendors, contacts, trainer profiles, quotations and past engagements in one place.",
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
    summary: "Builds the training feedback report from a selected batch or from manual entry.",
  },
  {
    area: "training_reports",
    name: "Training Reports",
    href: "/training-reports",
    summary: "Monthly and annual reports in Excel and PowerPoint.",
  },
  {
    area: "master_data",
    name: "Master Data Management",
    href: "/master-data",
    summary: "Uploads workbooks, previews every change and keeps earlier versions.",
  },
  {
    area: "integrations",
    name: "Integrations",
    href: "/integrations",
    summary: "Microsoft Forms, SharePoint, OneDrive and the AI provider.",
  },
  {
    area: "documents",
    name: "Document Repository",
    href: "/documents",
    summary: "Every generated and uploaded document, searchable by course, account and vendor.",
  },
  {
    area: "administration",
    name: "Administration",
    href: "/administration",
    summary: "Users, permissions and the audit log.",
  },
];

export type Permissions = ReadonlySet<`${Area}.${Action}`>;
