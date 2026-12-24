# Evaluations and feedback

## Trainer evaluation

1. Trainer Evaluation > New evaluation. Today's date and Over Phone are filled in. Evaluator 1 is required.
2. Download the Word form. Ratings and remarks are blank for the evaluators to fill in.
3. Optional: enter the result in the app. It then counts when you compare vendors, and a filled-in form is made.
   Earlier copies stay available.

A chosen option is highlighted in yellow, as on the team's own form. The evaluation counts for a vendor only when
the vendor name matches one in the Vendor Database.

## Metrics workbook

A Super Admin uploads it under Master Data Management. The app reads the `Training Template` sheet and shows what is
new, changed or missing. Nothing is saved until you confirm.

- The sheet has no IDs. A row is the same training when its title and start date match, or when only the start date
  changed and the title is unique. Row order does not matter. **A changed title counts as a new training.**
- Two rows with the same title and start date are left out until you tell them apart in the sheet.
- A training that disappears from the sheet is kept and listed.
- A value that is not a usable number, such as "65 (Client)", is left blank and listed. The original stays with the row.
- Restore compares an earlier version in the same way before anything changes. Trainings added since are kept.
- `Attendance Template V1` is read too. Each list is linked to a training only when its title and dates match exactly one
  training; the others are kept and shown as not linked. Open Master Data Management > Attendance to see them.
- `Attendance Template` and `Trial 2` only repeat the first lists of that sheet, so they are not counted again. They and
  `Internal Ref` stay in the stored original.
- Attendance never changes the Nominated or Attended figures of the main sheet. A difference is shown, not corrected.

## Feedback reports

- **Report from Metrics:** search by course, trainer or account, choose the batch, and enter who prepared it. Figures come only
  from that batch. The workbook has no comments, so you can add them or leave that box empty.
- **Type a report in:** for trainings that are not in the workbook. Paste comments from Microsoft Forms, and use Tidy with
  AI if you like. Compare the result with the originals. A blank overall rating becomes the average of the three scores.
- **Forms responses:** link responses from Microsoft Forms to a batch and make the report from their averages. See
  [Connecting Microsoft](microsoft-setup.md).

Missing details are named, and you must confirm before a report is made without them. The form is one page, so
very long comments are refused, not cut. The form's fonts cannot show emojis.
A finished report is not changed. Make a corrected one instead.
