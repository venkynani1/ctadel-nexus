# Connecting Microsoft

Do this after the app is live, because Microsoft needs its final address. Parts 1 and 2 are for a Microsoft 365
administrator. Parts 3 to 5 are for a Super Admin of this app.

## 1. Register the app (administrator)

In the [Microsoft Entra admin center](https://entra.microsoft.com), under **App registrations**:

1. **New registration**. Name it `CTaDel NEXUS` and choose **single tenant only**.
2. **Authentication > Add a platform > Web**. Enter `https://YOUR-APP-ADDRESS/integrations/microsoft/callback`. The app shows
   the exact address under Integrations > App registration.
3. **API permissions > Add a permission > Microsoft Graph > Delegated permissions**. Add only what you use:

   | Permission | For |
   | --- | --- |
   | `openid`, `profile`, `offline_access` | Signing in and staying connected |
   | `Sites.Selected` (recommended) | Only the SharePoint sites you approve in part 2 |
   | `Sites.ReadWrite.All` (instead) | Every site the connected account can edit. Skip part 2 |
   | `Files.ReadWrite` | OneDrive, only if you use it |

4. **Grant admin consent**, so nobody is stopped at sign-in.
5. **Certificates & secrets > New client secret**. Copy the **Value**; Microsoft shows it once. Note the expiry date: when it
   passes, the app says so and needs a new one.

Give the Super Admin the tenant ID, the client ID and the secret, by a safe route and not in chat or email.

## 2. Approve the site (SharePoint administrator, for `Sites.Selected` only)

With [Graph Explorer](https://developer.microsoft.com/graph/graph-explorer) and the `Sites.FullControl.All` permission:

1. `GET https://graph.microsoft.com/v1.0/sites/yourcompany.sharepoint.com:/sites/Training` and copy the `id`.
2. `POST https://graph.microsoft.com/v1.0/sites/{id}/permissions` with:

       {
         "roles": ["write"],
         "grantedToIdentities": [{ "application": { "id": "CLIENT-ID", "displayName": "CTaDel NEXUS" } }]
       }

The app can then do only what both this approval and the signed-in account allow.

## 3. Connect (Super Admin)

1. Integrations > App registration: enter the three values and save.
2. Integrations > SharePoint: **Connect**, sign in, paste the site's address. If Microsoft refuses the address, use the site
   `id` from part 2. A shared team account is better than a personal one, because the connection stops when that account does.
3. **Browse SharePoint**, open a folder and choose what it is for: documents, training reports or master workbooks.
4. To watch a master workbook, open the file there and choose **Use this file**.
5. Integrations > Storage and sync: press **Sync now** once, and turn on the daily run if you want it.

OneDrive works the same way, without a site.

## 4. Send Forms responses to a SharePoint list

Microsoft has no supported way for an app to read a form's responses directly. Power Automate copies them.

1. The form needs a question for the **training name** (best as a choice, so everyone writes it the same way) and three
   questions answered with a **number from 0 to 5**: administration, design and methodology, trainer. Comments are optional.
2. On the SharePoint site, make a list with one column for each: single line of text for the training name, number for
   the scores, multiple lines of **plain text** for comments.
3. In [Power Automate](https://make.powerautomate.com), make an automated flow:
   - Trigger **When a new response is submitted** (Microsoft Forms): choose the form.
   - Action **Get response details** (Microsoft Forms): the same form, and the Response Id from the trigger.
   - Action **Create item** (SharePoint): the site, the list, and each answer in its column.
4. Submit one test response and check that a row appears in the list.
5. In this app, Integrations > Microsoft Forms: choose the list, match the columns, and save.

The flow handles responses from then on. Add earlier ones to the list by hand.
Do not match a column with names or email addresses. The app does not read columns you did not choose.

## 5. Use the responses

Training Feedback > Forms responses. Link a group of responses to its exact batch, leave out test entries, then generate the
Word and PDF report. Scores are averages of the counted responses, to two decimals. An answer that is not a number from 0 to 5
is shown and not counted. New responses for a training you linked before still wait for you to link them.

## What synchronization does

- Sends new documents, reports and imported workbooks to their folders. This also happens right after each file is made. A report
  made again replaces the file and SharePoint keeps the earlier version; other files with the same name get a number.
- Checks the watched workbooks. A change opens an import preview. **Nothing is imported until a Super Admin confirms.**
- Reads new Forms responses.

The app keeps its own original of every file, so losing the connection loses nothing. Files that could not be sent are tried again.
Files made before you chose a folder are not sent.

## When something is wrong

| Message | What to do |
| --- | --- |
| The sign-in has expired | Sign in again. Password changes and company rules can end it |
| Microsoft did not accept the client secret | Make a new secret in Entra and save it under App registration |
| Microsoft refused access | Check part 2, and that the connected account can edit the folder |
| Microsoft needs approval | An administrator grants consent (part 1, step 4) |
| The file is open or locked | Close it in Excel or Word. The next synchronization tries again |

Disconnect deletes the saved sign-in from this app. To withdraw the permission in Microsoft too, an administrator removes the app
under Enterprise applications.
