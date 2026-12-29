# Training reports

Monthly and annual reports in Excel and PowerPoint. The figures come from the Training Requirement Status
workbook that a Super Admin uploads under Master Data.

## Making a report

Choose the month, or Whole year, and the year. The page shows the figures. Download PowerPoint or Excel. The file is made at
that moment from the current workbook and is not stored.

## Trainings entered twice

The app leaves out the second row by itself, and lists it in the Excel file under Data Quality with its sheet and row number.
The workbook is not changed.

- **By rule:** the same title, dates and trainer, with nothing else that tells the rows apart.
- **By AI:** pairs that only look alike go to the AI provider when a report page is opened, if one is connected. Titles, dates,
  trainers, accounts and places are sent. Each answer is kept in `duplicate_checks`, so a pair is asked about once and later
  reports agree. AI can be wrong, so look at Data Quality before an important presentation.
- Without an AI provider, or if it does not answer, both rows count.

## What counts

- A training counts in **every month it ran in**, from its first day to its last. One from 20 November to 5 December is On
  Going in November and Completed in December. The team chose this on 29 December 2026; before, a training counted only in the
  month it began. A year counts each training once, so the months can add up to more than the year.
- Its status is the one at the end of the period. One that was completed later was still On Going, and the Excel file shows
  the workbook's own status beside it.
- Dates are never guessed. Trainings whose dates are month names, blank or look wrong are listed under Data
  Quality and not counted until the workbook is corrected.
- Closed and On Hold are listed, not counted. Report settings can change this, and what any other word means.
- The workbook's first Month column is the month a requirement came in. It is a separate table in the Excel file. It never decides the month of a training.
- Trainings that are gone from the newest upload stay on record but no longer count.
- Participants, attendance and feedback scores in the annual report come from CTaDel Metrics, on a slide and a sheet of
  their own. The two workbooks are never added together.

The dashboard uses the same rules and source.

## The Requirement workbook

Year sheets from 2026 on, `Demand Based` and `Masterclass` are read. Older year sheets stay in the stored original. Rows that
are exact copies of each other are left out and named in the preview. The rules for matching rows between uploads are the same as
for the [Metrics workbook](evaluations-and-feedback.md#metrics-workbook).

## Report settings (Super Admin)

Choose the source workbook, which sheets count and in which column each status counts. The next download uses the change.

## Accounts (Super Admin)

Under Master Data, Accounts. Join spellings such as "Aircanada" and "Air Canada", or type a corrected name. The
records keep the workbook's spelling, so Separate undoes it. Logos come from the team's own October and November
presentations. Upload others as PNG or JPEG. An account without a logo shows its name.

## How the files are made

`templates/training-report.pptx` is the team's October deck with its content cleared, and `training-report.parts.json` holds its
cards, chips and table cells. Text is measured with the deck's font. When a slide is full, another one follows; text is
never made to overflow. Before a deck is downloaded, each slide is checked for empty markers, missing parts, shapes that leave
the slide or overlap, the logo and footer, and headline numbers that differ from the records. A file that fails is not given out.

Files are made within the request, because the largest takes about a second. No background job is needed.
