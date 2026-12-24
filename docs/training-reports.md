# Training reports

Monthly and annual reports in Excel and PowerPoint. The figures come from the Training Requirement Status
workbook that a Super Admin uploads under Master Data Management.

## Making a report

1. Open Training Reports, choose the month and year, and press Generate Report. The annual report is next to it.
2. Read the checks. Each one opens to show the rows it is about, with their sheet and row number.
3. Tick a training without usable dates only if it belongs in this report. Tick a repeated pair to leave out its second row.
4. Press Generate Excel, Generate PowerPoint or both. Every file is kept, and the next report of the same period starts with
   the same ticks.

## What counts

- A training counts once, in the month it **began**, as in the team's November 2026 presentation. The team chose this on
  24 December 2026 in place of counting it in every month it ran in. Trainings that began earlier and were still running are
  listed in the checks, and their number is on the overview slide and in the Excel file, but they are not in the totals.
- Its status is the one at the end of the period. One that was completed later was still On Going, and the Excel file shows
  the workbook's own status beside it.
- Dates are never guessed. Month names, blanks and dates that look wrong are listed for a person to decide.
- Closed and On Hold are listed, not counted. Report settings can change this, and what any other word means.
- The month a requirement came in is a separate table in the Excel file. It never decides the month of a training.
- Trainings that are gone from the newest upload stay on record but no longer count.
- Participants, attendance and feedback scores in the annual report come from CTaDel Metrics, on a slide and a sheet of
  their own. The two workbooks are never added together.

The dashboard uses the same rules, source and ticks.

## The Requirement workbook

Year sheets from 2026 on, `Demand Based` and `Masterclass` are read. Older year sheets stay in the stored original. Rows that
are exact copies of each other are left out and named in the preview. The rules for matching rows between uploads are the same as
for the [Metrics workbook](evaluations-and-feedback.md#metrics-workbook).

## Report settings (Super Admin)

Choose the source workbook, which sheets count and in which column each status counts. New reports use the change. Files
already made do not change.

## Accounts (Super Admin)

Under Master Data Management, Accounts. Join spellings such as "Aircanada" and "Air Canada", or type a corrected name. The
records keep the workbook's spelling, so Separate undoes it. Logos come from the team's own October and November
presentations. Upload others as PNG or JPEG. An account without a logo shows its name.

## How the files are made

`templates/training-report.pptx` is the team's October deck with its content cleared, and `training-report.parts.json` holds its
cards, chips and table cells. Text is measured with the deck's font. When a slide is full, another one follows; text is
never made to overflow. Before a deck is saved, each slide is checked for empty markers, missing parts, shapes that leave
the slide or overlap, the logo and footer, and headline numbers that differ from the records. A file that fails is not saved.

Files are made within the request, because the largest takes about a second. No background job is needed.
