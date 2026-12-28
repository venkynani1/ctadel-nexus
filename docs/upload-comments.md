# Upload Comments

Adds participants' comments from the consolidated Excel report of the feedback automation to the feedback report of one batch.

## Using it

1. Open **Training Feedback** and choose the training. The page shows its account and dates beside **Upload Comments**.
2. Choose the report (`.xlsx`, up to 4 MB). It is read in the browser. The file itself is not sent or stored.
3. The first time, confirm that the report belongs to this batch. The campaign then stays linked to it.
4. Choose the comments and press **Add selected comments**.

Upload a newer report at any time: only responses that are not there yet are offered. **Leave out** keeps an imported comment
out of the Word and PDF files without deleting it. Typed comments are saved with **Save typed comments** and with every download.

## What the file must have

| Sheet | Columns, in any order |
| --- | --- |
| `Summary`: names in row 1, one row of data in row 2 | Campaign ID, Training Name, Generated At |
| `Responses`: names in row 1 | Campaign ID, Response ID, Submitted At, Validation Status, Comments |

IDs are text. Times are ISO 8601 with an offset, such as `2026-12-28T10:30:00+05:30`. Other columns and sheets are not read.
Capitals and extra spaces in names do not matter. A required column that is missing, doubled or holds a formula stops the upload.

| A row is | When |
| --- | --- |
| New | `Valid`, with a comment, and its response is not saved yet |
| Already imported | The response is saved with the same text |
| Blank | `Valid`, but without a comment |
| Excluded | Any other status, or a repeat of an earlier row |
| Conflicting | An ID or time is missing or wrong, or the text differs from the saved comment or another row. Saved text is never replaced |

## Rules the server keeps

- `training_feedback.create` is needed, the permission that already guards this page and its downloads. Viewers cannot import.
- `nexus.import_comments()` checks the permission, title, batch and campaign again and saves everything or nothing. The database holds each
  campaign and response ID once, and each campaign in one batch, also when two people upload together.
- The audit log keeps who, when, which training and campaign, and the counts. It never holds comments.
- Only the chosen comments with their response ID and time are sent. Names, employee IDs, emails and scores never leave the browser.

## Installing

1. Make a [backup](backup-and-recovery.md), then run `npm run db:migrate`. It adds three tables and four functions and changes nothing else, so the
   version already online keeps working.
2. Deploy the app. In this order: the new page needs the new tables.

## Going back

1. Put the earlier version of the app online again. The new tables can stay; it does not use them.
2. Only to remove them too: make a backup and run `database/rollback/20261229000003_feedback_comments.sql`. **This deletes the saved comments.**

## Trying it

`tests/fixtures/feedback-report-sample.xlsx` is invented, for a training named `Sample Kafka Training - Batch 1`: two valid comments, one blank, one
invalid and one duplicate. `feedback-report-sample-refreshed.xlsx` is the same report with one more response.
