export const ACTIONS = ["view", "create", "edit", "export", "manage"] as const;
export type Action = (typeof ACTIONS)[number];

/** Permission areas. The last two are sensitive data that sits inside other modules. */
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
} as const;
export type Area = keyof typeof PERMISSION_AREAS;

export type ModuleDef = {
  area: Area;
  name: string;
  href: string;
  /** Development phase that delivers the module. Absent once it is live. */
  phase?: number;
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
    area: "vendor_enquiry",
    name: "Vendor Enquiry AI",
    href: "/m/vendor-enquiry",
    phase: 2,
    summary:
      "Turns a training requirement into vendor enquiry emails your team can review, copy and send.",
  },
  {
    area: "vendors",
    name: "Vendor Database",
    href: "/m/vendors",
    phase: 2,
    summary: "Vendors, contacts, trainer profiles, quotations and past engagements in one place.",
  },
  {
    area: "trainer_evaluation",
    name: "Trainer Evaluation",
    href: "/m/trainer-evaluation",
    phase: 3,
    summary: "Fills the Hexaware External Trainer Evaluation Form as an editable Word document.",
  },
  {
    area: "training_feedback",
    name: "Training Feedback",
    href: "/m/training-feedback",
    phase: 3,
    summary: "Builds the training feedback report from a selected batch or from manual entry.",
  },
  {
    area: "training_reports",
    name: "Training Reports",
    href: "/m/training-reports",
    phase: 4,
    summary: "Monthly and annual reports in Excel and PowerPoint.",
  },
  {
    area: "master_data",
    name: "Master Data Management",
    href: "/m/master-data",
    phase: 4,
    summary: "Uploads workbooks, previews every change and keeps earlier versions.",
  },
  {
    area: "integrations",
    name: "Integrations",
    href: "/m/integrations",
    phase: 5,
    summary: "Microsoft Forms, SharePoint, OneDrive and the AI provider.",
  },
  {
    area: "documents",
    name: "Document Repository",
    href: "/m/documents",
    phase: 6,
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
